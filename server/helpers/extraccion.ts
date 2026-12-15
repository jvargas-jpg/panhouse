import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { editorialAssets, notificaciones, projectDriveFolders, projectDriveWorkspaces, proyectos, reunionesExtraccion, reunionExtraccionSolicitudes } from '../db/schema/index.js';
import { verificarAccesoFichaViva, ErrorFichaViva } from './fichaViva.js';
import { registrarEvento } from './auditLog.js';
import { authorNotice, portalProject } from './authorPortal.js';
import { withCorporateDrive, type CorporateDriveOperation } from '../modules/integrations/google-drive/corporate.js';
import { safeDriveError } from '../modules/integrations/google-drive/errors.js';
import { findOrCreateChapterInterviewFolder } from '../modules/project-workspaces/interviewFolders.js';
import { workspaceSummaries } from '../modules/project-workspaces/queries.js';
import type { ActorFicha } from './intakeRrpp.js';
import type { AuthenticatedUser } from './session.js';
import type { Tx } from './tx.js';
import {allowEarlyMeetingCompletion} from './meetingCompletionPolicy.js';
import {editorialDriveUrl,readEditorialDriveSource} from './editorialFileSource.js';
import {privateMediaStream,removePrivateMedia,savePrivateMedia} from './privateMedia.js';
import type {Readable} from 'node:stream';
import {crudoChapterContext,welcomeMeeting} from './crudoChapters.js';
import {assertEditorialOwner} from './editorialAssets.js';

const sesion = z.object({
  fechaHora: z.string().datetime({ offset: true }),
  duracionMinutos: z.number().int().min(1).max(600),
});
export const programarSesionesExtraccionSchema = z.object({
  sesiones: z.array(sesion).max(10).optional(),
  reunionEstructura: sesion.optional(),
}).strict().refine(input => !!input.sesiones?.length || !!input.reunionEstructura, 'Programa al menos una reunión');
export const editarSesionExtraccionSchema = sesion.partial().strict().refine(datos => Object.keys(datos).length > 0, 'Indica la fecha, hora o duración a cambiar');

export async function listarReunionesExtraccion(proyectoId: string) {
  return db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId, proyectoId)).orderBy(asc(sql`case when ${reunionesExtraccion.tipo}='estructura' then 0 else 1 end`), asc(reunionesExtraccion.numero));
}
export const welcomeMeetingSchema=sesion.extend({meetUrl:z.string().url().max(500).refine(s=>/^https:\/\/meet\.google\.com\/[a-zA-Z0-9-]+$/.test(s),'Pega un enlace de Google Meet')}).strict();
export async function scheduleEditorialWelcome(projectId:string,input:z.infer<typeof welcomeMeetingSchema>,actor:AuthenticatedUser){
 input=welcomeMeetingSchema.parse(input);
 if(actor.rol!=='especialista')throw new ErrorFichaViva(403,'La bienvenida la programa el Especialista asignado');
 return db.transaction(async tx=>{
  const p=await verificarAccesoFichaViva(projectId,actor,tx);
  await tx.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,projectId)).for('update');
  if(!['en_proceso','retrasado'].includes(p.estado))throw new ErrorFichaViva(409,'El proyecto está cerrado o en pausa');
  if(!(await crudoChapterContext(projectId,tx)).applies)throw new ErrorFichaViva(400,'Esta bienvenida corresponde a Crudo Capítulo');
  if(!p.editorId)throw new ErrorFichaViva(409,'Jefatura debe asignar primero un Editor');
  if(new Date(input.fechaHora)<=new Date())throw new ErrorFichaViva(400,'Programa una fecha y hora futuras');
  if(await welcomeMeeting(projectId,tx))throw new ErrorFichaViva(409,'La bienvenida ya está programada. Los cambios los acuerdan el Autor y el Editor');
  const [meeting]=await tx.insert(reunionesExtraccion).values({proyectoId:projectId,tipo:'operativa',numero:1,fechaHora:new Date(input.fechaHora),duracionMinutos:input.duracionMinutos,meetUrl:input.meetUrl}).returning();
  await authorNotice(tx,p.autorId,projectId,'Tu bienvenida operativa con el Editor ya tiene fecha y enlace de Meet.','/autor/proyectos/'+projectId,'editorial-welcome:'+meeting!.id);
  await tx.insert(notificaciones).values({proyectoId:projectId,rolDestino:'editor',usuarioDestinoId:p.editorId,mensaje:'El Especialista programó tu bienvenida operativa con el Autor.',targetPath:`/?vista=mi-trabajo&guideProject=${projectId}`});
  await registrarEvento(tx,{actorId:actor.id,accion:'BIENVENIDA_EDITORIAL_PROGRAMADA',entityType:'proyecto',entityId:projectId,proyectoId:projectId,detalles:{reunionId:meeting!.id,participants:['autor','editor'],meetUrl:input.meetUrl}});
  return welcomeMeeting(projectId,tx);
 });
}

