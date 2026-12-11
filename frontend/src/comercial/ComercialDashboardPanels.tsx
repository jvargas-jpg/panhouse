import { Link } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { IndicadoresComerciales, ProyectoResumen } from '../types/api';
import { resumenFaltantes } from '../trazabilidad/preparacionComercial';
import { RrppHandoffAction } from './RrppHandoffAction';

type IconKind = 'plus' | 'arrow' | 'edit' | 'folder' | 'people' | 'check' | 'alert' | 'clock';
export function DashboardIcon({ kind }: { kind: IconKind }) {
  const paths: Record<IconKind, string> = {
    plus: 'M12 5v14M5 12h14', arrow: 'M5 12h14m-6-6 6 6-6 6', edit: 'm15 4 5 5M4 20l5-1L20 8a2.1 2.1 0 0 0-5-5L4 14Z',
    folder: 'M3 7V5h6l2 2h10v13H3Zm0 0h8', people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8m8 1a4 4 0 0 1 0 8m5 9v-2a4 4 0 0 0-3-4',
    check: 'm5 12 4 4L19 6', alert: 'M12 8v5m0 3v.1M10.3 4 2 18a1 1 0 0 0 1 2h18a1 1 0 0 0 1-2L13.7 4a2 2 0 0 0-3.4 0Z', clock: 'M12 8v5l3 2m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]} /></svg>;
}

export function DashboardKpi({ label, value, note, kind, gold, loading, error, onClick }: {
  label: string; value: number | undefined; note: string; kind: IconKind; gold?: boolean; loading: boolean; error: boolean; onClick: () => void;
}) {
  return <button className={'cd-kpi' + (gold ? ' cd-kpi-gold' : '')} onClick={onClick} aria-label={`${label}: ${loading ? 'cargando' : error ? 'no disponible' : value ?? 0}. Ver detalle`}>
    <span className="cd-kpi-top"><span>{label}</span><DashboardIcon kind={kind} /></span>
    {loading ? <span className="cd-skeleton cd-kpi-value" /> : <strong className="cd-kpi-value">{error || value === undefined ? '—' : value.toLocaleString('es-VE')}</strong>}
    <span className="cd-kpi-bottom"><span>{error ? 'No se pudo cargar' : note}</span><DashboardIcon kind="arrow" /></span>
  </button>;
}

function PanelState({ loading, error, retry }: { loading: boolean; error: boolean; retry: () => void }) {
  if (loading) return <div className="cd-loading" role="status" aria-label="Cargando información"><i className="cd-skeleton" /><i className="cd-skeleton" /><i className="cd-skeleton" /></div>;
  if (error) return <div className="cd-state" role="alert"><DashboardIcon kind="alert" /><p>No pudimos cargar esta información.</p><button className="cd-secondary" onClick={retry}>Reintentar</button></div>;
  return null;
}
const author = (p: ProyectoResumen) => p.autores.map(a => a.nombre).join(', ') || p.autor.nombre;
const date = (value: string) => new Intl.DateTimeFormat('es-VE', { day: 'numeric', month: 'short', timeZone: 'America/Caracas' }).format(new Date(value.slice(0, 10) + 'T12:00:00-04:00'));

export function DashboardPending({ projects, ready, onSent, loading, error, retry }: { projects: ProyectoResumen[]; ready: ProyectoResumen[]; onSent: () => void; loading: boolean; error: boolean; retry: () => void }) {
  const showReady = projects.length === 0 && ready.length > 0;
  const count = showReady ? ready.length : projects.length;
  return <section className="cd-panel cd-pending" id="cd-pending" aria-labelledby="cd-pending-title">
    <header className="cd-panel-heading"><div><span className="cd-eyebrow">TU SIGUIENTE PASO</span><h2 id="cd-pending-title">{showReady ? 'Listos para enviar a RRPP' : 'Necesitan tu gestión'} <span className="cd-count">{!loading && !error ? count : '—'}</span></h2></div><Link to={`/proyectos?estado=${showReady ? 'listos' : 'pendientes'}`}>Ver todos <DashboardIcon kind="arrow" /></Link></header>
    <PanelState loading={loading} error={error} retry={retry} />
    {!loading && !error && showReady && <div className="cd-project-list">{ready.slice(0, 3).map(p => <article className="cd-project-row cd-ready-project" key={p.id}><span className="cd-row-icon"><DashboardIcon kind="check" /></span><div className="cd-project-info"><h3>{p.titulo || author(p)}</h3><span>{p.codigo} · {author(p)}</span><p>Ingreso completo · Puedes continuar con RRPP</p></div><RrppHandoffAction proyectoId={p.id} onEnviado={onSent} /></article>)}</div>}
    {!loading && !error && !showReady && (projects.length ? <div className="cd-project-list">{projects.slice(0, 3).map(p => <article className="cd-project-row" key={p.id}>
      <span className="cd-row-icon"><DashboardIcon kind="edit" /></span><div className="cd-project-info"><h3>{p.titulo || author(p)}</h3><span>{p.codigo} · {author(p)}</span><p><b>Falta:</b> {resumenFaltantes(p.faltantesComercial) || 'Revisar la ficha comercial'}</p></div><Link className="cd-row-action" to={`/proyectos/${p.id}/ingreso-comercial`} aria-label={`Completar ingreso de ${p.titulo || author(p)}`}>Completar <DashboardIcon kind="arrow" /></Link>
    </article>)}</div> : <div className="cd-state"><DashboardIcon kind="check" /><h3>Los ingresos están al día</h3><p>No tienes fichas comerciales pendientes de completar.</p></div>)}
    {!loading && !error && projects.length > 0 && <p className="cd-panel-note">Ordenados por inicio programado.{projects.length > 3 ? ` Mostrando 3 de ${projects.length}.` : ''}</p>}
    {!loading && !error && showReady && <p className="cd-panel-note">Tus fichas están al día. Mostrando {Math.min(3, ready.length)} de {ready.length} proyectos por enviar.</p>}
  </section>;
}

export function DashboardFlow({ pending, ready, delivered, loading, error, retry }: { pending: number; ready: ProyectoResumen[]; delivered: number; loading: boolean; error: boolean; retry: () => void }) {
  const total = pending + ready.length + delivered;
  const stages = [{ label: 'Por completar', value: pending, kind: 'edit' as const, tone: 'neutral' }, { label: 'Listos para RRPP', value: ready.length, kind: 'arrow' as const, tone: 'gold' }, { label: 'Entregados a RRPP', value: delivered, kind: 'check' as const, tone: 'green' }];
  return <section className="cd-panel cd-flow" id="cd-flow" aria-labelledby="cd-flow-title"><header className="cd-panel-heading"><div><span className="cd-eyebrow">DEL INGRESO A LA ENTREGA</span><h2 id="cd-flow-title">Así avanza tu cartera</h2></div></header>
    <PanelState loading={loading} error={error} retry={retry} />
    {!loading && !error && <><div className="cd-flow-bars">{stages.map(s => <div className={`cd-flow-row cd-tone-${s.tone}`} key={s.label}><span className="cd-row-icon"><DashboardIcon kind={s.kind} /></span><div><span>{s.label}<b>{s.value}</b></span><div className="cd-bar" role="meter" aria-label={s.label} aria-valuenow={s.value} aria-valuemin={0} aria-valuemax={Math.max(total, 1)}><i style={{ width: `${total ? s.value / total * 100 : 0}%` }} /></div></div></div>)}</div><p className="cd-panel-note">{total} proyectos activos · Cada proyecto cuenta en una sola etapa.</p>
      <div className="cd-ready"><div className="cd-ready-heading"><h3>El siguiente paso</h3><DashboardIcon kind="arrow" /></div>{ready.length ? <><p><strong>{ready.length} {ready.length === 1 ? 'proyecto tiene' : 'proyectos tienen'} el ingreso completo.</strong> Revisa el envío para que RRPP pueda continuar.</p><Link className="cd-text-link" to="/proyectos?estado=listos">Revisar listos para RRPP <DashboardIcon kind="arrow" /></Link></> : <p>Cuando completes una ficha, podrás enviarla a RRPP desde aquí.</p>}</div></>}
  </section>;
}

export function DashboardActivity({ monthly, loading, error, retry }: { monthly?: IndicadoresComerciales['monthly']; loading: boolean; error: boolean; retry: () => void }) {
  const hasData = monthly?.some(m => m.proyectos || m.autores);
  return <section className="cd-panel cd-activity" id="cd-activity" aria-labelledby="cd-activity-title"><header className="cd-panel-heading"><div><span className="cd-eyebrow">EL RITMO DE LOS INGRESOS</span><h2 id="cd-activity-title">Actividad comercial</h2></div><span className="cd-period">Últimos 6 meses</span></header><PanelState loading={loading} error={error} retry={retry} />
    {!loading && !error && (hasData ? <><div className="cd-chart-legend"><span><i />Proyectos ingresados</span><span><i />Autores registrados</span></div><div className="cd-chart" role="img" aria-label="Evolución mensual de proyectos ingresados y autores registrados"><ResponsiveContainer width="100%" height="100%" minWidth={0}><LineChart data={monthly} margin={{ top: 16, right: 16, left: -22, bottom: 0 }} accessibilityLayer><CartesianGrid vertical={false} stroke="var(--ph-line-soft)" /><XAxis dataKey="mes" axisLine={false} tickLine={false} tick={{ fill: 'var(--ph-muted)', fontSize: 11 }} dy={8} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: 'var(--ph-muted)', fontSize: 10 }} /><Tooltip contentStyle={{ background: 'var(--ph-surface-raised)', border: '1px solid var(--ph-line)', borderRadius: 12, fontSize: 12 }} /><Line type="monotone" dataKey="proyectos" name="Proyectos ingresados" stroke="var(--ph-gold)" strokeWidth={2.5} dot={{ r: 3, strokeWidth: 0 }} activeDot={{ r: 5 }} isAnimationActive={false} /><Line type="monotone" dataKey="autores" name="Autores registrados" stroke="#a3aaa7" strokeWidth={2} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div><table className="sr-only"><caption>Ingresos por mes</caption><thead><tr><th>Mes</th><th>Proyectos</th><th>Autores</th></tr></thead><tbody>{monthly?.map(m => <tr key={m.clave}><th>{m.clave}</th><td>{m.proyectos}</td><td>{m.autores}</td></tr>)}</tbody></table><p className="cd-panel-note">El mes actual está en curso. Cada línea muestra registros nuevos.</p></> : <div className="cd-state"><DashboardIcon kind="folder" /><h3>Aquí verás tu actividad</h3><p>Aún no hay ingresos registrados en este período.</p></div>)}
  </section>;
}

