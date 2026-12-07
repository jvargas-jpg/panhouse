import { and, desc, eq, isNull } from 'drizzle-orm';
import { advanceDays } from './planning/calendar.js';
import { ruleFor } from './planning/configuration.js';
import { z } from 'zod';
import { db } from '../db/client.js';
import { autores, notificaciones, preparacionesProyecto, projectAssignments, projectDriveWorkspaces, proyectos, proyectosAutores, workItems } from '../db/schema/index.js';
import { verificarAccesoFichaViva, ErrorFichaViva } from './fichaViva.js';
import { registrarEvento } from './auditLog.js';
import { crearWorkItemSiNoExiste, transicionarWorkItemPorId } from './workItems.js';
import type { ActorFicha } from './intakeRrpp.js';
import type { PreparacionProyecto } from '../../shared/operacionEspecialista.js';
import type { ProjectWorkspaceSummary } from '../../shared/projectWorkspace.js';
import { emptyWorkspace,workspaceSummaries } from '../modules/project-workspaces/queries.js';

import { projectWorkflowFacts } from './finalPackage.js';
import { tieneProcesosPosterioresALaPreparacion } from './preparacionWorkflow.js';
import { INITIAL_PREPARATION_DOCUMENTS } from '../../shared/preparationDocuments.js';
import type { Tx } from './tx.js';