export async function editarSesionExtraccion(proyectoId: string, reunionId: string, input: z.infer<typeof editarSesionExtraccionSchema>, actor: ActorFicha) {
  if (actor.rol !== 'especialista') throw new ErrorFichaViva(403, 'El cronograma de extracción corresponde al Especialista asignado');
  return db.transaction(async tx => {
    const p = await verificarAccesoFichaViva(proyectoId, actor, tx);
    if (['culminado', 'retirado'].includes(p.estado)) throw new ErrorFichaViva(409, 'El proyecto está cerrado');
    const [antes] = await tx.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id, reunionId), eq(reunionesExtraccion.proyectoId, proyectoId))).for('update');
    if (!antes) throw new ErrorFichaViva(404, 'Reunión no encontrada en este proyecto');
    if(antes.tipo==='operativa')throw new ErrorFichaViva(403,'La reprogramación de la bienvenida requiere una propuesta del Autor o Editor y aprobación de la otra persona');
    if (antes.realizada) throw new ErrorFichaViva(409, 'Solo se pueden editar reuniones programadas');
    const fechaHora = input.fechaHora ? new Date(input.fechaHora) : antes.fechaHora;
    const duracionMinutos = input.duracionMinutos ?? antes.duracionMinutos;
    if (fechaHora?.getTime() === antes.fechaHora?.getTime() && duracionMinutos === antes.duracionMinutos) return antes;
    const [reunion] = await tx.update(reunionesExtraccion).set({ fechaHora, duracionMinutos }).where(eq(reunionesExtraccion.id, reunionId)).returning();
    await registrarEvento(tx, { actorId: actor.id, accion: 'REUNION_EXTRACCION_REPROGRAMADA', entityType: 'proyecto', entityId: proyectoId, proyectoId,
      detalles: { reunionId, numero: antes.numero, antes: {fechaHora: antes.fechaHora, duracionMinutos: antes.duracionMinutos}, despues: {fechaHora, duracionMinutos} } });
    return reunion!;
  });
}

export async function eliminarSesionExtraccion(proyectoId: string, reunionId: string, actor: ActorFicha) {
  if (actor.rol !== 'especialista') throw new ErrorFichaViva(403, 'El cronograma de extracción corresponde al Especialista asignado');
  return db.transaction(async tx => {
    const p = await verificarAccesoFichaViva(proyectoId, actor, tx);
    if (['culminado', 'retirado'].includes(p.estado)) throw new ErrorFichaViva(409, 'El proyecto está cerrado');
    // Comparte el bloqueo con programación y otras bajas: dos solicitudes
    // simultáneas nunca pueden eliminar la última sesión de capítulos.
    await tx.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,proyectoId)).for('update');
    const [reunion] = await tx.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id,reunionId),eq(reunionesExtraccion.proyectoId,proyectoId))).for('update');
    if (!reunion) throw new ErrorFichaViva(404, 'Reunión no encontrada en este proyecto');
    if(reunion.tipo==='operativa')throw new ErrorFichaViva(403,'La bienvenida se conserva; el Autor y Editor pueden acordar una reprogramación');
    if (reunion.realizada || reunion.videoUrl || reunion.notasGeminiUrl) throw new ErrorFichaViva(409, 'Solo se pueden borrar sesiones pendientes sin material registrado');
    if (reunion.tipo === 'capitulo') {
      const capitulos = await tx.select({id:reunionesExtraccion.id}).from(reunionesExtraccion).where(and(eq(reunionesExtraccion.proyectoId,proyectoId),eq(reunionesExtraccion.tipo,'capitulo')));
      if (capitulos.length <= 1) throw new ErrorFichaViva(409, 'Debe quedar al menos una sesión de capítulos. La reunión de estructura es opcional y no cuenta para este mínimo.');
    }
    await tx.delete(reunionesExtraccion).where(eq(reunionesExtraccion.id,reunionId));
    await registrarEvento(tx, {actorId:actor.id,accion:'REUNION_EXTRACCION_ELIMINADA',entityType:'proyecto',entityId:proyectoId,proyectoId,detalles:{reunionId,tipo:reunion.tipo,numero:reunion.numero,fechaHora:reunion.fechaHora,duracionMinutos:reunion.duracionMinutos}});
    return {ok:true};
  });
}

