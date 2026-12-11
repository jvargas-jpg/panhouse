import { describe, expect, it } from 'vitest';
import type { Notificacion } from '../types/api';
import { notificationAction, notificationDateGroup, notificationTarget } from './notificationPresentation';

const notice: Notificacion = { id: 'notice', proyectoId: 'project', rolDestino: 'comercial', mensaje: 'Contrato actualizado', leido: false, createdAt: '2026-12-11T12:00:00Z' };
describe('Destinos y fechas de las notificaciones', () => {
  it('respeta el proyecto y la sección de pagos indicados por el aviso', () => {
    const path = '/comercial/pagos?project=project';
    expect(notificationTarget({ ...notice, targetPath: path }, 'comercial')).toBe(path);
    expect(notificationAction(path)).toBe('Revisar pagos');
    expect(notificationTarget(notice, 'comercial')).toBe('/proyectos/project/ingreso-comercial');
  });
  it('conserva las entradas de asignaciones, decisiones y trabajo editorial', () => {
    expect(notificationTarget({ ...notice, decisionId: 'decision' }, 'jefe_area')).toBe('/?vista=decisiones&decision=decision');
    expect(notificationTarget({ ...notice, editorialRequestId: 'request' }, 'jefe_edicion')).toBe('/?vista=asignaciones&request=request');
    expect(notificationTarget(notice, 'editor')).toBe('/?vista=mi-trabajo&project=project');
  });
  it('rechaza destinos externos y rutas que el navegador normalizaría hacia otro origen', () => {
    for (const targetPath of ['https://example.test', '//example.test', '/\\example.test', '/\n/example.test']) {
      expect(notificationTarget({ ...notice, targetPath }, 'comercial')).toBe('/proyectos/project/ingreso-comercial');
    }
  });
  it('agrupa Hoy y Ayer según Caracas incluso al cambiar el día en UTC', () => {
    const now = new Date('2026-12-12T02:00:00Z');
    expect(notificationDateGroup('2026-12-11T23:00:00Z', now)).toBe('Hoy');
    expect(notificationDateGroup('2026-12-11T02:00:00Z', now)).toBe('Ayer');
    expect(notificationDateGroup('2026-12-09T12:00:00Z', now)).toBe('Anteriores');
  });
});
