import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '../server/db/client.js';
import { approvalRequests, authorDocuments, notificaciones, projectDriveFolders, projectDriveWorkspaces, proyectos, reunionesExtraccion, servicios, workItems } from '../server/db/schema/index.js';
import { buildApp } from '../server/app.js';
import { createSession } from '../server/helpers/session.js';
import { editorialInterventions } from '../server/helpers/editorialChief.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import { completarPreparacionDePrueba, crearAutor, crearProyectoDePrueba, crearUsuario } from './helpers/fixtures.js';
import type { StorageItem } from '../server/modules/integrations/google-drive/provider.js';
import {editorialAssets,fichasTrazabilidad} from '../server/db/schema/index.js';
import {KIT_SLOTS} from '../shared/editorialAssets.js';
import {env} from '../server/config/env.js';
import {Readable} from 'node:stream';
const drive=vi.hoisted(()=>({items:new Map<string,any>(),bytes:new Map<string,Buffer>(),uploads:vi.fn(),pin:vi.fn(),download:vi.fn()}));
vi.mock('../server/modules/integrations/google-drive/corporate.js',()=>({withCorporateDrive:async(work:Function)=>{
  const {db}=await import('../server/db/client.js'),{externalIntegrations}=await import('../server/db/schema/index.js');
  const [integration]=await db.select().from(externalIntegrations);
  const storage={
    downloadFile:(input:unknown)=>drive.download(input),
    listFolders:async({parentFolderId}:{parentFolderId:string})=>[...drive.items.values()].filter(f=>f.mimeType==='application/vnd.google-apps.folder'&&f.parents.includes(parentFolderId)),
    createFolder:async(input:any)=>{const f={providerFileId:randomUUID(),name:input.name,mimeType:'application/vnd.google-apps.folder',parents:[input.parentFolderId],appProperties:input.appProperties??{},webViewLink:null};drive.items.set(f.providerFileId,f);return f;},
    uploadFile:async(input:any)=>{drive.uploads(input);const f={providerFileId:randomUUID(),name:input.name,mimeType:input.mimeType,parents:[input.parentFolderId],appProperties:{},webViewLink:null};drive.items.set(f.providerFileId,f);const chunks:Buffer[]=[];if(input.content instanceof Readable){for await(const chunk of input.content)chunks.push(Buffer.from(chunk));}else chunks.push(input.content);drive.bytes.set(f.providerFileId,Buffer.concat(chunks));return f;},
    pinAuthorRevision:async(id:string)=>{drive.pin(id);return {revisionId:id+'-fixed-revision',mimeType:drive.items.get(id)?.mimeType??'application/pdf'};},
    readAuthorRevision:async(id:string)=>drive.bytes.get(id)??Buffer.from('%PDF-1.4 test'),
  };
  return work({integration,storage});
}}));
const file={name:'capitulo.pdf',contentBase64:Buffer.from('%PDF-1.4\nDocumento de prueba').toString('base64')};
beforeEach(async()=>{await limpiarBaseDeDatos();drive.items.clear();drive.bytes.clear();vi.clearAllMocks();drive.download.mockImplementation(async()=>({name:'Documento.pdf',mimeType:'application/pdf',content:Readable.from(Buffer.from('%PDF-1.4\nDocumento importado'))}));});
async function fixture(chapterCount=1){
  const editor=await crearUsuario('editor'),specialist=await crearUsuario('especialista');
  const p=await crearProyectoDePrueba({especialistaId:specialist.id});
  await db.update(proyectos).set({editorId:editor.id,notificadoJefatura:true}).where(eq(proyectos.id,p.id));
  await db.insert(fichasTrazabilidad).values({proyectoId:p.id});
  await db.update(servicios).set({codigo:'EF'}).where(eq(servicios.id,p.servicioId));
  const author=await crearUsuario('autor',p.autorId),otherAuthor=await crearAutor(),outsider=await crearUsuario('autor',otherAuthor.id);
  await completarPreparacionDePrueba(p.id);
  await db.insert(editorialAssets).values(KIT_SLOTS.map(slot=>({projectId:p.id,slot,version:1,name:slot+'.pdf',mimeType:'application/pdf',driveFileId:'kit-'+slot,requestKey:randomUUID(),uploadedBy:editor.id})));
  if(chapterCount>1)await db.insert(reunionesExtraccion).values(Array.from({length:chapterCount-1},(_,i)=>({proyectoId:p.id,numero:i+2,fechaHora:new Date('2026-10-01'),realizada:true,videoUrl:'https://example.test/video',notasGeminiUrl:'https://example.test/notas'})));
  const [workspace]=await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,p.id));
  await db.insert(projectDriveFolders).values({workspaceId:workspace!.id,key:'EDITING',driveFolderId:'editing-root',displayName:'Edición',templatePath:'/Edición',status:'READY'});
  await db.insert(projectDriveFolders).values({workspaceId:workspace!.id,key:'CONTENT_EXTRACTIONS',driveFolderId:'extractions-root',displayName:'Extracciones de contenido',templatePath:'/Edición/Extracciones de contenido',status:'READY'});
  drive.items.set('editing-root',{providerFileId:'editing-root',name:'Edición',mimeType:'application/vnd.google-apps.folder',parents:[],appProperties:{}} satisfies Omit<StorageItem,'webViewLink'>);
  const app=buildApp();await app.ready();
  const cookies={editor:'panhouse_sid='+await createSession(editor.id),author:'panhouse_sid='+await createSession(author.id),outsider:'panhouse_sid='+await createSession(outsider.id),specialist:'panhouse_sid='+await createSession(specialist.id)};
  const call=(method:'GET'|'POST',url:string,role:keyof typeof cookies='editor',payload?:unknown)=>app.inject({method,url,headers:{cookie:cookies[role]},...(payload?{payload:payload as object}:{})});
  const send=(input:object)=>call('POST',`/api/editores/proyectos/${p.id}/revisiones`,'editor',{kind:'chapter',chapterNumber:1,expectedVersion:0,requestKey:randomUUID(),file,...input});
  const decide=(id:string,input:object={decision:'approved'})=>call('POST',`/api/autor/approvals/${id}/editorial-decision`,'author',input);
  const guide=async()=>{const r=await call('GET',`/api/editores/proyectos/${p.id}/guia`);expect(r.statusCode,r.body).toBe(200);return r.json();};
  const approveChapter=async(number=1)=>{const r=await send({chapterNumber:number});expect(r.statusCode,r.body).toBe(200);const d=await decide(r.json().id);expect(d.statusCode,d.body).toBe(200);return r.json().id as string;};
  const continueAudio=async()=>{const r=await call('POST',`/api/editores/proyectos/${p.id}/audiocapitulos/continuar`,'editor',{});expect(r.statusCode,r.body).toBe(200);};
  return {app,p,editor,author,specialist,call,send,decide,guide,approveChapter,continueAudio};
}
describe('Guía de edición: capítulos, tripa y títulos',()=>{
  it.each([true,false])('Crudo Tripa: original del Autor, preliminares incluidos=%s, revisiones completas y elección de título',async(preliminariesIncluded)=>{
    const f=await fixture();try{
      await db.update(servicios).set({codigo:'CR'}).where(eq(servicios.id,f.p.servicioId));
      await db.update(fichasTrazabilidad).set({ingresoServicioSubtipoCrudo:'Tripa',capitulosPactados:'8'}).where(eq(fichasTrazabilidad.proyectoId,f.p.id));
      await db.delete(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,f.p.id));
      await db.delete(editorialAssets).where(eq(editorialAssets.projectId,f.p.id));
      const rawUrl=`/api/autor/projects/${f.p.id}/raw-manuscript`,prelimUrl=`/api/autor/projects/${f.p.id}/preliminaries`;
      const center=async()=>(await f.call('GET',`/api/proyectos/${f.p.id}/command-center`,'specialist')).json();
      let g=await f.guide();expect(g.mode).toBe('crudo_manuscript');expect(g.currentStep).toBe('manuscript');expect(g.chapters).toHaveLength(0);
      let c=await center(),path=c.guide.paths.find((p:any)=>p.id==='edicion');expect(path.waitingFor).toBe('Autor');expect(path.editorialTracking.editorStatus).toBe('Esperando la tripa completa del Autor');
      const clock=c.guide.planning.activities.find((a:any)=>a.id===path.timingActivityId);expect(clock.responsibleActor).toBe('Autor');expect(c.guide.planning.activities.some((a:any)=>a.id.startsWith('chapter:'))).toBe(false);
      expect((await f.send({kind:'manuscript',chaptersConfirmed:true})).statusCode).toBe(409);expect(drive.uploads).not.toHaveBeenCalled();
      expect((await f.send({})).statusCode).toBe(400);
      const input={requestKey:randomUUID(),preliminariesIncluded,file};
      expect((await f.call('POST',rawUrl,'editor',input)).statusCode).toBe(403);expect((await f.call('POST',rawUrl,'outsider',input)).statusCode).toBe(404);
      const delivered=await f.call('POST',rawUrl,'author',input);expect(delivered.statusCode,delivered.body).toBe(200);
      const repeated=await f.call('POST',rawUrl,'author',input);expect(repeated.statusCode,repeated.body).toBe(200);expect(repeated.json()).toEqual(delivered.json());expect(drive.uploads).toHaveBeenCalledTimes(1);
      expect((await f.call('GET',rawUrl+'/content','author')).statusCode).toBe(200);
      expect((await f.call('GET',rawUrl+'/content','outsider')).statusCode).toBe(404);
      expect((await f.call('GET',`/api/editores/proyectos/${f.p.id}/tripa-original`)).statusCode).toBe(200);
      let progress=(await f.call('GET',rawUrl,'author')).json();expect(progress.preliminariesComplete).toBe(preliminariesIncluded);expect(progress.canSubmit).toBe(false);
      if(!preliminariesIncluded){
        expect((await f.send({kind:'manuscript',chaptersConfirmed:true})).statusCode).toBe(409);
        expect((await f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',{slot:'prologue',requestKey:randomUUID(),file})).statusCode).toBe(403);
        for(const slot of ['about_author','prologue','dedication','acknowledgments']){const r=await f.call('POST',prelimUrl,'author',{slot,requestKey:randomUUID(),file});expect(r.statusCode,r.body).toBe(200);}
      }else expect((await f.call('POST',prelimUrl,'author',{slot:'prologue',requestKey:randomUUID(),file})).statusCode).toBe(409);
      g=await f.guide();expect(g.preliminariesComplete).toBe(true);expect(g.kitComplete).toBe(false);expect(g.audioStepContinuedAt).toBeNull();
      c=await center();path=c.guide.paths.find((p:any)=>p.id==='edicion');expect(path.editorialTracking.editorStatus).toBe('Editando la tripa completa');expect(path.waitingFor).toBe('Editor');
      const first=await f.send({kind:'manuscript',chaptersConfirmed:true});expect(first.statusCode,first.body).toBe(200);
      expect((await f.send({kind:'titles',file:undefined,proposedTitles:['El libro del Autor']})).statusCode).toBe(409);
      expect((await f.decide(first.json().id,{decision:'changes_requested',feedback:'Sin archivo'})).statusCode).toBe(400);
      expect((await f.decide(first.json().id,{decision:'changes_requested',file})).statusCode).toBe(200);
      g=await f.guide();expect(g.manuscript.status).toBe('changes_requested');expect(g.manuscript.response.feedbackFile).toBeTruthy();
      expect((await f.call('GET',`/api/editores/proyectos/${f.p.id}/revisiones/${first.json().id}/feedback`)).statusCode).toBe(200);
      const second=await f.send({kind:'manuscript',expectedVersion:1,chaptersConfirmed:true});expect(second.statusCode,second.body).toBe(200);expect((await f.decide(second.json().id)).statusCode).toBe(200);
      const titles=await f.send({kind:'titles',file:undefined,proposedTitles:['El libro del Autor','El primer camino']});expect(titles.statusCode,titles.body).toBe(200);expect((await f.decide(titles.json().id,{decision:'changes_requested'})).statusCode).toBe(200);
      c=await center();expect(c.guide.paths.find((p:any)=>p.id==='edicion').canContinue).toBe(false);
      const nextTitles=await f.send({kind:'titles',file:undefined,expectedVersion:1,proposedTitles:['Una nueva historia']});expect(nextTitles.statusCode,nextTitles.body).toBe(200);expect((await f.decide(nextTitles.json().id,{decision:'approved',selectedTitle:'Una nueva historia'})).statusCode).toBe(200);
      g=await f.guide();expect(g.currentStep).toBe('complete');expect(g.history.filter((r:any)=>r.metadata.kind==='manuscript')).toHaveLength(2);expect(g.history.filter((r:any)=>r.metadata.kind==='titles')).toHaveLength(2);
      c=await center();expect(c.guide.paths.find((p:any)=>p.id==='edicion')).toMatchObject({canContinue:true,editorialTracking:{mode:'crudo_manuscript',complete:true,approvedTitle:'Una nueva historia'}});
      progress=(await f.call('GET',rawUrl,'author')).json();expect(progress.source).toEqual(delivered.json());expect(progress.selectedTitle).toBe('Una nueva historia');expect(progress.canSubmitPreliminaries).toBe(false);
    }finally{await f.app.close();}
  });
  it('Crudo Capítulo: el Autor entrega uno por uno, aprueba las ediciones y entrega los preliminares antes de la tripa',async()=>{
    const f=await fixture();try{
      await db.update(servicios).set({codigo:'CR'}).where(eq(servicios.id,f.p.servicioId));
      await db.update(fichasTrazabilidad).set({ingresoServicioSubtipoCrudo:'Capítulo',capitulosPactados:null}).where(eq(fichasTrazabilidad.proyectoId,f.p.id));
      await db.delete(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,f.p.id));
      await db.delete(editorialAssets).where(eq(editorialAssets.projectId,f.p.id));
      const rawUrl=`/api/autor/projects/${f.p.id}/raw-chapters`,prelimUrl=`/api/autor/projects/${f.p.id}/preliminaries`,assetUrl=`/api/editores/proyectos/${f.p.id}/documentos`;
      const raw=(number:number,finalChapter=false)=>f.call('POST',rawUrl,'author',{number,finalChapter,requestKey:randomUUID(),file});
      const asset=(slot:string,role:'author'|'editor'='author')=>f.call('POST',role==='author'?prelimUrl:assetUrl,role,{slot,requestKey:randomUUID(),file});
      let g=await f.guide();expect(g.mode).toBe('crudo_chapter');expect(g.currentStep).toBe('chapters');expect(g.chapters).toHaveLength(0);
      let progress=(await f.call('GET',rawUrl,'author')).json();expect(progress).toMatchObject({canSubmit:true,nextNumber:1,scopeConfirmed:false,canSubmitPreliminaries:false});
      expect((await f.call('POST',rawUrl,'editor',{number:1,requestKey:randomUUID(),file})).statusCode).toBe(403);
      expect((await f.call('GET',rawUrl,'outsider')).statusCode).toBe(404);
      expect((await f.send({})).statusCode).toBe(409);expect(drive.uploads).not.toHaveBeenCalled();
      expect((await asset('prologue')).statusCode).toBe(409);
      const initial=(await f.call('GET',`/api/proyectos/${f.p.id}/command-center`,'specialist')).json().guide.paths.find((p:any)=>p.id==='edicion');
      expect(initial.waitingFor).toBe('Autor');expect(initial.editorialTracking.editorStatus).toBe('Esperando entrega de capítulo del Autor');
      expect((await raw(2)).statusCode).toBe(409);
      const first=await raw(1);expect(first.statusCode,first.body).toBe(200);
      g=await f.guide();expect(g.chapters[0].source).toMatchObject({submittedBy:f.author.id});
      expect((await f.call('GET',`/api/editores/proyectos/${f.p.id}/crudos/1`)).statusCode).toBe(200);
      expect((await f.call('GET',`/api/autor/projects/${f.p.id}/raw-chapters/1/content`,'outsider')).statusCode).toBe(404);
      let edited=await f.send({});expect(edited.statusCode,edited.body).toBe(200);
      expect((await raw(2)).statusCode).toBe(409);
      expect((await f.decide(edited.json().id,{decision:'changes_requested',feedback:'Los comentarios deben ir en el archivo'})).statusCode).toBe(400);
      expect((await f.decide(edited.json().id,{decision:'changes_requested',feedback:'Ajustar el cierre',file})).statusCode).toBe(200);
      edited=await f.send({expectedVersion:1});expect(edited.statusCode,edited.body).toBe(200);
      expect((await f.decide(edited.json().id)).statusCode).toBe(200);
      expect((await f.guide()).currentStep).toBe('chapters');
      progress=(await f.call('GET',rawUrl,'author')).json();expect(progress).toMatchObject({nextNumber:2,canSubmit:true,scopeConfirmed:false});
      const second=await raw(2,true);expect(second.statusCode,second.body).toBe(200);
      progress=(await f.call('GET',rawUrl,'author')).json();expect(progress).toMatchObject({nextNumber:null,rawChaptersComplete:true,canSubmitPreliminaries:true,scopeConfirmed:true});
      expect((await raw(3)).statusCode).toBe(409);
      expect((await f.send({kind:'manuscript',chaptersConfirmed:true})).statusCode).toBe(409);
      const secondEdited=await f.send({chapterNumber:2});expect(secondEdited.statusCode,secondEdited.body).toBe(200);expect((await f.decide(secondEdited.json().id)).statusCode).toBe(200);
      g=await f.guide();expect(g.currentStep).toBe('kit');expect(g.preliminariesComplete).toBe(false);
      expect((await asset('prologue','editor')).statusCode).toBe(403);
      expect((await asset('synopsis')).statusCode).toBe(403);
      for(const slot of ['about_author','prologue','dedication','acknowledgments']){const r=await asset(slot);expect(r.statusCode,r.body).toBe(200);}
      for(const slot of ['synopsis','summary']){const r=await asset(slot,'editor');expect(r.statusCode,r.body).toBe(200);}
      g=await f.guide();expect(g.kitComplete).toBe(true);expect(g.preliminariesComplete).toBe(true);
      await f.continueAudio();
      const manuscript=await f.send({kind:'manuscript',chaptersConfirmed:true});expect(manuscript.statusCode,manuscript.body).toBe(200);
      expect((await asset('prologue')).statusCode).toBe(409);
      const titleBatch=['El viaje de Jhosep','Una historia para contar'];
      expect((await f.send({kind:'titles',file:undefined,proposedTitles:titleBatch})).statusCode).toBe(409);
      expect((await f.decide(manuscript.json().id,{decision:'changes_requested',feedback:'Ajustes de la tripa sin archivo'})).statusCode).toBe(400);
      expect((await f.decide(manuscript.json().id,{decision:'changes_requested',file,feedback:'Comentarios dentro de la tripa adjunta'})).statusCode).toBe(200);
      g=await f.guide();expect(g.currentStep).toBe('manuscript');expect(g.manuscript.status).toBe('changes_requested');
      expect(g.manuscript.response.feedbackFile).toBeTruthy();
      const feedback=await f.call('GET',`/api/editores/proyectos/${f.p.id}/revisiones/${manuscript.json().id}/feedback`);expect(feedback.statusCode,feedback.body).toBe(200);
      const revisedManuscript=await f.send({kind:'manuscript',expectedVersion:1,chaptersConfirmed:true});expect(revisedManuscript.statusCode,revisedManuscript.body).toBe(200);
      g=await f.guide();expect(g.manuscript.metadata.version).toBe(2);expect(g.manuscript.status).toBe('pending');expect(g.history.filter((r:any)=>r.metadata.kind==='manuscript')).toHaveLength(2);
      expect((await f.decide(revisedManuscript.json().id)).statusCode).toBe(200);
      const titles=await f.send({kind:'titles',file:undefined,proposedTitles:titleBatch});expect(titles.statusCode,titles.body).toBe(200);
      expect((await f.decide(titles.json().id,{decision:'approved',selectedTitle:'Un título que no fue propuesto'})).statusCode).toBe(400);
      expect((await f.decide(titles.json().id,{decision:'changes_requested'})).statusCode).toBe(200);
      g=await f.guide();expect(g.currentStep).toBe('titles');expect(g.titles.status).toBe('changes_requested');expect(g.selectedTitle).toBeNull();
      const current=(await f.call('GET',`/api/proyectos/${f.p.id}/command-center`,'specialist')).json().guide.paths.find((p:any)=>p.id==='edicion');expect(current.canContinue).toBe(false);expect(current.editorialTracking.complete).toBe(false);
      expect((await f.send({kind:'titles',file:undefined,expectedVersion:1,proposedTitles:titleBatch})).statusCode).toBe(400);
      const newTitles=await f.send({kind:'titles',file:undefined,expectedVersion:1,proposedTitles:['Las páginas de mi vida','Volver a escribir']});expect(newTitles.statusCode,newTitles.body).toBe(200);
      g=await f.guide();expect(g.titles.metadata.version).toBe(2);expect(g.history.filter((r:any)=>r.metadata.kind==='titles')).toHaveLength(2);
      expect((await f.decide(newTitles.json().id,{decision:'approved',selectedTitle:'Las páginas de mi vida'})).statusCode).toBe(200);
      const final=(await f.call('GET',`/api/proyectos/${f.p.id}/command-center`,'specialist')).json().guide.paths.find((p:any)=>p.id==='edicion');
      expect(final.editorialTracking).toMatchObject({mode:'crudo_chapter',complete:true,approvedTitle:'Las páginas de mi vida'});expect(final.canContinue).toBe(true);
    }finally{await f.app.close();}
  });
  it('presenta Audiocapítulos tras el kit y recuerda Continuar sin exigir ni fabricar audios',async()=>{
    const f=await fixture();try{
      const endpoint=`/api/editores/proyectos/${f.p.id}/audiocapitulos/continuar`;
      expect((await f.call('POST',endpoint,'editor',{})).statusCode).toBe(409);
      expect((await f.call('POST',endpoint,'specialist',{})).statusCode).toBe(403);
      expect((await f.call('POST',`/api/editores/proyectos/${randomUUID()}/audiocapitulos/continuar`,'editor',{})).statusCode).toBe(404);
      await f.approveChapter();
      let g=await f.guide();expect(g.currentStep).toBe('audio');expect(g.audioStepContinuedAt).toBeNull();
      const premature=await f.send({kind:'manuscript',chaptersConfirmed:true});expect(premature.statusCode,premature.body).toBe(409);
      expect(premature.json().error).toContain('Audiocapítulos');
      expect((await f.guide()).audioStepContinuedAt).toBeNull();
      const uploads=drive.uploads.mock.calls.length;
      const continued=await f.call('POST',endpoint,'editor',{});expect(continued.statusCode,continued.body).toBe(200);
      g=await f.guide();expect(g.currentStep).toBe('manuscript');expect(g.assets.some((a:any)=>a.slot==='audio')).toBe(false);
      const decidedAt=g.audioStepContinuedAt;expect(decidedAt).toBeTruthy();
      expect((await f.call('POST',endpoint,'editor',{})).statusCode).toBe(200);
      expect((await f.guide()).audioStepContinuedAt).toBe(decidedAt);expect(drive.uploads).toHaveBeenCalledTimes(uploads);
      expect((await f.send({kind:'manuscript',chaptersConfirmed:true})).statusCode).toBe(200);
    }finally{await f.app.close();}
  },60000);
  it('recorre estructura, kit, feedback y tripa sin subir ni descargar archivos y conserva las carpetas',async()=>{
    const f=await fixture();try{
      await db.delete(editorialAssets).where(eq(editorialAssets.projectId,f.p.id));
      const [structure]=await db.insert(reunionesExtraccion).values({proyectoId:f.p.id,tipo:'estructura',numero:1,fechaHora:new Date('2026-10-01'),realizada:true}).returning();
      const notes=await f.call('POST',`/api/proyectos/${f.p.id}/extraccion/${structure!.id}/notas`,'editor',{omitUpload:true});
      expect(notes.statusCode,notes.body).toBe(200);
      const video=await f.app.inject({method:'PATCH',url:`/api/proyectos/${f.p.id}/extraccion/${structure!.id}/video`,headers:{cookie:'panhouse_sid='+await createSession(f.editor.id)},payload:{omitUpload:true}});
      expect(video.statusCode,video.body).toBe(200);
      expect(video.json().reunion.videoUrl).toContain('#panhouse-development-omitted');
      const asset=(slot:string,requestKey=randomUUID())=>f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',{slot,requestKey,omitUpload:true});
      expect((await asset('structure_proposal')).statusCode).toBe(200);
      const first=await f.send({file:undefined,omitUpload:true});expect(first.statusCode,first.body).toBe(200);
      const feedback=await f.decide(first.json().id,{decision:'changes_requested',omitUpload:true});expect(feedback.statusCode,feedback.body).toBe(200);
      const corrected=await f.send({file:undefined,omitUpload:true,expectedVersion:1});expect(corrected.statusCode,corrected.body).toBe(200);
      expect((await f.decide(corrected.json().id)).statusCode).toBe(200);
      for(const slot of KIT_SLOTS){
        const key=randomUUID(),r=await asset(slot,key);expect(r.statusCode,r.body).toBe(200);
        expect((await asset(slot,key)).json().id).toBe(r.json().id);
      }
      const guide=await f.guide();expect(guide.kitComplete).toBe(true);expect(guide.assets.every((a:any)=>a.omitUpload)).toBe(true);
      expect(guide.chapters[0].latest).toMatchObject({metadata:{omitUpload:true},file:null});
      await f.continueAudio();
      const manuscript=await f.send({kind:'manuscript',file:undefined,omitUpload:true,chaptersConfirmed:true});expect(manuscript.statusCode,manuscript.body).toBe(200);
      expect((await f.decide(manuscript.json().id,{decision:'changes_requested',omitUpload:true})).statusCode).toBe(200);
      const manuscript2=await f.send({kind:'manuscript',file:undefined,omitUpload:true,chaptersConfirmed:true,expectedVersion:1});expect(manuscript2.statusCode,manuscript2.body).toBe(200);
      const approved=await f.decide(manuscript2.json().id);expect(approved.statusCode,approved.body).toBe(200);
      expect((await f.guide()).currentStep).toBe('titles');
      expect(await db.select().from(authorDocuments).where(eq(authorDocuments.projectId,f.p.id))).toHaveLength(0);
      for(const name of ['Estructura de capítulos','Kit editorial','Preliminares','Capítulos editados','Capítulos con feedback','Capítulos con feedback aplicado','Tripa completa'])expect([...drive.items.values()].some(i=>i.name===name),name).toBe(true);
      expect(drive.uploads).not.toHaveBeenCalled();expect(drive.download).not.toHaveBeenCalled();expect(drive.pin).not.toHaveBeenCalled();
    }finally{await f.app.close();}
  },60000);
  it('rechaza la omisión en producción, fuentes mezcladas y personas sin permiso',async()=>{
    const f=await fixture(),saved=env.NODE_ENV;try{
      expect((await f.send({omitUpload:true})).statusCode).toBe(400);
      const endpoint=`/api/editores/proyectos/${f.p.id}/documentos`,body={slot:'summary',requestKey:randomUUID(),omitUpload:true};
      expect((await f.call('POST',endpoint,'specialist',body)).statusCode).toBe(403);
      env.NODE_ENV='production';
      expect((await f.send({file:undefined,omitUpload:true})).statusCode).toBe(403);
      expect((await f.call('POST',endpoint,'editor',body)).statusCode).toBe(403);
      const [meeting]=await db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,f.p.id));
      expect((await f.call('POST',`/api/proyectos/${f.p.id}/extraccion/${meeting!.id}/notas`,'editor',{omitUpload:true})).statusCode).toBe(403);
      expect(drive.uploads).not.toHaveBeenCalled();
    }finally{env.NODE_ENV=saved;await f.app.close();}
  });
  it('sube un video local por streaming a la carpeta de la sesión y rechaza contenido inválido',async()=>{
    const f=await fixture();try{
      const [meeting]=await db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,f.p.id));
      const cookie='panhouse_sid='+await createSession(f.editor.id),url=`/api/proyectos/${f.p.id}/extraccion/${meeting!.id}/video-archivo?name=Reunion.mp4&mime=video%2Fmp4`;
      const bytes=Buffer.concat([Buffer.alloc(4),Buffer.from('ftypisom'),Buffer.alloc(8)]);
      const result=await f.app.inject({method:'POST',url,headers:{cookie,'content-type':'application/octet-stream'},payload:bytes});expect(result.statusCode,result.body).toBe(200);
      expect(result.json().reunion.videoUrl).toContain('drive.google.com/file/d/');expect(drive.uploads.mock.calls.at(-1)![0]).toMatchObject({name:'Reunion.mp4',mimeType:'video/mp4',content:expect.any(Readable)});
      const invalid=await f.app.inject({method:'POST',url,headers:{cookie,'content-type':'application/octet-stream'},payload:Buffer.from('<html>no es video</html>')});expect(invalid.statusCode,invalid.body).toBe(415);
    }finally{await f.app.close();}
  });
  it('importa desde Drive la estructura, Gemini, kit, audio y el ciclo de capítulos y tripa sin publicar los borradores privados',async()=>{
    const f=await fixture();const driveUrl='https://drive.google.com/file/d/source-document-id/view?resourcekey=key';try{
      await db.insert(reunionesExtraccion).values({proyectoId:f.p.id,tipo:'estructura',numero:1,fechaHora:new Date('2026-10-01'),realizada:true,videoUrl:'video',notasGeminiUrl:null});
      const [structure]=await db.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.proyectoId,f.p.id),eq(reunionesExtraccion.tipo,'estructura')));
      const notes=await f.call('POST',`/api/proyectos/${f.p.id}/extraccion/${structure!.id}/notas`,'editor',{driveUrl});expect(notes.statusCode,notes.body).toBe(200);
      const asset=(slot:string)=>f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',{slot,driveUrl,requestKey:randomUUID()});
      expect((await asset('structure_proposal')).statusCode).toBe(200);
      expect(drive.download).toHaveBeenCalledWith({fileId:'source-document-id',resourceKey:'key'});
      drive.download.mockResolvedValueOnce({name:'Agradecimientos.png',mimeType:'image/png',content:Readable.from(Buffer.from([137,80,78,71,13,10,26,10]))});
      const kit=await asset('acknowledgments');expect(kit.statusCode,kit.body).toBe(200);expect(kit.json().name).toContain('.png');
      const initial=await f.send({file:undefined,driveUrl});expect(initial.statusCode,initial.body).toBe(200);
      const feedback=await f.decide(initial.json().id,{decision:'changes_requested',driveUrl});expect(feedback.statusCode,feedback.body).toBe(200);
      const corrected=await f.send({file:undefined,driveUrl,expectedVersion:1});expect(corrected.statusCode,corrected.body).toBe(200);await f.decide(corrected.json().id);
      const chapterFolder=drive.items.get(drive.uploads.mock.calls.at(-1)![0].parentFolderId);expect(drive.items.get(chapterFolder.parents[0]).name).toBe('Capítulos con feedback aplicado');
      drive.download.mockResolvedValueOnce({name:'Capítulo.mp3',mimeType:'audio/mpeg',content:Readable.from(Buffer.from('ID3-audio'))});
      const audio=await f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',{slot:'audio',chapterNumber:1,driveUrl,requestKey:randomUUID()});expect(audio.statusCode,audio.body).toBe(200);
      await f.continueAudio();
      const before=drive.uploads.mock.calls.length;
      const m=await f.send({kind:'manuscript',file:undefined,driveUrl,chaptersConfirmed:true});expect(m.statusCode,m.body).toBe(200);
      expect((await f.decide(m.json().id,{decision:'changes_requested',driveUrl})).statusCode).toBe(200);
      const m2=await f.send({kind:'manuscript',file:undefined,driveUrl,chaptersConfirmed:true,expectedVersion:1});expect(m2.statusCode,m2.body).toBe(200);
      expect(drive.uploads.mock.calls).toHaveLength(before);
      expect((await f.decide(m2.json().id)).statusCode).toBe(200);expect(drive.uploads.mock.calls).toHaveLength(before+1);
      expect((await f.send({driveUrl})).statusCode).toBe(400);
      expect((await asset('structure_proposal')).statusCode).toBe(409);
    }finally{await f.app.close();}
  },60000);
  it('permite completar las sesiones futuras en pruebas y pasar a capítulos sin cambiar sus fechas ni el calendario del Autor',async()=>{
    const saved=env.PANHOUSE_TEST_EARLY_MEETINGS,f=await fixture(2);
    try{
      const meetings=await db.update(reunionesExtraccion).set({fechaHora:new Date('2099-12-08T14:00:00Z'),realizada:false,meetUrl:'https://meet.google.com/abc-defg-hij'}).where(eq(reunionesExtraccion.proyectoId,f.p.id)).returning();
      const endpoint=(id:string)=>`/api/proyectos/${f.p.id}/extraccion/${id}/completada`;
      env.PANHOUSE_TEST_EARLY_MEETINGS=false;
      expect((await f.call('POST',endpoint(meetings[0]!.id))).statusCode).toBe(400);
      expect((await f.guide()).extraction.allowEarlyCompletion).toBe(false);
      env.PANHOUSE_TEST_EARLY_MEETINGS=true;
      expect((await f.guide()).extraction.allowEarlyCompletion).toBe(true);
      expect((await f.call('POST',endpoint(meetings[0]!.id),'specialist')).statusCode).toBe(403);
      for(const meeting of meetings){const r=await f.call('POST',endpoint(meeting.id));expect(r.statusCode,r.body).toBe(200);}
      expect((await f.guide()).currentStep).toBe('chapters');
      expect((await f.call('GET','/api/autor/meetings','author')).json().meetings).toEqual([]);
      const persisted=await db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,f.p.id));
      expect(persisted.every(s=>s.realizada&&s.fechaHora?.toISOString()==='2099-12-08T14:00:00.000Z')).toBe(true);
      const chapter=await f.send({});expect(chapter.statusCode,chapter.body).toBe(200);
      const review=await f.call('GET',`/api/autor/approvals/${chapter.json().id}`,'author');expect(review.json().approval).toMatchObject({status:'pending',editorialReview:{kind:'chapter',version:1}});
    }finally{env.PANHOUSE_TEST_EARLY_MEETINGS=saved;await f.app.close();}
  });
  it('crea estructura solo si existe la reunión y guarda la propuesta directamente bajo Edición',async()=>{
    const f=await fixture();try{
      expect((await f.call('POST',`/api/editores/proyectos/${f.p.id}/preparar-edicion`)).statusCode).toBe(200);
      expect([...drive.items.values()].some(i=>i.name==='Estructura de capítulos')).toBe(false);
      const [structureMeeting]=await db.insert(reunionesExtraccion).values({proyectoId:f.p.id,tipo:'estructura',numero:1,fechaHora:new Date('2026-10-01'),realizada:false,videoUrl:'video',notasGeminiUrl:'gemini'}).returning();
      const premature=await f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',{slot:'structure_proposal',requestKey:randomUUID(),file});expect(premature.statusCode,premature.body).toBe(409);
      expect(drive.uploads).not.toHaveBeenCalled();
      const [chapterMeeting]=await db.update(reunionesExtraccion).set({realizada:false}).where(and(eq(reunionesExtraccion.proyectoId,f.p.id),eq(reunionesExtraccion.tipo,'capitulo'))).returning();
      const chapterEndpoint=`/api/proyectos/${f.p.id}/extraccion/${chapterMeeting!.id}/completada`;
      expect((await f.call('POST',chapterEndpoint)).statusCode).toBe(409);
      await db.update(reunionesExtraccion).set({realizada:true}).where(eq(reunionesExtraccion.id,structureMeeting!.id));
      expect((await f.call('POST',chapterEndpoint)).statusCode).toBe(409);
      expect((await f.guide()).currentStep).toBe('interviews');
      await f.call('POST',`/api/editores/proyectos/${f.p.id}/preparar-edicion`);
      const structure=[...drive.items.values()].find(i=>i.name==='Estructura de capítulos');expect(structure.parents).toEqual(['editing-root']);
      expect((await f.send({})).statusCode).toBe(409);
      const uploaded=await f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',{slot:'structure_proposal',requestKey:randomUUID(),file});expect(uploaded.statusCode,uploaded.body).toBe(200);
      expect(drive.uploads.mock.calls.at(-1)![0].parentFolderId).toBe(structure.providerFileId);
      const completed=await f.call('POST',chapterEndpoint);expect(completed.statusCode,completed.body).toBe(200);
      expect((await f.guide()).chapters.map((c:any)=>c.number)).toEqual([1]);expect((await f.send({})).statusCode).toBe(200);
    }finally{await f.app.close();}
  });
  it('versiona kit y preliminares con PNG y no exige audiocapítulos para enviar la tripa',async()=>{
    const f=await fixture();try{
      await db.delete(editorialAssets).where(eq(editorialAssets.projectId,f.p.id));await f.approveChapter();
      expect((await f.guide()).currentStep).toBe('kit');
      expect((await f.send({kind:'manuscript',chaptersConfirmed:true})).statusCode).toBe(409);
      for(const slot of KIT_SLOTS){
        const requestKey=randomUUID(),body={slot,requestKey,file:{name:slot+'.png',contentBase64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}};
        const first=await f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',body);expect(first.statusCode,first.body).toBe(200);
        const retry=await f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',body);expect(retry.json().id).toBe(first.json().id);
        const upload=drive.uploads.mock.calls.at(-1)![0],folder=drive.items.get(upload.parentFolderId);
        expect(folder.name).toBe(['synopsis','summary'].includes(slot)?'Kit editorial':'Preliminares');
      }
      const changed=await f.call('POST',`/api/editores/proyectos/${f.p.id}/documentos`,'editor',{slot:'dedication',requestKey:randomUUID(),file});expect(changed.json().version).toBe(2);
      const guide=await f.guide();expect(guide.kitComplete).toBe(true);expect(guide.assets.filter((a:any)=>a.slot==='dedication')).toHaveLength(2);
      expect(guide.currentStep).toBe('audio');expect(guide.audioStepContinuedAt).toBeNull();
      expect((await f.send({kind:'manuscript',chaptersConfirmed:true})).statusCode).toBe(409);
      await f.continueAudio();
      expect((await f.send({kind:'manuscript',chaptersConfirmed:true})).statusCode).toBe(200);
    }finally{await f.app.close();}
  });
  it('vincula el audio a un capítulo aprobado y protege el acceso a documentos privados de la tripa',async()=>{
    const f=await fixture();try{
      const endpoint=`/api/editores/proyectos/${f.p.id}/documentos`,audio={slot:'audio',chapterNumber:1,requestKey:randomUUID(),file:{name:'cap1.mp3',contentBase64:Buffer.from('ID3-audio').toString('base64')}};
      expect((await f.call('POST',endpoint,'editor',audio)).statusCode).toBe(409);
      expect((await f.call('POST',endpoint,'author',audio)).statusCode).toBe(403);
      await f.approveChapter();const uploaded=await f.call('POST',endpoint,'editor',audio);expect(uploaded.statusCode,uploaded.body).toBe(200);expect(uploaded.json().name).toContain('Capítulo v1');
      const upload=drive.uploads.mock.calls.at(-1)![0],folder=drive.items.get(upload.parentFolderId);
      expect(folder).toMatchObject({name:'Audiocapítulos',parents:['editing-root']});
      expect((await f.guide()).currentStep).toBe('audio');
      const continued=await f.call('POST',`/api/editores/proyectos/${f.p.id}/audiocapitulos/continuar`,'editor',{});expect(continued.statusCode,continued.body).toBe(200);
      expect((await f.guide()).currentStep).toBe('manuscript');
      const before=drive.uploads.mock.calls.length,r=await f.send({kind:'manuscript',chaptersConfirmed:true});expect(r.statusCode,r.body).toBe(200);
      expect(drive.uploads.mock.calls).toHaveLength(before);
      const g=await f.guide(),content=await f.call('GET',g.manuscript.file.url);expect(content.statusCode).toBe(200);expect(content.body).toContain('%PDF-1.4');
      const authorView=await f.call('GET',`/api/autor/approvals/${r.json().id}`,'author');const doc=authorView.json().approval.documents[0];
      expect((await f.call('GET',`/api/autor/documents/${doc.id}/content`,'author')).statusCode).toBe(200);
      expect((await f.call('GET',`/api/autor/documents/${doc.id}/content`,'outsider')).statusCode).toBe(404);
      expect((await f.call('POST',`/api/autor/approvals/${r.json().id}/decision`,'author',{decision:'approved'})).statusCode).toBe(400);
    }finally{await f.app.close();}
  });
  it('admite entre uno y cinco títulos y el Autor solo puede aprobar una propuesta vigente',async()=>{
    const f=await fixture();try{
      await f.approveChapter();await f.continueAudio();const m=await f.send({kind:'manuscript',chaptersConfirmed:true});await f.decide(m.json().id);
      const send=(titles:string[])=>f.send({kind:'titles',file:undefined,chapterNumber:undefined,expectedVersion:0,proposedTitles:titles});
      expect((await send([])).statusCode).toBe(400);expect((await send(['Uno','Dos','Tres','Cuatro','Cinco','Seis'])).statusCode).toBe(400);
      const titles=await send(['Un único título']);expect(titles.statusCode,titles.body).toBe(200);
      expect((await f.decide(titles.json().id,{decision:'approved',selectedTitle:['Un único título','Dos']})).statusCode).toBe(400);
      expect((await f.decide(titles.json().id,{decision:'approved',selectedTitle:'Otro título'})).statusCode).toBe(400);
      const pending=await f.call('GET',`/api/proyectos/${f.p.id}/command-center`,'specialist');expect(pending.statusCode,pending.body).toBe(200);expect(pending.json().guide.paths.find((p:any)=>p.id==='edicion').canContinue).toBe(false);
      expect((await f.decide(titles.json().id,{decision:'approved',selectedTitle:'Un único título'})).statusCode).toBe(200);
      const completed=await f.call('GET',`/api/proyectos/${f.p.id}/command-center`,'specialist');expect(completed.statusCode,completed.body).toBe(200);const path=completed.json().guide.paths.find((p:any)=>p.id==='edicion');expect(path.editorialTracking).toMatchObject({complete:true,approvedTitle:'Un único título',editorStatus:'Completada fase',authorStatus:'Completada fase'});expect(path.canContinue).toBe(true);
    }finally{await f.app.close();}
  });
  it('guarda una versión exacta por capítulo y la envía al dashboard del Autor',async()=>{
    const f=await fixture();try{
      const r=await f.send({});expect(r.statusCode,r.body).toBe(200);
      const g=await f.guide();expect(g.chapters[0].latest.status).toBe('pending');
      expect(drive.uploads.mock.calls[0]![0].name).toBe('Capítulo 1 v1.pdf');
      const chapter=drive.items.get(drive.uploads.mock.calls[0]![0].parentFolderId);
      expect(chapter.name).toBe('Capítulo 1');expect(drive.items.get(chapter.parents[0]).name).toBe('Capítulos editados');expect(drive.items.get(chapter.parents[0]).parents).toEqual(['editing-root']);
      expect(drive.pin).toHaveBeenCalledTimes(1);
      const a=await f.call('GET','/api/autor/approvals','author');expect(a.json().approvals[0]).toMatchObject({id:r.json().id,status:'pending',editorialReview:{kind:'chapter',version:1},documents:[{title:'Capítulo 1 v1.pdf'}]});
      const interventions=await editorialInterventions(undefined,f.p.id);expect(interventions.find(i=>i.chapter===1)?.state).toBe('Esperando autor');
      const download=await f.call('GET',g.chapters[0].latest.file.url);expect(download.statusCode,download.body).toBe(200);expect(download.headers['content-disposition']).toContain('attachment');
    }finally{await f.app.close();}
  });
  it('repite el ciclo v1, v2, v3 con archivos de feedback, historial y avisos al Editor',async()=>{
    const f=await fixture();try{
      const first=await f.send({});let id=first.json().id;
      for(let version=1;version<=2;version++){
        const feedback=await f.decide(id,{decision:'changes_requested',file});expect(feedback.statusCode,feedback.body).toBe(200);
        const g=await f.guide(),latest=g.chapters[0].latest;
        expect(latest.response.feedbackFile.url).toContain('/feedback');expect(latest.status).toBe('changes_requested');
        const upload=drive.uploads.mock.calls.at(-1)![0],chapter=drive.items.get(upload.parentFolderId);expect(drive.items.get(chapter.parents[0]).name).toBe('Capítulos con feedback');
        expect((await editorialInterventions(undefined,f.p.id)).find(i=>i.chapter===1)?.state).toBe('Requiere ajustes');
        const next=await f.send({expectedVersion:version});expect(next.statusCode,next.body).toBe(200);id=next.json().id;
        const applied=drive.items.get(drive.uploads.mock.calls.at(-1)![0].parentFolderId);expect(drive.items.get(applied.parents[0]).name).toBe('Capítulos con feedback aplicado');
      }
      const a=await f.call('GET','/api/autor/approvals/'+id,'author');expect(a.json().history).toHaveLength(2);
      expect((await f.guide()).chapters[0].history.map((v:any)=>v.metadata.version)).toEqual([3,2,1]);
      expect((await f.decide(id)).statusCode).toBe(200);expect((await f.guide()).currentStep).toBe('audio');
      const notices=await db.select().from(notificaciones).where(eq(notificaciones.usuarioDestinoId,f.editor.id));expect(notices).toHaveLength(3);expect(notices.every(n=>n.targetPath?.includes('guideProject='))).toBe(true);
      const firstDoc=(await db.select().from(authorDocuments))[0]!;await expect(db.update(authorDocuments).set({revisionId:'overwrite'}).where(eq(authorDocuments.id,firstDoc.id))).rejects.toThrow('immutable');
    }finally{await f.app.close();}
  });
  it('exige todos los capítulos aprobados antes de entregar la tripa',async()=>{
    const f=await fixture(2);try{
      await f.approveChapter(1);
      const blocked=await f.send({kind:'manuscript',chapterNumber:undefined,proposedTitles:['Primer título'],chaptersConfirmed:true});expect(blocked.statusCode,blocked.body).toBe(409);
      await f.approveChapter(2);expect((await f.guide()).currentStep).toBe('audio');
      await f.continueAudio();
      const r=await f.send({kind:'manuscript',chapterNumber:undefined,proposedTitles:['Primer título','Otra propuesta'],chaptersConfirmed:true});expect(r.statusCode,r.body).toBe(200);
      const g=await f.guide();expect(g.manuscript.status).toBe('pending');expect(g.titles).toBeNull();
      expect((await f.send({chapterNumber:3})).statusCode).toBe(409);
    }finally{await f.app.close();}
  });
  it('tripa con feedback vuelve como v2; después permite rechazar títulos sin comentario y elegir nuevos',async()=>{
    const f=await fixture();try{
      await f.approveChapter();
      await f.continueAudio();
      const before=drive.uploads.mock.calls.length;
      const first=await f.send({kind:'manuscript',chapterNumber:undefined,proposedTitles:['La memoria','El camino'],chaptersConfirmed:true});expect(first.statusCode,first.body).toBe(200);
      expect((await f.decide(first.json().id,{decision:'changes_requested',file,feedback:'Unificar el cierre'})).statusCode).toBe(200);
      const second=await f.send({kind:'manuscript',chapterNumber:undefined,expectedVersion:1,proposedTitles:['La memoria','El camino'],chaptersConfirmed:true});expect(second.statusCode,second.body).toBe(200);
      expect(drive.uploads.mock.calls.length).toBe(before);
      expect((await f.decide(second.json().id)).statusCode).toBe(200);
      expect(drive.uploads.mock.calls.length).toBe(before+1);expect(drive.uploads.mock.calls.at(-1)![0].name).toContain('v2 aprobada');
      let g=await f.guide();expect(g.currentStep).toBe('titles');expect(g.titles).toBeNull();
      const proposed=await f.send({kind:'titles',chapterNumber:undefined,file:undefined,expectedVersion:0,proposedTitles:['La memoria','El camino']});expect(proposed.statusCode,proposed.body).toBe(200);
      g=await f.guide();expect(g.titles.metadata.proposedTitles).toEqual(['La memoria','El camino']);
      const bad=await f.decide(g.titles.id,{decision:'approved',selectedTitle:'Título ajeno'});expect(bad.statusCode).toBe(400);
      const rejected=await f.decide(g.titles.id,{decision:'changes_requested'});expect(rejected.statusCode,rejected.body).toBe(200);
      g=await f.guide();expect(g.titles.feedback).toBeNull();
      const newer=await f.send({kind:'titles',chapterNumber:undefined,file:undefined,expectedVersion:1,proposedTitles:['Una vida nueva','Volver a empezar']});expect(newer.statusCode,newer.body).toBe(200);
      const final=await f.decide(newer.json().id,{decision:'approved',selectedTitle:'Una vida nueva'});expect(final.statusCode,final.body).toBe(200);
      g=await f.guide();expect(g.currentStep).toBe('complete');expect(g.selectedTitle).toBe('Una vida nueva');
      const [p]=await db.select().from(proyectos).where(eq(proyectos.id,f.p.id));expect(p!.tituloDefinitivo).toBe('Una vida nueva');
      const [work]=await db.select().from(workItems).where(and(eq(workItems.proyectoId,f.p.id),eq(workItems.tipo,'edicion'),eq(workItems.businessKey,'tripa_completa')));expect(work!.estado).toBe('completado');
    }finally{await f.app.close();}
  });
  it('un doble envío con la misma clave conserva una sola carga y versión',async()=>{
    const f=await fixture();try{
      const requestKey=randomUUID(),results=await Promise.all([f.send({requestKey}),f.send({requestKey})]);
      expect(results.map(r=>r.statusCode)).toEqual([200,200]);expect(results[0]!.json().id).toBe(results[1]!.json().id);expect(drive.uploads).toHaveBeenCalledTimes(1);
      expect((await f.send({})).statusCode).toBe(409);expect(drive.uploads).toHaveBeenCalledTimes(1);
    }finally{await f.app.close();}
  });
  it('solo registra una decisión ante doble clic concurrente y no reescribe una versión aprobada',async()=>{
    const f=await fixture();try{
      const first=await f.send({}),id=first.json().id;
      const results=await Promise.all([f.decide(id),f.decide(id)]);expect(results.map(r=>r.statusCode).sort()).toEqual([200,409]);
      expect((await f.send({expectedVersion:1})).statusCode).toBe(409);
      await expect(db.update(approvalRequests).set({feedback:'cambiar decisión'}).where(eq(approvalRequests.id,id))).rejects.toThrow('immutable');
    }finally{await f.app.close();}
  });
  it('restringe guía, descargas, envíos y decisiones a sus responsables',async()=>{
    const f=await fixture();try{
      const first=await f.send({}),g=await f.guide();
      expect((await f.call('GET',`/api/editores/proyectos/${f.p.id}/guia`,'author')).statusCode).toBe(403);
      expect((await f.call('GET',g.chapters[0].latest.file.url,'author')).statusCode).toBe(403);
      expect((await f.call('POST',`/api/autor/approvals/${first.json().id}/editorial-decision`,'outsider',{decision:'approved'})).statusCode).toBe(404);
      expect((await f.call('POST',`/api/autor/approvals/${first.json().id}/editorial-decision`,'editor',{decision:'approved'})).statusCode).toBe(403);
      const p2=await crearProyectoDePrueba();expect((await f.call('GET',`/api/editores/proyectos/${p2.id}/guia`)).statusCode).toBe(404);
      expect((await f.call('GET',`/api/editores/proyectos/${p2.id}/revisiones/${first.json().id}/archivo`)).statusCode).toBe(404);
      expect((await f.call('POST',`/api/autor/approvals/${first.json().id}/decision`,'author',{decision:'changes_requested',feedback:'Sin archivo'})).statusCode).toBe(400);
    }finally{await f.app.close();}
  });
  it('valida archivo, versión esperada y títulos antes de publicar',async()=>{
    const f=await fixture();try{
      for(const input of [{file:undefined},{file:{name:'ejecutable.exe',contentBase64:file.contentBase64}},{file:{name:'falso.pdf',contentBase64:Buffer.from('<html>not a pdf</html>').toString('base64')}},{expectedVersion:4}])expect((await f.send(input)).statusCode).toBeGreaterThanOrEqual(400);
      expect(drive.uploads).not.toHaveBeenCalled();expect(await db.select().from(approvalRequests)).toHaveLength(0);
      const first=await f.send({});expect((await f.decide(first.json().id,{decision:'changes_requested'})).statusCode).toBe(400);
      expect((await f.decide(first.json().id,{decision:'approved',file})).statusCode).toBe(400);
    }finally{await f.app.close();}
  });
  it('espera las entrevistas y bloquea operaciones durante una pausa',async()=>{
    const f=await fixture();try{
      await db.update(reunionesExtraccion).set({notasGeminiUrl:null}).where(eq(reunionesExtraccion.proyectoId,f.p.id));
      expect((await f.guide()).currentStep).toBe('interviews');expect((await f.send({})).statusCode).toBe(409);
      await db.update(reunionesExtraccion).set({notasGeminiUrl:'https://example.test/notas'}).where(eq(reunionesExtraccion.proyectoId,f.p.id));
      const r=await f.send({});await db.update(proyectos).set({estado:'pausado'}).where(eq(proyectos.id,f.p.id));
      expect((await f.guide()).blockedReason).toContain('pausa');expect((await f.decide(r.json().id)).statusCode).toBe(409);
    }finally{await f.app.close();}
  });
});
