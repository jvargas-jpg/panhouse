import {and,desc,eq} from 'drizzle-orm';
import {db} from '../db/client.js';
import {solicitudesArea as creativeAreaRequests} from '../db/schema/index.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CATEGORIAS_STAND_BY, ESTADOS_PROYECTO } from '../db/schema/index.js';
import { listarRiesgoProyectosActivos, obtenerProyectoConRiesgo } from '../helpers/alertas.js';
import { listarCorreccionesDeProyecto, solicitarCorreccion } from '../helpers/correcciones.js';
import { listarReunionesExtraccion, eliminarSesionExtraccion, programarSesionesExtraccion, programarSesionesExtraccionSchema, editarSesionExtraccion, editarSesionExtraccionSchema, marcarSesionExtraccionCompletada, registrarMeetSesion, registrarMeetSesionSchema, registrarVideoSesion, registrarVideoSesionSchema, subirNotasSesion, subirNotasSesionSchema, editorSolicitaCambioSesion, editorRespondeCambioSesion, solicitarCambioSesionSchema, responderCambioSesionSchema, listarSolicitudesCambioSesion } from '../helpers/extraccion.js';
import { ErrorFichaViva } from '../helpers/fichaViva.js';
import { listarDireccionesCreativasDeProyecto, solicitarDireccionCreativa } from '../helpers/direccionCreativa.js';
import {creativeMeetingDefaults,creativeMeetingSchema} from '../helpers/creativeMeeting.js';
import { ALCANCES_CORRECCION } from '../helpers/correccionSla.js';
import { actualizarDecisionPortada, actualizarManuscrito, listarMisLibros, verificarAccesoLibroAutor } from '../helpers/portalAutor.js';
import { obtenerAutoresDeProyecto } from '../helpers/proyectosAutores.js';
import {
  actualizarEquipoProyecto,
  actualizarProyecto,
  actualizarPropuestaPortada,
  asignarDisenador,
  asignarEditor,
  asignarEspecialista,
  crearProyecto,
  eliminarProyecto,
  listarProyectosActivosResumen,
  listarProyectosEditor,
  listarProyectosEspecialista,
  listarProyectosSinEditor,
  listarTodosLosProyectos,
  notificarJefaturaFichaCompletada,
  notificarRrppProyectoBase,
  obtenerProyecto,
  reasignarProyecto,
  registrarFeedbackTripa,
  solicitarEditor,
  validarCambioEstadoProyecto,
  verificarAccesoAProyecto,
} from '../helpers/proyectos.js';
import { parseOrReply } from '../helpers/validate.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import {subirVideoSesion} from '../helpers/extraccion.js';
import {AuthorPortalError} from '../helpers/authorPortal.js';
import {DriveIntegrationError} from '../modules/integrations/google-drive/errors.js';
import type {Readable} from 'node:stream';
import { montoDineroSchema, monedaDineroSchema } from '../helpers/validacionDinero.js';

const idParamSchema = z.object({ id: z.string().uuid() });

// autorIds (no autorId): coautoría — al menos uno, ver
// proyectos_autores en schema/proyectos.ts. crearProyecto (helpers/
// proyectos.ts) inserta el primero como proyectos.autorId (columna
// legacy, todavía vigente en la etapa aditiva de la migración) y una
// fila por cada id en la tabla de unión.
const crearProyectoSchema = z.object({
  autorIds: z.array(z.string().uuid()).min(1, 'Selecciona al menos un autor'),
  servicioId: z.string().uuid(),
  unidadId: z.string().uuid(),
  presupuestoId: z.string().uuid(),
  coleccionId: z.string().uuid().optional(),
  fechaProgramadaInicio: z.string(),
  fechaRealInicio: z.string().optional(),
  fechaDeseadaAutor: z.string().optional(),
  montoContractual:montoDineroSchema.optional(),
  monedaContractual:monedaDineroSchema.optional(),
}).refine(v => (v.montoContractual == null) === (v.monedaContractual == null), 'Indica el monto total y su moneda juntos');

