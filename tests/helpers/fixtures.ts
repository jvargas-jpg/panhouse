import { db } from '../../server/db/client.js';
import type { CausaPausa, EstadoProyecto, Rol } from '../../server/db/schema/index.js';
import {
  autores,
  fichasTrazabilidad,
  notificaciones,
  pagos,
  pausas,
  presupuestos,
  proyectos,
  proyectosAutores,
  seguimientoFases,
  servicios,
  unidades,
  users,
} from '../../server/db/schema/index.js';
import { hashPassword } from '../../server/helpers/password.js';
import { preparacionesProyecto } from '../../server/db/schema/index.js';
import { externalIntegrations,projectDriveWorkspaces,projectDriveFolders,reunionesExtraccion } from '../../server/db/schema/index.js';
import { eq } from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
/** Seeds a prior Author delivery for tests focused on later Sello operations. */
export async function entregarSelloDePrueba(projectId:string,activeAccount=true){
 const [p]=await db.select().from(proyectos).where(eq(proyectos.id,projectId));if(!p)throw Error('Missing fixture project');
 const existing=await db.select().from(users).where(eq(users.autorId,p.autorId));
 // Legacy workflow tests model a historical delivery before portal enrollment.
 const author=existing.find(u=>u.rol==='autor')??(activeAccount?await crearUsuario('autor',p.autorId):{id:randomUUID()});
 await db.update(proyectos).set({selloTripaAutor:{requestKey:randomUUID(),fileId:'sello-author-source',name:'Tripa del Autor.pdf',mimeType:'application/pdf',revisionId:'fixed',title:p.tituloDefinitivo??'Título del Autor',subtitle:p.subtituloDefinitivo??'',submittedBy:author.id,submittedAt:'2026-10-01T12:00:00Z'}}).where(eq(proyectos.id,projectId));
}
// Aísla las pruebas de procesos posteriores de los nuevos pendientes de recepción.
export async function completarPreparacionDePrueba(proyectoId: string) {
  await db.insert(preparacionesProyecto).values({ proyectoId, recibidoEn:new Date('2026-10-01'),expedienteRevisadoEn:new Date('2026-10-01'),primerContactoEn:new Date('2026-10-01'),reunionOperativaFecha:new Date('2026-10-01'),reunionOperativaRealizada:true,
    driveCarpetaUrl:'https://drive.google.com/drive/folders/fixture',grabacionUrl:'https://example.test/grabacion',transcripcionUrl:'https://example.test/transcripcion',minutaUrl:'https://example.test/minuta',cronogramaUrl:'https://example.test/cronograma',
    resumenGeminiUrl:'https://example.test/resumen-gemini',diagnosticoLibroUrl:'https://example.test/diagnostico-libro',diagnosticoAutorUrl:'https://example.test/diagnostico-autor',cuadroRetosUrl:'https://example.test/retos',
    // Solo relevantes si el servicio es 'EF' (Escritura Fantasma); datos inertes para el resto.
    estructuraPreliminaresUrl:'https://example.test/estructura-preliminares',solicitudInformacionAutorUrl:'https://example.test/sobre-el-autor',extraccionEnlaces:['https://example.test/extraccion-1'] });
  await db.insert(reunionesExtraccion).values({ proyectoId, numero:1, fechaHora:new Date('2026-10-01T14:00:00Z'), duracionMinutos:90, realizada:true, videoUrl:'https://example.test/video-sesion-1', notasGeminiUrl:'https://example.test/notas-gemini-sesion-1' });
  // Other workflow tests start after preparation; model a persisted READY workspace without Google.
  await db.insert(externalIntegrations).values({provider:'google_drive'}).onConflictDoNothing();
  const [integration]=await db.select().from(externalIntegrations).where(eq(externalIntegrations.provider,'google_drive'));
  const [workspace]=await db.insert(projectDriveWorkspaces).values({projectId:proyectoId,integrationId:integration!.id,storageContextId:integration!.storageContextId,
    projectsRootFolderId:'fixture-dev-root',rootFolderId:'fixture-'+proyectoId,rootFolderUrl:'https://drive.google.com/drive/folders/fixture-'+proyectoId,
    templateKey:'fixture',templateVersion:'test',status:'READY',readyAt:new Date('2026-10-01'),
    plan:[{key:'ROOT',parentKey:null,displayName:'Fixture ya configurada',templatePath:'/'}]}).returning();
  await db.insert(projectDriveFolders).values({workspaceId:workspace!.id,key:'ROOT',driveFolderId:'fixture-'+proyectoId,displayName:'Fixture ya configurada',templatePath:'/',status:'READY',driveUrl:workspace!.rootFolderUrl});
}

