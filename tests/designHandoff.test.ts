import {randomUUID} from 'node:crypto';
import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import {eq,sql} from 'drizzle-orm';
import {db} from '../server/db/client.js';
import {approvalRequests,users,bookCovers,correcciones,designContacts,designHandoffs,direccionesCreativas,disenos,disenoVersiones,externalIntegrations,fichaDisenoPropuestas,fichasTrazabilidad,projectDriveFolders,projectDriveWorkspaces,proyectos,workItems} from '../server/db/schema/index.js';
import {assignValidator,validationDetail,startValidation,uploadValidation,decideValidation,readValidationFile,listValidations} from '../server/helpers/validaciones.js';
import {deliverDesignSlack} from '../server/helpers/designSlack.js';
import {readEditorialPrivateFile} from '../server/helpers/editorialPrivateFiles.js';
import {editorialPackageRequirements,projectWorkflowFacts} from '../server/helpers/finalPackage.js';
import {crearProyectoDePrueba,crearUsuario} from './helpers/fixtures.js';
import {limpiarBaseDeDatos} from './helpers/db.js';
import {createSession} from '../server/helpers/session.js';
import {buildApp} from '../server/app.js';
import {DriveIntegrationError} from '../server/modules/integrations/google-drive/errors.js';
import type {CorporateDriveOperation} from '../server/modules/integrations/google-drive/corporate.js';
const pdf=(name='original.pdf')=>({name,contentBase64:Buffer.from('%PDF-1.4\n'+name).toString('base64')});
const docx={name:'entrega.docx',contentBase64:Buffer.from('PK\x03\x04 Word document').toString('base64')};
const remote=new Map<string,{name:string;mimeType:string;content:Buffer}>();
let integration:typeof externalIntegrations.$inferSelect;
const storage={
 listFolders:vi.fn(async()=>[]),createFolder:vi.fn(async(input:any)=>({providerFileId:'folder-'+randomUUID(),webViewLink:null,...input})),
 uploadFile:vi.fn(async(input:any)=>{const id='file-'+randomUUID();remote.set(id,input);return {providerFileId:id,webViewLink:'https://drive.google.com/file/d/'+id+'/view'};}),
 pinAuthorRevision:vi.fn(async(id:string)=>({revisionId:'revision-1',mimeType:remote.get(id)!.mimeType})),
 readAuthorRevision:vi.fn(async(id:string,revision:string)=>{expect(revision).toBe('revision-1');return remote.get(id)!.content;}),
 deleteFileOrFolder:vi.fn(async(id:string)=>{remote.delete(id);}),
};
const drive:CorporateDriveOperation=async work=>work({integration,storage:storage as any});
const slackSend=vi.fn(async()=>{});const app=buildApp({creativeDrive:drive,validationDrive:drive,designSlackSend:slackSend});beforeAll(()=>app.ready());afterAll(()=>app.close());
beforeEach(async()=>{await limpiarBaseDeDatos();vi.clearAllMocks();remote.clear();});
async function fixture(){
 const specialist=await crearUsuario('especialista'),other=await crearUsuario('especialista'),p=await crearProyectoDePrueba({especialistaId:specialist.id});
 const author=await crearUsuario('autor'),chief=await crearUsuario('jefe_area'),validator=await crearUsuario('validador');await db.update(users).set({autorId:p.autorId}).where(eq(users.id,author.id));const authorCookie='panhouse_sid='+await createSession(author.id);
 await db.update(proyectos).set({tituloDefinitivo:'La forma de la historia'}).where(eq(proyectos.id,p.id));
 const [f]=await db.insert(fichasTrazabilidad).values({proyectoId:p.id}).returning(),[cw]=await db.insert(workItems).values({proyectoId:p.id,tipo:'direccion_creativa',estado:'completado'}).returning();
 const [creative]=await db.insert(direccionesCreativas).values({proyectoId:p.id,workItemId:cw!.id,tipo:'concepto_portada',resultadoFinal:'aprobado',briefEnlace:'https://drive.google.com/file/d/brief-approved-123/view',fechaBriefAprobadoAutor:'2026-12-01',recursoConceptoPdfUrl:'https://drive.google.com/file/d/approved-cover-pdf-123/view',recursoImagenUrl:'https://drive.google.com/file/d/approved-cover-image-123/view'}).returning();
 const [proposal]=await db.insert(fichaDisenoPropuestas).values({fichaId:f!.id,direccionCreativaId:creative!.id,fechaAprobadaAutor:'2026-12-01',fechaAprobadaRrpp:'2026-12-01',estado:'Aprobada por autor'}).returning();
 await db.insert(bookCovers).values({projectId:p.id,uploadedBy:specialist.id,approvalKey:'concept:'+proposal!.id,name:'portada.png',mime:'image/png',size:8,storageKey:randomUUID(),sha256:'mock',driveUrl:'https://drive.google.com/file/d/approved-cover-image-123/view'});
 const [correctionWork]=await db.insert(workItems).values({proyectoId:p.id,tipo:'correccion',estado:'completado'}).returning(),[correction]=await db.insert(correcciones).values({proyectoId:p.id,workItemId:correctionWork!.id,alcance:'tripa_completa',fechaEntrega:'2026-12-01',controlCambiosUrl:'https://drive.google.com/revisada',corregidoUrl:'https://drive.google.com/corregida'}).returning();
 [integration]=await db.insert(externalIntegrations).values({provider:'google_drive',status:'connected',encryptedRefreshToken:'mock'}).returning() as [typeof externalIntegrations.$inferSelect];
 const [ws]=await db.insert(projectDriveWorkspaces).values({projectId:p.id,integrationId:integration.id,storageContextId:integration.storageContextId,projectsRootFolderId:'root',rootFolderId:'project',rootFolderUrl:'https://drive.google.com/drive/folders/project',templateKey:'SE',templateVersion:'1',plan:[],status:'READY',readyAt:new Date()}).returning();
 await db.insert(projectDriveFolders).values({workspaceId:ws!.id,key:'DESIGN',driveFolderId:'design',driveUrl:'https://drive.google.com/drive/folders/design',displayName:'Diseño',templatePath:'Diseño',status:'READY'});
 remote.set('approved-cover-pdf-123',{name:'Portada aprobada.pdf',mimeType:'application/pdf',content:Buffer.from('%PDF-approved')});remote.set('approved-cover-image-123',{name:'portada.png',mimeType:'image/png',content:Buffer.from('approved-image')});
 const cookie='panhouse_sid='+await createSession(specialist.id),otherCookie='panhouse_sid='+await createSession(other.id),base='/api/proyectos/'+p.id+'/design-handoff';
 const staff=(method:'GET'|'POST',path='',body?:unknown,session=cookie)=>app.inject({method,url:base+path,headers:{cookie:session},...(body?{payload:body as any}:{})});
 const selectDesigner=async()=>{let [contact]=await db.select().from(designContacts);if(!contact)[contact]=await db.insert(designContacts).values({name:'Designer QA',slackUserId:'U1234567890'}).returning();const r=await staff('POST','/disenador',{designerId:contact!.id});expect(r.statusCode,r.body).toBe(200);};
 const prepare=async()=>{if(!(await staff('GET')).json().designerId)await selectDesigner();for(const slot of ['sample','manuscript','synopsis']){const r=await staff('POST','/archivos/'+slot,{requestKey:randomUUID(),file:slot==='synopsis'?docx:pdf()});expect(r.statusCode,r.body).toBe(200);}};
 const issue=async()=>{const r=await staff('POST','/enlace',{});expect(r.statusCode,r.body).toBe(200);const [id,token]=new URL(r.json().url).hash.slice(1).split('.');return {id:id!,token:token!};};
 const decide=async(id:string,decision:'approved'|'changes_requested',feedback?:string,file?:{name:string;contentBase64:string})=>app.inject({method:'POST',url:'/api/autor/approvals/'+id+'/design-decision',headers:{cookie:authorCookie},payload:{decision,feedback,file}});
 return {p,specialist,author,chief,validator,decide,authorCookie,creative:creative!,correction:correction!,correctionWork:correctionWork!,staff,prepare,selectDesigner,issue,otherCookie};
}
const external=(id:string,token:string,method:'GET'|'POST',path='',body?:unknown,origin?:string)=>app.inject({method,url:'/api/externo/diseno/'+id+path,headers:{authorization:'Bearer '+token,...(origin?{origin}:{})},...(body?{payload:body as any}:{})});
describe('Diseño · preparación, enlace y V0',()=>{
 it('exige Creativa y Corrección completas, mantiene el proyecto aislado y no admite enlaces sin todos los archivos',async()=>{
  const f=await fixture();expect((await f.staff('GET','',undefined,f.otherCookie)).statusCode).toBe(403);
  await db.update(correcciones).set({fechaEntrega:null}).where(eq(correcciones.id,f.correction.id));expect((await f.staff('GET')).json().ready).toBe(false);
  expect((await f.staff('POST','/archivos/sample',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(409);
  await db.update(correcciones).set({fechaEntrega:'2026-12-01'}).where(eq(correcciones.id,f.correction.id));expect((await f.staff('GET')).json().ready).toBe(true);
  await f.selectDesigner();await f.staff('POST','/archivos/sample',{requestKey:randomUUID(),file:pdf()});const missing=await f.staff('POST','/enlace',{});expect(missing.statusCode).toBe(400);expect(missing.json().error).toContain('Sinopsis de contraportada');
  expect(await db.select().from(disenos)).toHaveLength(0);
 });
 it('archiva la muestra y los dos documentos en sus carpetas y genera un enlace con cinco descargas sin cuenta',async()=>{
  const f=await fixture();await f.prepare();
  const folders=await db.select().from(projectDriveFolders),input=folders.find(f=>f.key==='DESIGN_LAYOUT_INPUT')!,sample=folders.find(f=>f.key==='DESIGN_SAMPLE')!;
  expect(input.parentFolderKey).toBe('DESIGN');expect(storage.uploadFile).toHaveBeenCalledWith(expect.objectContaining({name:'Tripa completa para diagramar.pdf',parentFolderId:input.driveFolderId}));expect(storage.uploadFile).toHaveBeenCalledWith(expect.objectContaining({name:'Sinopsis de contraportada.docx',parentFolderId:input.driveFolderId}));expect(storage.uploadFile).toHaveBeenCalledWith(expect.objectContaining({name:'Muestra de diagramación.pdf',parentFolderId:sample.driveFolderId}));
  const {id,token}=await f.issue();expect((await f.issue()).id).toBe(id);expect(await db.select().from(disenos)).toHaveLength(3);
  const view=await external(id,token,'GET');expect(view.statusCode,view.body).toBe(200);expect(Object.keys(view.json().files)).toHaveLength(3);expect(view.body).not.toMatch(/linkNonce|approvalKey|driveFileId|revisionId|designerUrl":"https/);
  for(const slot of ['sample','coverPdf','coverImage']){const file=await external(id,token,'GET','/archivos/'+slot);expect(file.statusCode,file.body).toBe(200);expect(file.headers['content-disposition']).toContain('attachment');expect(file.rawPayload.length).toBeGreaterThan(0);}
  expect((await external(id,'0'.repeat(64),'GET')).statusCode).toBe(404);expect((await external(randomUUID(),token,'GET')).statusCode).toBe(404);
  expect((await f.staff('POST','/archivos/sample',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(409);
 });
});
async function begin(){const f=await fixture();await f.prepare();const access=await f.issue();expect((await external(access.id,access.token,'POST','/iniciar',{})).statusCode).toBe(200);return {...f,...access};}
async function initialApproved(f:Awaited<ReturnType<typeof begin>>){for(const slot of ['cover','sample']){expect((await external(f.id,f.token,'POST','/entregas/'+slot,{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(200);}const approvals=await db.select().from(approvalRequests);for(const r of approvals){const result=await f.decide(r.id,'approved');expect(result.statusCode,result.body).toBe(200);}}
async function manuscriptStage(){const f=await begin();await initialApproved(f);expect((await external(f.id,f.token,'POST','/completar',{confirm:true})).statusCode).toBe(200);expect((await f.staff('POST','/continuar',{})).statusCode).toBe(200);expect((await f.staff('POST','/solicitar-validador',{})).statusCode).toBe(200);await assignValidator(f.id,f.validator.id,undefined,f.chief);return f;}
describe('Diseño · Autor y Validador por etapas',()=>{
 it('continúa al aprobar ambos sin confirmación del diseñador y envía una sola bienvenida nueva por Slack',async()=>{
  const f=await begin();await initialApproved(f);expect((await f.staff('GET')).json().designerContinued).toBe(false);
  const welcome=await external(f.id,f.token,'GET');expect(welcome.json().stage).toBe('manuscript_welcome');expect(welcome.json().files.manuscript).toBeUndefined();
  expect((await f.staff('POST','/continuar',{})).statusCode).toBe(200);expect((await f.staff('POST','/continuar',{})).statusCode).toBe(200);expect((await f.staff('GET')).json().stage).toBe('validator_request');
  vi.stubEnv('SLACK_BOT_TOKEN','test');const send=vi.fn(async(_destination:string,_message:string)=>{});try{await deliverDesignSlack(send);const invitations=send.mock.calls.filter((args:any)=>args[1].includes('Descarga la tripa'));expect(invitations).toHaveLength(1);expect(invitations[0]![1]).toContain('/externo/diseno?fase=tripa#');}finally{vi.unstubAllEnvs();}
 });
 it('muestra la guía al Validador asignado antes de V0 y revoca su acceso al reasignar',async()=>{
  const f=await begin();await initialApproved(f);await f.staff('POST','/continuar',{});await f.staff('POST','/solicitar-validador',{});
  expect(await listValidations(f.validator)).toHaveLength(0);await assignValidator(f.id,f.validator.id,undefined,f.chief);
  const inbox=await listValidations(f.validator);expect(inbox).toHaveLength(1);expect(inbox[0]).toMatchObject({id:f.id,waitingForDesign:true,status:'Esperando archivos del diseñador'});
  expect(await db.select().from(disenoVersiones)).toHaveLength(2);expect(await validationDetail(f.id,f.validator)).toMatchObject({waitingForDesign:true,started:false,materials:[],canApprove:false});await startValidation(f.id,f.validator);expect((await validationDetail(f.id,f.validator)).started).toBe(true);
  const replacement=await crearUsuario('validador');await assignValidator(f.id,replacement.id,undefined,f.chief);expect(await listValidations(f.validator)).toHaveLength(0);await expect(validationDetail(f.id,f.validator)).rejects.toThrow('Validación no encontrada');await expect(startValidation(f.id,f.validator)).rejects.toThrow('Validación no encontrada');expect((await validationDetail(f.id,replacement)).started).toBe(false);
  expect((await f.staff('GET')).json().validator.name).toBe(replacement.nombre);
 });
 it.each([false,true])('acepta V0 antes de asignar, con solicitud previa=%s, y Jefatura asigna la versión real',async(requestFirst)=>{
  const f=await begin();await initialApproved(f);await external(f.id,f.token,'POST','/completar',{confirm:true});
  if(requestFirst){await f.staff('POST','/continuar',{});await f.staff('POST','/solicitar-validador',{});}
  const sent=await external(f.id,f.token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:docx});expect(sent.statusCode,sent.body).toBe(200);expect(await listValidations(f.validator)).toHaveLength(0);
  if(!requestFirst){await f.staff('POST','/continuar',{});expect((await f.staff('POST','/solicitar-validador',{})).statusCode).toBe(200);}
  const [row]=await db.select().from(designHandoffs),version=row!.journey!.manuscriptVersions![0]!;const requests=await listValidations(f.chief,f.p.id);expect(requests.filter(i=>i.requested)).toHaveLength(1);expect(requests[0]!.id).toBe(version.validationId);
  await assignValidator(f.id,f.validator.id,undefined,f.chief);expect((await listValidations(f.validator))[0]!.id).toBe(version.validationId);const d=await validationDetail(version.validationId,f.validator);expect(d).toMatchObject({version:'V0',designJourney:true,started:false});await startValidation(version.validationId,f.validator);expect((await validationDetail(version.validationId,f.validator)).started).toBe(true);expect((await external(f.id,f.token,'GET')).json().validator.status).toBe('Validador revisando');
 });
 it('elige diseñador antes de subir, envía una invitación por Slack y confirma el inicio sin duplicar avisos',async()=>{
  const f=await fixture();expect((await f.staff('POST','/archivos/sample',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(409);expect((await f.staff('GET')).json().designerId).toBeUndefined();
  await f.selectDesigner();let view=(await f.staff('GET')).json();expect(view.id).toBeTruthy();expect(view.files).toEqual({});expect(view.designerName).toBe('Designer QA');expect(view.slack.inviteStatus).toBe('not_sent');
  expect((await f.staff('POST','/enviar',{})).statusCode).toBe(400);await f.prepare();vi.stubEnv('SLACK_BOT_TOKEN','test');
  try{const sent=await f.staff('POST','/enviar',{});expect(sent.statusCode,sent.body).toBe(200);view=sent.json();expect(view.slack.inviteStatus).toBe('sent');expect(view.designerStarted).toBe(false);expect(slackSend).toHaveBeenCalledTimes(1);expect(slackSend).toHaveBeenCalledWith('U1234567890',expect.stringContaining('/externo/diseno#'));expect((await f.staff('POST','/enviar',{})).statusCode).toBe(200);expect(slackSend).toHaveBeenCalledTimes(1);const [id,token]=new URL(view.designerUrl).hash.slice(1).split('.');expect((await external(id!,token!,'POST','/iniciar',{})).statusCode).toBe(200);expect((await f.staff('GET')).json().designerStarted).toBe(true);}finally{vi.unstubAllEnvs();}
 });
 it('no declara link enviado si falla Slack y conserva la invitación para reintento',async()=>{
  const f=await fixture();await f.prepare();vi.stubEnv('SLACK_BOT_TOKEN','test');slackSend.mockRejectedValueOnce(Error('offline'));
  try{const response=await f.staff('POST','/enviar',{});expect(response.statusCode,response.body).toBe(200);expect(response.json().slack.inviteStatus).toBe('pending');expect(response.json().designerStarted).toBe(false);expect((await db.execute(sql`SELECT sent_at FROM design_slack_outbox`)).rows[0]!.sent_at).toBeNull();}finally{vi.unstubAllEnvs();}
 });
 it('actualiza un enlace antiguo sin entregas y conserva los documentos preparados',async()=>{
  const f=await fixture();await f.prepare();await f.issue();const [old]=await db.select().from(designHandoffs);await db.update(designHandoffs).set({journey:null,designerId:null,sampleDesignId:null,slackDestination:null}).where(eq(designHandoffs.id,old!.id));await db.delete(disenos).where(eq(disenos.id,old!.sampleDesignId!));await db.execute(sql`DELETE FROM design_slack_outbox`);
  expect((await f.staff('GET')).json().legacyPending).toBe(true);await f.selectDesigner();const upgraded=(await f.staff('GET')).json();expect(upgraded.issuedAt).toBeNull();expect(upgraded.stage).toBe('welcome');expect(Object.keys(upgraded.files)).toHaveLength(5);expect(await db.select().from(disenoVersiones)).toHaveLength(0);await f.issue();expect(await db.select().from(disenos)).toHaveLength(3);expect((await f.staff('GET')).json().slack.inviteStatus).toBe('pending');
 });
 it('registra a los diseñadores y elige por proyecto quién recibe el mensaje individual',async()=>{
  const f=await fixture();const session='panhouse_sid='+await createSession(f.specialist.id);const post=(payload:any)=>app.inject({method:'POST',url:'/api/diseno/contactos',headers:{cookie:session},payload});
  const a=await post({slackUserId:'U1234567890',name:'Diseñadora A'}),b=await post({name:'Diseñador B',slackUserId:'U1234567890'});expect(a.statusCode,a.body).toBe(200);expect(b.statusCode,b.body).toBe(200);
  const list=await app.inject({method:'GET',url:'/api/diseno/contactos',headers:{cookie:session}});expect(list.json().items).toHaveLength(2);expect((await f.staff('POST','/disenador',{designerId:b.json().id})).statusCode).toBe(200);
  let view=(await f.staff('GET')).json();expect(view.designerName).toBe('Diseñador B');expect(view.designerId).toBe(b.json().id);
  await f.prepare();expect((await post({id:b.json().id,name:'Diseñador B',slackUserId:'U0987654321'})).statusCode).toBe(200);await f.issue();view=(await f.staff('GET')).json();expect(view.slack.destination).toBe('U0987654321');expect(view.designerName).toBe('Diseñador B');
  expect((await app.inject({method:'GET',url:'/api/diseno/contactos',headers:{cookie:f.authorCookie}})).statusCode).toBe(403);
  expect((await f.staff('POST','/disenador',{designerId:a.json().id},f.otherCookie)).statusCode).toBe(403);
 });
 it('reserva los documentos de tripa en el servidor, exige bienvenida y aprobación de ambos archivos',async()=>{
  const f=await fixture();await f.prepare();const {id,token}=await f.issue();expect((await external(id,token,'GET')).json().stage).toBe('welcome');
  for(const slot of ['manuscript','synopsis'])expect((await external(id,token,'GET','/archivos/'+slot)).statusCode).toBe(409);
  expect((await external(id,token,'POST','/entregas/cover',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(409);expect((await external(id,token,'POST','/iniciar',{})).statusCode).toBe(200);
  expect((await external(id,token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(409);
  expect((await external(id,token,'POST','/completar',{confirm:true})).statusCode).toBe(409);expect((await f.staff('POST','/continuar',{})).statusCode).toBe(409);expect((await f.staff('POST','/solicitar-validador',{})).statusCode).toBe(409);
 });
 it('guarda revisiones y anotaciones privadas sin Drive, incrementa Vn y conserva decisiones del Autor',async()=>{
  const f=await begin(),count=storage.uploadFile.mock.calls.length,body={requestKey:randomUUID(),file:docx};
  expect((await external(f.id,f.token,'POST','/entregas/cover',body)).statusCode).toBe(200);expect((await external(f.id,f.token,'POST','/entregas/cover',body)).statusCode).toBe(200);
  expect(storage.uploadFile.mock.calls.length).toBe(count);let versions=await db.select().from(disenoVersiones);expect(versions).toHaveLength(1);expect((await readEditorialPrivateFile(versions[0]!.driveFileId!)).toString()).toContain('Word');
  let [r]=await db.select().from(approvalRequests);const doc=(await app.inject({method:'GET',url:'/api/autor/approvals/'+r!.id,headers:{cookie:f.authorCookie}})).json().approval;expect(doc.designReview.slot).toBe('cover');const download=await app.inject({method:'GET',url:'/api/autor/documents/'+doc.documents[0].id+'/content',headers:{cookie:f.authorCookie}});expect(download.statusCode,download.body).toBe(200);expect(download.headers['content-type']).toContain('wordprocessingml');
  expect((await external(f.id,f.token,'POST','/entregas/cover',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(409);
  const decision=await f.decide(r!.id,'changes_requested',undefined,pdf('anotado.pdf'));expect(decision.statusCode,decision.body).toBe(200);
  const feedback=await external(f.id,f.token,'GET','/comentarios/cover');expect(feedback.statusCode,feedback.body).toBe(200);expect(feedback.rawPayload.toString()).toContain('anotado');
  expect((await external(f.id,f.token,'POST','/entregas/cover',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(200);
  const rows=await db.select().from(approvalRequests);const newest=rows.find(a=>a.previousId===r!.id)!;expect(newest).toBeTruthy();expect((await f.decide(r!.id,'approved')).statusCode).toBe(409);expect((await f.decide(newest.id,'approved')).statusCode).toBe(200);expect(storage.uploadFile.mock.calls.length).toBe(count);
  const view=(await external(f.id,f.token,'GET')).json();expect(view.reviews.cover.number).toBe(1);expect(view.reviews.cover.status).toBe('approved');expect(view.history).toHaveLength(2);expect(view.files.manuscript).toBeUndefined();
 });
 it('usa el mismo enlace, solicita a Jefatura, habilita tripa al asignar y recorre feedback V0/V1 con Validador',async()=>{
  const f=await manuscriptStage();expect((await f.issue()).token).toBe(f.token);const view=await external(f.id,f.token,'GET');expect(view.json().stage).toBe('manuscript');expect(view.json().validator.name).toBe(f.validator.nombre);expect(Object.keys(view.json().files)).toHaveLength(5);
  expect((await listValidations(f.chief,f.p.id)).some(v=>v.id===f.id&&v.assigned)).toBe(true);
  const body={requestKey:randomUUID(),file:docx};storage.uploadFile.mockRejectedValueOnce(new DriveIntegrationError('GOOGLE_UNAVAILABLE',503));expect((await external(f.id,f.token,'POST','/entregas/manuscript',body)).statusCode).toBe(503);expect((await db.select().from(designHandoffs))[0]!.journey?.manuscriptVersions).toBeUndefined();
  const initialCount=storage.uploadFile.mock.calls.length;const uploaded=await external(f.id,f.token,'POST','/entregas/manuscript',body);expect(uploaded.statusCode,uploaded.body).toBe(200);expect(storage.uploadFile.mock.calls.length).toBe(initialCount+3);expect((await external(f.id,f.token,'POST','/entregas/manuscript',body)).statusCode).toBe(200);expect(storage.uploadFile.mock.calls.length).toBe(initialCount+3);
  let [row]=await db.select().from(designHandoffs);let latest=row!.journey!.manuscriptVersions!.at(-1)!;let detail=await validationDetail(latest.validationId,f.validator);expect(detail.version).toBe('V0');expect(detail.canApprove).toBe(true);
  const gate=editorialPackageRequirements(await projectWorkflowFacts(f.p.id));expect(gate.requirements.find(r=>r.id==='cover')?.satisfied).toBe(true);const [cover]=await db.select().from(disenoVersiones).where(eq(disenoVersiones.disenoId,row!.coverDesignId!));expect(cover!.aprobadaInternaEn).toBeNull();expect(cover!.revisionCreativaId).toBeNull();
  await expect(validationDetail(latest.validationId,await crearUsuario('validador'))).rejects.toThrow('Validación no encontrada');
  expect((await external(f.id,f.token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(409);
  const [ws]=await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,f.p.id));for(const key of ['QUALITY_COMMENTS','DESIGN_REVIEW_VERSIONS'])await db.insert(projectDriveFolders).values({workspaceId:ws!.id,key,driveFolderId:key,displayName:key,templatePath:key,status:'READY'});
  const exact=await readValidationFile(latest.validationId,f.validator,'current',drive);expect(exact.mimeType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');expect(exact.content.toString()).toContain('Word');
  await uploadValidation(latest.validationId,{key:randomUUID(),...pdf('feedback.pdf')},f.validator,drive);expect(storage.uploadFile).toHaveBeenCalledWith(expect.objectContaining({parentFolderId:'QUALITY_COMMENTS'}));
  await decideValidation(latest.validationId,{result:'comentarios',key:randomUUID(),assignmentId:detail.assignmentId,observations:'Ajustar índices'},f.validator);
  expect((await external(f.id,f.token,'GET')).json().manuscript.status).toBe('changes_requested');expect((await external(f.id,f.token,'GET','/comentarios/manuscript')).statusCode).toBe(200);
  expect((await external(f.id,f.token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:pdf('corregido.pdf')})).statusCode).toBe(200);
  [row]=await db.select().from(designHandoffs);latest=row!.journey!.manuscriptVersions!.at(-1)!;expect(latest.number).toBe(1);detail=await validationDetail(latest.validationId,f.validator);expect(detail.version).toBe('V1');
  const key=randomUUID();await decideValidation(latest.validationId,{result:'todos_aplicados',key,assignmentId:detail.assignmentId},f.validator);await decideValidation(latest.validationId,{result:'todos_aplicados',key,assignmentId:detail.assignmentId},f.validator);
  const completed=await external(f.id,f.token,'GET');expect(completed.json().stage).toBe('complete');expect(completed.json().completedAt).toBeTruthy();expect((await external(f.id,f.token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:pdf()})).statusCode).toBe(409);
 });
 it('conserva avisos sin configuración de Slack y reintenta fallos sin perderlos',async()=>{
  const f=await manuscriptStage();await f.staff('POST','/slack',{destination:'U1234567890'});const send=vi.fn().mockRejectedValueOnce(Error('outage')).mockResolvedValue(undefined);vi.stubEnv('SLACK_BOT_TOKEN','test-token');
  try{await deliverDesignSlack(send);let result=await db.execute(sql`SELECT * FROM design_slack_outbox`);expect(result.rows.some(r=>!r.sent_at&&Number(r.attempts)===1)).toBe(true);await db.execute(sql`UPDATE design_slack_outbox SET next_attempt_at=now()`);await deliverDesignSlack(send);result=await db.execute(sql`SELECT * FROM design_slack_outbox`);expect(result.rows.every(r=>r.sent_at)).toBe(true);expect(send).toHaveBeenCalledWith('U1234567890',expect.stringContaining('/externo/diseno#'));const count=send.mock.calls.length;await deliverDesignSlack(send);expect(send.mock.calls.length).toBe(count);}finally{vi.unstubAllEnvs();}
 });
 it('bloquea origen ajeno, archivos falsos, cambios de portada y proyectos pausados',async()=>{
  const f=await begin();expect((await external(f.id,f.token,'POST','/entregas/cover',{requestKey:randomUUID(),file:pdf()},'https://foreign.test')).statusCode).toBe(403);expect((await external(f.id,f.token,'POST','/entregas/cover',{requestKey:randomUUID(),file:{name:'fake.pdf',contentBase64:Buffer.from('fake').toString('base64')}})).statusCode).toBe(400);expect(await db.select().from(disenoVersiones)).toHaveLength(0);
  await db.update(proyectos).set({estado:'pausado'}).where(eq(proyectos.id,f.p.id));expect((await external(f.id,f.token,'GET')).statusCode).toBe(409);await db.update(proyectos).set({estado:'en_proceso'}).where(eq(proyectos.id,f.p.id));await db.update(bookCovers).set({driveUrl:null}).where(eq(bookCovers.projectId,f.p.id));expect((await external(f.id,f.token,'GET','/archivos/coverPdf')).statusCode).toBe(409);
 });
});
