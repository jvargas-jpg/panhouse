import {randomUUID} from 'node:crypto';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {eq} from 'drizzle-orm';
import {db} from '../server/db/client.js';
import {buildApp} from '../server/app.js';
import {externalIntegrations,fichasTrazabilidad,preparacionesProyecto,projectDriveFolders,projectDriveWorkspaces,proyectos,reunionesExtraccion,servicios,workItems} from '../server/db/schema/index.js';
import {crearProyectoDePrueba,crearUsuario} from './helpers/fixtures.js';
import {limpiarBaseDeDatos} from './helpers/db.js';
import {createSession} from '../server/helpers/session.js';
import {projectWorkspaceService} from '../server/modules/project-workspaces/service.js';
import {FOLDER_MIME} from '../server/modules/integrations/google-drive/adapter.js';
import {DriveIntegrationError} from '../server/modules/integrations/google-drive/errors.js';
import type {StorageItem} from '../server/modules/integrations/google-drive/provider.js';
const drive=vi.hoisted(()=>({items:new Map<string,StorageItem>(),bytes:new Map<string,Buffer>(),creates:vi.fn(),uploads:vi.fn()}));
vi.mock('../server/modules/integrations/google-drive/corporate.js',()=>({withCorporateDrive:async(work:Function)=>{
 const {db}=await import('../server/db/client.js'),{externalIntegrations}=await import('../server/db/schema/index.js');const [integration]=await db.select().from(externalIntegrations);
 return work({integration,storage:{
  allocateFolderIds:async(count:number)=>Array.from({length:count},()=>randomUUID()),
  getMetadata:async(id:string)=>{const f=drive.items.get(id);if(!f)throw new DriveIntegrationError('NOT_FOUND',404);return f;},
  listFolders:async({parentFolderId}:{parentFolderId:string})=>[...drive.items.values()].filter(f=>f.mimeType===FOLDER_MIME&&f.parents.includes(parentFolderId)),
  createFolder:async(input:any)=>{drive.creates(input);const id=input.providerFileId??randomUUID(),f:StorageItem={providerFileId:id,name:input.name,mimeType:FOLDER_MIME,parents:input.parentFolderId?[input.parentFolderId]:[],appProperties:input.appProperties??{},webViewLink:'https://drive.google.com/drive/folders/'+id};drive.items.set(id,f);return f;},
  uploadFile:async(input:any)=>{drive.uploads(input);const id=randomUUID(),f:StorageItem={providerFileId:id,name:input.name,mimeType:input.mimeType,parents:[input.parentFolderId],appProperties:{},webViewLink:'https://drive.google.com/file/d/'+id+'/view'};drive.items.set(id,f);drive.bytes.set(id,input.content);return f;},
  pinAuthorRevision:async(id:string)=>({revisionId:'fixed',mimeType:drive.items.get(id)!.mimeType}),
  readAuthorRevision:async(id:string)=>drive.bytes.get(id),deleteFileOrFolder:async(id:string)=>{drive.items.delete(id);},
 }});
}}));
const file={name:'Libro de prueba.pdf',contentBase64:Buffer.from('%PDF-1.4\nArchivo de prueba del flujo editorial').toString('base64')};
beforeEach(async()=>{await limpiarBaseDeDatos();drive.items.clear();drive.bytes.clear();vi.clearAllMocks();});
const cases=[{name:'Ghost',code:'EF',subtype:null,count:25},{name:'Crudo Tripa',code:'CR',subtype:'Tripa',count:28},{name:'Crudo Capítulo',code:'CR',subtype:'Capítulo',count:28},{name:'Sello Editorial',code:'SE',subtype:null,count:17}] as const;
describe('Matriz de reglas con proyectos nuevos y aprovisionamiento completo',()=>{
 it.each(cases)('$name: carpetas, remitente original, rol de edición y aprobación del Autor',async c=>{
  const specialist=await crearUsuario('especialista'),editor=await crearUsuario('editor'),p=await crearProyectoDePrueba({especialistaId:specialist.id}),author=await crearUsuario('autor',p.autorId);
  await db.update(servicios).set({codigo:c.code,nombre:c.name}).where(eq(servicios.id,p.servicioId));
  await db.update(proyectos).set({editorId:c.code==='SE'?null:editor.id,notificadoJefatura:true}).where(eq(proyectos.id,p.id));
  await db.insert(fichasTrazabilidad).values({proyectoId:p.id,ingresoServicioSubtipoCrudo:c.subtype,capitulosPactados:c.subtype==='Capítulo'?'2':c.code==='EF'?'1':null});
  const now=new Date();await db.insert(preparacionesProyecto).values({proyectoId:p.id,recibidoEn:now,expedienteRevisadoEn:now,primerContactoEn:now,reunionOperativaFecha:now,reunionOperativaRealizada:true,minutaUrl:'https://example.test/minuta',cronogramaUrl:'https://example.test/cronograma',grabacionUrl:'https://example.test/video',transcripcionUrl:'https://example.test/transcripcion',resumenGeminiUrl:'https://example.test/resumen',diagnosticoLibroUrl:'https://example.test/libro',diagnosticoAutorUrl:'https://example.test/autor',cuadroRetosUrl:'https://example.test/retos',estructuraPreliminaresUrl:'https://example.test/estructura',solicitudInformacionAutorUrl:'https://example.test/informacion'});
  if(c.code==='EF')await db.insert(reunionesExtraccion).values({proyectoId:p.id,numero:1,tipo:'capitulo',realizada:true,videoUrl:'https://example.test/entrevista',notasGeminiUrl:'https://example.test/notas'});
  await db.insert(externalIntegrations).values({provider:'google_drive',status:'connected',encryptedRefreshToken:'test-token',projectsRootFolderId:'test-root',projectsRootReady:true});
  drive.items.set('test-root',{providerFileId:'test-root',name:'Proyectos de prueba',mimeType:FOLDER_MIME,parents:[],appProperties:{},webViewLink:null});
  const ws=await projectWorkspaceService.create(p.id,specialist);expect(ws.status).toBe('READY');expect(ws.folderCount).toBe(c.count);
  const folders=await db.select().from(projectDriveFolders).where(eq(projectDriveFolders.workspaceId,ws.id!));
  expect(folders.every(f=>f.status==='READY'&&drive.items.has(f.driveFolderId))).toBe(true);
  const edition=folders.find(f=>f.key==='EDITING');expect(!!edition).toBe(c.code!=='SE');
  expect(drive.creates.mock.calls.some(([input])=>input.appProperties?.panhouseFolderKey==='EDITING')).toBe(c.code!=='SE');
  const createdCount=drive.creates.mock.calls.length;await projectWorkspaceService.create(p.id,specialist);expect(drive.creates).toHaveBeenCalledTimes(createdCount);
  const app=buildApp();await app.ready();try{
   const cookies={author:'panhouse_sid='+await createSession(author.id),editor:'panhouse_sid='+await createSession(editor.id),specialist:'panhouse_sid='+await createSession(specialist.id)};
   const call=(method:'GET'|'POST',url:string,role:keyof typeof cookies,payload?:object)=>app.inject({method,url:'/api'+url,headers:{cookie:cookies[role]},...(payload?{payload}:{})});
   const center=async()=>{const r=await call('GET','/proyectos/'+p.id+'/command-center','specialist');expect(r.statusCode,r.body).toBe(200);return r.json().guide;};
   const send=(kind:'chapter'|'manuscript'|'titles',version=0)=>call('POST','/editores/proyectos/'+p.id+'/revisiones','editor',{kind,expectedVersion:version,requestKey:randomUUID(),...(kind==='chapter'?{chapterNumber:1}:{}),...(kind==='titles'?{proposedTitles:version?['Otra propuesta de título']:['Un título para el libro']}:{file}),...(kind==='manuscript'?{chaptersConfirmed:true}:{})});
   const decide=(id:string,decision='approved')=>call('POST','/autor/approvals/'+id+'/editorial-decision','author',{decision,...(decision==='changes_requested'?{file}:{})});
   const rawChapter='/autor/projects/'+p.id+'/raw-chapters',rawManuscript='/autor/projects/'+p.id+'/raw-manuscript',sello='/autor/projects/'+p.id+'/sello-source';
   let guide=await center();expect(guide.paths.some((p:any)=>p.id==='edicion')).toBe(c.code!=='SE');
   if(c.code==='SE'){
    expect(guide.planning.activities.some((a:any)=>a.processId==='edicion')).toBe(false);expect(guide.paths.find((p:any)=>p.id==='correccion')).toMatchObject({waitingFor:'Autor',canOperate:false});
    expect((await send('chapter')).statusCode).toBe(404);expect((await call('GET',rawChapter,'author')).statusCode).toBe(400);expect((await call('GET',rawManuscript,'author')).statusCode).toBe(400);
    const payload={requestKey:randomUUID(),title:'Título definitivo del Autor',file};expect((await call('POST',sello,'editor',payload)).statusCode).toBe(403);
    const r=await call('POST',sello,'author',payload);expect(r.statusCode,r.body).toBe(200);expect(r.json().submittedBy).toBe(author.id);
    expect(drive.uploads.mock.calls[0]![0].parentFolderId).toBe(folders.find(f=>f.key==='CORRECTION_INPUT')!.driveFolderId);
    guide=await center();for(const id of ['correccion','direccion_creativa'])expect(guide.paths.find((p:any)=>p.id===id)).toMatchObject({canOperate:true,waitingFor:null});
    expect((await db.select().from(workItems)).some(w=>w.tipo==='edicion')).toBe(false);expect([...drive.items.values()].some(f=>f.appProperties.panhouseFolderKey==='EDITING'||/^Edición(?:\s|$)/.test(f.name))).toBe(false);return;
   }
   expect((await call('POST','/editores/proyectos/'+p.id+'/revisiones','author',{kind:'chapter',chapterNumber:1,expectedVersion:0,requestKey:randomUUID(),file})).statusCode).toBe(403);
   const kind=c.subtype==='Tripa'?'manuscript':'chapter';
   if(c.code==='EF'){
    expect(guide.paths.find((p:any)=>p.id==='edicion').waitingFor).toBe('Editor');
    expect((await call('POST',rawChapter,'author',{number:1,requestKey:randomUUID(),file})).statusCode).toBe(400);
    expect((await call('POST',rawManuscript,'author',{requestKey:randomUUID(),preliminariesIncluded:true,file})).statusCode).toBe(400);
   }else{
    expect(guide.paths.find((p:any)=>p.id==='edicion').waitingFor).toBe('Autor');expect((await send(kind)).statusCode).toBe(409);expect(drive.uploads).not.toHaveBeenCalled();
    const url=c.subtype==='Tripa'?rawManuscript:rawChapter,payload={requestKey:randomUUID(),file,...(c.subtype==='Tripa'?{preliminariesIncluded:true}:{number:1})};
    expect((await call('POST',url,'editor',payload)).statusCode).toBe(403);const raw=await call('POST',url,'author',payload);expect(raw.statusCode,raw.body).toBe(200);expect(raw.json().submittedBy).toBe(author.id);
    expect((await center()).paths.find((p:any)=>p.id==='edicion').waitingFor).toBe('Editor');
    if(c.subtype==='Capítulo')expect((await call('POST',rawChapter,'author',{number:2,requestKey:randomUUID(),file})).statusCode).toBe(409);
   }
   const review=await send(kind);expect(review.statusCode,review.body).toBe(200);
   expect((await center()).paths.find((p:any)=>p.id==='edicion')).toMatchObject({waitingFor:'Autor',canContinue:false});
   expect((await decide(review.json().id,'changes_requested')).statusCode).toBe(200);const revised=await send(kind,1);expect(revised.statusCode,revised.body).toBe(200);expect((await decide(revised.json().id)).statusCode).toBe(200);
   if(c.subtype==='Capítulo'){const next=await call('POST',rawChapter,'author',{number:2,finalChapter:true,requestKey:randomUUID(),file});expect(next.statusCode,next.body).toBe(200);}
   if(c.subtype==='Tripa'){
    const titles=await send('titles');expect(titles.statusCode,titles.body).toBe(200);const rejected=await call('POST','/autor/approvals/'+titles.json().id+'/editorial-decision','author',{decision:'changes_requested'});expect(rejected.statusCode,rejected.body).toBe(200);
    expect((await center()).paths.find((p:any)=>p.id==='edicion').canContinue).toBe(false);const next=await send('titles',1);expect(next.statusCode,next.body).toBe(200);
    const accepted=await call('POST','/autor/approvals/'+next.json().id+'/editorial-decision','author',{decision:'approved',selectedTitle:'Otra propuesta de título'});expect(accepted.statusCode,accepted.body).toBe(200);expect((await center()).paths.find((p:any)=>p.id==='edicion').canContinue).toBe(true);
   }
  }finally{await app.close();}
 },60000);
});
