import type { AuthorJourney, AuthorJourneyPhase, AuthorJourneyState, AuthorJourneyStep } from '../../shared/authorJourney.js';
import type { GuidePath, ProjectGuide } from '../../shared/projectGuide.js';
import type { PreparacionProyecto } from '../../shared/operacionEspecialista.js';
import type { PlanningActivity } from '../../shared/projectPlanning.js';
import { projectWorkflowFactsMany, type WorkflowFacts } from './finalPackage.js';
import { guideProcesses, projectGuide } from './projectGuide.js';
import { proyectarPreparacion } from './preparacionInicial.js';
import { contextosActivacion } from './solicitudesArea.js';
import { editorialInterventions } from './editorialChief.js';
import { getProjectFinancialStatuses } from './estadoFinanciero.js';
import { emptyWorkspace, workspaceSummaries } from '../modules/project-workspaces/queries.js';
import { INITIAL_PREPARATION_DOCUMENTS } from '../../shared/preparationDocuments.js';
import type { AuthenticatedUser } from './session.js';
import { requiereEditorParaExtracciones, tieneProcesosPosterioresALaPreparacion } from './preparacionWorkflow.js';
import {rawChapterScope} from '../../shared/crudoChapter.js';
import {PRELIMINARY_SLOTS,EDITORIAL_SLOTS} from '../../shared/editorialAssets.js';

const iso=(v:Date|string|null|undefined)=>v instanceof Date?v.toISOString():v??null;
const PUBLIC_PHASES=new Set(['edicion','correccion','direccion_creativa','diseno','revision_interna_cubierta','validacion_cubierta','calidad','soporte_digital','lanzamiento','impresion','distribucion']);
const phaseState=(p:GuidePath):AuthorJourneyState=>p.state==='Completado'?'completed':p.waitingFor?'waiting':p.state==='Bloqueado'?'blocked':p.state==='En curso'?'active':'pending';
function activityStep(a:PlanningActivity):AuthorJourneyStep {
 const state:AuthorJourneyState=a.state==='completed'?'completed':a.state==='waiting'?'waiting':a.state==='in_progress'?'active':a.blockedReason?'blocked':'pending';
 const role=a.responsibleActor==='Autor'?'Tú':a.responsibleActor;
 let detail=state==='completed'?'Paso completado por tu equipo.':state==='pending'?'Este paso todavía no ha comenzado.':state==='blocked'?'Esperando los pasos previos para continuar.':`${role} tiene el siguiente paso de esta entrega.`;
 if(state==='active'&&a.label.includes('Aplicación'))detail='El Editor está aplicando tus comentarios; la nueva entrega aún no está registrada.';
 else if(state==='active'&&a.label.includes('Edición'))detail='El Editor está preparando el archivo editado para tu revisión.';
 else if(state==='waiting'&&/feedback|autor/i.test(a.label))detail='Tu equipo está esperando tu revisión para continuar.';
 return {id:a.id,label:a.label,state,responsible:role,detail,completedAt:a.completedAt,dueAt:a.dueAt};
}
function makePhase(id:string,label:string,state:AuthorJourneyState,summary:string,steps:AuthorJourneyStep[]):AuthorJourneyPhase {
 return {id,label,state,summary,steps,completedSteps:steps.filter(s=>s.state==='completed').length,totalSteps:steps.length};
}

