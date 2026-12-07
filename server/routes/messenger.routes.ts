import type { FastifyInstance } from 'fastify';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { AuthorPortalError } from '../helpers/authorPortal.js';
import { chatContacts, chatFile, chatHeartbeat, chatPage, conversationAccess, deleteChatUpload, readChat, sendChat, uploadChat } from '../helpers/messenger.js';
import { servePrivateMedia } from '../helpers/privateMedia.js';
import { CHAT_LIMITS } from '../../shared/messenger.js';
const id=z.string().uuid(),params=z.object({id});
export async function messengerRoutes(app:FastifyInstance){
 app.addHook('onRequest',requireAuth);app.addHook('onRequest',requireRole('autor','especialista'));
 app.addHook('onRequest',async(req,reply)=>{
  if(!['GET','HEAD'].includes(req.method)&&req.headers.origin&&req.headers.origin!==new URL(env.APP_FRONTEND_URL).origin)return reply.code(403).send({error:'Origen no autorizado'});
  if(req.realAdmin&&!['GET','HEAD'].includes(req.method))return reply.code(403).send({error:'Sal del modo de consulta para utilizar el chat'});
 });
 app.addHook('onSend',async(_req,reply,payload)=>{reply.header('Cache-Control','private, no-store');return payload;});
 app.setErrorHandler((error,req,reply)=>{
  if(error instanceof AuthorPortalError)return reply.code(error.status).send({error:error.message});
  if(error instanceof z.ZodError)return reply.code(400).send({error:'Revisa los datos del mensaje'});
  const status=(error as {statusCode?:number}).statusCode;
  if(status&&status<500)return reply.code(status).send({error:'No se pudo recibir el archivo o mensaje'});
  req.log.error(error,'Chat request failed');return reply.code(503).send({error:'No se pudo completar la operación. Inténtalo de nuevo.'});
 });
 app.get('/contacts',async req=>({contacts:await chatContacts(req.user!)}));
 app.get('/conversations/:id/messages',async req=>{
  const q=z.object({before:z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),after:z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional()}).refine(v=>!v.before||!v.after).parse(req.query);
  return chatPage(params.parse(req.params).id,req.user!,q.before,q.after);
 });
 app.post('/conversations/:id/messages',async req=>{
  const body=z.object({text:z.string().trim().max(10000).default(''),clientKey:id,attachmentIds:z.array(id).max(5).default([])}).strict().refine(v=>(v.text.length>0||v.attachmentIds.length>0)&&new Set(v.attachmentIds).size===v.attachmentIds.length).parse(req.body);
  return {message:await sendChat(params.parse(req.params).id,req.user!,body)};
 });
 app.post('/conversations/:id/read',async req=>readChat(params.parse(req.params).id,req.user!,z.object({through:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)}).strict().parse(req.body).through));
 app.post('/presence',async req=>{const b=z.object({clientId:id,active:z.boolean()}).strict().parse(req.body);return chatHeartbeat(req.user!,b.clientId,req.sessionPublicId!,b.active);});
 app.get('/attachments/:id',async(req,reply)=>servePrivateMedia(req,reply,await chatFile(params.parse(req.params).id,req.user!)));
 app.delete('/attachments/:id',async req=>deleteChatUpload(params.parse(req.params).id,req.user!));
 await app.register(async binary=>{
  binary.addContentTypeParser('application/octet-stream',(_req,payload,done)=>done(null,payload));
  binary.post('/conversations/:id/attachments',{bodyLimit:CHAT_LIMITS.video,onRequest:async req=>{await conversationAccess(params.parse(req.params).id,req.user!);}},async req=>{
   if(req.headers['content-type']?.split(';')[0]!=='application/octet-stream')throw new AuthorPortalError(415,'Envía el archivo como contenido binario');
   const q=z.object({name:z.string().min(1).max(250),mime:z.string().max(80)}).strict().parse(req.query);
   return {attachment:await uploadChat(params.parse(req.params).id,req.user!,req.body as Readable,q.name,q.mime)};
  });
 });
}
