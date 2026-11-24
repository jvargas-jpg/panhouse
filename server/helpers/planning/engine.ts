import type { PlanningActivity, ProjectPlanning, TimingRule } from '../../../shared/projectPlanning.js';
import { advanceDays, caracasDay, civilDayDifference, effectiveDays, hasOpenPause, instant, type PlanningPause } from './calendar.js';

export interface ActivityInput {
 id:string; rule:TimingRule|null; processId:string; label:string; dependencies:string[];
 workItemId?:string|null; startedAt?:string|null; completedAt?:string|null; completed?:boolean;
 notBefore?:string|null; actorId?:string|null; blockedReason?:string|null; waiting?:boolean;
 precision?:'instant'|'day'|'unknown'; absoluteDueAt?:string|null; required?:boolean; actorLabel?:string;
}
export interface PlanInput {
 activities:ActivityInput[]; targetDate:string|null; projectStartedAt:string|null;
 projectCompletedAt?:string|null; pauses:PlanningPause[]; asOf:string;
 referenceBudget?:number|null; scopeConfirmed?:boolean; issues?:string[];
}
const round=(n:number)=>Math.round(n*1000)/1000;
const count=(n:number)=>new Intl.NumberFormat('es-VE',{maximumFractionDigits:1}).format(Math.abs(n));
const singular=(n:number)=>Math.round(Math.abs(n)*10)/10===1;
const days=(n:number)=>`${count(n)} día${singular(n)?'':'s'}`;
export function timingMessage(a:Pick<PlanningActivity,'state'|'activityGap'|'remainingDays'|'blockedReason'>):string {
 if(a.state==='completed')return a.activityGap===null?'GAP histórico no disponible':a.activityGap>0?`Finalizada con ${days(a.activityGap)} de retraso`:a.activityGap<0?`Finalizada ${days(a.activityGap)} antes del plazo`:'Finalizada en plazo';
 if(a.blockedReason)return a.blockedReason;
 if(a.state==='future')return 'El reloj comienza al habilitarse esta actividad';
 if(a.activityGap===null)return 'Inicio real no registrado';
 if(a.activityGap>0)return `${days(a.activityGap)} de retraso`;
 if(a.remainingDays===0)return 'Vence hoy';
 return `Queda${singular(a.remainingDays??0)?'':'n'} ${days(a.remainingDays??0)}`;
}
/** Deterministic CPM over canonical activity instances. Parallel branches combine with max, never sum. */
export function calculateProjectPlanning(input:PlanInput):ProjectPlanning {
 const now=instant(input.asOf),byId=new Map(input.activities.map(a=>[a.id,a]));
 if(byId.size!==input.activities.length)throw Error('Identificadores temporales duplicados');
 const issues=[...(input.issues??[])],resolved=new Map<string,PlanningActivity>(),visiting=new Set<string>();
 const criticalPredecessor=new Map<string,string|null>();
 const visit=(id:string):PlanningActivity=>{
  const existing=resolved.get(id);if(existing)return existing;
  if(visiting.has(id))throw Error('Ciclo en dependencias temporales: '+id);
  const item=byId.get(id);if(!item)throw Error('Dependencia temporal inexistente: '+id);
  visiting.add(id);const deps=item.dependencies.map(visit),allDone=deps.every(d=>d.state==='completed');
  const rule=item.rule,done=!!(item.completed||item.completedAt);
  let started=item.startedAt??null;
  // Readiness can provide a start only when every prerequisite has an evidenced closure.
  if(!started&&!done&&allDone&&!item.blockedReason&&deps.length&&deps.every(d=>!!d.completedAt)){
   started=new Date(Math.max(...deps.map(d=>instant(d.completedAt!)),item.notBefore?instant(item.notBefore):0)).toISOString();
  }
  if(started&&instant(started)>now)started=null;
  const ended=item.completedAt??null;
  const elapsed=started&&rule&&(!done||ended)?round(effectiveDays(started,ended??input.asOf,rule.calendar,input.pauses)):null;
  const gap=elapsed!==null&&rule?round(elapsed-rule.duration):null;
  if(!done&&gap!==null&&gap>0)issues.push('Las actividades vencidas se proyectan con el mejor caso: entrega desde hoy; falta confirmar trabajo restante si requieren más tiempo');
  const remaining=done?0:elapsed!==null&&rule?Math.max(0,round(rule.duration-elapsed)):null;
  const clockPauses=done&&ended?input.pauses.filter(p=>instant(p.start)<instant(ended)).map(p=>({...p,end:!p.end||instant(p.end)>instant(ended)?ended:p.end})):input.pauses;
  const due=started&&rule?item.absoluteDueAt??advanceDays(started,rule.duration,rule.calendar,clockPauses,ended??input.asOf):null;
  const state=done?'completed':(!allDone||item.blockedReason)&&!started?'future':started?item.waiting||rule?.actor==='Autor'?'waiting':'in_progress':'available';
  const latest=deps.filter(d=>d.projectedCompletionAt).sort((a,b)=>instant(b.projectedCompletionAt!)-instant(a.projectedCompletionAt!)||a.id.localeCompare(b.id))[0];
  criticalPredecessor.set(id,latest?.id??null);
  const dependencyUnknown=deps.some(d=>!d.projectedCompletionAt);
  const readyBlocked=!!item.blockedReason&&allDone&&!done;
  let projectedStart:string|null=null,projectedEnd:string|null=null;
  if(done)projectedEnd=ended;
  else if(rule&&!dependencyUnknown&&!readyBlocked){
   projectedStart=new Date(Math.max(now,latest?.projectedCompletionAt?instant(latest.projectedCompletionAt):now,item.notBefore?instant(item.notBefore):0)).toISOString();
   projectedEnd=started&&due
    ?latest?.projectedCompletionAt&&instant(latest.projectedCompletionAt)>now
      ?advanceDays(projectedStart,remaining??rule.duration,rule.calendar,input.pauses,input.asOf)
      :new Date(Math.max(now,instant(due))).toISOString()
    :advanceDays(projectedStart,rule.duration,rule.calendar,input.pauses,input.asOf);
  }
  // A completed legacy milestone can release future forecasts without inventing its historical time.
  if(done&&!ended){projectedEnd=input.asOf;issues.push(`${item.label}: cierre histórico sin fecha verificable`);}
  if(!rule)issues.push(`${item.label}: duración sin configurar`);
  if(rule?.provisional)issues.push(rule.provisional);
  const a:PlanningActivity={id,processId:item.processId,label:item.label,workItemId:item.workItemId??null,state,
   plannedDuration:rule?.duration??null,calendarType:rule?.calendar??null,plannedWeight:rule?.weight??0,
   startedAt:started,dueAt:due,completedAt:ended,precision:item.precision??(started?'instant':'unknown'),
   effectiveElapsed:elapsed,remainingDays:remaining,activityGap:gap,responsibleActor:item.actorLabel??rule?.actor??'Responsable pendiente',responsibleActorId:item.actorId??null,
   isLate:gap!==null&&gap>0,riskLevel:gap===null?'unknown':gap>0?'late':'normal',dependencies:[...item.dependencies],unlocks:[],
   projectedStartAt:projectedStart,projectedCompletionAt:projectedEnd,critical:false,blockedReason:item.blockedReason??null,
   message:'',plannedLabel:rule?rule.code==='first_contact'?`${count(rule.duration*24)} horas`:`${days(rule.duration)}${rule.calendar==='BUSINESS_DAYS'?' hábiles':' de calendario'}`:'Plazo sin configurar',
   elapsedLabel:elapsed!==null&&rule?`Día ${count(elapsed)} de ${count(rule.duration)}`:null,source:rule?.source??'Sin fuente configurada',provisional:rule?.provisional??null};
  a.message=timingMessage(a);resolved.set(id,a);visiting.delete(id);return a;
 };
 for(const item of input.activities)visit(item.id);
 const activities=input.activities.map(a=>resolved.get(a.id)!);
 for(const a of activities)for(const dep of a.dependencies)resolved.get(dep)!.unlocks.push(a.id);
 const required=activities.filter(a=>byId.get(a.id)?.required!==false);
 const unresolved=required.some(a=>!a.projectedCompletionAt);
 const last=[...required].filter(a=>!!a.projectedCompletionAt).sort((a,b)=>instant(b.projectedCompletionAt!)-instant(a.projectedCompletionAt!)||a.id.localeCompare(b.id))[0];
 const criticalPath:string[]=[];
 for(let cursor=last?.id;cursor;cursor=criticalPredecessor.get(cursor)??undefined)criticalPath.unshift(cursor);
 for(const a of activities)a.critical=criticalPath.includes(a.id);
 const paused=hasOpenPause(input.pauses,input.asOf);
 const earliest=input.projectCompletedAt??(!unresolved?last?.projectedCompletionAt??null:null);
 const unknownReturn=input.pauses.some(p=>!p.end&&instant(p.start)<=now);
 const projected=unknownReturn&&!input.projectCompletedAt?null:earliest;
 const generalGap=projected&&input.targetDate?civilDayDifference(projected,input.targetDate):null;
 const total=required.reduce((s,a)=>s+a.plannedWeight,0),completedWeight=required.filter(a=>a.state==='completed').reduce((s,a)=>s+a.plannedWeight,0);
 const progress=total>0&&!required.some(a=>a.plannedDuration===null)?Math.round(completedWeight/total*1000)/10:null;
 const effective=input.projectStartedAt?round(effectiveDays(input.projectStartedAt,input.projectCompletedAt??input.asOf,'CALENDAR_DAYS',input.pauses)):null;
 const horizon=input.projectStartedAt&&input.targetDate?effectiveDays(input.projectStartedAt,input.targetDate,'CALENDAR_DAYS'):null;
 const consumed=effective!==null&&horizon&&horizon>0?round(effective/horizon*100):null;
 const blocker=required.find(a=>a.blockedReason&&a.state!=='completed'&&a.state!=='future')??required.find(a=>!a.projectedCompletionAt&&a.state==='waiting')??required.find(a=>!a.projectedCompletionAt&&a.state!=='completed');
 if(unknownReturn)issues.push('Pausa vigente sin fecha de reanudación confirmada: la fecha final no se puede prometer');
 const risk=generalGap===null?'unknown':generalGap>0?'late':generalGap===0?'risk':'normal';
 for(const a of activities)if(!a.isLate&&a.critical&&a.state!=='completed'&&risk!=='normal'&&risk!=='unknown')a.riskLevel='risk';
 const delayByActor=new Map<string,number>();
 for(const a of activities)if(a.activityGap!==null&&a.activityGap>0)delayByActor.set(a.responsibleActor,round((delayByActor.get(a.responsibleActor)??0)+a.activityGap));
 const impacts=activities.filter(a=>a.state!=='completed'&&a.isLate).map(a=>({activityId:a.id,label:a.label,days:a.activityGap!,actor:a.responsibleActor,critical:a.critical})).sort((a,b)=>Number(b.critical)-Number(a.critical)||b.days-a.days||a.activityId.localeCompare(b.activityId));
 return {asOf:input.asOf,operationalProgress:progress,completedWeight:round(completedWeight),totalWeight:round(total),referenceBudget:input.referenceBudget??null,scopeConfirmed:input.scopeConfirmed??false,
  targetDate:input.targetDate,projectedCompletionDate:projected?caracasDay(projected):null,earliestCompletionDate:earliest?caracasDay(earliest):null,generalGap,
  gapMessage:generalGap===null?paused?'Proyecto en pausa · proyección pendiente de retoma':blocker?.blockedReason??'Proyección incompleta: revisa las evidencias y los plazos pendientes':generalGap>0?`${days(generalGap)} de retraso proyectado`:generalGap<0?`${days(generalGap)} de margen`:'En fecha',
  riskLevel:risk,timeConsumed:consumed,effectiveProjectDays:effective,paused,criticalPath,criticalBlocker:blocker?.id??null,impacts,
  delayByActor:[...delayByActor].map(([actor,days])=>({actor,days})),activities,issues:[...new Set(issues)],
  trend:consumed!==null&&progress!==null&&consumed>progress?'El proyecto está avanzando por debajo del ritmo planificado.':null};
}
