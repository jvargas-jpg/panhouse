/** Restore only Jhosep's initial-meeting state in the disposable local demo database. */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '../server/db/client.js';
import { env } from '../server/config/env.js';
import { auditLogs, notificaciones, preparacionesProyecto, proyectos, users, workItems } from '../server/db/schema/index.js';
import { initialMeetingPath } from '../server/helpers/primerContacto.js';
import { authorProjects, authorUpcomingMeetings } from '../server/helpers/authorPortal.js';

const projectId='780af42e-f864-4938-9a63-2117055698f8';
const authorId='860c8738-fe6c-43e3-b0c5-5ffe0b71f4aa';
const userId='2c7dbc9f-cc9a-42fd-ae11-987e2a5e1ba6';
const specialistId='8fc4a874-a4f7-4c47-a571-cdc636055b10';
const pendingMessage='Tienes una reunión operativa inicial. Tu Especialista compartió el enlace de Google Meet en tu proyecto.';
const mutable=['primerContactoEn','reunionOperativaRealizada','reunionOperativaFecha','reunionOperativaEnviadaEn','updatedAt'];
const preserved=(p:Record<string,unknown>)=>JSON.stringify(Object.fromEntries(Object.entries(p).filter(([key])=>!mutable.includes(key))));
async function main(){
 const target=new URL(env.DATABASE_URL);
 assert(env.NODE_ENV==='development'&&['localhost','127.0.0.1'].includes(target.hostname)&&target.pathname==='/panhouse','Only the local development demo database is allowed');
 const [user]=await db.select({id:users.id,nombre:users.nombre,email:users.email,rol:users.rol,autorId:users.autorId,activo:users.activo}).from(users).where(eq(users.id,userId));
 assert(user?.activo&&user.rol==='autor'&&user.autorId===authorId&&user.nombre==='Jhosep Vargas','Author account changed');
 const [project]=await db.select().from(proyectos).where(eq(proyectos.id,projectId));
 assert(project?.autorId===authorId&&project.especialistaId===specialistId&&project.codigo==='12E469'&&project.estado==='en_proceso','Project scope changed');
 const [preparation]=await db.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,projectId));
 assert(preparation?.reunionOperativaMeetUrl&&preparation.reunionOperativaEnviadaEn,'No invitation exists to restore');
 if(!process.argv.includes('--apply')){console.log(JSON.stringify({mode:'preview',author:user.nombre,project:project.codigo,hasSavedMeet:true,action:'Restore author-facing initial meeting and pending notice'},null,2));return;}
 const now=new Date(),backupDir=join(process.env.USERPROFILE!,'.codex','backups','panhouse','jhosep-author-view-'+now.toISOString().replace(/[:.]/g,'-'));
 await mkdir(backupDir,{recursive:true});
 await db.transaction(async tx=>{
  await tx.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,projectId)).for('update');
  const [current]=await tx.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,projectId));
  assert(current?.reunionOperativaMeetUrl===preparation.reunionOperativaMeetUrl&&current.updatedAt.getTime()===preparation.updatedAt.getTime(),'Preparation changed during inspection');
  const works=await tx.select({tipo:workItems.tipo}).from(workItems).where(eq(workItems.proyectoId,projectId));
  assert(works.every(w=>['intake_rrpp','asignacion_especialista','preparacion_inicial'].includes(w.tipo)),'The project has later production work');
  const scope=and(eq(notificaciones.proyectoId,projectId),eq(notificaciones.usuarioDestinoId,userId),eq(notificaciones.rolDestino,'autor'),eq(notificaciones.targetPath,initialMeetingPath(projectId)));
  const notices=await tx.select().from(notificaciones).where(scope);
  await writeFile(join(backupDir,'before.json'),JSON.stringify({projectId,user,preparation:current,notices},null,2));
  await tx.update(notificaciones).set({leido:true,mensaje:'La invitación anterior se restableció a petición del usuario.'}).where(scope);
  await tx.insert(notificaciones).values({proyectoId:projectId,rolDestino:'autor',usuarioDestinoId:userId,targetPath:initialMeetingPath(projectId),mensaje:pendingMessage,leido:false});
  // Changing the stored preparation emits the committed PostgreSQL live-update signal.
  const [restored]=await tx.update(preparacionesProyecto).set({primerContactoEn:null,reunionOperativaRealizada:false,reunionOperativaFecha:null,reunionOperativaEnviadaEn:now,updatedAt:now}).where(eq(preparacionesProyecto.proyectoId,projectId)).returning();
  assert.equal(preserved(restored!),preserved(current),'Unrelated preparation data changed');
  const updatedNotices=await tx.select().from(notificaciones).where(scope);
  assert.equal(updatedNotices.filter(n=>!n.leido&&n.mensaje===pendingMessage).length,1,'Expected one pending author notice');
  await tx.insert(auditLogs).values({actorId:null,accion:'PORTAL_AUTOR_REINICIADO',entityType:'proyecto',entityId:projectId,proyectoId:projectId,detalles:{requestedBy:'Usuario local',reason:'Restablecer el proyecto para el autor tras varios reinicios de prueba',authorId,userId,backupDir,preservedMeet:true,emailResent:false}});
 });
 const meetings=await authorUpcomingMeetings(user),projects=await authorProjects(user);
 const meeting=meetings.find(m=>m.projectId===projectId&&m.kind==='operativa_inicial');
 assert.equal(meeting?.meetUrl,preparation.reunionOperativaMeetUrl,'The author portal does not return the saved invitation');
 assert(projects.some(p=>p.id===projectId),'The author cannot see the project');
 const result={author:user.nombre,login:user.email,project:project.codigo,projectId,initialMeeting:'Pendiente',savedMeetVisible:true,authorNotice:'Nueva',backupDir};
 await writeFile(join(backupDir,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}
main().finally(()=>pool.end());
