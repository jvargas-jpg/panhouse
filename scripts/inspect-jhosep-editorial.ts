/** Read-only diagnosis of the local Jhosep project; no files or records are changed. */
import {eq} from 'drizzle-orm';
import assert from 'node:assert/strict';
import {db,pool} from '../server/db/client.js';
import {proyectos,servicios,fichasTrazabilidad,capitulos,users} from '../server/db/schema/index.js';
import {projectWorkflowFacts} from '../server/helpers/finalPackage.js';
import {obtenerCommandCenter} from '../server/helpers/projectCommandCenter.js';
import {getEditorialReviewGuide} from '../server/helpers/editorialReview.js';
import {authorRawChapters} from '../server/helpers/crudoChapters.js';
import {authorRawManuscript} from '../server/helpers/crudoManuscript.js';
import {isCrudoManuscript} from '../shared/crudoManuscript.js';
import {authorProjects} from '../server/helpers/authorPortal.js';
try{
 const id='780af42e-f864-4938-9a63-2117055698f8';
 const [p]=await db.select().from(proyectos).where(eq(proyectos.id,id));
 if(!p)throw Error('Project not found');
 const [s]=await db.select({code:servicios.codigo}).from(servicios).where(eq(servicios.id,p.servicioId));
 const [f]=await db.select({subtype:fichasTrazabilidad.ingresoServicioSubtipoCrudo,chapters:fichasTrazabilidad.capitulosPactados}).from(fichasTrazabilidad).where(eq(fichasTrazabilidad.proyectoId,id));
 const chapters=await db.select({number:capitulos.numero,source:capitulos.crudoAutor}).from(capitulos).where(eq(capitulos.proyectoId,id));
 const facts=await projectWorkflowFacts(id),specialist=facts.assignments.find(a=>a.tipo==='especialista'&&!a.workItemId&&!a.finalizadoEn)?.usuarioId??p.especialistaId;
 const center=specialist?await obtenerCommandCenter(id,{id:specialist,rol:'especialista'}):null;
 const [editor]=facts.editorId?await db.select({id:users.id,email:users.email,nombre:users.nombre,rol:users.rol,autorId:users.autorId}).from(users).where(eq(users.id,facts.editorId)):[];
 const [author]=await db.select({id:users.id,email:users.email,nombre:users.nombre,rol:users.rol,autorId:users.autorId}).from(users).where(eq(users.autorId,p.autorId));
 assert(editor&&author,'Both participants must exist');
 const tripa=isCrudoManuscript(s?.code,f?.subtype);
 const editorGuide=await getEditorialReviewGuide(id,editor),authorProgress=tripa?await authorRawManuscript(id,author):await authorRawChapters(id,author),authorProject=(await authorProjects(author)).find(p=>p.id===id);
 const edition=center?.guide?.paths.find(p=>p.id==='edicion'),clock=center?.guide?.planning?.activities.find(a=>a.id===edition?.timingActivityId);
 const mode=tripa?'crudo_manuscript':'crudo_chapter';
 assert.equal(s?.code,'CR');assert.equal(editorGuide.mode,mode);assert.equal(edition?.editorialTracking?.mode,mode);
 if(tripa&&!facts.p.crudoTripaAutor){assert.equal(edition?.waitingFor,'Autor');assert.equal(authorProgress.canSubmit,true);assert.equal(clock?.responsibleActor,'Autor');}
 if(!tripa&&!chapters.length){assert.equal(edition?.waitingFor,'Autor');assert('nextNumber' in authorProgress);assert.equal(authorProgress.nextNumber,1);assert.equal(authorProgress.canSubmit,true);assert.equal(clock?.responsibleActor,'Autor');}
 console.log(JSON.stringify({id,service:s?.code,subtype:f?.subtype,agreedChapters:f?.chapters,receivedChapters:chapters.length,
  edition:{waitingFor:edition?.waitingFor,editor:edition?.editorialTracking?.editorStatus,author:edition?.editorialTracking?.authorStatus,canContinue:edition?.canContinue},
  clock:{label:clock?.label,responsible:clock?.responsibleActor},editorGuide:{mode:editorGuide.mode,step:editorGuide.currentStep},
  authorPortal:{subtype:authorProject?.serviceSubtype,nextNumber:'nextNumber' in authorProgress?authorProgress.nextNumber:null,canSubmit:authorProgress.canSubmit,canSubmitPreliminaries:authorProgress.canSubmitPreliminaries,headline:authorProject?.journey?.headline}},null,2));
}finally{await pool.end();}
