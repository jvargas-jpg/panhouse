// Regla de negocio central: toda pausa registrada (autor u otro
// departamento) es una causa externa al especialista, así que su
// tiempo se excluye del cálculo de desempeño y de las alertas de
// retraso. Esta función es la única fuente de verdad para esa
// exclusión: KPIs, alertas y desempeño la reutilizan en vez de
// reimplementarla.

import { pauseIntervals } from './planning/calendar.js';
export interface RangoPausa {
  fechaInicio: Date;
  fechaFin: Date | null;
}

export function calcularDuracionEfectivaMs(
  inicio: Date,
  fin: Date,
  pausas: RangoPausa[],
  ahora: Date = new Date(),
): number {
  const duracionTotalMs = fin.getTime() - inicio.getTime();
  if (duracionTotalMs <= 0) return 0;

  const ranges=pauseIntervals(pausas.map(p=>({start:p.fechaInicio.toISOString(),end:p.fechaFin?.toISOString()??null})),ahora.getTime());
  const msPausados=ranges.reduce((sum,[a,b])=>sum+Math.max(0,Math.min(fin.getTime(),b)-Math.max(inicio.getTime(),a)),0);

  return Math.max(duracionTotalMs - msPausados, 0);
}

export function calcularDuracionEfectivaDias(
  inicio: Date,
  fin: Date,
  pausas: RangoPausa[],
  ahora: Date = new Date(),
): number {
  return calcularDuracionEfectivaMs(inicio, fin, pausas, ahora) / (1000 * 60 * 60 * 24);
}
