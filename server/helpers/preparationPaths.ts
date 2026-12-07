import type { GuidePath } from '../../shared/projectGuide.js';
import type { PreparacionProyecto } from '../../shared/operacionEspecialista.js';

/** La bienvenida termina con las carpetas; las otras tareas tienen su propio estado. */
export function preparationWelcome(parent:GuidePath,p:PreparacionProyecto,editable:boolean,downstream:boolean):GuidePath {
 const received=!!(p.recibidoEn||p.primerContactoEn);
 const folders=p.workspace?.status==='READY'&&!p.workspace.contextChanged;
 const complete=received&&folders;
 const requirements=[
  {id:'welcome',label:'Bienvenida iniciada',satisfied:received,source:'preparaciones_proyecto.recibido_en'},
  {id:'workspace',label:'Carpetas del proyecto creadas',satisfied:!!folders,source:'project_drive_workspaces'},
 ];
 const currentStep=complete?'Carpetas creadas':received?'Crear carpetas':'Bienvenida';
 const canOperate=editable&&!downstream&&!complete;
 return {...parent,label:'Bienvenida',state:complete?'Completado':received?'En curso':'Disponible',currentStep,
  instruction:complete?'Bienvenida completada y carpetas listas. Continúa con el siguiente proceso.':'Comienza la bienvenida y crea las carpetas del proyecto.',
  requirements,steps:requirements.map(r=>({id:r.id,label:r.id==='welcome'?'Bienvenida':'Carpetas',completed:r.satisfied,requirements:[r]})),
  waitingFor:null,waitingSince:null,requestedAt:null,assignedAt:null,assignee:null,dueAt:null,delivery:null,
  responsible:'Especialista',blockingReasons:[],requiresAction:!complete&&!downstream,canOperate,
  canContinue:complete&&editable&&!downstream,action:canOperate?{kind:'native',label:currentStep}:null,
  historicalReadOnly:downstream||!editable,
  progress:{label:currentStep,detail:complete?'Bienvenida completada y carpetas listas':received?'Preparar el espacio documental del proyecto':'Todo listo para comenzar la preparación del proyecto',tone:complete||!received?'success':p.workspace?.status==='ERROR'?'danger':'info'},
 };
}

/** Independent read projections over existing preparation fields; saving one never completes another. */
export function preparationPaths(parent:GuidePath,p:PreparacionProyecto,editable:boolean,downstream:boolean):GuidePath[] {
 const documents=parent.steps.find(s=>s.id==='documentos')?.requirements??[];
 const extractionStep=parent.steps.find(s=>s.id==='reuniones_extraccion');
 const definitions=[
  {id:'primer_contacto',label:'Primer contacto',task:'contact' as const,requirements:parent.steps.find(s=>s.id==='contacto')?.requirements??[],instruction:'Contacta al Autor y registra el primer contacto. Este proceso tiene su propio plazo de 24 horas.'},
  {id:'organizar_documentos',label:'Archivos iniciales del proyecto',task:'documents' as const,requirements:documents,instruction:'Importa desde Drive o sube los siete archivos iniciales a la raíz de la carpeta del proyecto.'},
  // Subir el documento de cronograma de entrevistas (arriba) y programar las
  // fechas reales de cada sesión (aquí) son dos tareas distintas con su
  // propio ritmo — nunca se exigen en la misma pantalla.
  ...(extractionStep?[{id:'programar_extraccion',label:'Cronograma de extracciones',task:'extraction_schedule' as const,requirements:extractionStep.requirements,instruction:'Programa las sesiones de extracción según la disponibilidad que te dio el Autor.'}]:[]),
 ];
 return definitions.map(d=>{
  const complete=d.requirements.length>0&&d.requirements.every(r=>r.satisfied);
  const completedLabel=d.task==='contact'?'Primer contacto realizado':d.task==='extraction_schedule'?'Sesiones de extracción programadas':'Archivos iniciales guardados';
  const protectedByDownstream=downstream&&d.task!=='extraction_schedule';
  const canAct=!complete&&!protectedByDownstream;
  // Cumplir el mínimo de sesiones permite avanzar, pero no cierra la agenda.
  // La reprogramación sigue disponible durante el proyecto, incluso con Editor.
  const canManage=d.task==='extraction_schedule'?editable:canAct&&editable;
  const state=complete?'Completado':protectedByDownstream?'Bloqueado':d.requirements.some(r=>r.satisfied)?'En curso':'Disponible';
  return {...parent,id:d.id,label:d.label,preparationTask:d.task,state,currentStep:complete?completedLabel:d.label,instruction:d.instruction,
   requirements:d.requirements,steps:d.requirements.map(r=>({id:r.id,label:r.label,completed:r.satisfied,requirements:[r]})),
   responsible:'Especialista',waitingFor:null,waitingSince:null,requestedAt:null,assignedAt:null,assignee:null,delivery:null,
   dueAt:d.task==='contact'&&!complete?p.primerContactoDueAt:null,
   canContinue:false,canOperate:canManage,requiresAction:canAct,action:canManage?{kind:'native',label:d.label}:null,
   historicalReadOnly:d.task==='extraction_schedule'?!editable:downstream||!editable||complete,blockingReasons:state==='Bloqueado'?[parent.editWarning??'La preparación registrada está protegida por procesos posteriores']:[],
   progress:{label:complete?completedLabel:d.label,detail:complete?'Requisitos completados':d.instruction,tone:complete?'success':downstream?'neutral':'info'},
  };
 });
}
