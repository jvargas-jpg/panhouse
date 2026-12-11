import {randomUUID} from 'node:crypto';
import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import {eq,sql} from 'drizzle-orm';
import {db} from '../server/db/client.js';
import {approvalRequests,users,bookCovers,correcciones,designContacts,designHandoffs,direccionesCreativas,disenos,disenoVersiones,externalIntegrations,fichaCalidadFases,fichaDisenoPropuestas,fichasTrazabilidad,projectDriveFolders,projectDriveWorkspaces,proyectos,workItems} from '../server/db/schema/index.js';
import {assignValidator,validationDetail,startValidation,uploadValidation,decideValidation,readValidationFile,listValidations} from '../server/helpers/validaciones.js';
import {afterJourneyValidation} from '../server/helpers/designManuscript.js';
import {deliverDesignSlack,validatorFeedbackSlackMessage} from '../server/helpers/designSlack.js';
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
 it.each([[0,'V0','V1'],[1,'V1','V2'],[2,'V2','V3'],[7,'V7','V8'],[9,'V9','V10']] as const)('el aviso de comentarios identifica V%s y pide la siguiente versión', (number,current,next)=>{
  expect(validatorFeedbackSlackMessage(number)).toBe(`${current} subida por el Validador. Esperando a que apliques los comentarios.\nDescarga el archivo comentado, aplica los ajustes y entrega ${next} Tripa.`);
 });
 it('continúa al aprobar ambos sin confirmación del diseñador y envía una sola bienvenida nueva por Slack',async()=>{
  const f=await begin();await initialApproved(f);expect((await f.staff('GET')).json().designerContinued).toBe(false);
  const welcome=await external(f.id,f.token,'GET');expect(welcome.json().stage).toBe('manuscript_welcome');expect(welcome.json().files.manuscript).toBeUndefined();
  expect((await f.staff('POST','/continuar',{})).statusCode).toBe(200);expect((await f.staff('POST','/continuar',{})).statusCode).toBe(200);expect((await f.staff('GET')).json().stage).toBe('validator_request');
  vi.stubEnv('SLACK_BOT_TOKEN','test');const send=vi.fn(async(_destination:string,_message:string)=>{});try{await deliverDesignSlack(send);const invitations=send.mock.calls.filter((args:any)=>args[1].includes('preparar los comentarios V0'));expect(invitations).toHaveLength(1);expect(invitations[0]![1]).toContain('/externo/diseno?fase=tripa#');}finally{vi.unstubAllEnvs();}
 });
 it('entrega la tripa de origen al Validador para preparar V0 y revoca acceso al reasignar',async()=>{
  const f=await begin();await initialApproved(f);await f.staff('POST','/continuar',{});await f.staff('POST','/solicitar-validador',{});
  expect(await listValidations(f.validator)).toHaveLength(0);await assignValidator(f.id,f.validator.id,undefined,f.chief);
  const inbox=await listValidations(f.validator);expect(inbox).toHaveLength(1);const reviewId=inbox[0]!.id;expect(reviewId).not.toBe(f.id);expect(inbox[0]).toMatchObject({version:'V0',status:'Esperando revisión del Validador'});
  expect(await db.select().from(disenoVersiones)).toHaveLength(3);expect(await validationDetail(reviewId,f.validator)).toMatchObject({version:'V0',started:false,canApprove:false});expect((await validationDetail(reviewId,f.validator)).materials.some(m=>m.role==='current')).toBe(true);
  await startValidation(reviewId,f.validator);expect((await validationDetail(reviewId,f.validator)).started).toBe(true);
  const replacement=await crearUsuario('validador');await assignValidator(f.id,replacement.id,undefined,f.chief);expect(await listValidations(f.validator)).toHaveLength(0);await expect(validationDetail(reviewId,f.validator)).rejects.toThrow('Validación no encontrada');await expect(startValidation(reviewId,f.validator)).rejects.toThrow('Validación no encontrada');expect((await validationDetail(reviewId,replacement)).started).toBe(false);
  expect((await f.staff('GET')).json().validator.name).toBe(replacement.nombre);
 });
 it.each([false,true])('el diseñador espera los comentarios V0 con solicitud de Validador previa=%s',async(requestFirst)=>{
  const f=await begin();await initialApproved(f);await external(f.id,f.token,'POST','/completar',{confirm:true});
  if(requestFirst){await f.staff('POST','/continuar',{});await f.staff('POST','/solicitar-validador',{});}
  const sent=await external(f.id,f.token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:docx});expect(sent.statusCode,sent.body).toBe(409);expect(await listValidations(f.validator)).toHaveLength(0);
  if(!requestFirst){await f.staff('POST','/continuar',{});expect((await f.staff('POST','/solicitar-validador',{})).statusCode).toBe(200);}
  const [row]=await db.select().from(designHandoffs),version=row!.journey!.manuscriptVersions![0]!;expect(version.number).toBe(0);expect(version.file.driveFileId).toBe(row!.sources.manuscript!.driveFileId);
  await assignValidator(f.id,f.validator.id,undefined,f.chief);expect((await listValidations(f.validator))[0]!.id).toBe(version.validationId);await startValidation(version.validationId,f.validator);expect((await external(f.id,f.token,'GET')).json().validator.status).toBe('Validador revisando');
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
 it('recorre V0 del Validador, correcciones, Autor, Revisión Final y solicitud de paquete ZIP',async()=>{
  const f=await manuscriptStage();expect((await f.issue()).token).toBe(f.token);
  const getLatest=async()=>{const [row]=await db.select().from(designHandoffs);return row!.journey!.manuscriptVersions!.at(-1)!;};
  const comment=async(name:string)=>{const latest=await getLatest(),d=await validationDetail(latest.validationId,f.validator);await uploadValidation(latest.validationId,{key:randomUUID(),...pdf(name)},f.validator,drive);const decision={result:'comentarios' as const,key:randomUUID(),assignmentId:d.assignmentId};await decideValidation(latest.validationId,decision,f.validator);await decideValidation(latest.validationId,decision,f.validator);return latest;};
  const approve=async()=>{const latest=await getLatest(),d=await validationDetail(latest.validationId,f.validator);expect(d.canApprove).toBe(true);const decision={result:'todos_aplicados' as const,key:randomUUID(),assignmentId:d.assignmentId};await decideValidation(latest.validationId,decision,f.validator);await decideValidation(latest.validationId,decision,f.validator);return latest;};
  const deliver=async()=>{const body={requestKey:randomUUID(),file:docx};const r=await external(f.id,f.token,'POST','/entregas/manuscript',body);expect(r.statusCode,r.body).toBe(200);expect((await external(f.id,f.token,'POST','/entregas/manuscript',body)).statusCode).toBe(200);};
  const requestPackage=()=>f.staff('POST','/solicitar-paquete-final',{});
  const specialistCookie='panhouse_sid='+await createSession(f.specialist.id);
  const guide=async()=>{const r=await app.inject({method:'GET',url:'/api/proyectos/'+f.p.id+'/command-center',headers:{cookie:specialistCookie}});expect(r.statusCode,r.body).toBe(200);return r.json().guide;};
  expect((await requestPackage()).statusCode).toBe(409);
  const [ws]=await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,f.p.id));for(const key of ['QUALITY_COMMENTS','DESIGN_REVIEW_VERSIONS'])await db.insert(projectDriveFolders).values({workspaceId:ws!.id,key,driveFolderId:key,displayName:key,templatePath:key,status:'READY'});
  let latest=await getLatest(),d=await validationDetail(latest.validationId,f.validator);expect(d.version).toBe('V0');expect(d.canApprove).toBe(false);
  await expect(decideValidation(latest.validationId,{result:'todos_aplicados',key:randomUUID(),assignmentId:d.assignmentId},f.validator)).rejects.toThrow('Disponible al revisar una versión posterior');
  const exact=await readValidationFile(latest.validationId,f.validator,'current',drive);expect(exact.mimeType).toBe('application/pdf');expect(exact.content.toString()).toContain('PDF');
  expect((await external(f.id,f.token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:docx})).statusCode).toBe(409);
  await comment('V0-comentada.pdf');expect(await validationDetail(latest.validationId,f.validator)).toMatchObject({waitingForDesign:true,expectedVersion:'V1'});expect((await external(f.id,f.token,'GET','/comentarios/manuscript')).statusCode).toBe(200);
  await deliver();await comment('V1-comentada.pdf');await deliver();await approve();
  let view=(await external(f.id,f.token,'GET')).json();expect(view.stage).toBe('manuscript_author');expect(view.completedAt).toBeNull();expect((await requestPackage()).statusCode).toBe(409);
  let route=await guide();expect(route.paths.some((p:any)=>['calidad','aprobacion_autor'].includes(p.id))).toBe(false);expect(route.paths.find((p:any)=>p.id==='diseno')).toMatchObject({waitingFor:'Autor',canContinue:false,currentStep:'Tripa en aprobación del Autor'});
  let authorReview=(await db.select().from(approvalRequests)).find(r=>r.designReview?.slot==='manuscript'&&r.status==='pending')!;expect(authorReview).toBeTruthy();
  expect((await f.decide(authorReview.id,'changes_requested','Sin archivo')).statusCode).toBe(400);
  const rejection=await f.decide(authorReview.id,'changes_requested',undefined,pdf('anotaciones-autor.pdf'));expect(rejection.statusCode,rejection.body).toBe(200);
  view=(await external(f.id,f.token,'GET')).json();expect(view.stage).toBe('author_feedback');expect(view.tracking.designer).toContain('Esperando comentarios');expect(view.authorReview.hasFeedbackFile).toBe(false);
  expect((await external(f.id,f.token,'GET','/comentarios/manuscript')).statusCode).toBe(404);expect((await external(f.id,f.token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:docx})).statusCode).toBe(409);
  const returned=await getLatest(),returnedDetail=await validationDetail(returned.validationId,f.validator);expect(returnedDetail).toHaveProperty('authorFeedback');expect(returnedDetail.canApprove).toBe(false);expect(returnedDetail.materials.some(m=>m.role==='author_comments')).toBe(true);
  expect((await readValidationFile(returned.validationId,f.validator,'author_comments',drive)).content.toString()).toContain('anotaciones-autor');await expect(readValidationFile(returned.validationId,await crearUsuario('validador'),'author_comments',drive)).rejects.toThrow('Validación no encontrada');
  await expect(decideValidation(returned.validationId,{result:'todos_aplicados',key:randomUUID(),assignmentId:returnedDetail.assignmentId},f.validator)).rejects.toThrow('Disponible al revisar una versión posterior');
  route=await guide();expect(route.paths.find((p:any)=>p.id==='diseno')).toMatchObject({waitingFor:'Validador',currentStep:'Validador revisando comentarios del Autor'});
  await comment('V2-autor-para-diseno.pdf');expect((await external(f.id,f.token,'GET','/comentarios/manuscript')).rawPayload.toString()).toContain('V2-autor-para-diseno');
  route=await guide();expect(route.paths.find((p:any)=>p.id==='diseno').waitingFor).toBe('Diseñador externo');
  await deliver();latest=await approve();authorReview=(await db.select().from(approvalRequests)).find(r=>r.designReview?.slot==='manuscript'&&r.status==='pending')!;expect(authorReview.previousId).toBeTruthy();
  const accepted=await f.decide(authorReview.id,'approved');expect(accepted.statusCode,accepted.body).toBe(200);
  view=(await external(f.id,f.token,'GET')).json();expect(view.stage).toBe('final_review');d=await validationDetail((await getLatest()).validationId,f.validator);expect(d.phaseNumber).toBe(3);expect(d.version).toBe('V3');expect(d.canApprove).toBe(false);expect((await requestPackage()).statusCode).toBe(409);
  await comment('final-V3-comentada.pdf');await deliver();d=await validationDetail((await getLatest()).validationId,f.validator);expect(d.phaseNumber).toBe(3);expect(d.canApprove).toBe(true);
  await comment('final-V4-faltantes.pdf');await deliver();latest=await approve();expect(latest.number).toBe(5);
  view=(await external(f.id,f.token,'GET')).json();expect(view.stage).toBe('package_ready');expect(view.finalReview.approved).toBe(true);expect(view.completedAt).toBeNull();
  expect(view.finalPackage.approvedFiles.map((x:any)=>x.name)).toEqual(['V0 Cubierta extendida.pdf','V5 Tripa.docx']);
  const gate=editorialPackageRequirements(await projectWorkflowFacts(f.p.id));expect(gate.requirements.find(r=>r.id==='author')?.satisfied).toBe(true);expect(gate.requirements.find(r=>r.id==='final-review')?.satisfied).toBe(true);
  expect(gate.requirements.find(r=>r.id==='designer-package')?.satisfied).toBe(false);
  route=await guide();expect(route.finalPackage).toMatchObject({canPrepare:false,prepared:false,canRelease:false});
  const premature=await app.inject({method:'PATCH',url:'/api/fichas-trazabilidad/'+f.p.id+'/documental/diseno',headers:{cookie:specialistCookie},payload:{datos:{paqueteFinalCargado:true}}});expect(premature.statusCode).toBe(409);expect(premature.body).toContain('Paquete final ZIP recibido del diseñador');
  const zip={requestKey:randomUUID(),file:{name:'libro.zip',contentBase64:Buffer.from('PK\x03\x04package').toString('base64')}};
  expect((await external(f.id,f.token,'POST','/paquete-final',zip)).statusCode).toBe(409);
  expect((await f.staff('POST','/solicitar-paquete-final',{},f.otherCookie)).statusCode).toBe(403);expect((await requestPackage()).statusCode).toBe(200);expect((await requestPackage()).statusCode).toBe(200);
  expect((await external(f.id,f.token,'GET')).json().stage).toBe('final_package');
  route=await guide();expect(route.finalPackage.canPrepare).toBe(false);expect(route.paths.find((p:any)=>p.id==='diseno')).toMatchObject({waitingFor:'Diseñador externo',currentStep:'En espera del diseñador · paquete final'});
  vi.stubEnv('SLACK_BOT_TOKEN','test');const send=vi.fn(async(_destination:string,_message:string)=>{});try{await deliverDesignSlack(send);await deliverDesignSlack(send);const feedback=send.mock.calls.filter(([,m])=>m.includes('subida por el Validador'));expect(feedback).toHaveLength(5);expect(feedback.map(([,m])=>m)).toEqual([0,1,2,3,4].map(n=>expect.stringContaining(validatorFeedbackSlackMessage(n))));const packages=send.mock.calls.filter(([,m])=>m.includes('Por medio del presente'));expect(packages).toHaveLength(1);expect(packages[0]![1]).toContain('V5 Tripa.docx');expect(packages[0]![1]).toContain('/externo/diseno?fase=tripa#');}finally{vi.unstubAllEnvs();}
  expect((await external(f.id,'0'.repeat(64),'POST','/paquete-final',zip)).statusCode).toBe(404);expect((await external(f.id,f.token,'POST','/paquete-final',{...zip,file:pdf()})).statusCode).toBe(400);
  expect((await external(f.id,f.token,'POST','/paquete-final',zip)).statusCode).toBe(200);expect((await external(f.id,f.token,'POST','/paquete-final',zip)).statusCode).toBe(200);view=(await external(f.id,f.token,'GET')).json();expect(view.stage).toBe('package_received');expect(view.finalPackage.received).toBe(true);expect(view.completedAt).toBeTruthy();
  expect(editorialPackageRequirements(await projectWorkflowFacts(f.p.id)).requirements.find(r=>r.id==='designer-package')?.satisfied).toBe(true);
 });
 it('recupera una aprobación de Validador anterior sin duplicar el envío automático al Autor',async()=>{
  const f=await manuscriptStage(),[ws]=await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,f.p.id));
  for(const key of ['QUALITY_COMMENTS','DESIGN_REVIEW_VERSIONS'])await db.insert(projectDriveFolders).values({workspaceId:ws!.id,key,driveFolderId:key,displayName:key,templatePath:key,status:'READY'});
  let [row]=await db.select().from(designHandoffs),latest=row!.journey!.manuscriptVersions!.at(-1)!,detail=await validationDetail(latest.validationId,f.validator);
  await uploadValidation(latest.validationId,{key:randomUUID(),...pdf('V0-comentada.pdf')},f.validator,drive);await decideValidation(latest.validationId,{result:'comentarios',key:randomUUID(),assignmentId:detail.assignmentId},f.validator);
  expect((await external(f.id,f.token,'POST','/entregas/manuscript',{requestKey:randomUUID(),file:docx})).statusCode).toBe(200);
  [row]=await db.select().from(designHandoffs);latest=row!.journey!.manuscriptVersions!.at(-1)!;
  const now=new Date();await db.update(fichaCalidadFases).set({aprobado:true,revisadoEn:now,decisionKey:randomUUID()}).where(eq(fichaCalidadFases.id,latest.validationId));await db.update(designHandoffs).set({completedAt:now}).where(eq(designHandoffs.id,f.id));
  for(let n=0;n<2;n++)await db.transaction(async tx=>{await tx.select().from(proyectos).where(eq(proyectos.id,f.p.id)).for('update');await afterJourneyValidation(tx,row!.layoutDesignId!,latest.validationId);});
  const requests=(await db.select().from(approvalRequests)).filter(r=>r.designReview?.slot==='manuscript');expect(requests).toHaveLength(1);expect(requests[0]!.status).toBe('pending');
  const [v]=await db.select().from(disenoVersiones).where(eq(disenoVersiones.id,latest.versionId));expect(v!.enviadaAutorEn?.toISOString()).toBe(requests[0]!.requestedAt.toISOString());
  expect((await external(f.id,f.token,'GET')).json()).toMatchObject({stage:'manuscript_author',completedAt:null,tracking:{author:'Revisando tripa para aprobación',designer:'Esperando aprobación del Autor'}});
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
