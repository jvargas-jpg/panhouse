import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {requireAuth,requireRole} from '../middleware/auth.middleware.js';
import {AuthorPortalError} from '../helpers/authorPortal.js';
import {DriveIntegrationError} from '../modules/integrations/google-drive/errors.js';
import {creativeWorkflowCommandSchema,getCreativeWorkflow,listCreativeWorkflows,readCreativeWorkflowFile,runCreativeWorkflow,type CreativeWorkflowCommand} from '../helpers/creativeWorkflow.js';
import type {CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
export async function creativeWorkflowRoutes(app:FastifyInstance,options:{drive?:CorporateDriveOperation;authorOnly?:boolean}){
 const auth=[requireAuth,requireRole(...(options.authorOnly?['autor'] as const:['especialista','lider_creativo','rrpp','jefe_area'] as const))];
 app.setErrorHandler((error,_req,reply)=>{
  if(error instanceof AuthorPortalError)return reply.code(error.status).send({error:error.message});
  if(error instanceof DriveIntegrationError)return reply.code(error.statusCode).send({error:error.message});
  if(error instanceof z.ZodError)return reply.code(400).send({error:error.issues[0]?.message??'Revisa los datos.'});
  const known=error as {statusCode?:number;message:string};if(known.statusCode&&known.statusCode<500)return reply.code(known.statusCode).send({error:known.message});
  app.log.error(error);return reply.code(503).send({error:'No se pudo completar la acción. Tu entrega no se marcó como aprobada; puedes intentarlo de nuevo.'});
 });
 app.get('/',{preHandler:auth},async req=>{const q=z.object({projectId:z.string().uuid().optional()}).strict().parse(req.query);return {workflows:await listCreativeWorkflows(req.user!,q.projectId)};});
 app.get('/:id',{preHandler:auth},async req=>getCreativeWorkflow(z.object({id:z.string().uuid()}).parse(req.params).id,req.user!));
 app.post('/:id/commands',{preHandler:auth,bodyLimit:86_000_000},async req=>runCreativeWorkflow(z.object({id:z.string().uuid()}).parse(req.params).id,creativeWorkflowCommandSchema.parse(req.body) as CreativeWorkflowCommand,req.user!,options.drive));
 app.get('/:id/files/:fileId',{preHandler:auth},async(req,reply)=>{const p=z.object({id:z.string().uuid(),fileId:z.string().uuid()}).parse(req.params),f=await readCreativeWorkflowFile(p.id,p.fileId,req.user!);reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').header('Content-Security-Policy',"sandbox; default-src 'none'").header('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`);return reply.type(f.mimeType).send(f.content);});
}
