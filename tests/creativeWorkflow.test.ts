import {entregarSelloDePrueba} from './helpers/fixtures.js';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import {eq} from 'drizzle-orm';
import {db} from '../server/db/client.js';
import {auditLogs,bookCovers,creativeWorkflows,creativeWorkflowFiles,direccionesCreativas,externalIntegrations,fichaDisenoPropuestas,fichasTrazabilidad,notificaciones,projectDriveFolders,projectDriveWorkspaces,proyectos,servicios} from '../server/db/schema/index.js';
import {crearAutor,crearProyectoDePrueba,crearUsuario} from './helpers/fixtures.js';
import {limpiarBaseDeDatos} from './helpers/db.js';
import {createCreativeMeetingRequest,decideCreativeRequest} from '../server/helpers/creativeRequests.js';
import {getCreativeWorkflow,runCreativeWorkflow,readCreativeWorkflowFile,type CreativeWorkflowCommand} from '../server/helpers/creativeWorkflow.js';
import {buildApp} from '../server/app.js';
import {createSession} from '../server/helpers/session.js';
import {listarPropuestasPendientesRrpp} from '../server/helpers/direccionCreativa.js';
import {listCreativeWork} from '../server/helpers/creativeInbox.js';
import {env} from '../server/config/env.js';
import {DriveIntegrationError} from '../server/modules/integrations/google-drive/errors.js';
import {creativeWorkflowCommandSchema} from '../server/helpers/creativeWorkflow.js';
import type {AuthenticatedUser} from '../server/helpers/session.js';
import type {CorporateDriveOperation} from '../server/modules/integrations/google-drive/corporate.js';
import {currentBookCover} from '../server/helpers/bookCovers.js';
import {removePrivateMedia,savePrivateMedia} from '../server/helpers/privateMedia.js';
import {creativeReady,projectWorkflowFacts} from '../server/helpers/finalPackage.js';
const pdf=(name='brief.pdf')=>({name,contentBase64:Buffer.from('%PDF-1.4\nSigned creative brief '+name).toString('base64')});
const storage={uploadFile:vi.fn(),copyFile:vi.fn(),listFolders:vi.fn(),createFolder:vi.fn(),deleteFileOrFolder:vi.fn(),getMetadata:vi.fn(async()=>({mimeType:'video/mp4',trashed:false})),importPublicVideo:vi.fn()};let integration:typeof externalIntegrations.$inferSelect;
const drive:CorporateDriveOperation=async callback=>callback({integration,storage:storage as any});
const app=buildApp({creativeDrive:drive});beforeAll(()=>app.ready());afterAll(()=>app.close());
beforeEach(async()=>{await limpiarBaseDeDatos();vi.clearAllMocks();storage.uploadFile.mockImplementation(async f=>{if(!Buffer.isBuffer(f.content))for await(const _chunk of f.content){}return {providerFileId:randomUUID(),webViewLink:'https://drive.google.com/file/d/'+randomUUID()+'/view',...f};});storage.copyFile.mockImplementation(async f=>({providerFileId:randomUUID(),webViewLink:'https://drive.google.com/file/d/'+randomUUID()+'/view',...f}));storage.listFolders.mockResolvedValue([{name:'Portada aprobada',providerFileId:'approved',parents:['design']}]);storage.deleteFileOrFolder.mockResolvedValue(undefined);});
async function fixture(){
 const specialist=await crearUsuario('especialista'),leader=await crearUsuario('lider_creativo'),rrpp=await crearUsuario('rrpp'),foreign=await crearUsuario('autor',(await crearAutor()).id);
 const p=await crearProyectoDePrueba({especialistaId:specialist.id});await db.update(servicios).set({codigo:'SE'}).where(eq(servicios.id,p.servicioId));await db.update(proyectos).set({tituloDefinitivo:'La identidad del libro',subtituloDefinitivo:null}).where(eq(proyectos.id,p.id));
 const author=await crearUsuario('autor',p.autorId);await db.insert(fichasTrazabilidad).values({proyectoId:p.id});
 const actor=(u:typeof author):AuthenticatedUser=>({id:u.id,rol:u.rol,autorId:u.autorId,nombre:u.nombre,email:u.email});
 const actors={especialista:actor(specialist),lider_creativo:actor(leader),autor:actor(author),rrpp:actor(rrpp),foreign:actor(foreign)};
 await entregarSelloDePrueba(p.id);
 const id=await createCreativeMeetingRequest(p.id,specialist.id,{meetingAt:'2026-11-01T14:00:00Z',hasBrandManual:false,socialNetworks:{},synopsis:'Una historia sobre la identidad y la memoria.',subtitleMode:'none',references:[]});await decideCreativeRequest(id,leader.id,'accept');
 const [savedIntegration]=await db.insert(externalIntegrations).values({provider:'google_drive',status:'connected',encryptedRefreshToken:'mock'}).returning();integration=savedIntegration!;
 const [ws]=await db.insert(projectDriveWorkspaces).values({projectId:p.id,integrationId:integration.id,storageContextId:integration.storageContextId,projectsRootFolderId:'root',rootFolderId:'project',rootFolderUrl:'https://drive.google.com/drive/folders/project',templateKey:'SE',templateVersion:'1',plan:[],status:'READY',readyAt:new Date()}).returning();
 await db.insert(projectDriveFolders).values({workspaceId:ws!.id,key:'DESIGN',driveFolderId:'design',driveUrl:'https://drive.google.com/drive/folders/design',displayName:'Diseño',templatePath:'Diseño',status:'READY'});
 const send=async(role:keyof typeof actors,input:Record<string,unknown>)=>{const fileId=input.action==='decide_cover'?(await getCreativeWorkflow(id,actors.lider_creativo)).proposals.find(p=>p.id===input.proposalId)?.fileId:undefined;return runCreativeWorkflow(id,{commandId:randomUUID(),fileId,...input} as CreativeWorkflowCommand,actors[role],drive);};
 const ready=async()=>{await send('especialista',{action:'meet_link',url:'https://meet.google.com/abc-defg-hij'});await send('especialista',{action:'complete_meeting'});await send('especialista',{action:'recording',url:'https://drive.google.com/file/d/recording/view'});};
 const signed=async()=>{await ready();await send('lider_creativo',{action:'submit_brief',file:pdf(),leaderSigned:true});const brief=(await getCreativeWorkflow(id,actors.autor)).data.briefs.at(-1)!;await send('autor',{action:'decide_brief',versionId:brief.id,approve:true,file:pdf('signed.pdf'),bothSigned:true});};
 return {id,p,actors,send,ready,signed};
}
describe('Guía creativa compartida y archivos aprobados',()=>{
 it('recupera la imagen antigua del mockup y completa Creativa sin pedir otra carga ni alterar aprobaciones',async()=>{
  const f=await fixture();await f.signed();await f.send('lider_creativo',{action:'submit_covers',files:[pdf('aprobada.pdf')]});const proposal=(await getCreativeWorkflow(f.id,f.actors.lider_creativo)).proposals[0]!;await f.send('rrpp',{action:'decide_cover',proposalId:proposal.id,approve:true});await f.send('autor',{action:'decide_cover',proposalId:proposal.id,approve:true});
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGZkAAAAASUVORK5CYII=','base64'),file=await savePrivateMedia(Readable.from(png),'portada-antigua.png','image/png',true);
  await db.insert(bookCovers).values({...file,projectId:f.p.id,uploadedBy:f.actors.lider_creativo.id,approvalKey:'concept:'+proposal.id});
  const cookie='panhouse_sid='+await createSession(f.actors.especialista.id),url='/api/proyectos/'+f.p.id+'/book-cover';
  try{
   expect(creativeReady(await projectWorkflowFacts(f.p.id))).toBe(false);expect((await app.inject({method:'GET',url,headers:{cookie}})).json()).toMatchObject({canArchive:true,archiveRequired:true});
   const result=await app.inject({method:'POST',url:url+'/archive',headers:{cookie},payload:{}});expect(result.statusCode,result.body).toBe(200);expect(result.json()).toMatchObject({archiveRequired:false,canArchive:false});expect(result.json().driveUrl).toContain('drive.google.com');expect(creativeReady(await projectWorkflowFacts(f.p.id))).toBe(true);
   expect(storage.uploadFile).toHaveBeenLastCalledWith(expect.objectContaining({name:'portada-antigua.png',parentFolderId:'approved'}));const count=storage.uploadFile.mock.calls.length;
   expect((await app.inject({method:'POST',url:url+'/archive',headers:{cookie},payload:{}})).statusCode).toBe(200);expect(storage.uploadFile.mock.calls.length).toBe(count);
   expect((await getCreativeWorkflow(f.id,f.actors.autor)).proposals.find(p=>p.id===proposal.id)?.authorApproved).toBe(true);
  }finally{for(const cover of await db.select().from(bookCovers).where(eq(bookCovers.projectId,f.p.id)))await removePrivateMedia(cover.storageKey);}
 });
 it('el Líder sube y reemplaza la imagen del mockup tras la aprobación de la guía y el Autor la recibe en su dashboard',async()=>{
  const f=await fixture(),other=await crearUsuario('lider_creativo');
  const cookie='panhouse_sid='+await createSession(f.actors.lider_creativo.id),authorCookie='panhouse_sid='+await createSession(f.actors.autor.id),otherCookie='panhouse_sid='+await createSession(other.id);
  const path='/api/proyectos/'+f.p.id+'/book-cover',png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGZkAAAAASUVORK5CYII=','base64');
  const upload=(session=cookie)=>app.inject({method:'POST',url:path+'?name=portada.png&mime=image/png',headers:{cookie:session,'content-type':'application/octet-stream'},payload:png});
  expect((await upload()).statusCode).toBe(409);
  await f.signed();await f.send('lider_creativo',{action:'submit_covers',files:[pdf('portada.pdf')]});const proposal=(await getCreativeWorkflow(f.id,f.actors.lider_creativo)).proposals[0]!;
  await f.send('rrpp',{action:'decide_cover',proposalId:proposal.id,approve:true});expect((await upload()).statusCode).toBe(409);
  await f.send('autor',{action:'decide_cover',proposalId:proposal.id,approve:true});
  const status=await app.inject({method:'GET',url:path,headers:{cookie}});expect(status.json().canUpload).toBe(true);expect((await upload(otherCookie)).statusCode).toBe(404);
  const stored:string[]=[];
  try{
   expect(storage.uploadFile).toHaveBeenLastCalledWith(expect.objectContaining({name:'FINAL-portada.pdf',parentFolderId:'approved'}));
   const first=await upload();expect(first.statusCode,first.body).toBe(200);stored.push((await currentBookCover(f.p.id))!.storageKey);
   expect(storage.uploadFile).toHaveBeenLastCalledWith(expect.objectContaining({name:'portada.png',mimeType:'image/png',parentFolderId:'approved',appProperties:expect.objectContaining({panhouseProjectId:f.p.id,panhouseAsset:'approved_cover_image'})}));expect(first.json().driveUrl).toContain('https://drive.google.com/file/d/');
   const second=await upload();expect(second.statusCode,second.body).toBe(200);stored.push((await currentBookCover(f.p.id))!.storageKey);expect(second.json().url).not.toBe(first.json().url);
   expect((await currentBookCover(f.p.id))!.approvalKey).toBe('concept:'+proposal.id);
   expect((await db.select().from(direccionesCreativas).where(eq(direccionesCreativas.id,f.id)))[0]).toMatchObject({resultadoFinal:'aprobado',recursoImagenUrl:second.json().driveUrl});
   const projects=await app.inject({method:'GET',url:'/api/autor/projects',headers:{cookie:authorCookie}}),coverUrl=projects.json().projects.find((p:{id:string})=>p.id===f.p.id).coverUrl;
   expect(coverUrl).toContain('/api/autor/projects/'+f.p.id+'/cover?v=');expect(coverUrl.split('?')[1]).toBe(second.json().url.split('?')[1]);
   const image=await app.inject({method:'GET',url:coverUrl,headers:{cookie:authorCookie}});expect(image.statusCode).toBe(200);expect(image.rawPayload).toEqual(png);
   expect((await app.inject({method:'GET',url:path,headers:{cookie}})).json().driveUrl).toBe(second.json().driveUrl);
   storage.uploadFile.mockRejectedValueOnce(new DriveIntegrationError('GOOGLE_UNAVAILABLE',503));
   const failed=await upload();expect(failed.statusCode).toBe(503);expect((await currentBookCover(f.p.id))!.driveUrl).toBe(second.json().driveUrl);
   expect((await app.inject({method:'GET',url:'/api/autor/projects',headers:{cookie:authorCookie}})).json().projects[0].coverUrl).toBe(coverUrl);
  }finally{await Promise.all(stored.map(removePrivateMedia));}
 });
 it('crea Portada aprobada dentro de Diseño y retira la imagen si cambia la aprobación durante la carga',async()=>{
  const f=await fixture();await db.update(proyectos).set({portadaDecisionAutor:'aprobada',propuestaPortadaUrl:'https://example.test/aprobada.pdf'}).where(eq(proyectos.id,f.p.id));
  storage.listFolders.mockResolvedValue([{name:'Portada aprobada',providerFileId:'wrong-parent',parents:['another-design']},{name:'Portada aprobada',providerFileId:'trashed',parents:['design'],trashed:true}]);
  storage.createFolder.mockResolvedValue({providerFileId:'new-approved'});
  storage.uploadFile.mockImplementationOnce(async file=>{for await(const _chunk of file.content){}await db.update(proyectos).set({portadaDecisionAutor:'pendiente'}).where(eq(proyectos.id,f.p.id));return {providerFileId:'stale-image'};});
  const cookie='panhouse_sid='+await createSession(f.actors.lider_creativo.id),png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGZkAAAAASUVORK5CYII=','base64');
  const result=await app.inject({method:'POST',url:'/api/proyectos/'+f.p.id+'/book-cover?name=portada.png&mime=image/png',headers:{cookie,'content-type':'application/octet-stream'},payload:png});
  expect(result.statusCode).toBe(409);expect(storage.createFolder).toHaveBeenCalledWith(expect.objectContaining({name:'Portada aprobada',parentFolderId:'design'}));expect(storage.uploadFile).toHaveBeenCalledWith(expect.objectContaining({parentFolderId:'new-approved'}));expect(storage.deleteFileOrFolder).toHaveBeenCalledWith('stale-image');expect(await currentBookCover(f.p.id)).toBeNull();
 });
 it.each(['autor','especialista','lider_creativo'] as const)('cambio propuesto por %s necesita a los otros dos y conserva fecha hasta la última aprobación',async proposer=>{
  const f=await fixture(),old=(await getCreativeWorkflow(f.id,f.actors.autor)).data.meetingAt;await f.send(proposer,{action:'propose_change',meetingAt:'2027-01-10T14:30:00Z',reason:'Horario acordado para la nueva reunión'});
  const change=(await getCreativeWorkflow(f.id,f.actors.autor)).data.changes[0]!;await expect(f.send(proposer,{action:'decide_change',changeId:change.id,approve:true})).rejects.toMatchObject({status:403});
  const others=(['autor','especialista','lider_creativo'] as const).filter(r=>r!==proposer);await f.send(others[0]!,{action:'decide_change',changeId:change.id,approve:true});expect((await getCreativeWorkflow(f.id,f.actors.autor)).data.meetingAt).toBe(old);
  await f.send(others[1]!,{action:'decide_change',changeId:change.id,approve:true});expect((await getCreativeWorkflow(f.id,f.actors.autor)).data).toMatchObject({meetingAt:'2027-01-10T14:30:00Z',changes:[{status:'approved'}]});expect(storage.uploadFile).not.toHaveBeenCalled();
 });
 it('rechazo mantiene horario, bloquea doble respuesta y una reunión terminada no cambia horario',async()=>{
  const f=await fixture();await f.send('autor',{action:'propose_change',meetingAt:'2027-01-10T14:30:00Z',reason:'Necesito cambiar mi disponibilidad'});const change=(await getCreativeWorkflow(f.id,f.actors.autor)).data.changes[0]!;
  await f.send('lider_creativo',{action:'decide_change',changeId:change.id,approve:false});await expect(f.send('especialista',{action:'decide_change',changeId:change.id,approve:true})).rejects.toMatchObject({status:409});expect((await getCreativeWorkflow(f.id,f.actors.autor)).data.meetingAt).toBe('2026-11-01T14:00:00Z');
  await f.ready();await expect(f.send('autor',{action:'propose_change',meetingAt:'2027-01-10T14:30:00Z',reason:'Cambio posterior al cierre'})).rejects.toMatchObject({status:409});
 });
 it('solo Especialista comparte Meet, termina y archiva grabación; firma es obligatoria y versiones rechazadas no llegan a Drive',async()=>{
  const f=await fixture();await expect(f.send('lider_creativo',{action:'complete_meeting'})).rejects.toMatchObject({status:403});await expect(f.send('especialista',{action:'recording',url:'https://drive.google.com/file/d/recording/view'})).rejects.toMatchObject({status:409});await expect(f.send('lider_creativo',{action:'submit_brief',file:pdf(),leaderSigned:true})).rejects.toMatchObject({status:409});await f.ready();expect(storage.copyFile).toHaveBeenCalledWith(expect.objectContaining({parentFolderId:'design'}));
  await f.send('lider_creativo',{action:'submit_brief',file:pdf(),leaderSigned:true});let view=await getCreativeWorkflow(f.id,f.actors.autor),first=view.data.briefs.at(-1)!;expect(storage.uploadFile).not.toHaveBeenCalled();await expect(f.send('autor',{action:'decide_brief',versionId:first.id,approve:true})).rejects.toMatchObject({status:400});
  await f.send('autor',{action:'decide_brief',versionId:first.id,approve:false,feedback:'Cambiar la propuesta de tono del libro'});await f.send('lider_creativo',{action:'submit_brief',file:pdf('v2.pdf'),leaderSigned:true});view=await getCreativeWorkflow(f.id,f.actors.autor);const next=view.data.briefs.at(-1)!;expect(view.data.briefs[0]?.feedback).toContain('tono');
  await expect(f.send('autor',{action:'decide_brief',versionId:first.id,approve:true,file:pdf(),bothSigned:true})).rejects.toMatchObject({status:409});await f.send('autor',{action:'decide_brief',versionId:next.id,approve:true,file:pdf('both-signed.pdf'),bothSigned:true});expect(storage.uploadFile).toHaveBeenCalledTimes(1);expect(storage.uploadFile).toHaveBeenCalledWith(expect.objectContaining({name:'both-signed.pdf',parentFolderId:'design'}));expect((await getCreativeWorkflow(f.id,f.actors.autor)).data.briefs.at(-1)?.status).toBe('approved');
 });
 it('brief, revisión del Autor y portadas avanzan sin grabación; el Especialista puede cargarla después sin perder las entregas',async()=>{
  const f=await fixture();expect((await listCreativeWork(f.actors.lider_creativo.id)).items[0]?.actionable).toBe(false);
  await f.send('especialista',{action:'meet_link',url:'https://meet.google.com/abc-defg-hij'});await f.send('especialista',{action:'complete_meeting'});
  expect((await listCreativeWork(f.actors.lider_creativo.id)).items[0]).toMatchObject({type:'BRIEF',actionable:true});
  await f.send('lider_creativo',{action:'submit_brief',file:pdf(),leaderSigned:true});let brief=(await getCreativeWorkflow(f.id,f.actors.autor)).data.briefs.at(-1)!;
  expect((await listCreativeWork(f.actors.lider_creativo.id)).items[0]).toMatchObject({waitingOn:'AUTHOR',actionable:false});
  await f.send('autor',{action:'decide_brief',versionId:brief.id,approve:false,feedback:'Cambiar los colores de la propuesta'});expect((await listCreativeWork(f.actors.lider_creativo.id)).items[0]).toMatchObject({type:'BRIEF_ADJUSTMENT',actionable:true});
  await f.send('lider_creativo',{action:'submit_brief',file:pdf('v2.pdf'),leaderSigned:true});brief=(await getCreativeWorkflow(f.id,f.actors.autor)).data.briefs.at(-1)!;
  await f.send('autor',{action:'decide_brief',versionId:brief.id,approve:true,file:pdf('signed.pdf'),bothSigned:true});expect((await listCreativeWork(f.actors.lider_creativo.id)).items[0]).toMatchObject({type:'CONCEPTS',actionable:true});
  await f.send('lider_creativo',{action:'submit_covers',files:[{...pdf('idea1.pdf'),description:'Primera propuesta'},{...pdf('idea2.pdf'),description:'Segunda propuesta'}]});
  const before=await getCreativeWorkflow(f.id,f.actors.lider_creativo);expect(before.data.recordingUrl).toBeUndefined();expect(before.data.recordingOmitted).toBeUndefined();expect((await db.select().from(direccionesCreativas))[0]?.enlaceGrabacion).toBeNull();expect(storage.copyFile).not.toHaveBeenCalled();
  await f.send('especialista',{action:'recording',url:'https://drive.google.com/file/d/late-recording/view'});const after=await getCreativeWorkflow(f.id,f.actors.lider_creativo);
  expect(after.data.recordingUrl).toContain('drive.google.com');expect(after.data.briefs).toEqual(before.data.briefs);expect(after.proposals).toEqual(before.proposals);expect(storage.copyFile).toHaveBeenCalledWith(expect.objectContaining({parentFolderId:'design'}));
 });
 it('portadas pasan RRPP → Autor; cambios del Autor exigen de nuevo RRPP y el archivo previo no se filtra',async()=>{
  const f=await fixture();await f.signed();await f.send('lider_creativo',{action:'submit_covers',files:[{...pdf('idea1.pdf'),description:'Primera propuesta'},{...pdf('idea2.pdf'),description:'Segunda propuesta'}]});let leader=await getCreativeWorkflow(f.id,f.actors.lider_creativo),p=leader.proposals[0]!;
  expect((await getCreativeWorkflow(f.id,f.actors.autor)).proposals).toHaveLength(0);await expect(readCreativeWorkflowFile(f.id,p.fileId,f.actors.autor)).rejects.toMatchObject({status:404});await expect(f.send('autor',{action:'decide_cover',proposalId:p.id,approve:true})).rejects.toMatchObject({status:409});
  await f.send('rrpp',{action:'decide_cover',proposalId:p.id,approve:false,feedback:'Necesitamos otras propuestas de portada'});await f.send('lider_creativo',{action:'revise_cover',proposalId:p.id,file:pdf('rrpp-v2.pdf'),description:'Portada nueva'});await f.send('rrpp',{action:'decide_cover',proposalId:p.id,approve:true});expect(storage.uploadFile).toHaveBeenLastCalledWith(expect.objectContaining({name:'RRPP-rrpp-v2.pdf',parentFolderId:'approved'}));
  const reviewed=(await getCreativeWorkflow(f.id,f.actors.autor)).proposals[0]!;await f.send('autor',{action:'decide_cover',proposalId:p.id,approve:false,feedback:'Quiero cambiar los colores principales'});await f.send('lider_creativo',{action:'revise_cover',proposalId:p.id,file:pdf('author-v3.pdf'),description:'Colores ajustados'});
  expect((await getCreativeWorkflow(f.id,f.actors.autor)).proposals).toHaveLength(0);await expect(readCreativeWorkflowFile(f.id,reviewed.fileId,f.actors.autor)).rejects.toMatchObject({status:404});await expect(f.send('autor',{action:'decide_cover',proposalId:p.id,approve:true})).rejects.toMatchObject({status:409});
  await f.send('rrpp',{action:'decide_cover',proposalId:p.id,approve:true});await expect(f.send('autor',{action:'decide_cover',proposalId:p.id,fileId:reviewed.fileId,approve:true})).rejects.toMatchObject({status:409});await f.send('autor',{action:'decide_cover',proposalId:p.id,approve:true});expect(storage.uploadFile).toHaveBeenLastCalledWith(expect.objectContaining({name:'FINAL-author-v3.pdf',parentFolderId:'approved'}));expect((await getCreativeWorkflow(f.id,f.actors.autor)).proposals[0]?.authorApproved).toBe(true);
  expect(await listarPropuestasPendientesRrpp()).toHaveLength(0);
  await expect(f.send('rrpp',{action:'decide_cover',proposalId:leader.proposals[1]!.id,approve:true})).rejects.toMatchObject({status:409});
 });
 it.each([1,2,3])('recibe %i portada(s) sin descripción; una sola pasa a RRPP y puede corregirse y aprobarse sin exigir otra',async count=>{
  const f=await fixture();await f.signed();const cookie='panhouse_sid='+await createSession(f.actors.lider_creativo.id);
  const call=(body:Record<string,unknown>)=>app.inject({method:'POST',url:'/api/creative-workflow/'+f.id+'/commands',headers:{cookie},payload:{commandId:randomUUID(),...body}});
  const files=Array.from({length:count},(_,i)=>pdf('portada'+(i+1)+'.pdf'));
  for(const invalid of [[],Array.from({length:4},()=>pdf('portada.pdf'))])expect((await call({action:'submit_covers',files:invalid})).statusCode).toBe(400);
  expect((await call({action:'submit_covers',files})).statusCode).toBe(200);let view=await getCreativeWorkflow(f.id,f.actors.lider_creativo);
  const rrppCookie='panhouse_sid='+await createSession(f.actors.rrpp.id);const dashboard=await app.inject({method:'GET',url:'/api/rrpp/dashboard',headers:{cookie:rrppCookie}});expect(dashboard.statusCode).toBe(200);
  expect(dashboard.json().conceptos).toEqual([expect.objectContaining({proyecto:expect.objectContaining({id:f.p.id,titulo:'La identidad del libro'}),propuestas:expect.arrayContaining([expect.objectContaining({descripcion:'portada1.pdf'})])})]);
  expect(dashboard.json().actividad[0]).toMatchObject({contexto:'conceptos',titulo:'Propuestas de portada recibidas del Líder Creativo'});
  expect((await db.select().from(notificaciones).where(eq(notificaciones.rolDestino,'rrpp'))).at(-1)?.targetPath).toBe('/rrpp/proyectos?proyecto='+f.p.id+'&tab=conceptos');
  expect(view.proposals).toHaveLength(count);expect(view.proposals.map(p=>p.description).sort()).toEqual(files.map(f=>f.name).sort());expect((await listCreativeWork(f.actors.lider_creativo.id)).items[0]).toMatchObject({waitingOn:'RRPP',actionable:false});
  if(count===1){
   const p=view.proposals[0]!;await f.send('rrpp',{action:'decide_cover',proposalId:p.id,approve:false,feedback:'Cambiar los colores de la portada'});
   expect((await call({action:'revise_cover',proposalId:p.id,file:pdf('portada-corregida.pdf')})).statusCode).toBe(200);view=await getCreativeWorkflow(f.id,f.actors.lider_creativo);expect(view.proposals).toHaveLength(1);expect(view.proposals[0]?.description).toBe('portada-corregida.pdf');
   await f.send('rrpp',{action:'decide_cover',proposalId:p.id,approve:true});await f.send('autor',{action:'decide_cover',proposalId:p.id,approve:true});expect((await getCreativeWorkflow(f.id,f.actors.autor)).proposals[0]?.authorApproved).toBe(true);
  }
 });
 it('fallo de Drive no aprueba el brief ni deja archivo firmado; reintento es idempotente y lectura tiene scope',async()=>{
  const f=await fixture();await f.ready();await f.send('lider_creativo',{action:'submit_brief',file:pdf(),leaderSigned:true});const versionId=(await getCreativeWorkflow(f.id,f.actors.autor)).data.briefs[0]!.id;
  storage.uploadFile.mockRejectedValueOnce(Error('Drive unavailable'));const command:CreativeWorkflowCommand={action:'decide_brief',commandId:randomUUID(),versionId,approve:true,file:pdf('signed.pdf'),bothSigned:true};await expect(runCreativeWorkflow(f.id,command,f.actors.autor,drive)).rejects.toThrow('Drive unavailable');expect((await getCreativeWorkflow(f.id,f.actors.autor)).data.briefs[0]?.status).toBe('pending');expect((await db.select().from(creativeWorkflowFiles)).filter(f=>f.kind==='signed_brief')).toHaveLength(0);
  await runCreativeWorkflow(f.id,command,f.actors.autor,drive);const calls=storage.uploadFile.mock.calls.length;await runCreativeWorkflow(f.id,command,f.actors.autor,drive);expect(storage.uploadFile).toHaveBeenCalledTimes(calls);await expect(getCreativeWorkflow(f.id,f.actors.foreign)).rejects.toMatchObject({status:404});
 });
 it('recibe un video local en Diseño y rechaza un archivo que finge ser video',async()=>{
  const f=await fixture();await f.send('especialista',{action:'meet_link',url:'https://meet.google.com/abc-defg-hij'});await f.send('especialista',{action:'complete_meeting'});
  await expect(f.send('especialista',{action:'recording',file:pdf('fake.mp4')})).rejects.toMatchObject({status:400});expect(storage.uploadFile).not.toHaveBeenCalled();
  const video={name:'reunion.mp4',contentBase64:Buffer.from([0,0,0,24,102,116,121,112,109,112,52,50,0,0,0,0]).toString('base64')};await f.send('especialista',{action:'recording',file:video});expect(storage.uploadFile).toHaveBeenCalledWith(expect.objectContaining({name:'reunion.mp4',mimeType:'video/mp4',parentFolderId:'design'}));expect((await getCreativeWorkflow(f.id,f.actors.autor)).data.recordingUrl).toContain('drive.google.com');
 });
 it('omitir grabación en desarrollo conserva un marcador explícito y no toca Drive ni inventa archivos',async()=>{
  const f=await fixture();await f.send('especialista',{action:'meet_link',url:'https://meet.google.com/abc-defg-hij'});await f.send('especialista',{action:'complete_meeting'});expect((await listCreativeWork(f.actors.lider_creativo.id)).items[0]?.actionable).toBe(true);
  const neverDrive=vi.fn(async()=>{throw Error('Omission must not call Drive');}) as CorporateDriveOperation,command:CreativeWorkflowCommand={action:'recording',commandId:randomUUID(),omitUpload:true};
  await expect(runCreativeWorkflow(f.id,command,f.actors.lider_creativo,neverDrive)).rejects.toMatchObject({status:403});await runCreativeWorkflow(f.id,command,f.actors.especialista,neverDrive);await runCreativeWorkflow(f.id,command,f.actors.especialista,neverDrive);expect(neverDrive).not.toHaveBeenCalled();
  const guide=await getCreativeWorkflow(f.id,f.actors.especialista);expect(guide.data.recordingOmitted).toBe(true);expect(guide.data.recordingUrl).toBeUndefined();expect((await db.select().from(direccionesCreativas))[0]?.enlaceGrabacion).toBeNull();expect((await listCreativeWork(f.actors.lider_creativo.id)).items[0]?.actionable).toBe(true);
  const events=(await db.select().from(auditLogs)).filter(a=>a.accion==='CREATIVE_WORKFLOW_RECORDING');expect(events).toHaveLength(1);expect(events[0]?.detalles).toMatchObject({omitUpload:true});expect(await db.select().from(creativeWorkflowFiles)).toHaveLength(0);
  await f.send('lider_creativo',{action:'submit_brief',file:pdf(),leaderSigned:true});expect((await getCreativeWorkflow(f.id,f.actors.autor)).data.briefs).toHaveLength(1);
  const video={name:'reunion-real.mp4',contentBase64:Buffer.from([0,0,0,24,102,116,121,112,109,112,52,50,0,0,0,0]).toString('base64')};await f.send('especialista',{action:'recording',file:video});expect((await getCreativeWorkflow(f.id,f.actors.autor)).data.recordingOmitted).toBeUndefined();expect((await getCreativeWorkflow(f.id,f.actors.autor)).data.recordingUrl).toContain('drive.google.com');
 });
 it('producción rechaza la omisión y cada entrega exige exactamente un origen',async()=>{
  const f=await fixture(),command={action:'recording' as const,commandId:randomUUID(),omitUpload:true as const};const original=env.NODE_ENV;try{env.NODE_ENV='production';await expect(runCreativeWorkflow(f.id,command,f.actors.especialista,drive)).rejects.toMatchObject({status:403});}finally{env.NODE_ENV=original;}
  for(const extra of [{url:'https://drive.google.com/file/d/video/view'}, {file:pdf('video.mp4')}])expect(creativeWorkflowCommandSchema.safeParse({...command,...extra}).success).toBe(false);expect(creativeWorkflowCommandSchema.safeParse({action:'recording',commandId:randomUUID()}).success).toBe(false);expect((await getCreativeWorkflow(f.id,f.actors.especialista)).data.recordingOmitted).toBeUndefined();
 });
 it('importa un video público de Drive si la API no puede acceder a él y conserva la clave de recurso',async()=>{
  const f=await fixture();await f.send('especialista',{action:'meet_link',url:'https://meet.google.com/abc-defg-hij'});await f.send('especialista',{action:'complete_meeting'});storage.getMetadata.mockRejectedValueOnce(new DriveIntegrationError('DRIVE_ACCESS_DENIED'));storage.importPublicVideo.mockResolvedValueOnce({providerFileId:'imported-video',webViewLink:'https://drive.google.com/file/d/imported-video/view'});
  await f.send('especialista',{action:'recording',url:'https://drive.google.com/file/d/public-video/view?resourcekey=valid-key'});expect(storage.importPublicVideo).toHaveBeenCalledWith(expect.objectContaining({fileId:'public-video',resourceKey:'valid-key',parentFolderId:'design'}));expect((await getCreativeWorkflow(f.id,f.actors.especialista)).data.recordingUrl).toContain('imported-video');
 });
 it('rutas validan identidad, Meet y campos estrictos; endpoints antiguos no eluden reunión ni firma',async()=>{
  const f=await fixture();const cookie='panhouse_sid='+await createSession(f.actors.especialista.id);const call=(url:string,payload:unknown)=>app.inject({method:'POST',url,headers:{cookie},payload:payload as object});
  for(const url of ['https://example.com/meet','https://meet.google.com.evil.test/abc-defg-hij','javascript:alert(1)'])expect((await call('/api/creative-workflow/'+f.id+'/commands',{action:'meet_link',commandId:randomUUID(),url})).statusCode).toBe(400);
  expect((await call('/api/creative-workflow/'+f.id+'/commands',{action:'meet_link',commandId:randomUUID(),url:'https://meet.google.com/abc-defg-hij',spoofedRole:'lider_creativo'})).statusCode).toBe(400);
  const leaderCookie='panhouse_sid='+await createSession(f.actors.lider_creativo.id);expect((await app.inject({method:'PATCH',url:'/api/direccion-creativa/'+f.id+'/reunion',headers:{cookie:leaderCookie},payload:{realizada:true}})).statusCode).toBe(409);
  const authorCookie='panhouse_sid='+await createSession(f.actors.autor.id);expect((await app.inject({method:'GET',url:'/api/autor/creative-workflow/'+f.id,headers:{cookie:authorCookie}})).statusCode).toBe(200);expect((await app.inject({method:'GET',url:'/api/creative-workflow/'+f.id,headers:{cookie:authorCookie}})).statusCode).toBe(403);
 });
});