// Programa N sesiones del cronograma de extracción en un solo envío — el
// Autor da su disponibilidad y el Especialista la carga de una vez, sin
// repetir el formulario por cada sesión. El Editor NO se registra aquí: se
// deriva del Editor asignado al proyecto en Edición (ver projectGuide.ts).
export async function programarSesionesExtraccion(id: string, input: z.infer<typeof programarSesionesExtraccionSchema>, actor: ActorFicha) {
  if (actor.rol !== 'especialista') throw new ErrorFichaViva(403, 'El cronograma de extracción corresponde al Especialista asignado');
  return db.transaction(async tx => {
    const p = await verificarAccesoFichaViva(id, actor, tx);
    if (['culminado', 'retirado'].includes(p.estado)) throw new ErrorFichaViva(409, 'El proyecto está cerrado');
    if((await crudoChapterContext(id,tx)).applies)throw new ErrorFichaViva(400,'Crudo Capítulo usa una bienvenida operativa; no requiere estructura ni extracciones');
    // Serializa la numeración y la reunión opcional por proyecto.
    await tx.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,id)).for('update');
    const existentes = await tx.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId, id));
    if (!existentes.some(r=>r.tipo==='capitulo') && !input.sesiones?.length) throw new ErrorFichaViva(409, 'Programa al menos una sesión de capítulos. La reunión de estructura es opcional.');
    if (input.reunionEstructura && existentes.some(r => r.tipo === 'estructura')) throw new ErrorFichaViva(409, 'Ya hay una reunión de estructura. Puedes editar su fecha y hora.');
    let siguiente = existentes.filter(r => r.tipo === 'capitulo').reduce((max, r) => Math.max(max, r.numero), 0);
    const filas: (typeof reunionesExtraccion.$inferInsert)[] = (input.sesiones ?? []).map(s => ({ proyectoId: id, tipo: 'capitulo', numero: ++siguiente, fechaHora: new Date(s.fechaHora), duracionMinutos: s.duracionMinutos, realizada: false }));
    if (input.reunionEstructura) filas.unshift({proyectoId:id, tipo:'estructura', numero:1, fechaHora:new Date(input.reunionEstructura.fechaHora), duracionMinutos:input.reunionEstructura.duracionMinutos, realizada:false});
    const rows = await tx.insert(reunionesExtraccion).values(filas).returning();
    await registrarEvento(tx, { actorId: actor.id, accion: 'REUNION_EXTRACCION_REGISTRADA', entityType: 'proyecto', entityId: id, proyectoId: id, detalles: { sesionesProgramadas: rows.length } });
    return rows;
  });
}

// El Editor marca la sesión que acaba de conducir — nunca una futura
// (misma regla que reunion_operativa_realizada: no se simula una entrevista
// que todavía no pasó).
export async function marcarSesionExtraccionCompletada(proyectoId: string, reunionId: string, actor: ActorFicha) {
  if (actor.rol !== 'editor') throw new ErrorFichaViva(403, 'Esta acción corresponde al Editor asignado');
  return db.transaction(async tx => {
    const p=await verificarAccesoFichaViva(proyectoId, actor, tx);
    if(['culminado','retirado','pausado','stand_by'].includes(p.estado))throw new ErrorFichaViva(409,'El proyecto está cerrado o en pausa');
    const [reunion] = await tx.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id, reunionId), eq(reunionesExtraccion.proyectoId, proyectoId))).for('update');
    if (!reunion) throw new ErrorFichaViva(404, 'Sesión no encontrada en este proyecto');
    if (reunion.realizada) return reunion;
    if(reunion.tipo==='operativa'&&!reunion.meetUrl)throw new ErrorFichaViva(409,'La bienvenida necesita el enlace de Meet del Especialista');
    if(reunion.tipo==='capitulo'){
      const [estructura]=await tx.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.proyectoId,proyectoId),eq(reunionesExtraccion.tipo,'estructura')));
      if(estructura){
        const [propuesta]=await tx.select({id:editorialAssets.id}).from(editorialAssets).where(and(eq(editorialAssets.projectId,proyectoId),eq(editorialAssets.slot,'structure_proposal')));
        if(!estructura.realizada||!estructura.videoUrl||!estructura.notasGeminiUrl||!propuesta)throw new ErrorFichaViva(409,'Completa primero la reunión de estructura, su material y la propuesta antes de realizar las sesiones de capítulos');
      }
    }
    if (!reunion.fechaHora || reunion.fechaHora > new Date()&&!allowEarlyMeetingCompletion()) throw new ErrorFichaViva(400, 'No puedes marcar como realizada una sesión que todavía no ocurre');
    const [actualizada] = await tx.update(reunionesExtraccion).set({ realizada: true }).where(eq(reunionesExtraccion.id, reunionId)).returning();
    await registrarEvento(tx, { actorId: actor.id, accion: 'REUNION_EXTRACCION_COMPLETADA', entityType: 'proyecto', entityId: proyectoId, proyectoId, detalles: { reunionId, numero: reunion.numero, ...(reunion.fechaHora>new Date()?{anticipadaEnPruebas:true}:{}) } });
    return actualizada!;
  });
}

