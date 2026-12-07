/** Restart only AFBB96's local preparation; never deletes any Google Drive file. */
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
import { closeInitialMeetingNotice } from '../server/helpers/primerContacto.js';
import { synchronizePlanning } from '../server/helpers/planning/synchronize.js';
import { obtenerCommandCenter } from '../server/helpers/projectCommandCenter.js';
import { INITIAL_PREPARATION_DOCUMENTS } from '../shared/preparationDocuments.js';

const id = '53295c06-1aab-46b2-903e-4c0f4f6fa993';
const specialistId = 'c1268b4e-0238-4a3a-b464-7bdce120e3fa';
async function main() {
 const target = new URL(env.DATABASE_URL);
 assert(env.NODE_ENV === 'development' && ['localhost','127.0.0.1'].includes(target.hostname) && target.pathname === '/panhouse', 'Only local panhouse development is allowed');
 const [project] = await db.select().from(s.proyectos).where(eq(s.proyectos.id,id));
 const [author] = await db.select({nombre:s.autores.nombre}).from(s.autores).where(eq(s.autores.id,project!.autorId));
 const [specialist] = await db.select({id:s.users.id,nombre:s.users.nombre,rol:s.users.rol}).from(s.users).where(eq(s.users.id,specialistId));
 assert(project?.codigo === 'AFBB96' && project.estado === 'en_proceso' && project.especialistaId === specialistId && author?.nombre === 'Jhosep Vargas' && specialist?.nombre === 'Alicia' && specialist.rol === 'especialista', 'Project or assignment scope changed');
 if (!process.argv.includes('--apply')) { console.log(JSON.stringify({mode:'preview',project:project.codigo,author:author.nombre,specialist:specialist.nombre,action:'Reset preparation, initial meeting, clocks and folder request; preserve intake, accounts and Drive files'},null,2)); return; }
 const now = new Date(), backupDir = join(process.env.USERPROFILE!,'.codex','backups','panhouse','alicia-jhosep-'+now.toISOString().replace(/[:.]/g,'-'));
 await mkdir(backupDir,{recursive:true});
 // pg_dump is provided by the existing local PostgreSQL container.
 const dump = spawnSync('docker',['exec','panhouse-postgres-1','pg_dump','-U',decodeURIComponent(target.username),'-d',target.pathname.slice(1),'-Fc'],{windowsHide:true,maxBuffer:128*1024*1024});
 assert.equal(dump.status,0,'Database backup failed');
 await writeFile(join(backupDir,'before-restart.dump'),dump.stdout);
 await db.transaction(async tx => {
  for (const key of ['panhouse:google-drive',`workspace:${id}`]) {
   const lock = await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended(${key},0)) acquired`);
   assert(lock.rows[0]?.acquired,'A Drive operation is active; retry when it finishes');
  }
  await tx.select({id:s.proyectos.id}).from(s.proyectos).where(eq(s.proyectos.id,id)).for('update');
  assert.equal(await obtenerEspecialistaActual(id,project.especialistaId,tx),specialistId,'Specialist changed');
  const works = await tx.select().from(s.workItems).where(eq(s.workItems.proyectoId,id));
  assert(works.every(w=>['intake_rrpp','asignacion_especialista','preparacion_inicial'].includes(w.tipo)),'Later production work exists; cannot reset preparation');
  for (const [table,column] of [['solicitudes_area','proyecto_id'],['approval_requests','project_id'],['author_documents','project_id'],['reuniones_extraccion','proyecto_id']]) {
   const r = await tx.execute(sql`select count(*)::int total from ${sql.identifier(table!)} where ${sql.identifier(column!)}=${id}`);
   assert.equal(r.rows[0]?.total,0,'Downstream data exists in '+table);
  }
  const unchanged = async () => {
   const data: Record<string,unknown> = {};
   for (const [table,column] of [['proyectos','id'],['preparaciones_proyecto','proyecto_id'],['project_drive_workspaces','project_id'],['project_workspace_requests','project_id'],['planning_time_segments','project_id'],['project_assignments','proyecto_id'],['notificaciones','proyecto_id'],['work_items','proyecto_id'],['author_mail_outbox','project_id']]) data[table!] = (await tx.execute(sql`select to_jsonb(t) data from ${sql.identifier(table!)} t where ${sql.identifier(column!)} is distinct from ${id}::uuid order by to_jsonb(t)::text`)).rows;
   for (const table of ['fichas_trazabilidad','autores','pagos','proyectos_autores','usuarios']) data[table] = (await tx.execute(sql`select to_jsonb(t) data from ${sql.identifier(table)} t order by to_jsonb(t)::text`)).rows;
   return JSON.stringify(data);
  };
  const before = await unchanged();
  const oldPrep = await tx.select().from(s.preparacionesProyecto).where(eq(s.preparacionesProyecto.proyectoId,id));
  const oldWorkspace = await tx.select().from(s.projectDriveWorkspaces).where(eq(s.projectDriveWorkspaces.projectId,id));
  const assignments = await tx.select().from(s.projectAssignments).where(and(eq(s.projectAssignments.proyectoId,id),eq(s.projectAssignments.tipo,'especialista'),isNull(s.projectAssignments.workItemId),isNull(s.projectAssignments.finalizadoEn)));
  await closeInitialMeetingNotice(tx,id,'La reunión inicial fue reiniciada a petición del usuario.');
  await tx.delete(s.projectWorkspaceRequests).where(eq(s.projectWorkspaceRequests.projectId,id));
  await tx.delete(s.projectDriveWorkspaces).where(eq(s.projectDriveWorkspaces.projectId,id));
  await tx.delete(s.planningTimeSegments).where(eq(s.planningTimeSegments.projectId,id));
  await tx.delete(s.preparacionesProyecto).where(eq(s.preparacionesProyecto.proyectoId,id));
  await tx.insert(s.preparacionesProyecto).values({proyectoId:id});
  for (const assignment of assignments) await tx.update(s.projectAssignments).set({finalizadoEn:now,motivoFin:'Reinicio local de Jhosep con Alicia solicitado por el usuario'}).where(eq(s.projectAssignments.id,assignment.id));
  await tx.insert(s.projectAssignments).values({proyectoId:id,tipo:'especialista',usuarioId:specialistId,asignadoEn:now});
  await tx.update(s.proyectos).set({fechaRealInicio:null}).where(eq(s.proyectos.id,id));
  await tx.insert(s.workItems).values({proyectoId:id,tipo:'preparacion_inicial',estado:'pendiente'}).onConflictDoUpdate({target:[s.workItems.proyectoId,s.workItems.tipo,s.workItems.businessKey],set:{estado:'pendiente',fechaInicioReal:null,fechaFinReal:null,fechaInicioPautada:null,fechaFinPautada:null,totalDias:null,gateBloqueante:null,observaciones:null,updatedAt:now}});
  await tx.insert(s.auditLogs).values({actorId:null,accion:'REINICIO_LOCAL_PREPARACION',entityType:'proyecto',entityId:id,proyectoId:id,detalles:{requestedBy:'Usuario local',specialist:'Alicia',backupDir,previousPreparation:oldPrep,previousWorkspace:oldWorkspace,previousAssignments:assignments.map(a=>a.id),driveFilesDeleted:false}});
  await synchronizePlanning(tx,id,'REINICIO_LOCAL_PREPARACION',now.toISOString());
  assert.equal(await unchanged(),before,'Unrelated projects, intake or accounts changed');
 });
 const center = await obtenerCommandCenter(id,specialist);
 assert.equal(center.preparacion.recibidoEn,null);
 assert.equal(center.preparacion.primerContactoEn,null);
 assert.equal(center.preparacion.workspace.status,'NOT_CONFIGURED');
 assert(INITIAL_PREPARATION_DOCUMENTS.every(d=>!center.preparacion[d.field]));
 const result = {project:project.codigo,projectId:id,author:author.nombre,specialist:specialist.nombre,state:'Bienvenida; pendiente de comenzar',firstContactDueAt:center.preparacion.primerContactoDueAt,workspace:center.preparacion.workspace.status,files:'0/7',otherProjectsUnchanged:true,driveFilesDeleted:false,backupDir};
 await writeFile(join(backupDir,'result.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify(result,null,2));
}
main().finally(()=>pool.end());
