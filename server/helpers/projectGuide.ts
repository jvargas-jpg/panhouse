import { db } from '../db/client.js';
import type { ProjectCommandCenter, ProcesoProyecto } from '../../shared/projectCommandCenter.js';
import { PROCESOS_OPERATIVOS, type ContextoActivacion } from '../../shared/operacionEspecialista.js';
import { coverRound } from './coverValidation.js';
import type { GuidePath, GuideRequirement, GuideStep, ProjectGuide } from '../../shared/projectGuide.js';
import type { Rol } from '../db/schema/index.js';
import { creativeReady, currentDesignVersion, finalPackageGate, projectWorkflowFacts, requirement as req, type WorkflowFacts } from './finalPackage.js';
import type { getProjectFinancialStatus } from './estadoFinanciero.js';
import { editorialInterventions, EDITORIAL_RESPONSIBLE } from './editorialChief.js';
import { evaluarGateMomentoReunionCreativa } from './gates.js';
import { requiereEditorParaExtracciones, tieneProcesosPosterioresALaPreparacion } from './preparacionWorkflow.js';
import { chapterProgress, pathProgress } from './projectProgress.js';
import { preparationPaths, preparationWelcome } from './preparationPaths.js';
import { projectPlanning, type PolicyMap } from './planning/projectPlan.js';
import { policiesFromRows } from './planning/policies.js';
import { stageTimingId } from './planning/stageTiming.js';
import {manuscriptJourneyState} from '../../shared/designJourneyState.js';
import {designHandoffStage} from './designHandoff.js';
import { INITIAL_PREPARATION_DOCUMENTS } from '../../shared/preparationDocuments.js';
import {editorialTracking} from '../../shared/editorialAssets.js';
import {isCrudoChapter,rawChapterScope} from '../../shared/crudoChapter.js';
import {isCrudoManuscript} from '../../shared/crudoManuscript.js';
import {PRELIMINARY_SLOTS} from '../../shared/editorialAssets.js';

// Escritura Fantasma (EF): reuniones de extracción, sub-paso de Preparación
// Inicial antes de poder solicitar Editor. Otros servicios (EEC, etc.) no
// lo requieren hasta confirmar su propio set de documentos — no se inventa
// un requisito para ellos.
const SERVICIOS_CON_EXTRACCION = ['EF'];