/** Only author-facing facts leave this adapter; internal gates, money and notes stay private. */
export function projectAuthorJourney(f:WorkflowFacts,guide:ProjectGuide,p:PreparacionProyecto):AuthorJourney {
 const planning=guide.planning!,phases:AuthorJourneyPhase[]=[];
 const prepPath=guide.paths.find(path=>path.id==='preparacion_inicial');
 const step=(id:string,label:string,done:boolean,detail:string,responsible='Especialista',active=false,completedAt:string|null=null):AuthorJourneyStep=>({id,label,state:done?'completed':active?'active':'pending',detail,responsible,completedAt,dueAt:null});
 const workspace=p.workspace??emptyWorkspace();
 const folderReady=workspace.status==='READY'&&!workspace.contextChanged;
 const creating=['PENDING','PROVISIONING'].includes(workspace.status);
 const filesDone=INITIAL_PREPARATION_DOCUMENTS.filter(d=>!!p[d.field]).length;
 const downstream=tieneProcesosPosterioresALaPreparacion(f);
 const editorInPreparation=requiereEditorParaExtracciones(f)&&!downstream;
 const editorRequested=f.requests.some(r=>r.tipo==='editor'&&['pendiente','en_revision'].includes(r.estado));
 const editorStep=step('editor','Asignación de Editor',!!f.editorId,f.editorId?'Tu Editor ya está asignado.':editorRequested?'Jefatura de Edición está asignando tu Editor.':'Tu Especialista solicitará al Editor cuando corresponda.','Jefatura de Edición');
 if(editorRequested&&!f.editorId)editorStep.state='waiting';
 if(prepPath){
  const steps=[
   step('welcome','Inicio de la gestión',!!p.recibidoEn,p.recibidoEn?'Tu Especialista ya comenzó la preparación.':'Tu libro aún no empezó. Tu Especialista está por comenzar.', 'Especialista',false,p.recibidoEn),
   step('folders','Carpetas del proyecto',folderReady,folderReady?'El espacio del libro ya está preparado.':creating?'Tu Especialista está creando las carpetas del proyecto.':workspace.status==='ERROR'||workspace.contextChanged?'El equipo está revisando el espacio de archivos antes de continuar.':'Tu Especialista preparará el espacio de archivos.','Especialista',creating,workspace.readyAt),
   step('first-meeting','Primera reunión contigo',!!p.primerContactoEn,p.primerContactoEn?'La primera reunión está registrada como realizada.':p.reunionOperativaEnviadaEn?'Ya tienes una invitación para tu primera reunión.':'Tu Especialista coordinará contigo el primer encuentro.','Especialista',!!p.reunionOperativaEnviadaEn,p.primerContactoEn),
   ...INITIAL_PREPARATION_DOCUMENTS.map(d=>step('initial:'+d.field,d.label,!!p[d.field],p[d.field]?'Archivo registrado en el proyecto.':'Tu Especialista está preparando los archivos de tu primera reunión.','Especialista',!!p.primerContactoEn)),
  ];
  if(f.serviceCode==='EF')steps.push(step('schedule','Fechas de tus entrevistas',f.extraction.length>0,'Las fechas acordadas se reflejan en tus reuniones.'));
  if(editorInPreparation)steps.push(editorStep);
  // The guide preserves completion of historical preparations with downstream proof.
  const legacy=downstream&&(!p.recibidoEn||!folderReady||filesDone<INITIAL_PREPARATION_DOCUMENTS.length);
  const pendingPreparation=steps.find(s=>s.state!=='completed');
  const preparationState:AuthorJourneyState=legacy||!pendingPreparation?'completed':pendingPreparation.state==='waiting'?'waiting':steps.some(s=>s.state==='completed'||s.state==='active')?'active':'pending';
  phases.push(makePhase('preparacion_inicial','Preparación de tu proyecto',preparationState,`${filesDone} de ${INITIAL_PREPARATION_DOCUMENTS.length} archivos iniciales registrados.`,legacy?[step('preparation-record','Preparación inicial registrada',true,'Tu proyecto ya avanzó a producción; no se inventan fechas de su preparación anterior.')]:steps));
 }
 for(const path of guide.paths.filter(path=>path.id!=='preparacion_inicial'&&!path.preparationTask&&path.state!=='No aplica'&&(PUBLIC_PHASES.has(path.id)||f.configuration.some(c=>c.code===path.id&&c.name!==c.code)))){
  const activities=planning.activities.filter(a=>a.processId===path.id&&a.id!=='scope_pending');
  const steps=activities.map(activityStep);
  if(path.editorialTracking?.mode==='crudo_manuscript'){
   steps.length=0;
   const source=f.p.crudoTripaAutor,preliminaries=!!source?.preliminariesIncluded||PRELIMINARY_SLOTS.every(slot=>(f.authorPreliminarySlots??[]).includes(slot));
   const review=f.approvals.filter(r=>r.editorialReview?.kind==='manuscript').sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
   const titles=f.approvals.filter(r=>r.editorialReview?.kind==='titles').sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
   steps.push(step('raw-manuscript','Tu tripa completa',!!source,'Entrega tu tripa completa desde el formulario de este proyecto.','Tú',!source,source?.submittedAt??null));
   steps.push(step('author-preliminaries','Tus preliminares',preliminaries,source?.preliminariesIncluded?'Confirmaste que los preliminares están incluidos en tu tripa.':'Puedes entregarlos por separado si no están dentro de la tripa.','Tú',!!source&&!preliminaries));
   steps.push(step('manuscript-review','Tu aprobación de la tripa editada',review?.status==='approved',review?.status==='changes_requested'?'El Editor aplica los comentarios de tu archivo y enviará otra versión.':'Revisa la tripa editada: apruébala o devuelve el archivo con comentarios.',review?.status==='changes_requested'?'Editor':'Tú',review?.status==='pending',review?.status==='approved'?iso(review.decidedAt):null));
   steps.push(step('title-choice','Tu elección del título',titles?.status==='approved',titles?.status==='changes_requested'?'El Editor preparará nuevas propuestas.':'Después de aprobar la tripa, elige un título o pide otra tanda.','Tú',titles?.status==='pending',titles?.status==='approved'?iso(titles.decidedAt):null));
  }
  if(path.editorialTracking?.mode==='crudo_chapter'){
   steps.length=0;
   const raw=rawChapterScope(f.chapters,f.traceability[0]?.capitulosPactados),numbers=raw.numbers.length?raw.numbers:[1];
   for(const number of numbers){
    const chapter=f.chapters.find(c=>c.numero===number),review=f.approvals.filter(r=>r.editorialReview?.kind==='chapter'&&r.editorialReview.chapterNumber===number).sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
    steps.push(step('raw:'+number,`Capítulo ${number} · Tu entrega`,!!chapter?.crudoAutor,chapter?.crudoAutor?'Entregaste el original. Tu Editor prepara la versión editada.':'Entrega tu capítulo sin editar desde el formulario de este proyecto.','Tú',!chapter?.crudoAutor,chapter?.crudoAutor?.submittedAt??null));
    steps.push(step('edited:'+number,`Capítulo ${number} · Edición`,!!review,review?'Tu Editor ya te envió la versión editada.':'Tu Editor editará el capítulo que entregaste.','Editor',!!chapter?.crudoAutor&&!review));
    steps.push(step('review:'+number,`Capítulo ${number} · Tu aprobación`,review?.status==='approved',review?.status==='changes_requested'?'Tu Editor está aplicando tus comentarios.':review?.status==='pending'?'Revisa la versión editada y apruébala o solicita cambios.':'Aprobarás la versión editada antes de entregar el siguiente capítulo.',review?.status==='changes_requested'?'Editor':'Tú',review?.status==='pending',review?.status==='approved'?iso(review.decidedAt):null));
   }
   for(const slot of PRELIMINARY_SLOTS){const asset=f.editorialAssets.find(a=>a.slot===slot);steps.push(step('preliminary:'+slot,EDITORIAL_SLOTS[slot].label,!!asset,asset?'Preliminar entregado.':'Entrega este preliminar después del último capítulo.','Tú',raw.confirmed&&numbers.every(n=>f.chapters.some(c=>c.numero===n&&c.crudoAutor)),iso(asset?.createdAt)));}
   const manuscript=f.approvals.filter(r=>r.editorialReview?.kind==='manuscript').sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
   steps.push(step('full-book','Tu aprobación de la tripa completa',manuscript?.status==='approved',manuscript?.status==='pending'?'Revisa el libro completo con los capítulos editados y tus preliminares.':'El Editor reunirá los capítulos aprobados y tus preliminares para tu revisión.','Tú',manuscript?.status==='pending',manuscript?.status==='approved'?iso(manuscript.decidedAt):null));
  }
  if(path.id==='edicion'&&!editorInPreparation)steps.unshift(editorStep);
  if(path.id==='edicion')for(const session of f.extraction.filter(s=>s.realizada)){
   steps.push(step('extraction-video:'+session.id,`Entrevista ${session.numero} · Grabación`,!!session.videoUrl,session.videoUrl?'El Editor ya registró la grabación.':'El Editor debe incorporar la grabación de esta entrevista.','Editor',true));
   steps.push(step('extraction-notes:'+session.id,`Entrevista ${session.numero} · Notas de Gemini`,!!session.notasGeminiUrl,session.notasGeminiUrl?'El Editor ya registró las notas.':'El Editor debe incorporar las notas de esta entrevista.','Editor',true));
  }
  if(!steps.length)steps.push({id:path.id,label:path.label,state:phaseState(path),responsible:path.waitingFor??path.responsible,detail:path.state==='Completado'?'Etapa completada.':path.waitingFor?`El siguiente paso depende de ${path.waitingFor}.`:'El equipo coordinará esta etapa cuando se completen los pasos previos.',completedAt:null,dueAt:path.dueAt});
  const summary=path.state==='Completado'?'Etapa completada.':path.waitingFor?`Esperando a ${path.waitingFor}.`:path.state==='Bloqueado'?'Esperando los requisitos de esta etapa.':path.currentStep;
  phases.push(makePhase(path.id,path.label,phaseState(path),summary,steps));
 }
 const current=phases.find(phase=>phase.id===guide.currentPath)??phases.find(phase=>phase.state!=='completed');
 const currentStep=current?.steps.find(s=>s.state==='active'||s.state==='waiting');
 let headline=currentStep?.detail??current?.summary??'Tu equipo está coordinando el siguiente paso del libro.';
 let detail=current?.summary??'Consulta los pasos registrados de tu libro.';
 let responsible=currentStep?.responsible??null;
 const editorial=guide.paths.find(path=>path.id===current?.id)?.editorialTracking;
 if(editorial?.mode?.startsWith('crudo_')){headline=editorial.authorStatus;detail=editorial.editorStatus;responsible=guide.paths.find(path=>path.id===current?.id)?.waitingFor==='Autor'?'Tú':'Editor';}
 const production=f.works.some(w=>!['intake_rrpp','asignacion_especialista','preparacion_inicial'].includes(w.tipo));
 if(!production&&phases.find(phase=>phase.id==='preparacion_inicial')?.state!=='completed'){
  responsible='Especialista';
  if(!p.recibidoEn&&!p.primerContactoEn&&!p.reunionOperativaEnviadaEn&&!filesDone){headline='Tu libro aún no empezó';detail='Tu Especialista está por comenzar la preparación del proyecto.';}
  else if(!folderReady){headline=creating?'Tu Especialista está creando las carpetas':'Tu Especialista está preparando el espacio del libro';detail='Aquí verás el avance cuando las carpetas queden listas.';}
  else if(!p.primerContactoEn){headline=p.reunionOperativaEnviadaEn?'Tu primera reunión está pendiente':'Tu Especialista está coordinando la primera reunión';detail='El encuentro inicial nos permite preparar el trabajo contigo.';}
  else if(filesDone<INITIAL_PREPARATION_DOCUMENTS.length){headline='Tu Especialista está preparando los archivos de tu primera reunión';detail=`${filesDone} de ${INITIAL_PREPARATION_DOCUMENTS.length} archivos registrados. Cada archivo completado avanza esta etapa.`;}
  else if(!f.editorId&&guide.paths.some(path=>path.id==='edicion')){headline=editorRequested?'Jefatura de Edición está asignando tu Editor':'Tu Especialista está preparando la solicitud de Editor';detail='La asignación del Editor aparecerá aquí cuando esté confirmada.';responsible=editorRequested?'Jefatura de Edición':'Especialista';}
 }
 if(planning.paused||f.p.estado==='pausado'){headline='Tu libro está en pausa';detail='Los pasos completados se conservan. El equipo continuará cuando se reanude el proyecto.';}
 else if(f.p.estado==='stand_by'){headline='Tu libro está en espera';detail='Tu equipo coordinará contigo la continuación del proyecto.';}
 else if(f.p.estado==='retirado'){headline='Este proyecto está cerrado';detail='Puedes consultar el recorrido y los pasos que quedaron registrados.';}
 else if(f.p.estado==='culminado'){headline='El recorrido editorial de tu libro está completado';detail='Aquí puedes volver a consultar el trabajo realizado por tu equipo.';}
 return {headline,detail,responsible,currentPhase:current?.id??null,progressPercent:planning.operationalProgress,completedSteps:phases.reduce((n,p)=>n+p.completedSteps,0),totalSteps:phases.reduce((n,p)=>n+p.totalSteps,0),scopeConfirmed:planning.scopeConfirmed,paused:planning.paused,asOf:planning.asOf,phases};
}

/** Caller supplies ONLY the author's previously authorized project IDs. */
export async function authorJourneys(ids:string[],actor:AuthenticatedUser){
 const result=new Map<string,AuthorJourney>();if(!ids.length)return result;
 const [facts,workspaces,activations,editorial,financial]=await Promise.all([projectWorkflowFactsMany(ids),workspaceSummaries(ids),contextosActivacion(ids),editorialInterventions(undefined,undefined,undefined,undefined,true,undefined,ids),getProjectFinancialStatuses(ids)]);
 await Promise.all(facts.map(async f=>{
  const assignment=f.assignments.find(a=>a.tipo==='especialista'&&!a.workItemId&&!a.finalizadoEn);
  const prep=proyectarPreparacion(f.preparation[0],assignment?.asignadoEn??null,false,workspaces.get(f.p.id)??emptyWorkspace());
  const guide=await projectGuide(f.p.id,{preparacion:prep,procesos:guideProcesses(f,activations.get(f.p.id)??[])},actor,{facts:f,editorial:editorial.filter(e=>e.projectId===f.p.id),financial:financial.get(f.p.id)});
  result.set(f.p.id,projectAuthorJourney(f,guide,prep));
 }));
 return result;
}