export function DashboardAlerts({ projects, loading, error, retry }: { projects: ProyectoResumen[]; loading: boolean; error: boolean; retry: () => void }) {
  return <section className="cd-panel cd-alerts" aria-labelledby="cd-alerts-title"><header className="cd-panel-heading"><div><span className="cd-eyebrow">PARA NO DEJARLO PASAR</span><h2 id="cd-alerts-title">Alertas importantes</h2></div><span className={'cd-alert-count' + (projects.length ? ' has-alerts' : '')}>{!loading && !error ? projects.length : '—'}</span></header><PanelState loading={loading} error={error} retry={retry} />
    {!loading && !error && (projects.length ? <><p className="cd-alert-intro">Su inicio programado ya pasó y el ingreso sigue pendiente.</p><div className="cd-alert-list">{projects.slice(0, 3).map(p => <Link to={`/proyectos/${p.id}/ingreso-comercial`} key={p.id}><span className="cd-row-icon"><DashboardIcon kind="clock" /></span><div><strong>{p.titulo || author(p)}</strong><span>Inicio programado: {date(p.fechaProgramadaInicio)}</span></div><DashboardIcon kind="arrow" /></Link>)}</div>{projects.length > 3 && <Link className="cd-text-link" to="/proyectos?estado=pendientes">Revisar los {projects.length} proyectos <DashboardIcon kind="arrow" /></Link>}</> : <div className="cd-state cd-all-clear"><DashboardIcon kind="check" /><h3>Sin alertas de ingreso</h3><p>No hay fichas pendientes con inicio programado vencido.</p></div>)}
  </section>;
}
