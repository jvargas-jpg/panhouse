import {entregarSelloDePrueba} from './helpers/fixtures.js';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../server/app.js';
import { db, pool } from '../server/db/client.js';
import { approvalRequests, auditLogs, capitulos, externalIntegrations, fases, fichasTrazabilidad, projectAssignments, projectDriveFolders, projectDriveWorkspaces, proyectos, servicios, servicioFases, users, workItems } from '../server/db/schema/index.js';
import { createSession } from '../server/helpers/session.js';
import { crearProyectoDePrueba, completarPreparacionDePrueba } from './helpers/fixtures.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import type { ProjectCommandCenter } from '../shared/projectCommandCenter.js';
import { projectWorkflowFacts } from '../server/helpers/finalPackage.js';
import { projectPlanning } from '../server/helpers/planning/projectPlan.js';
import { projectGuide } from '../server/helpers/projectGuide.js';
import { crearCapitulo, actualizarCapituloAutor, actualizarCapituloEditor } from '../server/helpers/capitulos.js';
import { detectWorkflowDeliveries } from '../server/helpers/workflowDrive.js';
import type { CorporateDriveOperation } from '../server/modules/integrations/google-drive/corporate.js';
import type { StorageItem } from '../server/modules/integrations/google-drive/provider.js';
import type { GuidedPortfolio } from '../shared/projectPortfolio.js';
import type { OperationHome } from '../shared/operationHome.js';
import { preparacionesProyecto, reunionesExtraccion } from '../server/db/schema/index.js';
import { createCreativeMeetingRequest, decideCreativeRequest } from '../server/helpers/creativeRequests.js';
import { direccionesCreativas, disenos, disenoVersiones, fichaDisenoPropuestas } from '../server/db/schema/index.js';

const app = buildApp();
let specialist: string, chief: string, other: string, chiefEditor: string, editor: string;
const cookies = new Map<string, string>();
async function user(role: typeof users.$inferInsert.rol) {
 const id = randomUUID();
 await db.insert(users).values({ id, rol: role, nombre: role, email: id+'@guide.test', passwordHash: 'session-only' });
 cookies.set(id, 'panhouse_sid='+await createSession(id));
 return id;
}
const call = (id: string, method: 'GET'|'POST'|'PATCH'|'DELETE', url: string, payload?: object) => app.inject({ method, url: '/api'+url, headers: { cookie: cookies.get(id)! }, payload });
async function fixture(ready = false) {
 const p = await crearProyectoDePrueba({ especialistaId: specialist, jefeAreaId: chief });
 const [existing]=await db.select().from(servicios).where(eq(servicios.codigo,'EF'));
 if(existing) {await db.update(proyectos).set({servicioId:existing.id}).where(eq(proyectos.id,p.id));p.servicioId=existing.id;}
 else await db.update(servicios).set({ codigo: 'EF', nombre: 'Escritura Fantasma' }).where(eq(servicios.id, p.servicioId));
 await db.update(proyectos).set({ notificadoJefatura: true }).where(eq(proyectos.id, p.id));
 await db.insert(fichasTrazabilidad).values({ proyectoId: p.id });
 if (ready) await completarPreparacionDePrueba(p.id);
 return p;
}
async function center(id: string, actor = specialist) {
 const r = await call(actor, 'GET', `/proyectos/${id}/command-center`);
 expect(r.statusCode, r.body).toBe(200);
 return r.json<ProjectCommandCenter>();
}
async function approvedManuscript(p:{id:string;autorId:string}) {
 const [work]=await db.insert(workItems).values({proyectoId:p.id,tipo:'aprobacion_autor',estado:'completado'}).returning();
 await db.insert(approvalRequests).values({projectId:p.id,authorId:p.autorId,type:'tripa_completa',title:'Tripa aprobada',instructions:'Aprobación del Autor registrada',originId:work!.id,originWorkItemId:work!.id,waitWorkItemId:work!.id,requestedBy:specialist,status:'approved',decidedAt:new Date(),recordedBy:specialist,editorialReview:{kind:'manuscript',version:1,requestKey:randomUUID()}});
}
beforeAll(()=>app.ready());
afterAll(()=>app.close());
beforeEach(async()=>{
 await limpiarBaseDeDatos(); cookies.clear();
 specialist=await user('especialista'); chief=await user('jefe_area'); other=await user('especialista'); chiefEditor=await user('jefe_edicion'); editor=await user('editor');
});

