import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, open, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, PassThrough, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { projectDriveFolders, projectDriveWorkspaces } from '../db/schema/index.js';
import { PREPARATION_DOCUMENT_FIELDS, DOCUMENT_UPLOAD_LIMIT, VIDEO_UPLOAD_LIMIT, type PreparationDocumentCampo } from '../../shared/preparationDocuments.js';
import { verificarAccesoFichaViva, ErrorFichaViva } from './fichaViva.js';
import type { ActorFicha } from './intakeRrpp.js';
import { guardarPreparacionInicial } from './preparacionInicial.js';
import { tieneProcesosPosterioresALaPreparacion } from './preparacionWorkflow.js';
import { projectWorkflowFacts } from './finalPackage.js';
import { workspaceSummaries } from '../modules/project-workspaces/queries.js';
import { withCorporateDrive, type CorporateDriveOperation } from '../modules/integrations/google-drive/corporate.js';
import { DriveIntegrationError } from '../modules/integrations/google-drive/errors.js';

import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {omittedFileUrl} from '../../shared/developmentFiles.js';

export const preparationDocumentCampoSchema=z.enum(Object.keys(PREPARATION_DOCUMENT_FIELDS) as [PreparationDocumentCampo,...PreparationDocumentCampo[]]);
export const subirDocumentoPreparacionSchema=z.object({campo:preparationDocumentCampoSchema,name:z.string().min(1).max(250),contentBase64:z.string().max(28_000_000)}).strict();
export const importarDocumentoPreparacionSchema=z.object({campo:preparationDocumentCampoSchema,url:z.string().url().max(2000)}).strict();
const MIME:Record<string,string>={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',txt:'text/plain',odt:'application/vnd.oasis.opendocument.text',rtf:'application/rtf',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',mkv:'video/x-matroska'};
const VIDEO=new Set(['mp4','webm','mov','mkv']);