// Corregir los parámetros comerciales de un proyecto ya creado —
// coautoría (autorIds; ver reasignarProyecto en helpers/proyectos.ts,
// ya no bloqueada del lado del frontend, a pedido explícito posterior)
// y servicio/unidad/presupuesto/fecha programada. titulo se retiró (ver
// el comentario de la columna en schema/proyectos.ts) — ya no hay nada
// que reasignar ahí, el nombre visual del proyecto ahora sale de
// autores + codigo, ninguno de los dos editable por esta ruta.
// autorId (singular, legacy) sigue aceptado tal cual — nadie lo envía
// ya desde el frontend, pero no se retiró para no romper a otros
// consumidores hipotéticos de este endpoint. Nota de solapamiento:
// servicioId/unidadId/presupuestoId ya eran editables por especialista
// vía PATCH /:id (especificaciones operativas) — con este cambio quedan
// editables por las DOS rutas, con permisos distintos. No se resolvió
// ese solapamiento (no se pidió); queda documentado acá para quien lo
// encuentre después.
const reasignarProyectoSchema = z
  .object({
    autorId: z.string().uuid().optional(),
    autorIds: z.array(z.string().uuid()).min(1, 'Selecciona al menos un autor').optional(),
    servicioId: z.string().uuid().optional(),
    unidadId: z.string().uuid().optional(),
    presupuestoId: z.string().uuid().optional(),
    fechaProgramadaInicio: z.string().optional(),
  })
  .refine((datos) => Object.keys(datos).length > 0, {
    message: 'No se recibió ningún campo válido para actualizar',
  });

// "Equipo asignado" — panel único de jefe_area para las columnas de
// asignación a la vez (ver DatosEquipoProyecto en
// server/helpers/proyectos.ts). nullable: también debe poder dejar un
// rol sin asignar de nuevo.
const equipoProyectoSchema = z
  .object({
    especialistaId: z.string().uuid().nullable().optional(),
    editorId: z.string().uuid().nullable().optional(),
    correctorId: z.string().uuid().nullable().optional(),
    disenadorId: z.string().uuid().nullable().optional(),
    jefeAreaId: z.string().uuid().nullable().optional(),
  })
  .refine((datos) => Object.keys(datos).length > 0, {
    message: 'No se recibió ningún campo válido para actualizar',
  });

const asignarEspecialistaSchema = z.object({
  especialistaId: z.string().uuid(),
});

const asignarEditorSchema = z.object({
  editorId: z.string().uuid(),
});

const asignarDisenadorSchema = z.object({
  disenadorId: z.string().uuid(),
});

// Fase 5 (5A Edición) — fecha real en que el editor entregó la tripa
// completa con el feedback del autor ya aplicado (Manual: "Cuando ya
// se arme tripa completa... el editor deberá aplicar todo esos
// feedbacks y entregarle el archivo con todo aplicado al especialista").
const registrarFeedbackTripaSchema = z.object({
  fecha: z.string().min(1),
});

const solicitarCorreccionSchema = z.object({
  alcance: z.enum(ALCANCES_CORRECCION),
  paginas: z.number().int().nonnegative().nullable().optional(),
});

// Portal del Autor: sin .url() a propósito — mismo criterio laxo que el
// resto de los campos "enlace" de este sistema (fichaDisenoPropuestas.enlace,
// pagos.comprobanteUrl), ninguno valida formato de URL.
const manuscritoSchema = z.object({
  manuscritoUrl: z.string().nullable(),
});

// Dueño especialista/disenador (PATCH /:id/propuesta-portada) — mismo
// criterio laxo que manuscritoSchema, sin .url(). El reset de
// portadaDecisionAutor/portadaFeedback a 'pendiente'/null vive en
// actualizarPropuestaPortada (helpers/proyectos.ts), no acá.
const propuestaPortadaSchema = z.object({
  propuestaPortadaUrl: z.string().nullable(),
});

// Dueño autor (PATCH /:id/decision-portada) — 'pendiente' no es un valor
// de entrada válido (es el estado inicial/reset, nunca algo que el
// autor "decide"), por eso el enum acá es más angosto que
// DECISIONES_PORTADA completo. La regla "feedback obligatorio si
// rechazada" vive en validarDecisionPortada (helpers/portalAutor.ts),
// no acá: es una regla de negocio, no de forma — mismo criterio que
// validarPausaFormal en helpers/pausas.ts.
const decisionPortadaSchema = z.object({
  decision: z.enum(['aprobada', 'rechazada']),
  feedback: z.string().nullable().optional(),
});

// Los mismos ocho campos operativos confirmados por negocio: ninguno
// requiere jefe de área hoy. "Especificaciones especiales" queda sin
// ruta propia — no hay ningún campo que caiga ahí todavía.
const actualizarProyectoSchema = z.object({
  estado: z.enum(ESTADOS_PROYECTO).optional(),
  categoriaStandBy: z.enum(CATEGORIAS_STAND_BY).nullable().optional(),
  coleccionId: z.string().uuid().nullable().optional(),
  presupuestoId: z.string().uuid().optional(),
  unidadId: z.string().uuid().optional(),
  servicioId: z.string().uuid().optional(),
  fechaRealInicio: z.string().nullable().optional(),
  fechaDeseadaAutor: z.string().nullable().optional(),
});

