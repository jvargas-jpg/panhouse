import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { afterAll,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../server/app.js';
import { db } from '../server/db/client.js';
import { auditLogs,externalIntegrations,preparacionesProyecto,projectDriveWorkspaces,proyectos,users,workItems } from '../server/db/schema/index.js';
import { createSession } from '../server/helpers/session.js';
import { parsePreparationDriveLink } from '../server/helpers/preparationFiles.js';
import { INITIAL_PREPARATION_DOCUMENTS,DOCUMENT_UPLOAD_LIMIT } from '../shared/preparationDocuments.js';
import type { CorporateDriveOperation } from '../server/modules/integrations/google-drive/corporate.js';
import type { ProjectDriveStorageProvider,StorageItem } from '../server/modules/integrations/google-drive/provider.js';
import { DriveIntegrationError } from '../server/modules/integrations/google-drive/errors.js';
import { crearProyectoDePrueba,completarPreparacionDePrueba } from './helpers/fixtures.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import {env} from '../server/config/env.js';

const pdf=Buffer.from('%PDF-1.7\nInitial test file');
const video=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypmp42recording')]);
const upload=vi.fn(),download=vi.fn(),remove=vi.fn();
let integration:typeof externalIntegrations.$inferSelect;
const storage={uploadFile:upload,downloadFile:download,deleteFileOrFolder:remove} as unknown as ProjectDriveStorageProvider;
const operate:CorporateDriveOperation=async work=>work({integration,storage});
const app=buildApp({preparationDrive:operate});
let specialist:string,cookie:string,otherCookie:string,rrppCookie:string;
async function user(rol:typeof users.$inferInsert.rol){const id=randomUUID();await db.insert(users).values({id,nombre:rol,rol,email:id+'@panhouse.test',passwordHash:'test'});return {id,cookie:'panhouse_sid='+await createSession(id)};}
beforeAll(()=>app.ready());afterAll(()=>app.close());
beforeEach(async()=>{
 await limpiarBaseDeDatos();vi.resetAllMocks();
 const s=await user('especialista');specialist=s.id;cookie=s.cookie;otherCookie=(await user('especialista')).cookie;rrppCookie=(await user('rrpp')).cookie;
 upload.mockImplementation(async(input)=>{const chunks:Buffer[]=[];for await(const chunk of input.content)chunks.push(Buffer.from(chunk));return {providerFileId:'new-'+randomUUID(),name:input.name,mimeType:input.mimeType,webViewLink:null,parents:[input.parentFolderId],appProperties:{},bytes:Buffer.concat(chunks)};});
 download.mockImplementation(async()=>({name:'Diagnóstico.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',content:Readable.from(Buffer.from('PK-example-document'))}));
 remove.mockResolvedValue(undefined);
});
async function fixture(){
 const p=await crearProyectoDePrueba({especialistaId:specialist});await completarPreparacionDePrueba(p.id);
 await db.update(preparacionesProyecto).set(Object.fromEntries(INITIAL_PREPARATION_DOCUMENTS.map(d=>[d.field,null]))).where(eq(preparacionesProyecto.proyectoId,p.id));
 [integration]=await db.select().from(externalIntegrations) as [typeof integration];
 return p;
}
const binary=(id:string,campo:string,name:string,payload:Buffer,session=cookie)=>app.inject({method:'POST',url:`/api/proyectos/${id}/preparacion-inicial/documentos/${campo}/archivo?name=${encodeURIComponent(name)}`,headers:{cookie:session,'content-type':'application/octet-stream'},payload});
const importLink=(id:string,campo='diagnosticoLibro',url='https://docs.google.com/document/d/source-file/edit?resourcekey=resource-key',session=cookie)=>app.inject({method:'POST',url:`/api/proyectos/${id}/preparacion-inicial/documentos/importar`,headers:{cookie:session},payload:{campo,url}});

describe('Archivos iniciales del Especialista',()=>{
 it('omite archivos iniciales en desarrollo, permite reemplazarlos y rechaza la acción en producción',async()=>{
  const p=await fixture(),saved=env.NODE_ENV;
  const skip=(campo:string,session=cookie)=>app.inject({method:'POST',url:`/api/proyectos/${p.id}/preparacion-inicial/documentos/${campo}/omitir`,headers:{cookie:session},payload:{}});
  try{
   expect((await skip('minuta',otherCookie)).statusCode).toBe(403);
   for(const document of INITIAL_PREPARATION_DOCUMENTS){const r=await skip(document.campo);expect(r.statusCode,r.body).toBe(200);expect(r.json().url).toContain('#panhouse-development-omitted');}
   expect(upload).not.toHaveBeenCalled();expect(download).not.toHaveBeenCalled();
   expect(await db.select().from(auditLogs).where(eq(auditLogs.accion,'PREPARACION_ARCHIVO_OMITIDO_DESARROLLO'))).toHaveLength(7);
   const actual=await binary(p.id,'minuta','Minuta.pdf',pdf);expect(actual.statusCode,actual.body).toBe(200);expect(actual.json().url).toContain('/file/d/new-');
   env.NODE_ENV='production';expect((await skip('cronograma')).statusCode).toBe(403);
  }finally{env.NODE_ENV=saved;}
 });
 it.each(INITIAL_PREPARATION_DOCUMENTS)('sube $label a ROOT y registra el archivo nuevo',async document=>{
  const p=await fixture();const isVideo=document.campo==='grabacion';
  const response=await binary(p.id,document.campo,isVideo?'Operativa.mp4':'Documento.pdf',isVideo?video:pdf);
  expect(response.statusCode,response.body).toBe(200);
  expect(upload).toHaveBeenCalledWith(expect.objectContaining({parentFolderId:'fixture-'+p.id,mimeType:isVideo?'video/mp4':'application/pdf',appProperties:expect.objectContaining({panhouseProjectId:p.id,panhousePreparationField:document.campo})}));
  const [prep]=await db.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,p.id));
  expect(prep![document.field]).toBe(response.json().url);expect(response.json().url).toMatch(/^https:\/\/drive.google.com\/file\/d\/new-/);
  expect(await db.select().from(auditLogs).where(eq(auditLogs.accion,'PREPARACION_ARCHIVO_CARGADO'))).toHaveLength(1);
 });
 it('descarga el enlace de Drive y sube sus bytes, conserva resourcekey y no guarda la URL original',async()=>{
  const p=await fixture(),response=await importLink(p.id);
  expect(response.statusCode,response.body).toBe(200);
  expect(download).toHaveBeenCalledWith({fileId:'source-file',resourceKey:'resource-key'});
  expect(upload).toHaveBeenCalledWith(expect.objectContaining({parentFolderId:'fixture-'+p.id,name:'Diagnóstico.docx'}));
  const created=await upload.mock.results[0]!.value;
  expect(created.bytes.toString()).toBe('PK-example-document');expect(response.json().url).not.toContain('source-file');
 });
 it('importa una grabación como video y conserva el destino raíz',async()=>{
  const p=await fixture();download.mockResolvedValue({name:'Meet.mp4',mimeType:'video/mp4',content:Readable.from(video)});
  const response=await importLink(p.id,'grabacion','https://drive.google.com/file/d/meet-source/view');
  expect(response.statusCode,response.body).toBe(200);expect(upload).toHaveBeenCalledWith(expect.objectContaining({mimeType:'video/mp4',parentFolderId:'fixture-'+p.id}));
 });
 it('rechaza enlaces ajenos, carpetas, credenciales y claves inválidas antes de contactar Drive',async()=>{
  const p=await fixture();
  for(const url of ['http://drive.google.com/file/d/fileid/view','https://evil.test/file/d/fileid','https://drive.google.com/drive/folders/folder-id','https://docs.google.com.evil.test/document/d/fileid','https://a:b@drive.google.com/file/d/fileid','https://drive.google.com/open?id=fileid&resourcekey=bad%2Fkey'])expect((await importLink(p.id,'minuta',url)).statusCode).toBe(400);
  expect(download).not.toHaveBeenCalled();expect(upload).not.toHaveBeenCalled();
  expect(parsePreparationDriveLink('https://drive.google.com/open?id=source-file')).toEqual({fileId:'source-file',resourceKey:undefined});
 });
 it('verifica persona asignada, rol, estado, procesos posteriores y ROOT antes de cualquier transferencia',async()=>{
  const p=await fixture();
  expect((await importLink(p.id,undefined,undefined,otherCookie)).statusCode).toBe(403);expect((await importLink(p.id,undefined,undefined,rrppCookie)).statusCode).toBe(403);
  expect((await binary(p.id,'minuta','Minuta.pdf',pdf,otherCookie)).statusCode).toBe(403);
  await db.update(proyectos).set({estado:'culminado'}).where(eq(proyectos.id,p.id));expect((await importLink(p.id)).statusCode).toBe(409);
  await db.update(proyectos).set({estado:'en_proceso'}).where(eq(proyectos.id,p.id));
  await db.insert(workItems).values({proyectoId:p.id,tipo:'correccion'});expect((await importLink(p.id)).statusCode).toBe(409);
  expect(download).not.toHaveBeenCalled();expect(upload).not.toHaveBeenCalled();
 });
 it('no habilita un enlace como archivo guardado cuando Drive deniega la descarga',async()=>{
  const p=await fixture();download.mockRejectedValue(new DriveIntegrationError('DRIVE_ACCESS_DENIED',403));
  const response=await importLink(p.id);expect(response.statusCode,response.body).toBe(400);expect(response.json().error).toContain('Compártelo');expect(upload).not.toHaveBeenCalled();
  expect((await db.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,p.id)))[0]!.diagnosticoLibroUrl).toBeNull();
 });
 it('valida contenido real, archivo vacío, extensión, MIME de la petición y límite de documentos',async()=>{
  const p=await fixture();
  for(const [name,bytes] of [['fake.pdf',Buffer.from('<html>Login</html>')],['empty.pdf',Buffer.alloc(0)],['wrong.exe',pdf]] as const)expect((await binary(p.id,'minuta',name,bytes)).statusCode).toBe(400);
  expect((await binary(p.id,'grabacion','not-a-video.pdf',pdf)).statusCode).toBe(400);
  const tooLarge=await binary(p.id,'minuta','Grande.pdf',Buffer.alloc(DOCUMENT_UPLOAD_LIMIT+1));expect(tooLarge.statusCode,tooLarge.body).toBe(413);
  const json=await app.inject({method:'POST',url:`/api/proyectos/${p.id}/preparacion-inicial/documentos/minuta/archivo?name=Minuta.pdf`,headers:{cookie},payload:{data:'bad'}});expect(json.statusCode).toBe(415);
  expect(upload).not.toHaveBeenCalled();
 });
 it('no carga antes de crear las carpetas ni si cambia la conexión',async()=>{
  const p=await fixture();await db.update(projectDriveWorkspaces).set({status:'PROVISIONING'}).where(eq(projectDriveWorkspaces.projectId,p.id));expect((await importLink(p.id)).statusCode).toBe(409);
  expect(download).not.toHaveBeenCalled();expect(upload).not.toHaveBeenCalled();
 });
 it('limita un documento recibido por partes sin Content-Length y responde sin cortar la petición',async()=>{
  const p=await fixture();const block=Buffer.alloc(1024*1024);
  const payload=Readable.from((async function*(){yield pdf;for(let i=0;i<21;i++)yield block;})());
  const response=await app.inject({method:'POST',url:`/api/proyectos/${p.id}/preparacion-inicial/documentos/minuta/archivo?name=Grande.pdf`,headers:{cookie,'content-type':'application/octet-stream','transfer-encoding':'chunked'},payload});
  expect(response.statusCode,response.body).toBe(413);expect(upload).not.toHaveBeenCalled();
 });
 it('borra solo el nuevo archivo si el proyecto cambia durante la carga y conserva la referencia anterior',async()=>{
  const p=await fixture();await db.update(preparacionesProyecto).set({minutaUrl:'https://drive.google.com/file/d/previous-file/view'}).where(eq(preparacionesProyecto.proyectoId,p.id));
  const normal=upload.getMockImplementation()!;
  upload.mockImplementation(async(input)=>{const result=await normal(input) as StorageItem;await db.update(proyectos).set({estado:'culminado'}).where(eq(proyectos.id,p.id));return result;});
  expect((await binary(p.id,'minuta','Minuta.pdf',pdf)).statusCode).toBe(409);expect(remove).toHaveBeenCalledTimes(1);expect(remove.mock.calls[0]![0]).toMatch(/^new-/);
  expect((await db.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,p.id)))[0]!.minutaUrl).toContain('previous-file');
 });
});
