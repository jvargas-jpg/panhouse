import { describe, expect, it } from 'vitest';
import {
  calcularFechaPautadaFeedbackCapitulo,
  calcularFechaPautadaFeedbackTripa,
  sumarDiasHabiles,
} from '../server/helpers/edicionSla.js';

// Manual §2.3: Editor hábil; Autor sin calificación de días hábiles.
describe('edicionSla — calendarios diferenciados', () => {
  it('sumarDiasHabiles salta fines de semana', () => {
    // Viernes 2026-01-02 + 3 días hábiles -> lunes, martes, miércoles ->
    // 2026-01-07 (salta sábado 03 y domingo 04).
    expect(sumarDiasHabiles('2026-01-02', 3)).toBe('2026-01-07');
  });

  it('sumarDiasHabiles con 0 días devuelve la misma fecha', () => {
    expect(sumarDiasHabiles('2026-01-05', 0)).toBe('2026-01-05');
  });

  it('calcularFechaPautadaFeedbackCapitulo usa 3 días de calendario incluso el fin de semana', () => {
    expect(calcularFechaPautadaFeedbackCapitulo('2026-01-02')).toBe('2026-01-05');
  });

  it('calcularFechaPautadaFeedbackTripa usa 5 días de calendario (distinto del capítulo)', () => {
    const capitulo = calcularFechaPautadaFeedbackCapitulo('2026-01-05');
    const tripa = calcularFechaPautadaFeedbackTripa('2026-01-05');
    expect(tripa).not.toBe(capitulo);
    expect(tripa).toBe('2026-01-10');
  });
});