// La sesión siempre es por Meet — el Editor comparte el enlace y el Autor
// lo ve en su panel ("Tus próximas reuniones") para poder unirse.
export const registrarMeetSesionSchema = z.object({ meetUrl: z.string().url().max(500).refine(s => /^https:\/\/meet\.google\.com\//.test(s), 'Pega un enlace de Google Meet (https://meet.google.com/…)') }).strict();
export async function registrarMeetSesion(proyectoId: string, reunionId: string, input: z.infer<typeof registrarMeetSesionSchema>, actor: ActorFicha) {
  if (actor.rol !== 'editor') throw new ErrorFichaViva(403, 'Esta acción corresponde al Editor asignado');
  return db.transaction(async tx => {
    await verificarAccesoFichaViva(proyectoId, actor, tx);
    const [reunion] = await tx.select({ id: reunionesExtraccion.id }).from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id, reunionId), eq(reunionesExtraccion.proyectoId, proyectoId)));
    if (!reunion) throw new ErrorFichaViva(404, 'Sesión no encontrada en este proyecto');
    const [actualizada] = await tx.update(reunionesExtraccion).set({ meetUrl: input.meetUrl }).where(eq(reunionesExtraccion.id, reunionId)).returning();
    return actualizada!;
  });
}

// Grabación y notas de Gemini de una sesión puntual. Ambas quedan
// organizadas en Edición/Extracciones de contenido/Capítulo N dentro del
// Drive del proyecto (ver CONTENT_EXTRACTIONS en templates.ts) — nunca
// sueltas en la raíz ni como un enlace externo colgando de otra cuenta.
function extraerDriveFileId(url: string): string | null {
  const porRuta = url.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (porRuta) return porRuta[1]!;
  const porQuery = url.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  return porQuery ? porQuery[1]! : null;
}
const driveLink = z.string().url().max(2000)
  .refine(s => /^https:\/\/(drive|docs)\.google\.com\//.test(s), 'Pega un enlace de Google Drive')
  .refine(s => !!extraerDriveFileId(s), 'No se pudo identificar el archivo en ese enlace. Copia el enlace para compartir desde Drive.');
import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {omittedFileUrl} from '../../shared/developmentFiles.js';

export const registrarVideoSesionSchema = z.union([z.object({ videoUrl: driveLink }).strict(),z.object({omitUpload:z.literal(true)}).strict()]);
export const subirNotasSesionSchema = z.union([z.object({omitUpload:z.literal(true)}).strict(),z.object({ name: z.string().min(1).max(250), contentBase64: z.string().max(28_000_000) }).strict(),z.object({driveUrl:editorialDriveUrl}).strict()]);

// Edición/Extracciones de contenido ya existe en la plantilla de todo
// proyecto EF (CONTENT_EXTRACTIONS) — es también donde el Editor ve su
// "Material recibido" (ver folderKeysPara en editorWork.ts). No se crea
// una carpeta aparte: los capítulos cuelgan de esa misma.
async function obtenerCarpetaExtraccionesContenido(proyectoId: string,tipo:'capitulo'|'estructura'|'operativa'='capitulo') {
  if(tipo==='operativa')throw new ErrorFichaViva(400,'La bienvenida operativa no requiere grabación ni notas de extracción');
  const workspace = (await workspaceSummaries([proyectoId])).get(proyectoId);
  if (!workspace || workspace.status !== 'READY' || workspace.contextChanged) throw new ErrorFichaViva(409, 'El espacio documental del proyecto no está listo');
  const [ws] = await db.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId, proyectoId));
  if (!ws) throw new ErrorFichaViva(409, 'El espacio documental del proyecto no está disponible. Intenta de nuevo.');
  const [carpeta] = await db.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId, ws.id), eq(projectDriveFolders.key, tipo==='estructura'?'EDITING':'CONTENT_EXTRACTIONS'), eq(projectDriveFolders.status, 'READY')));
  if (!carpeta) throw new ErrorFichaViva(409, 'La carpeta "Extracciones de contenido" de Edición no está disponible');
  return { ws, carpeta, tipo };
}

