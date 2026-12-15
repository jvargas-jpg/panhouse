/** User-requested local restart as Sello Editorial, preserving intake and audit. Never calls Drive. */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { db, pool } from '../server/db/client.js';
import { env } from '../server/config/env.js';
import * as s from '../server/db/schema/index.js';
import { synchronizePlanning } from '../server/helpers/planning/synchronize.js';
import { projectWorkflowFacts } from '../server/helpers/finalPackage.js';
import { projectPlanning } from '../server/helpers/planning/projectPlan.js';
import { evaluarPreparacionComercial } from '../server/helpers/preparacionComercial.js';
import { evaluarPreparacionRrpp } from '../server/helpers/preparacionRrpp.js';
import { obtenerCommandCenter } from '../server/helpers/projectCommandCenter.js';
import { obtenerQuickViewJefatura } from '../server/helpers/jefaturaProyectos.js';
import { obtenerIngresoRrpp } from '../server/helpers/rrppIngresos.js';
import { authorProjects, authorUpcomingMeetings } from '../server/helpers/authorPortal.js';
import { INITIAL_PREPARATION_DOCUMENTS } from '../shared/preparationDocuments.js';
import { proyectarIngreso } from '../shared/planificacion.js';

const id = '780af42e-f864-4938-9a63-2117055698f8';
const specialistId = '8fc4a874-a4f7-4c47-a571-cdc636055b10';
const action = 'PROYECTO_REINICIADO_DESDE_CERO';
const resetKey = 'jhosep-sello-2026-12-15';
type Edge = { child: string; column: string; parent: string; parentColumn: string };

