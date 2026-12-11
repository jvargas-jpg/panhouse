import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMe } from '../auth/useAuth';
import type { Notificacion } from '../types/api';
import { fetchNotificaciones, marcarNotificacionLeida } from './notificacionesApi';
import { notificationAction, notificationDateGroup, notificationPresentation, notificationTarget, notificationTime, type NotificationKind } from './notificationPresentation';
import './notifications.css';

function NotificationIcon({ kind }: { kind: NotificationKind | 'bell' | 'check' | 'close' | 'arrow' | 'refresh' }) {
  const paths = {
    contract: 'M14 3H5v18h14V8Zm0 0v5h5M8 12h8M8 16h5', payment: 'M3 8h18M5 16h4M3 4h18v16H3Z',
    review: 'M4 4h16v13H9l-5 4Zm4 5h8m-8 4h5', assignment: 'M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8m8 0a4 4 0 0 1 0 8m4 10v-2a4 4 0 0 0-3-4',
    approval: 'm5 12 4 4L19 6', project: 'M3 7V5h6l2 2h10v13H3Zm0 0h8', update: 'M12 8v5m0 3v.1m9-4a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0', check: 'm5 12 4 4L19 6', close: 'm6 6 12 12M6 18 18 6', arrow: 'M5 12h14m-6-6 6 6-6 6', refresh: 'M20 7v5h-5M4 17v-5h5m-5 0a8 8 0 0 1 14-5l2 5M4 12l2 5a8 8 0 0 0 14-5',
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]} /></svg>;
}