const instante = z.string().datetime({ offset: true }).nullable().optional();
const link = z.string().url().max(2000).refine(s => /^https:\/\//.test(s), 'Utiliza un enlace HTTPS').nullable().optional();
export const preparacionInicialSchema = z.object({
  recibidoEn: instante, expedienteRevisadoEn: instante, primerContactoEn: instante,
  reunionOperativaFecha: instante, reunionOperativaRealizada: z.boolean().optional(),
  grabacionUrl: link, transcripcionUrl: link, minutaUrl: link, cronogramaUrl: link,
  resumenGeminiUrl: link, diagnosticoLibroUrl: link, diagnosticoAutorUrl: link, cuadroRetosUrl: link,
  cronogramaEntrevistasEfUrl: link, estructuraPreliminaresUrl: link, solicitudInformacionAutorUrl: link,
  // extraccionEnlaces NO va aquí: lo sube el Editor que condujo la
  // entrevista, vía PATCH /proyectos/:id/extraccion-archivos (ver
  // registrarArchivosExtraccion más abajo), no el Especialista.
  observaciones: z.string().trim().max(2000).nullable().optional(),
}).strict().refine(v => Object.keys(v).length > 0, 'Indica un cambio');

// Manual §1.2: 24 horas; no inventa un calendario laboral no documentado.
export const calcularPrimerContactoDueAt = (asignadoEn: Date | null) => asignadoEn ? advanceDays(asignadoEn.toISOString(),ruleFor('first_contact').duration,ruleFor('first_contact').calendar) : null;
export function proyectarPreparacion(row: typeof preparacionesProyecto.$inferSelect | undefined, asignadoEn: Date | null, editable: boolean,workspace:ProjectWorkspaceSummary=emptyWorkspace()): PreparacionProyecto {
  const f = row;
  const documental=workspace.status==='READY'&&!workspace.contextChanged;
  const completo = !!(f?.recibidoEn && f.expedienteRevisadoEn && f.primerContactoEn && f.reunionOperativaRealizada && documental && INITIAL_PREPARATION_DOCUMENTS.every(d=>f[d.field]));
  const iniciado = !!(f?.recibidoEn || f?.expedienteRevisadoEn || f?.primerContactoEn || f?.reunionOperativaEnviadaEn || f?.reunionOperativaFecha || f?.reunionOperativaRealizada || f?.driveCarpetaUrl || INITIAL_PREPARATION_DOCUMENTS.some(d=>f?.[d.field]) || f?.transcripcionUrl || f?.cronogramaEntrevistasEfUrl || f?.estructuraPreliminaresUrl || f?.solicitudInformacionAutorUrl || f?.extraccionEnlaces?.length || f?.observaciones?.trim());
  return {
    recibidoEn: f?.recibidoEn?.toISOString() ?? null, expedienteRevisadoEn: f?.expedienteRevisadoEn?.toISOString() ?? null,
    primerContactoEn: f?.primerContactoEn?.toISOString() ?? null, primerContactoDueAt: calcularPrimerContactoDueAt(asignadoEn),
    reunionOperativaFecha: f?.reunionOperativaFecha?.toISOString() ?? null, reunionOperativaRealizada: f?.reunionOperativaRealizada ?? false,
    reunionOperativaMeetUrl: f?.reunionOperativaMeetUrl ?? null, reunionOperativaEnviadaEn: f?.reunionOperativaEnviadaEn?.toISOString() ?? null,
    grabacionUrl: f?.grabacionUrl ?? null, transcripcionUrl: f?.transcripcionUrl ?? null, minutaUrl: f?.minutaUrl ?? null, cronogramaUrl: f?.cronogramaUrl ?? null,
    resumenGeminiUrl: f?.resumenGeminiUrl ?? null, diagnosticoLibroUrl: f?.diagnosticoLibroUrl ?? null, diagnosticoAutorUrl: f?.diagnosticoAutorUrl ?? null, cuadroRetosUrl: f?.cuadroRetosUrl ?? null,
    cronogramaEntrevistasEfUrl: f?.cronogramaEntrevistasEfUrl ?? null,
    estructuraPreliminaresUrl: f?.estructuraPreliminaresUrl ?? null, solicitudInformacionAutorUrl: f?.solicitudInformacionAutorUrl ?? null,
    extraccionEnlaces: f?.extraccionEnlaces ?? null,
    driveCarpetaUrl: documental?workspace.rootFolderUrl:f?.driveCarpetaUrl ?? null, driveEstado: documental?'configurado':workspace.status==='ERROR'||workspace.contextChanged?'error':['PENDING','PROVISIONING'].includes(workspace.status)?'pendiente':'no_configurado',
    workspace,observaciones: f?.observaciones ?? null, estado: completo ? 'Completo' : iniciado||workspace.id ? 'En curso' : 'Pendiente', editable,
  };
}
export async function guardarPreparacionInicial(id: string, input: z.infer<typeof preparacionInicialSchema>, actor: ActorFicha, fileEvidence?:{workspaceId:string;storageContextId:string;fileId:string;campo:string;sourceFileId?:string;omitUpload?:true},client:typeof db|Tx=db) {
  if (actor.rol !== 'especialista') throw new ErrorFichaViva(403, 'La preparación corresponde al Especialista asignado');
  return client.transaction(async tx => {
    await tx.select({ id: proyectos.id }).from(proyectos).where(eq(proyectos.id, id)).for('update');
    const p = await verificarAccesoFichaViva(id, actor, tx);
    if (['culminado', 'retirado'].includes(p.estado)) throw new ErrorFichaViva(409, 'El proyecto está cerrado');
    if(fileEvidence){
      const [workspace]=await tx.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,id));
      if(!workspace||workspace.id!==fileEvidence.workspaceId||workspace.storageContextId!==fileEvidence.storageContextId||workspace.status!=='READY')throw new ErrorFichaViva(409,'El espacio documental cambió durante la carga. Intenta de nuevo.');
    }
    const [before] = await tx.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId, id));
    const datos = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, k.endsWith('En') || k === 'reunionOperativaFecha' ? v ? new Date(v as string) : null : v]));
    const merged = { ...before, ...datos } as typeof preparacionesProyecto.$inferSelect;
    const ahora = new Date();
    for (const k of ['recibidoEn', 'expedienteRevisadoEn', 'primerContactoEn'] as const) {
      if (merged[k] && merged[k]! > ahora) throw new ErrorFichaViva(400, 'Una acción realizada no puede tener fecha futura');
    }
    if (merged.reunionOperativaRealizada && (!merged.reunionOperativaFecha || merged.reunionOperativaFecha > ahora)) throw new ErrorFichaViva(400, 'La reunión realizada requiere una fecha hasta hoy');
    const cambios = Object.keys(datos).filter(k => JSON.stringify(before?.[k as keyof typeof before] ?? null) !== JSON.stringify(datos[k]));
    if (!cambios.length && before) return before;
    const facts = await projectWorkflowFacts(id, tx);
    if (cambios.some(k => k !== 'observaciones') && tieneProcesosPosterioresALaPreparacion(facts)) throw new ErrorFichaViva(409, 'Este cambio puede afectar procesos posteriores. La preparación queda de solo lectura hasta contar con una invalidación segura.');
    const [row] = await tx.insert(preparacionesProyecto).values({ proyectoId: id, ...datos }).onConflictDoUpdate({ target: preparacionesProyecto.proyectoId, set: { ...datos, updatedAt: ahora } }).returning();
    if(before?.reunionOperativaEnviadaEn&&row?.primerContactoEn&&!before.primerContactoEn){const {closeInitialMeetingNotice}=await import('./primerContacto.js');await closeInitialMeetingNotice(tx,id,'La reunión operativa inicial ya fue realizada.');}
    const [a] = await tx.select().from(projectAssignments).where(and(eq(projectAssignments.proyectoId, id), eq(projectAssignments.tipo, 'especialista'), isNull(projectAssignments.workItemId), isNull(projectAssignments.finalizadoEn))).orderBy(desc(projectAssignments.asignadoEn)).limit(1);
    const wi = await crearWorkItemSiNoExiste(tx, { proyectoId: id, tipo: 'preparacion_inicial' });
    const workspace=(await workspaceSummaries([id])).get(id)??emptyWorkspace();
    const estado = proyectarPreparacion(row, a?.asignadoEn ?? null, true,workspace).estado;
    if(estado==='Pendiente') {
      // Un guardado sin hechos no simula el inicio del trabajo.
      const { workItems } = await import('../db/schema/index.js');
      await tx.update(workItems).set({estado:'pendiente',fechaFinReal:null}).where(eq(workItems.id,wi));
    } else await transicionarWorkItemPorId(tx, wi, estado === 'Completo' ? 'completado' : 'en_progreso');
    // "Comencemos" en la Bienvenida del Especialista (ver EdicionWizard en
    // frontend) es la única acción que pone recibidoEn por primera vez —
    // ese instante, y no cualquier guardado posterior, es la alerta real
    // de "proyecto iniciado" para Jefatura.
    if (!before?.recibidoEn && row?.recibidoEn) {
      const filasAutores = await tx.select({ nombre: autores.nombre }).from(proyectosAutores).innerJoin(autores, eq(autores.id, proyectosAutores.autorId)).where(eq(proyectosAutores.proyectoId, id));
      const nombresAutores = filasAutores.map(f => f.nombre).join(', ') || 'Sin autor asignado';
      await tx.insert(notificaciones).values({ proyectoId: id, rolDestino: 'jefe_area', mensaje: `El Especialista inició el proyecto ${nombresAutores} - #${p.codigo}.`, targetPath: `/proyectos/${id}/operacion` });
    }
    await registrarEvento(tx, { actorId: actor.id, accion: 'PREPARACION_INICIAL_ACTUALIZADA', entityType: 'proyecto', entityId: id, proyectoId: id, detalles: { campos: cambios } });
    if(fileEvidence)await registrarEvento(tx,{actorId:actor.id,accion:fileEvidence.omitUpload?'PREPARACION_ARCHIVO_OMITIDO_DESARROLLO':'PREPARACION_ARCHIVO_CARGADO',entityType:'proyecto',entityId:id,proyectoId:id,detalles:fileEvidence});
    return row;
  });
}

// La grabación y las notas de Gemini de cada sesión de extracción ahora
// viven por sesión (reunionesExtraccion.videoUrl/notasGeminiUrl) — ver
// registrarVideoSesion/subirNotasSesion en server/helpers/extraccion.ts.
// extraccionEnlaces (arriba) queda como dato histórico, sin un escritor activo.

// Kept as exports for existing clients of this helper.
export { subirDocumentoPreparacion, subirDocumentoPreparacionSchema } from './preparationFiles.js';
