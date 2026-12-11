import type { RotacionCargaJefatura } from '../../../shared/jefatura';
import { fechaJefatura } from './JefaturaCards';
import './workloadHistory.css';

export function RecentWorkload({ history, compact = false }: { history?: RotacionCargaJefatura; compact?: boolean }) {
  if (compact) return <p className={'jac-history-note' + (history?.saldo ? ' jac-history-heavy' : '')}>
    {history?.movimientos.length ? history.saldo ? `Rotación: ${history.saldo} pts por equilibrar · Conviene alternar con trabajos ligeros` : 'Rotación equilibrada entre trabajos intensos y ligeros' : 'Sin cierres verificables para calcular la rotación'}
  </p>;
  return <details className="jac-history"><summary>Rotación de servicios <span>{history?.saldo ?? 0} pts por equilibrar</span></summary>
    <p>Los trabajos intensos completados suman saldo; completar servicios ligeros lo reduce. Para servicios ligeros, con igual carga, riesgo y Express, se favorece a quien necesita alternar. Para otro ghost, ese saldo pesa en la recomendación.</p>
    {history?.movimientos.length ? <ul>{[...history.movimientos].reverse().map(t => <li key={t.proyectoId}>
      <div><strong>#{t.codigo} · {t.servicio === 'EF' ? 'Escritura fantasma (ghost)' : t.servicio}</strong><span>{t.tipo === 'intenso' ? 'Trabajo intenso' : 'Trabajo ligero'} completado · {t.variacion > 0 ? '+' : ''}{t.variacion} pts</span></div>
      <span>Saldo después: {t.saldo}<small>{fechaJefatura(t.completadoEn)}</small></span>
    </li>)}</ul> : <p>No hay proyectos culminados con cierre y responsable verificables. No se estima un historial faltante.</p>}
    {!!history?.sinFechas && <p>{history.sinFechas} proyecto(s) cerrado(s) sin fecha de cierre auditable; no se les atribuyó una fecha estimada.</p>}
    <p className="jac-history-formula">Se usa la secuencia completa de cierres, sin límite de días. Cada trabajo intenso suma su peso del catálogo; cada ligero resta {history?.pesoLigero ?? 1} pt(s), sin saldo negativo ni créditos guardados antes de un intenso. Con un ghost de {history?.pesoReferencia ?? 4} pts, {(history?.pesoReferencia ?? 4)/(history?.pesoLigero ?? 1)} trabajos ligeros compensan ese peso. Esperar tiempo, asignar o reasignar un trabajo sin completarlo no reduce el saldo. La carga activa se muestra aparte. Jefatura conserva la decisión.</p>
  </details>;
}
