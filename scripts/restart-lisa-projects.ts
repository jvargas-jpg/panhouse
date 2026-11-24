/** Restart the nine current Lisa projects after the user deleted their Drive folders (2026-11-24). */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, pool } from '../server/db/client.js';
import { env } from '../server/config/env.js';
import * as s from '../server/db/schema/index.js';
import { especialistaActualSql, obtenerEspecialistaActual } from '../server/helpers/carga.js';
import { projectWorkflowFacts } from '../server/helpers/finalPackage.js';
import { synchronizePlanning } from '../server/helpers/planning/synchronize.js';
import { projectPlanning } from '../server/helpers/planning/projectPlan.js';
import { evaluarPreparacionComercial } from '../server/helpers/preparacionComercial.js';
import { evaluarPreparacionRrpp } from '../server/helpers/preparacionRrpp.js';
import { workspaceSummaries } from '../server/modules/project-workspaces/queries.js';
import { INITIAL_PREPARATION_DOCUMENTS } from '../shared/preparationDocuments.js';

const now=new Date(),asOf=now.toISOString();
const batch='LISA_REINICIO_CARPETAS_'+asOf;
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const target=new URL(env.DATABASE_URL);

async function main(){
 assert(env.NODE_ENV==='development'&&['localhost','127.0.0.1'].includes(target.hostname)&&target.pathname==='/panhouse','Only local development Panhouse is allowed');
 const [lisa]=await db.select().from(s.users).where(eq(s.users.email,'lisa.demo@panhouse.test'));
 assert(lisa?.activo&&lisa.nombre==='Lisa Demo'&&lisa.rol==='especialista','Lisa account mismatch');
 const projects=await db.select().from(s.proyectos).where(eq(especialistaActualSql,lisa.id)).orderBy(s.proyectos.codigo);
 assert.equal(projects.length,9,'Project scope changed since inspection');
 const ids=projects.map(p=>p.id);
 const works=await db.select().from(s.workItems).where(inArray(s.workItems.proyectoId,ids));
 assert(works.every(w=>['intake_rrpp','asignacion_especialista','preparacion_inicial'].includes(w.tipo)),'Unexpected production work; inspect before using this preparation-only reset');
 const previews=projects.map(p=>({id:p.id,codigo:p.codigo,estado:p.estado}));
 if(!process.argv.includes('--apply')){console.log(JSON.stringify({mode:'preview',projects:previews,total:projects.length},null,2));return;}

 const backupDir=join(process.env.USERPROFILE!,'.codex','backups','panhouse','lisa-restart-'+asOf.replace(/[:.]/g,'-'));
 await mkdir(backupDir,{recursive:true});
 const backup=spawnSync('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['-h',target.hostname,'-p',target.port||'5432','-U',decodeURIComponent(target.username),'-d',target.pathname.slice(1),'-Fc','-f',join(backupDir,'before-restart.dump')],{env:{...process.env,PGPASSWORD:decodeURIComponent(target.password)},encoding:'utf8',windowsHide:true});
 assert(backup.status===0,'Backup failed: '+backup.stderr);
 const result=await db.transaction(async tx=>{
  // Do not race a transfer or a worker which could recreate a deleted workspace.
  const lock=await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended('panhouse:google-drive',0)) acquired`);
  assert(lock.rows[0]?.acquired,'A Drive transfer is currently running; retry after it finishes');
  for(const id of ids){const lock=await tx.execute(sql`select pg_try_advisory_xact_lock(hashtextextended(${`workspace:${id}`},0)) acquired`);assert(lock.rows[0]?.acquired,'A workspace worker is active for '+id);}
  await tx.select().from(s.proyectos).where(inArray(s.proyectos.id,ids)).for('update');
  const current=await tx.select({id:s.proyectos.id}).from(s.proyectos).where(eq(especialistaActualSql,lisa.id));
  assert.deepEqual(current.map(p=>p.id).sort(),[...ids].sort(),'Assignment scope changed');
  for(const p of projects)assert.equal(await obtenerEspecialistaActual(p.id,p.especialistaId,tx),lisa.id,'Project reassigned during reset');
  const unchanged=async()=>{
   const result:Record<string,unknown>={};
   for(const [table,column] of [['proyectos','id'],['preparaciones_proyecto','proyecto_id'],['project_drive_workspaces','project_id'],['project_workspace_requests','project_id'],['planning_time_segments','project_id'],['project_assignments','proyecto_id'],['notificaciones','proyecto_id']]){
    const r=await tx.execute(sql`select to_jsonb(t) data from ${sql.identifier(table!)} t where not(${sql.identifier(column!)}=any(${sql.param(ids)}::uuid[])) order by to_jsonb(t)::text`);result[table!]=r.rows;
   }
   for(const table of ['fichas_trazabilidad','autores','pagos','proyectos_autores','author_documents']){
    const r=await tx.execute(sql`select to_jsonb(t) data from ${sql.identifier(table)} t order by to_jsonb(t)::text`);result[table]=r.rows;
   }
   return JSON.stringify(result);
  };
  const before=await unchanged();
  const oldWorkspaces=await tx.select().from(s.projectDriveWorkspaces).where(inArray(s.projectDriveWorkspaces.projectId,ids));
  const oldPreparation=await tx.select().from(s.preparacionesProyecto).where(inArray(s.preparacionesProyecto.proyectoId,ids));
  const removedRequests=await tx.delete(s.projectWorkspaceRequests).where(inArray(s.projectWorkspaceRequests.projectId,ids)).returning({id:s.projectWorkspaceRequests.projectId});
  // Local records only. The existing Drive connection and projects parent remain untouched.
  await tx.delete(s.projectDriveWorkspaces).where(inArray(s.projectDriveWorkspaces.projectId,ids));
  await tx.delete(s.planningTimeSegments).where(inArray(s.planningTimeSegments.projectId,ids));
  await tx.delete(s.preparacionesProyecto).where(inArray(s.preparacionesProyecto.proyectoId,ids));
  await tx.delete(s.notificaciones).where(inArray(s.notificaciones.proyectoId,ids));
  const reports=[];
  for(const p of projects){
   const [active]=await tx.select().from(s.projectAssignments).where(and(eq(s.projectAssignments.proyectoId,p.id),eq(s.projectAssignments.tipo,'especialista'),isNull(s.projectAssignments.workItemId),isNull(s.projectAssignments.finalizadoEn)));
   if(active)await tx.update(s.projectAssignments).set({finalizadoEn:now,motivoFin:'Reinicio de pruebas solicitado por el usuario tras eliminar las carpetas de Drive'}).where(eq(s.projectAssignments.id,active.id));
   await tx.insert(s.projectAssignments).values({proyectoId:p.id,tipo:'especialista',usuarioId:lisa.id,asignadoEn:now});
   await tx.update(s.proyectos).set({estado:'en_proceso',categoriaStandBy:null,especialistaId:lisa.id,editorId:null,correctorId:null,disenadorId:null,fechaProgramadaInicio:today,fechaRealInicio:null,
    tituloDefinitivo:null,subtituloDefinitivo:null,fechaExtraccionContenido:null,fechaCreacionContenido:null,fechaFeedbackTripa:null,fechaAsignacionCorreccion:null,fechaAsignacionDiseno:null,fechaTripaDiagramada:null,fechaAprobacionFinal:null,
    propuestaPortadaUrl:null,portadaDecisionAutor:'pendiente',portadaFeedback:null}).where(eq(s.proyectos.id,p.id));
   await tx.insert(s.preparacionesProyecto).values({proyectoId:p.id});
   await tx.insert(s.workItems).values({proyectoId:p.id,tipo:'preparacion_inicial',estado:'pendiente'}).onConflictDoUpdate({target:[s.workItems.proyectoId,s.workItems.tipo,s.workItems.businessKey],set:{estado:'pendiente',fechaInicioReal:null,fechaFinReal:null,fechaInicioPautada:null,fechaFinPautada:null,totalDias:null,gateBloqueante:null,observaciones:null,updatedAt:now}});
   await tx.insert(s.auditLogs).values({actorId:null,accion:batch,entityType:'proyecto',entityId:p.id,proyectoId:p.id,detalles:{requestedBy:'Usuario local',reason:'Reiniciar todos los proyectos de Lisa después de eliminar sus carpetas',backupDir,previousWorkspace:oldWorkspaces.find(w=>w.projectId===p.id)??null,previousPreparation:oldPreparation.find(r=>r.proyectoId===p.id)??null,previousSpecialistAssignment:active?.id??null}});
   await synchronizePlanning(tx,p.id,batch,asOf);
   const facts=await projectWorkflowFacts(p.id,tx),plan=projectPlanning(facts,asOf);
   assert(evaluarPreparacionComercial({...facts.p,...facts.traceability[0],autores:[{id:p.autorId}]}).listoParaRrpp,'Commercial data is incomplete');
   assert(evaluarPreparacionRrpp(facts.traceability[0]!,facts.serviceCode).listoParaJefatura,'RRPP data is incomplete');
   assert(INITIAL_PREPARATION_DOCUMENTS.every(d=>facts.preparation[0]?.[d.field]===null),'A preparation file survived the reset');
   assert(!facts.preparation[0]?.recibidoEn&&!facts.preparation[0]?.primerContactoEn,'Preparation already started');
   assert(!plan.activities.some(a=>a.isLate),'An activity is already overdue');
   reports.push({id:p.id,codigo:p.codigo,comercialCompleto:true,rrppCompleto:true,preparacion:'Pendiente',archivos:0,carpetas:'NOT_CONFIGURED',primerContactoVence:plan.activities.find(a=>a.id==='first_contact')?.dueAt,gap:plan.generalGap});
  }
  const workspaces=await workspaceSummaries(ids,tx);
  assert([...workspaces.values()].every(w=>w.status==='NOT_CONFIGURED'&&w.rootFolderUrl===null&&w.legacy),'Workspace state did not reset');
  assert.equal(await unchanged(),before,'Unrelated projects or intake data changed');
  return {batch,total:reports.length,backupDir,clearedWorkspaces:oldWorkspaces.length,clearedRequests:removedRequests.length,projects:reports};
 });
 await writeFile(join(backupDir,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}
main().finally(()=>pool.end());