// Primero se intenta la copia interna. Con drive.file, un video externo
// puede ser público y aun así invisible para la API. En ese caso se importa
// su descarga pública por streaming, sin guardar el video entero en memoria.
export async function registrarVideoSesion(proyectoId: string, reunionId: string, input: z.infer<typeof registrarVideoSesionSchema>, actor: ActorFicha, operate: CorporateDriveOperation = withCorporateDrive) {
  if (actor.rol !== 'editor') throw new ErrorFichaViva(403, 'Esta acción corresponde al Editor asignado');
  await verificarAccesoFichaViva(proyectoId, actor);
  const [reunion] = await db.select({ id: reunionesExtraccion.id, numero: reunionesExtraccion.numero, tipo: reunionesExtraccion.tipo }).from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id, reunionId), eq(reunionesExtraccion.proyectoId, proyectoId)));
  if (!reunion) throw new ErrorFichaViva(404, 'Sesión no encontrada en este proyecto');
  if('omitUpload' in input)return omitirArchivoSesion(proyectoId,reunionId,'videoUrl',actor,operate);
  const fileId = extraerDriveFileId(input.videoUrl)!;
  const resourceKey = new URL(input.videoUrl).searchParams.get('resourcekey') ?? undefined;
  if (resourceKey && !/^[\w-]+$/.test(resourceKey)) throw new ErrorFichaViva(400, 'El enlace de Drive contiene una clave de recurso inválida');
  const { ws, carpeta, tipo } = await obtenerCarpetaExtraccionesContenido(proyectoId,reunion.tipo);
  const url = await operate(async ({ integration, storage }) => {
    if (ws.integrationId !== integration.id || ws.storageContextId !== integration.storageContextId) throw new ErrorFichaViva(409, 'La conexión de Drive cambió');
    if (!storage.copyFile) throw new ErrorFichaViva(503, 'Drive no permite copiar archivos');
    const destino = await findOrCreateChapterInterviewFolder(storage, carpeta.driveFolderId, reunion.numero, tipo);
    try {
      const copyInput = { fileId, name: reunion.tipo === 'estructura' ? 'Grabación · Reunión de estructura' : `Grabación · Capítulo ${reunion.numero}`, parentFolderId: destino.providerFileId, ...(resourceKey ? { resourceKey } : {}) };
      let copia;
      try { copia = await storage.copyFile(copyInput); }
      catch (e) {
        const error = safeDriveError(e);
        if (!['DRIVE_ACCESS_DENIED', 'NOT_FOUND'].includes(error.code) || !storage.importPublicVideo) throw error;
        copia = await storage.importPublicVideo(copyInput);
      }
      return `https://drive.google.com/file/d/${copia.providerFileId}/view`;
    } catch (e) {
      const err = safeDriveError(e);
      if (err.code === 'PUBLIC_VIDEO_UNAVAILABLE') throw new ErrorFichaViva(400, err.message);
      if (['DRIVE_ACCESS_DENIED', 'NOT_FOUND'].includes(err.code)) throw new ErrorFichaViva(409, 'No se pudo guardar el video en la carpeta del proyecto. Solicita revisar el acceso de la cuenta conectada a la carpeta de destino.');
      throw err;
    }
  });
  return db.transaction(async tx => {
    const [actualizada] = await tx.update(reunionesExtraccion).set({ videoUrl: url }).where(eq(reunionesExtraccion.id, reunionId)).returning();
    await registrarEvento(tx, { actorId: actor.id, accion: 'EXTRACCION_SESION_ARCHIVO_SUBIDO', entityType: 'proyecto', entityId: proyectoId, proyectoId, detalles: { reunionId, tipo: 'video' } });
    return actualizada!;
  });
}

const MIME_TYPES_NOTAS: Record<string, string> = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', txt: 'text/plain' };
export async function subirNotasSesion(proyectoId: string, reunionId: string, input: z.infer<typeof subirNotasSesionSchema>, actor: ActorFicha, operate: CorporateDriveOperation = withCorporateDrive) {
  if (actor.rol !== 'editor') throw new ErrorFichaViva(403, 'Esta acción corresponde al Editor asignado');
  await verificarAccesoFichaViva(proyectoId, actor);
  const [reunion] = await db.select({ id: reunionesExtraccion.id, numero: reunionesExtraccion.numero, tipo: reunionesExtraccion.tipo }).from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id, reunionId), eq(reunionesExtraccion.proyectoId, proyectoId)));
  if (!reunion) throw new ErrorFichaViva(404, 'Sesión no encontrada en este proyecto');
  if('omitUpload' in input)return omitirArchivoSesion(proyectoId,reunionId,'notasGeminiUrl',actor,operate);
  const { ws, carpeta, tipo } = await obtenerCarpetaExtraccionesContenido(proyectoId,reunion.tipo);
  const url = await operate(async ({ integration, storage }) => {
    if (ws.integrationId !== integration.id || ws.storageContextId !== integration.storageContextId) throw new ErrorFichaViva(409, 'La conexión de Drive cambió');
    const source='driveUrl' in input?await readEditorialDriveSource(input.driveUrl,storage):input;
    const content=Buffer.from(source.contentBase64,'base64'),ext=source.name.split('.').pop()?.toLowerCase();
    if(!content.length||content.length>20*1024**2||content.toString('base64')!==source.contentBase64)throw new ErrorFichaViva(400,'El archivo debe pesar entre 1 byte y 20 MB');
    if(!ext||!MIME_TYPES_NOTAS[ext]||/[\\/\x00-\x1f]/.test(source.name))throw new ErrorFichaViva(400,'Selecciona un PDF, Word o archivo de texto');
    if (!storage.uploadFile) throw new ErrorFichaViva(503, 'Drive no permite subir archivos');
    const destino = await findOrCreateChapterInterviewFolder(storage, carpeta.driveFolderId, reunion.numero, tipo);
    const file = await storage.uploadFile({ name: source.name, mimeType: MIME_TYPES_NOTAS[ext]!, parentFolderId: destino.providerFileId, content });
    return `https://drive.google.com/file/d/${file.providerFileId}/view`;
  });
  return db.transaction(async tx => {
    const [actualizada] = await tx.update(reunionesExtraccion).set({ notasGeminiUrl: url }).where(eq(reunionesExtraccion.id, reunionId)).returning();
    await registrarEvento(tx, { actorId: actor.id, accion: 'EXTRACCION_SESION_ARCHIVO_SUBIDO', entityType: 'proyecto', entityId: proyectoId, proyectoId, detalles: { reunionId, tipo: 'notas' } });
    return actualizada!;
  });
}

