import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLogout, useMe } from '../auth/useAuth';
import { BrandFooter, PanhouseLogo } from '../design-system/Brand';
import { Dialog } from '../design-system/Dialog';
import { useShellNavigation } from './AppFrame';
import { NotificacionesCampana } from './NotificacionesCampana';
import { ComercialSidebarNav, type ItemNavComercial } from '../comercial/ComercialSidebarNav';
import { CommercialProfileEditor, ProfileAvatar } from '../comercial/CommercialProfileEditor';
import { RrppSidebarNav, type VistaRrpp } from '../rrpp/RrppSidebarNav';
import { JefaturaSidebar, VISTAS_JEFATURA, type VistaJefatura } from '../jefatura/JefaturaSidebar';
import '../comercial/comercialDashboard.css';
import '../comercial/commercialWorkspace.css';
import '../rrpp/rrppWorkspace.css';
import '../jefatura/jefaturaWorkspace.css';

export function RoleWorkspace({ children, tools }: { children: ReactNode; tools?: ReactNode }) {
  const { data: user } = useMe();
  const { open, setOpen } = useShellNavigation();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const logout = useLogout();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const active: ItemNavComercial = pathname.startsWith('/autores') ? 'autores' : pathname.startsWith('/proyectos') ? 'proyectos' : pathname.startsWith('/comercial/pagos') ? 'pagos' : pathname.startsWith('/comercial/metricas') ? 'indicadores' : 'inicio';
  const rrpp = user?.rol === 'rrpp';
  const chief = user?.rol === 'jefe_area';
  const params = new URLSearchParams(search);
  const rrppActive: VistaRrpp = pathname.startsWith('/rrpp/ingresos') ? 'ingresos' : pathname.startsWith('/rrpp/proyectos') || pathname.startsWith('/proyectos') ? 'proyectos' : pathname.startsWith('/rrpp/lanzamientos') ? 'lanzamientos' : pathname.startsWith('/rrpp/solicitudes') ? 'solicitudes' : pathname.startsWith('/rrpp/metricas') ? 'indicadores' : params.get('vista') === 'actividad' ? 'actividad' : params.get('tab') === 'conceptos' ? 'portadas' : 'inicio';
  const chiefView = pathname === '/' ? params.get('vista') : new URLSearchParams(params.get('origen')?.split('?')[1]).get('vista');
  const chiefSelected = VISTAS_JEFATURA.find(v => v === chiefView) ?? (pathname.startsWith('/proyectos') ? 'proyectos' : pathname.startsWith('/decisiones') ? 'decisiones' : 'inicio');
  const chiefActive: VistaJefatura = chiefSelected === 'solicitudes' ? 'inicio' : chiefSelected === 'seguimiento' ? 'proyectos' : chiefSelected;
  const title = chief
    ? { inicio: 'Inicio', asignaciones: 'Asignaciones y carga', proyectos: 'Proyectos', seguimiento: 'Seguimiento', solicitudes: 'Solicitudes', decisiones: 'Decisiones', indicadores: params.get('subvista') === 'objetivos' ? 'Objetivos del mes' : 'Indicadores' }[chiefActive]
    : rrpp
    ? { inicio: 'Inicio', ingresos: 'Ingresos', proyectos: 'Proyectos', portadas: 'Portadas por aprobar', lanzamientos: 'Lanzamientos y eventos', solicitudes: 'Solicitudes recibidas', indicadores: 'Indicadores', actividad: 'Actividad reciente' }[rrppActive]
    : { inicio: 'Inicio', autores: 'Autores', proyectos: 'Proyectos', pagos: 'Pagos', indicadores: 'Indicadores' }[active];
  const area = chief ? 'Jefatura' : rrpp ? 'RRPP' : 'Comercial';
  function editProfile() { setOpen(false); setSaved(false); setEditing(true); }
  const profile = <div className="cd-profile"><button type="button" className="cw-avatar-button" aria-label="Editar mi perfil" title="Cambiar nombre y foto" onClick={editProfile} disabled={!!user?.adminView}>
    <ProfileAvatar name={user?.nombre ?? area} photo={user?.avatarUrl} /><span className="cw-avatar-edit" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 7h4l2-3h4l2 3h4v13H4ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0" /></svg></span>
  </button><strong>{user?.nombre}</strong><span>Equipo {area}</span><small title={user?.email}>{user?.email}</small><button type="button" className="cw-edit-profile" onClick={editProfile} disabled={!!user?.adminView}>Editar perfil</button></div>;
  const navigation = <div className="ph-sidebar-navigation" onClick={event => { if ((event.target as HTMLElement).closest('a')) setOpen(false); }}>{profile}{chief ? <JefaturaSidebar vista={chiefActive} /> : <nav aria-label={area}>{rrpp ? <RrppSidebarNav vista={rrppActive} /> : <ComercialSidebarNav activo={active} />}</nav>}<div className="cd-sidebar-date"><span>HOY EN PANHOUSE</span><strong>{new Intl.DateTimeFormat('es-VE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Caracas' }).format(new Date())}</strong><p>{chief ? 'Cada decisión acerca al equipo a su siguiente entrega.' : rrpp ? 'Cada historia merece llegar a sus lectores.' : 'Cada ingreso completo acerca una historia a su siguiente etapa.'}</p></div></div>;
  return <section className={'ph-shell commercial-dashboard-shell commercial-workspace' + (chief ? ' jefatura-workspace' : rrpp ? ' rrpp-workspace' : '')} aria-label={`Espacio ${area}`}>
    <aside className="ph-sidebar"><div className="ph-brand"><PanhouseLogo /></div>{navigation}<BrandFooter /></aside>
    <div className="cw-main">
      <header className="cw-header"><div className="cw-heading"><button className="cw-menu-button" type="button" aria-label="Abrir navegación" aria-controls="ph-mobile-navigation" aria-expanded={open} onClick={() => setOpen(true)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 6h16M4 12h16M4 18h16" /></svg></button><div><span>ESPACIO {area.toUpperCase()}</span><strong>{title}</strong></div></div>
        <div className="cw-header-actions">{tools && <div className="cw-header-tools">{tools}</div>}<NotificacionesCampana variant="commercial" /><span className="cw-header-divider" /><button className="cw-logout" type="button" aria-label="Cerrar sesión" disabled={logout.isPending} onClick={() => logout.mutate(undefined, { onSuccess: () => navigate('/login', { replace: true }) })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5H4v14h5m5-14 7 7-7 7M8 12h13" /></svg><span className="cw-session-label">{logout.isPending ? 'Saliendo…' : 'Cerrar sesión'}</span></button></div>
      </header>
      {saved && <div className="cw-feedback" role="status">Perfil actualizado.<button type="button" onClick={() => setSaved(false)} aria-label="Cerrar aviso">×</button></div>}
      {logout.isError && <p className="cw-feedback cw-form-error" role="alert">No pudimos cerrar la sesión. Inténtalo nuevamente.</p>}
      <main className="ph-content-scroll cw-page-scroll" key={pathname}>{children}</main>
    </div>
    {open && <Dialog title="Navegación de PanHouse" variant="navigation" onClose={() => setOpen(false)} className="cw-mobile-navigation"><div id="ph-mobile-navigation" className="ph-navigation-body"><div className="ph-brand"><PanhouseLogo /></div>{navigation}<BrandFooter /></div></Dialog>}
    {editing && user && <CommercialProfileEditor user={user} onClose={() => setEditing(false)} onSaved={() => setSaved(true)} />}
  </section>;
}
