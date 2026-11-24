// Compatibility facade over the central configuration and calendar.
// Manual: Editor 3 business days; Author 3/5 days without an explicit business calendar.
import { ruleFor } from './planning/configuration.js';
import { addBusinessDate, advanceDays, caracasDay, isBusinessDay } from './planning/calendar.js';
export const DIAS_HABILES_EDICION_CAPITULO = ruleFor('chapter_edit').duration;
// Compatibility export names. Author feedback uses CALENDAR_DAYS.
export const DIAS_HABILES_FEEDBACK_AUTOR_CAPITULO = ruleFor('chapter_feedback').duration;
export const DIAS_HABILES_FEEDBACK_AUTOR_TRIPA = ruleFor('manuscript_feedback').duration;

// Riesgo objetivo: entrega exigible hoy, todavía bajo responsabilidad de
// Edición. No se deduce del plazo macro del proyecto ni de un umbral en React.
export function evaluarPlazoEdicion(fecha: string | null, accionable: boolean, hoy: string) {
  return { overdue: !!(accionable && fecha && fecha < hoy), atRisk: !!(accionable && fecha === hoy) };
}

export const plazoCapituloEditor = (inicio: string) => sumarDiasHabiles(inicio, DIAS_HABILES_EDICION_CAPITULO);

// Pauses are project-wide, externally caused and persisted in `pausas`.
// At the date precision of Editor deadlines, each paused weekday in the SLA
// window suspends one business day. Overlaps are counted once. A pause that
// starts after an already missed deadline does not erase that previous delay.
export function ajustarPlazoEdicionPorPausas(inicio: string|null, plazo: string|null, pausas: {start:string;end:string|null}[], hoy:string): string|null {
  if(!inicio||!plazo||!pausas.length)return plazo;
  let effective=plazo;
  const day=new Date(inicio+'T12:00:00Z');
  day.setUTCDate(day.getUTCDate()+1);
  while(day.toISOString().slice(0,10)<=effective){
    const date=day.toISOString().slice(0,10);
    if(date<=hoy&&isBusinessDay(date)&&pausas.some(p=>date>=p.start&&date<(p.end??sumarDiasHabiles(hoy,1))))effective=sumarDiasHabiles(effective,1);
    day.setUTCDate(day.getUTCDate()+1);
  }
  return effective;
}

// Suma días HÁBILES (lunes a viernes, sin feriados — el Manual no
// documenta un calendario de feriados propio, así que no se inventa
// uno) a una fecha ISO 'YYYY-MM-DD'. Devuelve otra fecha ISO.
export function sumarDiasHabiles(fechaIso: string, diasHabiles: number): string {
  return addBusinessDate(fechaIso,diasHabiles);
}

// Fecha pautada de feedback del autor para UN capítulo — se usa como
// default cuando se registra fechaEnvioAutor sin que el especialista
// haya fijado ya una fechaPautadaFeedback explícita a mano (ver
// actualizarCapituloAutor en server/helpers/capitulos.ts). Nunca
// sobreescribe un valor ya puesto a mano.
export function calcularFechaPautadaFeedbackCapitulo(fechaEnvioAutor: string): string {
  const rule=ruleFor('chapter_feedback');return caracasDay(advanceDays(fechaEnvioAutor,rule.duration,rule.calendar));
}

// Mismo criterio, para el feedback de TRIPA COMPLETA (plazo distinto:
// 5 días de calendario, no 3 — ver proyectos.fechaFeedbackTripa).
export function calcularFechaPautadaFeedbackTripa(fechaEnvio: string): string {
  const rule=ruleFor('manuscript_feedback');return caracasDay(advanceDays(fechaEnvio,rule.duration,rule.calendar));
}
