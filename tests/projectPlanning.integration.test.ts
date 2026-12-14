import { randomUUID } from 'node:crypto';
import { beforeEach,describe,expect,it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../server/db/client.js';
import { auditLogs,capitulos,fichasTrazabilidad,planningPolicies,planningTimeSegments,proyectos,servicios,workItems } from '../server/db/schema/index.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import { crearProyectoDePrueba,crearUsuario } from './helpers/fixtures.js';
import { buildApp } from '../server/app.js';
import { createSession } from '../server/helpers/session.js';
import { projectWorkflowFacts } from '../server/helpers/finalPackage.js';
import { projectPlanning } from '../server/helpers/planning/projectPlan.js';
import { loadPlanningPolicies } from '../server/helpers/planning/policies.js';
import { registrarEvento } from '../server/helpers/auditLog.js';
import { ruleFor } from '../server/helpers/planning/configuration.js';
import { automaticDeadline } from '../server/helpers/planning/deadlines.js';
import { evaluarExpressJefatura } from '../server/helpers/jefatura.js';
const now='2026-11-23T04:00:00Z';
beforeEach(limpiarBaseDeDatos);
async function fixture(){
 const p=await crearProyectoDePrueba();
 await db.update(servicios).set({codigo:'EF',plazoDias:180}).where(eq(servicios.id,p.servicioId));
 await db.update(proyectos).set({fechaRealInicio:'2026-11-02',fechaFinProyectada:'2027-04-18'}).where(eq(proyectos.id,p.id));
 await db.insert(fichasTrazabilidad).values({proyectoId:p.id,capitulosPactados:'7'});
 return p;
}
describe('Planificación integrada con las instancias canónicas',()=>{
 it('un reinicio conserva auditoría y evita reutilizar extracciones antiguas del mismo número',async()=>{
  const p=await fixture(),other=await crearProyectoDePrueba();
  const event={actorId:null,accion:'REUNION_EXTRACCION_COMPLETADA',entityType:'proyecto',entityId:p.id,proyectoId:p.id,detalles:{numero:1},createdAt:new Date('2026-11-01T12:00:00Z')};
  await db.insert(auditLogs).values([event,{...event,entityId:other.id,proyectoId:other.id}]);
  expect(projectPlanning(await projectWorkflowFacts(p.id),now).activities.find(a=>a.id==='extraction:1')?.completedAt).toBeTruthy();
  await db.insert(auditLogs).values({...event,accion:'PROYECTO_REINICIADO_DESDE_CERO',detalles:null,createdAt:new Date('2026-11-20T12:00:00Z')});
  let facts=await projectWorkflowFacts(p.id);
  expect(facts.timelineEvents).toHaveLength(0);
  expect(projectPlanning(facts,now).activities.find(a=>a.id==='extraction:1')?.completedAt).toBeNull();
  expect((await projectWorkflowFacts(other.id)).timelineEvents).toHaveLength(1);
  await db.insert(auditLogs).values({...event,createdAt:new Date('2026-11-22T12:00:00Z')});
  facts=await projectWorkflowFacts(p.id);
  expect(facts.timelineEvents).toHaveLength(1);
  expect(projectPlanning(facts,now).activities.find(a=>a.id==='extraction:1')?.completedAt).toBe('2026-11-22T12:00:00.000Z');
  expect(await db.select().from(auditLogs).where(eq(auditLogs.proyectoId,p.id))).toHaveLength(3);
 });
 it('un handoff formal cierra la lectura del Diagnóstico antiguo sin inventar su fecha de fin',async()=>{
  const specialist=await crearUsuario('especialista'),p=await fixture();
  await db.update(proyectos).set({especialistaId:specialist.id,notificadoJefatura:false}).where(eq(proyectos.id,p.id));
  await db.insert(workItems).values({proyectoId:p.id,tipo:'intake_rrpp',estado:'en_progreso',fechaInicioReal:'2026-10-09'});
  const result=projectPlanning(await projectWorkflowFacts(p.id),now),diagnosis=result.activities.find(a=>a.id==='diagnosis')!;
  expect(diagnosis).toMatchObject({state:'completed',completedAt:null,activityGap:null,isLate:false});
  expect(result.impacts.some(a=>a.activityId==='diagnosis')).toBe(false);
  expect(result.serviceDurationDays).toBe(180);expect(result.serviceLabel).toBeTruthy();
 });
 it('reutiliza Express vigente como objetivo solo si falta la fecha comprometida guardada',async()=>{
  const p=await fixture();await db.update(proyectos).set({fechaProgramadaInicio:'2026-11-02',fechaDeseadaAutor:'2027-01-01',fechaFinProyectada:null}).where(eq(proyectos.id,p.id));
  let f=await projectWorkflowFacts(p.id);const normal=evaluarExpressJefatura(f.p,f.service);
  await db.update(proyectos).set({expressDecision:'confirmado',expressFechaEstandar:normal.fechaEstandar,expressFechaDeseada:'2027-01-01'}).where(eq(proyectos.id,p.id));
  f=await projectWorkflowFacts(p.id);expect(projectPlanning(f,now).targetDate).toBe('2027-01-01');
  await db.update(proyectos).set({fechaFinProyectada:'2027-04-18'}).where(eq(proyectos.id,p.id));
  expect(projectPlanning(await projectWorkflowFacts(p.id),now).targetDate).toBe('2027-04-18');
 });
 it('seis capítulos reales reproducen el peso 103; siete amplían alcance sin hardcodear el dominio',async()=>{
  const p=await fixture();await db.update(fichasTrazabilidad).set({capitulosPactados:'6'}).where(eq(fichasTrazabilidad.proyectoId,p.id));
  const six=projectPlanning(await projectWorkflowFacts(p.id),now);expect(six.totalWeight).toBe(103);
  await db.update(fichasTrazabilidad).set({capitulosPactados:'7'}).where(eq(fichasTrazabilidad.proyectoId,p.id));
  const seven=projectPlanning(await projectWorkflowFacts(p.id),now);expect(seven.totalWeight).toBe(110);
 });
 it('configuración administrativa versionada: permisos, concurrencia y ciclos',async()=>{
  const app=buildApp();await app.ready();
  try{
   const admin=await crearUsuario('admin'),specialist=await crearUsuario('especialista');
   const cookie='panhouse_sid='+await createSession(admin.id),other='panhouse_sid='+await createSession(specialist.id);
   const input={serviceCode:'EF',variant:'',expectedVersion:0,reason:'Ajuste operativo verificado',rule:{...ruleFor('chapter_edit'),duration:4}};
   const call=(payload:object,c=cookie)=>app.inject({method:'POST',url:'/api/admin/planificacion',headers:{cookie:c},payload});
   expect((await call(input,other)).statusCode).toBe(403);
   const first=await call(input);expect(first.statusCode,first.body).toBe(200);expect(first.json().version).toBe(1);
   expect((await call(input)).statusCode).toBe(409);
   const cycle=await call({...input,expectedVersion:1,rule:{...input.rule,dependencies:['manuscript_apply']}});
   expect(cycle.statusCode).toBe(400);
   const self=await call({...input,expectedVersion:1,rule:{...input.rule,dependencies:['chapter_edit']}});
   expect(self.statusCode).toBe(400);
   const r=await app.inject({method:'GET',url:'/api/admin/planificacion',headers:{cookie}});expect(r.statusCode).toBe(200);expect(r.json().models.EF).toBeDefined();
  }finally{await app.close();}
 });
 it('QA EF: snapshots separan +2 Editor, +3 Autor y aplicación en plazo; no se pierden al reabrir trabajo',async()=>{
  const p=await fixture();
  const [c]=await db.insert(capitulos).values({proyectoId:p.id,numero:1,fechaInicioEditor:'2026-11-02',fechaEntregaEditor:'2026-11-09'}).returning();
  const [w]=await db.insert(workItems).values({proyectoId:p.id,tipo:'edicion',businessKey:'capitulo:'+c!.id,estado:'completado',fechaInicioReal:'2026-11-02',fechaFinReal:'2026-11-09'}).returning();
  await db.transaction(tx=>registrarEvento(tx,{actorId:null,accion:'CAPITULO_EDITOR_ENTREGADO',entityType:'capitulo',entityId:c!.id,proyectoId:p.id,detalles:{numero:1,fecha:'2026-11-09'}}));
  await db.update(capitulos).set({fechaEntregaEditor:'2026-11-16',fechaEnvioAutor:'2026-11-09',fechaRespuestaReal:'2026-11-15'}).where(eq(capitulos.id,c!.id));
  await db.update(workItems).set({fechaInicioReal:'2026-11-15',fechaFinReal:'2026-11-16'}).where(eq(workItems.id,w!.id));
  await db.transaction(tx=>registrarEvento(tx,{actorId:null,accion:'CAPITULO_FEEDBACK_APLICADO',entityType:'capitulo',entityId:c!.id,proyectoId:p.id,detalles:{numero:1,fecha:'2026-11-16'}}));
  const read=async(asOf=now)=>projectPlanning(await projectWorkflowFacts(p.id),asOf,await loadPlanningPolicies());
  const first=await read(),three=first.activities.filter(a=>a.id.startsWith('chapter:1:'));
  expect(three.map(a=>a.activityGap)).toEqual([2,3,0]);
  expect(three.map(a=>a.responsibleActor)).toEqual(['Editor','Autor','Editor']);
  expect(first.activities.find(a=>a.id==='chapter:7:edit')).toBeDefined();
  expect(first.targetDate).toBe('2027-04-18');
  await db.insert(planningPolicies).values({serviceCode:'EF',activityCode:'chapter_edit',version:1,rule:{...ruleFor('chapter_edit'),duration:20,weight:20}});
  const later=await read('2027-01-01T04:00:00Z');
  expect(later.activities.filter(a=>a.id.startsWith('chapter:1:')).map(a=>a.activityGap)).toEqual([2,3,0]);
  expect(later.activities.find(a=>a.id==='chapter:1:edit')!.plannedDuration).toBe(3);
  expect(later.activities.find(a=>a.id==='chapter:7:edit')!.plannedDuration).toBe(20);
  const snapshots=await db.select().from(planningTimeSegments).where(eq(planningTimeSegments.projectId,p.id));
  expect(snapshots.filter(s=>s.activityKey.startsWith('chapter:1:'))).toHaveLength(3);
 });
 it('no escribe historia al leer ni supone seis capítulos cuando falta el alcance',async()=>{
  const p=await fixture();await db.update(fichasTrazabilidad).set({capitulosPactados:'entre 5 y 8'}).where(eq(fichasTrazabilidad.proyectoId,p.id));
  const facts=await projectWorkflowFacts(p.id),result=projectPlanning(facts,now);
  expect(result.scopeConfirmed).toBe(false);expect(result.operationalProgress).toBeNull();expect(result.projectedCompletionDate).toBeNull();
  expect(result.activities.some(a=>a.id.startsWith('chapter:'))).toBe(false);
  expect(await db.select().from(planningTimeSegments)).toEqual([]);
 });
 it('deadlines automáticos usan la versión configurada y el calendario correspondiente',async()=>{
  const p=await fixture();await db.insert(planningPolicies).values({serviceCode:'EF',activityCode:'chapter_feedback',version:1,rule:{...ruleFor('chapter_feedback'),duration:4}});
  await db.transaction(async tx=>{
   expect((await automaticDeadline(tx,p.id,'chapter_feedback','2026-11-06T14:00:00Z')).toISOString()).toBe('2026-11-10T14:00:00.000Z');
   expect((await automaticDeadline(tx,p.id,'chapter_edit','2026-11-06T14:00:00Z')).toISOString()).toBe('2026-11-11T14:00:00.000Z');
  });
 });
 it('las pausas oficiales suspenden los relojes, no la espera normal del Autor',async()=>{
  const p=await fixture();
  const [c]=await db.insert(capitulos).values({proyectoId:p.id,numero:7,fechaEntregaEditor:'2026-11-02',fechaEnvioAutor:'2026-11-03'}).returning();
  const facts=await projectWorkflowFacts(p.id);
  let result=projectPlanning(facts,now);
  expect(result.activities.find(a=>a.id==='chapter:7:feedback')!.activityGap).toBe(17);
  facts.pauses.push({id:randomUUID(),proyectoId:p.id,causa:'autor',responsableId:null,fechaInicio:new Date('2026-11-05T04:00:00Z'),fechaFin:null,esPausadoFormal:true,fechaLimiteRetoma:null,recargoAplica:false,pagoConfirmado:false,origenConfirmacionPago:null,confirmadoPagoPorId:null,confirmadoPagoEn:null,createdAt:new Date(),updatedAt:new Date()});
  result=projectPlanning(facts,now);
  expect(result.activities.find(a=>a.id==='chapter:7:feedback')!.activityGap).toBe(-1);expect(result.projectedCompletionDate).toBeNull();expect(c).toBeDefined();
 });
});
