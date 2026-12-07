import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../server/db/client.js';
import { users, proyectos, servicios, reunionesExtraccion, preparacionesProyecto, fichasTrazabilidad } from '../server/db/schema/index.js';
import { crearProyectoDePrueba, completarPreparacionDePrueba } from './helpers/fixtures.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import { authorProjects, authorUpcomingMeetings } from '../server/helpers/authorPortal.js';
import { editarSesionExtraccion } from '../server/helpers/extraccion.js';
import { projectWorkflowFacts } from '../server/helpers/finalPackage.js';
import { projectPlanning } from '../server/helpers/planning/projectPlan.js';
import type { AuthenticatedUser } from '../server/helpers/session.js';
import { buildApp } from '../server/app.js';
import { createSession } from '../server/helpers/session.js';

async function fixture(){
 const specialistId=randomUUID();
 await db.insert(users).values({id:specialistId,nombre:'Alicia',email:specialistId+'@qa.test',rol:'especialista',passwordHash:'session-only'});
 const p=await crearProyectoDePrueba({especialistaId:specialistId});
 await db.update(servicios).set({codigo:'EF',nombre:'Escritura Fantasma'}).where(eq(servicios.id,p.servicioId));
 await db.insert(fichasTrazabilidad).values({proyectoId:p.id,capitulosPactados:'2'});
 const author:AuthenticatedUser={id:randomUUID(),nombre:'Autor QA',email:randomUUID()+'@qa.test',rol:'autor',autorId:p.autorId};
 await db.insert(users).values({id:author.id,nombre:author.nombre,email:author.email,rol:'autor',autorId:p.autorId,passwordHash:'session-only'});
 return {p,author,specialistId};
}
beforeEach(limpiarBaseDeDatos);
describe('Portal del Autor: reuniones y recorrido real',()=>{
 it('mantiene el enlace de hoy tras la hora y no permite entrar al del 10',async()=>{
  const {p,author}=await fixture();
  const rows=await db.insert(reunionesExtraccion).values([{proyectoId:p.id,numero:1,fechaHora:new Date('2026-12-08T09:00:00-04:00'),meetUrl:'https://meet.google.com/aaa-bbbb-ccc'},{proyectoId:p.id,numero:2,fechaHora:new Date('2026-12-10T09:00:00-04:00'),meetUrl:'https://meet.google.com/ddd-eeee-fff'}]).returning();
  const meetings=await authorUpcomingMeetings(author,p.id,new Date('2026-12-08T17:00:00-04:00'));
  expect(meetings).toEqual([expect.objectContaining({id:rows[0]!.id,isCurrent:true,canJoin:true,timing:'late',meetUrl:'https://meet.google.com/aaa-bbbb-ccc'}),expect.objectContaining({id:rows[1]!.id,isCurrent:false,canJoin:false})]);
  await db.update(reunionesExtraccion).set({realizada:true}).where(eq(reunionesExtraccion.id,rows[0]!.id));
  const later=await authorUpcomingMeetings(author,p.id,new Date('2026-12-08T23:59:59-04:00'));
  expect(later).toEqual([expect.objectContaining({id:rows[1]!.id,isCurrent:false,canJoin:false,waitingUntilTomorrow:true})]);
  expect(await authorUpcomingMeetings(author,p.id,new Date('2026-12-09T00:00:00-04:00'))).toEqual([expect.objectContaining({id:rows[1]!.id,isCurrent:true,canJoin:true})]);
 });
 it('reprogramar mueve la fecha y mantiene el enlace ligado al ID, sin alterar la otra sesión',async()=>{
  const {p,author,specialistId}=await fixture();
  const rows=await db.insert(reunionesExtraccion).values([{proyectoId:p.id,numero:1,fechaHora:new Date('2026-12-08T09:00:00-04:00'),duracionMinutos:60,meetUrl:'https://meet.google.com/aaa-bbbb-ccc'},{proyectoId:p.id,numero:2,fechaHora:new Date('2026-12-10T09:00:00-04:00'),duracionMinutos:60,meetUrl:'https://meet.google.com/ddd-eeee-fff'}]).returning();
  await editarSesionExtraccion(p.id,rows[0]!.id,{fechaHora:'2026-12-09T09:00:00-04:00'},{id:specialistId,rol:'especialista'});
  const meetings=await authorUpcomingMeetings(author,p.id,new Date('2026-12-09T10:00:00-04:00'));
  expect(meetings[0]).toMatchObject({id:rows[0]!.id,fechaHora:new Date('2026-12-09T09:00:00-04:00'),meetUrl:'https://meet.google.com/aaa-bbbb-ccc',isCurrent:true});
  expect(meetings[1]).toMatchObject({id:rows[1]!.id,fechaHora:rows[1]!.fechaHora,isCurrent:false});
  const plan=projectPlanning(await projectWorkflowFacts(p.id),'2026-12-09T14:00:00Z');
  const extraction=plan.activities.find(a=>a.id==='extraction:1');
  expect(extraction?.projectedStartAt).toBeTruthy();
  expect(new Date(extraction!.projectedStartAt!).getTime()).toBeGreaterThanOrEqual(new Date('2026-12-09T13:00:00Z').getTime());
 });
 it('muestra bienvenida y luego avance individual de archivos, con el porcentaje del motor canónico',async()=>{
  const {p,author}=await fixture();
  let project=(await authorProjects(author))[0]!;
  expect(project.journey?.headline).toBe('Tu libro aún no empezó');
  await completarPreparacionDePrueba(p.id);
  await db.update(preparacionesProyecto).set({minutaUrl:null,cuadroRetosUrl:null}).where(eq(preparacionesProyecto.proyectoId,p.id));
  project=(await authorProjects(author))[0]!;
  expect(project.journey?.headline).toContain('archivos de tu primera reunión');
  expect(project.journey?.detail).toContain('5 de 7');
  const phase=project.journey!.phases.find(p=>p.id==='preparacion_inicial')!;
  expect(phase.steps.find(s=>s.id==='initial:minutaUrl')?.state).not.toBe('completed');
  await db.update(preparacionesProyecto).set({minutaUrl:'https://example.test/minuta'}).where(eq(preparacionesProyecto.proyectoId,p.id));
  const after=(await authorProjects(author))[0]!.journey!;
  expect(after.phases[0]!.completedSteps).toBe(phase.completedSteps+1);
  expect(after.progressPercent).toBe(projectPlanning(await projectWorkflowFacts(p.id),after.asOf).operationalProgress);
 });
 it('la entrevista realizada expone archivos pendientes del Editor, sin afirmar que ya se entregaron',async()=>{
  const {p,author}=await fixture();await completarPreparacionDePrueba(p.id);
  await db.update(reunionesExtraccion).set({realizada:true,videoUrl:null,notasGeminiUrl:null}).where(eq(reunionesExtraccion.proyectoId,p.id));
  const journey=(await authorProjects(author))[0]!.journey!;
  const steps=journey.phases.find(p=>p.id==='edicion')!.steps;
  expect(steps.filter(s=>s.id.startsWith('extraction-'))).toEqual([expect.objectContaining({responsible:'Editor',state:'active'}),expect.objectContaining({responsible:'Editor',state:'active'})]);
  expect(JSON.stringify(journey)).not.toMatch(/password|Hash|audit|observaciones|monto|driveFileId|gateBloqueante/);
 });
 it('el nuevo detalle conserva el aislamiento entre autores por HTTP',async()=>{
  const {p,author}=await fixture(),app=buildApp();
  try{
   const cookie='panhouse_sid='+await createSession(author.id);
   const own=await app.inject({method:'GET',url:'/api/autor/projects/'+p.id,headers:{cookie}});
   expect(own.statusCode,own.body).toBe(200);expect(own.json().project.journey.headline).toBe('Tu libro aún no empezó');
   const foreign=await crearProyectoDePrueba();
   expect((await app.inject({method:'GET',url:'/api/autor/projects/'+foreign.id,headers:{cookie}})).statusCode).toBe(404);
   expect((await app.inject({method:'GET',url:'/api/autor/projects',headers:{cookie}})).json().projects).toHaveLength(1);
  }finally{await app.close();}
 });
 it('no promete una asignación de Editor en un servicio que no incluye Edición',async()=>{
  const {p,author}=await fixture();
  await db.update(servicios).set({codigo:'SE',nombre:'Sello Editorial'}).where(eq(servicios.id,p.servicioId));
  const journey=(await authorProjects(author))[0]!.journey!;
  expect(journey.phases.some(p=>p.id==='edicion')).toBe(false);
  expect(journey.phases.flatMap(p=>p.steps).some(s=>s.id==='editor')).toBe(false);
 });
});
