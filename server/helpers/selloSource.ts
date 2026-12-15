import {and,eq} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db/client.js';
import {notificaciones,projectDriveFolders,projectDriveWorkspaces,proyectos,servicios} from '../db/schema/index.js';
import type {AuthenticatedUser} from './session.js';
import {ensure,portalAudit,portalProject} from './authorPortal.js';
import {decodeFile,projectBlocked} from './editorialReview.js';
import {editorialDriveUrl,readEditorialDriveSource} from './editorialFileSource.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {omittedFileId} from '../../shared/developmentFiles.js';
import type {SelloAuthorSource,SelloAuthorProgress} from '../../shared/selloSource.js';
import {workspaceSummaries} from '../modules/project-workspaces/queries.js';
import type {Tx} from './tx.js';
export const selloSourceSchema=z.object({requestKey:z.string().uuid(),title:z.string().trim().min(1).max(500),subtitle:z.string().trim().max(500).default(''),file:z.object({name:z.string().trim().min(1).max(180),contentBase64:z.string().min(4).max(28_000_000)}).strict().optional(),driveUrl:editorialDriveUrl.optional(),omitUpload:z.literal(true).optional()}).strict().refine(v=>[v.file,v.driveUrl,v.omitUpload].filter(Boolean).length===1,'Selecciona tu tripa completa en Word o PDF');
async function assertSello(serviceId:string,client:typeof db|Tx=db){const [s]=await client.select().from(servicios).where(eq(servicios.id,serviceId));ensure(s?.codigo==='SE','Esta entrega corresponde a Sello Editorial',400);}
export async function authorSelloSource(projectId:string,actor:AuthenticatedUser):Promise<SelloAuthorProgress>{
 ensure(actor.rol==='autor','Acceso no autorizado',403);const p=await portalProject(projectId,actor);await assertSello(p.servicioId);
 const ws=(await workspaceSummaries([projectId])).get(projectId),blockedReason=await projectBlocked(p,db)??(!p.selloTripaAutor&&(ws?.status!=='READY'||ws.contextChanged)?'Tu Especialista está preparando las carpetas para recibir tu tripa y título.':null);
 return {source:p.selloTripaAutor,canSubmit:!blockedReason&&!p.selloTripaAutor,blockedReason};
}
export async function submitSelloSource(projectId:string,input:z.infer<typeof selloSourceSchema>,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 input=selloSourceSchema.parse(input);ensure(actor.rol==='autor','Solo el Autor puede entregar su tripa y título',403);const initial=await portalProject(projectId,actor);await assertSello(initial.servicioId);
 if(input.omitUpload)assertDevelopmentFileOmission();if(input.file)decodeFile(input.file);
 return operate(async({integration,storage})=>db.transaction(async tx=>{
  const p=await portalProject(projectId,actor,tx,true);await assertSello(p.servicioId,tx);ensure(!await projectBlocked(p,tx),'El proyecto está cerrado, bloqueado o en pausa');
  if(p.selloTripaAutor?.requestKey===input.requestKey)return p.selloTripaAutor;
  ensure(!p.selloTripaAutor,'La tripa y el título ya fueron entregados');
  const [ws]=await tx.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,projectId));
  ensure(ws?.status==='READY'&&ws.integrationId===integration.id&&ws.storageContextId===integration.storageContextId,'El Especialista debe preparar las carpetas del proyecto en Drive');
  const [folder]=await tx.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId,ws.id),eq(projectDriveFolders.key,'CORRECTION_INPUT'),eq(projectDriveFolders.status,'READY')));
  ensure(folder?.driveFolderId,'Falta la carpeta Para corregir');
  const base={requestKey:input.requestKey,title:input.title,subtitle:input.subtitle,submittedBy:actor.id,submittedAt:new Date().toISOString()};let source:SelloAuthorSource;
  if(input.omitUpload)source={...base,fileId:omittedFileId(input.requestKey),name:'Tripa completa del Autor',mimeType:'application/pdf',revisionId:'omitted',omitUpload:true};
  else{
   const decoded=decodeFile(input.file??await readEditorialDriveSource(input.driveUrl!,storage));ensure(storage.uploadFile&&storage.pinAuthorRevision,'Drive no permite conservar esta entrega');
   const name=`Tripa completa del Autor.${decoded.ext}`,file=await storage.uploadFile({name,mimeType:decoded.mimeType,parentFolderId:folder.driveFolderId,content:decoded.content});
   try{const pin=await storage.pinAuthorRevision(file.providerFileId);source={...base,fileId:file.providerFileId,name,mimeType:pin.mimeType,revisionId:pin.revisionId};}
   catch(error){await storage.deleteFileOrFolder(file.providerFileId).catch(()=>{});throw error;}
  }
  await tx.update(proyectos).set({selloTripaAutor:source,tituloDefinitivo:input.title,subtituloDefinitivo:input.subtitle||null,subtituloEstado:input.subtitle?'custom':'none',manuscritoUrl:source.omitUpload?null:`https://drive.google.com/file/d/${source.fileId}/view`}).where(eq(proyectos.id,projectId));
  const {obtenerEspecialistaActual}=await import('./carga.js');const specialist=await obtenerEspecialistaActual(projectId,p.especialistaId,tx);
  if(specialist)await tx.insert(notificaciones).values({proyectoId:projectId,rolDestino:'especialista',usuarioDestinoId:specialist,mensaje:'El Autor entregó la tripa completa y el título. Ya puedes iniciar Corrección y solicitar la reunión creativa.',targetPath:`/proyectos/${projectId}?proceso=correccion`});
  await portalAudit(tx,actor.id,projectId,'SELLO_TRIPA_TITULO_ENTREGADOS',projectId,{requestKey:input.requestKey,title:input.title});
  const {synchronizePlanning}=await import('./planning/synchronize.js');await synchronizePlanning(tx,projectId,'SELLO_TRIPA_TITULO_ENTREGADOS');return source;
 }));
}
export async function selloSourceContent(projectId:string,actor:AuthenticatedUser){
 const d=await authorSelloSource(projectId,actor),source=d.source;ensure(source&&!source.omitUpload,'Documento no encontrado',404);
 const content=await withCorporateDrive(async({storage})=>{ensure(storage.readAuthorRevision,'La revisión no está disponible');return storage.readAuthorRevision(source.fileId,source.revisionId);});return {content,name:source.name,mimeType:source.mimeType};
}
