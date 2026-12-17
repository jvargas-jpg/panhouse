/** User-requested full preparation restart after deleting Jhosep's project folder. */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db, pool } from '../server/db/client.js';
import { env } from '../server/config/env.js';
import * as s from '../server/db/schema/index.js';
import { obtenerEspecialistaActual } from '../server/helpers/carga.js';
import { projectWorkflowFacts } from '../server/helpers/finalPackage.js';
import { synchronizePlanning } from '../server/helpers/planning/synchronize.js';
import { projectPlanning } from '../server/helpers/planning/projectPlan.js';
import { evaluarPreparacionComercial } from '../server/helpers/preparacionComercial.js';
import { evaluarPreparacionRrpp } from '../server/helpers/preparacionRrpp.js';
import { workspaceSummaries } from '../server/modules/project-workspaces/queries.js';
import { INITIAL_PREPARATION_DOCUMENTS } from '../shared/preparationDocuments.js';
import { closeInitialMeetingNotice } from '../server/helpers/primerContacto.js';
import { obtenerCommandCenter } from '../server/helpers/projectCommandCenter.js';
import { authorProjects, authorUpcomingMeetings } from '../server/helpers/authorPortal.js';

const id='780af42e-f864-4938-9a63-2117055698f8',authorId='860c8738-fe6c-43e3-b0c5-5ffe0b71f4aa',specialistId='8fc4a874-a4f7-4c47-a571-cdc636055b10';
async function main(){
 const target=new URL(env.DATABASE_URL);
 assert(env.NODE_ENV==='development'&&['localhost','127.0.0.1'].includes(target.hostname)&&target.pathname==='/panhouse','Only the local development demo database is allowed');
 const [p]=await db.select().from(s.proyectos).where(eq(s.proyectos.id,id));
 const [author]=await db.select({id:s.users.id,email:s.users.email,nombre:s.users.nombre,rol:s.users.rol,autorId:s.users.autorId}).from(s.users).where(eq(s.users.autorId,authorId));
 const [lisa]=await db.select({id:s.users.id,nombre:s.users.nombre,rol:s.users.rol}).from(s.users).where(eq(s.users.id,specialistId));
 assert(p?.codigo==='12E469'&&p.autorId===authorId&&p.especialistaId===specialistId&&p.estado==='en_proceso','Project scope changed');
 assert(author?.nombre==='Jhosep Vargas'&&author.rol==='autor'&&lisa?.nombre==='Lisa Demo'&&lisa.rol==='especialista','Account scope changed');
 const [oldWorkspace]=await db.select().from(s.projectDriveWorkspaces).where(eq(s.projectDriveWorkspaces.projectId,id));
 if(!process.argv.includes('--apply')){console.log(JSON.stringify({mode:'preview',project:p.codigo,author:author.nombre,specialist:lisa.nombre,workspace:oldWorkspace?.status??'NOT_CONFIGURED',action:'Restart preparation, folders, meeting, notices and specialist clock for this project only'},null,2));return;}
 const now=new Date(),asOf=now.toISOString(),batch='JHOSEP_REINICIO_CARPETA_'+asOf;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const backupDir=join(process.env.USERPROFILE!,'.codex','backups','panhouse','jhosep-full-restart-'+asOf.replace(/[:.]/g,'-'));
 await mkdir(backupDir,{recursive:true});
 const backup=spawnSync('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['-h',target.hostname,'-p',target.port||'5432','-U',decodeURIComponent(target.username),'-d',target.pathname.slice(1),'-Fc','-f',join(backupDir,'before-restart.dump')],{env:{...process.env,PGPASSWORD:decodeURIComponent(target.password)},encoding:'utf8',windowsHide:true});
 assert.equal(backup.status,0,'Backup failed: '+backup.stderr);
 await db.transaction(async tx=>{
  for(const key of ['panhouse:google-drive',`workspace:${id}`]){const lock=await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended(${key},0)) acquired`);assert(lock.rows[0]?.acquired,'A Drive operation is active; retry after it finishes');}
  await tx.select({id:s.proyectos.id}).from(s.proyectos).where(eq(s.proyectos.id,id)).for('update');
  assert.equal(await obtenerEspecialistaActual(id,p.especialistaId,tx),specialistId,'Specialist assignment changed');
  const works=await tx.select().from(s.workItems).where(eq(s.workItems.proyectoId,id));
  assert(works.every(w=>['intake_rrpp','asignacion_especialista','preparacion_inicial'].includes(w.tipo)),'Later production work exists');
  const initialFacts=await projectWorkflowFacts(id,tx);
  assert.equal(initialFacts.chapters.length+initialFacts.extraction.length+initialFacts.correction.length+initialFacts.designs.length+initialFacts.approvals.length+initialFacts.creative.length,0,'Later production records exist');
  for(const table of ['solicitudes_area','approval_requests','author_documents','reuniones_extraccion']){
   const col=['approval_requests','author_documents'].includes(table)?'project_id':'proyecto_id';
   const r=await tx.execute(sql`select count(*)::int total from ${sql.identifier(table)} where ${sql.identifier(col)}=${id}`);assert.equal(r.rows[0]?.total,0,'Unexpected downstream records in '+table);
  }
  const unchanged=async()=>{
   const data:Record<string,unknown>={};
   for(const [table,column]of [['proyectos','id'],['preparaciones_proyecto','proyecto_id'],['project_drive_workspaces','project_id'],['project_workspace_requests','project_id'],['planning_time_segments','project_id'],['project_assignments','proyecto_id'],['notificaciones','proyecto_id'],['work_items','proyecto_id'],['author_mail_outbox','project_id']]){
    const r=await tx.execute(sql`select to_jsonb(t) data from ${sql.identifier(table!)} t where ${sql.identifier(column!)} is distinct from ${id}::uuid order by to_jsonb(t)::text`);data[table!]=r.rows;
   }
   for(const table of ['fichas_trazabilidad','autores','pagos','proyectos_autores','author_documents','usuarios'])data[table]=(await tx.execute(sql`select to_jsonb(t) data from ${sql.identifier(table)} t order by to_jsonb(t)::text`)).rows;
   return JSON.stringify(data);
  };
  const before=await unchanged();
  const [oldPrep]=await tx.select().from(s.preparacionesProyecto).where(eq(s.preparacionesProyecto.proyectoId,id));
  const [currentWorkspace]=await tx.select().from(s.projectDriveWorkspaces).where(eq(s.projectDriveWorkspaces.projectId,id));
  assert.equal(currentWorkspace?.id,oldWorkspace?.id,'Workspace changed since inspection');
  await closeInitialMeetingNotice(tx,id,'El proyecto fue reiniciado a petición del usuario.');
  await tx.delete(s.projectWorkspaceRequests).where(eq(s.projectWorkspaceRequests.projectId,id));
  await tx.delete(s.projectDriveWorkspaces).where(eq(s.projectDriveWorkspaces.projectId,id));
  await tx.delete(s.planningTimeSegments).where(eq(s.planningTimeSegments.projectId,id));
  await tx.delete(s.preparacionesProyecto).where(eq(s.preparacionesProyecto.proyectoId,id));
  await tx.delete(s.notificaciones).where(eq(s.notificaciones.proyectoId,id));
  const active=await tx.select().from(s.projectAssignments).where(and(eq(s.projectAssignments.proyectoId,id),eq(s.projectAssignments.tipo,'especialista'),isNull(s.projectAssignments.workItemId),isNull(s.projectAssignments.finalizadoEn)));
  for(const assignment of active)await tx.update(s.projectAssignments).set({finalizadoEn:now,motivoFin:'Reinicio de pruebas solicitado tras eliminar la carpeta de Jhosep'}).where(eq(s.projectAssignments.id,assignment.id));
  await tx.insert(s.projectAssignments).values({proyectoId:id,tipo:'especialista',usuarioId:specialistId,asignadoEn:now});
  await tx.update(s.proyectos).set({estado:'en_proceso',categoriaStandBy:null,especialistaId:specialistId,editorId:null,correctorId:null,disenadorId:null,fechaProgramadaInicio:today,fechaRealInicio:null,tituloDefinitivo:null,subtituloDefinitivo:null,subtituloEstado:null,audiocapitulosContinuadoEn:null,crudoTripaAutor:null,selloTripaAutor:null,manuscritoUrl:null,fechaExtraccionContenido:null,fechaCreacionContenido:null,fechaFeedbackTripa:null,fechaAsignacionCorreccion:null,fechaAsignacionDiseno:null,fechaTripaDiagramada:null,fechaAprobacionFinal:null,propuestaPortadaUrl:null,portadaDecisionAutor:'pendiente',portadaFeedback:null}).where(eq(s.proyectos.id,id));
  await tx.insert(s.preparacionesProyecto).values({proyectoId:id});
  await tx.insert(s.workItems).values({proyectoId:id,tipo:'preparacion_inicial',estado:'pendiente'}).onConflictDoUpdate({target:[s.workItems.proyectoId,s.workItems.tipo,s.workItems.businessKey],set:{estado:'pendiente',fechaInicioReal:null,fechaFinReal:null,fechaInicioPautada:null,fechaFinPautada:null,totalDias:null,gateBloqueante:null,observaciones:null,updatedAt:now}});
  await tx.insert(s.auditLogs).values({actorId:null,accion:batch,entityType:'proyecto',entityId:id,proyectoId:id,detalles:{requestedBy:'Usuario local',reason:'Reiniciar para autor y especialista después de borrar la carpeta',backupDir,previousWorkspace:oldWorkspace??null,previousPreparation:oldPrep??null,previousAssignments:active.map(a=>a.id)}});
  await synchronizePlanning(tx,id,batch,asOf);
  const facts=await projectWorkflowFacts(id,tx),plan=projectPlanning(facts,asOf);
  assert(evaluarPreparacionComercial({...facts.p,...facts.traceability[0],autores:[{id:authorId}]}).listoParaRrpp,'Commercial data is incomplete');
  assert(evaluarPreparacionRrpp(facts.traceability[0]!,facts.serviceCode).listoParaJefatura,'RRPP data is incomplete');
  const prep=facts.preparation[0]!;
  assert(!facts.p.selloTripaAutor&&!facts.p.crudoTripaAutor&&!facts.p.manuscritoUrl&&!facts.p.tituloDefinitivo&&!facts.p.subtituloDefinitivo&&!facts.p.subtituloEstado,'An author submission survived');
  assert(!prep.recibidoEn&&!prep.primerContactoEn&&!prep.reunionOperativaMeetUrl&&!prep.reunionOperativaEnviadaEn&&!prep.reunionOperativaRealizada,'Preparation did not restart');
  assert(INITIAL_PREPARATION_DOCUMENTS.every(d=>prep[d.field]===null),'A preparation file survived');
  const workspace=(await workspaceSummaries([id],tx)).get(id)!;assert.equal(workspace.status,'NOT_CONFIGURED');assert.equal(workspace.rootFolderUrl,null);
  assert(!plan.activities.some(a=>a.isLate),'A clock is already overdue');
  assert.equal(await unchanged(),before,'Unrelated projects, accounts or intake data changed');
 });
 const center=await obtenerCommandCenter(id,lisa),meetings=await authorUpcomingMeetings(author,id),books=await authorProjects(author);
 assert.equal(center.preparacion.recibidoEn,null);assert.equal(center.preparacion.workspace.status,'NOT_CONFIGURED');assert.equal(meetings.length,0);assert.equal(books.find(b=>b.id===id)?.stage,0);
 const result={project:p.codigo,author:author.nombre,specialist:lisa.nombre,specialistView:'Bienvenida; pendiente de comenzar y crear carpetas',authorView:'Ingreso; sin reunion pendiente',files:'0/7',workspace:'NOT_CONFIGURED',firstContactDueAt:center.preparacion.primerContactoDueAt,commercialAndRrppPreserved:true,otherProjectsUnchanged:true,backupDir};
 await writeFile(join(backupDir,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}
main().finally(()=>pool.end());
