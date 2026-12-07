import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { chatAttachments, chatConversations, chatMessages, chatPresence } from '../db/schema/index.js';
import type { AuthenticatedUser } from './session.js';
import { ensure } from './authorPortal.js';
import type { Tx } from './tx.js';
import { mediaKind, type ChatAttachment, type ChatContact, type ChatMessage } from '../../shared/messenger.js';
import { removePrivateMedia, savePrivateMedia } from './privateMedia.js';
import type { Readable } from 'node:stream';

type Pair={authorId:string;specialistId:string;projectId:string;title:string;current:boolean};
// Relationships come from current project membership and the formal assignment history.
// Completed books keep their specialist; another author's contacts are never discoverable.
async function relationships(actor:AuthenticatedUser,client:Tx|typeof db=db):Promise<Pair[]>{
 ensure(['autor','especialista'].includes(actor.rol),'Acceso no autorizado',403);
 const result=await client.execute(sql`
  SELECT DISTINCT a.id AS "authorId", s.id AS "specialistId",p.id AS "projectId",coalesce(p.titulo_definitivo,p.titulo,'Tu libro') AS title,
   coalesce(s.id=coalesce((SELECT usuario_id FROM project_assignments WHERE proyecto_id=p.id AND tipo='especialista' AND work_item_id IS NULL AND finalizado_en IS NULL LIMIT 1),CASE WHEN NOT EXISTS(SELECT 1 FROM project_assignments WHERE proyecto_id=p.id AND tipo='especialista' AND work_item_id IS NULL) THEN p.especialista_id ELSE NULL END),false) AND p.estado NOT IN ('culminado','retirado') AS current
  FROM proyectos p JOIN usuarios a ON a.rol='autor' AND (a.autor_id=p.autor_id OR EXISTS(SELECT 1 FROM proyectos_autores pa WHERE pa.proyecto_id=p.id AND pa.autor_id=a.autor_id))
  JOIN usuarios s ON s.rol='especialista' AND (s.id=p.especialista_id OR EXISTS(SELECT 1 FROM project_assignments h WHERE h.proyecto_id=p.id AND h.tipo='especialista' AND h.work_item_id IS NULL AND h.usuario_id=s.id))
  WHERE ${actor.rol==='autor'?sql`a.id=${actor.id}`:sql`s.id=${actor.id}`}`);
 return result.rows as Pair[];
}
export async function conversationAccess(id:string,actor:AuthenticatedUser,client:Tx|typeof db=db,lock=false){
 const q=client.select().from(chatConversations).where(eq(chatConversations.id,id));const [c]=await(lock?q.for('update'):q);
 ensure(c&&(c.authorUserId===actor.id||c.specialistUserId===actor.id),'Conversación no encontrada',404);
 const pairs=await relationships(actor,client);ensure(pairs.some(p=>p.authorId===c.authorUserId&&p.specialistId===c.specialistUserId),'Conversación no encontrada',404);
 return c;
}
export async function chatContacts(actor:AuthenticatedUser):Promise<ChatContact[]>{
 const pairs=await relationships(actor),unique=new Map<string,Pair>();for(const p of pairs)unique.set(p.authorId+':'+p.specialistId,p);
 if(!unique.size)return [];
 // A stable conversation per pair means another book with the same specialist keeps its history.
 if(!actor.adminView)await db.insert(chatConversations).values([...unique.values()].map(p=>({authorUserId:p.authorId,specialistUserId:p.specialistId}))).onConflictDoNothing();
 const result=await db.execute<Omit<ChatContact,'projects'|'lastAt'>&{lastAt:string|null;authorId:string;specialistId:string}>(sql`
 SELECT c.id,peer.nombre AS name,peer.activo AS "canSend",
 EXISTS(SELECT 1 FROM chat_presence pr JOIN sesiones se ON se.public_id=pr.session_id WHERE pr.user_id=peer.id AND pr.last_seen>now()-interval '45 seconds' AND se.revoked_at IS NULL AND se.expires_at>now()) AND peer.activo AS online,
 (SELECT count(*)::int FROM chat_messages m WHERE m.conversation_id=c.id AND m.sender_id<>${actor.id} AND m.id>CASE WHEN c.author_user_id=${actor.id} THEN c.author_read_through ELSE c.specialist_read_through END) AS unread,
 (SELECT CASE WHEN m.text<>'' THEN left(m.text,100) ELSE 'Archivo adjunto' END FROM chat_messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) AS "lastMessage",
 (SELECT m.sent_at FROM chat_messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) AS "lastAt",c.author_user_id AS "authorId",c.specialist_user_id AS "specialistId"
 FROM chat_conversations c JOIN usuarios peer ON peer.id=CASE WHEN c.author_user_id=${actor.id} THEN c.specialist_user_id ELSE c.author_user_id END
 WHERE c.author_user_id=${actor.id} OR c.specialist_user_id=${actor.id} ORDER BY "lastAt" DESC NULLS LAST,peer.nombre`);
 return result.rows.flatMap(r=>{
  const projects=pairs.filter(p=>p.authorId===r.authorId&&p.specialistId===r.specialistId).map(p=>({id:p.projectId,title:p.title,current:p.current}));
  if(!projects.length)return [];return [{id:r.id,name:r.name,online:r.online,canSend:r.canSend,unread:r.unread,lastMessage:r.lastMessage,lastAt:r.lastAt?new Date(r.lastAt).toISOString():null,projects}];
 });
}
function attachmentDTO(a:typeof chatAttachments.$inferSelect):ChatAttachment{return {id:a.id,name:a.name,mime:a.mime,size:a.size,kind:mediaKind(a.mime)!,url:'/api/chat/attachments/'+a.id};}
async function messagesDTO(rows:typeof chatMessages.$inferSelect[],actorId:string):Promise<ChatMessage[]>{
 const files=rows.length?await db.select().from(chatAttachments).where(inArray(chatAttachments.messageId,rows.map(r=>r.id))):[];
 return rows.map(r=>({id:r.id,mine:r.senderId===actorId,text:r.text,sentAt:r.sentAt.toISOString(),attachments:files.filter(a=>a.messageId===r.id).map(attachmentDTO)}));
}
export async function chatPage(id:string,actor:AuthenticatedUser,before?:number,after?:number){
 const c=await conversationAccess(id,actor);const backwards=!after;
 const rows=await db.select().from(chatMessages).where(and(eq(chatMessages.conversationId,id),before?lt(chatMessages.id,before):undefined,after?gt(chatMessages.id,after):undefined)).orderBy(backwards?desc(chatMessages.id):asc(chatMessages.id)).limit(51);
 const hasMore=rows.length>50;rows.splice(50);if(backwards)rows.reverse();
 return {messages:await messagesDTO(rows,actor.id),hasMore,peerReadThrough:c.authorUserId===actor.id?c.specialistReadThrough:c.authorReadThrough};
}
export async function sendChat(id:string,actor:AuthenticatedUser,input:{text:string;clientKey:string;attachmentIds:string[]}){
 const message=await db.transaction(async tx=>{
  const c=await conversationAccess(id,actor,tx,true);
  const [old]=await tx.select().from(chatMessages).where(and(eq(chatMessages.conversationId,id),eq(chatMessages.senderId,actor.id),eq(chatMessages.clientKey,input.clientKey)));if(old)return old;
  const peer=await tx.execute(sql`SELECT activo FROM usuarios WHERE id=${c.authorUserId===actor.id?c.specialistUserId:c.authorUserId}`);ensure(peer.rows[0]?.activo,'Esta cuenta ya no está disponible',409);
  const files=input.attachmentIds.length?await tx.select().from(chatAttachments).where(inArray(chatAttachments.id,input.attachmentIds)).for('update'):[];
  ensure(files.length===input.attachmentIds.length&&files.every(f=>f.uploaderId===actor.id&&f.conversationId===id&&!f.messageId),'Uno de los adjuntos no está disponible',400);
  ensure(files.reduce((total,f)=>total+f.size,0)<=400*1024**2,'Los adjuntos de un mensaje pueden sumar hasta 400 MB',413);
  const [m]=await tx.insert(chatMessages).values({conversationId:id,senderId:actor.id,text:input.text,clientKey:input.clientKey}).returning();
  if(files.length)await tx.update(chatAttachments).set({messageId:m!.id}).where(inArray(chatAttachments.id,files.map(f=>f.id)));
  return m!;
 });
 // Chat deliberately has no dependency on notificaciones, authorNotice or email.
 return (await messagesDTO([message],actor.id))[0]!;
}
export async function readChat(id:string,actor:AuthenticatedUser,through:number){
 await db.transaction(async tx=>{
  const c=await conversationAccess(id,actor,tx,true);
  const [last]=await tx.select({id:chatMessages.id}).from(chatMessages).where(and(eq(chatMessages.conversationId,id),sql`${chatMessages.id}<=${through}`)).orderBy(desc(chatMessages.id)).limit(1);
  if(last)await tx.update(chatConversations).set(c.authorUserId===actor.id?{authorReadThrough:Math.max(c.authorReadThrough,last.id)}:{specialistReadThrough:Math.max(c.specialistReadThrough,last.id)}).where(eq(chatConversations.id,id));
 });return {ok:true};
}
export async function uploadChat(id:string,actor:AuthenticatedUser,input:Readable,name:string,mime:string){
 await conversationAccess(id,actor);
 const expired=await db.delete(chatAttachments).where(and(eq(chatAttachments.uploaderId,actor.id),isNull(chatAttachments.messageId),lt(chatAttachments.createdAt,new Date(Date.now()-86400000)))).returning();
 await Promise.allSettled(expired.map(f=>removePrivateMedia(f.storageKey)));
 const pending=await db.select({n:sql<number>`count(*)::int`}).from(chatAttachments).where(and(eq(chatAttachments.uploaderId,actor.id),isNull(chatAttachments.messageId)));
 ensure((pending[0]?.n??0)<20,'Envía o retira los adjuntos pendientes antes de subir otros',409);
 const file=await savePrivateMedia(input,name,mime);
 try{await conversationAccess(id,actor);const [row]=await db.insert(chatAttachments).values({...file,conversationId:id,uploaderId:actor.id}).returning();return attachmentDTO(row!);}catch(e){await removePrivateMedia(file.storageKey);throw e;}
}
export async function chatFile(id:string,actor:AuthenticatedUser){
 const [file]=await db.select().from(chatAttachments).where(eq(chatAttachments.id,id));ensure(file,'Archivo no encontrado',404);await conversationAccess(file.conversationId,actor);ensure(file.messageId||file.uploaderId===actor.id,'Archivo no encontrado',404);return file;
}
export async function deleteChatUpload(id:string,actor:AuthenticatedUser){
 const file=await chatFile(id,actor);ensure(file.uploaderId===actor.id&&!file.messageId,'Este archivo ya pertenece a un mensaje',409);
 const removed=await db.delete(chatAttachments).where(and(eq(chatAttachments.id,id),isNull(chatAttachments.messageId))).returning();if(removed.length)await removePrivateMedia(file.storageKey);return {ok:true};
}
export async function chatHeartbeat(actor:AuthenticatedUser,clientId:string,sessionId:string,active:boolean){
 await db.delete(chatPresence).where(and(eq(chatPresence.userId,actor.id),lt(chatPresence.lastSeen,sql`now()-interval '1 day'`)));
 if(!active)await db.delete(chatPresence).where(and(eq(chatPresence.userId,actor.id),eq(chatPresence.clientId,clientId)));
 else await db.insert(chatPresence).values({userId:actor.id,clientId,sessionId,lastSeen:sql`now()`}).onConflictDoUpdate({target:[chatPresence.userId,chatPresence.clientId],set:{sessionId,lastSeen:sql`now()`}});
 return {ok:true};
}