type Context = Pick<ProjectCommandCenter, 'preparacion' | 'procesos'>;
/** One read projection for both project detail and portfolio; no persisted guide state. */
export function guideProcesses(f: WorkflowFacts, activations: ContextoActivacion[]): ProcesoProyecto[] {
 const alias=(code:string)=>code==='digital'?'soporte_digital':code;
 const ignored=new Set(['proyecto','ingreso','intake_rrpp','asignacion_especialista','aprobacion_autor']);
 const configured=f.configuration.filter(c=>!ignored.has(c.code));
 const types=new Set(configured.length ? configured.map(c=>alias(c.code)) : Object.keys(PROCESOS_OPERATIVOS).filter(t=>!['revision_interna_cubierta','validacion_cubierta'].includes(t)));
 for(const w of f.works)if(!ignored.has(w.tipo))types.add(w.tipo);
 if(f.designHandoffs.some(h=>h.journey&&h.layoutDesignId))types.delete('calidad');
 const hasSpecialist=f.assignments.some(a=>a.tipo==='especialista'&&!a.workItemId) ? f.assignments.some(a=>a.tipo==='especialista'&&!a.workItemId&&!a.finalizadoEn) : !!f.p.especialistaId;
 if(hasSpecialist)types.add('preparacion_inicial'); else types.delete('preparacion_inicial');
 if(f.serviceCode==='SE')types.delete('edicion');
 return [...types].map(tipo=>{
  const owner=PROCESOS_OPERATIVOS[tipo];
  const works=f.works.filter(w=>w.tipo===tipo);
  const active=works.filter(w=>!['completado','cancelado'].includes(w.estado));
  const activation=activations.find(a=>a.tipo===tipo);
  return {tipo,nombre:owner?.nombre??f.configuration.find(c=>alias(c.code)===tipo)?.name??tipo,
   estado:active.some(w=>w.estado==='bloqueado')?'Bloqueado':active.length?'En curso':works.some(w=>w.estado==='completado')?'Completo':'No iniciado',
   detalle:owner ? 'Continúa desde los requisitos y operaciones de este proceso.' : 'Proceso definido por la configuración editorial del servicio.',
   trabajos:works.map(w=>({id:w.id,tipo:w.tipo,nombre:owner?.nombre??tipo,estado:w.estado,instancia:w.businessKey,responsable:null,vence:w.fechaFinPautada,vencido:false,gate:w.gateBloqueante,decisionId:null,inicio:w.fechaInicioReal,cierre:w.fechaFinReal})),
   ownerRole:owner?.ownerRole,ownerLabel:owner?.ownerLabel,coordinacion:owner?.coordinacion,activacion:activation,
   action:owner?{kind:'abrir',label:'Completar este paso'}:null};
 });
}
export async function projectGuide(id: string, data: Context, actor: { id: string; rol: Rol }, known: { facts?: WorkflowFacts; editorial?: Awaited<ReturnType<typeof editorialInterventions>>; financial?: Awaited<ReturnType<typeof getProjectFinancialStatus>>; policies?:PolicyMap; now?:Date } = {}): Promise<ProjectGuide> {
 const facts = known.facts ?? await projectWorkflowFacts(id);
 const [editorial, finalPackage] = await Promise.all([known.editorial ?? editorialInterventions(undefined, id), finalPackageGate(id, db, facts, known.financial)]);
 const requests=facts.requests, contracts=facts.contracts;
 const assignments=facts.assignments.filter(a=>!a.finalizadoEn).map(a=>({a,name:facts.participants.find(p=>p.id===a.usuarioId)?.nombre??'Responsable registrado'}));
 const specialist=facts.assignments.some(a=>a.tipo==='especialista'&&!a.workItemId)?assignments.find(a=>a.a.tipo==='especialista'&&!a.a.workItemId)?.a.usuarioId:facts.p.especialistaId;
 const editable = actor.rol === 'especialista' && ['en_proceso','retrasado'].includes(facts.p.estado);
 const p = data.preparacion;
 const step = (id: string, label: string, requirements: GuideRequirement[]): GuideStep => ({ id, label, requirements, completed: requirements.every(r => r.satisfied) });
 const extraccion = facts.extraction;
 const downstream = tieneProcesosPosterioresALaPreparacion(facts);
 const requiereEditorExtraccion = requiereEditorParaExtracciones(facts) && !downstream;
 const editorAsignado = !!facts.editorId;
 const solicitudEditor = requests.find(r => r.tipo === 'editor' && ['pendiente','en_revision','requiere_informacion'].includes(r.estado));
 // No retroactivo: un proyecto que ya tiene trabajo posterior (Corrección,
 // Edición, etc.) ya pasó Preparación bajo las reglas vigentes entonces.
 // Exigir estos pasos nuevos ahí reabriría preparaciones ya cerradas y las
 // marcaría como inconsistencia histórica de solo lectura — solo aplica a
 // proyectos que todavía no avanzaron más allá de Preparación Inicial.
 const requiereExtraccion = SERVICIOS_CON_EXTRACCION.includes(facts.serviceCode ?? '') && !downstream;
 // "Recibir y revisar expediente" y "Reunión operativa" quedaron fuera del
 // recorrido guiado por decisión explícita (ver guía tipo wizard en
 // ProjectGuide.tsx): ya no gatean completedPreparation. Las columnas
 // siguen existiendo (no se borran datos), solo dejaron de exigirse aquí.
 const preparation = [
  step('contacto', 'Primer contacto', [req('contact','Primer contacto realizado',p.primerContactoEn,'preparaciones_proyecto')]),
  step('documentos', 'Archivos iniciales del proyecto', INITIAL_PREPARATION_DOCUMENTS.map(d=>req(d.field,d.label,p[d.field],'preparaciones_proyecto'))),
  ...(requiereExtraccion || facts.serviceCode==='EF' && extraccion.length>0 ? [
   step('reuniones_extraccion', 'Cronograma de extracciones', [req('extraction-meetings','Al menos una sesión de extracción programada',extraccion.some(s=>s.tipo!=='estructura'),'reuniones_extraccion')]),
   ...(requiereEditorExtraccion ? [step('editor_extraccion', 'Solicitar Editor', [req('extraction-editor','Editor asignado por Jefatura de Edición',editorAsignado,'project_assignments / proyectos')])] : []),
   // "Subir archivos de la extracción" (grabación/transcripción) NO va
   // aquí: quien conduce la entrevista y produce esos archivos es el
   // Editor, no el Especialista — ver el requisito 'extraction-files'
   // dentro de process.tipo==='edicion' más abajo.
  ] : []),
 ];
 const completedPreparation = preparation.every(s => s.completed);
 const puedeSolicitarEditorEnPreparacion = requiereEditorExtraccion && preparation.filter(s=>['contacto','documentos'].includes(s.id)).every(s=>s.completed);
 const paths: GuidePath[] = [];
 // Viewer-specific attention ordering must not change the project's position.
 const order = ['preparacion_inicial','edicion','correccion','direccion_creativa','diseno','calidad','validacion_cubierta','soporte_digital','lanzamiento','impresion','distribucion'];
 const ordered = guideProcesses(facts, data.procesos.flatMap(p=>p.activacion?[p.activacion]:[])).sort((a,b)=>(order.indexOf(a.tipo)<0?99:order.indexOf(a.tipo))-(order.indexOf(b.tipo)<0?99:order.indexOf(b.tipo)) || a.tipo.localeCompare(b.tipo));
 for (const process of ordered) {
  let requirements: GuideRequirement[] = [], steps: GuideStep[] = [], waiting: string | null = null;
  let instruction = process.detalle, currentStep = process.nombre;
  let complete = process.estado === 'Completo', canAct = false;
  const iso = (value: Date | string | null | undefined) => value instanceof Date ? value.toISOString() : value ?? null;
  let requestedAt: string | null=null, assignedAt: string | null=null, assignee: string | null=null;
  let waitingSince: string | null=null, dueAt: string | null=null, delivery: GuidePath['delivery']=null;
  let action: GuidePath['action'] = { kind: 'native', label: 'Completar este paso' };
  const person = assignments.find(x => x.a.tipo === process.ownerRole && (!x.a.workItemId || process.trabajos.some(w=>w.id===x.a.workItemId)))?.name ?? process.assignee ?? process.ownerLabel ?? 'Especialista';
  if (process.tipo === 'preparacion_inicial') {
   steps = preparation; const current = preparation.find(s => !s.completed) ?? preparation.at(-1)!;
   requirements = current.requirements; currentStep = current.label; complete = completedPreparation;
   instruction = complete ? 'Preparación completada. Elige un proceso disponible.' : 'Completa los requisitos de este paso. Los datos se guardan también en el expediente.';
   canAct = !complete;
   dueAt = current.id==='contacto' ? p.primerContactoDueAt : null;
   if (current.id==='editor_extraccion' && !editorAsignado) {
    const needsResponse = solicitudEditor?.estado === 'requiere_informacion';
    requestedAt = solicitudEditor?.requestedAt.toISOString() ?? null;
    waiting = solicitudEditor && !needsResponse ? 'Jefatura de Edición' : null;
    waitingSince = requestedAt; canAct = !waiting;
    currentStep = waiting ? 'Esperando asignación de Jefatura de Edición' : needsResponse ? 'Reenviar solicitud de Editor' : 'Solicitar Editor';
    instruction = waiting ? 'Las sesiones están programadas. Podrás continuar cuando Jefatura de Edición asigne un Editor.' : 'Las sesiones están programadas. Solicita un Editor para continuar.';
    action = {kind:'request_editor',label:needsResponse?'Reenviar solicitud de Editor':'Solicitar Editor'};
   }
  } else if (process.tipo === 'edicion') {
   const editor = assignments.find(a => a.a.tipo === 'editor' && !a.a.workItemId);
   const assigned = !!editor || !!facts.editorId;
   const requested = requests.find(r => r.tipo === 'editor' && ['pendiente','en_revision','requiere_informacion'].includes(r.estado));
   requestedAt=iso(requested?.requestedAt); assignedAt=iso(editor?.a.asignadoEn); assignee=editor?.name??null;
   // La grabación y las notas de Gemini de cada sesión las sube quien
   // conduce la entrevista: el Editor, no el Especialista. Bloquea el
   // avance de Edición mientras alguna sesión ya realizada no tenga su
   // material — las sesiones futuras (aún no realizadas) no bloquean nada.
   const extraccionPendiente = facts.serviceCode==='EF' && extraccion.some(r=>r.realizada&&(!r.videoUrl||!r.notasGeminiUrl));
   requirements = [req('editor','Editor asignado por Jefatura de Edición',assigned,'project_assignments'),req('manuscript','Material editorial disponible',facts.p.manuscritoUrl || facts.chapters.length,'proyectos / capitulos'),
    ...(extraccionPendiente ? [req('extraction-files','Archivos de la extracción recibidos',false,'preparaciones_proyecto')] : [])];
   if (!assigned) {
    const needsResponse = requested?.estado === 'requiere_informacion';
    waiting = requested && !needsResponse ? 'Jefatura de Edición' : null; canAct = !requested || needsResponse;
    currentStep = needsResponse ? 'Completar y reenviar solicitud de Editor' : requested ? 'Esperando asignación de Jefatura de Edición' : 'Solicitar Editor';
    instruction = requested ? `Solicitud enviada el ${requested.requestedAt.toISOString().slice(0,10)}. No necesitas hacer nada aquí por ahora.` : 'Solicita Editor dentro de este proyecto. Jefatura de Edición asigna según carga.';
    if(needsResponse) instruction = requested.motivo ?? 'Jefatura de Edición necesita información adicional. Revisa la solicitud y reenvíala desde este paso.';
    action = { kind: 'request_editor', label: needsResponse ? 'Reenviar solicitud de Editor' : 'Solicitar Editor' };
    waitingSince=requestedAt;
   } else if (extraccionPendiente) {
    canAct = false; waiting = 'Editor';
    currentStep = 'Esperando archivos de la extracción del Editor';
    instruction = 'El Editor que realizó la entrevista debe incorporar la grabación y las notas de Gemini de cada sesión. El seguimiento se actualizará cuando complete los materiales.';
    waitingSince = assignedAt;
   } else {
    const current = editorial.find(i => i.state === 'Esperando Especialista') ?? editorial.find(i => i.state !== 'Completadas');
    const chapter = facts.chapters.find(c => c.fechaEntregaEditor && !c.fechaEnvioAutor);
    const responsible = current ? EDITORIAL_RESPONSIBLE[current.state] : null;
    waiting = responsible === 'autor' ? 'Autor' : responsible === 'editor' ? 'Editor' : null;
    if(chapter)waiting=null;
    canAct = !!chapter || responsible === 'especialista' || !current;
    currentStep = chapter ? `Enviar capítulo ${chapter.numero} al Autor para feedback` : current?.state === 'Esperando autor' ? `Esperando feedback del Autor${current.chapter ? ` · Capítulo ${current.chapter}` : ''}` : current?.state === 'Requiere ajustes' && current.chapter ? `Autor devolvió el capítulo ${current.chapter} con feedback · Esperando al Editor` : current?.label ?? 'Coordinar estructura y extracciones';
    instruction = chapter ? 'La entrega editorial está registrada. Envía el capítulo al Autor; no es necesario marcar otra recepción.' : current ? `${current.editor ?? 'Editor asignado'} · ${current.state}. ${waiting ? 'Puedes trabajar otro proceso mientras esperas.' : 'Continúa la coordinación editorial correspondiente.'}` : 'Coordina estructura, extracciones y capítulos según la modalidad contratada.';
    complete = !!facts.p.fechaFeedbackTripa && editorial.every(i=>i.state === 'Completadas');
    const waitingChapter=facts.chapters.find(c=>c.fechaEnvioAutor&&!c.fechaRespuestaReal);
    waitingSince=waiting==='Autor'?iso(waitingChapter?.fechaEnvioAutor):iso(current?.startedAt??editor?.a.asignadoEn);
    dueAt=waiting==='Autor'?iso(waitingChapter?.fechaPautadaFeedback):iso(current?.dueDate);
    const received=facts.deliveries.find(d=>d.workItemId===current?.workItemId)??(chapter?facts.deliveries.find(d=>facts.works.some(w=>w.id===d.workItemId&&w.businessKey==='capitulo:'+chapter.id)):undefined);
    if(received) delivery={receivedAt:iso(received.submittedAt),url:received.driveUrl,label:chapter?`Entrega del capítulo ${chapter.numero}`:'Entrega editorial'};
    if(chapter)action={kind:'chapter_author',label:`Registrar envío del capítulo ${chapter.numero} al Autor`,chapter:chapter.numero};
   }
  } else if (process.tipo === 'correccion') {
   const external=facts.externalCorrections?.[0];
   const linked=external?contracts.find(r=>r.id===external.contractId):null;
   const c = linked?facts.correction.find(c=>c.id===linked.correccionId): facts.correction.find(c=>!c.resultado) ?? facts.correction[0];
   const decision=facts.decisions.find(d=>d.originCorreccionId===c?.id&&d.status!=='resuelta');
   const contract = c ? contracts.find(x=>x.correccionId===c.id) : undefined;
   requirements = c ? [req('review','Revisión previa de Jefatura, cuando aplica',!c.requiereRevisionPrevia || c.revisionPreviaConfirmada,'correcciones'),req('contract','Contrato confirmado para el corrector',c.contratoConfirmado,'contratos_correccion'),req('assignee','Corrector contactado y asignación formal',c.fechaAsignada,'correcciones'),req('word','Word con control de cambios recibido',c.controlCambiosUrl,'correcciones'),req('report','Informe técnico recibido',c.informeTecnicoUrl,'correcciones')] : [];
   complete = !!c?.resultado && !!c.controlCambiosUrl && !!c.informeTecnicoUrl;
   waiting = c?.requiereRevisionPrevia && !c.revisionPreviaConfirmada ? 'Jefatura' : contract && ['pendiente','en_revision'].includes(contract.estado) ? 'Talento Humano' : c?.fechaAsignada && !c.entregadoEn && !c.fechaEntrega ? 'Corrector externo' : null;
   canAct = !complete && !waiting;
   currentStep = !c ? 'Seleccionar y contactar Corrector' : !c.contratoConfirmado ? 'Gestionar contrato' : !c.fechaAsignada ? 'Formalizar asignación' : !c.fechaEntrega ? 'Esperar entregables' : !c.resultado ? 'Verificar Word e informe técnico' : 'Corrección completada';
   action={kind:!c?'correction_start':!c.contratoConfirmado?'correction_contract':!c.fechaAsignada?'correction_assign':'correction_review',targetId:c?.id,label:currentStep};
   instruction = waiting ? `Esperando a ${waiting}. Las entregas correlacionadas de Drive actualizan este proyecto automáticamente.` : 'Conserva el contrato y la asignación externa; revisa ambos entregables antes de calificar el resultado.';
   if(!c)instruction='No hay una intervención de Corrección iniciada. Define alcance y páginas para conocer sus requisitos y contactar al Corrector.';
   requestedAt=iso(c?.createdAt); assignedAt=iso(c?.asignadoEn??c?.fechaAsignada); assignee=c?.correctorNombre??assignments.find(a=>a.a.usuarioId===c?.correctorId)?.name??null;
   waitingSince=waiting==='Corrector externo'?assignedAt:waiting==='Talento Humano'?iso(contract?.requestedAt):requestedAt; dueAt=iso(c?.dueAt);
   if(c?.controlCambiosUrl) delivery={receivedAt:iso(c.entregadoEn??c.fechaEntrega),url:c.controlCambiosUrl,label:external?'Tripa revisada':'Word con control de cambios'};
   if(external||!c){
    const sello=facts.serviceCode==='SE',approved=sello?!!facts.p.selloTripaAutor:facts.approvals.some(r=>r.status==='approved'&&r.editorialReview?.kind==='manuscript');
    requirements=external?[req('contract','Talento Humano confirmó el envío del contrato',external.hrConfirmedAt,'external_correction_contracts'),req('reviewed','Tripa revisada recibida',external.files.reviewed,'external_correction_contracts'),req('corrected','Tripa corregida recibida',external.files.corrected,'external_correction_contracts'),req('complete','El corrector completó y envió la entrega',external.completedAt,'external_correction_contracts')]:[req('manuscript',sello?'Tripa completa entregada por el Autor':'Tripa completa aprobada por el Autor',approved,sello?'proyectos.sello_tripa_autor':'approval_requests'),req('title',sello?'Título definitivo proporcionado por el Autor':'Título definitivo aprobado',facts.p.tituloDefinitivo?.trim(),'proyectos'),req('complete','El corrector completó y envió la entrega',false,'external_correction_contracts')];
    complete=!!external?.completedAt;waiting=external?external.hrConfirmedAt?complete?null:'Corrector externo':'Talento Humano':null;canAct=!external&&approved&&!!facts.p.tituloDefinitivo?.trim();if(sello&&!external&&!canAct)waiting='Autor';
    currentStep=complete?'Corrección completada':external?.hrConfirmedAt?'Contrato enviado · Corrección en proceso':external?'Esperando confirmación de contrato enviado':'Solicitar contrato de Corrección';
    instruction=external?.hrConfirmedAt?'Comparte el enlace con el corrector. La guía avanza cuando entregue las versiones revisada y corregida y pulse Completar y enviar.':external?'La solicitud fue enviada a Talento Humano. Esperamos su confirmación mediante el enlace.':sello&&!approved?'El Autor debe entregar la tripa completa y el título desde su portal.':sello?'Completa el contrato; la tripa y el título entregados por el Autor se toman automáticamente.':'Completa el contrato; la tripa aprobada, su título, Autor y páginas se toman automáticamente.';
    action=!external?{kind:'correction_start',label:currentStep}:null;requestedAt=iso(external?.createdAt);assignedAt=iso(external?.hrConfirmedAt);waitingSince=waiting?iso(external?.hrConfirmedAt??external?.createdAt):null;
   }
   if(!external&&decision?.status==='informacion_solicitada'){
    waiting=decision.requestedByUserId===specialist?null:'Especialista solicitante';canAct=!waiting;
    currentStep='Responder información solicitada por Jefatura';instruction=decision.requestedInfoMessage??'Completa la información requerida para la revisión previa.';
    action={kind:'decision_response',label:'Responder a Jefatura',targetId:decision.id};waitingSince=iso(decision.requestedInfoAt);
   }
  } else if (process.tipo === 'direccion_creativa') {
   const c = facts.creative.find(c=>c.tipo==='concepto_portada');
   const gate = evaluarGateMomentoReunionCreativa({ servicioCodigo: facts.serviceCode, tituloDefinitivo: facts.p.tituloDefinitivo, subtituloDefinitivo: facts.p.subtituloDefinitivo, fechaFeedbackTripa: facts.p.fechaFeedbackTripa,selloTripaAutor:facts.p.selloTripaAutor });
   requirements = [req('title','Título definitivo confirmado',facts.p.tituloDefinitivo,'proyectos'),req('moment',gate.motivo ?? 'Hito editorial para reunión creativa',gate.desbloqueado,'evaluarGateMomentoReunionCreativa')];
   complete = creativeReady(facts);
   if(facts.guidedCreative.some(w=>w.requestId===c?.id)){
    const approved=facts.proposals.find(p=>p.direccionCreativaId===c?.id&&p.fechaAprobadaAutor&&p.fechaAprobadaRrpp);
    if(approved){requirements.push(req('approved-pdf','PDF aprobado archivado en Diseño / Portada aprobada',facts.creativeFiles.some(f=>f.proposalId===approved.id&&approved.enlace?.includes(f.id)&&f.mimeType==='application/pdf'&&f.driveUrl),'creative_workflow_files'),req('approved-image','Imagen aprobada archivada en Diseño / Portada aprobada',facts.covers.some(image=>image.approvalKey==='concept:'+approved.id&&image.driveUrl),'book_covers'));}
   }
   const creativeRequest = requests.find(r=>r.tipo==='creativa' && ['pendiente','en_revision'].includes(r.estado));
   const proposal=facts.proposals.filter(p=>p.direccionCreativaId===c?.id).sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime())[0];
   waiting = facts.serviceCode==='SE'&&!facts.p.selloTripaAutor?'Autor':c?.fechaBriefEnviadoAutor && !c.fechaBriefAprobadoAutor ? 'Autor' : c?.fechaBriefAprobadoAutor && proposal ? !proposal.fechaAprobadaRrpp?'RRPP':proposal.fechaEnviadaAutor&&!proposal.fechaAprobadaAutor?'Autor':proposal.fechaAprobadaAutor&&!complete?'Líder Creativo':null : c && (!c.briefEnlace || c.fechaBriefAprobadoAutor && !complete) || !c && creativeRequest ? 'Líder Creativo' : null;
   canAct = !complete && !waiting && requirements.every(r=>r.satisfied);
   currentStep = !c ? 'Solicitar reunión creativa' : !c.reunionRealizada ? 'Coordinar reunión creativa' : !c.fechaBriefEnviadoAutor ? 'Enviar brief al Autor' : !c.fechaBriefAprobadoAutor ? 'Esperar aprobación del brief' : 'Coordinar aprobación del concepto';
   if(proposal&&c?.fechaBriefAprobadoAutor) currentStep=!proposal.fechaAprobadaRrpp?'Esperar revisión del concepto por RRPP':!proposal.fechaEnviadaAutor?'Enviar concepto al Autor':!proposal.fechaAprobadaAutor?'Esperar aprobación del concepto por el Autor':'Recibir recursos creativos';
   requestedAt=iso(creativeRequest?.requestedAt??c?.fechaSolicitud);
   const creativeAssignment=assignments.find(a=>a.a.tipo==='lider_creativo'&&a.a.workItemId===c?.workItemId);
   assignedAt=iso(creativeAssignment?.a.asignadoEn); assignee=creativeAssignment?.name??null;
   waitingSince=waiting==='Autor'?iso(c?.fechaBriefAprobadoAutor?proposal?.fechaEnviadaAutor:c?.fechaBriefEnviadoAutor):waiting==='RRPP'?iso(proposal?.fechaEnviadaEspecialista):c?.fechaBriefAprobadoAutor?iso(proposal?.fechaAprobadaAutor??c.fechaBriefAprobadoAutor):assignedAt??requestedAt;
   if(c?.briefEnlace) delivery={receivedAt:iso(c.fechaBriefEnviadoEspecialista),url:c.briefEnlace,label:'Brief creativo'};
   if(c?.reunionRealizada&&c.briefEnlace&&!c.fechaBriefEnviadoAutor)action={kind:'brief_author',label:'Registrar envío del brief al Autor',targetId:c.id};
   if(proposal?.fechaAprobadaRrpp&&!proposal.fechaEnviadaAutor&&c?.fechaBriefAprobadoAutor){action={kind:'concept_author',label:'Registrar envío del concepto al Autor',targetId:proposal.id};if(proposal.enlace)delivery={receivedAt:iso(proposal.fechaEnviadaEspecialista),url:proposal.enlace,label:'Concepto aprobado por RRPP'};}
   instruction = process.motivoNoIniciado ?? 'Reunión, brief, concepto y recursos se conservan en el flujo creativo existente.';
   if(!c)action={kind:'creative_request',label:'Solicitar reunión creativa'};
  } else if (process.tipo === 'diseno') {
   // El orden de creación no debe ocultar la aprobación pendiente de una
   // muestra detrás de una cubierta o diagramación solicitada después.
   const d = (['muestra_diagramacion','cubierta_extendida','diagramacion'] as const)
    .map(type=>facts.designs.find(d=>d.tipo===type&&!d.cerradoEn)).find(d=>!!d);
   const missingDesign=(['muestra_diagramacion','cubierta_extendida','diagramacion'] as const).find(type=>!currentDesignVersion(facts,type));
   const v = d ? facts.versions.find(v=>v.v.disenoId===d.id)?.v : undefined;
   const creative = creativeReady(facts);
   const sampleApproved = !!currentDesignVersion(facts, 'muestra_diagramacion')?.aprobadaAutorEn;
   requirements = [req('title','Título y subtítulo definitivos',facts.p.tituloDefinitivo && facts.p.subtituloDefinitivo,'proyectos'),req('concept','Concepto aprobado, brief y recursos creativos',creative,'direcciones_creativas')];
   steps = [step('muestra','Preparar muestra y cubierta',requirements),step('diagramacion','Solicitar diagramación completa',[...requirements,req('correction','Tripa corregida entregada',facts.correction.some(c=>c.alcance==='tripa_completa'&&c.fechaEntrega),'correcciones'),req('sample','Muestra aprobada por Autor',sampleApproved,'diseno_versiones')])];
   if(d?.tipo==='diagramacion'||!d&&missingDesign==='diagramacion') requirements=steps[1]!.requirements;
   currentStep = !d ? 'Preparar muestra de diagramación / cubierta' : !d.externalProviderEmail ? 'Configurar proveedor externo' : !v || v.feedbackEn ? 'Esperar versión de Diseño' : v.enviadaAutorEn && !v.aprobadaAutorEn ? 'Esperar aprobación del Autor' : 'Coordinar la versión entregada';
   if(!d)currentStep=missingDesign==='cubierta_extendida'?'Solicitar cubierta extendida':missingDesign==='diagramacion'?'Solicitar diagramación completa':'Solicitar muestra de diagramación';
   waiting = d?.externalProviderEmail && (!v || v.feedbackEn) ? 'Diseño externo' : v?.enviadaAutorEn && !v.aprobadaAutorEn ? 'Autor' : null;
   complete = ['muestra_diagramacion','cubierta_extendida','diagramacion'].every(type=>{
    const design=facts.designs.find(d=>d.tipo===type),version=currentDesignVersion(facts,type); return design?.cerradoEn && version && !version.feedbackEn;
   });
   if(complete)currentStep='Diseño y diagramación completados';
   canAct = !complete && !waiting && requirements.every(r=>r.satisfied);
   instruction = 'Cada entregable conserva sus gates: la diagramación completa requiere corrección, evidencia de Edición y muestra aprobada. Diseño entrega en Drive.';
   requestedAt=iso(d?.solicitadoEn); assignee=d?.externalProviderName??null; dueAt=iso(d?.dueAt);
   waitingSince=waiting==='Autor'?iso(v?.enviadaAutorEn):requestedAt;
   if(waiting==='Autor')dueAt=iso(v?.feedbackAutorDueAt);
   if(v?.enlace)delivery={receivedAt:iso(v.entregadoEn),url:v.enlace,label:`Versión ${v.numero} de Diseño`};
   action={kind:'native',label:currentStep,targetId:d?.id,designType:missingDesign};
   if(!facts.designs.length||facts.works.some(w=>w.tipo==='diseno'&&w.businessKey?.startsWith('portal:'))){
    const handoff=designHandoffStage(facts),row=handoff.row;
    requirements=handoff.requirements.map((r,i)=>req('design-ready-'+i,r.label,r.satisfied,'Creativa / Corrección / Drive'));
    complete=['cubierta_extendida','diagramacion'].every(type=>!!facts.designs.find(d=>d.tipo===type)?.cerradoEn);
    waiting=row?.issuedAt&&!row.completedAt?'Diseñador externo':null;
    currentStep=complete?'Diseño y diagramación completados':row?.completedAt?'Revisar V0 Cubierta y V0 Tripa':row?.issuedAt?'Esperar entrega del diseñador':'Preparar los archivos y generar enlace para el diseñador';
    canAct=!complete&&!waiting&&handoff.ready;
    instruction='El Especialista sube muestra, tripa completa y sinopsis. El diseñador descarga estos archivos y la portada aprobada y entrega V0 Cubierta y V0 Tripa en PDF o Word.';
    steps=[step('material','Preparar archivos para Diseño',requirements),step('link','Compartir enlace con el diseñador',[req('link','Enlace de entrega generado',row?.issuedAt,'design_handoffs')]),step('v0','Recibir V0 Cubierta y V0 Tripa',[req('v0','El diseñador completó y envió ambas entregas',row?.completedAt,'design_handoffs')])];
    requestedAt=iso(row?.issuedAt);waitingSince=waiting?requestedAt:null;action={kind:'native',label:currentStep};
    if(row?.journey){
     const j=row.journey,approved=(['cover','sample'] as const).every(s=>j.reviews[s]?.at(-1)?.status==='approved'),latest=j.manuscriptVersions?.at(-1),q=latest?facts.quality.find(q=>q.id===latest.validationId):undefined;
     const validator=assignments.find(a=>a.a.tipo==='validador'&&a.a.workItemId===(q?.workItemId??j.validatorWorkId)),state=manuscriptJourneyState(j,q,!!validator);
     complete=state.complete;
     waiting=complete?null:!approved?'Diseñador / Autor':!j.specialistContinuedAt||!j.validatorRequestedAt?null:state.waitingFor;
     currentStep=complete?state.currentStep:!approved?j.startedAt?'Cubierta y muestra en revisión del Autor':'Esperar inicio del diseñador':!j.specialistContinuedAt?'Continuar después de la aprobación del Autor':!j.validatorRequestedAt?'Solicitar Validador':state.currentStep;
     canAct=!complete&&approved&&(!j.validatorRequestedAt||state.canRequestPackage);
     assignee=waiting==='Autor'?facts.authorName:waiting==='Validador'?validator?.name??null:waiting==='Jefatura'?null:facts.designContacts[0]?.name??null;
     waitingSince=waiting==='Autor'?iso(facts.approvals.find(r=>r.id===j.reviews.manuscript?.at(-1)?.approvalId)?.requestedAt):waiting==='Validador'?iso(q?.solicitadoEn):iso(q?.revisadoEn);
     dueAt=waiting==='Autor'?iso(facts.approvals.find(r=>r.id===j.reviews.manuscript?.at(-1)?.approvalId)?.dueAt):waiting==='Validador'?iso(q?.dueAt):null;
     instruction='El Validador prepara V0 con comentarios. Diseño aplica los ajustes y el Validador confirma antes de enviar al Autor. Si el Autor devuelve comentarios, pasan al Validador y después al diseñador; el Validador confirma la nueva versión y se reenvía al Autor. Tras su aprobación comienza la Revisión Final.';
     steps=[step('initial','Cubierta y muestra aprobadas por el Autor',[req('author-design','Ambos archivos aprobados',approved,'approval_requests')]),step('validator','Validar la tripa y obtener aprobación del Autor',[req('author-manuscript','Tripa aprobada por el Autor',j.authorApprovedVersionId,'approval_requests')]),step('final-review','Revisión Final',[req('final-review','Comentarios finales aplicados y confirmados',j.finalReviewApprovedAt,'ficha_calidad_fases')]),step('package','Solicitar y recibir paquete final',[req('final-package','Paquete final recibido',j.finalPackage,'design_handoffs')])];
     action={kind:'native',label:currentStep};
    }
    if(!row?.journey)assignee=facts.designContacts[0]?.name??assignee;
    const setup=!row||!!row.journey&&!row.issuedAt||!row.journey&&!row.completedAt&&!Object.keys(row.deliveries).length&&!facts.versions.length;
    if(setup){waiting=null;canAct=handoff.ready;currentStep=row?.designerId?'Preparar archivos y enviar por Slack':'Elegir diseñador';instruction='Elige al diseñador, prepara los archivos y envía su guía por Slack. Después verás el seguimiento del Autor y el diseñador.';steps=[step('designer','Elegir diseñador',[req('designer','Diseñador seleccionado',row?.designerId,'design_handoffs')]),step('material','Preparar archivos',[req('files','Muestra, tripa y sinopsis preparadas',(['sample','manuscript','synopsis'] as const).every(s=>row?.sources[s]),'design_handoffs')]),step('tracking','Autor y diseñador',[req('sent','Invitación preparada para Slack',row?.issuedAt,'design_handoffs')])];action={kind:'native',label:currentStep};}
   }
  } else if (['calidad','validacion_cubierta'].includes(process.tipo)) {
   const version=currentDesignVersion(facts,process.tipo==='calidad'?'diagramacion':'cubierta_extendida');
   const coverWork=version?facts.works.find(w=>w.tipo==='validacion_cubierta'&&w.businessKey===version.id):undefined;
   const round=process.tipo==='calidad'?facts.quality.find(q=>q.id===version?.calidadFaseId):coverWork?.observaciones?coverRound(coverWork):undefined;
   const validator=assignments.find(a=>a.a.tipo==='validador'&&a.a.workItemId===round?.workItemId);
   const requested=!round?undefined:round.aprobado?'Todos los comentarios aplicados':round.revisadoEn||version?.feedbackEn?'Esperando nueva versión de Diseño':round.iniciadoEn?'Validador revisando':validator?'Esperando revisión del Validador':round.validatorRequestedAt?'Esperando asignación de Jefatura':'Solicitar Validador';
   requirements = [req('version','Versión de Diseño disponible',round,'work_items / diseno_versiones'),req('validator','Validador asignado por Jefatura',validator,'project_assignments')];
   waiting = requested?.includes('nueva versión') ? 'Diseño externo' : requested?.includes('asignación') ? 'Jefatura' : requested?.includes('revisión') || requested?.includes('revisando') ? 'Validador' : null;
   complete = requested === 'Todos los comentarios aplicados';
   currentStep = requested ?? 'Recibir versión de Diseño';
   canAct = !!round && !waiting && !complete;
   if (process.tipo === 'calidad') {
    const d = facts.designs.find(d=>d.tipo==='diagramacion');
    const v = d ? facts.versions.find(x=>x.v.disenoId===d.id)?.v : undefined;
    const q = v ? facts.quality.find(q=>q.id===v.calidadFaseId) : undefined;
    if (q?.aprobado && q.numeroFase < 3 && v) {
     complete = false;
     waiting = v.enviadaAutorEn && !v.aprobadaAutorEn ? 'Autor' : null;
     canAct = !waiting;
     currentStep = v.aprobadaAutorEn ? 'Solicitar Revisión Final' : v.enviadaAutorEn ? 'Esperar aprobación del Autor' : 'Enviar versión validada al Autor';
    }
   }
   action = { kind: 'validation', label: actor.rol==='jefe_area' ? 'Asignar Validador' : complete ? 'Continuar coordinación con Autor' : 'Solicitar Validador' };
   if(process.tipo==='calidad'&&round?.aprobado&&!complete)action={kind:'native',label:currentStep,targetId:round.id};
   instruction = waiting ? `Esperando a ${waiting}. Los comentarios y nuevas versiones actualizan la guía; puedes elegir otro proceso.` : 'Solicita el Validador o continúa con el Autor y Revisión Final cuando la versión esté aprobada.';
   requestedAt=iso(round?.validatorRequestedAt); assignedAt=iso(validator?.a.asignadoEn); assignee=validator?.name??null;
   waitingSince=waiting==='Autor'?iso(version?.enviadaAutorEn):waiting==='Validador'?assignedAt:requestedAt;
   dueAt=waiting==='Autor'?iso(version?.feedbackAutorDueAt):iso(round?.dueAt);
   if(version)delivery={receivedAt:iso(version.entregadoEn),url:version.enlace,label:`Versión ${version.numero} para ${process.nombre}`};
  } else if (process.activacion) {
   requirements = [req('activation',process.activacion.gate.motivo,process.activacion.gate.desbloqueado,'gate de activación canónico')];
   const requestState = process.activacion.solicitud?.estado;
   const needsResponse = requestState === 'requiere_informacion';
   const pending = requestState === 'pendiente' || requestState === 'en_revision';
   waiting = pending || process.activacion.activo && !complete ? 'RRPP' : null;
   canAct = !waiting && !complete && process.activacion.gate.desbloqueado;
   currentStep = needsResponse ? 'Responder solicitud de RRPP' : waiting ? 'Esperando a RRPP' : process.nombre;
   requestedAt=process.activacion.solicitud?.requestedAt??null;
   waitingSince=requestedAt;assignee=process.activacion.operadoPor??null;
  } else {
   const live = process.trabajos.filter(w=>!['completado','cancelado'].includes(w.estado));
   waiting = live.length && process.ownerRole !== 'especialista' ? person : null;
   const liveAssignment=assignments.find(a=>live.some(w=>w.id===a.a.workItemId));
   assignedAt=iso(liveAssignment?.a.asignadoEn);assignee=liveAssignment?.name??null;
   waitingSince=assignedAt??iso(live[0]?.inicio);dueAt=iso(live[0]?.vence);
   requirements = process.motivoNoIniciado ? [req('native',process.motivoNoIniciado,!!process.trabajos.length,'proyección canónica del proceso')] : [];
   canAct = !waiting && !complete && process.ownerRole === 'especialista' && !!process.action;
   if(live.some(w=>w.estado==='bloqueado')) {
    waiting=null; canAct=false;
    requirements.push(req('block',live.find(w=>w.estado==='bloqueado')?.gate??'Resolver el bloqueo registrado en este proceso',false,'work_items.gate_bloqueante'));
   }
  }
  let tracking:GuidePath['editorialTracking'];
  const crudo=isCrudoChapter(facts.serviceCode,facts.traceability[0]?.ingresoServicioSubtipoCrudo);
  const tripa=isCrudoManuscript(facts.serviceCode,facts.traceability[0]?.ingresoServicioSubtipoCrudo);
  if(process.tipo==='edicion'&&facts.editorId&&(crudo||tripa||facts.serviceCode==='EF'&&(facts.approvals.some(r=>r.editorialReview)||facts.extraction.some(s=>!s.realizada||!s.videoUrl||!s.notasGeminiUrl)||facts.extraction.length>0&&!facts.chapters.length||facts.editorialAssets.length))){
   const raw=rawChapterScope(facts.chapters,facts.traceability[0]?.capitulosPactados);
   const numbers=crudo?raw.numbers:[...new Set([...facts.chapters.map(c=>c.numero),...facts.extraction.filter(s=>s.tipo!=='estructura').map(s=>s.numero)])].sort((a,b)=>a-b);
   tracking=editorialTracking({...(crudo?{mode:'crudo_chapter' as const,scopeConfirmed:raw.confirmed,rawChapters:facts.chapters.map(c=>({number:c.numero,received:!!c.crudoAutor,started:!!c.fechaInicioEditor}))}:{}),...(tripa?{mode:'crudo_manuscript' as const,rawManuscript:facts.p.crudoTripaAutor,preliminariesComplete:!!facts.p.crudoTripaAutor?.preliminariesIncluded||PRELIMINARY_SLOTS.every(slot=>(facts.authorPreliminarySlots??[]).includes(slot))}:{}),editorName:facts.participants.find(p=>p.id===facts.editorId)?.nombre??'Editor asignado',authorName:facts.authorName??'Autor',sessions:facts.extraction,numbers,assets:facts.editorialAssets,reviews:facts.approvals});
   requirements=[req('editor','Editor asignado por Jefatura de Edición',facts.editorId,'project_assignments'),...tracking.requirements.map((r,i)=>req('editorial-'+i,r.label,r.satisfied,'approval_requests / editorial_assets / reuniones_extraccion'))];
   complete=tracking.complete&&!!facts.editorId;waiting=complete?null:/Esperando.*(?:Autor|aprobación|elección)|Esperando entrega de capítulo/i.test(tracking.editorStatus)?'Autor':'Editor';canAct=false;
   currentStep=complete?'Edición completada':tracking.editorStatus;
   instruction=complete?'El Autor aprobó el título definitivo. Continúa con el siguiente proceso.':'El Editor y el Autor están trabajando en las entregas. Aquí puedes seguir su avance real.';
   action=null;
  }
  const unsafeHistory = process.tipo === 'preparacion_inicial' && downstream;
  if(process.tipo !== 'preparacion_inicial' && !completedPreparation && !downstream && !(process.tipo==='edicion' && puedeSolicitarEditorEnPreparacion)) {
   requirements.unshift(req('preparation','Completar Preparación inicial',false,'preparaciones_proyecto / project_drive_workspaces'));
   canAct=false; waiting=null;
  }
  if(!specialist){requirements.unshift(req('specialist','Asignar Especialista antes de activar procesos',false,'project_assignments / proyectos'));canAct=false;waiting=null;}
  if (complete) { waiting = null; canAct = false; }
  if(!complete&&!dueAt){const current=process.trabajos.find(w=>!['completado','cancelado'].includes(w.estado));dueAt=iso(current?.vence);}
  if(!complete && !waiting && !canAct && requirements.every(r=>r.satisfied)) requirements.push(req('operation',process.motivoNoIniciado ?? 'Este proceso no tiene una operación pendiente para el Especialista',false,'proceso canónico'));
  if (!steps.length) steps = [step(process.tipo,currentStep,requirements)];
  const state = complete ? 'Completado' : waiting ? 'Esperando tercero' : !canAct && requirements.some(r=>!r.satisfied) ? 'Bloqueado' : process.trabajos.length ? 'En curso' : 'Disponible';
  paths.push({designHandoff:process.tipo==='diseno'&&(!facts.designs.length||facts.works.some(w=>w.tipo==='diseno'&&w.businessKey?.startsWith('portal:'))),correctionExternal:process.tipo==='correccion'&&((facts.externalCorrections?.length??0)>0||!facts.correction.length),id: process.tipo, label: process.nombre, state, currentStep, instruction, responsible: waiting ?? (canAct ? 'Especialista' : person), waitingFor: waiting, requirements, steps,editorialTracking:tracking,
   requestedAt, assignedAt, assignee, waitingSince:waiting?waitingSince:null, dueAt:complete?null:dueAt, delivery,
   blockingReasons:state==='Bloqueado'?requirements.filter(r=>!r.satisfied).map(r=>r.label):[],
   canContinue: requirements.every(r=>r.satisfied) && !waiting && editable && !unsafeHistory && (canAct || complete),
   requiresAction: canAct && !unsafeHistory,
   canOperate: canAct && editable && !unsafeHistory, action: editable && canAct ? action : null,
   historicalReadOnly: unsafeHistory || !editable || complete && process.tipo !== 'preparacion_inicial',
   editWarning: unsafeHistory ? 'Este cambio puede afectar procesos posteriores. Los datos sensibles quedan de solo lectura porque no existe invalidación automática segura.' : null });
 }
 for(const path of paths) {
  if(path.id==='edicion')path.chapters=chapterProgress(editorial);
  path.progress=pathProgress(path,p);
 }
 const preparationPath=paths.find(path=>path.id==='preparacion_inicial');
 if(preparationPath)paths.splice(paths.indexOf(preparationPath),1,preparationWelcome(preparationPath,p,editable,downstream),...preparationPaths(preparationPath,p,editable,downstream));
 // Main production line follows editorial progress, never the viewer's action queue.
 const active = !specialist?undefined:paths.find(p=>(p.id==='preparacion_inicial'||p.preparationTask)&&p.state!=='Completado'&&p.state!=='Bloqueado'&&!downstream) ?? paths.find(p=>p.id!=='preparacion_inicial'&&!p.preparationTask&&p.state!=='Completado');
 const supervisionActions:ProjectGuide['supervisionActions']=!['culminado','retirado'].includes(facts.p.estado)?[
  ...(!specialist&&facts.p.notificadoJefatura?[{id:id+':specialist',processId:null,label:'Asignar Especialista para comenzar la gestión',href:'/?vista=asignaciones&proyecto='+id,kind:'assignment' as const}]:[]),
  ...paths.filter(p=>p.waitingFor==='Jefatura'&&['calidad','validacion_cubierta'].includes(p.id)).map(p=>({id:id+':'+p.id,processId:p.id,label:'Asignar Validador · '+p.label,href:'/proyectos/'+id+'?proceso='+p.id,kind:'assignment' as const})),
  ...facts.decisions.filter(d=>['pendiente','en_revision'].includes(d.status)).map(d=>({id:d.id,processId:d.originCorreccionId?'correccion':'calidad',label:d.subject,href:'/?vista=decisiones&decision='+d.id,kind:'decision' as const})),
 ]:[];
 const planning=projectPlanning(facts,(known.now??new Date()).toISOString(),known.policies??policiesFromRows(facts.policyVersions));
 for(const path of paths){
  path.timingActivityId=stageTimingId(path,planning);
  const clock=planning.activities.filter(a=>a.processId===path.id&&!['completed','future'].includes(a.state)).sort((a,b)=>Number(b.responsibleActor===path.waitingFor)-Number(a.responsibleActor===path.waitingFor)||Number(b.isLate)-Number(a.isLate))[0];
  if(clock?.dueAt&&path.state!=='Completado')path.dueAt=clock.dueAt;
 }
 return { paths, finalPackage, supervisionActions, planning,
  priorityAction:paths.find(p=>p.canOperate&&p.requiresAction)?.id??null, requiresUserAction:paths.some(p=>p.canOperate&&p.requiresAction),
  waitingOn:paths.filter(p=>p.waitingFor).map(p=>({processId:p.id,actor:p.waitingFor!})),
  availableProcesses:paths.filter(p=>p.requiresAction).map(p=>p.id), blockedProcesses:paths.filter(p=>p.state==='Bloqueado').map(p=>p.id),
  activeProcesses:paths.filter(p=>['En curso','Esperando tercero'].includes(p.state)).map(p=>p.id),
  nextMilestones:paths.filter(p=>p.state!=='Completado'&&p.state!=='Bloqueado').map(p=>({processId:p.id,label:p.waitingFor?'Recibir respuesta de '+p.waitingFor:p.currentStep,dueAt:p.dueAt})),
  currentPath: active?.id ?? null, position: !specialist?'Esperando asignaci\u00f3n de Especialista':active?.currentStep ?? 'Procesos editoriales completados', nextMilestone: finalPackage.canPrepare ? finalPackage.prepared ? finalPackage.financialSatisfied ? 'Liberar Paquete Final' : 'Confirmar solvencia administrativa para liberar Paquete Final' : 'Preparar Paquete Final' : active?.waitingFor ? `Recibir respuesta de ${active.waitingFor}` : active?.currentStep ?? 'Consultar expediente', mode: actor.rol==='especialista' ? 'operate' : 'supervise', editable };
}