export function parsePreparationDriveLink(value:string){
 let url:URL;try{url=new URL(value);}catch{throw new ErrorFichaViva(400,'Introduce el enlace de un archivo de Google Drive');}
 if(url.protocol!=='https:'||!['drive.google.com','docs.google.com'].includes(url.hostname)||url.port||url.username||url.password||url.pathname.includes('/folders/'))throw new ErrorFichaViva(400,'Usa un enlace HTTPS de un archivo de Google Drive o Google Docs, no una carpeta');
 const fileId=url.pathname.match(/^\/(?:file|document|spreadsheets|presentation)\/d\/([\w-]+)(?:\/|$)/)?.[1]??(url.pathname==='/open'||url.pathname==='/uc'?url.searchParams.get('id'):null);
 const resourceKey=url.searchParams.get('resourcekey')??undefined;
 if(!fileId||!/^[\w-]{3,200}$/.test(fileId)||resourceKey&&!/^[\w-]{1,200}$/.test(resourceKey))throw new ErrorFichaViva(400,'El enlace no identifica un archivo válido de Google Drive');
 return {fileId,resourceKey};
}
function extension(name:string,campo:PreparationDocumentCampo){
 const ext=name.split('.').pop()?.toLowerCase();
 if(!/^[^\\/\x00-\x1f]{1,250}$/.test(name)||!ext||!MIME[ext]||(campo==='grabacion')!==VIDEO.has(ext))throw new ErrorFichaViva(400,campo==='grabacion'?'Selecciona un video MP4, WebM, MOV o MKV':'Selecciona un PDF, Word, Excel, ODT, RTF o TXT');
 return ext;
}
function validateHeader(header:Buffer,ext:string){
 const valid=ext==='pdf'?header.subarray(0,5).toString()==='%PDF-'
  :['docx','xlsx','odt'].includes(ext)?header.subarray(0,2).toString()==='PK'
  :['doc','xls'].includes(ext)?header.subarray(0,8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]))
  :['mp4','mov'].includes(ext)?['ftyp','moov','mdat','wide'].includes(header.subarray(4,8).toString())
  :['webm','mkv'].includes(ext)?header.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))
  :ext==='rtf'?header.subarray(0,5).toString()==='{\\rtf'
  :!header.includes(0)&&!/^\s*(?:<!doctype\s+html|<html)/i.test(header.toString('utf8'));
 if(!valid)throw new ErrorFichaViva(400,'El contenido no coincide con el tipo de archivo');
}
async function access(id:string,actor:ActorFicha){
 if(actor.rol!=='especialista')throw new ErrorFichaViva(403,'La preparación corresponde al Especialista asignado');
 const p=await verificarAccesoFichaViva(id,actor);
 if(['culminado','retirado'].includes(p.estado))throw new ErrorFichaViva(409,'El proyecto está cerrado');
 if(tieneProcesosPosterioresALaPreparacion(await projectWorkflowFacts(id)))throw new ErrorFichaViva(409,'La preparación está protegida por procesos posteriores');
 const summary=(await workspaceSummaries([id])).get(id);
 if(!summary||summary.status!=='READY'||summary.contextChanged)throw new ErrorFichaViva(409,'Crea primero las carpetas del proyecto en Drive');
 const [workspace]=await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,id));
 if(!workspace)throw new ErrorFichaViva(409,'El espacio documental no está disponible');
 const [root]=await db.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId,workspace.id),eq(projectDriveFolders.key,'ROOT'),eq(projectDriveFolders.status,'READY')));
 if(!root)throw new ErrorFichaViva(409,'La carpeta raíz del proyecto no está disponible');
 return {workspace,root};
}
/** Spool with a bound, verify the actual bytes, then stream to Drive. Large videos never become base64 or RAM buffers. */
async function staged<T>(content:Readable,name:string,campo:PreparationDocumentCampo,work:(path:string,mimeType:string)=>Promise<T>){
 const ext=extension(name,campo),limit=campo==='grabacion'?VIDEO_UPLOAD_LIMIT:DOCUMENT_UPLOAD_LIMIT;
 const dir=await mkdtemp(join(tmpdir(),'panhouse-initial-'));const path=join(dir,'upload');
 const input=new PassThrough();
 const sourceError=(error:Error)=>input.destroy(error);
 content.on('error',sourceError);content.pipe(input);
 try{
  let size=0;
  await pipeline(input,new Transform({transform(chunk:Buffer,_encoding,done){size+=chunk.length;done(size>limit?new ErrorFichaViva(413,`El archivo supera ${limit/1024/1024} MB`):null,chunk);}}),createWriteStream(path,{flags:'wx'}));
  if(!size)throw new ErrorFichaViva(400,'El archivo está vacío');
  const file=await open(path,'r');let header:Buffer;
  try{const buffer=Buffer.alloc(8192);const {bytesRead}=await file.read(buffer,0,buffer.length,0);header=buffer.subarray(0,bytesRead);}finally{await file.close();}
  validateHeader(header,ext);
  return await work(path,MIME[ext]!);
 }finally{content.unpipe(input);content.off('error',sourceError);input.destroy();await rm(path,{force:true});await rmdir(dir);}
}
async function transfer(id:string,campo:PreparationDocumentCampo,actor:ActorFicha,source:{name:string;content:Readable}|{url:string},operate:CorporateDriveOperation){
 const context=await access(id,actor);
 const drive='url' in source?parsePreparationDriveLink(source.url):null;
 return operate(async({integration,storage})=>{
  const {workspace,root}=context;
  if(workspace.integrationId!==integration.id||workspace.storageContextId!==integration.storageContextId)throw new ErrorFichaViva(409,'La conexión de Drive cambió');
  if(!storage.uploadFile)throw new ErrorFichaViva(503,'Drive no permite subir archivos');
  let data:{name:string;content:Readable};
  if(drive){
   if(!storage.downloadFile)throw new ErrorFichaViva(503,'Drive no permite importar archivos');
   try{data=await storage.downloadFile(drive);}catch(e){
    if(e instanceof DriveIntegrationError&&['NOT_FOUND','DRIVE_ACCESS_DENIED'].includes(e.code))throw new ErrorFichaViva(400,'No se pudo descargar el archivo. Compártelo con la cuenta de Drive conectada y permite su descarga, o súbelo desde tu equipo.');
    throw e;
   }
  }else data=source as {name:string;content:Readable};
  try{
   return await staged(data.content,data.name,campo,async(path,mimeType)=>{
    const stream=createReadStream(path);
    let created:Awaited<ReturnType<NonNullable<typeof storage.uploadFile>>>|undefined;
    try{
     created=await storage.uploadFile!({name:data.name,mimeType,parentFolderId:root.driveFolderId,content:stream,appProperties:{panhouseProjectId:id,panhousePreparationField:campo,panhouseActorId:actor.id}});
     if(!created.providerFileId||created.providerFileId===drive?.fileId||!created.parents.includes(root.driveFolderId))throw new ErrorFichaViva(502,'Drive no confirmó el archivo en la raíz del proyecto');
     const url=`https://drive.google.com/file/d/${created.providerFileId}/view`;
     const preparacion=await guardarPreparacionInicial(id,{[PREPARATION_DOCUMENT_FIELDS[campo]]:url},actor,{workspaceId:workspace.id,storageContextId:workspace.storageContextId,fileId:created.providerFileId,campo,...(drive?{sourceFileId:drive.fileId}:{})});
     return {url,preparacion};
    }catch(error){if(created&&created.providerFileId!==drive?.fileId)await storage.deleteFileOrFolder(created.providerFileId);throw error;}
    finally{stream.destroy();}
   });
  }finally{if(drive)data.content.destroy();else data.content.resume();}
 });
}
export async function subirArchivoPreparacion(id:string,campo:PreparationDocumentCampo,name:string,content:Readable,actor:ActorFicha,operate:CorporateDriveOperation=withCorporateDrive){
 try{extension(name,campo);return await transfer(id,campo,actor,{name,content},operate);}finally{content.resume();}
}
export async function importarDocumentoPreparacion(id:string,input:z.infer<typeof importarDocumentoPreparacionSchema>,actor:ActorFicha,operate:CorporateDriveOperation=withCorporateDrive){
 parsePreparationDriveLink(input.url);
 return transfer(id,input.campo,actor,{url:input.url},operate);
}
export async function subirDocumentoPreparacion(id:string,input:z.infer<typeof subirDocumentoPreparacionSchema>,actor:ActorFicha,operate:CorporateDriveOperation=withCorporateDrive){
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(input.contentBase64))throw new ErrorFichaViva(400,'Archivo inválido');
 const content=Buffer.from(input.contentBase64,'base64');
 if(!content.length||content.length>DOCUMENT_UPLOAD_LIMIT||content.toString('base64')!==input.contentBase64)throw new ErrorFichaViva(400,'El archivo debe pesar entre 1 byte y 20 MB');
 return subirArchivoPreparacion(id,input.campo,input.name,Readable.from(content),actor,operate);
}

export async function omitirDocumentoPreparacion(id:string,campo:PreparationDocumentCampo,actor:ActorFicha,operate:CorporateDriveOperation=withCorporateDrive){
 assertDevelopmentFileOmission();
 const {workspace,root}=await access(id,actor);
 return operate(async({integration})=>{
  if(workspace.integrationId!==integration.id||workspace.storageContextId!==integration.storageContextId)throw new ErrorFichaViva(409,'La conexión de Drive cambió');
  const url=omittedFileUrl(root.driveFolderId);
  const preparacion=await guardarPreparacionInicial(id,{[PREPARATION_DOCUMENT_FIELDS[campo]]:url},actor,{workspaceId:workspace.id,storageContextId:workspace.storageContextId,fileId:root.driveFolderId,campo,omitUpload:true});
  return {url,preparacion};
 });
}
