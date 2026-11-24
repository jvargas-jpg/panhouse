import type { GuidePath } from '../../shared/projectGuide.js';
import type { PreparacionProyecto } from '../../shared/operacionEspecialista.js';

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
