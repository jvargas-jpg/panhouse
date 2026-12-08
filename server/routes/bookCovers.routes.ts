import type { FastifyInstance } from 'fastify';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { AuthorPortalError, ensure } from '../helpers/authorPortal.js';
import { archiveExistingBookCover, bookCoverStatus, currentBookCover, ensureCoverAccess, uploadBookCover } from '../helpers/bookCovers.js';
import { servePrivateMedia } from '../helpers/privateMedia.js';
import { CHAT_LIMITS } from '../../shared/messenger.js';
import { env } from '../config/env.js';
import {DriveIntegrationError} from '../modules/integrations/google-drive/errors.js';
import type {CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
const params=z.object({id:z.string().uuid()});
export async function bookCoversRoutes(app:FastifyInstance,options:{drive?:CorporateDriveOperation}){
 app.addHook('onRequest',requireAuth);app.addHook('onRequest',requireRole('especialista','jefe_area','lider_creativo'));
 app.addHook('onRequest',async(req,reply)=>{if(req.method==='POST'&&req.headers.origin&&req.headers.origin!==new URL(env.APP_FRONTEND_URL).origin)return reply.code(403).send({error:'Origen no autorizado'});if(req.realAdmin&&req.method==='POST')return reply.code(403).send({error:'Modo de consulta: no se pueden subir archivos'});});
 app.setErrorHandler((error,req,reply)=>{if(error instanceof AuthorPortalError)return reply.code(error.status).send({error:error.message});if(error instanceof DriveIntegrationError)return reply.code(error.statusCode).send({error:error.message});if(error instanceof z.ZodError)return reply.code(400).send({error:'Revisa los datos de la portada'});req.log.error(error);return reply.code((error as {statusCode?:number}).statusCode??503).send({error:'No se pudo guardar la imagen en Diseño → Portada aprobada. Puedes intentarlo de nuevo.'});});
 app.get('/:id/book-cover',async req=>bookCoverStatus(params.parse(req.params).id,req.user!));
 app.post('/:id/book-cover/archive',async req=>{z.object({}).strict().parse(req.body??{});return archiveExistingBookCover(params.parse(req.params).id,req.user!,options.drive);});
 app.get('/:id/book-cover/image',async(req,reply)=>{const id=params.parse(req.params).id;await ensureCoverAccess(id,req.user!);const cover=await currentBookCover(id);ensure(cover,'Portada no disponible',404);return servePrivateMedia(req,reply,cover);});
 await app.register(async binary=>{
  binary.addContentTypeParser('application/octet-stream',(_req,payload,done)=>done(null,payload));
  binary.post('/:id/book-cover',{bodyLimit:CHAT_LIMITS.image,onRequest:async(req,reply)=>{if(!['especialista','lider_creativo'].includes(req.user!.rol))return reply.code(403).send({error:'Solo el Especialista asignado o el Líder Creativo pueden subir la portada'});await ensureCoverAccess(params.parse(req.params).id,req.user!);}},async req=>{
   if(req.headers['content-type']?.split(';')[0]!=='application/octet-stream')throw new AuthorPortalError(415,'Envía la imagen como contenido binario');
   const q=z.object({name:z.string().min(1).max(250),mime:z.string().max(80)}).strict().parse(req.query);return uploadBookCover(params.parse(req.params).id,req.user!,req.body as Readable,q.name,q.mime,options.drive);
  });
 });
}