describe('Guía del proyecto: hechos y capacidades',()=>{
 it('la bienvenida se completa con las carpetas sin esperar contacto, documentos ni Editor',async()=>{
  const p=await fixture(true);
  await db.update(preparacionesProyecto).set({primerContactoEn:null,minutaUrl:null}).where(eq(preparacionesProyecto.proyectoId,p.id));
  const guide=(await center(p.id)).guide!;
  const welcome=guide.paths.find(p=>p.id==='preparacion_inicial')!;
  expect(welcome).toMatchObject({label:'Bienvenida',state:'Completado',currentStep:'Carpetas creadas',waitingFor:null,action:null});
  expect(welcome.steps.map(s=>s.id)).toEqual(['welcome','workspace']);
  expect(guide.paths.find(p=>p.id==='primer_contacto')?.state).toBe('Disponible');
  expect(guide.paths.find(p=>p.id==='organizar_documentos')?.state).not.toBe('Completado');
  expect(guide.currentPath).toBe('primer_contacto');
  expect((await call(specialist,'POST',`/proyectos/${p.id}/workflow/continue`,{path:'preparacion_inicial'})).statusCode).toBe(200);
 });
 it('programa estructura como reunión extra y conserva la numeración de capítulos al agregar más sesiones',async()=>{
  const p=await fixture();
  const sesion={fechaHora:'2026-12-10T10:00:00-04:00',duracionMinutos:60};
  const created=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{reunionEstructura:sesion,sesiones:[sesion,sesion]});
  expect(created.statusCode,created.body).toBe(200);
  expect(created.json().reuniones.map((s:{tipo:string;numero:number})=>[s.tipo,s.numero])).toEqual([['estructura',1],['capitulo',1],['capitulo',2]]);
  const appended=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{sesiones:[sesion]});
  expect(appended.statusCode,appended.body).toBe(200);
  expect(appended.json().reuniones[0]).toMatchObject({tipo:'capitulo',numero:3});
  const duplicate=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{reunionEstructura:sesion,sesiones:[sesion]});
  expect(duplicate.statusCode,duplicate.body).toBe(409);
  const all=(await call(specialist,'GET',`/proyectos/${p.id}/extraccion`)).json().reuniones;
  expect(all).toHaveLength(4);expect(all[0].tipo).toBe('estructura');
 });
 it('estructura es opcional, exige un capítulo y corresponde al Especialista asignado',async()=>{
  const p=await fixture(),body={reunionEstructura:{fechaHora:'2026-12-10T10:00:00-04:00',duracionMinutos:60}};
  expect((await call(other,'POST',`/proyectos/${p.id}/extraccion`,body)).statusCode).toBe(403);
  expect((await call(editor,'POST',`/proyectos/${p.id}/extraccion`,body)).statusCode).toBe(403);
  expect((await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{sesiones:[]})).statusCode).toBe(400);
  expect((await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,body)).statusCode).toBe(409);
  const chapter=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{sesiones:[body.reunionEstructura]});
  expect(chapter.statusCode,chapter.body).toBe(200);
  const result=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,body);
  expect(result.statusCode,result.body).toBe(200);
  expect(result.json().reuniones).toHaveLength(1);
  expect(result.json().reuniones[0]).toMatchObject({tipo:'estructura',numero:1});
  const updated=await call(specialist,'PATCH',`/proyectos/${p.id}/extraccion/${result.json().reuniones[0].id}`,{duracionMinutos:90});
  expect(updated.statusCode,updated.body).toBe(200);
  expect(updated.json().reunion).toMatchObject({tipo:'estructura',duracionMinutos:90});
 });
 it('borra una de tres sesiones, conserva las restantes y permite quitar estructura sin contarla para el mínimo',async()=>{
  const p=await fixture(),sesion={fechaHora:'2026-12-10T10:00:00-04:00',duracionMinutos:60};
  const created=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{reunionEstructura:sesion,sesiones:[sesion,sesion,sesion]});
  expect(created.statusCode,created.body).toBe(200);
  const [estructura,primera,segunda,tercera]=created.json().reuniones;
  const remove=(id:string)=>call(specialist,'DELETE',`/proyectos/${p.id}/extraccion/${id}`);
  const removed=await remove(tercera.id);expect(removed.statusCode,removed.body).toBe(200);
  let all=(await call(specialist,'GET',`/proyectos/${p.id}/extraccion`)).json().reuniones;
  expect(all).toEqual([estructura,primera,segunda]);
  expect((await remove(segunda.id)).statusCode).toBe(200);
  expect((await remove(primera.id)).statusCode).toBe(409);
  expect((await remove(estructura.id)).statusCode).toBe(200);
  expect((await remove(primera.id)).statusCode).toBe(409);
  all=(await call(specialist,'GET',`/proyectos/${p.id}/extraccion`)).json().reuniones;
  expect(all).toEqual([primera]);
  const audit=await db.select().from(auditLogs).where(eq(auditLogs.accion,'REUNION_EXTRACCION_ELIMINADA'));
  expect(audit).toHaveLength(3);
 });
 it('borrar sesiones exige proyecto propio abierto y conserva las reuniones realizadas y con material',async()=>{
  const p=await fixture(),foreign=await fixture();
  const rows=await db.insert(reunionesExtraccion).values([1,2,3].map(numero=>({proyectoId:p.id,numero}))).returning();
  const endpoint=`/proyectos/${p.id}/extraccion/${rows[0]!.id}`;
  expect((await call(other,'DELETE',endpoint)).statusCode).toBe(403);
  expect((await call(editor,'DELETE',endpoint)).statusCode).toBe(403);
  expect((await call(chief,'DELETE',endpoint)).statusCode).toBe(403);
  expect((await call(specialist,'DELETE',`/proyectos/${foreign.id}/extraccion/${rows[0]!.id}`)).statusCode).toBe(404);
  await db.update(reunionesExtraccion).set({realizada:true}).where(eq(reunionesExtraccion.id,rows[0]!.id));
  expect((await call(specialist,'DELETE',endpoint)).statusCode).toBe(409);
  await db.update(reunionesExtraccion).set({realizada:false,videoUrl:'https://example.test/grabacion'}).where(eq(reunionesExtraccion.id,rows[0]!.id));
  expect((await call(specialist,'DELETE',endpoint)).statusCode).toBe(409);
  await db.update(proyectos).set({estado:'culminado'}).where(eq(proyectos.id,p.id));
  expect((await call(specialist,'DELETE',`/proyectos/${p.id}/extraccion/${rows[1]!.id}`)).statusCode).toBe(409);
  expect(await db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,p.id))).toHaveLength(3);
 });
 it('dos bajas simultáneas conservan al menos una sesión de capítulos',async()=>{
  const p=await fixture();
  const rows=await db.insert(reunionesExtraccion).values([1,2].map(numero=>({proyectoId:p.id,numero}))).returning();
  const responses=await Promise.all(rows.map(s=>call(specialist,'DELETE',`/proyectos/${p.id}/extraccion/${s.id}`)));
  expect(responses.map(r=>r.statusCode).sort()).toEqual([200,409]);
  expect(await db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,p.id))).toHaveLength(1);
 });
 it('contacto, siete archivos iniciales y sesiones avanzan de forma independiente',async()=>{
  const p=await fixture();
  await db.insert(projectAssignments).values({proyectoId:p.id,tipo:'especialista',usuarioId:specialist,asignadoPorId:chief});
  const tasks=async(actor=specialist)=>(await center(p.id,actor)).guide!.paths.filter(path=>path.preparationTask);
  let paths=await tasks();
  expect(paths.map(path=>path.label)).toEqual(['Primer contacto','Archivos iniciales del proyecto','Cronograma de extracciones']);
  expect(paths.every(path=>path.state==='Disponible'&&path.canOperate)).toBe(true);
  expect(paths.find(path=>path.preparationTask==='contact')?.dueAt).toBeTruthy();
  expect(paths.filter(path=>path.preparationTask!=='contact').every(path=>path.dueAt===null)).toBe(true);
  expect((await tasks(chief)).every(path=>!path.canOperate&&path.requiresAction)).toBe(true);
  const save=async(payload:object)=>{const r=await call(specialist,'PATCH',`/proyectos/${p.id}/preparacion-inicial`,payload);expect(r.statusCode,r.body).toBe(200);};
  await save({minutaUrl:'https://example.test/minuta',grabacionUrl:'https://example.test/operativa',resumenGeminiUrl:'https://example.test/gemini',diagnosticoLibroUrl:'https://example.test/libro',diagnosticoAutorUrl:'https://example.test/autor',cuadroRetosUrl:'https://example.test/retos'});
  paths=await tasks();
  expect(paths.find(path=>path.preparationTask==='documents')?.state).toBe('En curso');
  expect(paths.filter(path=>path.preparationTask!=='documents').every(path=>path.state==='Disponible'&&path.canOperate)).toBe(true);
  // Subir los archivos de cronograma (documents) y programar las fechas
  // reales de las sesiones (extraction_schedule) son tareas independientes:
  // completar una no completa ni afecta a la otra.
  await save({cronogramaUrl:'https://example.test/cronograma'});
  paths=await tasks();
  expect(paths.find(path=>path.preparationTask==='documents')?.state).toBe('Completado');
  expect(paths.find(path=>path.preparationTask==='documents')?.requirements).toHaveLength(7);
  expect(paths.find(path=>path.preparationTask==='extraction_schedule')?.state).toBe('Disponible');
  const sessions=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{sesiones:[{fechaHora:'2026-11-24T10:00:00-04:00',duracionMinutos:60}]});expect(sessions.statusCode,sessions.body).toBe(200);
  paths=await tasks();
  expect(paths.find(path=>path.preparationTask==='extraction_schedule')).toMatchObject({state:'Completado',canOperate:true,historicalReadOnly:false,requiresAction:false});
  expect(paths.find(path=>path.preparationTask==='contact')).toMatchObject({state:'Disponible',canOperate:true});
  await save({primerContactoEn:new Date().toISOString()});
  expect((await tasks()).every(path=>path.state==='Completado'&&path.canOperate===(path.preparationTask==='extraction_schedule'))).toBe(true);
  const appended=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{sesiones:[{fechaHora:'2026-11-25T11:30:00-04:00',duracionMinutos:90}]});
  expect(appended.statusCode,appended.body).toBe(200);
  const all=(await call(specialist,'GET',`/proyectos/${p.id}/extraccion`)).json().reuniones;
  expect(all.map((s:{numero:number})=>s.numero)).toEqual([1,2]);
  expect(all[0]).toEqual(sessions.json().reuniones[0]);
  expect((await center(p.id)).guide!.paths.find(path=>path.id==='preparacion_inicial')?.canContinue).toBe(false);
 });
 it('edita una reunión programada por ID y conserva las otras sesiones, números y asignación',async()=>{
  const p=await fixture();
  const created=await call(specialist,'POST',`/proyectos/${p.id}/extraccion`,{sesiones:[{fechaHora:'2026-11-20T10:00:00-04:00',duracionMinutos:90},{fechaHora:'2026-11-21T11:00:00-04:00',duracionMinutos:60}]});
  expect(created.statusCode,created.body).toBe(200);
  const [first,second]=created.json().reuniones;
  // Reprogramar sigue disponible después de enviar la solicitud y asignar Editor.
  await call(specialist,'POST',`/proyectos/${p.id}/solicitar-editor`);
  expect((await call(chiefEditor,'PATCH',`/proyectos/${p.id}/editor`,{editorId:editor})).statusCode).toBe(200);
  expect((await center(p.id)).guide!.paths.find(path=>path.preparationTask==='extraction_schedule')).toMatchObject({canOperate:true,historicalReadOnly:false});
  const endpoint=`/proyectos/${p.id}/extraccion/${first.id}`;
  const update=await call(specialist,'PATCH',endpoint,{fechaHora:'2026-11-23T15:30:00-04:00',duracionMinutos:120});
  expect(update.statusCode,update.body).toBe(200);
  expect(update.json().reunion).toMatchObject({id:first.id,numero:1,fechaHora:'2026-11-23T19:30:00.000Z',duracionMinutos:120,realizada:false});
  const all=(await call(specialist,'GET',`/proyectos/${p.id}/extraccion`)).json().reuniones;
  expect(all).toHaveLength(2);expect(all[1]).toEqual(second);
  const [project]=await db.select().from(proyectos).where(eq(proyectos.id,p.id));expect(project!.editorId).toBe(editor);
  const audit=await db.select().from(auditLogs).where(eq(auditLogs.accion,'REUNION_EXTRACCION_REPROGRAMADA'));
  expect(audit).toHaveLength(1);expect(audit[0]?.detalles).toMatchObject({reunionId:first.id,numero:1,antes:{fechaHora:first.fechaHora},despues:{fechaHora:'2026-11-23T19:30:00.000Z'}});
  expect((await call(specialist,'PATCH',endpoint,{fechaHora:'2026-11-23T15:30:00-04:00',duracionMinutos:120})).statusCode).toBe(200);
  expect(await db.select().from(auditLogs).where(eq(auditLogs.accion,'REUNION_EXTRACCION_REPROGRAMADA'))).toHaveLength(1);
 });
 it('reprogramar exige Especialista del proyecto, una sesión propia programada y datos válidos',async()=>{
  const p=await fixture(),foreign=await fixture();
  const [session]=await db.insert(reunionesExtraccion).values({proyectoId:p.id,numero:1,fechaHora:new Date('2026-11-20T14:00:00Z'),duracionMinutos:90}).returning();
  const [foreignSession]=await db.insert(reunionesExtraccion).values({proyectoId:foreign.id,numero:1,fechaHora:new Date('2026-11-20T14:00:00Z'),duracionMinutos:90}).returning();
  const endpoint=`/proyectos/${p.id}/extraccion/${session!.id}`,payload={fechaHora:'2026-11-23T15:30:00-04:00'};
  expect((await call(other,'PATCH',endpoint,payload)).statusCode).toBe(403);
  expect((await call(chief,'PATCH',endpoint,payload)).statusCode).toBe(403);
  expect((await call(specialist,'PATCH',`/proyectos/${p.id}/extraccion/${foreignSession!.id}`,payload)).statusCode).toBe(404);
  for(const invalid of [{},{fechaHora:'no-es-fecha'},{duracionMinutos:0},{duracionMinutos:601},{duracionMinutos:1.5},{realizada:true},{numero:3}]) expect((await call(specialist,'PATCH',endpoint,invalid)).statusCode).toBe(400);
  await db.update(reunionesExtraccion).set({realizada:true}).where(eq(reunionesExtraccion.id,session!.id));
  expect((await call(specialist,'PATCH',endpoint,payload)).statusCode).toBe(409);
  await db.update(reunionesExtraccion).set({realizada:false}).where(eq(reunionesExtraccion.id,session!.id));
  await db.update(proyectos).set({estado:'culminado'}).where(eq(proyectos.id,p.id));
  expect((await call(specialist,'PATCH',endpoint,payload)).statusCode).toBe(409);
  const [unchanged]=await db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.id,session!.id));
  expect(unchanged!.fechaHora?.toISOString()).toBe('2026-11-20T14:00:00.000Z');
 });
 it('las sesiones programadas esperan asignación de Editor; la grabación y las notas de cada sesión las sube el Editor, no el Especialista',async()=>{
  const p=await fixture(true);
  await db.update(preparacionesProyecto).set({cronogramaEntrevistasEfUrl:'https://example.test/entrevistas'}).where(eq(preparacionesProyecto.proyectoId,p.id));
  await db.update(reunionesExtraccion).set({realizada:false,videoUrl:null,notasGeminiUrl:null}).where(eq(reunionesExtraccion.proyectoId,p.id));
  const [sesion]=await db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,p.id));
  const preparation = async()=> (await center(p.id)).guide!.paths.find(p=>p.id==='preparacion_inicial')!;
  const edicion = async(as=specialist)=> (await center(p.id,as)).guide!.paths.find(p=>p.id==='edicion')!;
  let prep=await preparation();
  expect(prep).toMatchObject({label:'Bienvenida',currentStep:'Carpetas creadas',state:'Completado',canContinue:true,canOperate:false,historicalReadOnly:false,action:null});
  expect(prep.steps.map(s=>s.id)).toEqual(['welcome','workspace']);
  expect((await edicion()).action?.kind).toBe('request_editor');
  // "Subir archivos de la extracción" ya no vive en Preparación Inicial:
  // quien conduce la entrevista es el Editor, no el Especialista.
  expect(prep.steps.some(s=>s.id==='archivos_extraccion')).toBe(false);
  expect((await call(specialist,'POST',`/proyectos/${p.id}/workflow/continue`,{path:'preparacion_inicial'})).statusCode).toBe(200);
  const requested=await call(specialist,'POST',`/proyectos/${p.id}/solicitar-editor`);
  expect(requested.statusCode,requested.body).toBe(201);
  prep=await preparation();
  expect(prep).toMatchObject({waitingFor:null,state:'Completado',canContinue:true,canOperate:false,historicalReadOnly:false});
  expect((await edicion()).waitingFor).toBe('Jefatura de Edición');
  expect((await center(p.id,chief)).guide!.paths.find(p=>p.id==='preparacion_inicial')?.state).toBe('Completado');
  expect((await call(specialist,'POST',`/proyectos/${p.id}/workflow/continue`,{path:'preparacion_inicial'})).statusCode).toBe(200);
  const assigned=await call(chiefEditor,'PATCH',`/proyectos/${p.id}/editor`,{editorId:editor});
  expect(assigned.statusCode,assigned.body).toBe(200);
  // Asignado el Editor, Preparación Inicial ya no tiene nada pendiente.
  prep=await preparation();
  expect(prep).toMatchObject({waitingFor:null,state:'Completado',canContinue:true,historicalReadOnly:false});
  expect(prep.steps.every(s=>s.completed)).toBe(true);
  expect((await call(specialist,'POST',`/proyectos/${p.id}/workflow/continue`,{path:'preparacion_inicial'})).statusCode).toBe(200);
  // La guía muestra la espera de la sesión a ambos participantes.
  let edic=await edicion();
  expect(edic.requirements.find(r=>r.id==='extraction-files')).toBeUndefined();
  expect(edic.currentStep).not.toBe('Subir archivos de la extracción');
  expect(edic.editorialTracking?.editorStatus).toBe('En espera de sesión 1');
  expect(edic.canContinue).toBe(false);
  // Solo el Editor marca la sesión y sube lo que produjo — nunca el Especialista.
  expect((await call(specialist,'POST',`/proyectos/${p.id}/extraccion/${sesion!.id}/completada`)).statusCode).toBe(403);
  const completada=await call(editor,'POST',`/proyectos/${p.id}/extraccion/${sesion!.id}/completada`);
  expect(completada.statusCode,completada.body).toBe(200);
  edic=await edicion();
  expect(edic).toMatchObject({currentStep:'Registrando grabación y resumen de Gemini',waitingFor:'Editor',state:'Esperando tercero',canOperate:false,requiresAction:false,action:null});
  expect((await edicion(chief))).toMatchObject({waitingFor:'Editor',state:'Esperando tercero',canOperate:false,requiresAction:false,action:null});
  expect(edic.editorialTracking?.requirements[0]?.satisfied).toBe(false);
  expect((await call(specialist,'PATCH',`/proyectos/${p.id}/extraccion/${sesion!.id}/video`,{videoUrl:'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456/view'})).statusCode).toBe(403);
  // La copia real del video a Drive (ver registrarVideoSesion) requiere que
  // Google pueda leer el archivo origen; sin esa integración real acá, se
  // fija el resultado esperado directamente, igual que las notas de abajo.
  await db.update(reunionesExtraccion).set({videoUrl:'https://example.test/video-nuevo'}).where(eq(reunionesExtraccion.id,sesion!.id));
  // Falta todavía las notas de Gemini.
  edic=await edicion();
  expect(edic.editorialTracking?.requirements[0]?.satisfied).toBe(false);
  // La subida real de las notas pasa por Drive (ver subirNotasSesion); acá
  // se fija el resultado esperado directamente, igual que el resto de este
  // archivo simula entregas ya recibidas sin depender de Drive real.
  await db.update(reunionesExtraccion).set({notasGeminiUrl:'https://example.test/notas-gemini-nuevo'}).where(eq(reunionesExtraccion.id,sesion!.id));
  edic=await edicion();
  expect(edic.requirements.find(r=>r.id==='extraction-files')).toBeUndefined();
  expect(edic.currentStep).not.toBe('Esperando archivos de la extracción del Editor');
  expect(edic.editorialTracking?.requirements[0]?.satisfied).toBe(true);
  await crearCapitulo(p.id,1,editor);
  expect((await preparation()).historicalReadOnly).toBe(true);
  expect((await center(p.id)).guide!.paths.find(p=>p.id==='programar_extraccion')?.state).toBe('Completado');
 });
 it('comienza en preparación y el servidor bloquea Continuar mientras faltan requisitos',async()=>{
  const p=await fixture();
  const data=await center(p.id);
  expect(data.guide?.currentPath).toBe('preparacion_inicial');
  expect(data.guide?.paths.find(p=>p.id==='preparacion_inicial')?.canContinue).toBe(false);
  expect((await call(specialist,'POST',`/proyectos/${p.id}/workflow/continue`,{path:'preparacion_inicial',canContinue:true})).statusCode).toBe(400);
  expect((await call(specialist,'POST',`/proyectos/${p.id}/workflow/continue`,{path:'preparacion_inicial'})).statusCode).toBe(409);
 });
 it('Jefatura y Especialista comparten posición, caminos, requisitos y responsables',async()=>{
  const p=await fixture(true);
  const a=(await center(p.id)).guide!, b=(await center(p.id,chief)).guide!;
  expect(a.currentPath).toBe(b.currentPath); expect(a.position).toBe(b.position);
  const state=(g:typeof a)=>g.paths.map(({id,state,currentStep,responsible,waitingFor,requirements,requiresAction})=>({id,state,currentStep,responsible,waitingFor,requirements,requiresAction}));
  expect(state(a)).toEqual(state(b));
  const data=await center(p.id),facts=await projectWorkflowFacts(p.id),clock=new Date('2026-11-23T12:00:00Z');
  const specialistPlan=await projectGuide(p.id,data,{id:specialist,rol:'especialista'},{facts,now:clock});
  const chiefPlan=await projectGuide(p.id,data,{id:chief,rol:'jefe_area'},{facts,now:clock});
  expect(specialistPlan.planning).toEqual(chiefPlan.planning);
  expect(b.paths.every(p=>!p.canOperate && !p.canContinue)).toBe(true);
 });
 it('hechos agregados conservan fechas, capítulos y ámbito del proyecto',async()=>{
  const p=await fixture(true);
  await db.insert(capitulos).values({proyectoId:p.id,numero:1,fechaEntregaEditor:'2026-11-12'});
  const facts=await projectWorkflowFacts(p.id);
  expect(facts.serviceCode).toBe('EF'); expect(facts.chapters[0]?.fechaEntregaEditor).toBe('2026-11-12');
  expect(facts.works).toEqual([]);
 });
 it('IDOR y RBAC también protegen Continuar',async()=>{
  const p=await fixture();
  expect((await call(other,'POST',`/proyectos/${p.id}/workflow/continue`,{path:'preparacion_inicial'})).statusCode).toBe(403);
  expect((await call(chief,'POST',`/proyectos/${p.id}/workflow/continue`,{path:'preparacion_inicial'})).statusCode).toBe(403);
 });
 it('solicita Editor desde el proyecto, Jefatura recibe, asigna y ambas guías se actualizan',async()=>{
  const p=await fixture(true);
  expect((await call(specialist,'POST',`/proyectos/${p.id}/solicitar-editor`)).statusCode).toBe(201);
  let data=await center(p.id);
  expect(data.guide?.paths.find(p=>p.id==='edicion')).toMatchObject({waitingFor:'Jefatura de Edición',canContinue:false,canOperate:false});
  expect(data.guide?.paths.find(p=>p.id==='edicion')?.progress).toMatchObject({label:'Esperando Editor',tone:'waiting'});
  expect(data.guide?.paths.some(p=>p.id!=='edicion'&&p.canOperate)).toBe(true);
  const inbox=await call(chiefEditor,'GET','/editores/asignaciones');
  expect(inbox.statusCode,inbox.body).toBe(200); expect(inbox.json().items.some((i:{projectId:string})=>i.projectId===p.id)).toBe(true);
  const request=(await call(specialist,'GET','/especialistas/solicitudes?tab=todas')).json().solicitudes[0];
  expect(request).toMatchObject({tipo:'editor',proceso:'edicion',proyecto:{id:p.id}});
  expect((await call(chiefEditor,'PATCH',`/proyectos/${p.id}/editor`,{editorId:editor})).statusCode).toBe(200);
  data=await center(p.id);
  expect(data.guide?.paths.find(p=>p.id==='edicion')?.waitingFor).toBe('Editor');
  expect(data.guide?.paths.find(p=>p.id==='edicion')?.progress).toMatchObject({label:'Editor asignado',tone:'success'});
  expect((await center(p.id,chief)).guide?.paths.find(p=>p.id==='edicion')?.waitingFor).toBe('Editor');
  expect((await call(specialist,'GET','/especialistas/solicitudes?tab=resueltas')).json().solicitudes[0].outcome).toContain('Editor asignado');
 });
 it('la entrega de Drive reactiva Edición una sola vez y un archivo correlacionado a otro proyecto no sirve',async()=>{
  const p=await fixture(true);
  await call(specialist,'POST',`/proyectos/${p.id}/solicitar-editor`);
  await call(chiefEditor,'PATCH',`/proyectos/${p.id}/editor`,{editorId:editor});
  const chapter=await crearCapitulo(p.id,1,editor);
  await actualizarCapituloEditor(p.id,1,{fechaInicioEditor:'2026-11-02'},editor);
  const [work]=await db.select().from(workItems).where(eq(workItems.businessKey,'capitulo:'+chapter.id));
  const [ws]=await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,p.id));
  const [integration]=await db.select().from(externalIntegrations).where(eq(externalIntegrations.id,ws!.integrationId));
  const folder='edited-'+p.id;
  await db.insert(projectDriveFolders).values({workspaceId:ws!.id,key:'EDITING_OUTPUT',driveFolderId:folder,displayName:'Editado',templatePath:'/Editado',status:'READY'});
  const file:StorageItem={providerFileId:'guide-edited-document',name:'cualquier-nombre.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',size:200,modifiedAt:new Date(Date.now()+1000).toISOString(),parents:[folder],appProperties:{panhouseProjectId:other,panhouseWorkItemId:work!.id,panhouseActorId:editor,panhouseDeliverable:'edited'},webViewLink:null};
  const operate:CorporateDriveOperation=async fn=>fn({integration:{...integration!,scope:['https://www.googleapis.com/auth/drive']},storage:{
   listFiles:async()=>({items:[file],nextPageToken:null}),getMetadata:async()=>file,
   validateConnection:async()=>({accountId:null,accountEmail:null}),createFolder:async()=>{throw Error('unexpected');},listFolders:async()=>[],deleteFileOrFolder:async()=>{},allocateFolderIds:async()=>[],shareFolder:async()=>{throw Error('unexpected');},listFolderPermissions:async()=>[],
  }});
  expect(await detectWorkflowDeliveries(operate)).toEqual({editorialReceived:0,correctionReceived:0});
  const before=projectPlanning(await projectWorkflowFacts(p.id),new Date().toISOString()).activities.find(a=>a.id==='chapter:1:edit')!;
  expect(before.completedAt).toBeNull();
  file.appProperties.panhouseProjectId=p.id;
  expect(await detectWorkflowDeliveries(operate)).toEqual({editorialReceived:1,correctionReceived:0});
  const completedFacts=await projectWorkflowFacts(p.id),measured=projectPlanning(completedFacts,new Date().toISOString()).activities.find(a=>a.id==='chapter:1:edit')!;
  expect(measured.completedAt).toBe(completedFacts.deliveries[0]!.submittedAt.toISOString());
  expect(measured.activityGap).not.toBeNull();
  expect(projectPlanning(completedFacts,'2027-06-01T12:00:00Z').activities.find(a=>a.id==='chapter:1:edit')!.activityGap).toBe(measured.activityGap);
  expect(await detectWorkflowDeliveries(operate)).toEqual({editorialReceived:0,correctionReceived:0});
  expect((await center(p.id)).guide?.paths.find(p=>p.id==='edicion')).toMatchObject({waitingFor:null,canOperate:true,currentStep:'Enviar capítulo 1 al Autor para feedback'});
  await actualizarCapituloAutor(p.id,1,{fechaEnvioAutor:new Date().toISOString().slice(0,10)},specialist);
  expect((await center(p.id)).guide?.paths.find(p=>p.id==='edicion')?.waitingFor).toBe('Autor');
  expect(await db.select().from(auditLogs).where(eq(auditLogs.accion,'EDITOR_ENTREGA_REGISTRADA'))).toHaveLength(1);
 });
 it('volver a preparación conserva datos y rechaza cambios peligrosos en el servidor',async()=>{
  const p=await fixture(true);
  await call(specialist,'POST',`/proyectos/${p.id}/solicitar-editor`);
  const path=(await center(p.id)).guide!.paths.find(p=>p.id==='preparacion_inicial')!;
  expect(path.steps.every(s=>s.completed)).toBe(true); expect(path.historicalReadOnly).toBe(true);
  expect(path.editWarning).toContain('afectar procesos posteriores');
  const r=await call(specialist,'PATCH',`/proyectos/${p.id}/preparacion-inicial`,{minutaUrl:'https://example.test/cambio'});
  expect(r.statusCode,r.body).toBe(409);
 });
 it('un paso anterior de preparación se puede corregir antes de iniciar procesos posteriores',async()=>{
  const p=await fixture(true);
  expect((await center(p.id)).guide!.paths.find(p=>p.id==='preparacion_inicial')?.state).toBe('Completado');
  const r=await call(specialist,'PATCH',`/proyectos/${p.id}/preparacion-inicial`,{minutaUrl:'https://example.test/minuta-corregida'});
  expect(r.statusCode,r.body).toBe(200);
  expect((await center(p.id)).preparacion.minutaUrl).toBe('https://example.test/minuta-corregida');
 });
 it('el portafolio prioriza acciones antes de paginar, mantiene el mismo estado y consulta en lote',async()=>{
  const waiting=await fixture(true);
  const [edition]=await db.insert(fases).values({codigo:'edicion',nombre:'Edición'}).returning();
  await db.insert(servicioFases).values({servicioId:waiting.servicioId,faseId:edition!.id,orden:1});
  await call(specialist,'POST',`/proyectos/${waiting.id}/solicitar-editor`);
  const p=await fixture();
  const spy=vi.spyOn(pool,'query');
  try {
   const r=await call(specialist,'GET','/proyectos/guia-portafolio');
   expect(r.statusCode,r.body).toBe(200); const count=spy.mock.calls.length;
   const result=r.json<GuidedPortfolio>();
   expect(result.items.find(i=>i.id===p.id)?.mainProcess?.currentStep).toBe((await center(p.id)).guide?.position);
   await crearProyectoDePrueba({especialistaId:other});
   for(let i=0;i<11;i++)await fixture();
   spy.mockClear(); const next=await call(specialist,'GET','/proyectos/guia-portafolio');
   expect(next.statusCode,next.body).toBe(200); expect(spy.mock.calls.length).toBe(count);
   expect(next.json<GuidedPortfolio>().total).toBe(13);
   expect(next.json<GuidedPortfolio>().items).toHaveLength(10);
   expect(next.json<GuidedPortfolio>().items.every(i=>i.actionable)).toBe(true);
   expect(next.json<GuidedPortfolio>().items.some(i=>i.id===waiting.id)).toBe(false);
  } finally {spy.mockRestore();}
 });
 it('separa la espera de la línea principal y la acción paralela en las tres experiencias',async()=>{
  const p=await fixture(true);
  await db.update(proyectos).set({tituloDefinitivo:'Libro paralelo',subtituloDefinitivo:'Subtítulo'}).where(eq(proyectos.id,p.id));
  expect((await center(p.id)).guide!.paths.find(p=>p.id==='correccion')).toMatchObject({canOperate:false,requirements:expect.arrayContaining([expect.objectContaining({id:'manuscript',satisfied:false})])});
  await approvedManuscript(p);
  await call(specialist,'POST',`/proyectos/${p.id}/solicitar-editor`);
  const guide=(await center(p.id)).guide!;
  expect(guide.currentPath).toBe('edicion');expect(guide.priorityAction).toBe('correccion');
  expect(guide.waitingOn).toContainEqual({processId:'edicion',actor:'Jefatura de Edición'});
  expect(guide.availableProcesses).toContain('correccion');expect(guide.requiresUserAction).toBe(true);
  const chiefGuide=(await center(p.id,chief)).guide!;
  expect(chiefGuide.currentPath).toBe(guide.currentPath);expect(chiefGuide.waitingOn).toEqual(guide.waitingOn);expect(chiefGuide.requiresUserAction).toBe(false);
  const home=(await call(specialist,'GET','/proyectos/guia-inicio')).json<OperationHome>();
  expect(home.actions.some(a=>a.process.id==='correccion')).toBe(true);expect(home.actions.some(a=>a.process.id==='edicion')).toBe(false);
  expect(home.waiting.find(w=>w.process.id==='edicion')).toMatchObject({availableElsewhere:1});
  const portfolio=(await call(specialist,'GET','/proyectos/guia-portafolio')).json<GuidedPortfolio>();
  expect(portfolio.items[0]?.mainProcess?.id).toBe('edicion');expect(portfolio.items[0]?.parallelProcesses.find(p=>p.id==='correccion')?.canOperate).toBe(true);
 });
 it('reproduce el caso SE auditado mediante aceptación creativa real: Corrección disponible y Creativa esperando',async()=>{
  const p=await fixture(true),leader=await user('lider_creativo');
  await db.update(servicios).set({codigo:'SE',nombre:'Sello editorial'}).where(eq(servicios.id,p.servicioId));
  await db.update(proyectos).set({tituloDefinitivo:'Libro SE',subtituloDefinitivo:'Contexto aprobado'}).where(eq(proyectos.id,p.id));
  await entregarSelloDePrueba(p.id);
  const request=await createCreativeMeetingRequest(p.id,specialist);await decideCreativeRequest(request,leader,'accept');
  const guide=(await center(p.id)).guide!;
  expect(guide.paths.some(p=>p.id==='edicion')).toBe(false);
  expect(guide.paths.find(p=>p.id==='direccion_creativa')).toMatchObject({waitingFor:'Líder Creativo',canOperate:false,assignee:'lider_creativo'});
  expect(guide.paths.find(p=>p.id==='direccion_creativa')?.assignedAt).toBeTruthy();
  expect(guide.paths.find(p=>p.id==='correccion')).toMatchObject({canOperate:true,waitingFor:null});
  const facts=await projectWorkflowFacts(p.id);expect(facts.correction).toHaveLength(0);
 });
 it('una asignación sigue nueva al consultarla y deja de serlo con el inicio efectivo de gestión',async()=>{
  const p=await fixture();
  await db.insert(projectAssignments).values({proyectoId:p.id,tipo:'especialista',usuarioId:specialist,asignadoPorId:chief});
  const read=()=>call(specialist,'GET','/proyectos/guia-inicio');
  const before=(await read()).json<OperationHome>();
  expect(before.newAssignments.some(i=>i.id===p.id)).toBe(true);
  expect((await read()).json<OperationHome>().newAssignments.some(i=>i.id===p.id)).toBe(true);
  const [prep]=await db.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,p.id));
  expect(prep?.recibidoEn??null).toBeNull();
  expect((await center(p.id)).guide!.paths.find(p=>p.id==='preparacion_inicial')?.progress).toMatchObject({label:'Bienvenida',tone:'success'});
  const started=await call(specialist,'PATCH',`/proyectos/${p.id}/preparacion-inicial`,{recibidoEn:new Date().toISOString()});
  expect(started.statusCode,started.body).toBe(200);
  expect((await center(p.id)).guide!.paths.find(p=>p.id==='preparacion_inicial')?.progress?.label).toBe('Crear carpetas');
  const after=(await read()).json<OperationHome>();
  expect(after.newAssignments.some(i=>i.id===p.id)).toBe(false);expect(after.actions.some(i=>i.project.id===p.id&&i.process.id==='preparacion_inicial')).toBe(true);
 });
 it('cada capítulo conserva su turno y el portafolio comparte los estados de entrega y feedback de la guía',async()=>{
  const p=await fixture(true);
  await call(specialist,'POST',`/proyectos/${p.id}/solicitar-editor`);
  await call(chiefEditor,'PATCH',`/proyectos/${p.id}/editor`,{editorId:editor});
  for(const numero of [1,2]) {
   await crearCapitulo(p.id,numero,editor);
   await actualizarCapituloEditor(p.id,numero,{fechaInicioEditor:'2026-11-18',fechaEntregaEditor:'2026-11-19'},editor);
  }
  const edition=async()=> (await center(p.id)).guide!.paths.find(p=>p.id==='edicion')!;
  expect((await edition()).chapters).toMatchObject([
   {chapter:1,label:'Editor entregó el capítulo 1',detail:'Pendiente de envío al Autor para revisión'},
   {chapter:2,label:'Editor entregó el capítulo 2',detail:'Pendiente de envío al Autor para revisión'},
  ]);
  await actualizarCapituloAutor(p.id,1,{fechaEnvioAutor:'2026-11-20'},specialist);
  await actualizarCapituloAutor(p.id,2,{fechaEnvioAutor:'2026-11-20',fechaRespuestaReal:'2026-11-21'},specialist);
  const path=await edition();
  expect(path.chapters).toMatchObject([
   {chapter:1,label:'Editor envió el capítulo 1 al Autor',detail:'Esperando feedback del Autor',tone:'waiting'},
   {chapter:2,label:'Autor devolvió el capítulo 2 con feedback',detail:'Esperando ajustes del Editor',tone:'waiting'},
  ]);
  expect(path.progress?.label).toBe('2 capítulos en seguimiento');
  const portfolio=(await call(specialist,'GET','/proyectos/guia-portafolio')).json<GuidedPortfolio>();
  const row=portfolio.items.find(i=>i.id===p.id)!;
  expect(row.mainProcess?.chapters).toEqual(path.chapters);
  expect(row.mainProcess?.progress).toEqual(path.progress);
  expect((await center(p.id,chief)).guide!.paths.find(p=>p.id==='edicion')?.chapters).toEqual(path.chapters);
 });
 it('Inicio cuenta toda la cartera sin paginar, respeta ámbito y mantiene consultas constantes',async()=>{
  const firstProject=await fixture();
  await db.insert(projectAssignments).values({proyectoId:firstProject.id,tipo:'especialista',usuarioId:specialist,asignadoPorId:chief});
  const foreign=await crearProyectoDePrueba({especialistaId:other});
  const spy=vi.spyOn(pool,'query');
  try{
   const first=await call(specialist,'GET','/proyectos/guia-inicio');expect(first.statusCode,first.body).toBe(200);const count=spy.mock.calls.length;
   for(let i=0;i<11;i++){const p=await fixture();await db.insert(projectAssignments).values({proyectoId:p.id,tipo:'especialista',usuarioId:specialist,asignadoPorId:chief});}
   spy.mockClear();const second=await call(specialist,'GET','/proyectos/guia-inicio');expect(second.statusCode,second.body).toBe(200);
   expect(spy.mock.calls.length).toBe(count);const home=second.json<OperationHome>();
   expect(home.summary.active).toBe(12);expect(home.newAssignments).toHaveLength(12);expect(home.newAssignments.some(p=>p.id===foreign.id)).toBe(false);
   expect((await call(editor,'GET','/proyectos/guia-inicio')).statusCode).toBe(403);
  }finally{spy.mockRestore();}
 });
 it('un atraso de feedback identifica al Autor y permanece en esperas, no en acciones del Especialista',async()=>{
  const p=await fixture(true);
  await call(specialist,'POST',`/proyectos/${p.id}/solicitar-editor`);await call(chiefEditor,'PATCH',`/proyectos/${p.id}/editor`,{editorId:editor});
  await crearCapitulo(p.id,3,editor);
  await db.update(capitulos).set({fechaEntregaEditor:'2020-01-01',fechaEnvioAutor:'2020-01-02',fechaPautadaFeedback:'2020-01-05'}).where(eq(capitulos.proyectoId,p.id));
  const home=(await call(specialist,'GET','/proyectos/guia-inicio')).json<OperationHome>();
  expect(home.risks.some(r=>r.processId==='edicion'&&r.message.includes('Autor'))).toBe(true);
  expect(home.waiting.find(w=>w.process.id==='edicion')).toMatchObject({overdue:true,process:{waitingFor:'Autor',waitingSince:'2020-01-02',dueAt:'2020-01-05T04:00:00.000Z'}});
  expect(home.actions.some(a=>a.process.id==='edicion')).toBe(false);
 });
 it('Diseño ofrece el siguiente entregable y tres archivos recibidos no ocultan la espera de aprobación',async()=>{
  const p=await fixture(true);
  await db.update(servicios).set({codigo:'SE',nombre:'Sello editorial'}).where(eq(servicios.id,p.servicioId));
  await db.update(proyectos).set({tituloDefinitivo:'Diseño QA',subtituloDefinitivo:'Subtítulo aprobado'}).where(eq(proyectos.id,p.id));
  const [cw]=await db.insert(workItems).values({proyectoId:p.id,tipo:'direccion_creativa',estado:'completado'}).returning();
  const [creative]=await db.insert(direccionesCreativas).values({proyectoId:p.id,workItemId:cw!.id,tipo:'concepto_portada',resultadoFinal:'aprobado',briefEnlace:'https://example.test/brief',fechaBriefAprobadoAutor:'2026-01-01',recursoImagenUrl:'https://example.test/image',recursoConceptoPdfUrl:'https://example.test/concept'}).returning();
  const [ficha]=await db.select().from(fichasTrazabilidad).where(eq(fichasTrazabilidad.proyectoId,p.id));
  await db.insert(fichaDisenoPropuestas).values({fichaId:ficha!.id,direccionCreativaId:creative!.id,fechaAprobadaRrpp:'2026-01-01',fechaAprobadaAutor:'2026-01-01'});
  const [sw]=await db.insert(workItems).values({proyectoId:p.id,tipo:'diseno',businessKey:'muestra_diagramacion',estado:'completado'}).returning();
  const [sample]=await db.insert(disenos).values({proyectoId:p.id,workItemId:sw!.id,tipo:'muestra_diagramacion',direccionCreativaId:creative!.id,solicitudKey:randomUUID(),fuenteUrl:'https://example.test/source',externalProviderEmail:'design@example.test',cerradoEn:new Date(),solicitadoEn:new Date('2026-01-01T12:00:00Z')}).returning();
  const [version]=await db.insert(disenoVersiones).values({disenoId:sample!.id,numero:0,entregaKey:randomUUID(),enlace:'https://example.test/sample',enviadaAutorEn:new Date(),aprobadaAutorEn:new Date()}).returning();
  expect((await center(p.id)).guide!.paths.find(p=>p.id==='diseno')).toMatchObject({canOperate:true,action:{designType:'cubierta_extendida'},currentStep:'Solicitar cubierta extendida'});
  for(const type of ['cubierta_extendida','diagramacion']){
   const [w]=await db.insert(workItems).values({proyectoId:p.id,tipo:'diseno',businessKey:type,estado:'en_progreso'}).returning();
   const [d]=await db.insert(disenos).values({proyectoId:p.id,workItemId:w!.id,tipo:type,direccionCreativaId:creative!.id,solicitudKey:randomUUID(),fuenteUrl:'https://example.test/source',externalProviderEmail:'design@example.test'}).returning();
   await db.insert(disenoVersiones).values({disenoId:d!.id,numero:0,entregaKey:randomUUID(),enlace:'https://example.test/'+type});
  }
  await db.update(disenos).set({cerradoEn:null}).where(eq(disenos.id,sample!.id));
  await db.update(disenoVersiones).set({aprobadaAutorEn:null}).where(eq(disenoVersiones.id,version!.id));
  expect((await center(p.id)).guide!.paths.find(p=>p.id==='diseno')).toMatchObject({state:'Esperando tercero',waitingFor:'Autor',canOperate:false});
 });
 it('la respuesta solicitada por Jefatura vuelve al paso de Corrección y al reenviar pasa a espera',async()=>{
  const p=await fixture(true);
  const correction=await call(specialist,'POST',`/proyectos/${p.id}/correcciones`,{alcance:'tripa_completa',paginas:130});
  expect(correction.statusCode,correction.body).toBe(201);
  const facts=await projectWorkflowFacts(p.id),decision=facts.decisions[0]!;
  expect(decision).toBeDefined();
  const ask=await call(chief,'POST',`/decisiones/${decision.id}/solicitar-info`,{mensaje:'Necesito la justificación de la extensión antes de revisar.',expectedVersion:decision.version});
  expect(ask.statusCode,ask.body).toBe(200);
  const guide=(await center(p.id)).guide!;
  expect(guide.paths.find(p=>p.id==='correccion')).toMatchObject({canOperate:true,waitingFor:null,action:{kind:'decision_response',targetId:decision.id}});
  const updated=(await projectWorkflowFacts(p.id)).decisions[0]!;
  const reply=await call(specialist,'POST',`/decisiones/${decision.id}/responder-info`,{mensaje:'La extensión contempla entrevistas documentadas y anexos del Autor.',expectedVersion:updated.version});
  expect(reply.statusCode,reply.body).toBe(200);
  expect((await center(p.id)).guide!.paths.find(p=>p.id==='correccion')).toMatchObject({canOperate:false,waitingFor:'Jefatura'});
  expect((await center(p.id,chief)).guide!.supervisionActions.some(a=>a.id===decision.id)).toBe(true);
 });
 it('la configuración del servicio gobierna la convergencia; solvencia bloquea liberación y permite preparar',async()=>{
  const p=await fixture(true);
  const [phase]=await db.insert(fases).values({codigo:'revision_servicio',nombre:'Revisión especial del servicio'}).returning();
  await db.insert(servicioFases).values({servicioId:p.servicioId,faseId:phase!.id,orden:1});
  await db.update(proyectos).set({gateFinancieroRequerido:true,solvenciaEstado:'Pendiente'}).where(eq(proyectos.id,p.id));
  const url=`/fichas-trazabilidad/${p.id}/documental/diseno`;
  expect((await call(specialist,'PATCH',url,{datos:{paqueteFinalCargado:true}})).statusCode).toBe(409);
  await db.insert(workItems).values({proyectoId:p.id,tipo:'revision_servicio',estado:'completado'});
  let gate=(await center(p.id)).guide!.finalPackage;
  expect(gate.canPrepare).toBe(true); expect(gate.canRelease).toBe(false); expect(gate.requirements.map(r=>r.label)).toEqual(['Revisión especial del servicio']);
  expect((await call(specialist,'PATCH',url,{datos:{paqueteFinalEntrega:'2026-11-13'}})).statusCode).toBe(409);
  const prepared=await call(specialist,'PATCH',url,{datos:{paqueteFinalCargado:true}});
  expect(prepared.statusCode,prepared.body).toBe(200);
  gate=(await center(p.id)).guide!.finalPackage; expect(gate.prepared).toBe(true); expect(gate.canRelease).toBe(false);
  expect((await call(specialist,'PATCH',url,{datos:{paqueteFinalEntrega:'2026-11-13'}})).statusCode).toBe(409);
  await db.update(proyectos).set({solvenciaEstado:'Solvente'}).where(eq(proyectos.id,p.id));
  expect((await center(p.id)).guide!.finalPackage.canRelease).toBe(true);
  expect((await call(specialist,'PATCH',url,{datos:{paqueteFinalEntrega:'2026-11-13'}})).statusCode).toBe(200);
 });
});
