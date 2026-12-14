import type { PlanningActivity, ProjectPlanning as Planning } from '../../../shared/projectPlanning';
import './projectPlanning.css';

export function ProjectPlanningSummary({planning:p,compact=false}:{planning:Planning;compact?:boolean}){
 const tone=p.generalGap===null?'neutral':p.generalGap>0?'late':'normal';
 return <section className={'planning-summary planning-'+tone+(compact?' planning-compact':'')} aria-label="Planificación del proyecto">
  <div className="planning-general"><span className="planning-dot" aria-hidden="true"/><span>GAP general</span><strong title={p.generalGap===null?p.gapMessage:undefined}>{p.generalGap===null?p.paused?'En pausa':'Por calcular':p.gapMessage}</strong></div>
  {p.serviceDurationDays!=null&&<span className="planning-service">{p.serviceLabel??'Servicio'} · Plazo del servicio: <strong>{p.serviceDurationDays} días</strong></span>}
 </section>;
}

/** Only presents the backend's chosen segment; no deadline arithmetic in React. */
export function StageTiming({activity:a,compact=false}:{activity:PlanningActivity|null;compact?:boolean}){
 if(!a)return null;
 const tone=a.activityGap===null?'neutral':a.isLate?'late':'normal';
 let message=a.message;
 if(a.activityGap===null){
  if(a.state==='completed')message='Finalizada · sin tiempo registrado';
  else if(a.state==='future'||!a.startedAt)message='Pendiente de inicio';
 }
 if(compact)return <details className={'stage-timing-inline stage-timing-inline-'+tone} aria-label="Tiempo de la etapa"><summary><span className="planning-dot" aria-hidden="true"/>{message}<span className="timing-disclosure" aria-hidden="true">⌄</span></summary><div><strong>{a.label}</strong>{a.plannedDuration!=null&&<span>Plazo: {a.plannedLabel}</span>}{a.elapsedLabel&&<span>{a.elapsedLabel}</span>}</div></details>;
 return <div className={'stage-timing stage-timing-'+tone} role="status" aria-label="Tiempo de la etapa">
  <span className="stage-timing-mark" aria-hidden="true">{tone==='late'?'!':tone==='normal'?'✓':'◷'}</span>
  <div><span className="stage-timing-label">{a?.label??'Tiempo de esta etapa'}</span><strong>{message}</strong></div>
  {a?.plannedDuration!=null&&<div className="stage-timing-budget"><span>Plazo: {a.plannedLabel}</span>{a.elapsedLabel&&<span>{a.elapsedLabel}</span>}</div>}
 </div>;
}
