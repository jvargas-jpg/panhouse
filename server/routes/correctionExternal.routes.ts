import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {requireAuth,requireRole,enforceSessionContext} from '../middleware/auth.middleware.js';
import {AuthorPortalError} from '../helpers/authorPortal.js';
import {DriveIntegrationError} from '../modules/integrations/google-drive/errors.js';
import {correctionContractContext,externalCorrectionStatus,requestExternalCorrection,correctionContractSchema,externalCorrectionView,confirmExternalContract,uploadExternalCorrection,downloadExternalCorrection,completeExternalCorrection,correctionExternalFileSchema} from '../helpers/correctionExternal.js';
import {deliverAuthorMail} from '../helpers/authorMail.js';
import {db} from '../db/client.js';
import {authorMailOutbox} from '../db/schema/index.js';
import {and,eq,isNull} from 'drizzle-orm';
import {env} from '../config/env.js';
import type {CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
const params=z.object({id:z.string().uuid()}),slot=z.enum(['reviewed','corrected','report']);
export async function correctionExternalRoutes(app:FastifyInstance,options:{drive?:CorporateDriveOperation}={}){
 app.addHook('onSend',async(_req,reply,payload)=>{reply.header('Cache-Control','no-store').header('Referrer-Policy','no-referrer').header('X-Content-Type-Options','nosniff');return payload;});
 app.setErrorHandler((error,req,reply)=>{
  if(error instanceof AuthorPortalError)return reply.code(error.status).send({error:error.message});
  if(error instanceof DriveIntegrationError)return reply.code(error.statusCode).send({error:error.message});
  if(error instanceof z.ZodError)return reply.code(400).send({error:'Revisa los campos del formulario',details:error.flatten()});
  req.log.error(error,'External correction failed');return reply.code(503).send({error:'No se pudo completar la operación. Inténtalo de nuevo.'});
 });
 const staff={preHandler:[enforceSessionContext,requireAuth,requireRole('especialista')]};
 app.get('/proyectos/:id/contrato-correccion/contexto',staff,async req=>correctionContractContext(params.parse(req.params).id,req.user!,options.drive));
 app.get('/proyectos/:id/contrato-correccion',{preHandler:[enforceSessionContext,requireAuth,requireRole('especialista','jefe_area')]},async req=>({contract:await externalCorrectionStatus(params.parse(req.params).id,req.user!)}));
 app.post('/proyectos/:id/contrato-correccion',staff,async req=>{
  const result=await requestExternalCorrection(params.parse(req.params).id,correctionContractSchema.parse(req.body),req.user!,options.drive);
  await deliverAuthorMail('correction-contract:'+result.id);return result;
 });
 app.post('/proyectos/:id/contrato-correccion/reenviar',staff,async req=>{
  z.object({}).strict().parse(req.body??{});const status=await externalCorrectionStatus(params.parse(req.params).id,req.user!);
  if(!status||status.state!=='waiting_contract')throw new AuthorPortalError(409,'No hay un contrato pendiente de envío');
  await db.update(authorMailOutbox).set({nextAttemptAt:new Date()}).where(and(eq(authorMailOutbox.key,'correction-contract:'+status.id),isNull(authorMailOutbox.sentAt)));
  return deliverAuthorMail('correction-contract:'+status.id);
 });
 // Bearer tokens come from the URL fragment and never enter request URLs or access logs.
 const guard=async(req:import('fastify').FastifyRequest)=>{
  if(!['GET','HEAD'].includes(req.method)&&req.headers.origin&&req.headers.origin!==new URL(env.APP_FRONTEND_URL).origin)throw new AuthorPortalError(403,'Origen no autorizado');
  if(!/^Bearer [a-f0-9]{64}$/.test(req.headers.authorization??''))throw new AuthorPortalError(404,'Enlace no válido');
 };
 const bearer=(req:import('fastify').FastifyRequest)=>req.headers.authorization!.slice(7);
 app.get('/externo/contratos/:id',{preHandler:guard},async req=>externalCorrectionView(params.parse(req.params).id,bearer(req),'talento'));
 app.post('/externo/contratos/:id/confirmar',{preHandler:guard},async req=>{z.object({confirm:z.literal(true)}).strict().parse(req.body);return confirmExternalContract(params.parse(req.params).id,bearer(req));});
 app.get('/externo/correcciones/:id',{preHandler:guard},async req=>externalCorrectionView(params.parse(req.params).id,bearer(req),'corrector'));
 app.get('/externo/correcciones/:id/tripa',{preHandler:guard},async(req,reply)=>{
  const file=await downloadExternalCorrection(params.parse(req.params).id,bearer(req),options.drive);
  return reply.header('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`).type(file.mimeType).send(file.content);
 });
 app.post('/externo/correcciones/:id/archivos/:slot',{preHandler:guard,bodyLimit:28_100_000},async req=>{const p=params.extend({slot}).parse(req.params);return uploadExternalCorrection(p.id,bearer(req),p.slot,correctionExternalFileSchema.parse(req.body),options.drive);});
 app.post('/externo/correcciones/:id/completar',{preHandler:guard},async req=>{z.object({confirm:z.literal(true)}).strict().parse(req.body);return completeExternalCorrection(params.parse(req.params).id,bearer(req));});
}
