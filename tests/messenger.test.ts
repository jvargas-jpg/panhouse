import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../server/db/client.js';
import { authorMailOutbox, chatAttachments, chatMessages, chatPresence, externalIntegrations, fichaDisenoPropuestas, fichasTrazabilidad, notificaciones, projectAssignments, projectDriveFolders, projectDriveWorkspaces, proyectos, proyectosAutores, users } from '../server/db/schema/index.js';
import { currentBookCover } from '../server/helpers/bookCovers.js';
import { buildApp } from '../server/app.js';
import { createSession, destroySession, type AuthenticatedUser } from '../server/helpers/session.js';
import { chatContacts } from '../server/helpers/messenger.js';
import { savePrivateMedia, validMediaSignature } from '../server/helpers/privateMedia.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import { crearProyectoDePrueba } from './helpers/fixtures.js';
import { CHAT_LIMITS } from '../shared/messenger.js';
import type {CorporateDriveOperation} from '../server/modules/integrations/google-drive/corporate.js';
let coverIntegration:typeof externalIntegrations.$inferSelect;
const coverDrive:CorporateDriveOperation=async callback=>callback({integration:coverIntegration,storage:{
 listFolders:async(input:{parentFolderId:string})=>[{name:'Portada aprobada',providerFileId:'approved-'+input.parentFolderId,parents:[input.parentFolderId]}],
 uploadFile:async(file:any)=>{for await(const _chunk of file.content){}return {providerFileId:randomUUID(),webViewLink:'https://drive.google.com/file/d/cover/view'};},
 deleteFileOrFolder:async()=>{},
} as any});
const app=buildApp({creativeDrive:coverDrive});let storage:string;
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5XcAAAAASUVORK5CYII=','base64');
async function account(role:'autor'|'especialista'|'editor'='especialista',autorId:string|null=null){
 const u:AuthenticatedUser={id:randomUUID(),nombre:role+' QA',email:randomUUID()+'@qa.test',rol:role,autorId};await db.insert(users).values({...u,passwordHash:'session-only'});const token=await createSession(u.id);return {...u,token,cookie:'panhouse_sid='+token};
}
async function fixture(){
 const specialist=await account(),p=await crearProyectoDePrueba({especialistaId:specialist.id}),author=await account('autor',p.autorId);const [contact]=await chatContacts(author);
 const [workspace]=await db.insert(projectDriveWorkspaces).values({projectId:p.id,integrationId:coverIntegration.id,storageContextId:coverIntegration.storageContextId,projectsRootFolderId:'root',rootFolderId:'project-'+p.id,rootFolderUrl:'https://drive.google.com/drive/folders/project',templateKey:'SE',templateVersion:'1',plan:[],status:'READY',readyAt:new Date()}).returning();
 await db.insert(projectDriveFolders).values({workspaceId:workspace!.id,key:'DESIGN',driveFolderId:'design-'+p.id,driveUrl:'https://drive.google.com/drive/folders/design-'+p.id,displayName:'Diseño',templatePath:'Diseño',status:'READY'});
 return {p,specialist,author,id:contact!.id};
}
const call=(method:'GET'|'POST'|'DELETE',url:string,cookie:string,payload?:string|Buffer|Record<string,unknown>,headers:Record<string,string>={})=>app.inject({method,url,headers:{cookie,...headers},...(payload===undefined?{}:{payload})});
const send=(id:string,cookie:string,text='Hola',attachmentIds:string[]=[],clientKey=randomUUID())=>call('POST','/api/chat/conversations/'+id+'/messages',cookie,{text,attachmentIds,clientKey});
const upload=(id:string,cookie:string,payload=png,mime='image/png')=>call('POST','/api/chat/conversations/'+id+'/attachments?'+new URLSearchParams({name:'foto.png',mime}),cookie,payload,{'content-type':'application/octet-stream'});
beforeAll(async()=>{storage=await mkdtemp(join(tmpdir(),'panhouse-messenger-test-'));process.env.PANHOUSE_MEDIA_DIR=storage;await app.ready();});
beforeEach(async()=>{await limpiarBaseDeDatos();[coverIntegration]=await db.insert(externalIntegrations).values({provider:'google_drive',status:'connected',encryptedRefreshToken:'mock'}).returning() as [typeof externalIntegrations.$inferSelect];});
afterAll(async()=>{await app.close();delete process.env.PANHOUSE_MEDIA_DIR;if(dirname(storage)!==tmpdir()||!basename(storage).startsWith('panhouse-messenger-test-'))throw new Error('Unexpected test storage');await rm(storage,{recursive:true,force:true});});
describe('Mensajería privada entre Autor y Especialista',()=>{
 it('limita contactos y conversaciones a los libros propios, con autenticación, rol y origen',async()=>{
  const f=await fixture(),other=await fixture();
  const contacts=await call('GET','/api/chat/contacts',f.author.cookie);expect(contacts.statusCode,contacts.body).toBe(200);expect(contacts.json().contacts).toHaveLength(1);
  expect(contacts.body).not.toMatch(/email|password|storageKey|autor_id/);
  expect((await call('GET','/api/chat/conversations/'+f.id+'/messages',other.author.cookie)).statusCode).toBe(404);
  expect((await call('GET','/api/chat/contacts','')).statusCode).toBe(401);
  expect((await call('GET','/api/chat/contacts',(await account('editor')).cookie)).statusCode).toBe(403);
  expect((await call('POST','/api/chat/presence',f.author.cookie,{clientId:randomUUID(),active:true},{origin:'https://foreign.test'})).statusCode).toBe(403);
 });
 it('cuenta mensajes por persona, acumula contactos y no genera notificaciones ni correo',async()=>{
  const f=await fixture(),p2=await crearProyectoDePrueba({especialistaId:f.specialist.id}),author2=await account('autor',p2.autorId),[c2]=await chatContacts(author2);
  const noticesBefore=(await db.select().from(notificaciones)).length,mailBefore=(await db.select().from(authorMailOutbox)).length;
  for(let i=0;i<5;i++)expect((await send(f.id,f.author.cookie,'Mensaje '+i)).statusCode).toBe(200);
  for(let i=0;i<2;i++)await send(c2!.id,author2.cookie);
  const contacts=await chatContacts(f.specialist);expect(contacts.map(c=>c.unread).sort()).toEqual([2,5]);expect(contacts.reduce((n,c)=>n+c.unread,0)).toBe(7);
  expect((await db.select().from(notificaciones)).length).toBe(noticesBefore);expect((await db.select().from(authorMailOutbox)).length).toBe(mailBefore);
 });
 it('leer descuenta solo hasta el mensaje visto y un cursor antiguo no vuelve a incrementar contadores',async()=>{
  const f=await fixture();const first=(await send(f.id,f.author.cookie,'Uno')).json().message;await send(f.id,f.author.cookie,'Dos');await send(f.id,f.author.cookie,'Tres');
  expect((await call('POST','/api/chat/conversations/'+f.id+'/read',f.specialist.cookie,{through:first.id})).statusCode).toBe(200);expect((await chatContacts(f.specialist))[0]!.unread).toBe(2);
  const page=(await call('GET','/api/chat/conversations/'+f.id+'/messages',f.specialist.cookie)).json();const last=page.messages.at(-1);await call('POST','/api/chat/conversations/'+f.id+'/read',f.specialist.cookie,{through:last.id});
  await call('POST','/api/chat/conversations/'+f.id+'/read',f.specialist.cookie,{through:first.id});expect((await chatContacts(f.specialist))[0]!.unread).toBe(0);
  const own=(await call('GET','/api/chat/conversations/'+f.id+'/messages',f.author.cookie)).json();expect(own.peerReadThrough).toBe(last.id);expect(own.messages.every((m:{mine:boolean})=>m.mine)).toBe(true);
 });
 it('los reintentos del mismo envío no duplican mensajes',async()=>{
  const f=await fixture(),key=randomUUID(),one=await send(f.id,f.author.cookie,'Uno',[],key),two=await send(f.id,f.author.cookie,'Uno',[],key);expect(one.statusCode,one.body).toBe(200);expect(two.json().message.id).toBe(one.json().message.id);expect(await db.select().from(chatMessages)).toHaveLength(1);
 });
 it('conserva especialistas anteriores y reúne libros distintos del mismo contacto',async()=>{
  const f=await fixture();await send(f.id,f.author.cookie,'Primer libro');await db.update(proyectos).set({estado:'culminado'}).where(eq(proyectos.id,f.p.id));
  const next=await account(),p2=await crearProyectoDePrueba({especialistaId:next.id}),p3=await crearProyectoDePrueba({especialistaId:f.specialist.id});await db.update(proyectos).set({autorId:f.p.autorId}).where(eq(proyectos.id,p2.id));await db.update(proyectos).set({autorId:f.p.autorId}).where(eq(proyectos.id,p3.id));
  let contacts=await chatContacts(f.author);expect(contacts).toHaveLength(2);expect(contacts.find(c=>c.id===f.id)!.projects).toHaveLength(2);expect((await send(f.id,f.author.cookie,'Seguimos en contacto')).statusCode).toBe(200);
  await db.insert(projectAssignments).values({proyectoId:p2.id,tipo:'especialista',usuarioId:next.id,finalizadoEn:new Date()});await db.insert(projectAssignments).values({proyectoId:p2.id,tipo:'especialista',usuarioId:f.specialist.id});
  contacts=await chatContacts(f.author);expect(contacts.find(c=>c.projects.some(p=>p.id===p2.id&&!p.current))).toBeTruthy();expect(contacts.find(c=>c.id===f.id)!.projects.some(p=>p.id===p2.id&&p.current)).toBe(true);
 });
 it('presencia verde exige un pulso reciente y una sesión vigente; respeta varias pestañas',async()=>{
  const f=await fixture(),client1=randomUUID(),client2=randomUUID();expect((await chatContacts(f.author))[0]!.online).toBe(false);
  for(const clientId of [client1,client2])expect((await call('POST','/api/chat/presence',f.specialist.cookie,{clientId,active:true})).statusCode).toBe(200);
  expect((await chatContacts(f.author))[0]!.online).toBe(true);await call('POST','/api/chat/presence',f.specialist.cookie,{clientId:client1,active:false});expect((await chatContacts(f.author))[0]!.online).toBe(true);
  await db.update(chatPresence).set({lastSeen:new Date(Date.now()-60000)});expect((await chatContacts(f.author))[0]!.online).toBe(false);
  await call('POST','/api/chat/presence',f.specialist.cookie,{clientId:client2,active:true});await destroySession(f.specialist.token);expect((await chatContacts(f.author))[0]!.online).toBe(false);
 });
 it('guarda adjuntos privados, protege borradores y soporta rangos para reproducción',async()=>{
  const f=await fixture(),other=await fixture(),response=await upload(f.id,f.author.cookie);expect(response.statusCode,response.body).toBe(200);const a=response.json().attachment;
  expect(a).toMatchObject({name:'foto.png',size:png.length,kind:'image'});expect(response.body).not.toContain(storage);
  expect((await call('GET',a.url,f.specialist.cookie)).statusCode).toBe(404);expect((await call('GET',a.url,other.author.cookie)).statusCode).toBe(404);
  expect((await send(other.id,other.author.cookie,'Robar',[a.id])).statusCode).toBe(400);
  expect((await send(f.id,f.author.cookie,'Una imagen',[a.id])).statusCode).toBe(200);
  const media=await call('GET',a.url,f.specialist.cookie,undefined,{range:'bytes=0-7'});expect(media.statusCode,media.body).toBe(206);expect(media.rawPayload).toEqual(png.subarray(0,8));expect(media.headers['content-range']).toBe(`bytes 0-7/${png.length}`);
  expect((await call('GET',a.url,f.specialist.cookie,undefined,{range:'bytes=99999-'})).statusCode).toBe(416);
  expect((await call('DELETE',a.url,f.author.cookie)).statusCode).toBe(409);expect((await send(f.id,f.author.cookie,'Reutilizar',[a.id])).statusCode).toBe(400);
 });
 it('rechaza formatos falsos y archivos que excedan el límite durante el streaming',async()=>{
  const f=await fixture(),before=(await readdir(storage)).length;expect((await upload(f.id,f.author.cookie,Buffer.from('<html>bad</html>'))).statusCode).toBe(415);expect((await upload(f.id,f.author.cookie,png,'image/svg+xml')).statusCode).toBe(415);
  async function* large(){yield png;for(let i=0;i<321;i++)yield Buffer.alloc(65536);}
  await expect(savePrivateMedia(Readable.from(large()),'large.png','image/png')).rejects.toMatchObject({status:413});expect((await readdir(storage)).length).toBe(before);
  expect(CHAT_LIMITS).toEqual({image:20*1024**2,audio:50*1024**2,video:200*1024**2});
 });
 it('puede retirar una subida pendiente y no entrega archivos de otra persona',async()=>{
  const f=await fixture(),a=(await upload(f.id,f.author.cookie)).json().attachment;expect((await call('DELETE',a.url,f.author.cookie)).statusCode).toBe(200);expect((await call('GET',a.url,f.author.cookie)).statusCode).toBe(404);expect(await db.select().from(chatAttachments)).toHaveLength(0);
 });
 it('respeta coautoría y revoca acceso si el autor deja de pertenecer al proyecto',async()=>{
  const f=await fixture(),coauthor=await fixture();await db.insert(proyectosAutores).values({proyectoId:f.p.id,autorId:coauthor.p.autorId});
  const contact=(await chatContacts(coauthor.author)).find(c=>c.projects.some(p=>p.id===f.p.id));expect(contact).toBeTruthy();expect((await send(contact!.id,coauthor.author.cookie)).statusCode).toBe(200);
  await db.delete(proyectosAutores).where(eq(proyectosAutores.proyectoId,f.p.id));expect((await call('GET','/api/chat/conversations/'+contact!.id+'/messages',coauthor.author.cookie)).statusCode).toBe(404);
 });
 it('pagina mensajes sin omitir los que llegaron después del cursor',async()=>{
  const f=await fixture();await db.insert(chatMessages).values(Array.from({length:56},(_,i)=>({conversationId:f.id,senderId:f.author.id,text:String(i),clientKey:randomUUID()})));
  const recent=(await call('GET','/api/chat/conversations/'+f.id+'/messages',f.specialist.cookie)).json();expect(recent.messages).toHaveLength(50);expect(recent.hasMore).toBe(true);expect(recent.messages[0].text).toBe('6');
  const old=(await call('GET','/api/chat/conversations/'+f.id+'/messages?before='+recent.messages[0].id,f.specialist.cookie)).json();expect(old.messages).toHaveLength(6);expect(old.hasMore).toBe(false);
  await send(f.id,f.author.cookie,'Nuevo');const after=(await call('GET','/api/chat/conversations/'+f.id+'/messages?after='+recent.messages.at(-1).id,f.specialist.cookie)).json();expect(after.messages.map((m:{text:string})=>m.text)).toEqual(['Nuevo']);
 });
});
describe('Libro con portada aprobada',()=>{
 it('conserva la imagen aprobada anterior hasta recibir la nueva y respeta las aprobaciones canónicas',async()=>{
  const f=await fixture(),[trace]=await db.insert(fichasTrazabilidad).values({proyectoId:f.p.id}).returning();
  const [concept1]=await db.insert(fichaDisenoPropuestas).values({fichaId:trace!.id,fechaAprobadaAutor:'2026-11-20',estado:'Aprobada por autor'}).returning();
  const url='/api/proyectos/'+f.p.id+'/book-cover?name=portada.png&mime=image/png',headers={'content-type':'application/octet-stream'};
  expect((await call('POST',url,f.specialist.cookie,png,headers)).statusCode).toBe(200);const previous=await currentBookCover(f.p.id);expect(previous!.approvalKey).toBe('concept:'+concept1!.id);
  const [concept2]=await db.insert(fichaDisenoPropuestas).values({fichaId:trace!.id,fechaAprobadaAutor:'2026-11-24',estado:'Aprobada por autor'}).returning();
  expect((await currentBookCover(f.p.id))!.id).toBe(previous!.id);
  expect((await call('POST',url,f.specialist.cookie,png,headers)).statusCode).toBe(200);expect((await currentBookCover(f.p.id))!.approvalKey).toBe('concept:'+concept2!.id);
  await db.update(fichaDisenoPropuestas).set({estado:'Feedback del autor',fechaAprobadaAutor:null}).where(eq(fichaDisenoPropuestas.id,concept2!.id));expect((await currentBookCover(f.p.id))!.id).toBe(previous!.id);
 });
 it('el Especialista sube la imagen aprobada; solo los autores del libro pueden verla',async()=>{
  const f=await fixture(),other=await fixture(),url='/api/proyectos/'+f.p.id+'/book-cover?name=portada.png&mime=image/png',headers={'content-type':'application/octet-stream'};
  expect((await call('POST',url,f.specialist.cookie,png,headers)).statusCode).toBe(409);
  await db.update(proyectos).set({propuestaPortadaUrl:'https://example.test/cover',portadaDecisionAutor:'aprobada'}).where(eq(proyectos.id,f.p.id));
  expect((await call('POST',url,other.specialist.cookie,png,headers)).statusCode).toBe(404);
  const response=await call('POST',url,f.specialist.cookie,png,headers);expect(response.statusCode,response.body).toBe(200);
  const authorUrl='/api/autor/projects/'+f.p.id+'/cover';const image=await call('GET',authorUrl,f.author.cookie);expect(image.statusCode,image.body).toBe(200);expect(image.rawPayload).toEqual(png);expect((await call('GET',authorUrl,other.author.cookie)).statusCode).toBe(404);
  const projects=(await call('GET','/api/autor/projects',f.author.cookie)).json().projects;expect(projects[0].coverUrl).toContain(authorUrl);expect(JSON.stringify(projects)).not.toContain('storageKey');
  await db.update(proyectos).set({portadaDecisionAutor:'pendiente'}).where(eq(proyectos.id,f.p.id));expect((await call('GET',authorUrl,f.author.cookie)).statusCode).toBe(404);
  expect((await call('GET','/api/autor/projects',f.author.cookie)).json().projects[0].coverUrl).toBeNull();
 });
 it('verifica las firmas de imágenes, audio y vídeo sin confiar en la extensión',()=>{
  expect(validMediaSignature(png,'image/png')).toBe(true);expect(validMediaSignature(Buffer.from('RIFF1234WAVE'),'audio/wav')).toBe(true);expect(validMediaSignature(Buffer.from('0000ftypisom'),'video/mp4')).toBe(true);expect(validMediaSignature(Buffer.from('<svg/>'),'image/png')).toBe(false);
 });
});