export async function subirVideoSesion(proyectoId:string,reunionId:string,stream:Readable,name:string,mime:string,actor:ActorFicha,operate:CorporateDriveOperation=withCorporateDrive){
  if(actor.rol!=='editor')throw new ErrorFichaViva(403,'Esta acción corresponde al Editor asignado');
  await verificarAccesoFichaViva(proyectoId,actor);
  const [reunion]=await db.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.proyectoId,proyectoId),eq(reunionesExtraccion.id,reunionId)));
  if(!reunion)throw new ErrorFichaViva(404,'Sesión no encontrada en este proyecto');
  if(!reunion.realizada)throw new ErrorFichaViva(409,'Marca primero la reunión como realizada');
  if(!mime.startsWith('video/'))throw new ErrorFichaViva(400,'Selecciona un archivo de video');
  const {ws,carpeta,tipo}=await obtenerCarpetaExtraccionesContenido(proyectoId,reunion.tipo);
  const staged=await savePrivateMedia(stream,name,mime);
  try{
    const url=await operate(async({integration,storage})=>{
      if(ws.integrationId!==integration.id||ws.storageContextId!==integration.storageContextId)throw new ErrorFichaViva(409,'La conexión de Drive cambió');
      if(!storage.uploadFile)throw new ErrorFichaViva(503,'Drive no permite subir archivos');
      const destino=await findOrCreateChapterInterviewFolder(storage,carpeta.driveFolderId,reunion.numero,tipo);
      const content=privateMediaStream(staged.storageKey);
      try{const file=await storage.uploadFile({name:staged.name,mimeType:mime,parentFolderId:destino.providerFileId,content});return `https://drive.google.com/file/d/${file.providerFileId}/view`;}finally{content.destroy();}
    });
    return db.transaction(async tx=>{
      const [updated]=await tx.update(reunionesExtraccion).set({videoUrl:url}).where(eq(reunionesExtraccion.id,reunionId)).returning();
      await registrarEvento(tx,{actorId:actor.id,accion:'EXTRACCION_SESION_ARCHIVO_SUBIDO',entityType:'proyecto',entityId:proyectoId,proyectoId,detalles:{reunionId,tipo:'video',origen:'archivo'}});return updated!;
    });
  }finally{await removePrivateMedia(staged.storageKey);}
}

