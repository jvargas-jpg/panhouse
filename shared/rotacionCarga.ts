import type { CapacidadJefatura } from './jefatura.js';

export type ServicioRotacion = { codigo: string; peso: number };
export function esServicioLigero(servicio: ServicioRotacion, pesoLigero: number) {
  return servicio.codigo !== 'EF' && (servicio.codigo === 'SE' || servicio.peso <= pesoLigero);
}
// Rotation guides recommendations; it never changes active workload or bans.
export function indiceRotacion(persona: Pick<CapacidadJefatura, 'carga' | 'rotacionCarga'>, servicio?: ServicioRotacion) {
  const r = persona.rotacionCarga;
  if (!r || !servicio || esServicioLigero(servicio, r.pesoLigero)) return persona.carga;
  const factor = servicio.codigo === 'EF' ? 1 : Math.min(1, Math.max(0, (servicio.peso - r.pesoLigero) / Math.max(1, r.pesoReferencia - r.pesoLigero)));
  return Math.round((persona.carga + r.saldo * factor) * 100) / 100;
}