export function NotificacionesCampana({ variant }: { variant?: 'commercial' } = {}) {
  const { data: user } = useMe();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const key = ['notificaciones', user?.id];
  const query = useQuery({ queryKey: key, queryFn: fetchNotificaciones, enabled: !!user?.id, refetchInterval: 30_000 });
  const read = useMutation({ mutationFn: marcarNotificacionLeida, onSuccess: (_data, id) => {
    cache.setQueryData<{ notificaciones: Notificacion[] }>(key, previous => previous ? { notificaciones: previous.notificaciones.map(n => n.id === id ? { ...n, leido: true } : n) } : previous);
    void cache.invalidateQueries({ queryKey: ['notificaciones'] });
  } });
  function close() { setOpen(false); trigger.current?.focus(); }
  useEffect(() => { setOpen(false); }, [location.pathname, location.search]);
  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open]);
  const notifications = query.data?.notificaciones ?? [];
  const unread = notifications.filter(n => !n.leido).length;
  const visible = filter === 'unread' ? notifications.filter(n => !n.leido) : notifications;
  const groups = (['Hoy', 'Ayer', 'Anteriores'] as const).map(label => ({ label, items: visible.filter(n => notificationDateGroup(n.createdAt) === label) })).filter(g => g.items.length);
  function visit(notification: Notificacion) {
    const target = notificationTarget(notification, user?.rol);
    if (!target) return;
    if (!notification.leido) read.mutate(notification.id);
    setOpen(false); navigate(target);
  }
  return <div className={'nf-root relative' + (variant === 'commercial' ? ' cw-notifications' : '')}>
    <button type="button" className="nf-trigger" title="Notificaciones" aria-label="Notificaciones" aria-expanded={open} aria-controls={panelId} ref={trigger} onClick={() => { if (open) close(); else { setFilter('all'); read.reset(); setOpen(true); } }}>
      <NotificationIcon kind="bell" />{unread > 0 && <span className="nf-badge" aria-label={`${unread} sin leer`}>{unread > 99 ? '99+' : unread}</span>}
    </button>
    {open && <><div className="nf-backdrop" onClick={close} /><div className="notification-panel nf-panel" id={panelId} role="dialog" aria-label="Notificaciones" tabIndex={-1} ref={panel}>
      <header className="nf-header"><span className="nf-header-icon"><NotificationIcon kind="bell" /></span><div><span className="nf-kicker">AL DÍA CON TU EQUIPO</span><h2>Notificaciones</h2><p>{query.isLoading ? 'Consultando tu actividad…' : query.isError ? 'Actividad no disponible' : unread ? `${unread} ${unread === 1 ? 'novedad sin leer' : 'novedades sin leer'}` : 'Todo leído. Tu actividad sigue aquí.'}</p></div><button type="button" className="nf-icon-button" aria-label="Cerrar notificaciones" onClick={close}><NotificationIcon kind="close" /></button></header>
      <div className="nf-toolbar"><div className="nf-filters" role="group" aria-label="Filtrar notificaciones"><button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Todas <span>{notifications.length}</span></button><button type="button" aria-pressed={filter === 'unread'} onClick={() => setFilter('unread')}>Sin leer <span>{unread}</span></button></div><button type="button" className="nf-icon-button" aria-label="Actualizar notificaciones" title="Actualizar" disabled={query.isFetching} onClick={() => { void query.refetch(); }}><NotificationIcon kind="refresh" /></button></div>
      {read.isError && <p className="nf-error nf-read-error" role="alert">No pudimos marcar el aviso como leído. Inténtalo de nuevo.</p>}
      <div className="nf-list">
        {query.isLoading && <div className="nf-loading" role="status" aria-label="Cargando notificaciones"><i /><i /><i /></div>}
        {query.isError && <div className="nf-empty" role="alert"><span><NotificationIcon kind="refresh" /></span><h3>No pudimos cargar tu actividad</h3><p>Puedes volver a intentarlo en un momento.</p><button className="nf-action" type="button" onClick={() => { void query.refetch(); }}>Reintentar <NotificationIcon kind="arrow" /></button></div>}
        {!query.isLoading && !query.isError && !visible.length && <div className="nf-empty"><span><NotificationIcon kind={filter === 'unread' ? 'check' : 'bell'} /></span><h3>{filter === 'unread' ? 'Estás al día' : 'Aquí empieza tu actividad'}</h3><p>{filter === 'unread' ? 'Ya revisaste todos tus avisos. Puedes consultarlos en Todas.' : 'Los cambios y novedades de tus proyectos aparecerán en este espacio.'}</p></div>}
        {!query.isLoading && !query.isError && groups.map(group => <section className="nf-group" aria-label={group.label} key={group.label}><h3>{group.label}<span>{group.items.length}</span></h3>{group.items.map(n => {
          const presentation = notificationPresentation(n), target = notificationTarget(n, user?.rol);
          return <article className={`nf-item nf-kind-${presentation.kind}${n.leido ? ' nf-read' : ' nf-unread'}`} key={n.id}>
            <span className="nf-item-icon"><NotificationIcon kind={presentation.kind} /></span><div className="nf-item-content"><div className="nf-item-meta"><span className="nf-category">{presentation.label}</span><time dateTime={n.createdAt} title={new Date(n.createdAt).toLocaleString('es-VE', { timeZone: 'America/Caracas' })}>{notificationTime(n.createdAt)}</time>{!n.leido && <span className="nf-unread-dot" aria-label="Sin leer" />}</div><h4>{presentation.title}</h4><p className="nf-message">{n.mensaje}</p>
              {n.proyecto && <div className="nf-project"><strong>{n.proyecto.titulo || n.proyecto.autores}</strong><span>{n.proyecto.codigo}{n.proyecto.titulo && n.proyecto.autores ? ` · ${n.proyecto.autores}` : ''}</span></div>}
              <div className="nf-item-actions">{target && <button type="button" className="nf-action" onClick={() => visit(n)}>{notificationAction(target)}<NotificationIcon kind="arrow" /></button>}{!n.leido ? <button type="button" className="nf-mark-read" disabled={read.isPending && read.variables === n.id} onClick={() => read.mutate(n.id)}><NotificationIcon kind="check" />{read.isPending && read.variables === n.id ? 'Guardando…' : 'Marcar leída'}</button> : <span className="nf-read-label"><NotificationIcon kind="check" />Leída</span>}</div>
            </div>
          </article>;
        })}</section>)}
      </div>
      <footer className="nf-footer"><span className="nf-live-dot" />Los avisos leídos se conservan en Todas.</footer>
    </div></>}
  </div>;
}
