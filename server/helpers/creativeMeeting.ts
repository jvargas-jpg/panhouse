import {randomUUID} from 'node:crypto';
import {and,desc,eq,inArray,isNull,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db/client.js';
import {autores,creativeMeetingFiles,creativeMeetingForms,creativeWorkflows,notificaciones,projectAssignments,proyectos,solicitudesArea,users} from '../db/schema/index.js';
import {obtenerEspecialistaActual} from './carga.js';
import {AuthorPortalError,portalProject} from './authorPortal.js';
import {registrarEvento} from './auditLog.js';
import type {Tx} from './tx.js';
import type {AuthenticatedUser} from './session.js';
import type {CreativeMeetingDefaults,CreativeMeetingInput,CreativeMeetingRecord} from '../../shared/creativeMeeting.js';
function assert(value:unknown,message:string,status=400):asserts value{if(!value)throw Object.assign(new AuthorPortalError(status,message),{statusCode:status});}
const fileSchema=z.object({name:z.string().trim().min(1).max(200).refine(s=>!/[\\/\x00-\x1f]/.test(s)),contentBase64:z.string().min(4).max(28_000_000)}).strict();
const network=z.string().trim().min(1).max(1000).optional();
export const creativeMeetingSchema=z.object({
 meetingAt:z.string().datetime({offset:true}),hasBrandManual:z.boolean(),
 socialNetworks:z.object({x:network,instagram:network,facebook:network,linkedin:network,tiktok:network,youtube:network}).strict(),
 synopsis:z.string().trim().min(10).max(20000),subtitleMode:z.enum(['pending','none','custom']),subtitle:z.string().trim().max(300).optional(),
 examplesText:z.string().trim().max(10000).optional(),references:z.array(fileSchema).max(10),
}).strict().refine(v=>v.subtitleMode!=='custom'||!!v.subtitle,'Escribe el subtítulo.');
export const brandManualSchema=z.object({file:fileSchema,uploadKey:z.string().uuid()}).strict();
export function decodeCreativeFile(file:{name:string;contentBase64:string}){
 assert(/^[A-Za-z0-9+/]+={0,2}$/.test(file.contentBase64)&&file.contentBase64.length%4===0,'El archivo no es válido.');
 const content=Buffer.from(file.contentBase64,'base64');assert(content.length>0&&content.length<=20*1024**2,'Cada archivo admite hasta 20 MB.');
 const ext=file.name.split('.').pop()?.toLowerCase();
 const types:Record<string,string>={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',ppt:'application/vnd.ms-powerpoint',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',txt:'text/plain'};
 assert(ext&&types[ext],'Usa PDF, Word, PowerPoint, TXT o imágenes PNG, JPG y WEBP.');
 const signature=ext==='pdf'?content.subarray(0,5).toString()==='%PDF-':ext==='png'?content.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):ext==='jpg'||ext==='jpeg'?content[0]===255&&content[1]===216:ext==='webp'?content.subarray(0,4).toString()==='RIFF'&&content.subarray(8,12).toString()==='WEBP':ext==='docx'||ext==='pptx'?content.subarray(0,2).toString()==='PK':ext==='doc'||ext==='ppt'?content.subarray(0,4).equals(Buffer.from([208,207,17,224])):!content.includes(0)&&!content.toString('utf8').includes('\uFFFD');
 assert(signature,'El contenido no corresponde al tipo de archivo.');return {name:file.name,mimeType:types[ext],content,size:content.length};
}
export async function creativeMeetingDefaults(projectId:string,actor:AuthenticatedUser):Promise<CreativeMeetingDefaults>{
 const p=await portalProject(projectId,actor);const [author]=await db.select().from(autores).where(eq(autores.id,p.autorId));
 return {authorName:author!.nombre,bookTitle:p.tituloDefinitivo?.trim()??'',socialNetworks:author!.redesSociales??{},subtitle:p.subtituloDefinitivo};
}
export async function saveCreativeMeetingForm(tx:Tx,requestId:string,p:typeof proyectos.$inferSelect,actorId:string,input:CreativeMeetingInput){
 const existing=await tx.select({id:creativeMeetingForms.requestId}).from(creativeMeetingForms).where(eq(creativeMeetingForms.requestId,requestId));if(existing.length)return;
 const files=input.references.map(decodeCreativeFile);assert(files.reduce((n,f)=>n+f.size,0)<=30*1024**2,'Las referencias admiten hasta 30 MB en total.');
 const [author]=await tx.select({name:autores.nombre}).from(autores).where(eq(autores.id,p.autorId));
 const {references:_,...fields}=input;
 await tx.insert(creativeMeetingForms).values({requestId,projectId:p.id,data:{...fields,subtitle:input.subtitleMode==='custom'?input.subtitle:undefined,authorName:author!.name,bookTitle:p.tituloDefinitivo!}});
 await tx.insert(creativeWorkflows).values({requestId,data:{meetingAt:input.meetingAt,changes:[],briefs:[]}});
 for(const file of files)await tx.insert(creativeMeetingFiles).values({...file,kind:'reference',requestId,uploadedById:actorId,uploadKey:randomUUID()});
 await tx.update(proyectos).set({subtituloEstado:input.subtitleMode,subtituloDefinitivo:input.subtitleMode==='custom'?input.subtitle:null}).where(eq(proyectos.id,p.id));
 if(input.hasBrandManual){
  const accounts=await tx.select({id:users.id}).from(users).where(and(eq(users.autorId,p.autorId),eq(users.rol,'autor'),eq(users.activo,true)));
  for(const u of accounts)await tx.insert(notificaciones).values({proyectoId:p.id,rolDestino:'autor',usuarioDestinoId:u.id,mensaje:'Envía tu manual de marca o identidad gráfica para la reunión creativa.',targetPath:'/autor#manual-de-marca'});
 }
}
export async function readCreativeMeetingForm(requestId:string,client:Tx|typeof db=db):Promise<CreativeMeetingRecord|null>{
 const [form]=await client.select().from(creativeMeetingForms).where(eq(creativeMeetingForms.requestId,requestId));if(!form)return null;
 const files=await client.select({id:creativeMeetingFiles.id,name:creativeMeetingFiles.name,kind:creativeMeetingFiles.kind,size:creativeMeetingFiles.size,createdAt:creativeMeetingFiles.createdAt}).from(creativeMeetingFiles).where(eq(creativeMeetingFiles.requestId,requestId)).orderBy(desc(creativeMeetingFiles.createdAt));
 return {...form.data,requestId,projectId:form.projectId,files:files.map(f=>({...f,createdAt:f.createdAt.toISOString(),url:`/api/direccion-creativa/solicitudes/${requestId}/archivos/${f.id}`}))};
}
export async function authorizeCreativeMeeting(requestId:string,actor:AuthenticatedUser,client:Tx|typeof db=db){
 const [r]=await client.select().from(solicitudesArea).where(and(eq(solicitudesArea.id,requestId),eq(solicitudesArea.tipo,'creativa')));assert(r,'Solicitud no encontrada.',404);
 const [p]=await client.select().from(proyectos).where(eq(proyectos.id,r.proyectoId));assert(p,'Proyecto no encontrado.',404);
 if(actor.rol==='autor'){await portalProject(p.id,actor,client);return {r,p};}
 if(actor.rol==='jefe_area')return {r,p};
 if(actor.rol==='especialista'&&await obtenerEspecialistaActual(p.id,p.especialistaId,client)===actor.id)return {r,p};
 if(actor.rol==='lider_creativo'){
  const [assignment]=r.workItemId?await client.select().from(projectAssignments).where(and(eq(projectAssignments.workItemId,r.workItemId),eq(projectAssignments.tipo,'lider_creativo'),isNull(projectAssignments.finalizadoEn))):[];
  if(r.estado==='pendiente'&&(!r.targetUserId||r.targetUserId===actor.id)||r.estado==='resuelta'&&assignment?.usuarioId===actor.id||['rechazada','cancelada'].includes(r.estado)&&r.targetUserId===actor.id)return {r,p};
 }
 assert(false,'No tienes acceso a esta solicitud.',403);
}
export async function creativeMeetingFile(requestId:string,fileId:string,actor:AuthenticatedUser){
 await authorizeCreativeMeeting(requestId,actor);const [file]=await db.select().from(creativeMeetingFiles).where(and(eq(creativeMeetingFiles.requestId,requestId),eq(creativeMeetingFiles.id,fileId)));assert(file,'Archivo no encontrado.',404);return file;
}
export async function authorCreativeMeetings(actor:AuthenticatedUser){
 assert(actor.rol==='autor'&&actor.autorId,'Acceso no autorizado.',403);
 const forms=await db.select({id:creativeMeetingForms.requestId,projectId:creativeMeetingForms.projectId}).from(creativeMeetingForms).innerJoin(solicitudesArea,eq(solicitudesArea.id,creativeMeetingForms.requestId)).innerJoin(proyectos,eq(proyectos.id,creativeMeetingForms.projectId))
 .where(and(sql`(${proyectos.autorId}=${actor.autorId} OR EXISTS(SELECT 1 FROM proyectos_autores pa WHERE pa.proyecto_id=${proyectos.id} AND pa.autor_id=${actor.autorId}))`,inArray(solicitudesArea.estado,['pendiente','en_revision','resuelta']))).orderBy(desc(creativeMeetingForms.createdAt));
 const records=await Promise.all(forms.map(f=>readCreativeMeetingForm(f.id)));return records.filter((f):f is CreativeMeetingRecord=>!!f&&f.hasBrandManual).map(f=>({...f,files:f.files.map(file=>({...file,url:`/api/autor/creative-meetings/${f.requestId}/files/${file.id}`}))}));
}
export async function uploadBrandManual(requestId:string,input:z.infer<typeof brandManualSchema>,actor:AuthenticatedUser){
 assert(actor.rol==='autor','Solo el Autor puede enviar el manual de marca.',403);const file=decodeCreativeFile(input.file);
 return db.transaction(async tx=>{
  const initial=await authorizeCreativeMeeting(requestId,actor,tx);await tx.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,initial.p.id)).for('update');
  const {r,p}=await authorizeCreativeMeeting(requestId,actor,tx);await tx.select({id:solicitudesArea.id}).from(solicitudesArea).where(eq(solicitudesArea.id,r.id)).for('update');
  assert(!['rechazada','cancelada'].includes(r.estado)&&!['retirado','culminado'].includes(p.estado),'Esta solicitud está cerrada.',409);
  const form=await readCreativeMeetingForm(requestId,tx);assert(form?.hasBrandManual,'No se solicitó manual de marca.',409);
  const [retry]=await tx.select({id:creativeMeetingFiles.id}).from(creativeMeetingFiles).where(and(eq(creativeMeetingFiles.requestId,requestId),eq(creativeMeetingFiles.uploadKey,input.uploadKey)));if(retry)return {id:retry.id};
  const [saved]=await tx.insert(creativeMeetingFiles).values({...file,kind:'brand_manual',requestId,uploadedById:actor.id,uploadKey:input.uploadKey}).returning({id:creativeMeetingFiles.id});
  await registrarEvento(tx,{actorId:actor.id,accion:'MANUAL_MARCA_RECIBIDO',entityType:'solicitud',entityId:requestId,proyectoId:p.id,detalles:{fileId:saved!.id}});
  await tx.insert(notificaciones).values({proyectoId:p.id,rolDestino:'lider_creativo',usuarioDestinoId:r.targetUserId,mensaje:'El Autor envió su manual de marca para #'+p.codigo+'.'});
  return {id:saved!.id};
 });
}
