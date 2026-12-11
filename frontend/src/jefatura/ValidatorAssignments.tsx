import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ValidatorCandidate } from '../../../shared/validationAssignments';
import type { ValidationRow } from '../validaciones/ValidacionesPage';
import { command, validationKey } from '../validaciones/ValidacionesPage';
import { apiFetch } from '../lib/api';
import { validationDate } from '../validaciones/ValidationUi';
import { RrppIcon } from '../rrpp/RrppIcons';
import './validatorAssignments.css';

export function ValidatorAssignments() {
  const cache = useQueryClient();
  const query = useQuery({ queryKey: [...validationKey, 'management', undefined], queryFn: () => apiFetch<{ items: ValidationRow[]; warnings: string[] }>('/validaciones/'), refetchInterval: 15000 });
  const team = useQuery({ queryKey: [...validationKey, 'candidates'], queryFn: () => apiFetch<{ items: ValidatorCandidate[] }>('/validaciones/candidatos'), refetchInterval: 15000 });
  const [filter, setFilter] = useState('all'), [search, setSearch] = useState('');
  const [selected, setSelected] = useState(''), [person, setPerson] = useState(''), [due, setDue] = useState(''), [notice, setNotice] = useState('');
  const items = query.data?.items.filter(i => i.requested && i.status !== 'Todos los comentarios aplicados') ?? [];
  const candidates = team.data?.items ?? [];
  const item = items.find(i => i.id === selected);
  const suggested = candidates.find(c => c.id !== item?.validatorId);
  const chosen = candidates.find(c => c.id === person);
  const assignable = item && (!item.waitingForDesign || item.version === 'Preparando V0');
  const assign = useMutation({ mutationFn: () => command(`/${item!.id}/asignar`, { validatorId: person, ...(due ? { dueAt: new Date(due).toISOString() } : {}) }), onSuccess: async () => {
    setNotice('Asignación registrada. La carga de validadores está actualizada.');
    await cache.invalidateQueries({ queryKey: validationKey });
    for (const key of ['proyecto', 'project-portfolio', 'operation-home', 'notificaciones']) void cache.invalidateQueries({ queryKey: [key] });
  } });
  const visible = items.filter(i => (filter === 'all' || (filter === 'unassigned' ? !i.assigned : i.assigned)) && `${i.title} ${i.author} ${i.phase}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es')));
  const metrics = [
    { label: 'Sin asignar', value: items.filter(i => !i.assigned).length, note: 'Solicitudes de Jefatura', icon: 'ingreso' as const },
    { label: 'En revisión', value: candidates.reduce((n, c) => n + c.reviewing, 0), note: 'Revisiones iniciadas', icon: 'proceso' as const },
    { label: 'Esperando Diseño', value: candidates.reduce((n, c) => n + c.waitingDesign, 0), note: 'Responsabilidades reservadas', icon: 'actividad' as const },
    { label: 'Validadores activos', value: candidates.length, note: 'Equipo habilitado para asignar', icon: 'equipo' as const },
  ];
  function select(i: ValidationRow) { setSelected(i.id); setPerson(candidates.find(c => c.id === i.validatorId)?.id ?? candidates[0]?.id ?? ''); setDue(''); setNotice(''); assign.reset(); }
  return <div className="va-workspace">
    <header className="jac-header"><p className="jf-eyebrow">JEFATURA · ASIGNACIONES Y CARGA</p><h1>Validadores</h1><p>Distribuye las revisiones y consulta lo que cada persona tiene a cargo, incluidas las esperas de Diseño.</p></header>
    {notice && <p className="va-notice" role="status">{notice}</p>}
    <div className="cd-kpis va-kpis">{metrics.map((m, n) => <article className={'cd-kpi' + (n === 0 ? ' cd-kpi-gold' : '')} key={m.label}><span className="cd-kpi-top"><span>{m.label}</span><RrppIcon nombre={m.icon} /></span><strong className="cd-kpi-value">{query.isError || team.isError ? '—' : query.isPending || team.isPending ? '…' : m.value}</strong><span className="cd-kpi-bottom">{m.note}</span></article>)}</div>
    {(query.isError || team.isError) && <div className="va-error" role="alert"><p>No pudimos actualizar las solicitudes o la carga. Reintenta antes de asignar.</p><button className="ph-button ph-button-secondary" onClick={() => { void query.refetch(); void team.refetch(); }}>Reintentar</button></div>}
    {query.isPending && <p role="status" className="va-empty">Consultando revisiones…</p>}
    <div className="va-layout">
      <section className="va-panel"><header className="va-panel-heading"><h2>Revisiones pendientes <span>{items.length}</span></h2><p>Selecciona una revisión para comparar candidatos.</p></header>
        <div className="va-tools"><label className="ph-search"><RrppIcon nombre="buscar" /><input aria-label="Buscar revisión" placeholder="Buscar proyecto, autor o revisión…" value={search} onChange={e => setSearch(e.target.value)} /></label><div role="group" aria-label="Filtrar revisiones">{[['all', 'Todas'], ['unassigned', 'Sin asignar'], ['assigned', 'Asignadas']].map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value!)}>{label}</button>)}</div></div>
        <div className="va-task-list">{visible.map(i => <button className={'va-task' + (i.id === selected ? ' va-selected' : '')} key={i.id} onClick={() => select(i)} disabled={assign.isPending} aria-pressed={i.id === selected}>
          <span className="va-task-icon"><RrppIcon nombre="ingreso" /></span><span><strong>{i.title}</strong><small>{i.author || 'Proyecto editorial'} · {i.phase} · {i.version}</small><span className={'va-state' + (!i.assigned ? ' va-state-gold' : '')}>{i.status}</span><small>{i.validator ? `Validador: ${i.validator}` : 'Sin validador asignado'}{i.dueAt ? ` · Vence ${validationDate(i.dueAt)}` : ''}</small></span><RrppIcon nombre="flecha" />
        </button>)}</div>
        {!query.isPending && !query.isError && !visible.length && <div className="va-empty"><RrppIcon nombre="check" /><h3>{items.length ? 'Sin coincidencias' : 'No hay revisiones pendientes'}</h3><p>{items.length ? 'Prueba otro filtro o búsqueda.' : 'Las solicitudes de validación aparecerán aquí cuando estén listas para asignar.'}</p></div>}
        {item && <section className="va-assignment" aria-label="Preparar asignación"><span className="jf-eyebrow">REVISIÓN SELECCIONADA</span><h3>{item.title}</h3><p>{item.phase} · {item.version}{item.pages !== null ? ` · ${item.pages} páginas registradas` : ' · Páginas sin registrar'}</p>
          {item.projectId && <Link to={`/proyectos/${item.projectId}`}>Abrir proyecto →</Link>}
          {!assignable ? <p className="va-empty">Esta ronda espera una nueva versión de Diseño. Podrás asignar la revisión cuando llegue.</p> : <form onSubmit={e => { e.preventDefault(); if (chosen && !query.isError && !team.isError) assign.mutate(); }}>
            <label>Fecha límite (opcional)<input type="datetime-local" value={due} onChange={e => setDue(e.target.value)} disabled={assign.isPending} /></label>
            {chosen && <p>Asignar a <strong>{chosen.name}</strong> · Pendientes {chosen.pending} → <strong>{chosen.pending + (chosen.assignments.some(a => a.id === item.id) ? 0 : 1)}</strong>{chosen.id === item.validatorId ? ' · Revisión ya incluida' : ''}</p>}
            {assign.isError && <p className="va-error" role="alert">{assign.error.message}</p>}
            <button className="ph-button ph-button-primary" disabled={!chosen || assign.isPending || query.isError || team.isError || team.isFetching || query.isFetching || chosen.id === item.validatorId}>{assign.isPending ? 'Guardando…' : item.assigned ? 'Reasignar Validador' : 'Asignar Validador'}</button>
          </form>}
        </section>}
      </section>
      <section className="va-panel"><header className="va-panel-heading"><h2><RrppIcon nombre="equipo" /> Carga de validadores <span>{candidates.length}</span></h2><p>Menos pendientes primero; en empate, menos revisiones vencidas. Las esperas siguen reservando responsabilidad.</p></header>
        {team.isPending && <p className="va-empty" role="status">Consultando el equipo…</p>}
        {!team.isPending && !team.isError && !candidates.length && <p className="va-empty">No hay validadores activos. Administración debe habilitar sus cuentas.</p>}
        <fieldset className="va-candidates"><legend className="sr-only">Elige Validador</legend>{candidates.map(c => <label className={'va-candidate' + (item && person === c.id ? ' va-selected' : '')} key={c.id}>
          <div className="va-person-heading"><input type="radio" name="validator" value={c.id} checked={!!item && person === c.id} disabled={!assignable || assign.isPending || team.isError} onChange={() => { setPerson(c.id); assign.reset(); setNotice(''); }} /><span className="va-avatar">{c.name.trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('')}</span><strong>{c.name}</strong>{item && c.id === suggested?.id && <span className="va-recommended">Sugerido</span>}{c.id === item?.validatorId && <span className="va-state">Actual</span>}<b>{c.pending}<small>pendientes</small></b></div>
          <div className="va-person-stats"><span>{c.reviewing} en revisión</span><span>{c.waitingDesign} esperando Diseño</span><span className={c.overdue ? 'va-overdue' : ''}>{c.overdue} vencidas</span></div>
          <p className="va-pages">{c.knownPages} páginas registradas en revisiones disponibles{c.unknownPages ? ` · ${c.unknownPages} revisión(es) sin páginas registradas` : ''}</p>
          {!!c.assignments.length && <details onClick={e => e.stopPropagation()}><summary>Ver responsabilidades</summary><ul>{c.assignments.map(a => <li key={a.id}><strong>{a.title}</strong><span>{a.phase} · {a.version}{a.waitingDesign ? ' · Esperando Diseño' : ''}</span></li>)}</ul></details>}
        </label>)}</fieldset>
        {!item && <p className="va-team-note">Selecciona una revisión para preparar la asignación. El sistema sugiere; Jefatura decide.</p>}
      </section>
    </div>
    {!!query.data?.warnings.length && <details className="va-integration"><summary>Conexiones y avisos de operación</summary>{query.data.warnings.map(w => <p key={w}>{w}</p>)}</details>}
  </div>;
}
