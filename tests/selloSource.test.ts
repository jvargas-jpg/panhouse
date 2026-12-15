import {randomUUID} from 'node:crypto';
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {eq} from 'drizzle-orm';
import {PDFDocument} from 'pdf-lib';
import {db} from '../server/db/client.js';
import {buildApp} from '../server/app.js';
import {approvalRequests,externalCorrectionContracts,fichasTrazabilidad,projectDriveFolders,projectDriveWorkspaces,proyectos,servicios,workItems} from '../server/db/schema/index.js';
import {crearAutor,crearProyectoDePrueba,crearUsuario,completarPreparacionDePrueba} from './helpers/fixtures.js';
import {limpiarBaseDeDatos} from './helpers/db.js';
import {createSession} from '../server/helpers/session.js';
import {createCreativeMeetingRequest} from '../server/helpers/creativeRequests.js';
import {correctionContractContext,requestExternalCorrection} from '../server/helpers/correctionExternal.js';
import {CONTRACT_TYPES,EXTERNAL_CONTRACTORS} from '../shared/correctionContract.js';
const drive=vi.hoisted(()=>({bytes:new Map<string,Buffer>(),uploads:vi.fn(),pins:vi.fn()}));
vi.mock('../server/modules/integrations/google-drive/corporate.js',()=>({withCorporateDrive:async(work:Function)=>{
 const {db}=await import('../server/db/client.js'),{externalIntegrations}=await import('../server/db/schema/index.js');const [integration]=await db.select().from(externalIntegrations);
 return work({integration,storage:{uploadFile:async(input:any)=>{drive.uploads(input);const id=randomUUID();drive.bytes.set(id,input.content);return {providerFileId:id};},pinAuthorRevision:async(id:string)=>{drive.pins(id);return {revisionId:'fixed',mimeType:'application/pdf'};},readAuthorRevision:async(id:string,revision:string)=>{expect(revision).toBe('fixed');return drive.bytes.get(id)!;}}});
}}));
beforeEach(async()=>{await limpiarBaseDeDatos();vi.clearAllMocks();drive.bytes.clear();});
async function fixture(){
 const specialist=await crearUsuario('especialista'),p=await crearProyectoDePrueba({especialistaId:specialist.id});await db.update(servicios).set({codigo:'SE',nombre:'Sello Editorial'}).where(eq(servicios.id,p.servicioId));
 const author=await crearUsuario('autor',p.autorId),other=await crearAutor(),outsider=await crearUsuario('autor',other.id);await db.insert(fichasTrazabilidad).values({proyectoId:p.id});
 await completarPreparacionDePrueba(p.id);const [ws]=await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,p.id));
 await db.insert(projectDriveFolders).values([{workspaceId:ws!.id,key:'CORRECTION_INPUT',driveFolderId:'input',displayName:'Para corregir',templatePath:'Corrección/Para corregir',status:'READY'},{workspaceId:ws!.id,key:'CORRECTION',driveFolderId:'correction',displayName:'Corrección',templatePath:'Corrección',status:'READY'}]);
 const doc=await PDFDocument.create();doc.addPage();doc.addPage();const pdf=Buffer.from(await doc.save());
 const app=buildApp();await app.ready();const cookies={author:'panhouse_sid='+await createSession(author.id),outsider:'panhouse_sid='+await createSession(outsider.id),specialist:'panhouse_sid='+await createSession(specialist.id)};
 const call=(method:'GET'|'POST',path:string,role:keyof typeof cookies='author',payload?:object)=>app.inject({method,url:'/api'+path,headers:{cookie:cookies[role]},...(payload?{payload}:{})});
 const base='/autor/projects/'+p.id+'/sello-source',input={requestKey:randomUUID(),title:'El título de Jhosep',subtitle:'',file:{name:'Mi libro.pdf',contentBase64:pdf.toString('base64')}};
 const guide=async()=>{const r=await call('GET','/proyectos/'+p.id+'/command-center','specialist');expect(r.statusCode,r.body).toBe(200);return r.json().guide;};
 return {app,p,author,specialist,call,base,input,pdf,guide};
}
describe('Sello Editorial: entrega directa del Autor',()=>{
 it('exige tripa y título del Autor y habilita Corrección y Creativa sin revisión editorial',async()=>{
  const f=await fixture();try{
   let g=await f.guide();expect(g.paths.some((p:any)=>p.id==='edicion')).toBe(false);expect(g.paths.find((p:any)=>p.id==='correccion')).toMatchObject({canOperate:false,waitingFor:'Autor'});expect(g.paths.find((p:any)=>p.id==='direccion_creativa')).toMatchObject({canOperate:false,waitingFor:'Autor'});
   await expect(correctionContractContext(f.p.id,f.specialist)).rejects.toThrow(/Autor debe entregar/);await expect(createCreativeMeetingRequest(f.p.id,f.specialist.id)).rejects.toThrow(/Autor debe entregar/);
   await db.update(proyectos).set({tituloDefinitivo:'Solo un título'}).where(eq(proyectos.id,f.p.id));await expect(createCreativeMeetingRequest(f.p.id,f.specialist.id)).rejects.toThrow(/Autor debe entregar/);
   expect((await f.call('POST',f.base,'specialist',f.input)).statusCode).toBe(403);expect((await f.call('POST',f.base,'outsider',f.input)).statusCode).toBe(404);
   expect((await f.call('POST',f.base,'author',{...f.input,title:' '})).statusCode).toBe(400);expect((await f.call('POST',f.base,'author',{requestKey:randomUUID(),title:'Título'})).statusCode).toBe(400);expect(drive.uploads).not.toHaveBeenCalled();
   const sent=await f.call('POST',f.base,'author',f.input);expect(sent.statusCode,sent.body).toBe(200);const source=sent.json();expect(source).toMatchObject({title:f.input.title,submittedBy:f.author.id,revisionId:'fixed'});
   expect((await f.call('POST',f.base,'author',f.input)).json()).toEqual(source);expect(drive.uploads).toHaveBeenCalledTimes(1);expect(drive.uploads.mock.calls[0]![0].parentFolderId).toBe('input');expect(drive.pins).toHaveBeenCalledTimes(1);
   const downloaded=await f.call('GET',f.base+'/content');expect(downloaded.rawPayload.equals(f.pdf)).toBe(true);expect((await f.call('GET',f.base+'/content','outsider')).statusCode).toBe(404);
   expect((await f.call('GET',f.base)).json()).toMatchObject({canSubmit:false,source:{title:f.input.title}});expect((await f.call('POST',f.base,'author',{...f.input,requestKey:randomUUID()})).statusCode).toBe(409);
   const [p]=await db.select().from(proyectos).where(eq(proyectos.id,f.p.id));expect(p).toMatchObject({tituloDefinitivo:f.input.title,subtituloEstado:'none',crudoTripaAutor:null});expect(p!.manuscritoUrl).toContain(source.fileId);
   g=await f.guide();expect(g.paths.find((p:any)=>p.id==='correccion')).toMatchObject({canOperate:true,waitingFor:null});expect(g.paths.find((p:any)=>p.id==='direccion_creativa')).toMatchObject({canOperate:true,waitingFor:null});expect(g.planning.activities.some((a:any)=>a.processId==='edicion')).toBe(false);
   const ctx=await correctionContractContext(f.p.id,f.specialist);expect(ctx).toMatchObject({title:f.input.title,pages:2,approvalId:f.input.requestKey,sourceKind:'author'});
   const c=await requestExternalCorrection(f.p.id,{requestKey:randomUUID(),approvalId:ctx.approvalId,contractTypes:[CONTRACT_TYPES[0]],contractor:EXTERNAL_CONTRACTORS[0],subtitle:'',days:3,startDate:'2026-12-15',observations:''},f.specialist);expect(c.id).toBeTruthy();
   const [contract]=await db.select().from(externalCorrectionContracts);expect(contract!.snapshot).toMatchObject({sourceKind:'author',documentId:null,pages:2,title:f.input.title});expect(drive.uploads.mock.calls[1]![0].content.equals(f.pdf)).toBe(true);
   expect(await createCreativeMeetingRequest(f.p.id,f.specialist.id)).toBeTruthy();expect(await db.select().from(approvalRequests)).toHaveLength(0);expect((await db.select().from(workItems)).some(w=>w.tipo==='edicion')).toBe(false);
  }finally{await f.app.close();}
 },60000);
 it('bloquea entregas pausadas y no utiliza la carpeta de otro contexto de Drive',async()=>{
  const f=await fixture();try{
   await db.update(proyectos).set({estado:'pausado'}).where(eq(proyectos.id,f.p.id));expect((await f.call('GET',f.base)).json().canSubmit).toBe(false);expect((await f.call('POST',f.base,'author',f.input)).statusCode).toBe(409);
   await db.update(proyectos).set({estado:'en_proceso'}).where(eq(proyectos.id,f.p.id));await db.update(projectDriveWorkspaces).set({storageContextId:randomUUID()}).where(eq(projectDriveWorkspaces.projectId,f.p.id));expect((await f.call('POST',f.base,'author',f.input)).statusCode).toBe(409);expect(drive.uploads).not.toHaveBeenCalled();
   await db.update(servicios).set({codigo:'CR'}).where(eq(servicios.id,f.p.servicioId));expect((await f.call('GET',f.base)).statusCode).toBe(400);
  }finally{await f.app.close();}
 });
});
