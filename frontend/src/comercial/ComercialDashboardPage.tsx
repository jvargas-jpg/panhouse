import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ProjectModal } from '../autores/ProjectModal';
import { Toast } from '../autores/Toast';
import { CrmSidebarLayout } from '../layout/CrmSidebarLayout';
import { fetchProyectosActivos } from '../proyectos/proyectosApi';
import { fetchIndicadoresComercial } from './metricasApi';
import { DashboardActivity, DashboardAlerts, DashboardFlow, DashboardIcon, DashboardKpi, DashboardPending } from './ComercialDashboardPanels';
import './comercialDashboard.css';

export function ComercialDashboardPage() {
  const projects = useQuery({ queryKey: ['proyectos', 'activos'], queryFn: fetchProyectosActivos });
  const metrics = useQuery({ queryKey: ['metricas', 'comercial', 'indicadores', '6m'], queryFn: () => fetchIndicadoresComercial('6m') });
  const [modal, setModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 4000); return () => clearTimeout(timer); }, [toast]);

  const all = projects.data?.proyectos ?? [];
  // Delivery is a persisted fact. Completed handoffs must not return to the queue.
  const pending = all.filter(p => !p.notificadoRrpp && !p.listoParaRrpp)
    .sort((a, b) => (a.fechaProgramadaInicio || '9999').localeCompare(b.fechaProgramadaInicio || '9999') || a.codigo.localeCompare(b.codigo));
  const ready = all.filter(p => !p.notificadoRrpp && p.listoParaRrpp);
  const delivered = all.filter(p => p.notificadoRrpp);
  const month = metrics.data?.monthly.at(-1);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' }).format(new Date());
  const alerts = pending.filter(p => /^\d{4}-\d{2}-\d{2}/.test(p.fechaProgramadaInicio) && p.fechaProgramadaInicio.slice(0, 10) < today);
  const scrollTo = (id: string) => {
    const target = document.getElementById(id);
    const viewport = target?.closest<HTMLElement>('.ph-content-scroll');
    if (!target || !viewport) return;
    // Scroll only the dashboard; scrollIntoView also moves the document and shell.
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    viewport.scrollTo({
      top: viewport.scrollTop + target.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientTop - margin,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  return <CrmSidebarLayout contentMaxWidth="max-w-none" contentClassName="commercial-dashboard" nav={null}
    overlays={<>{modal && <ProjectModal proyectoEnEdicion={null} onClose={() => setModal(false)} onGuardado={message => { setModal(false); setToast(message); }} />}{toast && <Toast mensaje={toast} />}</>}>
    <header className="cd-header"><div><span className="cd-eyebrow">PANHOUSE / COMERCIAL</span><h1>Tu mesa de trabajo<span>.</span></h1><p>Lo que necesita avanzar, en un solo lugar.</p></div><button className="cd-primary" onClick={() => setModal(true)}><DashboardIcon kind="plus" />Nuevo proyecto</button></header>
    <section className="cd-kpis" aria-label="Resumen comercial">
      <DashboardKpi label="Ingresos por completar" value={pending.length} note="Fichas que necesitan tu gestión" kind="edit" loading={projects.isLoading} error={projects.isError} onClick={() => scrollTo('cd-pending')} />
      <DashboardKpi label="Listos para RRPP" value={ready.length} note="Completos, pendientes de enviar" kind="arrow" gold loading={projects.isLoading} error={projects.isError} onClick={() => scrollTo('cd-flow')} />
      <DashboardKpi label="Proyectos este mes" value={month?.proyectos} note="Nuevos ingresos del mes actual" kind="folder" loading={metrics.isLoading} error={metrics.isError} onClick={() => scrollTo('cd-activity')} />
      <DashboardKpi label="Autores este mes" value={month?.autores} note="Autores registrados este mes" kind="people" loading={metrics.isLoading} error={metrics.isError} onClick={() => scrollTo('cd-activity')} />
    </section>
    <div className="cd-main-grid">
      <DashboardPending projects={pending} ready={ready} onSent={() => setToast('Proyecto enviado a RRPP.')} loading={projects.isLoading} error={projects.isError} retry={() => { void projects.refetch(); }} />
      <DashboardFlow pending={pending.length} ready={ready} delivered={delivered.length} loading={projects.isLoading} error={projects.isError} retry={() => { void projects.refetch(); }} />
      <DashboardActivity monthly={metrics.data?.monthly} loading={metrics.isLoading} error={metrics.isError} retry={() => { void metrics.refetch(); }} />
      <DashboardAlerts projects={alerts} loading={projects.isLoading} error={projects.isError} retry={() => { void projects.refetch(); }} />
    </div>
    <footer className="cd-page-footer"><span>Una vista para decidir y avanzar.</span><Link to="/comercial/metricas">Explorar todos los indicadores <DashboardIcon kind="arrow" /></Link></footer>
  </CrmSidebarLayout>;
}