// Cambio de fecha/hora de una sesión — bidireccional (Editor↔Autor) y
// siempre con autorización de la otra parte: nunca se mueve la fecha sola.
export const solicitarCambioSesionSchema = z.object({
  fechaHora: z.string().datetime({ offset: true }),
  duracionMinutos: z.number().int().min(1).max(600).optional(),
  motivo: z.string().trim().max(1000).optional(),
}).strict();
async function crearSolicitudCambioSesion(tx: Tx, proyectoId: string, reunionId: string, solicitadoPor: 'editor' | 'autor', solicitadoPorUserId: string, input: z.infer<typeof solicitarCambioSesionSchema>) {
  const [project]=await tx.select().from(proyectos).where(eq(proyectos.id,proyectoId));
  if(!project||!['en_proceso','retrasado'].includes(project.estado))throw new ErrorFichaViva(409,'El proyecto está cerrado o en pausa');
  if(new Date(input.fechaHora)<=new Date())throw new ErrorFichaViva(400,'Propón una fecha y hora futuras');
  const [reunion] = await tx.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id, reunionId), eq(reunionesExtraccion.proyectoId, proyectoId))).for('update');
  if (!reunion) throw new ErrorFichaViva(404, 'Sesión no encontrada en este proyecto');
  if (reunion.realizada) throw new ErrorFichaViva(409, 'Esta sesión ya se realizó');
  const [pendiente] = await tx.select({ id: reunionExtraccionSolicitudes.id }).from(reunionExtraccionSolicitudes).where(and(eq(reunionExtraccionSolicitudes.reunionId, reunionId), eq(reunionExtraccionSolicitudes.estado, 'pendiente')));
  if (pendiente) throw new ErrorFichaViva(409, 'Ya hay una solicitud de cambio pendiente para esta sesión');
  const [solicitud] = await tx.insert(reunionExtraccionSolicitudes).values({
    reunionId, proyectoId, solicitadoPor, solicitadoPorUserId,
    fechaHoraPropuesta: new Date(input.fechaHora), duracionPropuestaMinutos: input.duracionMinutos, motivo: input.motivo,
  }).returning();
  return { reunion, solicitud: solicitud! };
}
export async function editorSolicitaCambioSesion(proyectoId: string, reunionId: string, input: z.infer<typeof solicitarCambioSesionSchema>, actor: ActorFicha) {
  if (actor.rol !== 'editor') throw new ErrorFichaViva(403, 'Esta acción corresponde al Editor asignado');
  return db.transaction(async tx => {
    await verificarAccesoFichaViva(proyectoId, actor, tx);
    const { reunion, solicitud } = await crearSolicitudCambioSesion(tx, proyectoId, reunionId, 'editor', actor.id, input);
    const [p] = await tx.select({ autorId: proyectos.autorId }).from(proyectos).where(eq(proyectos.id, proyectoId));
    if (p?.autorId) await authorNotice(tx, p.autorId, proyectoId, reunion.tipo==='operativa'?'Tu Editor propuso reprogramar la bienvenida operativa. Revisa y acepta o rechaza la propuesta.':'Tu Editor propuso cambiar la fecha/hora de una sesión de extracción.', '/autor/proyectos/' + proyectoId, 'extraccion-cambio:' + solicitud.id);
    await registrarEvento(tx, { actorId: actor.id, accion: 'EXTRACCION_CAMBIO_SOLICITADO', entityType: 'proyecto', entityId: proyectoId, proyectoId, detalles: { reunionId, numero: reunion.numero, solicitadoPor: 'editor' } });
    return solicitud;
  });
}
export async function autorSolicitaCambioSesion(proyectoId: string, reunionId: string, input: z.infer<typeof solicitarCambioSesionSchema>, actor: AuthenticatedUser) {
  if(actor.rol!=='autor')throw new ErrorFichaViva(403,'Esta acción corresponde al Autor');
  return db.transaction(async tx => {
    await portalProject(proyectoId, actor, tx);
    const { reunion, solicitud } = await crearSolicitudCambioSesion(tx, proyectoId, reunionId, 'autor', actor.id, input);
    const [p] = await tx.select({ editorId: proyectos.editorId, codigo: proyectos.codigo }).from(proyectos).where(eq(proyectos.id, proyectoId));
    if (p?.editorId) await tx.insert(notificaciones).values({ proyectoId, rolDestino: 'editor', usuarioDestinoId: p.editorId, mensaje: `El Autor propuso cambiar ${reunion.tipo==='operativa'?'la bienvenida operativa':'una sesión de extracción'} del proyecto #${p.codigo}.`, targetPath: '/?vista=mi-trabajo' });
    await registrarEvento(tx, { actorId: actor.id, accion: 'EXTRACCION_CAMBIO_SOLICITADO', entityType: 'proyecto', entityId: proyectoId, proyectoId, detalles: { reunionId, numero: reunion.numero, solicitadoPor: 'autor' } });
    return solicitud;
  });
}
export const responderCambioSesionSchema = z.object({ decision: z.enum(['aceptada', 'rechazada']), respuesta: z.string().trim().max(1000).optional() }).strict();
async function resolverSolicitudCambio(tx: Tx, proyectoId: string, solicitudId: string, esperadoDe: 'editor' | 'autor', respondidoPorUserId: string, input: z.infer<typeof responderCambioSesionSchema>) {
  const [solicitud] = await tx.select().from(reunionExtraccionSolicitudes).where(and(eq(reunionExtraccionSolicitudes.id, solicitudId), eq(reunionExtraccionSolicitudes.proyectoId, proyectoId))).for('update');
  if (!solicitud) throw new ErrorFichaViva(404, 'Solicitud no encontrada en este proyecto');
  if (solicitud.estado !== 'pendiente') throw new ErrorFichaViva(409, 'Esta solicitud ya fue respondida');
  if (solicitud.solicitadoPor !== esperadoDe) throw new ErrorFichaViva(403, 'Esta solicitud no espera tu respuesta');
  const [reunion]=await tx.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id,solicitud.reunionId),eq(reunionesExtraccion.proyectoId,proyectoId))).for('update');
  if(!reunion||reunion.realizada)throw new ErrorFichaViva(409,'La reunión ya terminó o no está disponible');
  const [project]=await tx.select().from(proyectos).where(eq(proyectos.id,proyectoId));
  if(!project||!['en_proceso','retrasado'].includes(project.estado))throw new ErrorFichaViva(409,'El proyecto está cerrado o en pausa');
  if(input.decision==='aceptada'&&solicitud.fechaHoraPropuesta<=new Date())throw new ErrorFichaViva(409,'La fecha propuesta ya pasó; acuerden una nueva fecha');
  await tx.update(reunionExtraccionSolicitudes).set({ estado: input.decision, respondidoEn: new Date(), respondidoPorUserId, respuesta: input.respuesta }).where(eq(reunionExtraccionSolicitudes.id, solicitudId));
  if (input.decision === 'aceptada') await tx.update(reunionesExtraccion).set({ fechaHora: solicitud.fechaHoraPropuesta, duracionMinutos: solicitud.duracionPropuestaMinutos ?? undefined }).where(eq(reunionesExtraccion.id, solicitud.reunionId));
  return solicitud;
}
export async function editorRespondeCambioSesion(proyectoId: string, solicitudId: string, input: z.infer<typeof responderCambioSesionSchema>, actor: ActorFicha) {
  if (actor.rol !== 'editor') throw new ErrorFichaViva(403, 'Esta acción corresponde al Editor asignado');
  return db.transaction(async tx => {
    await verificarAccesoFichaViva(proyectoId, actor, tx);
    const solicitud = await resolverSolicitudCambio(tx, proyectoId, solicitudId, 'autor', actor.id, input);
    const [p] = await tx.select({ autorId: proyectos.autorId }).from(proyectos).where(eq(proyectos.id, proyectoId));
    if (p?.autorId) await authorNotice(tx, p.autorId, proyectoId, input.decision === 'aceptada' ? 'Tu Editor aceptó el cambio de horario que propusiste.' : 'Tu Editor no pudo aceptar el cambio de horario que propusiste.', '/autor/proyectos/' + proyectoId, 'extraccion-cambio-resuelto:' + solicitud.id);
    await registrarEvento(tx, { actorId: actor.id, accion: 'EXTRACCION_CAMBIO_RESUELTO', entityType: 'proyecto', entityId: proyectoId, proyectoId, detalles: { solicitudId, decision: input.decision } });
    return solicitud;
  });
}
export async function autorRespondeCambioSesion(proyectoId: string, solicitudId: string, input: z.infer<typeof responderCambioSesionSchema>, actor: AuthenticatedUser) {
  if(actor.rol!=='autor')throw new ErrorFichaViva(403,'Esta acción corresponde al Autor');
  return db.transaction(async tx => {
    await portalProject(proyectoId, actor, tx);
    const solicitud = await resolverSolicitudCambio(tx, proyectoId, solicitudId, 'editor', actor.id, input);
    const [p] = await tx.select({ editorId: proyectos.editorId, codigo: proyectos.codigo }).from(proyectos).where(eq(proyectos.id, proyectoId));
    if (p?.editorId) await tx.insert(notificaciones).values({ proyectoId, rolDestino: 'editor', usuarioDestinoId: p.editorId, mensaje: `El Autor ${input.decision === 'aceptada' ? 'aceptó' : 'no aceptó'} el cambio de horario propuesto para #${p.codigo}.`, targetPath: '/?vista=mi-trabajo' });
    await registrarEvento(tx, { actorId: actor.id, accion: 'EXTRACCION_CAMBIO_RESUELTO', entityType: 'proyecto', entityId: proyectoId, proyectoId, detalles: { solicitudId, decision: input.decision } });
    return solicitud;
  });
}
export async function listarSolicitudesCambioSesion(proyectoId: string) {
  return db.select().from(reunionExtraccionSolicitudes).where(and(eq(reunionExtraccionSolicitudes.proyectoId, proyectoId), eq(reunionExtraccionSolicitudes.estado, 'pendiente')));
}

