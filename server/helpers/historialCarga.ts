import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { projectAssignments, proyectos, servicios } from '../db/schema/index.js';
import type { RotacionCargaJefatura } from '../../shared/jefatura.js';
import { esServicioLigero } from '../../shared/rotacionCarga.js';

export interface TramoCarga {
  personaId: string; proyectoId: string; codigo: string; servicio: string; peso: number;
  inicio: Date; fin: Date | null; estado: string; cierre: Date | null;
}

// No time window or decay. Only verified completions move the balance;
// releasing/reassigning a project cannot earn credits for work not completed.
export function resumirHistorialCarga(tramos: TramoCarga[], ahora = new Date(), pesos = { ligero: 1, referencia: 4 }) {
  const resumen = new Map<string, RotacionCargaJefatura>();
  const grupos = new Map<string, TramoCarga[]>();
  for (const t of tramos) {
    if (!resumen.has(t.personaId)) resumen.set(t.personaId, { saldo: 0, pesoLigero: Math.max(1, pesos.ligero), pesoReferencia: Math.max(pesos.ligero, pesos.referencia), sinFechas: 0, movimientos: [] });
    grupos.set(t.proyectoId, [...(grupos.get(t.proyectoId) ?? []), t]);
  }
  const cierres: TramoCarga[] = [];
  for (const lista of grupos.values()) {
    if (lista[0]!.estado !== 'culminado') continue;
    if (!lista[0]!.cierre) { for (const id of new Set(lista.map(t => t.personaId))) resumen.get(id)!.sinFechas++; continue; }
    // A completion belongs to the formal owner at closure, never a stale FK.
    const responsables = lista.filter(t => t.cierre!.getTime() <= ahora.getTime() && t.inicio <= t.cierre! && (!t.fin || t.fin >= t.cierre!))
      .sort((a,b) => b.inicio.getTime()-a.inicio.getTime() || a.personaId.localeCompare(b.personaId));
    if (responsables[0]) cierres.push(responsables[0]);
  }
  cierres.sort((a,b) => a.cierre!.getTime()-b.cierre!.getTime() || a.codigo.localeCompare(b.codigo) || a.proyectoId.localeCompare(b.proyectoId));
  for (const t of cierres) {
    const r = resumen.get(t.personaId)!, ligero = esServicioLigero({ codigo: t.servicio, peso: t.peso }, r.pesoLigero);
    const antes = r.saldo;
    r.saldo = ligero ? Math.max(0, r.saldo-r.pesoLigero) : r.saldo+Math.max(r.pesoLigero,t.peso);
    r.movimientos.push({ proyectoId: t.proyectoId, codigo: t.codigo, servicio: t.servicio, peso: t.peso, completadoEn: t.cierre!.toISOString(), tipo: ligero ? 'ligero' : 'intenso', variacion: r.saldo-antes, saldo: r.saldo });
  }
  return resumen;
}

export async function obtenerHistorialCarga(ahora = new Date()) {
  const tramos = await db.select({
    personaId: projectAssignments.usuarioId, proyectoId: proyectos.id, codigo: proyectos.codigo,
    servicio: servicios.codigo, peso: servicios.pesoComplejidad, inicio: projectAssignments.asignadoEn,
    fin: projectAssignments.finalizadoEn, estado: proyectos.estado,
    cierre: sql<string | null>`(SELECT max(a.created_at) FROM audit_logs a WHERE a.proyecto_id=${proyectos.id} AND a.accion='PROYECTO_ESTADO_CAMBIADO' AND a.detalles->>'nuevo'='culminado' AND a.created_at<=${ahora.toISOString()}::timestamptz)`,
    pesoLigero: sql<number>`coalesce((SELECT min(s.peso_complejidad) FROM servicios s WHERE s.activo AND s.peso_complejidad>0),1)`,
    pesoReferencia: sql<number>`coalesce((SELECT s.peso_complejidad FROM servicios s WHERE s.codigo='EF'),(SELECT max(s.peso_complejidad) FROM servicios s WHERE s.activo),4)`,
  }).from(projectAssignments).innerJoin(proyectos, eq(proyectos.id, projectAssignments.proyectoId))
    .innerJoin(servicios, eq(servicios.id, proyectos.servicioId))
    .where(and(eq(projectAssignments.tipo, 'especialista'), isNull(projectAssignments.workItemId), sql`${projectAssignments.asignadoEn}<=${ahora.toISOString()}::timestamptz`));
  return resumirHistorialCarga(tramos.map(t => ({ ...t, cierre: t.cierre ? new Date(t.cierre) : null })), ahora, { ligero: tramos[0]?.pesoLigero ?? 1, referencia: tramos[0]?.pesoReferencia ?? 4 });
}