let contador = 0;
function siguiente(prefijo: string): string {
  contador += 1;
  return `${prefijo}-${contador}`;
}

function unaFila<T>(filas: T[]): T {
  const [fila] = filas;
  if (!fila) throw new Error('El insert de prueba no devolvió ninguna fila');
  return fila;
}

export async function crearUnidad() {
  return unaFila(
    await db
      .insert(unidades)
      .values({ nombre: siguiente('unidad') })
      .returning(),
  );
}

export async function crearPresupuesto() {
  return unaFila(
    await db
      .insert(presupuestos)
      .values({ nombre: siguiente('presupuesto') })
      .returning(),
  );
}

// $inferInsert (no una lista angosta de campos, como el resto de estos
// fixtures) porque autores tiene bastantes columnas de perfil opcionales
// (nombreArtistico, nacionalidad, fechaNacimiento, redesSociales,
// personalidad, ocupacion) que distintos tests necesitan de a una —
// evita seguir ensanchando esta firma cada vez. pais/createdAt son los
// que ya usan los tests de helpers/metricas.ts (topPaises agrupa por
// pais; clientesPorMes y los KPIs agrupan por createdAt) — createdAt
// explícito pisa el defaultNow() de la columna, Drizzle lo permite sin más.
export async function crearAutor(datos: Partial<typeof autores.$inferInsert> = {}) {
  return unaFila(
    await db
      .insert(autores)
      .values({ nombre: siguiente('autor'), ...datos })
      .returning(),
  );
}

export async function crearServicio(datos: {
  codigo: string;
  nombre: string;
  pesoComplejidad: number;
  plazoDias?: number;
  plazoInternoDias?: number;
  plazoComercialDias?: number;
}) {
  return unaFila(await db.insert(servicios).values(datos).returning());
}

// autorId opcional: solo tiene efecto real con rol 'autor' (ver
// users.autorId en server/db/schema/users.ts) — los tests del Portal
// del Autor lo necesitan para simular una cuenta de login ya vinculada
// a una entidad autores.
export async function crearUsuario(rol: Rol = 'especialista', autorId?: string) {
  const email = `${siguiente('usuario')}@panhouse.test`;
  const passwordHash = await hashPassword('password123');
  return unaFila(await db.insert(users).values({ email, passwordHash, nombre: email, rol, autorId }).returning());
}

export async function crearProyecto(datos: {
  autorId: string;
  servicioId: string;
  unidadId: string;
  presupuestoId: string;
  especialistaId?: string;
  editorId?: string;
  disenadorId?: string;
  jefeAreaId?: string;
  estado?: EstadoProyecto;
  fechaProgramadaInicio: string;
  fechaRealInicio?: string;
  fechaDeseadaAutor?: string;
  // Solo lo necesitan los tests de helpers/metricas.ts
  // (proyectosMesActual agrupa por createdAt) — pisa el defaultNow() de
  // la columna.
  createdAt?: Date;
  // NOT NULL UNIQUE en la base (ver schema/proyectos.ts) — mismo
  // criterio que crearAutor/crearServicio de acá arriba: autogenerado
  // con el contador de siguiente() si el test no necesita un valor
  // puntual, nunca hace falta pasarlo a mano.
  codigo?: string;
}) {
  const proyecto = unaFila(await db.insert(proyectos).values({ codigo: siguiente('COD'), ...datos }).returning());
  // Mismo dual-write que el crearProyecto real (server/helpers/proyectos.ts)
  // — sin esto, todo proyecto de prueba quedaría sin filas en la tabla de
  // unión y los tests de coautoría (autores: []) no reflejarían el
  // comportamiento real de la app.
  await db.insert(proyectosAutores).values({ proyectoId: proyecto.id, autorId: datos.autorId });
  return proyecto;
}