async function omitirArchivoSesion(proyectoId:string,reunionId:string,campo:'videoUrl'|'notasGeminiUrl',actor:ActorFicha,operate:CorporateDriveOperation){
 assertDevelopmentFileOmission();
 const [reunion]=await db.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.id,reunionId),eq(reunionesExtraccion.proyectoId,proyectoId)));
 if(!reunion)throw new ErrorFichaViva(404,'Sesión no encontrada');
 const {ws,carpeta,tipo}=await obtenerCarpetaExtraccionesContenido(proyectoId,reunion.tipo);
 return operate(async({integration,storage})=>{
  if(ws.integrationId!==integration.id||ws.storageContextId!==integration.storageContextId)throw new ErrorFichaViva(409,'La conexión de Drive cambió');
  const folder=await findOrCreateChapterInterviewFolder(storage,carpeta.driveFolderId,reunion.numero,tipo);
  return db.transaction(async tx=>{
   const [updated]=await tx.update(reunionesExtraccion).set({[campo]:omittedFileUrl(folder.providerFileId)}).where(eq(reunionesExtraccion.id,reunionId)).returning();
   await registrarEvento(tx,{actorId:actor.id,accion:'EXTRACCION_ARCHIVO_OMITIDO_DESARROLLO',entityType:'proyecto',entityId:proyectoId,proyectoId,detalles:{reunionId,campo}});
   return updated!;
  });
 });
}