export async function proyectosRoutes(app: FastifyInstance) {
  // Cambio de flujo confirmado: el jefe de área crea los proyectos, no
  // el especialista (revierte una decisión anterior a propósito).
  // Lista histórica/general de todos los proyectos sin importar su estado.
  // Solo accesible para jefatura y dirección.
  app.get('/', { preHandler: [requireAuth, requireRole('jefe_area', 'direccion')] }, async (_request, reply) => {
    const proyectos = await listarTodosLosProyectos();
    return reply.send({ proyectos });
  });

  // Selector de proyectos del módulo de pagos (RegistrarPagoPage.tsx):
  // deliberadamente una ruta nueva y angosta, no un ensanchamiento de la
  // de arriba (esa sigue "Solo accesible para jefatura y dirección").
  app.get(
    '/activos',
    { preHandler: [requireAuth, requireRole('comercial', 'rrpp', 'cobranzas', 'jefe_area')] },
    async (_request, reply) => {
      const proyectos = await listarProyectosActivosResumen();
      return reply.send({ proyectos });
    },
  );
  // El alta nace exclusivamente en Comercial (modal del CRM de Autores).
  // Jefatura recibe los proyectos mediante handoff; no crea registros.
  app.post('/', { preHandler: [requireAuth, requireRole('comercial')] }, async (request, reply) => {
    const body = parseOrReply(crearProyectoSchema, request.body, reply);
    if (!body) return;

    const resultado = await crearProyecto(body, request.user!);
    if (!resultado.ok) {
      return reply.code(resultado.status).send({ error: resultado.error });
    }
    return reply.code(201).send({ proyecto: resultado.proyecto });
  });

  // Paso 1 de la cascada de Fase 1 (Inicio): comercial termina de cargar
  // los datos de venta y pasa el proyecto a rrpp (ver
  // notificarRrppProyectoBase en helpers/proyectos.ts) — acción
  // explícita, no un efecto colateral de POST / de arriba. Exclusiva de
  // comercial: es el único rol dueño de este primer tramo.
  app.post('/:id/notificar-rrpp', { preHandler: [requireAuth, requireRole('comercial')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const resultado = await notificarRrppProyectoBase(params.id, request.user.id);
    if (!resultado.ok) {
      return reply.code(resultado.status).send({ error: resultado.error });
    }
    return reply.code(201).send({ ok: true });
  });

  // Paso 2 de la misma cascada: rrpp termina de llenar la ficha de
  // trazabilidad y pasa el proyecto a jefe_area (ver
  // notificarJefaturaFichaCompletada en helpers/proyectos.ts). Exclusiva
  // de rrpp — comercial y jefe_area ya no disparan este paso (antes
  // compartían la ruta con rrpp cuando era un solo tramo sin la
  // notificación intermedia a rrpp).
  app.post('/:id/notificar-jefatura', { preHandler: [requireAuth, requireRole('rrpp')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const resultado = await notificarJefaturaFichaCompletada(params.id, request.user.id);
    if (!resultado.ok) {
      return reply.code(resultado.status).send({ error: resultado.error });
    }
    return reply.code(201).send({ ok: true });
  });

  // Eliminación real, no un cambio de estado a 'retirado' (que ya
  // existe como opción no destructiva) — a pedido explícito. jefe_area
  // y dirección por su alcance amplio habitual; comercial porque el
  // pedido dice "el creador (Comercial)" — no existe una columna que
  // registre quién creó cada proyecto (nunca se pidió rastrear eso), así
  // que esto autoriza a comercial como rol, no solo a quien lo creó.
  // Cascada real hacia ficha/capítulos/pausas/pagos/seguimiento — ver el
  // comentario de eliminarProyecto en helpers/proyectos.ts.
  app.delete('/:id', { preHandler: [requireAuth, requireRole('jefe_area', 'direccion', 'comercial')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;

    const proyecto = await eliminarProyecto(params.id);
    if (!proyecto) {
      return reply.code(404).send({ error: 'Proyecto no encontrado' });
    }
    return reply.send({ ok: true });
  });

  app.patch('/:id/reasignar', { preHandler: [requireAuth, requireRole('comercial', 'jefe_area')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    const body = parseOrReply(reasignarProyectoSchema, request.body, reply);
    if (!body) return;

    const proyecto = await reasignarProyecto(params.id, body, request.user);
    return reply.send({ proyecto });
  });

  app.patch('/:id/equipo', { preHandler: [requireAuth, requireRole('jefe_area')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    const body = parseOrReply(equipoProyectoSchema, request.body, reply);
    if (!body) return;

    const proyecto = await actualizarEquipoProyecto(params.id, body, request.user!.id);
    return reply.send({ proyecto });
  });

  // "Mis proyectos": lista para la pantalla del especialista o del
  // editor, con autor/servicio ya resueltos y riesgo ya calculado por
  // fila — mismo endpoint para los dos roles, la columna de asignación
  // que se filtra depende de quién pregunta.
  app.get('/mios', { preHandler: [requireAuth, requireRole('especialista', 'editor')] }, async (request, reply) => {
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const proyectos =
      request.user.rol === 'editor'
        ? await listarProyectosEditor(request.user.id)
        : await listarProyectosEspecialista(request.user.id);
    return reply.send({ proyectos });
  });

  // Portal del Autor — "Mis Libros". Exclusivo de rol autor,
  // deliberadamente distinto de /mios de arriba (ese es interno,
  // filtra por especialista/editor, trae riesgo y control de tiempos).
  // Sin ownership que verificar por :id porque list-y-filter no lo
  // necesita: autorId sale de la sesión (users.autorId), nunca del
  // cliente — un autor no puede pedir los libros de otro cambiando un
  // parámetro, la ruta ni siquiera acepta uno.
  app.get('/mis-libros', { preHandler: [requireAuth, requireRole('autor')] }, async (request, reply) => {
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }
    if (!request.user.autorId) {
      return reply.code(403).send({ error: 'Esta cuenta todavía no está vinculada a ningún autor' });
    }

    const proyectos = await listarMisLibros(request.user.autorId);
    return reply.send({ proyectos });
  });

  app.patch(
    '/:id/manuscrito',
    { preHandler: [requireAuth, requireRole('autor')] },
    async (request, reply) => {
      const params = parseOrReply(idParamSchema, request.params, reply);
      if (!params) return;
      const body = parseOrReply(manuscritoSchema, request.body, reply);
      if (!body) return;

      if (!request.user) {
        return reply.code(401).send({ error: 'No autenticado' });
      }
      if (!request.user.autorId) {
        return reply.code(403).send({ error: 'Esta cuenta todavía no está vinculada a ningún autor' });
      }

      const acceso = await verificarAccesoLibroAutor(params.id, request.user.autorId);
      if (!acceso.ok) {
        return reply.code(acceso.status).send({ error: acceso.error });
      }

      const proyecto = await actualizarManuscrito(params.id, body.manuscritoUrl);
      return reply.send({ proyecto });
    },
  );

  // Ciclo de aprobación de portada, lado autor — el otro lado
  // (propuesta-portada) lo sube especialista/disenador, ver más abajo.
  // Mismo patrón de ownership que /:id/manuscrito: autorId sale de la
  // sesión, verificarAccesoLibroAutor confirma que el proyecto es suyo.
  app.patch(
    '/:id/decision-portada',
    { preHandler: [requireAuth, requireRole('autor')] },
    async (request, reply) => {
      const params = parseOrReply(idParamSchema, request.params, reply);
      if (!params) return;
      const body = parseOrReply(decisionPortadaSchema, request.body, reply);
      if (!body) return;

      if (!request.user) {
        return reply.code(401).send({ error: 'No autenticado' });
      }
      if (!request.user.autorId) {
        return reply.code(403).send({ error: 'Esta cuenta todavía no está vinculada a ningún autor' });
      }

      const acceso = await verificarAccesoLibroAutor(params.id, request.user.autorId);
      if (!acceso.ok) {
        return reply.code(acceso.status).send({ error: acceso.error });
      }

      try {
        const proyecto = await actualizarDecisionPortada(params.id, body.decision, body.feedback ?? null);
        return reply.send({ proyecto });
      } catch (error) {
        return reply.code(400).send({ error: error instanceof Error ? error.message : 'Datos inválidos' });
      }
    },
  );

  // "Proyectos sin editor asignado": punto de partida del flujo de
  // jefe_edicion, mismo patrón que "Autores sin proyecto" de jefe_area.
  app.get('/sin-editor', { preHandler: [requireAuth, requireRole('jefe_edicion')] }, async (_request, reply) => {
    const proyectos = await listarProyectosSinEditor();
    return reply.send({ proyectos });
  });

  app.patch('/:id/especialista', { preHandler: [requireAuth, requireRole('jefe_area')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    const body = parseOrReply(asignarEspecialistaSchema, request.body, reply);
    if (!body) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    await asignarEspecialista(params.id, body.especialistaId, request.user.id);
    return reply.send({ ok: true });
  });

  // Mismo patrón exacto que PATCH /:id/especialista, pero lo decide
  // jefe_edicion, no jefe_area.
  app.patch('/:id/editor', { preHandler: [requireAuth, requireRole('jefe_edicion')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    const body = parseOrReply(asignarEditorSchema, request.body, reply);
    if (!body) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    await asignarEditor(params.id, body.editorId, request.user.id);
    return reply.send({ ok: true });
  });

  // Fase 5 (5A Edición) — paso 1 del flujo real: el especialista dueño
  // del proyecto pide editor a jefe_edicion (Manual §2.1/§2.3.1). Deja
  // rastro (work item + audit) de cuándo se pidió, a diferencia de que
  // jefe_edicion simplemente "descubra" el proyecto sin editor.
  app.post('/:id/solicitar-editor', { preHandler: [requireAuth, requireRole('especialista')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const acceso = await verificarAccesoAProyecto(params.id, request.user);
    if (!acceso.ok) {
      return reply.code(acceso.status).send({ error: acceso.error });
    }

    await solicitarEditor(params.id, request.user.id);
    return reply.code(201).send({ ok: true });
  });

  // Fase 5 (5A Edición) — cierre del subpipeline: completa el work item
  // 'edicion'. Lo registra el especialista (dueño del proyecto), no el
  // editor — es quien recibe la entrega final por correo según el Manual.
  app.patch('/:id/feedback-tripa', { preHandler: [requireAuth, requireRole('especialista')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    const body = parseOrReply(registrarFeedbackTripaSchema, request.body, reply);
    if (!body) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const acceso = await verificarAccesoAProyecto(params.id, request.user);
    if (!acceso.ok) {
      return reply.code(acceso.status).send({ error: acceso.error });
    }

    await registrarFeedbackTripa(params.id, body.fecha, request.user.id);
    return reply.send({ ok: true });
  });

  // Fase 5 (5B Corrección) — paso 1 del flujo real (Manual §3.1 "Se
  // ubica un corrector en la base de datos"): el Especialista identifica
  // la necesidad. Idempotente por alcance abierto (ver
  // server/helpers/correcciones.ts:siguienteBusinessKeyCorreccion).
  app.post('/:id/correcciones', { preHandler: [requireAuth, requireRole('especialista')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    const body = parseOrReply(solicitarCorreccionSchema, request.body, reply);
    if (!body) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const acceso = await verificarAccesoAProyecto(params.id, request.user);
    if (!acceso.ok) {
      return reply.code(acceso.status).send({ error: acceso.error });
    }

    const resultado = await solicitarCorreccion(params.id, body, request.user.id);
    return reply.code(resultado.nueva ? 201 : 200).send(resultado);
  });

  // Lista de intervenciones de Corrección del proyecto (Especialista
  // dueño, o jefe_area/lider_creativo de auditoría — mismo criterio de
  // acceso que el resto de las secciones del proyecto).
  app.get(
    '/:id/correcciones',
    { preHandler: [requireAuth, requireRole('jefe_area', 'especialista', 'lider_creativo')] },
    async (request, reply) => {
      const params = parseOrReply(idParamSchema, request.params, reply);
      if (!params) return;
      if (!request.user) {
        return reply.code(401).send({ error: 'No autenticado' });
      }

      const acceso = await verificarAccesoAProyecto(params.id, request.user);
      if (!acceso.ok) {
        return reply.code(acceso.status).send({ error: acceso.error });
      }

      const correcciones = await listarCorreccionesDeProyecto(params.id);
      return reply.send({ correcciones });
    },
  );

  // Reuniones de extracción (Escritura Fantasma): sub-paso de Preparación
  // Inicial — mismo criterio de acceso que correcciones/el resto del proyecto.
  app.get(
    '/:id/extraccion',
    { preHandler: [requireAuth, requireRole('jefe_area', 'especialista', 'editor', 'lider_creativo')] },
    async (request, reply) => {
      const params = parseOrReply(idParamSchema, request.params, reply);
      if (!params) return;
      if (!request.user) {
        return reply.code(401).send({ error: 'No autenticado' });
      }
      const acceso = await verificarAccesoAProyecto(params.id, request.user);
      if (!acceso.ok) {
        return reply.code(acceso.status).send({ error: acceso.error });
      }
      const [reuniones, solicitudesCambio] = await Promise.all([listarReunionesExtraccion(params.id), listarSolicitudesCambioSesion(params.id)]);
      return reply.send({ reuniones, solicitudesCambio });
    },
  );

  app.post(
    '/:id/extraccion',
    { preHandler: [requireAuth, requireRole('especialista')] },
    async (request, reply) => {
      const params = parseOrReply(idParamSchema, request.params, reply);
      if (!params) return;
      const body = parseOrReply(programarSesionesExtraccionSchema, request.body, reply);
      if (!body) return;
      if (!request.user) {
        return reply.code(401).send({ error: 'No autenticado' });
      }
      try {
        const rows = await programarSesionesExtraccion(params.id, body, request.user);
        return reply.send({ reuniones: rows });
      } catch (e) {
        if (e instanceof ErrorFichaViva) return reply.code(e.status).send({ error: e.message });
        throw e;
      }
    },
  );

  app.patch('/:id/extraccion/:reunionId', { preHandler: [requireAuth, requireRole('especialista')] }, async (request, reply) => {
    const params = parseOrReply(z.object({id:z.string().uuid(),reunionId:z.string().uuid()}), request.params, reply);
    if (!params) return;
    const body = parseOrReply(editarSesionExtraccionSchema, request.body, reply);
    if (!body || !request.user) return;
    try { return reply.send({reunion:await editarSesionExtraccion(params.id, params.reunionId, body, request.user)}); }
    catch (e) { if (e instanceof ErrorFichaViva) return reply.code(e.status).send({error:e.message}); throw e; }
  });

  app.delete('/:id/extraccion/:reunionId', { preHandler: [requireAuth, requireRole('especialista')] }, async (request, reply) => {
    const params = parseOrReply(z.object({id:z.string().uuid(),reunionId:z.string().uuid()}), request.params, reply);
    if (!params || !request.user) return;
    try { return reply.send(await eliminarSesionExtraccion(params.id,params.reunionId,request.user)); }
    catch (e) { if (e instanceof ErrorFichaViva) return reply.code(e.status).send({error:e.message}); throw e; }
  });

  // Las sesiones de extracción, desde acá en adelante, son del Editor: él
  // conduce la entrevista, él marca cuándo se realizó, él sube lo que
  // produjo y él negocia un cambio de horario con el Autor.
  const reunionParams = z.object({ id: z.string().uuid(), reunionId: z.string().uuid() });
  const extractionError=(e:unknown,reply:import('fastify').FastifyReply)=>{
    if(e instanceof ErrorFichaViva||e instanceof AuthorPortalError)return reply.code(e.status).send({error:e.message});
    if(e instanceof DriveIntegrationError)return reply.code(e.statusCode).send({error:e.message});
    throw e;
  };
  await app.register(async binary=>{
    binary.addContentTypeParser('application/octet-stream',(_req,payload,done)=>done(null,payload));
    binary.post('/:id/extraccion/:reunionId/video-archivo',{preHandler:[requireAuth,requireRole('editor')],bodyLimit:200*1024**2},async(req,reply)=>{
      const p=parseOrReply(reunionParams,req.params,reply),q=parseOrReply(z.object({name:z.string().min(1).max(250),mime:z.string().max(80)}).strict(),req.query,reply);
      if(!p||!q||!req.user)return;
      if(req.headers['content-type']?.split(';')[0]!=='application/octet-stream')return reply.code(415).send({error:'Envía un archivo de video'});
      try{return {reunion:await subirVideoSesion(p.id,p.reunionId,req.body as Readable,q.name,q.mime,req.user)};}catch(e){return extractionError(e,reply);}
    });
  });
  app.post('/:id/extraccion/:reunionId/completada', { preHandler: [requireAuth, requireRole('editor')] }, async (request, reply) => {
    const params = parseOrReply(reunionParams, request.params, reply);
    if (!params || !request.user) return;
    try { return reply.send({ reunion: await marcarSesionExtraccionCompletada(params.id, params.reunionId, request.user) }); }
    catch (e) { if (e instanceof ErrorFichaViva) return reply.code(e.status).send({ error: e.message }); throw e; }
  });
  app.patch('/:id/extraccion/:reunionId/meet', { preHandler: [requireAuth, requireRole('editor')] }, async (request, reply) => {
    const params = parseOrReply(reunionParams, request.params, reply);
    const body = parseOrReply(registrarMeetSesionSchema, request.body, reply);
    if (!params || !body || !request.user) return;
    try { return reply.send({ reunion: await registrarMeetSesion(params.id, params.reunionId, body, request.user) }); }
    catch (e) { if (e instanceof ErrorFichaViva) return reply.code(e.status).send({ error: e.message }); throw e; }
  });
  app.patch('/:id/extraccion/:reunionId/video', { preHandler: [requireAuth, requireRole('editor')] }, async (request, reply) => {
    const params = parseOrReply(reunionParams, request.params, reply);
    const body = parseOrReply(registrarVideoSesionSchema, request.body, reply);
    if (!params || !body || !request.user) return;
    try { return reply.send({ reunion: await registrarVideoSesion(params.id, params.reunionId, body, request.user) }); }
    catch (e) { return extractionError(e,reply); }
  });
  app.post('/:id/extraccion/:reunionId/notas', { preHandler: [requireAuth, requireRole('editor')], bodyLimit: 28_100_000 }, async (request, reply) => {
    const params = parseOrReply(reunionParams, request.params, reply);
    const body = parseOrReply(subirNotasSesionSchema, request.body, reply);
    if (!params || !body || !request.user) return;
    try { return reply.send({ reunion: await subirNotasSesion(params.id, params.reunionId, body, request.user) }); }
    catch (e) { return extractionError(e,reply); }
  });
  app.post('/:id/extraccion/:reunionId/cambio', { preHandler: [requireAuth, requireRole('editor')] }, async (request, reply) => {
    const params = parseOrReply(reunionParams, request.params, reply);
    const body = parseOrReply(solicitarCambioSesionSchema, request.body, reply);
    if (!params || !body || !request.user) return;
    try { return reply.send({ solicitud: await editorSolicitaCambioSesion(params.id, params.reunionId, body, request.user) }); }
    catch (e) { if (e instanceof ErrorFichaViva) return reply.code(e.status).send({ error: e.message }); throw e; }
  });
  app.post('/:id/extraccion/cambio/:solicitudId/responder', { preHandler: [requireAuth, requireRole('editor')] }, async (request, reply) => {
    const params = parseOrReply(z.object({ id: z.string().uuid(), solicitudId: z.string().uuid() }), request.params, reply);
    const body = parseOrReply(responderCambioSesionSchema, request.body, reply);
    if (!params || !body || !request.user) return;
    try { return reply.send({ solicitud: await editorRespondeCambioSesion(params.id, params.solicitudId, body, request.user) }); }
    catch (e) { if (e instanceof ErrorFichaViva) return reply.code(e.status).send({ error: e.message }); throw e; }
  });

  // Fase 5 (5C Dirección Creativa) — el Especialista solicita (GATE-07:
  // título + momento según servicio, reutiliza GATE-04 adentro).
  // Idempotente por ciclo 'concepto_portada' abierto.
  app.get('/:id/reunion-creativa/formulario',{preHandler:[requireAuth,requireRole('especialista','jefe_area')]},async(request,reply)=>{
    const params=parseOrReply(idParamSchema,request.params,reply);if(!params)return;
    try{return await creativeMeetingDefaults(params.id,request.user!);}catch(error){if(error instanceof AuthorPortalError)return reply.code(error.status).send({error:error.message});throw error;}
  });
  app.post('/:id/direccion-creativa', { preHandler: [requireAuth, requireRole('especialista')],bodyLimit:43_000_000 }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const acceso = await verificarAccesoAProyecto(params.id, request.user);
    if (!acceso.ok) {
      return reply.code(acceso.status).send({ error: acceso.error });
    }

    const input=parseOrReply(creativeMeetingSchema,request.body,reply);if(!input)return;
    const resultado = await solicitarDireccionCreativa(params.id, request.user.id,input);
    if (!resultado.ok) {
      return reply.code(resultado.status).send({ error: resultado.error });
    }
    return reply.code(201).send({ id: resultado.id });
  });

  app.get(
    '/:id/direccion-creativa',
    { preHandler: [requireAuth, requireRole('jefe_area', 'especialista', 'lider_creativo', 'rrpp')] },
    async (request, reply) => {
      const params = parseOrReply(idParamSchema, request.params, reply);
      if (!params) return;
      if (!request.user) {
        return reply.code(401).send({ error: 'No autenticado' });
      }

      const acceso = await verificarAccesoAProyecto(params.id, request.user);
      if (!acceso.ok) {
        return reply.code(acceso.status).send({ error: acceso.error });
      }

      const direcciones = await listarDireccionesCreativasDeProyecto(params.id);
      const [solicitud]=await db.select({id:creativeAreaRequests.id,estado:creativeAreaRequests.estado,motivo:creativeAreaRequests.motivo}).from(creativeAreaRequests).where(and(eq(creativeAreaRequests.proyectoId,params.id),eq(creativeAreaRequests.tipo,'creativa'))).orderBy(desc(creativeAreaRequests.requestedAt)).limit(1);
      return reply.send({ direcciones,solicitud:solicitud??null });
    },
  );

  // A diferencia de /especialista y /editor (que las decide jefatura),
  // el disenador lo asigna el propio especialista dueño del proyecto —
  // de ahí el chequeo de pertenencia con verificarAccesoAProyecto antes
  // de asignar, que las otras dos no necesitan (jefe_area/jefe_edicion
  // no tienen columna de pertenencia que verificar).
  app.patch('/:id/disenador', { preHandler: [requireAuth, requireRole('especialista')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    const body = parseOrReply(asignarDisenadorSchema, request.body, reply);
    if (!body) return;

    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const acceso = await verificarAccesoAProyecto(params.id, request.user);
    if (!acceso.ok) {
      return reply.code(acceso.status).send({ error: acceso.error });
    }

    await asignarDisenador(params.id, body.disenadorId, request.user.id);
    const proyecto = await obtenerProyecto(params.id);
    return reply.send({ proyecto });
  });

  // Propuesta de portada, lado especialista/disenador — el otro lado
  // (decision-portada) lo resuelve el autor desde el Portal, ver más
  // arriba. verificarAccesoAProyecto ya cubre "especialista o disenador,
  // solo el proyecto donde está asignado" por sus columnas individuales
  // (especialistaId/disenadorId), sin necesidad de un helper aislado.
  app.patch(
    '/:id/propuesta-portada',
    { preHandler: [requireAuth, requireRole('especialista', 'disenador')] },
    async (request, reply) => {
      const params = parseOrReply(idParamSchema, request.params, reply);
      if (!params) return;
      const body = parseOrReply(propuestaPortadaSchema, request.body, reply);
      if (!body) return;

      if (!request.user) {
        return reply.code(401).send({ error: 'No autenticado' });
      }

      const acceso = await verificarAccesoAProyecto(params.id, request.user);
      if (!acceso.ok) {
        return reply.code(acceso.status).send({ error: acceso.error });
      }

      const proyecto = await actualizarPropuestaPortada(params.id, body.propuestaPortadaUrl);
      return reply.send({ proyecto });
    },
  );

  // Fase 3 (RBAC/seguridad) — corrección de un IDOR real encontrado en
  // la auditoría: esta ruta solo exigía el rol 'especialista', sin
  // verificar que fuera EL especialista asignado a este proyecto en
  // particular. Cualquier cuenta especialista podía reescribir
  // estado/servicioId/unidadId/presupuestoId/etc. de un proyecto ajeno.
  // verificarAccesoAProyecto es el mismo guardia que ya usa
  // /:id/propuesta-portada para el mismo rol.
  app.patch('/:id', { preHandler: [requireAuth, requireRole('especialista')] }, async (request, reply) => {
    const params = parseOrReply(idParamSchema, request.params, reply);
    if (!params) return;
    const body = parseOrReply(actualizarProyectoSchema, request.body, reply);
    if (!body) return;
    if (!request.user) {
      return reply.code(401).send({ error: 'No autenticado' });
    }

    const acceso = await verificarAccesoAProyecto(params.id, request.user);
    if (!acceso.ok) {
      return reply.code(acceso.status).send({ error: acceso.error });
    }

    try {
      validarCambioEstadoProyecto(body.estado);
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : 'Datos inválidos' });
    }

    const proyecto = await actualizarProyecto(params.id, body, request.user);
    return reply.send({ proyecto });
  });

  // jefe_area y dirección: para la futura torre de control.
  app.get('/riesgo', { preHandler: [requireAuth, requireRole('jefe_area', 'direccion')] }, async (_request, reply) => {
    const proyectos = await listarRiesgoProyectosActivos();
    return reply.send({ proyectos });
  });

  // Detalle de un proyecto puntual (autor/servicio/estado/riesgo ya
  // resueltos): el especialista dueño del proyecto, jefe_area, y los
  // roles que hoy tienen algo que escribir en la pantalla de detalle
  // (rrpp, comercial, editor, disenador, lider_creativo,
  // validador, soporte_digital) — necesitan poder abrirla para
  // editar su sección y ver que quedó guardada.
  app.get(
    '/:id/riesgo',
    {
      preHandler: [
        requireAuth,
        requireRole(
          'jefe_area',
          'especialista',
          'rrpp',
          'comercial',
          'editor',
          'disenador',
          'lider_creativo',
          'validador',
          'soporte_digital',
        ),
      ],
    },
    async (request, reply) => {
      const params = parseOrReply(idParamSchema, request.params, reply);
      if (!params) return;

      if (!request.user) {
        return reply.code(401).send({ error: 'No autenticado' });
      }

      const acceso = await verificarAccesoAProyecto(params.id, request.user);
      if (!acceso.ok) {
        return reply.code(acceso.status).send({ error: acceso.error });
      }

      const proyecto = await obtenerProyectoConRiesgo(params.id);
      if (!proyecto) {
        return reply.code(404).send({ error: 'Proyecto no encontrado' });
      }

      // Etapa aditiva de la migración a coautoría: obtenerProyectoConRiesgo
      // es compartido con "mis proyectos" (especialista/editor) y el
      // panel de jefatura (fuera del alcance de este cambio), así que su
      // `autor` singular no se toca ahí — acá, en la única ruta
      // migrada, se reemplaza por `autores: []` recién antes de
      // responder (no se cambia el tipo compartido, solo esta respuesta).
      const { autor: _autor, ...proyectoSinAutorSingular } = proyecto;
      const autores = await obtenerAutoresDeProyecto(params.id);

      return reply.send({ proyecto: { ...proyectoSinAutorSingular, autores } });
    },
  );
}
