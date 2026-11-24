import { describe,expect,it } from 'vitest';
import { advanceDays,effectiveDays,caracasDay } from '../server/helpers/planning/calendar.js';
import { calculateProjectPlanning,type ActivityInput,type PlanInput } from '../server/helpers/planning/engine.js';
import { ruleFor,serviceRules,REFERENCE_MODELS } from '../server/helpers/planning/configuration.js';
import { calcularDuracionEfectivaMs } from '../server/helpers/performance.js';
import { stageTimingId } from '../server/helpers/planning/stageTiming.js';

const now='2026-11-23T04:00:00.000Z';
const activity=(id:string,duration:number,deps:string[]=[],data:Partial<ActivityInput>={}):ActivityInput=>({id,processId:id,label:id,rule:{...ruleFor('chapter_apply'),code:id,duration,weight:duration},dependencies:deps,...data});
const plan=(activities:ActivityInput[],data:Partial<PlanInput>={})=>calculateProjectPlanning({activities,asOf:now,pauses:[],targetDate:'2026-12-01',projectStartedAt:'2026-11-02',...data});
describe('Motor temporal central · reloj explícito',()=>{
 it('la etapa de contacto usa su propio reloj y Edición muestra el segmento del actor que debe responder',()=>{
  const p=plan([
   activity('contact',1,[],{processId:'primer_contacto',startedAt:'2026-11-20'}),
   activity('edit',3,[],{processId:'edicion',startedAt:'2026-11-20'}),
   activity('feedback',3,[],{processId:'edicion',rule:ruleFor('chapter_feedback'),startedAt:'2026-11-19',waiting:true}),
  ]);
  expect(stageTimingId({id:'primer_contacto',state:'En curso',waitingFor:null},p)).toBe('contact');
  expect(stageTimingId({id:'edicion',state:'Esperando tercero',waitingFor:'Autor'},p)).toBe('feedback');
  expect(stageTimingId({id:'organizar_documentos',state:'Disponible',waitingFor:null},p)).toBeNull();
 });
 it('distingue calendario hábil y continuo al cruzar un fin de semana',()=>{
  expect(caracasDay(advanceDays('2026-11-06',3,'BUSINESS_DAYS'))).toBe('2026-11-11');
  expect(caracasDay(advanceDays('2026-11-06',5,'CALENDAR_DAYS'))).toBe('2026-11-11');
  expect(effectiveDays('2026-11-06','2026-11-09','BUSINESS_DAYS')).toBe(1);
  expect(effectiveDays('2026-11-06','2026-11-09','CALENDAR_DAYS')).toBe(3);
 });
 it.each([['2026-11-04',-1],['2026-11-05',0],['2026-11-09',2]])('congela capítulo EF finalizado %s con desviación %s',(completedAt,gap)=>{
  const a=activity('edit',3,[],{rule:ruleFor('chapter_edit'),startedAt:'2026-11-02',completedAt});
  expect(plan([a]).activities[0]!.activityGap).toBe(gap);
  expect(plan([a],{asOf:'2027-02-01T04:00:00Z'}).activities[0]!.activityGap).toBe(gap);
 });
 it('QA principal: Editor +2, Autor +3 y aplicación en plazo conservan tres segmentos',()=>{
  const p=plan([
   activity('edit',3,[],{rule:ruleFor('chapter_edit'),startedAt:'2026-11-02',completedAt:'2026-11-09'}),
   activity('feedback',3,['edit'],{rule:ruleFor('chapter_feedback'),startedAt:'2026-11-09',completedAt:'2026-11-15'}),
   activity('apply',1,['feedback'],{startedAt:'2026-11-15',completedAt:'2026-11-16'}),
   activity('chapter2',3,['apply'],{rule:ruleFor('chapter_edit'),startedAt:'2026-11-16'}),
   activity('creative',2,['apply'],{startedAt:'2026-11-16'}),
   activity('design',5,['chapter2','creative']),
  ]);
  expect(p.activities.slice(0,3).map(a=>a.activityGap)).toEqual([2,3,0]);
  expect(p.activities[1]!.responsibleActor).toBe('Autor');
  expect(p.activities[2]!.responsibleActor).toBe('Editor');
  expect(p.projectedCompletionDate).toBe('2026-11-28');
  expect(p.generalGap).toBe(-3);
  expect(p.delayByActor.find(a=>a.actor==='Autor')?.days).toBe(3);
 });
 it('Corrección +3 y Creativa +2 no se suman en el GAP general',()=>{
  const p=plan([activity('correction',5,[],{startedAt:'2026-11-02'}),activity('creative',2,[],{startedAt:'2026-11-06'}),activity('design',5,['correction','creative'])],{asOf:'2026-11-10T04:00:00Z',targetDate:'2026-11-12'});
  expect(p.activities.slice(0,2).map(a=>a.activityGap)).toEqual([3,2]);
  expect(p.generalGap).toBe(3);expect(p.generalGap).not.toBe(5);
  expect(p.projectedCompletionDate).toBe('2026-11-15');
 });
 it('convergencia usa máximo de 5 y 8, no 13',()=>{
  const p=plan([activity('correction',5),activity('creative',8),activity('design',2,['correction','creative'])]);
  expect(p.projectedCompletionDate).toBe('2026-12-03');
  expect(p.criticalPath).toEqual(['creative','design']);
  expect(caracasDay(p.activities[2]!.projectedStartAt!)).toBe('2026-12-01');
 });
 it('un inicio registrado no permite finalizar antes de una dependencia obligatoria todavía pendiente',()=>{
  const p=plan([activity('upstream',8),activity('started',5,['upstream'],{startedAt:'2026-11-19'})]);
  expect(p.projectedCompletionDate).toBe('2026-12-02');
 });
 it.each([['2026-12-05',-2],['2026-12-03',0],['2026-12-01',2]])('GAP general compara la proyección con objetivo %s',(targetDate,gap)=>{
  expect(plan([activity('work',10)],{targetDate}).generalGap).toBe(gap);
 });
 it('no inicia ni retrasa una actividad futura',()=>{
  const p=plan([activity('first',5,[],{startedAt:'2026-11-22'}),activity('future',2,['first'])]);
  expect(p.activities[1]).toMatchObject({state:'future',startedAt:null,activityGap:null,isLate:false});
 });
 it('inicia al cumplirse dependencias evidenciadas, aunque nadie pulse iniciar',()=>{
  expect(plan([activity('first',1,[],{completedAt:'2026-11-20'}),activity('next',5,['first'])]).activities[1]).toMatchObject({startedAt:'2026-11-20T04:00:00.000Z',effectiveElapsed:3});
 });
 it('el feedback normal consume tiempo; una pausa oficial superpuesta se descuenta una sola vez',()=>{
  const pauses=[{start:'2026-11-04',end:'2026-11-07'},{start:'2026-11-06',end:'2026-11-09'}];
  expect(effectiveDays('2026-11-02','2026-11-12','CALENDAR_DAYS',pauses)).toBe(5);
  expect(caracasDay(advanceDays('2026-11-02',5,'CALENDAR_DAYS',pauses,now))).toBe('2026-11-12');
  const old=calcularDuracionEfectivaMs(new Date('2026-11-02'),new Date('2026-11-12'),pauses.map(p=>({fechaInicio:new Date(p.start),fechaFin:new Date(p.end)})));
  expect(old/86400000).toBe(5);
 });
 it('una pausa abierta congela consumo y no promete una retoma inventada',()=>{
  const p=plan([activity('work',3,[],{startedAt:'2026-11-02'})],{pauses:[{start:'2026-11-04',end:null}]});
  expect(p.activities[0]!.effectiveElapsed).toBe(2);expect(p.projectedCompletionDate).toBeNull();expect(p.paused).toBe(true);
  expect(plan([activity('work',3,[],{startedAt:'2026-11-02'})],{asOf:'2027-01-01T04:00:00Z',pauses:[{start:'2026-11-04',end:null}]}).activities[0]!.effectiveElapsed).toBe(2);
 });
 it('una pausa posterior al cierre no cambia su resultado ni su deadline histórico',()=>{
  const a=activity('early',5,[],{startedAt:'2026-11-02',completedAt:'2026-11-04'});
  const first=plan([a]).activities[0]!,later=plan([a],{pauses:[{start:'2026-11-05',end:null}]}).activities[0]!;
  expect(later.activityGap).toBe(first.activityGap);expect(later.dueAt).toBe(first.dueAt);expect(later.remainingDays).toBe(0);
 });
 it('con pausa cerrada se proyecta después de reanudar',()=>{
  const p=plan([activity('work',5,[],{startedAt:'2026-11-20'})],{pauses:[{start:'2026-11-21',end:'2026-11-25'}]});
  expect(p.activities[0]!.effectiveElapsed).toBe(1);expect(p.projectedCompletionDate).toBe('2026-11-29');
 });
 it('avance ponderado no acredita tiempo transcurrido como trabajo completado',()=>{
  const p=plan([activity('done',40,[],{completed:true}),activity('active',63,[],{startedAt:'2026-11-02'})]);
  expect(p.operationalProgress).toBe(38.8);expect(p.totalWeight).toBe(103);expect(p.activities[0]!.activityGap).toBeNull();
  expect(p.activities[0]!.message).toContain('histórico no disponible');expect(p.timeConsumed).not.toBe(p.operationalProgress);
 });
 it('una actividad dentro de su plazo puede amenazar el objetivo sin estar vencida',()=>{
  const p=plan([activity('design',5,[],{startedAt:'2026-11-19'}),activity('next',5,['design'])],{targetDate:'2026-11-26'});
  expect(p.activities[0]).toMatchObject({activityGap:-1,isLate:false,riskLevel:'risk'});
  expect(p.riskLevel).toBe('late');
 });
 it('falta de plazo o gate bloqueante impide una fecha final aparentemente exacta',()=>{
  expect(plan([activity('gate',1,[],{blockedReason:'Título pendiente'})]).projectedCompletionDate).toBeNull();
  expect(plan([activity('unknown',1,[],{rule:null})]).generalGap).toBeNull();
 });
 it('detecta ciclos e identificadores duplicados',()=>{
  expect(()=>plan([activity('a',1,['b']),activity('b',1,['a'])])).toThrow('Ciclo');
  expect(()=>plan([activity('a',1),activity('a',1)])).toThrow('duplicados');
 });
 it('las reglas difieren por servicio y conservan presupuesto de referencia, no horizonte contractual',()=>{
  expect(REFERENCE_MODELS.EF.operationalBudget).toBe(103);
  expect(serviceRules('CR','Tripa').find(r=>r.code==='manuscript_apply')!.duration).toBe(4);
  expect(serviceRules('SE').find(r=>r.code==='diagnosis')!.duration).toBe(5);
  expect(ruleFor('extraction').provisional).toBeTruthy();
  expect(ruleFor('chapter_edit').calendar).toBe('BUSINESS_DAYS');expect(ruleFor('correction').calendar).toBe('CALENDAR_DAYS');
 });
});
