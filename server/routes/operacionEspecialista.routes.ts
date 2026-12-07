import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { ErrorFichaViva } from '../helpers/fichaViva.js';
import { guardarPreparacionInicial, preparacionInicialSchema, subirDocumentoPreparacion, subirDocumentoPreparacionSchema } from '../helpers/preparacionInicial.js';
import { solicitarProcesoArea, actuarSolicitudArea } from '../helpers/solicitudesArea.js';
import type { Readable } from 'node:stream';
import type { CorporateDriveOperation } from '../modules/integrations/google-drive/corporate.js';
import { DriveIntegrationError } from '../modules/integrations/google-drive/errors.js';
import { omitirDocumentoPreparacion, importarDocumentoPreparacion, importarDocumentoPreparacionSchema, preparationDocumentCampoSchema, subirArchivoPreparacion } from '../helpers/preparationFiles.js';
import { DOCUMENT_UPLOAD_LIMIT, VIDEO_UPLOAD_LIMIT } from '../../shared/preparationDocuments.js';
import { enviarMeetInicial, enviarMeetInicialSchema, pararPrimerContacto } from '../helpers/primerContacto.js';
import { AuthorPortalError } from '../helpers/authorPortal.js';

const proyectoParams = z.object({ proyectoId: z.string().uuid() });
const accion = z.object({ accion: z.enum(['revisar', 'informacion', 'responder', 'aceptar', 'rechazar']),
  texto: z.string().trim().min(10).max(2000).optional(), preguntaId: z.string().uuid().optional(), expectedVersion: z.number().int().positive().optional(),
}).strict();
export async function operacionEspecialistaRoutes(app: FastifyInstance, options:{drive?:CorporateDriveOperation}={}) {
  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof ErrorFichaViva) return reply.code(error.status).send({ error: error.message });
    if (error instanceof AuthorPortalError) return reply.code(error.status).send({error:error.message});
    if (error instanceof DriveIntegrationError) return reply.code(error.statusCode).send({error:error.message});
    if (error instanceof z.ZodError) return reply.code(400).send({ error: 'Datos de operación inválidos', detalles: error.flatten().fieldErrors });
    throw error;
  });
  app.patch('/proyectos/:proyectoId/preparacion-inicial', { preHandler: [requireAuth, requireRole('especialista')] }, async req => {
    const { proyectoId } = proyectoParams.parse(req.params);
    return guardarPreparacionInicial(proyectoId, preparacionInicialSchema.parse(req.body), req.user!);
  });
  app.post('/proyectos/:proyectoId/primer-contacto/enviar',{preHandler:[requireAuth,requireRole('especialista')]},async req=>enviarMeetInicial(proyectoParams.parse(req.params).proyectoId,enviarMeetInicialSchema.parse(req.body),req.user!));
  app.post('/proyectos/:proyectoId/primer-contacto/parar',{preHandler:[requireAuth,requireRole('especialista')]},async req=>{
    z.object({}).strict().parse(req.body??{});return pararPrimerContacto(proyectoParams.parse(req.params).proyectoId,req.user!);
  });
  // Subida real (no enlace pegado) a la carpeta raíz del proyecto en Drive.
  app.post('/proyectos/:proyectoId/preparacion-inicial/documentos', { preHandler: [requireAuth, requireRole('especialista')], bodyLimit: 28_100_000 }, async req => {
    const { proyectoId } = proyectoParams.parse(req.params);
    return subirDocumentoPreparacion(proyectoId, subirDocumentoPreparacionSchema.parse(req.body), req.user!,options.drive);
  });
  app.post('/proyectos/:proyectoId/preparacion-inicial/documentos/importar',{preHandler:[requireAuth,requireRole('especialista')]},async req=>{
    const {proyectoId}=proyectoParams.parse(req.params);
    return importarDocumentoPreparacion(proyectoId,importarDocumentoPreparacionSchema.parse(req.body),req.user!,options.drive);
  });
  app.post('/proyectos/:proyectoId/preparacion-inicial/documentos/:campo/omitir',{preHandler:[requireAuth,requireRole('especialista')]},async req=>{
    const {proyectoId,campo}=proyectoParams.extend({campo:preparationDocumentCampoSchema}).parse(req.params);
    z.object({}).strict().parse(req.body??{});
    return omitirDocumentoPreparacion(proyectoId,campo,req.user!,options.drive);
  });
  // Raw binary avoids base64 overhead for meeting recordings. The helper bounds and validates the stream.
  await app.register(async binary=>{
    binary.addContentTypeParser('application/octet-stream',(_request,payload,done)=>done(null,payload));
    binary.post('/proyectos/:proyectoId/preparacion-inicial/documentos/:campo/archivo',{preHandler:[requireAuth,requireRole('especialista')],bodyLimit:VIDEO_UPLOAD_LIMIT},async req=>{
      if(req.headers['content-type']?.split(';')[0]!=='application/octet-stream')throw new ErrorFichaViva(415,'Envía el archivo como contenido binario');
      const {proyectoId,campo}=proyectoParams.extend({campo:preparationDocumentCampoSchema}).parse(req.params);
      const length=req.headers['content-length'];
      if(length!==undefined&&Number(length)===0)throw new ErrorFichaViva(400,'El archivo está vacío');
      if(length!==undefined&&Number(length)>(campo==='grabacion'?VIDEO_UPLOAD_LIMIT:DOCUMENT_UPLOAD_LIMIT))throw new ErrorFichaViva(413,'El archivo supera el tamaño permitido');
      const {name}=z.object({name:z.string().min(1).max(250)}).strict().parse(req.query);
      return subirArchivoPreparacion(proyectoId,campo,name,req.body as Readable,req.user!,options.drive);
    });
  });
  for (const tipo of ['lanzamiento', 'impresion'] as const) {
    app.post(`/proyectos/:proyectoId/solicitar-${tipo}`, { preHandler: [requireAuth, requireRole('especialista')] }, async req => {
      const { proyectoId } = proyectoParams.parse(req.params);
      z.object({}).strict().parse(req.body ?? {});
      return solicitarProcesoArea(proyectoId, tipo, req.user!);
    });
  }
  app.post('/solicitudes-area/:id/acciones', { preHandler: [requireAuth, requireRole('especialista', 'rrpp')] }, async req => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { accion: command, ...datos } = accion.parse(req.body);
    return actuarSolicitudArea(id, command, req.user!, datos);
  });
}
