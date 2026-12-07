import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
import {eq} from 'drizzle-orm';
import {PDFDocument} from 'pdf-lib';
import {db} from '../server/db/client.js';
import {buildApp} from '../server/app.js';
import {approvalRequests,approvalArtifacts,authorDocuments,authorMailOutbox,correcciones,externalCorrectionContracts,externalIntegrations,fichasTrazabilidad,projectDriveFolders,projectDriveWorkspaces,proyectos,workItems} from '../server/db/schema/index.js';
import {crearProyectoDePrueba,crearUsuario,completarPreparacionDePrueba} from './helpers/fixtures.js';
import {limpiarBaseDeDatos} from './helpers/db.js';
import {createSession} from '../server/helpers/session.js';
import {CONTRACT_TYPES,EXTERNAL_CONTRACTORS,CORRECTION_FILE_LABELS,contractEndDate} from '../shared/correctionContract.js';
import {correctionContractSchema} from '../server/helpers/correctionExternal.js';
import {countDocumentPages} from '../server/helpers/documentPages.js';
import {projectWorkflowFacts,editorialPackageRequirements} from '../server/helpers/finalPackage.js';
import type {CorporateDriveOperation} from '../server/modules/integrations/google-drive/corporate.js';
import type {ProjectDriveStorageProvider} from '../server/modules/integrations/google-drive/provider.js';
const mail=vi.hoisted(()=>({send:vi.fn(async(_message:unknown)=>({messageId:'test-message'}))}));
vi.mock('nodemailer',()=>({default:{createTransport:()=>({sendMail:mail.send})}}));
const bytes=new Map<string,Buffer>(),uploads=vi.fn(),download=vi.fn();
let integration:typeof externalIntegrations.$inferSelect,pdf:Buffer;
const storage={
 uploadFile:async(input:{name:string;mimeType:string;parentFolderId:string;content:Buffer})=>{uploads(input);const id=randomUUID();bytes.set(id,input.content);return {providerFileId:id,name:input.name,mimeType:input.mimeType,parents:[input.parentFolderId],appProperties:{},webViewLink:null};},
 pinAuthorRevision:async()=>({revisionId:'pinned',mimeType:'application/pdf'}),readAuthorRevision:async(id:string)=>{const b=bytes.get(id);if(!b)throw new Error('Missing pinned file');return b;},
 downloadFile:async(input:unknown)=>{download(input);return {name:'cualquier-nombre.pdf',mimeType:'application/pdf',content:Readable.from(pdf)};},deleteFileOrFolder:async(id:string)=>{bytes.delete(id);},
} as unknown as ProjectDriveStorageProvider;
const operate:CorporateDriveOperation=async work=>work({integration,storage});
const app=buildApp({correctionDrive:operate});
afterAll(()=>app.close());
beforeEach(async()=>{await limpiarBaseDeDatos();bytes.clear();vi.clearAllMocks();const d=await PDFDocument.create();d.addPage();d.addPage();d.addPage();pdf=Buffer.from(await d.save());await app.ready();});
async function fixture(omitUpload=false){
 const specialist=await crearUsuario('especialista'),other=await crearUsuario('especialista'),p=await crearProyectoDePrueba({especialistaId:specialist.id});
 const author=await crearUsuario('autor',p.autorId);await completarPreparacionDePrueba(p.id);
 await db.insert(fichasTrazabilidad).values({proyectoId:p.id});
 await db.update(proyectos).set({tituloDefinitivo:'El libro aprobado',subtituloDefinitivo:'Su subtítulo'}).where(eq(proyectos.id,p.id));
 [integration]=await db.select().from(externalIntegrations) as [typeof integration];
 const [workspace]=await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,p.id));
 await db.insert(projectDriveFolders).values({workspaceId:workspace!.id,key:'CORRECTION',driveFolderId:'correction-root',displayName:'Corrección',templatePath:'/Corrección',status:'READY'});
 const [work]=await db.insert(workItems).values({proyectoId:p.id,tipo:'edicion',businessKey:'tripa_completa',estado:'completado'}).returning();
 const [wait]=await db.insert(workItems).values({proyectoId:p.id,tipo:'aprobacion_autor',businessKey:'fixture-approved',estado:'completado'}).returning();
 const [review]=await db.insert(approvalRequests).values({projectId:p.id,authorId:p.autorId,type:'tripa_completa',title:'Tripa v2',instructions:'Revisar',originId:work!.id,originWorkItemId:work!.id,waitWorkItemId:wait!.id,requestedBy:specialist.id,status:'approved',decidedAt:new Date(),recordedBy:author.id,editorialReview:{kind:'manuscript',version:2,requestKey:randomUUID(),...(omitUpload?{omitUpload:true as const}:{})}}).returning();
 bytes.set('original-approved',pdf);
 const [document]=await db.insert(authorDocuments).values({projectId:p.id,authorId:p.autorId,title:'Tripa completa v2.pdf',version:'v2',driveFileId:'original-approved',revisionId:'original-pinned',mimeType:'application/pdf',sharedBy:specialist.id}).returning();
 if(!omitUpload)await db.insert(approvalArtifacts).values({approvalId:review!.id,documentId:document!.id});
 const cookie='panhouse_sid='+await createSession(specialist.id),otherCookie='panhouse_sid='+await createSession(other.id),base=`/api/proyectos/${p.id}/contrato-correccion`;
 const staff=(method:'GET'|'POST',path='',payload?:unknown,session=cookie)=>app.inject({method,url:base+path,headers:{cookie:session},...(payload?{payload:payload as object}:{})});
 const body={requestKey:randomUUID(),approvalId:review!.id,contractTypes:[CONTRACT_TYPES[0],CONTRACT_TYPES[2]],contractor:EXTERNAL_CONTRACTORS[0],subtitle:'El subtítulo elegido',days:3,startDate:'2026-12-07',observations:'Respetar la voz del Autor.'};
 const status=async()=>{const r=await staff('GET');expect(r.statusCode,r.body).toBe(200);return r.json().contract;};
 const guide=async()=>{const r=await app.inject({method:'GET',url:`/api/proyectos/${p.id}/command-center`,headers:{cookie}});expect(r.statusCode,r.body).toBe(200);return r.json().guide.paths.find((path:{id:string})=>path.id==='correccion');};
 const proceed=()=>app.inject({method:'POST',url:`/api/proyectos/${p.id}/workflow/continue`,headers:{cookie},payload:{path:'correccion'}});
 return {p,staff,body,status,guide,proceed,otherCookie,document,review};
}
function access(url:string){const [id,token]=url.split('#')[1]!.split('.');return {id:id!,token:token!};}
const publicCall=(method:'GET'|'POST',path:string,token:string,payload?:unknown)=>app.inject({method,url:'/api/externo/'+path,headers:{authorization:'Bearer '+token},...(payload?{payload:payload as object}:{})});
describe('Contrato y entrega externos de Corrección',()=>{
 it('autocompleta desde la tripa aprobada, copia sus bytes y envía un solo correo con todos los datos',async()=>{
  const f=await fixture(),ctx=await f.staff('GET','/contexto');expect(ctx.statusCode,ctx.body).toBe(200);expect(ctx.json()).toMatchObject({title:'El libro aprobado',pages:3,approvedVersion:2});
  expect((await f.staff('GET','/contexto',undefined,f.otherCookie)).statusCode).toBe(403);
  const response=await f.staff('POST','',f.body);expect(response.statusCode,response.body).toBe(200);
  const repeated=await f.staff('POST','',f.body);expect(repeated.json().id).toBe(response.json().id);expect(uploads).toHaveBeenCalledTimes(1);
  const copied=uploads.mock.calls[0]![0];expect(copied).toMatchObject({name:'Tripa completa para corregir.pdf',parentFolderId:'correction-root'});expect(copied.content.equals(pdf)).toBe(true);
  const [row]=await db.select().from(externalCorrectionContracts);expect(row!.snapshot).toMatchObject({days:3,endDate:'2026-12-09',pages:3,documentId:f.document!.id,approvalId:f.review!.id});
  expect(mail.send).toHaveBeenCalledTimes(1);const sent=mail.send.mock.calls[0]![0] as unknown as {to:string;text:string;html:string};expect(sent.to).toBe('jvargas@editorialpanhouse.com');for(const value of ['El libro aprobado','El subtítulo elegido','Respetar la voz',EXTERNAL_CONTRACTORS[0],'Número de páginas: 3'])expect(sent.text).toContain(value);expect(sent.html).toContain('Entra aquí para avisar que el contrato fue enviado');
  expect((await f.status()).state).toBe('waiting_contract');
  expect((await f.status()).talentPreviewUrl).toMatch(/^http:\/\/localhost:5173\/externo\/contrato#/);
 },60000);
 it('confirma una sola vez, exige los dos archivos y avanza solo al completar; todos los accesos se invalidan',async()=>{
  const f=await fixture();expect(await f.guide()).toMatchObject({canOperate:true,canContinue:false});
  const requested=await f.staff('POST','',f.body);expect(requested.statusCode,requested.body).toBe(200);
  expect(await f.guide()).toMatchObject({waitingFor:'Talento Humano',canContinue:false});
  expect((await f.proceed()).statusCode).toBe(409);
  const pending=await f.status(),hr=access(pending.talentPreviewUrl);expect(pending.correctorUrl).toBeNull();
  const viewed=await publicCall('GET','contratos/'+hr.id,hr.token);expect(viewed.statusCode).toBe(200);expect((await f.status()).state).toBe('waiting_contract');
  expect((await publicCall('POST','contratos/'+hr.id+'/confirmar',hr.token,{})).statusCode).toBe(400);
  const attempts=await Promise.all([publicCall('POST','contratos/'+hr.id+'/confirmar',hr.token,{confirm:true}),publicCall('POST','contratos/'+hr.id+'/confirmar',hr.token,{confirm:true})]);expect(attempts.map(r=>r.statusCode).sort()).toEqual([200,410]);
  expect((await publicCall('GET','contratos/'+hr.id,hr.token)).statusCode).toBe(410);
  const active=await f.status(),corrector=access(active.correctorUrl);expect(active.state).toBe('in_progress');
  expect(await f.guide()).toMatchObject({waitingFor:'Corrector externo',canContinue:false});
  expect((await publicCall('GET','correcciones/'+corrector.id,hr.token)).statusCode).toBe(404);
  const tripa=await publicCall('GET','correcciones/'+corrector.id+'/tripa',corrector.token);expect(tripa.statusCode,tripa.body).toBe(200);expect(tripa.rawPayload.equals(pdf)).toBe(true);
  const missing=await publicCall('POST','correcciones/'+corrector.id+'/completar',corrector.token,{confirm:true});expect(missing.statusCode).toBe(400);expect(missing.json().error).toContain(CORRECTION_FILE_LABELS.reviewed);
  const payload={requestKey:randomUUID(),file:{name:'archivo 1.pdf',contentBase64:pdf.toString('base64')}};
  const reviewed=await publicCall('POST','correcciones/'+corrector.id+'/archivos/reviewed',corrector.token,payload);expect(reviewed.statusCode,reviewed.body).toBe(200);expect(reviewed.json().name).toBe(CORRECTION_FILE_LABELS.reviewed+'.pdf');
  expect((await f.status()).state).toBe('in_progress');
  const oneMissing=await publicCall('POST','correcciones/'+corrector.id+'/completar',corrector.token,{confirm:true});expect(oneMissing.statusCode).toBe(400);expect(oneMissing.json().error).toContain(CORRECTION_FILE_LABELS.corrected);
  const corrected=await publicCall('POST','correcciones/'+corrector.id+'/archivos/corrected',corrector.token,{requestKey:randomUUID(),driveUrl:'https://drive.google.com/file/d/test-approved-source-document/view'});expect(corrected.statusCode,corrected.body).toBe(200);expect(download).toHaveBeenCalled();
  const completed=await publicCall('POST','correcciones/'+corrector.id+'/completar',corrector.token,{confirm:true});expect(completed.statusCode,completed.body).toBe(200);
  expect((await f.status()).state).toBe('completed');const [c]=await db.select().from(correcciones);expect(c!.informeTecnicoUrl).toBeNull();expect(c!.controlCambiosUrl).toContain('drive.google.com');expect(c!.corregidoUrl).toContain('drive.google.com');
  expect(await f.guide()).toMatchObject({state:'Completado',canContinue:true,waitingFor:null});
  const continued=await f.proceed();expect(continued.statusCode,continued.body).toBe(200);expect(continued.json().nextProcess).toBe('direccion_creativa');
  expect(editorialPackageRequirements(await projectWorkflowFacts(f.p.id)).requirements.find(r=>r.id==='correction')?.satisfied).toBe(true);
  for(const suffix of ['', '/tripa'])expect((await publicCall('GET','correcciones/'+corrector.id+suffix,corrector.token)).statusCode).toBe(410);
  expect((await publicCall('POST','correcciones/'+corrector.id+'/archivos/report',corrector.token,payload)).statusCode).toBe(410);
  expect((await publicCall('POST','correcciones/'+corrector.id+'/completar',corrector.token,{confirm:true})).statusCode).toBe(410);
 },60000);
 it('permite ensayar sin archivos en desarrollo y nunca inventa páginas ni una descarga',async()=>{
  const f=await fixture(true);
  const context=await f.staff('GET','/contexto');expect(context.statusCode,context.body).toBe(200);expect(context.json()).toMatchObject({pages:null,developmentOmitted:true});
  const request=await f.staff('POST','',f.body);expect(request.statusCode,request.body).toBe(200);expect(uploads).not.toHaveBeenCalled();
  const hr=access((await f.status()).talentPreviewUrl);expect((await publicCall('POST','contratos/'+hr.id+'/confirmar',hr.token,{confirm:true})).statusCode).toBe(200);
  const active=await f.status(),corrector=access(active.correctorUrl);expect(active.sourceAvailable).toBe(false);
  expect((await publicCall('GET','correcciones/'+corrector.id+'/tripa',corrector.token)).statusCode).toBe(409);
  for(const slot of ['reviewed','corrected'])expect((await publicCall('POST','correcciones/'+corrector.id+'/archivos/'+slot,corrector.token,{requestKey:randomUUID(),omitUpload:true})).statusCode).toBe(200);
  expect((await f.status()).state).toBe('in_progress');
  expect((await publicCall('POST','correcciones/'+corrector.id+'/completar',corrector.token,{confirm:true})).statusCode).toBe(200);expect(uploads).not.toHaveBeenCalled();
 },60000);
 it('valida duración, selección múltiple, servicio condicional y documentos inválidos',async()=>{
  const f=await fixture();for(const days of [0,6,1.5])expect(correctionContractSchema.safeParse({...f.body,days}).success).toBe(false);
  expect(correctionContractSchema.safeParse({...f.body,contractTypes:[]}).success).toBe(false);expect(correctionContractSchema.safeParse({...f.body,designService:'KH'}).success).toBe(false);
  expect(correctionContractSchema.safeParse({...f.body,contractTypes:['Diseño editorial']}).success).toBe(false);expect(correctionContractSchema.safeParse({...f.body,contractTypes:['Diseño editorial'],designService:'KH'}).success).toBe(true);
  expect(contractEndDate('2026-12-30',5)).toBe('2027-01-03');expect(contractEndDate('2026-12-30',1)).toBe('2026-12-30');expect(await countDocumentPages(pdf,'tripa.pdf')).toBe(3);
  await expect(countDocumentPages(Buffer.from('%PDF-not-a-real-file'),'tripa.pdf')).rejects.toMatchObject({status:422});
  const [outbox]=await db.select().from(authorMailOutbox);expect(outbox).toBeUndefined();
 },60000);
});