async function main() {
 const target = new URL(env.DATABASE_URL);
 assert(env.NODE_ENV === 'development' && ['localhost','127.0.0.1'].includes(target.hostname) && target.pathname === '/panhouse', 'Only local development panhouse is allowed');
 const [p] = await db.select().from(s.proyectos).where(eq(s.proyectos.id,id));
 assert(p?.codigo === '12E469' && p.autorId === '860c8738-fe6c-43e3-b0c5-5ffe0b71f4aa', 'Project scope changed');
 const [author] = await db.select({ id:s.users.id,nombre:s.users.nombre,rol:s.users.rol,autorId:s.users.autorId }).from(s.users).where(eq(s.users.autorId,p.autorId));
 const [lisa] = await db.select({ id:s.users.id,nombre:s.users.nombre,rol:s.users.rol,activo:s.users.activo }).from(s.users).where(eq(s.users.id,specialistId));
 const [sello] = await db.select().from(s.servicios).where(and(eq(s.servicios.codigo,'SE'),eq(s.servicios.activo,true)));
 assert(author?.nombre === 'Jhosep Vargas' && author.rol === 'autor' && lisa?.activo && lisa.nombre === 'Lisa Demo' && lisa.rol === 'especialista' && sello && p.jefeAreaId, 'Author, specialist or catalog changed');
 const [oldFicha] = await db.select().from(s.fichasTrazabilidad).where(eq(s.fichasTrazabilidad.proyectoId,id));
 assert(oldFicha, 'Missing intake');
 const keepIntake = (f: typeof oldFicha) => Object.fromEntries(Object.entries(f).filter(([key]) => /^(ingreso|matriz)/.test(key) || ['capitulosPactados','paginasPactadas','criterioExtra','condicionesEspeciales','fechaDeseadaCulminacion','temaGeneral','posibleTituloLibro','coleccionPanhouse','tonoEstilo','publicoSexo','publicoEdad','publicoPerfil','propositoSocial','objetivoComercial'].includes(key)));
 const now = new Date(), today = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const projected = proyectarIngreso(sello,{ingresoFechaIngreso:today,ingresoServicioSubtipoCrudo:null})!.fechaFinComprometida.toISOString().slice(0,10);
 const preview = {project:p.codigo,author:author.nombre,service:'Sello Editorial',specialist:lisa.nombre,start:today,projectedEnd:projected,reset:'All production, preparation, approvals, meetings and workspace links',driveFilesDeleted:false};
 if (!process.argv.includes('--apply')) { console.log(JSON.stringify({mode:'preview',...preview},null,2)); return; }
 assert.equal(today,'2026-12-15','This dated reset must be reviewed before reuse');
 const prior = await db.select({id:s.auditLogs.id}).from(s.auditLogs).where(and(eq(s.auditLogs.proyectoId,id),eq(s.auditLogs.accion,action),sql`${s.auditLogs.detalles}->>'resetKey'=${resetKey}`));
 assert.equal(prior.length,0,'Restart already applied; review before repeating');
 const backupDir = join(process.env.USERPROFILE!,'.codex','backups','panhouse','jhosep-sello-'+now.toISOString().replace(/[:.]/g,'-'));
 await mkdir(backupDir,{recursive:true});
 const dump = spawnSync('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['-h',target.hostname,'-p',target.port||'5432','-U',decodeURIComponent(target.username),'-d',target.pathname.slice(1),'-Fc','-f',join(backupDir,'before-restart.dump')],{env:{...process.env,PGPASSWORD:decodeURIComponent(target.password)},encoding:'utf8',windowsHide:true});
 assert.equal(dump.status,0,'Backup failed: '+dump.stderr);
 console.log('Backup created; applying scoped transaction.');
 await db.transaction(async tx => {
  await tx.execute(sql`set local lock_timeout='10s'`);
  for (const key of ['panhouse:google-drive',`workspace:${id}`]) {
   const lock = await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended(${key},0)) acquired`);
   assert(lock.rows[0]?.acquired,'Drive operation active; retry after completion');
  }
  const [current] = await tx.select().from(s.proyectos).where(eq(s.proyectos.id,id)).for('update');
  assert.equal(current!.updatedAt.getTime(),p.updatedAt.getTime(),'Project changed during inspection');
  await tx.select({id:s.authorMailOutbox.id}).from(s.authorMailOutbox).where(eq(s.authorMailOutbox.projectId,id)).for('update');
  const columns = (await tx.execute(sql`select table_name,column_name from information_schema.columns where table_schema='public'`)).rows as {table_name:string;column_name:string}[];
  const tables = (await tx.execute(sql`select tablename from pg_tables where schemaname='public' order by tablename`)).rows.map(r=>String(r.tablename));
  const edges = (await tx.execute(sql`select distinct tc.table_name child,kcu.column_name "column",ccu.table_name parent,ccu.column_name "parentColumn" from information_schema.referential_constraints rc join information_schema.table_constraints tc on tc.constraint_name=rc.constraint_name and tc.constraint_schema=rc.constraint_schema join information_schema.key_column_usage kcu on kcu.constraint_name=tc.constraint_name and kcu.constraint_schema=tc.constraint_schema join information_schema.constraint_column_usage ccu on ccu.constraint_name=rc.unique_constraint_name and ccu.constraint_schema=rc.unique_constraint_schema where tc.table_schema='public'`)).rows as Edge[];
  const hasId = (table:string) => columns.some(c=>c.table_name===table && c.column_name==='id');
  // Follow incoming foreign keys to identify every owned descendant, including files and revisions.
  const scope = new Map<string,Set<string>>([['proyectos',new Set([id])]]);
  const keys = new Map<string,Map<string,Set<string>>>([['proyectos',new Map([['id',new Set([id])]])]]);
  let changed = true;
  while (changed) {
   changed = false;
   for (const e of edges) {
    const parent = keys.get(e.parent)?.get(e.parentColumn);
    if (!parent?.size) continue;
    const referenced = [...new Set([...edges.filter(x=>x.parent===e.child).map(x=>x.parentColumn),...(hasId(e.child)?['id']:[])])];
    if (!referenced.length) continue;
    const rows = (await tx.execute(sql`select ${sql.join(referenced.map(c=>sql`${sql.identifier(c)}::text ${sql.identifier(c)}`),sql`, `)} from ${sql.identifier(e.child)} where ${sql.identifier(e.column)}::text=any(${sql.param([...parent])}::text[])`)).rows;
    const child = keys.get(e.child) ?? new Map<string,Set<string>>();
    for (const column of referenced) {
     const values = child.get(column) ?? new Set<string>();
     for (const r of rows) if (r[column]!=null && !values.has(String(r[column]))) {values.add(String(r[column]));changed=true;}
     child.set(column,values);
    }
    keys.set(e.child,child);
    if (child.has('id')) scope.set(e.child,child.get('id')!);
   }
  }
  const direct = edges.filter(e=>e.parent==='proyectos');
  for (const e of direct) {
   const ids = scope.get(e.child);
   if (!ids?.size) continue;
   const r = await tx.execute(sql`select count(*)::int n from ${sql.identifier(e.child)} where id=any(${sql.param([...ids])}::uuid[]) and ${sql.identifier(e.column)} is distinct from ${id}::uuid`);
   assert.equal(r.rows[0]?.n,0,'Cross-project dependency in '+e.child);
  }
  const unaffected = async () => {
   const fingerprints:Record<string,unknown> = {};
   for (const table of tables) {
    const ids = scope.get(table);
    const projectEdge = direct.find(e=>e.child===table);
    const descendantConditions = edges.filter(e=>e.child===table).flatMap(e=>{
     const values=keys.get(e.parent)?.get(e.parentColumn);
     return values?.size ? [sql`${sql.identifier(e.column)}::text=any(${sql.param([...values])}::text[])`] : [];
    });
    const where = ['pagos','proyectos_autores'].includes(table) ? sql``
     : projectEdge ? sql`where ${sql.identifier(projectEdge.column)} is distinct from ${id}::uuid`
     : descendantConditions.length ? sql`where not coalesce((${sql.join(descendantConditions,sql` or `)}),false)`
     : ids?.size && hasId(table) ? sql`where id::text <> all(${sql.param([...ids])}::text[])` : sql``;
    fingerprints[table] = (await tx.execute(sql`select md5(coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text,'[]')) fingerprint from ${sql.identifier(table)} t ${where}`)).rows[0]?.fingerprint;
   }
   return fingerprints;
  };
  const before = await unaffected();
  const auditFingerprint = async () => (await tx.execute(sql`select md5(jsonb_agg(to_jsonb(t) order by id)::text) value from audit_logs t where id=any(${sql.param([...scope.get('audit_logs')!])}::uuid[])`)).rows[0]?.value;
  const originalAudit = await auditFingerprint();
  // Immutable audit rows and delivered mail remain as history. End and detach old assignments.
  await tx.update(s.projectAssignments).set({finalizadoEn:now,motivoFin:'Reinicio completo solicitado: Sello Editorial con Lisa'}).where(and(eq(s.projectAssignments.proyectoId,id),ne(s.projectAssignments.tipo,'jefe_area'),isNull(s.projectAssignments.finalizadoEn)));
  await tx.update(s.projectAssignments).set({workItemId:null}).where(and(eq(s.projectAssignments.proyectoId,id),ne(s.projectAssignments.tipo,'jefe_area')));
  await tx.delete(s.authorMailOutbox).where(and(eq(s.authorMailOutbox.projectId,id),isNull(s.authorMailOutbox.sentAt)));
  // Break the nullable validation/version cycle before removing production records.
  await tx.execute(sql`update diseno_versiones set calidad_fase_id=null where diseno_id in (select id from disenos where proyecto_id=${id})`);
  await tx.execute(sql`delete from ficha_calidad_fases where ficha_id=${oldFicha.id}`);
  const keep = new Set(['audit_logs','author_mail_outbox','pagos','proyectos_autores','project_assignments']);
  let pending = direct.filter(e=>!keep.has(e.child));
  const removed:Record<string,number> = {};
  while (pending.length) {
   let progress=false;
   const retry:Edge[]=[];
   for (const e of pending) {
    await tx.execute(sql`savepoint restart_child`);
    try {
     const r = await tx.execute(sql`delete from ${sql.identifier(e.child)} where ${sql.identifier(e.column)}=${id}`);
     removed[e.child]=r.rowCount??0;progress=true;
     await tx.execute(sql`release savepoint restart_child`);
    } catch (error:any) {
     await tx.execute(sql`rollback to savepoint restart_child`);await tx.execute(sql`release savepoint restart_child`);
     if (error.code!=='23503') throw error;
     retry.push(e);
    }
   }
   assert(progress,'Unresolved dependencies: '+retry.map(e=>e.child).join(','));pending=retry;
  }
  await tx.insert(s.fichasTrazabilidad).values({id:oldFicha.id,proyectoId:id,...keepIntake(oldFicha),ingresoServicioSubtipoCrudo:null,ingresoFechaIngreso:today,ingresoFechaCierre:projected,matrizFechaReunionCreativa:null});
  await tx.update(s.proyectos).set({servicioId:sello.id,estado:'en_proceso',categoriaStandBy:null,especialistaId:lisa.id,editorId:null,correctorId:null,disenadorId:null,
   fechaProgramadaInicio:today,fechaProcesoIngreso:today,fechaFinProyectada:projected,fechaRealInicio:null,tituloDefinitivo:null,subtituloDefinitivo:null,subtituloEstado:null,audiocapitulosContinuadoEn:null,crudoTripaAutor:null,selloTripaAutor:null,titulo:null,manuscritoUrl:null,
   fechaExtraccionContenido:null,fechaCreacionContenido:null,fechaFeedbackTripa:null,fechaAsignacionCorreccion:null,fechaAsignacionDiseno:null,fechaTripaDiagramada:null,fechaAprobacionFinal:null,
   expressDecision:null,expressFechaEstandar:null,expressFechaDeseada:null,expressDecididoPorId:null,expressDecididoEn:null,expressMotivo:null,
   notificadoRrpp:true,notificadoJefatura:true,propuestaPortadaUrl:null,portadaDecisionAutor:'pendiente',portadaFeedback:null}).where(eq(s.proyectos.id,id));
  await tx.insert(s.projectAssignments).values({proyectoId:id,tipo:'especialista',usuarioId:lisa.id,asignadoPorId:p.jefeAreaId,asignadoEn:now});
  await tx.insert(s.preparacionesProyecto).values({proyectoId:id});
  await tx.insert(s.workItems).values([
   {proyectoId:id,tipo:'intake_rrpp',estado:'completado',fechaInicioReal:today,fechaFinReal:today},
   {proyectoId:id,tipo:'asignacion_especialista',estado:'completado',fechaInicioReal:today,fechaFinReal:today},
   {proyectoId:id,tipo:'preparacion_inicial',estado:'pendiente'},
  ]);
  await tx.insert(s.notificaciones).values([
   {proyectoId:id,rolDestino:'especialista',usuarioDestinoId:lisa.id,mensaje:`Se te asignó el proyecto reiniciado #${p.codigo} de Jhosep Vargas: Sello Editorial. Preparación pendiente de comenzar.`,targetPath:`/proyectos/${id}/operacion`},
   {proyectoId:id,rolDestino:'jefe_area',usuarioDestinoId:p.jefeAreaId,mensaje:`Proyecto #${p.codigo} reiniciado como Sello Editorial y asignado a Lisa. Comercial y RRPP completos.`,targetPath:`/proyectos/${id}`},
  ]);
  await tx.insert(s.auditLogs).values({actorId:null,accion:action,entityType:'proyecto',entityId:id,proyectoId:id,createdAt:now,detalles:{requestedBy:'Usuario local',resetKey,previousServiceId:p.servicioId,newServiceId:sello.id,subtipo:null,specialistId:lisa.id,backupDir,removed,driveFilesDeleted:false}});
  await synchronizePlanning(tx,id,action,now.toISOString());
  const facts = await projectWorkflowFacts(id,tx),plan = projectPlanning(facts,now.toISOString());
  assert(evaluarPreparacionComercial({...facts.p,...facts.traceability[0]!,autores:[{id:p.autorId}]}).listoParaRrpp,'Commercial intake incomplete');
  assert(evaluarPreparacionRrpp(facts.traceability[0]!,facts.serviceCode).listoParaJefatura,'RRPP intake incomplete');
  assert.equal(facts.serviceCode,'SE');assert.equal(facts.traceability[0]!.ingresoServicioSubtipoCrudo,null);
  assert.equal(facts.chapters.length+facts.extraction.length+facts.correction.length+facts.designs.length+facts.approvals.length+facts.creative.length,0,'Production survived');
  assert.equal(facts.works.length,3);assert(!plan.activities.some(a=>a.processId==='edicion'),'Sello has an editing phase');assert.equal(facts.timelineEvents.length,0);
  assert.equal(plan.serviceDurationDays,sello.plazoComercialDias??sello.plazoDias);assert(!plan.activities.some(a=>a.isLate),'A restarted clock is overdue');
  assert.equal(await auditFingerprint(),originalAudit,'Immutable audit history changed');
  assert.deepEqual(await unaffected(),before,'Unrelated data changed; rolling back');
  console.log('Transaction verified: production cleared; unrelated data unchanged.');
 });
 const center = await obtenerCommandCenter(id,lisa),chief = await obtenerQuickViewJefatura(id),rrpp = await obtenerIngresoRrpp(id);
 assert.equal(center.preparacion.recibidoEn,null);assert.equal(center.preparacion.primerContactoEn,null);
 assert.equal(center.preparacion.workspace.status,'NOT_CONFIGURED');
 assert(INITIAL_PREPARATION_DOCUMENTS.every(d=>!center.preparacion[d.field]));
 assert.equal(chief?.proyecto.servicio.nombre,sello.nombre);assert.equal(chief?.proyecto.especialista?.id,lisa.id);
 assert.equal(chief?.contexto.comercial,'Completo');assert.equal(chief?.contexto.rrpp,'Completo');
 assert.equal(rrpp?.servicio.codigo,'SE');assert.equal(rrpp?.datos.ingresoServicioSubtipoCrudo,null);
 assert.equal((await authorUpcomingMeetings(author,id)).length,0);
 assert.equal((await authorProjects(author)).find(p=>p.id===id)?.stage,0);
 const result={...preview,preparation:'Bienvenida; pendiente de comenzar',files:'0/7',workspace:'NOT_CONFIGURED',commercial:'Completo',rrpp:'Completo',chiefView:chief!.proyecto.servicio.nombre,unrelatedDataUnchanged:true,backupDir};
 await writeFile(join(backupDir,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}
main().finally(()=>pool.end());