// Junta autor + unidad + presupuesto + servicio + proyecto en una sola
// llamada: setup repetido por casi todos los tests de trazabilidad, que
// no necesitan variar estos catálogos, solo tener un proyecto válido.
export async function crearProyectoDePrueba(
  datos: Partial<{
    especialistaId: string;
    editorId: string;
    disenadorId: string;
    jefeAreaId: string;
    estado: EstadoProyecto;
    // Solo lo necesitan los tests de ordenamiento (ej.
    // listarProyectosPendientesSeccion1 en helpers/trazabilidad.ts) —
    // pisa el defaultNow() de la columna, mismo criterio que crearProyecto.
    createdAt: Date;
  }> = {},
) {
  const [autor, unidad, presupuesto] = await Promise.all([crearAutor(), crearUnidad(), crearPresupuesto()]);
  const servicio = await crearServicio({ codigo: siguiente('SRV'), nombre: 'Servicio de prueba', pesoComplejidad: 4, plazoDias: 180 });

  return crearProyecto({
    autorId: autor.id,
    servicioId: servicio.id,
    unidadId: unidad.id,
    presupuestoId: presupuesto.id,
    fechaProgramadaInicio: '2026-01-01',
    ...datos,
  });
}

export async function crearFichaComercialCompleta(proyectoId: string) {
  return unaFila(await db.insert(fichasTrazabilidad).values({
    proyectoId, ingresoFechaIngreso: '2026-01-01', ingresoServicioEjecucion: 'Normal',
    ingresoServicioAlianza: false, capitulosPactados: '1 a 5', paginasPactadas: '100',
  }).returning());
}

export async function crearRegistroSeguimiento(datos: { proyectoId: string; analistaId?: string; estatus?: string }) {
  return unaFila(
    await db
      .insert(seguimientoFases)
      .values({ proyectoId: datos.proyectoId, analistaId: datos.analistaId, estatus: datos.estatus })
      .returning(),
  );
}

// Inserta directo, sin pasar por POST /api/pagos: los tests de
// PATCH /:id/verificar (tests/pagosProyecto.routes.test.ts) solo
// necesitan un pago ya existente en estatus 'Pendiente de verificación'
// (el default de la tabla), no probar de nuevo la ruta de creación.
export async function crearPagoDePrueba(datos: { proyectoId: string; monto?: string; metodoPago?: string; fechaPago?: string }) {
  return unaFila(
    await db
      .insert(pagos)
      .values({
        proyectoId: datos.proyectoId,
        monto: datos.monto ?? '100.00',
        metodoPago: datos.metodoPago ?? 'Zelle',
        fechaPago: datos.fechaPago ?? '2026-01-15',
      })
      .returning(),
  );
}

// Inserta directo, sin pasar por crearProyecto (que solo dispara una
// notificación real cuando el creador es comercial): los tests de
// GET /api/notificaciones y PATCH /:id/leer (tests/notificaciones.routes.test.ts)
// solo necesitan una fila ya existente, no probar de nuevo el disparador.
export async function crearNotificacionDePrueba(datos: {
  proyectoId?: string;
  rolDestino?: string;
  usuarioDestinoId?: string;
  mensaje?: string;
  leido?: boolean;
}) {
  return unaFila(
    await db
      .insert(notificaciones)
      .values({
        proyectoId: datos.proyectoId,
        rolDestino: datos.rolDestino ?? 'jefe_area',
        usuarioDestinoId: datos.usuarioDestinoId,
        mensaje: datos.mensaje ?? 'Notificación de prueba',
        leido: datos.leido ?? false,
      })
      .returning(),
  );
}

// Inserta directo, sin pasar por el guardián de negocio (validarPausaFormal
// en server/helpers/pausas.ts): sirve para dejar la base en un estado dado
// antes de probar otra cosa. Los tests que prueban la validación en sí
// deben usar crearPausa de server/helpers/pausas.ts, no esta función.
export async function insertarPausa(datos: {
  proyectoId: string;
  causa: CausaPausa;
  fechaInicio: Date;
  fechaFin?: Date | null;
  esPausadoFormal?: boolean;
  fechaLimiteRetoma?: string;
  recargoAplica?: boolean;
  pagoConfirmado?: boolean;
}) {
  return unaFila(await db.insert(pausas).values(datos).returning());
}
