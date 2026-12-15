import type { WorkflowFacts } from '../finalPackage.js';
import { currentDesignVersion, creativeReady } from '../finalPackage.js';
import { evaluarExpressJefatura } from '../jefatura.js';
import type { TimingRule } from '../../../shared/projectPlanning.js';
import { calculateProjectPlanning, type ActivityInput, type PlanInput } from './engine.js';
import { AUXILIARY_DURATIONS, REFERENCE_MODELS, serviceRules } from './configuration.js';
import { instant } from './calendar.js';
import { policiesFromRows } from './policies.js';
import { evaluarGateMomentoReunionCreativa } from '../gates.js';
import { resolverPlazosServicio } from '../../../shared/planificacion.js';
import {isCrudoChapter,rawChapterScope} from '../../../shared/crudoChapter.js';
import {isCrudoManuscript} from '../../../shared/crudoManuscript.js';
import {PRELIMINARY_SLOTS} from '../../../shared/editorialAssets.js';

const iso=(v:Date|string|null|undefined)=>v instanceof Date?v.toISOString():v??null;
type Overrides=Partial<Record<string,Partial<TimingRule>>>;
export type PolicyMap=Map<string,Overrides>;
export const policyKey=(service:string,variant:string|null)=>service+':'+(variant??'');

/** Adapter, not a second workflow: reads the same instances, approvals and gates as the guide. */
export function projectPlanInput(f:WorkflowFacts,asOf:string,policies:PolicyMap=policiesFromRows(f.policyVersions)):PlanInput {
 const p=f.p,t=f.traceability[0],prep=f.preparation[0],subtype=t?.ingresoServicioSubtipoCrudo??null;
 const crudo=isCrudoChapter(f.serviceCode,subtype),raw=rawChapterScope(f.chapters,t?.capitulosPactados);
 const tripa=isCrudoManuscript(f.serviceCode,subtype);
 const rules=serviceRules(f.serviceCode,subtype,{...policies.get(policyKey(f.serviceCode,null)),...policies.get(policyKey(f.serviceCode,subtype))});
 const byCode=new Map(rules.map(r=>[r.code,r])),nodes:ActivityInput[]=[],issues:string[]=[];
 const event=(action:string,entity?:string)=>f.timelineEvents.find(e=>e.accion===action&&(!entity||e.entityId===entity));
 const eventTime=(action:string,entity?:string)=>iso(event(action,entity)?.createdAt);
 const work=(type:string,key?:string)=>f.works.find(w=>w.tipo===type&&(!key||w.businessKey===key));
 const add=(code:string,data:Partial<ActivityInput>={})=>{
  const rule=byCode.get(code)??null;
  const n:ActivityInput={id:code,rule,processId:rule?.phase??code,label:rule?.label??code,dependencies:rule?.dependencies??[],...data};
  const saved=f.timeSegments.find(s=>s.activityKey===n.id);
  if(saved){n.rule=saved.rule;n.processId=saved.processId;n.startedAt=saved.startedAt;n.precision=saved.precision;if(saved.completedAt){n.completedAt=saved.completedAt;n.completed=true;n.actorId=saved.actorId;}}
  nodes.push(n);return n.id;
 };
 const wi=(type:string)=>{const w=work(type);return {workItemId:w?.id,startedAt:w?.fechaInicioReal,completedAt:w?.fechaFinReal,completed:w?.estado==='completado',precision:'day' as const};};
 const specialistHandoff=f.assignments.some(a=>a.tipo==='especialista'&&!a.workItemId)||!!p.especialistaId;
 // Formal handoff proves this prior phase is no longer active, without inventing its historical closure time.
 add('diagnosis',{...wi('intake_rrpp'),startedAt:eventTime('INTAKE_RRPP_INICIADO')??work('intake_rrpp')?.fechaInicioReal,completedAt:eventTime('DIAGNOSTICO_COMPLETADO')??work('intake_rrpp')?.fechaFinReal,completed:p.notificadoJefatura||specialistHandoff||work('intake_rrpp')?.estado==='completado'});
 const assignment=f.assignments.find(a=>a.tipo==='especialista'&&!a.workItemId&&!a.finalizadoEn);
 const intakeDone=!!prep?.recibidoEn&&!!prep.expedienteRevisadoEn;
 add('production_intake',{...wi('preparacion_inicial'),startedAt:iso(assignment?.asignadoEn),completed:intakeDone,completedAt:intakeDone?iso(prep!.expedienteRevisadoEn):null});
 add('first_contact',{startedAt:iso(assignment?.asignadoEn),completedAt:iso(prep?.primerContactoEn),dependencies:['production_intake'],actorId:assignment?.usuarioId});
 const editing=f.serviceCode!=='SE'&&(f.configuration.some(c=>c.code==='edicion')||['EF','CR','EEC','EET'].includes(f.serviceCode));
 const numbers=new Set(tripa?[]:crudo?raw.numbers:[...f.chapters.map(c=>c.numero),...f.extraction.map(e=>e.numero)]);
 if(crudo&&!numbers.size)numbers.add(1);
 const exact=t?.capitulosPactados&&/^\d+$/.test(t.capitulosPactados.trim())?Number(t.capitulosPactados):null;
 if(!tripa&&exact&&exact<=500)for(let n=1;n<=exact;n++)numbers.add(n);
 const scopeConfirmed=tripa?true:crudo?raw.confirmed:!editing||!!exact||f.chapters.length>0&&!!p.fechaFeedbackTripa;
 const chapterEnds:string[]=[];
 if(editing){
  const structureWork=f.works.find(w=>w.tipo==='edicion'&&/estructura/.test(w.businessKey));
  const structureApproval=f.approvals.filter(a=>a.type==='estructura').at(-1);
  const downstream=!!(f.chapters.some(c=>c.fechaEntregaEditor)||f.extraction.some(e=>e.realizada)||p.fechaFeedbackTripa);
  add('structure',crudo?{label:'Inicio de edición',rule:{...byCode.get('structure')!,duration:0,weight:0,actor:'Especialista'},dependencies:['first_contact'],completed:!!f.editorId&&!!prep?.primerContactoEn}:{workItemId:structureWork?.id,startedAt:structureWork?.fechaInicioReal,completedAt:iso(structureApproval?.status==='approved'?structureApproval.decidedAt:structureWork?.fechaFinReal),completed:structureWork?.estado==='completado'||structureApproval?.status==='approved'||downstream,precision:'day'});
  if(tripa){
   const source=nodes.find(n=>n.id==='structure')!;
   Object.assign(source,{label:'Tripa completa · Entrega del Autor',actorLabel:'Autor',dependencies:['first_contact'],actorId:p.crudoTripaAutor?.submittedBy,startedAt:iso(prep?.primerContactoEn),completed:!!p.crudoTripaAutor,completedAt:p.crudoTripaAutor?.submittedAt??null,precision:'instant'});
  }
  for(const n of [...numbers].sort((a,b)=>a-b)){
   const c=f.chapters.find(c=>c.numero===n),ex=f.extraction.find(e=>e.numero===n),w=c?work('edicion','capitulo:'+c.id):undefined;
   const exEvent=f.timelineEvents.find(e=>e.accion==='REUNION_EXTRACCION_COMPLETADA'&&(e.detalles as {numero?:number})?.numero===n);
   let predecessor='structure';
   if(crudo){
    const rule=byCode.get('extraction')!;
    const previous=f.chapters.find(c=>c.numero===n-1),review=f.approvals.filter(a=>a.editorialReview?.kind==='chapter'&&a.editorialReview.chapterNumber===n-1).sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
    predecessor=add('extraction',{id:'extraction:'+n,label:`Capítulo ${n} · Entrega del Autor`,actorLabel:'Autor',rule:{...rule,actor:'Autor',weight:rule.weight/Math.max(numbers.size,1)},dependencies:n===1?['structure']:[chapterEnds.at(-1)??'structure'],actorId:c?.crudoAutor?.submittedBy,startedAt:n===1?iso(prep?.primerContactoEn):previous&&review?.status==='approved'?iso(review.decidedAt):null,completed:!!c?.crudoAutor,completedAt:c?.crudoAutor?.submittedAt,precision:'instant'});
    const sourceNode=nodes.find(node=>node.id===predecessor)!;
    sourceNode.completed=!!c?.crudoAutor;sourceNode.completedAt=c?.crudoAutor?.submittedAt??null;
   }else if(f.serviceCode==='EF'||ex){
    const rule=byCode.get('extraction')!;
    // Excel assigns one weight to the extraction block. Keep that budget while exposing each real session's provisional clock.
    predecessor=add('extraction',{id:'extraction:'+n,label:'Extracción '+n,rule:{...rule,weight:rule.weight/Math.max(numbers.size,1)},dependencies:['structure'],notBefore:iso(ex?.fechaHora),completed:ex?.realizada,completedAt:iso(exEvent?.createdAt),precision:'instant'});
   }
   const deliveries=f.deliveries.filter(d=>d.workItemId===w?.id).sort((a,b)=>a.submittedAt.getTime()-b.submittedAt.getTime());
   const firstEnd=iso(deliveries[0]?.submittedAt)??(c?(event('CAPITULO_EDITOR_ENTREGADO',c.id)?.detalles as {fecha?:string})?.fecha:null)??(!c?.fechaRespuestaReal?c?.fechaEntregaEditor:null);
   const edit=add('chapter_edit',{id:'chapter:'+n+':edit',label:`Capítulo ${n} · Edición`,dependencies:[predecessor],workItemId:w?.id,actorId:f.editorId,startedAt:iso(exEvent?.createdAt)??c?.fechaInicioEditor,completedAt:firstEnd,completed:!!firstEnd,precision:exEvent?'instant':c?.fechaInicioEditor?'day':'unknown'});
   const editingNode=nodes.find(node=>node.id===edit)!;
   if(!f.editorId&&!editingNode.startedAt&&!editingNode.completedAt)editingNode.blockedReason='Falta Editor asignado por Jefatura de Edición';
   const approvals=f.approvals.filter(a=>a.type==='capitulo'&&a.originId===c?.id&&a.status!=='cancelled');
   let end=edit;
   if(approvals.length){
    for(const [index,a] of approvals.entries()){
     const feedback=add('chapter_feedback',{id:'approval:'+a.id,label:`Capítulo ${n} · Feedback Autor${index?' · vuelta '+(index+1):''}`,workItemId:a.waitWorkItemId,dependencies:[end],startedAt:iso(a.requestedAt),completedAt:iso(a.decidedAt),waiting:true,precision:'instant'});
     end=feedback;
     if(a.status!=='approved'){
      const delivery=deliveries.find(d=>a.decidedAt&&d.submittedAt>=a.decidedAt);
      const appliedEvent=f.timelineEvents.find(e=>e.accion==='CAPITULO_FEEDBACK_APLICADO'&&e.entityId===c?.id&&a.decidedAt&&e.createdAt>=a.decidedAt);
      end=add('chapter_apply',{id:'apply:'+a.id,label:`Capítulo ${n} · Aplicación de feedback${index?' · vuelta '+(index+1):''}`,dependencies:[feedback],workItemId:w?.id,actorId:f.editorId,startedAt:iso(a.decidedAt),completedAt:iso(delivery?.submittedAt)??(appliedEvent?.detalles as {fecha?:string})?.fecha,precision:delivery?'instant':'day'});
     }
    }
   }else{
    const feedback=add('chapter_feedback',{id:'chapter:'+n+':feedback',label:`Capítulo ${n} · Feedback Autor`,dependencies:[edit],workItemId:w?.id,startedAt:c?.fechaEnvioAutor,completedAt:c?.fechaRespuestaReal,waiting:true,precision:'day'});
    const applied=c?event('CAPITULO_FEEDBACK_APLICADO',c.id):undefined;
    end=add('chapter_apply',{id:'chapter:'+n+':apply',label:`Capítulo ${n} · Aplicación de feedback`,dependencies:[feedback],workItemId:w?.id,actorId:f.editorId,startedAt:c?.fechaRespuestaReal,completedAt:(applied?.detalles as {fecha?:string})?.fecha??null,completed:w?.estado==='completado'&&!!c?.fechaRespuestaReal,precision:'day'});
   }
   chapterEnds.push(end);
  }
  if(!scopeConfirmed){add('scope_pending',{label:crudo?'El Autor debe indicar su último capítulo':'Confirmar estructura real de capítulos',dependencies:['structure'],blockedReason:crudo?'El Autor confirma el último capítulo al entregarlo desde su portal':'Confirma la cantidad pactada de capítulos para proyectar el alcance completo'});issues.push('Alcance de capítulos sin confirmar: el presupuesto conocido es parcial; no se asumen seis capítulos');}
  const kitWork=f.works.find(w=>w.tipo==='edicion'&&/tripa|kit/.test(w.businessKey));
  const kitDelivery=f.deliveries.filter(d=>d.workItemId===kitWork?.id).at(-1);
  const manuscript=f.approvals.filter(a=>['tripa_completa','kit_editorial'].includes(a.type)&&a.status!=='cancelled');
  const first=manuscript[0];
  let manuscriptDependencies=chapterEnds.length?chapterEnds:['structure'];
  let manuscriptStarted=kitWork?.fechaInicioReal??null;
  if(tripa){
   const preliminaries=!!p.crudoTripaAutor?.preliminariesIncluded||PRELIMINARY_SLOTS.every(slot=>(f.authorPreliminarySlots??[]).includes(slot));
   const readyAt=p.crudoTripaAutor&&preliminaries?(p.crudoTripaAutor.preliminariesIncluded?p.crudoTripaAutor.submittedAt:f.editorialAssets.filter(a=>PRELIMINARY_SLOTS.includes(a.slot)).map(a=>a.createdAt.toISOString()).sort().at(-1)??p.crudoTripaAutor.submittedAt):null;
   add('author_preliminaries',{processId:'edicion',label:'Preliminares · Entrega del Autor',actorLabel:'Autor',dependencies:['structure'],waiting:true,startedAt:p.crudoTripaAutor?.submittedAt,completed:preliminaries,completedAt:readyAt,precision:'instant'});
   manuscriptDependencies=['author_preliminaries'];manuscriptStarted=readyAt;
  }
  add('manuscript_kit',{label:tripa?'Edición de la tripa completa':byCode.get('manuscript_kit')?.label??'Tripa completa y kit',dependencies:manuscriptDependencies,workItemId:kitWork?.id,startedAt:manuscriptStarted,completedAt:iso(kitDelivery?.submittedAt)??iso(first?.requestedAt),completed:!!first||!!p.fechaFeedbackTripa});
  let previous='manuscript_kit';
  for(const [i,a] of (manuscript.length?manuscript:[null]).entries()){
   const feedback=add('manuscript_feedback',{id:i?'manuscript_feedback:'+a!.id:'manuscript_feedback',dependencies:[previous],workItemId:a?.waitWorkItemId,startedAt:iso(a?.requestedAt),completedAt:iso(a?.decidedAt),completed:!a&&!!p.fechaFeedbackTripa,precision:'instant',waiting:true});
   previous=add('manuscript_apply',{id:i?'manuscript_apply:'+a!.id:'manuscript_apply',dependencies:[feedback],workItemId:kitWork?.id,startedAt:iso(a?.decidedAt),completedAt:i===manuscript.length-1||!a?p.fechaFeedbackTripa:null,completed:!!a&&a.status==='approved'||!a&&!!p.fechaFeedbackTripa,rule:a?.status==='approved'?{...byCode.get('manuscript_apply')!,duration:0,weight:0}:byCode.get('manuscript_apply')});
  }
  // Existing downstream gates refer to the latest cycle, not a prior approved revision.
  for(const r of rules)r.dependencies=r.dependencies.map(d=>d==='manuscript_apply'?previous:d==='manuscript_feedback'?nodes.filter(n=>n.rule?.code==='manuscript_feedback').at(-1)!.id:d);
 }
 const sello=f.serviceCode==='SE';
 if(sello)add('sello_source',{processId:'correccion',label:'Tripa completa y título · Entrega del Autor',actorLabel:'Autor',dependencies:['first_contact'],waiting:true,startedAt:iso(prep?.primerContactoEn),completed:!!p.selloTripaAutor&&!!p.tituloDefinitivo?.trim(),completedAt:p.selloTripaAutor?.submittedAt,precision:'instant'});
 const correctionIds:string[]=[];
 for(const [i,c] of (f.correction.length?[...f.correction].reverse():[null]).entries()){
  const id=i?'correction:'+c!.id:'correction';
  const base=byCode.get('correction')!;
  const duration=c&&c.alcance!=='tripa_completa'?AUXILIARY_DURATIONS.correctionShort:base.duration;
  correctionIds.push(add('correction',{id,label:c?`Corrección · ${c.alcance.replaceAll('_',' ')}`:base.label,rule:{...base,duration,weight:duration},dependencies:sello?['sello_source']:base.dependencies,workItemId:c?.workItemId,actorId:c?.correctorId,startedAt:iso(c?.asignadoEn)??c?.fechaAsignada,completedAt:iso(c?.entregadoEn)??c?.fechaEntrega,blockedReason:!c?.asignadoEn&&!c?.fechaAsignada&&!c?.fechaEntrega?'Falta asignación formal de Corrector y contrato cuando corresponda':null,precision:c?.asignadoEn?'instant':'day'}));
 }
 const accepted=f.correction.find(c=>c.alcance==='tripa_completa');
 add('correction_review',{dependencies:correctionIds,workItemId:accepted?.workItemId,startedAt:iso(accepted?.entregadoEn)??accepted?.fechaEntrega,completed:accepted?.resultado==='aprobado',completedAt:accepted?.resultado==='aprobado'?eventTime('CORRECCION_CERRADA',accepted.workItemId):null});
 const creative=f.creative.find(c=>c.tipo==='concepto_portada');
 const creativeGate=evaluarGateMomentoReunionCreativa({servicioCodigo:f.serviceCode,tituloDefinitivo:p.tituloDefinitivo,subtituloDefinitivo:p.subtituloDefinitivo,fechaFeedbackTripa:p.fechaFeedbackTripa,selloTripaAutor:p.selloTripaAutor});
 add('creative',{...(sello?{dependencies:['sello_source']}:{}),workItemId:creative?.workItemId,startedAt:creative?.fechaReunion??creative?.fechaSolicitud,completedAt:creative?.fechaBriefEnviadoAutor,completed:!!creative?.fechaBriefEnviadoAutor,blockedReason:!creative&&!creativeGate.desbloqueado?creativeGate.motivo??'Faltan requisitos editoriales para Creativa':null,precision:'day'});
 const creativeApprovals=f.approvals.filter(a=>['brief_creativo','concepto_portada'].includes(a.type)&&a.status!=='cancelled');
 const proposal=f.proposals.filter(a=>a.direccionCreativaId===creative?.id).at(0);
 let creativeEnd='creative';
 for(const [i,a] of (creativeApprovals.length?creativeApprovals:[null]).entries())creativeEnd=add('creative_approval',{id:i?'creative_approval:'+a!.id:'creative_approval',dependencies:[creativeEnd],label:a?.title??'Aprobación creativa',startedAt:iso(a?.requestedAt)??proposal?.fechaEnviadaAutor??creative?.fechaBriefEnviadoAutor,completedAt:iso(a?.decidedAt)??proposal?.fechaAprobadaAutor,completed:!!a?.decidedAt||!!proposal?.fechaAprobadaAutor,precision:a?'instant':'day',waiting:true});
 for(const r of rules)r.dependencies=r.dependencies.map(d=>d==='creative_approval'?creativeEnd:d);
 for(const [code,type,approvalCode] of [['design_sample','muestra_diagramacion','sample_approval'],['layout','diagramacion',null],['cover','cubierta_extendida','cover_approval']] as const){
  const designs=f.designs.filter(d=>d.tipo===type).reverse();let latest:string|undefined;
  for(const [i,d] of (designs.length?designs:[null]).entries()){
   const versions=d?f.versions.filter(v=>v.v.disenoId===d.id).map(v=>v.v).reverse():[null];
   for(const [j,v] of versions.entries()){
    const id=i||j?code+':'+(v?.id??d?.id):code;
    const base=byCode.get(code)!;
    const duration=d?.diasReferencia??base.duration;
    const ultra=type==='diagramacion'&&t?.condicionesEspeciales?.includes('Diagramación ultra especial')&&!d?.dueAt;
    add(code,{id,rule:ultra?null:{...base,duration,weight:duration},dependencies:latest?[latest]:base.dependencies,workItemId:d?.workItemId,startedAt:j?iso(versions[j-1]?.feedbackEn):iso(d?.solicitadoEn),completedAt:iso(v?.entregadoEn),absoluteDueAt:iso(d?.dueAt),blockedReason:!d&&!creativeReady(f)?'Faltan concepto aprobado, brief y recursos creativos':null,precision:'instant'});
    latest=id;
    if(approvalCode){latest=add(approvalCode,{id:i||j?approvalCode+':'+(v?.id??d?.id):approvalCode,dependencies:[id],startedAt:iso(v?.enviadaAutorEn),completedAt:iso(v?.aprobadaAutorEn??v?.feedbackEn),waiting:true,precision:'instant'});}
   }
  }
  if(latest){for(const r of rules)r.dependencies=r.dependencies.map(dep=>dep===(approvalCode??code)?latest!:dep);}
 }
 const diagram=currentDesignVersion(f,'diagramacion');
 const quality=f.quality.filter(q=>q.numeroFase===1&&(!diagram||q.disenoVersionId===diagram.id)).sort((a,b)=>a.ronda-b.ronda);
 let previous='layout';
 for(const [i,q] of (quality.length?quality:[null]).entries())previous=add('quality',{id:i?'quality:'+q!.id:'quality',dependencies:i?[previous]:byCode.get('quality')!.dependencies,workItemId:q?.workItemId,startedAt:iso(q?.solicitadoEn),completedAt:q?.aprobado?iso(q.revisadoEn):null,completed:q?.aprobado===true,precision:'instant'});
 add('quality_approval',{dependencies:[previous],startedAt:iso(diagram?.enviadaAutorEn),completedAt:iso(diagram?.aprobadaAutorEn),waiting:true});
 const final=f.quality.find(q=>q.numeroFase===3&&q.disenoVersionId===diagram?.id);
 add('final_review',{workItemId:final?.workItemId,startedAt:iso(final?.solicitadoEn),completedAt:final?.aprobado?iso(final.revisadoEn):null,completed:final?.aprobado===true});
 const packageEvent=[...f.timelineEvents].reverse().find(e=>e.accion==='FICHA_DOCUMENTAL_ACTUALIZADA'&&(e.detalles as {datos?:{paqueteFinalCargado?:boolean}})?.datos?.paqueteFinalCargado);
 add('final_package',{...wi('paquete_final'),completed:f.documents.paqueteFinalCargado===true,completedAt:iso(packageEvent?.createdAt),processId:'paquete_final'});
 add('digital',{...wi('soporte_digital'),startedAt:t?.digitalFechaInicio??work('soporte_digital')?.fechaInicioReal,completedAt:t?.digitalFechaEntrega??work('soporte_digital')?.fechaFinReal});
 const mapped=new Set(['proyecto','ingreso','intake_rrpp','asignacion_especialista','preparacion_inicial','edicion','correccion','direccion_creativa','diseno','calidad','validacion_cubierta','digital','soporte_digital']);
 // Honor configured ordering for additional phases (same order = parallel). Never guess their durations.
 for(const c of f.configuration.filter(c=>!mapped.has(c.code))){
  const link=f.phaseLinks.find(l=>l.faseId===c.id),prior=f.phaseLinks.filter(l=>link&&l.orden<link.orden),lastOrder=Math.max(...prior.map(l=>l.orden));
  const codes=prior.filter(l=>l.orden===lastOrder).map(l=>f.configuration.find(c=>c.id===l.faseId)?.code);
  const deps=nodes.filter(n=>codes.includes(n.processId)).map(n=>n.id);
  add(c.code,{...wi(c.code),processId:c.code,label:c.name,dependencies:byCode.get(c.code)?.dependencies??deps});
 }
 let target=p.fechaFinProyectada;
 if(!target&&(f.service.plazoDias!==null||f.service.plazoComercialDias!==null)){const schedule=evaluarExpressJefatura(p,f.service,t?.fechaDeseadaCulminacion??null,subtype,t?.ingresoFechaIngreso??null);target=schedule.estado==='confirmado'?schedule.fechaDeseada:schedule.fechaEstandar;}
 const mappedApprovals=new Set(['capitulo','tripa_completa','kit_editorial','brief_creativo','concepto_portada','muestra_diagramacion','cubierta_extendida','version_validada','aprobacion_final']);
 for(const a of f.approvals.filter(a=>!mappedApprovals.has(a.type)&&a.status!=='cancelled')){
  const id=add('approval_'+a.type,{id:'approval:'+a.id,label:a.title,processId:a.type==='titulos_propuestos'||a.type==='estructura'?'edicion':'aprobacion_autor',dependencies:[],startedAt:iso(a.requestedAt),completedAt:iso(a.decidedAt),workItemId:a.waitWorkItemId,waiting:true,actorLabel:'Autor',precision:'instant'});
  if(a.type==='titulos_propuestos')nodes.filter(n=>n.rule?.code==='creative').forEach(n=>{n.dependencies.push(id);});
 }
 for(const n of nodes)n.dependencies=[...new Set(n.dependencies.flatMap(dep=>nodes.some(n=>n.id===dep)?[dep]:nodes.filter(n=>n.rule?.code===dep).map(n=>n.id).length?nodes.filter(n=>n.rule?.code===dep).map(n=>n.id):[dep]))];
 for(const dep of [...new Set(nodes.flatMap(n=>n.dependencies))])if(!nodes.some(n=>n.id===dep))add(dep,{label:'Configuración pendiente · '+dep,dependencies:[],rule:null});
 // Retired/replaced cycles remain visible as history without inflating the applicable work budget.
 for(const saved of f.timeSegments)if(!nodes.some(n=>n.id===saved.activityKey)){
  const cancelled=f.approvals.find(a=>'approval:'+a.id===saved.activityKey&&a.status==='cancelled');
  nodes.push({id:saved.activityKey,rule:{...saved.rule,weight:0},processId:saved.processId,label:saved.label+(cancelled?' · Solicitud retirada':' · Historial'),dependencies:[],workItemId:saved.workItemId,startedAt:saved.startedAt,completedAt:saved.completedAt??iso(cancelled?.decidedAt),completed:true,precision:saved.precision,required:false});
 }
 const variant=f.serviceCode==='CR'?subtype==='Tripa'?'CR_TRIPA':'CR_CAPITULO':f.serviceCode;
 const closed=p.estado==='culminado'?[...f.timelineEvents].reverse().find(e=>e.accion==='PROYECTO_ESTADO_CAMBIADO'&&(e.detalles as {nuevo?:string})?.nuevo==='culminado'):null;
 if(p.estado==='culminado')for(const n of nodes)n.completed=true;
 return {activities:nodes,targetDate:target,projectStartedAt:p.fechaRealInicio,projectCompletedAt:iso(closed?.createdAt),
  pauses:f.pauses.map(p=>({start:p.fechaInicio.toISOString(),end:iso(p.fechaFin)})),asOf,scopeConfirmed,referenceBudget:REFERENCE_MODELS[variant as keyof typeof REFERENCE_MODELS]?.operationalBudget??null,issues};
}
export function projectPlanning(f:WorkflowFacts,asOf:string,policies?:PolicyMap){
 const input=projectPlanInput(f,asOf,policies),result=calculateProjectPlanning(input);
 const service=resolverPlazosServicio(f.service,f.traceability[0]?.ingresoServicioSubtipoCrudo??null);
 result.serviceLabel=f.service.nombre;
 result.serviceDurationDays=service?.plazoComercialDias??service?.plazoDias??null;
 if(f.p.estado==='culminado'&&!input.projectCompletedAt){result.projectedCompletionDate=null;result.earliestCompletionDate=null;result.generalGap=null;result.gapMessage='GAP histórico no disponible: cierre sin fecha verificable';result.riskLevel='unknown';}
 if(!input.scopeConfirmed)result.operationalProgress=null;
 return result;
}
