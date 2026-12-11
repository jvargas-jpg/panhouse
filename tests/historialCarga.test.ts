import { describe, expect, it } from 'vitest';
import { resumirHistorialCarga, type TramoCarga } from '../server/helpers/historialCarga.js';
import { recomendarEspecialista } from '../server/helpers/jefatura.js';
import { indiceRotacion } from '../shared/rotacionCarga.js';
import type { CapacidadJefatura } from '../shared/jefatura.js';

const now = new Date('2026-12-11T12:00:00Z');
const before = (days: number) => new Date(now.getTime() - days * 86400000);
const tramo = (extra: Partial<TramoCarga> = {}): TramoCarga => ({ personaId: 'ana', proyectoId: 'ghost1', codigo: 'G1', servicio: 'EF', peso: 4, inicio: before(400), fin: null, estado: 'culminado', cierre: before(200), ...extra });
const persona = (id: string, carga = 0): CapacidadJefatura => ({ id, nombre: id, carga, activos: carga ? 1 : 0, express: 0, enRiesgo: 0, servicios: [] });
const ghost = { codigo: 'EF', peso: 4 }, sello = { codigo: 'SE', peso: 1 };
const sellos = (count: number) => Array.from({ length: count }, (_, i) => tramo({ proyectoId: 'sello'+i, codigo: 'S'+i, servicio: 'SE', peso: 1, cierre: before(100-i) }));

describe('Rotación dinámica por secuencia de servicios', () => {
  it('los días no borran el saldo; otro ghost favorece una alternativa y un sello favorece alternar', () => {
    const tramos = [tramo(), tramo({ proyectoId: 'ghost2', cierre: before(150) })];
    const rotation = resumirHistorialCarga(tramos, now).get('ana')!;
    expect(rotation.saldo).toBe(8);
    expect(resumirHistorialCarga(tramos, before(-1000)).get('ana')?.saldo).toBe(8);
    const team = [{ ...persona('ana'), rotacionCarga: rotation }, persona('bea')];
    expect(recomendarEspecialista(team, ghost)?.especialistaId).toBe('bea');
    expect(recomendarEspecialista(team, sello)?.especialistaId).toBe('ana');
  });
  it('completar cuatro sellos equilibra un ghost de peso 4 gradualmente; asignar no gana créditos', () => {
    const first = resumirHistorialCarga([tramo(), ...sellos(3)], now).get('ana')!;
    expect(first.saldo).toBe(1);
    expect(indiceRotacion({ carga: 0, rotacionCarga: first }, ghost)).toBe(1);
    const last = resumirHistorialCarga([tramo(), ...sellos(4)], now).get('ana')!;
    expect(last.saldo).toBe(0);
    expect(resumirHistorialCarga([tramo(), ...sellos(4).map(t => ({ ...t, estado: 'en_proceso' }))], now).get('ana')?.saldo).toBe(4);
  });
  it('no acumula créditos previos ni saldo negativo, y usa pesos del catálogo en vez de cuotas fijas', () => {
    const oldLight = sellos(10).map(t => ({ ...t, cierre: before(300) }));
    expect(resumirHistorialCarga([...oldLight, tramo()], now).get('ana')?.saldo).toBe(4);
    const dynamic = resumirHistorialCarga([tramo({ peso: 6 }), ...sellos(3)], now, { ligero: 2, referencia: 6 }).get('ana')!;
    expect(dynamic.saldo).toBe(0);
  });
  it('cuenta un cierre una sola vez y lo atribuye al dueño formal en ese momento', () => {
    const a = tramo(), former = tramo({ personaId: 'bea', fin: before(250) });
    const history = resumirHistorialCarga([a, a, former, tramo({ proyectoId: 'sin-fecha', cierre: null }), tramo({ proyectoId: 'futuro', cierre: before(-1) }), tramo({ proyectoId: 'retirado', estado: 'retirado' })], now);
    expect(history.get('ana')).toMatchObject({ saldo: 4, sinFechas: 1 });
    expect(history.get('ana')?.movimientos).toHaveLength(1);
    expect(history.get('bea')?.saldo).toBe(0);
  });
  it('la carga activa, el riesgo y los Express siguen limitando la prioridad de un servicio ligero', () => {
    const rotation = resumirHistorialCarga([tramo()], now).get('ana')!;
    const busy = { ...persona('ana', 20), rotacionCarga: rotation };
    expect(recomendarEspecialista([busy, persona('bea')], sello)?.especialistaId).toBe('bea');
    expect(recomendarEspecialista([{ ...busy, carga: 0, enRiesgo: 1 }, persona('bea')], sello)?.especialistaId).toBe('bea');
  });
});
