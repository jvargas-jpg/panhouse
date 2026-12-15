import type { GuideChapterProgress, GuidePath, GuideProgress } from '../../shared/projectGuide.js';
import type { EditorialIntervention } from '../../shared/editorialChief.js';
import type { ProjectCommandCenter } from '../../shared/projectCommandCenter.js';

export function chapterProgress(items: EditorialIntervention[]): GuideChapterProgress[] {
 return items.filter(i=>i.chapter!==null).map((i):GuideChapterProgress=>{
  const chapter=i.chapter!;
  const base={chapter};
  switch(i.state) {
   case 'Esperando autor': return {...base,label:`Editor envió el capítulo ${chapter} al Autor`,detail:'Esperando feedback del Autor',tone:'waiting'};
   case 'Esperando Especialista': return {...base,label:`Editor entregó el capítulo ${chapter}`,detail:'Pendiente de envío al Autor para revisión',tone:'info'};
   case 'Requiere ajustes': return {...base,label:`Autor devolvió el capítulo ${chapter} con feedback`,detail:'Esperando ajustes del Editor',tone:'waiting'};
   case 'Completadas': return {...base,label:`Capítulo ${chapter} revisado`,detail:'Revisión completada',tone:'success'};
   case 'Bloqueadas': return {...base,label:`Capítulo ${chapter} bloqueado`,detail:i.block??'Requiere resolver el bloqueo',tone:'danger'};
   case 'En pausa': return {...base,label:`Capítulo ${chapter} en pausa`,detail:'El proyecto está en pausa',tone:'neutral'};
   default: return {...base,label:`Editor trabajando en el capítulo ${chapter}`,detail:i.state==='Pendiente'?'Pendiente de iniciar por el Editor':'Edición en curso',tone:'info'};
  }
 }).sort((a,b)=>a.chapter-b.chapter);
}

export function pathProgress(path: GuidePath, preparation: ProjectCommandCenter['preparacion']): GuideProgress {
 if(path.state==='Completado')return {label:path.id==='preparacion_inicial'?'Preparación completada':`${path.label} completado`,detail:'Este proceso ya está completado',tone:'success'};
 if(path.id==='preparacion_inicial') {
  const current=path.steps.find(s=>!s.completed);
  const ws=preparation.workspace;
  const started=!!(preparation.recibidoEn||preparation.primerContactoEn||preparation.minutaUrl||preparation.cronogramaUrl||path.requestedAt||path.steps.some(s=>s.completed)||ws&&ws.status!=='NOT_CONFIGURED');
  if(!started)return {label:'Bienvenida',detail:'Todo listo para comenzar la preparación del proyecto',tone:'success'};
  if(current?.id==='editor_extraccion')return {label:path.waitingFor?'Esperando Editor':path.currentStep,detail:path.waitingFor?'Solicitud enviada · Jefatura de Edición debe asignar un Editor':path.instruction,tone:path.waitingFor?'waiting':'info'};
  if(!ws||ws.status!=='READY'||ws.contextChanged)return {label:ws?.status==='ERROR'?'Revisar creación de carpetas':'Crear carpetas',detail:ws?.status==='PENDING'||ws?.status==='PROVISIONING'?'Se están preparando las carpetas del proyecto':'Preparar el espacio documental del proyecto',tone:ws?.status==='ERROR'?'danger':'info'};
  return {label:current?.label??path.currentStep,detail:path.instruction,tone:'info'};
 }
 if(path.id==='edicion') {
  if(path.editorialTracking?.mode?.startsWith('crudo_'))return {label:path.currentStep,detail:path.editorialTracking.authorStatus,tone:path.waitingFor?'waiting':'info'};
  if(path.state==='Bloqueado')return {label:path.currentStep,detail:path.blockingReasons.join(' · '),tone:'neutral'};
  if(path.chapters?.length) {
   const pending=path.chapters.filter(c=>c.tone!=='success');
   if(pending.length===1)return pending[0]!;
   if(pending.length>1)return {label:`${pending.length} capítulos en seguimiento`,detail:'Consulta las entregas y el siguiente paso de cada capítulo',tone:'info'};
  }
  if(path.assignee||path.requirements.some(r=>r.id==='editor'&&r.satisfied))return {label:'Editor asignado',detail:path.assignee?`${path.assignee} · ${path.currentStep}`:path.currentStep,tone:'success'};
  if(path.waitingFor)return {label:'Esperando Editor',detail:'Solicitud enviada · Jefatura de Edición debe asignar un Editor',tone:'waiting'};
 }
 return {label:path.currentStep,detail:path.waitingFor?`Esperando a ${path.waitingFor}`:path.state==='Bloqueado'?path.blockingReasons.join(' · '):path.instruction,tone:path.waitingFor?'waiting':path.state==='Bloqueado'?'neutral':'info'};
}
