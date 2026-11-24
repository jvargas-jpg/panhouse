import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AppFrame } from '../layout/AppFrame';
import { CrmSidebarLayout } from '../layout/CrmSidebarLayout';
import { useMe } from '../auth/useAuth';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { connectAuthorPortalLive } from './authorPortalLive';
import './authorPortal.css';

// The customer portal keeps its focused navigation and uses the same account bar and surfaces.
export function AutorLayout() {
  const {data:user}=useMe();
  const cache=useQueryClient();
  const home=useLocation().pathname.replace(/\/$/,'')==='/autor';
  useEffect(()=>user?.rol==='autor'?connectAuthorPortalLive(cache):undefined,[cache,user?.id,user?.rol]);
  if(user?.rol!=='autor')return <Navigate to="/" replace/>;
  const nav=[['/autor','Inicio','⌂'],['/autor/proyectos','Mis proyectos','▤'],['/autor/aprobaciones','Aprobaciones','✓'],['/autor/documentos','Documentos','▱'],['/autor/solicitudes','Solicitudes','↗'],['/autor/notificaciones','Notificaciones','◉']];
  return <AppFrame><CrmSidebarLayout contexto="fullscreen" shellClassName={'ap-shell'+(home?' ap-shell-home':'')} contentMaxWidth={home?'max-w-none':'max-w-6xl'} contentClassName={'author-portal'+(home?' ap-home-page':'')} nav={<nav aria-label="Portal del Autor"><p className="ph-nav-label">TU ESPACIO EDITORIAL</p>{nav.map(([path,label,icon])=><NavLink key={path} to={path} end={path==='/autor'} className={({isActive})=>'ph-nav-item'+(isActive?' ph-nav-active':'')}><span aria-hidden="true">{icon}</span>{label}</NavLink>)}</nav>}><Outlet/></CrmSidebarLayout></AppFrame>;
}
