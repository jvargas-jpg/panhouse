import {randomUUID} from 'node:crypto';
import {and,desc,eq,isNull,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db/client.js';
import {creativeWorkflows,creativeWorkflowFiles,creativeMeetingForms,direccionesCreativas,fichaDisenoPropuestas,fichasTrazabilidad,notificaciones,projectAssignments,projectDriveFolders,projectDriveWorkspaces,proyectos,solicitudesArea,users,workItems} from '../db/schema/index.js';
import {authorizeCreativeMeeting,decodeCreativeFile} from './creativeMeeting.js';
import {ensure,portalAudit,authorScope} from './authorPortal.js';
import {obtenerEspecialistaActual} from './carga.js';
import {diaCaracas} from './atencionEspecialista.js';
import {parseEditorialDriveId} from './editorDrive.js';
import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {DriveIntegrationError} from '../modules/integrations/google-drive/errors.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import type {AuthenticatedUser} from './session.js';
import type {Tx} from './tx.js';
import type {CreativeParticipant,CreativeWorkflowData,CreativeWorkflowView} from '../../shared/creativeWorkflow.js';

const file=z.object({name:z.string().trim().min(1).max(180).refine(s=>!/[\\/\x00-\x1f]/.test(s)),contentBase64:z.string().min(4).max(28_000_000)}).strict();
const commandId=z.string().uuid(),feedback=z.string().trim().min(5).max(5000),date=z.string().datetime({offset:true});
export const creativeWorkflowCommandSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('meet_link'),commandId,url:z.string().url().refine(v=>{const u=new URL(v);return u.protocol==='https:'&&u.hostname==='meet.google.com'&&!u.username&&!u.password&&!u.port&&/^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/.test(u.pathname);},'Usa el enlace de Google Meet de la reunión.')}).strict(),
 z.object({action:z.literal('propose_change'),commandId,meetingAt:date,reason:feedback}).strict(),
 z.object({action:z.literal('decide_change'),commandId,changeId:commandId,approve:z.boolean()}).strict(),
 z.object({action:z.literal('complete_meeting'),commandId}).strict(),
 z.object({action:z.literal('recording'),commandId,url:z.string().url().optional(),file:file.extend({contentBase64:z.string().max(70_000_000)}).optional(),omitUpload:z.literal(true).optional()}).strict(),
 z.object({action:z.literal('submit_brief'),commandId,file,leaderSigned:z.literal(true)}).strict(),
 z.object({action:z.literal('decide_brief'),commandId,versionId:commandId,approve:z.boolean(),feedback:feedback.optional(),file:file.optional(),bothSigned:z.literal(true).optional()}).strict(),
 z.object({action:z.literal('submit_covers'),commandId,files:z.array(file.extend({description:z.string().trim().max(3000).optional()})).min(1).max(3)}).strict(),
 z.object({action:z.literal('revise_cover'),commandId,proposalId:commandId,file,description:z.string().trim().max(3000).optional()}).strict(),
 z.object({action:z.literal('decide_cover'),commandId,proposalId:commandId,fileId:commandId,approve:z.boolean(),feedback:feedback.optional()}).strict(),
]).superRefine((input,ctx)=>{if(input.action==='recording'&&[input.file,input.url,input.omitUpload].filter(Boolean).length!==1)ctx.addIssue({code:'custom',message:'Selecciona un archivo, un enlace de Drive o marcar como subido en desarrollo.'});});
export type CreativeWorkflowCommand=z.infer<typeof creativeWorkflowCommandSchema>;
type FileInput={name:string;contentBase64:string};
type State=CreativeWorkflowData&{commandIds?:string[]};
async function access(id:string,actor:AuthenticatedUser,client:Tx|typeof db=db,lock=false){
 const [form]=await client.select().from(creativeMeetingForms).where(eq(creativeMeetingForms.requestId,id));ensure(form,'Guía creativa no disponible.',404);
 if(lock)await client.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,form.projectId)).for('update');
 const [p]=await client.select().from(proyectos).where(eq(proyectos.id,form.projectId));
 const [r]=await client.select().from(solicitudesArea).where(eq(solicitudesArea.id,id));ensure(p&&r,'Solicitud no encontrada.',404);
 if(actor.rol==='rrpp')ensure(r.estado==='resuelta','La intervención aún no está iniciada.',403);else await authorizeCreativeMeeting(id,actor,client);
 const [dc]=await client.select().from(direccionesCreativas).where(eq(direccionesCreativas.id,id));
 const [wi]=dc?await client.select().from(workItems).where(and(eq(workItems.id,dc.workItemId),eq(workItems.proyectoId,p.id))):[];
 const [w]=await client.select().from(creativeWorkflows).where(eq(creativeWorkflows.requestId,id));ensure(w,'Guía creativa no disponible.',404);
 return {p,r,dc,wi,w,form};
}
async function participantIds(c:Awaited<ReturnType<typeof access>>,tx:Tx){
 const specialist=await obtenerEspecialistaActual(c.p.id,c.p.especialistaId,tx);
 const [leader]=c.dc?await tx.select({id:projectAssignments.usuarioId}).from(projectAssignments).where(and(eq(projectAssignments.workItemId,c.dc.workItemId),eq(projectAssignments.tipo,'lider_creativo'),isNull(projectAssignments.finalizadoEn))):[];
 const authors=await tx.select({id:users.id}).from(users).where(and(eq(users.autorId,c.p.autorId),eq(users.rol,'autor'),eq(users.activo,true)));
 return {especialista:specialist,lider_creativo:leader?.id??c.r.targetUserId,autor:authors[0]?.id??null};
}
async function notify(tx:Tx,c:Awaited<ReturnType<typeof access>>,message:string,roles:CreativeParticipant[]=['autor','especialista','lider_creativo']){
 const ids=await participantIds(c,tx);
 for(const role of roles)if(ids[role])await tx.insert(notificaciones).values({proyectoId:c.p.id,rolDestino:role,usuarioDestinoId:ids[role],mensaje:message,targetPath:role==='autor'?'/autor/proyectos/'+c.p.id:role==='lider_creativo'?'/?vista=mi-trabajo&trabajo='+c.r.id:'/proyectos/'+c.p.id+'?proceso=direccion_creativa'});
}
export async function getCreativeWorkflow(id:string,actor:AuthenticatedUser):Promise<CreativeWorkflowView>{
 const c=await access(id,actor),proposals=await db.select().from(fichaDisenoPropuestas).where(eq(fichaDisenoPropuestas.direccionCreativaId,id)).orderBy(fichaDisenoPropuestas.createdAt,fichaDisenoPropuestas.id);
 const files=await db.select({id:creativeWorkflowFiles.id,name:creativeWorkflowFiles.name,kind:creativeWorkflowFiles.kind,proposalId:creativeWorkflowFiles.proposalId,driveUrl:creativeWorkflowFiles.driveUrl,createdAt:creativeWorkflowFiles.createdAt}).from(creativeWorkflowFiles).where(eq(creativeWorkflowFiles.requestId,id)).orderBy(desc(creativeWorkflowFiles.createdAt),desc(creativeWorkflowFiles.id));
 const visibleProposals=actor.rol==='autor'?proposals.filter(p=>p.fechaAprobadaRrpp):proposals;
 const currentFile=(p:typeof proposals[number])=>files.find(f=>f.proposalId===p.id&&p.enlace?.includes(f.id));
  const allowedCovers=new Set(visibleProposals.map(currentFile).filter(Boolean).map(f=>f!.id));
 const base=actor.rol==='autor'?'/api/autor/creative-workflow':'/api/creative-workflow';
 const {commandIds:_,...data}=c.w.data as State;
 return {id,projectId:c.p.id,title:c.p.tituloDefinitivo??c.p.titulo??c.form.data.bookTitle,accepted:c.r.estado==='resuelta',closed:['culminado','retirado'].includes(c.p.estado)||['cancelada','rechazada'].includes(c.r.estado)||!!c.dc?.fechaCierre||!!c.wi&&['cancelado','completado'].includes(c.wi.estado),
 role:actor.rol as CreativeWorkflowView['role'],data:actor.rol==='rrpp'?{...data,briefs:[]}:data,
 files:files.filter(f=>actor.rol!=='rrpp'||f.kind==='cover').filter(f=>actor.rol!=='autor'||f.kind!=='cover'||allowedCovers.has(f.id)).map(f=>({...f,createdAt:f.createdAt.toISOString(),url:base+'/'+id+'/files/'+f.id})),
 proposals:visibleProposals.flatMap(p=>{const f=currentFile(p);return f?[{id:p.id,description:p.descripcion??'Propuesta de portada',status:p.estado,rrppApproved:!!p.fechaAprobadaRrpp,authorApproved:!!p.fechaAprobadaAutor,feedback:p.feedbackAutor??p.feedbackRrpp,fileId:f.id}]:[]})};
}
export async function listCreativeWorkflows(actor:AuthenticatedUser,projectId?:string){
 const rows=await db.select({id:creativeMeetingForms.requestId,projectId:creativeMeetingForms.projectId}).from(creativeMeetingForms).innerJoin(proyectos,eq(proyectos.id,creativeMeetingForms.projectId))
 .where(and(projectId?eq(proyectos.id,projectId):undefined,actor.rol==='autor'&&actor.autorId?authorScope(actor.autorId):undefined)).orderBy(desc(creativeMeetingForms.createdAt));
 const result:CreativeWorkflowView[]=[];for(const r of rows){try{result.push(await getCreativeWorkflow(r.id,actor));}catch(e){if(![403,404].includes((e as {status:number}).status))throw e;}}
 return result;
}
export async function readCreativeWorkflowFile(id:string,fileId:string,actor:AuthenticatedUser){
 const view=await getCreativeWorkflow(id,actor);ensure(view.files.some(f=>f.id===fileId),'Archivo no disponible.',404);
 const [f]=await db.select().from(creativeWorkflowFiles).where(and(eq(creativeWorkflowFiles.requestId,id),eq(creativeWorkflowFiles.id,fileId)));ensure(f,'Archivo no disponible.',404);return f;
}
// Remote files created by a failed command are removed; the document remains
// pending in the app and can be retried with the same command ID.
export async function runCreativeWorkflow(id:string,input:CreativeWorkflowCommand,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 const initial=await access(id,actor);if(input.action==='recording'&&input.omitUpload)assertDevelopmentFileOmission();if((initial.w.data as State).commandIds?.includes(input.commandId))return {ok:true as const};const needsDrive=input.action==='recording'&&!input.omitUpload||input.action==='decide_brief'&&input.approve||input.action==='decide_cover'&&input.approve;
 const execute=async(archive?:(file:{name:string;mimeType:string;content:Buffer;size:number}|{url:string},approvedCover?:boolean)=>Promise<string>)=>db.transaction(async tx=>{
  const c=await access(id,actor,tx,true),data:State=structuredClone(c.w.data),now=new Date(),at=now.toISOString(),today=diaCaracas(now),role=actor.rol as CreativeParticipant;
  ensure(!['retirado','culminado','pausado','stand_by'].includes(c.p.estado)&&!['cancelada','rechazada'].includes(c.r.estado)&&!c.dc?.fechaCierre&&(!c.wi||!['cancelado','completado'].includes(c.wi.estado)),'Esta intervención no admite cambios.',409);
  if(data.commandIds?.includes(input.commandId))return {ok:true as const};
  const only=(allowed:string[])=>ensure(allowed.includes(actor.rol),'Esta acción corresponde a otro participante.',403);
  const accepted=()=>ensure(c.r.estado==='resuelta'&&c.dc?.tipo==='concepto_portada'&&c.wi,'Primero el Líder Creativo debe aceptar la solicitud.');
  const saveFile=async(source:FileInput,kind:'brief'|'signed_brief'|'cover',proposalId?:string)=>{
   const decoded=decodeCreativeFile(source);ensure(kind==='cover'?['application/pdf','image/png','image/jpeg','image/webp'].includes(decoded.mimeType):decoded.mimeType==='application/pdf','Usa PDF para el brief e imágenes o PDF para las portadas.',400);
   const [saved]=await tx.insert(creativeWorkflowFiles).values({...decoded,requestId:id,uploadedById:actor.id,uploadKey:kind==='cover'?randomUUID():input.commandId,kind,proposalId}).returning();return saved!;
  };
  if(input.action==='meet_link'){
   only(['especialista']);ensure(!data.completedAt,'La reunión ya terminó.');data.meetUrl=input.url;await notify(tx,c,'Ya está disponible el enlace de Meet para la reunión creativa.',['autor','lider_creativo']);
  }else if(input.action==='propose_change'){
   only(['autor','especialista','lider_creativo']);accepted();ensure(!data.completedAt,'La reunión ya terminó.');ensure(new Date(input.meetingAt)>now,'Propón una fecha y hora futura.',400);ensure(input.meetingAt!==data.meetingAt,'La nueva fecha debe ser diferente.',400);
   ensure(!data.changes.some(x=>x.status==='pending'),'Ya hay una propuesta de horario esperando respuesta.');
   const ids=await participantIds(c,tx);ensure(Object.values(ids).every(Boolean),'Los tres participantes necesitan una cuenta activa antes de solicitar el cambio.');ensure(ids[role]===actor.id,'El cambio corresponde a los participantes actuales.',403);
   data.changes.push({id:input.commandId,proposedAt:at,meetingAt:input.meetingAt,reason:input.reason,requestedBy:role,status:'pending',approvals:{[role]:{userId:actor.id,at,approved:true}}});await notify(tx,c,'Hay una propuesta de cambio de fecha y hora para la reunión creativa.');
  }else if(input.action==='decide_change'){
   only(['autor','especialista','lider_creativo']);accepted();ensure(!data.completedAt,'La reunión ya terminó.');const change=data.changes.find(x=>x.id===input.changeId);ensure(change?.status==='pending','El cambio ya fue resuelto.');ensure(role!==change.requestedBy,'El solicitante no puede aprobar por los otros participantes.',403);
   const ids=await participantIds(c,tx);ensure(ids[role]===actor.id,'Solo el participante actual puede responder.',403);ensure(!change.approvals[role],'Ya respondiste a esta propuesta.');
   change.approvals[role]={userId:actor.id,at,approved:input.approve};if(!input.approve)change.status='rejected';
   else if((['autor','especialista','lider_creativo'] as const).every(r=>change.approvals[r]?.approved&&change.approvals[r]?.userId===ids[r])){
    ensure(new Date(change.meetingAt)>now,'La fecha propuesta ya pasó. Rechaza esta propuesta y acuerden otra.');change.status='approved';data.meetingAt=change.meetingAt;
    await tx.update(creativeMeetingForms).set({data:{...c.form.data,meetingAt:change.meetingAt}}).where(eq(creativeMeetingForms.requestId,id));await tx.update(direccionesCreativas).set({fechaReunion:diaCaracas(new Date(change.meetingAt))}).where(eq(direccionesCreativas.id,id));
   }await notify(tx,c,change.status==='approved'?'Los tres participantes confirmaron el nuevo horario de la reunión creativa.':change.status==='rejected'?'El cambio de horario fue rechazado. Se mantiene la fecha anterior.':'Se recibió una aprobación del cambio de horario; falta el otro participante.');
  }else if(input.action==='complete_meeting'){
   only(['especialista']);accepted();ensure(data.meetUrl,'Comparte primero el enlace de Meet.');ensure(!data.changes.some(x=>x.status==='pending'),'Resuelvan primero el cambio de horario pendiente.');ensure(!data.completedAt,'La reunión ya está marcada como terminada.');data.completedAt=at;
   await tx.update(direccionesCreativas).set({reunionRealizada:true,fechaReunion:diaCaracas(new Date(data.meetingAt))}).where(eq(direccionesCreativas.id,id));await notify(tx,c,'La reunión creativa terminó. El Especialista cargará la grabación.');
  }else if(input.action==='recording'){
   only(['especialista']);accepted();ensure(data.completedAt,'Marca primero la reunión como terminada.');ensure(!data.recordingUrl,'La grabación ya está archivada.');ensure([input.file,input.url,input.omitUpload].filter(Boolean).length===1,'Selecciona un video, un enlace de Drive o marcar como subido en desarrollo.',400);
   if(input.omitUpload)data.recordingOmitted=true;
   else if(input.file){const f=input.file,ext=f.name.split('.').pop()?.toLowerCase(),content=Buffer.from(f.contentBase64,'base64');ensure(/^[^\\/\x00-\x1f]{1,180}$/.test(f.name)&&/^[A-Za-z0-9+/]+={0,2}$/.test(f.contentBase64)&&content.length>0&&content.length<=50*1024**2,'Usa un video de hasta 50 MB.',400);ensure(ext==='webm'?content.subarray(0,4).equals(Buffer.from([26,69,223,163])):['mp4','mov'].includes(ext??'')&&['ftyp','moov','mdat'].includes(content.subarray(4,8).toString()),'Selecciona un video MP4, MOV o WEBM válido.',400);data.recordingUrl=await archive!({name:f.name,content,size:content.length,mimeType:ext==='webm'?'video/webm':ext==='mov'?'video/quicktime':'video/mp4'});}
   else data.recordingUrl=await archive!({url:input.url!});
   if(!input.omitUpload)delete data.recordingOmitted;
   await tx.update(direccionesCreativas).set({enlaceGrabacion:data.recordingUrl??null}).where(eq(direccionesCreativas.id,id));await notify(tx,c,input.omitUpload?'La grabación se marcó como subida en desarrollo, sin cargar un archivo.':'La grabación de la reunión creativa está disponible en Diseño.');
  }else if(input.action==='submit_brief'){
   only(['lider_creativo']);accepted();ensure(data.completedAt,'Marca primero la reunión creativa como terminada.');const previous=data.briefs.at(-1);ensure(!previous||previous.status==='changes_requested','El brief actual ya fue enviado o aprobado.');const f=await saveFile(input.file,'brief');
   data.briefs.push({id:input.commandId,number:data.briefs.length+1,fileId:f.id,sentAt:at,status:'pending'});
   await tx.update(direccionesCreativas).set({briefEnlace:'/api/creative-workflow/'+id+'/files/'+f.id,fechaBriefEnviadoEspecialista:today,fechaBriefEnviadoAutor:today,fechaBriefAprobadoAutor:null,briefFeedback:null,briefFeedbackAt:null}).where(eq(direccionesCreativas.id,id));await notify(tx,c,'Revisa el nuevo brief creativo. Puedes solicitar cambios o subirlo con ambas firmas.',['autor','especialista']);
  }else if(input.action==='decide_brief'){
   only(['autor']);accepted();const brief=data.briefs.at(-1);ensure(brief?.id===input.versionId&&brief.status==='pending','Esta versión del brief ya no está pendiente.');
   brief.decidedAt=at;if(input.approve){ensure(input.file&&input.bothSigned,'Sube el PDF firmado por ti y por el Líder Creativo.',400);const signed=await saveFile(input.file,'signed_brief');const url=await archive!(decodeCreativeFile(input.file));brief.status='approved';brief.signedFileId=signed.id;brief.driveUrl=url;await tx.update(creativeWorkflowFiles).set({driveUrl:url}).where(eq(creativeWorkflowFiles.id,signed.id));await tx.update(direccionesCreativas).set({briefEnlace:url,fechaBriefAprobadoAutor:today,briefFeedback:null,briefFeedbackAt:null}).where(eq(direccionesCreativas.id,id));}
   else{ensure(input.feedback,'Escribe los cambios que necesitas.',400);brief.status='changes_requested';brief.feedback=input.feedback;await tx.update(direccionesCreativas).set({briefFeedback:input.feedback,briefFeedbackAt:now,fechaBriefAprobadoAutor:null}).where(eq(direccionesCreativas.id,id));}
   await notify(tx,c,input.approve?'El Autor aprobó y subió el brief con ambas firmas. Ya está archivado en Diseño.':'El Autor solicitó cambios al brief creativo.',['lider_creativo','especialista']);
  }else if(input.action==='submit_covers'||input.action==='revise_cover'){
   only(['lider_creativo']);accepted();ensure(data.briefs.at(-1)?.status==='approved','Primero el Autor debe aprobar y subir el brief con ambas firmas.');
   const proposals=await tx.select().from(fichaDisenoPropuestas).where(eq(fichaDisenoPropuestas.direccionCreativaId,id));ensure(!proposals.some(p=>p.fechaAprobadaAutor),'Ya hay una portada aprobada por el Autor.');
   const [ficha]=await tx.select().from(fichasTrazabilidad).where(eq(fichasTrazabilidad.proyectoId,c.p.id));ensure(ficha,'Falta el expediente del proyecto.');
   if(input.action==='submit_covers'){ensure(!proposals.length,'Las propuestas existentes se actualizan desde Solicitar ajustes.');for(const source of input.files){const [p]=await tx.insert(fichaDisenoPropuestas).values({fichaId:ficha.id,direccionCreativaId:id,descripcion:source.description||source.name,estado:'Pendiente RRPP'}).returning();const f=await saveFile(source,'cover',p!.id);await tx.update(fichaDisenoPropuestas).set({enlace:'/api/creative-workflow/'+id+'/files/'+f.id}).where(eq(fichaDisenoPropuestas.id,p!.id));}}
   else{const p=proposals.find(p=>p.id===input.proposalId);ensure(p&&['Devuelta por RRPP','Feedback del autor'].includes(p.estado??''),'Esta propuesta todavía está esperando revisión.');const f=await saveFile(input.file,'cover',p.id);await tx.update(fichaDisenoPropuestas).set({descripcion:input.description||input.file.name,enlace:'/api/creative-workflow/'+id+'/files/'+f.id,fechaAprobadaRrpp:null,fechaEnviadaAutor:null,fechaAprobadaAutor:null,feedbackAutor:null,feedbackRrpp:null,estado:'Pendiente RRPP',revisedAt:now}).where(eq(fichaDisenoPropuestas.id,p.id));}
   await tx.insert(notificaciones).values({proyectoId:c.p.id,rolDestino:'rrpp',mensaje:'Hay nuevas propuestas de portada para revisar.',targetPath:'/rrpp/proyectos?proyecto='+c.p.id+'&tab=conceptos'});
  }else if(input.action==='decide_cover'){
   only(['autor','rrpp']);accepted();const [proposal]=await tx.select().from(fichaDisenoPropuestas).where(and(eq(fichaDisenoPropuestas.id,input.proposalId),eq(fichaDisenoPropuestas.direccionCreativaId,id)));ensure(proposal,'Propuesta no encontrada.',404);
   const approved=await tx.select({id:fichaDisenoPropuestas.id}).from(fichaDisenoPropuestas).where(and(eq(fichaDisenoPropuestas.direccionCreativaId,id),sql`${fichaDisenoPropuestas.fechaAprobadaAutor} IS NOT NULL`));ensure(!approved.length,'El Autor ya eligió una portada.');
   ensure(actor.rol==='rrpp'?proposal.estado==='Pendiente RRPP':!!proposal.fechaAprobadaRrpp&&proposal.estado==='Aprobada por RRPP','La propuesta no está pendiente de tu revisión.');ensure(input.approve||input.feedback,'Escribe los cambios que necesitas.',400);
   const [f]=await tx.select().from(creativeWorkflowFiles).where(and(eq(creativeWorkflowFiles.proposalId,proposal.id),sql`${proposal.enlace} LIKE '%' || ${creativeWorkflowFiles.id}::text`));ensure(f,'Archivo no disponible.');
   ensure(input.fileId===f.id,'La propuesta cambió desde que la abriste. Actualiza la guía y revisa el nuevo archivo antes de decidir.');
   let url:string|undefined;if(input.approve){url=await archive!({name:(actor.rol==='autor'?'FINAL-':'RRPP-')+f.name,mimeType:f.mimeType,content:f.content,size:f.size},true);await tx.update(creativeWorkflowFiles).set({driveUrl:url}).where(eq(creativeWorkflowFiles.id,f.id));}
   await tx.update(fichaDisenoPropuestas).set(actor.rol==='rrpp'?{fechaAprobadaRrpp:input.approve?today:null,fechaEnviadaAutor:input.approve?today:null,estado:input.approve?'Aprobada por RRPP':'Devuelta por RRPP',feedbackRrpp:input.approve?null:input.feedback}:{fechaAprobadaAutor:input.approve?today:null,estado:input.approve?'Aprobada por autor':'Feedback del autor',feedbackAutor:input.approve?null:input.feedback}).where(eq(fichaDisenoPropuestas.id,proposal.id));
   if(actor.rol==='autor'&&input.approve)await tx.update(fichaDisenoPropuestas).set({estado:'No seleccionada'}).where(and(eq(fichaDisenoPropuestas.direccionCreativaId,id),sql`${fichaDisenoPropuestas.id}<>${proposal.id}`));
   await notify(tx,c,actor.rol==='rrpp'?(input.approve?'RRPP aprobó una propuesta de portada. Ya puede revisarla el Autor.':'RRPP solicitó nuevas propuestas de portada.'):(input.approve?'El Autor aprobó la portada. La versión final está archivada en Diseño / Portada aprobada.':'El Autor solicitó cambios a la portada. La nueva versión pasará otra vez por RRPP.'));
  }
  data.commandIds=[...(data.commandIds??[]),input.commandId];await tx.update(creativeWorkflows).set({data,updatedAt:now}).where(eq(creativeWorkflows.requestId,id));
  await portalAudit(tx,actor.id,c.p.id,'CREATIVE_WORKFLOW_'+input.action.toUpperCase(),id,{commandId:input.commandId,action:input.action,...('omitUpload' in input?{omitUpload:input.omitUpload}:{}),...('feedback' in input?{feedback:input.feedback}:{})});return {ok:true as const};
 });
 if(!needsDrive)return execute();
 return operate(async({integration,storage})=>{
  const [workspace]=await db.select().from(projectDriveWorkspaces).where(and(eq(projectDriveWorkspaces.projectId,initial.p.id),eq(projectDriveWorkspaces.status,'READY')));ensure(workspace&&workspace.integrationId===integration.id&&workspace.storageContextId===integration.storageContextId,'El espacio de Drive del proyecto no está disponible.');
  const [design]=await db.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId,workspace.id),eq(projectDriveFolders.key,'DESIGN'),eq(projectDriveFolders.status,'READY')));ensure(design,'La carpeta de Diseño no está disponible.');
  const created:string[]=[];
  try{return await execute(async(source,approvedCover=false)=>{
   let folder=design.driveFolderId;
   if(approvedCover){const existing=(await storage.listFolders({parentFolderId:folder})).find(f=>f.name==='Portada aprobada'&&!f.trashed&&f.parents.includes(folder));folder=existing?.providerFileId??(await storage.createFolder({name:'Portada aprobada',parentFolderId:folder,appProperties:{panhouseProjectId:initial.p.id,panhouseFolderKey:'DESIGN_APPROVED_COVER'}})).providerFileId;}
   let saved;if('url' in source){ensure(storage.copyFile,'La conexión no admite importar grabaciones.');const fileId=parseEditorialDriveId(source.url),resourceKey=new URL(source.url).searchParams.get('resourcekey')??undefined;ensure(!resourceKey||/^[\w-]+$/.test(resourceKey),'La clave del enlace de Drive no es válida.',400);const copyInput={fileId,name:'Reunión creativa - '+initial.p.codigo,parentFolderId:folder,resourceKey};
    try{const metadata=await storage.getMetadata(fileId);ensure(!metadata.trashed&&metadata.mimeType.startsWith('video/'),'El enlace debe corresponder a una grabación de video.',400);saved=await storage.copyFile(copyInput);}catch(error){if(!(error instanceof DriveIntegrationError)||!['DRIVE_ACCESS_DENIED','NOT_FOUND'].includes(error.code)||!storage.importPublicVideo)throw error;saved=await storage.importPublicVideo(copyInput);}
   }
   else{ensure(storage.uploadFile,'La conexión no admite subir archivos.');saved=await storage.uploadFile({name:source.name,mimeType:source.mimeType,content:source.content,parentFolderId:folder,appProperties:{panhouseProjectId:initial.p.id,panhouseCreativeProcessId:id,panhouseCommandId:input.commandId}});}
   created.push(saved.providerFileId);return saved.webViewLink??'https://drive.google.com/file/d/'+saved.providerFileId+'/view';
  });}catch(e){for(const f of created)await storage.deleteFileOrFolder(f).catch(()=>{});throw e;}
 });
}
export async function workflowRrppDecision(proposalId:string,input:{aprobar:boolean;observaciones?:string|null;fileId?:string},actor:AuthenticatedUser){
 const [f]=await db.select({requestId:creativeWorkflowFiles.requestId}).from(creativeWorkflowFiles).where(eq(creativeWorkflowFiles.proposalId,proposalId)).limit(1);if(!f)return null;
 ensure(input.fileId,'Actualiza la bandeja y abre la versión actual de la portada antes de decidir.');
 return runCreativeWorkflow(f.requestId,{action:'decide_cover',commandId:randomUUID(),proposalId,fileId:input.fileId,approve:input.aprobar,feedback:input.observaciones??undefined},actor);
}
