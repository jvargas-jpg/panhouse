import { and, eq, inArray, isNull, like } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { authorMailOutbox, notificaciones, preparacionesProyecto, proyectos, proyectosAutores } from '../db/schema/index.js';
import type { ActorFicha } from './intakeRrpp.js';
import type { Tx } from './tx.js';
import { verificarAccesoFichaViva, ErrorFichaViva } from './fichaViva.js';
import { authorNotice } from './authorPortal.js';
import { ensureInitialMeetingAuthorAccount } from './authorAccounts.js';
import { guardarPreparacionInicial } from './preparacionInicial.js';
import { projectWorkflowFacts } from './finalPackage.js';
import { tieneProcesosPosterioresALaPreparacion } from './preparacionWorkflow.js';
import { registrarEvento } from './auditLog.js';
import { crearWorkItemSiNoExiste, transicionarWorkItemPorId } from './workItems.js';

export const enviarMeetInicialSchema=z.object({meetUrl:z.string().trim().url().max(2000).refine(value=>{
 try{const url=new URL(value);return url.protocol==='https:'&&url.hostname==='meet.google.com'&&!url.username&&!url.password&&!url.port&&/^\/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/[\w-]+)$/.test(url.pathname);}catch{return false;}
},'Introduce un enlace válido de Google Meet (https://meet.google.com/…)')}).strict();
export const initialMeetingPath=(id:string)=>`/autor/proyectos/${id}?reunion=inicial`;
const mailPrefix=(id:string)=>`initial-meeting:${id}:`;

async function access(tx:Tx,id:string,actor:ActorFicha){
 if(actor.rol!=='especialista')throw new ErrorFichaViva(403,'El primer contacto corresponde al Especialista asignado');
 await tx.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,id)).for('update');
 const project=await verificarAccesoFichaViva(id,actor,tx);
 if(['culminado','retirado'].includes(project.estado))throw new ErrorFichaViva(409,'El proyecto está cerrado');
 return project;
}
export async function closeInitialMeetingNotice(tx:Tx,id:string,message:string){
 await tx.update(notificaciones).set({leido:true,mensaje:message}).where(and(eq(notificaciones.proyectoId,id),eq(notificaciones.rolDestino,'autor'),eq(notificaciones.targetPath,initialMeetingPath(id))));
 // A queued invitation must not arrive after the Specialist has completed or replaced it.
 const pending=await tx.select({id:authorMailOutbox.id}).from(authorMailOutbox).where(and(eq(authorMailOutbox.projectId,id),isNull(authorMailOutbox.sentAt),like(authorMailOutbox.key,mailPrefix(id)+'%'))).for('update',{skipLocked:true});
 if(pending.length)await tx.delete(authorMailOutbox).where(inArray(authorMailOutbox.id,pending.map(m=>m.id)));
}

export async function enviarMeetInicial(id:string,input:z.infer<typeof enviarMeetInicialSchema>,actor:ActorFicha){
 const {meetUrl}=enviarMeetInicialSchema.parse(input);
 return db.transaction(async tx=>{
  const project=await access(tx,id,actor);
  const [before]=await tx.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,id));
  if(before?.primerContactoEn||before?.reunionOperativaRealizada)throw new ErrorFichaViva(409,'El primer contacto ya fue completado');
  if(tieneProcesosPosterioresALaPreparacion(await projectWorkflowFacts(id,tx)))throw new ErrorFichaViva(409,'La preparación está protegida por procesos posteriores');
  if(before?.reunionOperativaEnviadaEn&&before.reunionOperativaMeetUrl===meetUrl)return {preparacion:before,alreadySent:true};
  const related=await tx.select({id:proyectosAutores.autorId}).from(proyectosAutores).where(eq(proyectosAutores.proyectoId,id));
  const authorIds=[...new Set([project.autorId,...related.map(a=>a.id)])].sort();
  for(const authorId of authorIds)await ensureInitialMeetingAuthorAccount(tx,authorId,actor.id,id);
  if(before?.reunionOperativaEnviadaEn)await closeInitialMeetingNotice(tx,id,'El enlace anterior de la reunión operativa inicial fue actualizado.');
  const now=new Date();
  const [row]=await tx.insert(preparacionesProyecto).values({proyectoId:id,reunionOperativaMeetUrl:meetUrl,reunionOperativaEnviadaEn:now}).onConflictDoUpdate({target:preparacionesProyecto.proyectoId,set:{reunionOperativaMeetUrl:meetUrl,reunionOperativaEnviadaEn:now,updatedAt:now}}).returning();
  for(const authorId of authorIds)await authorNotice(tx,authorId,id,'Tienes una reunión operativa inicial. Tu Especialista compartió el enlace de Google Meet en tu proyecto.',initialMeetingPath(id),mailPrefix(id)+now.toISOString()+':'+authorId);
  const work=await crearWorkItemSiNoExiste(tx,{proyectoId:id,tipo:'preparacion_inicial'});await transicionarWorkItemPorId(tx,work,'en_progreso');
  await registrarEvento(tx,{actorId:actor.id,accion:'PRIMER_CONTACTO_MEET_ENVIADO',entityType:'proyecto',entityId:id,proyectoId:id,detalles:{authorCount:authorIds.length,updated:!!before?.reunionOperativaEnviadaEn}});
  return {preparacion:row,alreadySent:false};
 });
}
export async function pararPrimerContacto(id:string,actor:ActorFicha){
 return db.transaction(async tx=>{
  await access(tx,id,actor);
  const [before]=await tx.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,id));
  if(before?.primerContactoEn)return {preparacion:before,alreadyStopped:true};
  if(!before?.reunionOperativaEnviadaEn||!before.reunionOperativaMeetUrl)throw new ErrorFichaViva(409,'Envía primero el enlace de Google Meet al autor');
  const now=new Date().toISOString();
  const row=await guardarPreparacionInicial(id,{primerContactoEn:now,reunionOperativaRealizada:true,reunionOperativaFecha:now},actor,undefined,tx);
  await registrarEvento(tx,{actorId:actor.id,accion:'PRIMER_CONTACTO_DETENIDO',entityType:'proyecto',entityId:id,proyectoId:id,detalles:{completedAt:now}});
  return {preparacion:row,alreadyStopped:false};
 });
}
