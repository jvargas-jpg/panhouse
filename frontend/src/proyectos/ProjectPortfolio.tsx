import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { GuidedPortfolio, GuidedProjectSummary } from '../../../shared/projectPortfolio';
import { apiFetch } from '../lib/api';
import { useMe } from '../auth/useAuth';
import { CrmSidebarLayout } from '../layout/CrmSidebarLayout';
import { SpecialistSidebarNav } from '../layout/RoleProjectNavigation';
import { JefaturaSidebar } from '../jefatura/JefaturaSidebar';
import { PageHeader, Surface, FilterBar, SearchInput, Button, Skeleton, EmptyState, Pagination } from '../design-system/components';
import { RrppIcon } from '../rrpp/RrppIcons';
import { progressFor } from './ProjectProgress';
import './projectPortfolio.css';

const STATE_OPTIONS: [string,string][] = [
 ['all','Proyectos activos'],['risk','Requieren atención por riesgo'],['actionable','Con acciones disponibles'],
 ['waiting','Con esperas'],['blocked','Con bloqueos'],['closed','Históricos y cerrados'],
];

export function ProjectPortfolioRow({ project: p, chief = false }: { project: GuidedProjectSummary; chief?: boolean }) {
 const target='/proyectos/'+p.id;
 const closed=['culminado','retirado'].includes(p.macroState);
 const mainLabel=p.mainProcess?progressFor(p.mainProcess).label:closed?'Proyecto cerrado':!p.specialist?'Asignación pendiente':'Consulta el proyecto';
 const due=p.dueAt ? new Intl.DateTimeFormat('es-VE',{day:'numeric',month:'short',year:'numeric',timeZone:p.dueAt.length===10?'UTC':'America/Caracas'}).format(new Date(p.dueAt.length===10?p.dueAt+'T12:00:00Z':p.dueAt)) : null;
 const genericTitle=!p.title.trim()||/^proyecto editorial$/i.test(p.title.trim());
 const heading=genericTitle?p.authors:p.title;
 const mainTarget=p.mainProcess?target+'?proceso='+p.mainProcess.id:target;
 const welcome=p.mainProcess?.id==='preparacion_inicial'&&mainLabel==='Bienvenida';
 const context=p.mainProcess?.waitingFor?'Esperando a '+p.mainProcess.waitingFor:null;
 const activeLabel=context&&/^esperando/i.test(mainLabel)?context:mainLabel;
 const step=p.macroState==='pausado'?'Proyecto en pausa':p.macroState==='stand_by'?'Proyecto en espera':welcome?'Preparación pendiente':activeLabel;
 const late=!closed&&(p.overdue||p.planning?.riskLevel==='late'||p.risks.length>0);
 const alert=closed?null:late?p.planning?.riskLevel==='late'?'Fuera de plazo':'Etapas con retraso':p.planning?.riskLevel==='risk'||p.alert?'Requiere atención':p.mainProcess?.state==='Bloqueado'?'Proceso bloqueado':null;
 const alertDetail=p.risks.map(r=>r.message).join('\n')||p.alert||p.planning?.gapMessage||alert||'';
 return <article className="portfolio-row" aria-label={heading}>
  <div className="portfolio-row-identity">
   <Link to={target} className="portfolio-row-title">{heading}</Link>
   <p className="portfolio-row-meta">{!genericTitle&&p.authors!==heading&&<span>{p.authors}</span>}<span>{p.service}</span><span className="portfolio-row-code">#{p.code}</span></p>
   {chief&&<span className="portfolio-row-specialist">{p.specialist??'Sin Especialista'}</span>}
  </div>
  <div className="portfolio-row-next">
   <Link to={mainTarget} className="portfolio-row-step">{step}</Link>
   {alert?<Link to={target} className={'portfolio-row-alert'+(late?' portfolio-row-alert-late':'')} title={alertDetail} aria-label={`${alert}: ${alertDetail}`}><span className="portfolio-status-dot" aria-hidden="true"/>{alert}</Link>:context&&context!==step&&<span className="portfolio-row-wait">{context}</span>}
  </div>
  <div className="portfolio-row-date"><span className="portfolio-row-mobile-label">Objetivo</span>{p.dueAt&&due?<time dateTime={p.dueAt}>{due}</time>:<span>Por definir</span>}</div>
  <Link to={target} className="portfolio-row-open" aria-label={`Abrir proyecto ${heading}`}>Abrir<RrppIcon nombre="flecha"/></Link>
 </article>;
}

export function ProjectPortfolio({ embedded=false }: {embedded?:boolean}) {
 const {data:user}=useMe(),[params,setParams]=useSearchParams(),[search,setSearch]=useState(params.get('q')??'');
 const chief=user?.rol==='jefe_area';
 useEffect(()=>setSearch(params.get('q')??''),[params]);
 const query=useQuery({queryKey:['project-portfolio',user?.id,params.get('q'),params.get('page'),params.get('state')],queryFn:()=>apiFetch<GuidedPortfolio>('/proyectos/guia-portafolio?'+new URLSearchParams({search:params.get('q')??'',page:params.get('page')??'1',state:params.get('state')??'all'})),enabled:!!user&&['especialista','jefe_area'].includes(user.rol),refetchInterval:15000});
 const update=(key:string,value:string)=>setParams(old=>{const p=new URLSearchParams(old);p.set(key,value);if(key!=='page')p.delete('page');return p;});
 const items=query.data?.items??[];
 const content=<div className="portfolio-page">
  {!embedded&&<PageHeader title="Proyectos" description="Tu trabajo editorial, de un vistazo." action={<span role="status" className={'portfolio-live'+(query.isError?' portfolio-live-error':'')}><span className="portfolio-status-dot"/>{query.isError?'Error de actualización':query.isFetching?'Actualizando…':'Actualizado'}</span>}/>}
  <FilterBar className="portfolio-toolbar">
   <form className="flex items-center gap-2" onSubmit={e=>{e.preventDefault();update('q',search.trim());}}>
    <SearchInput aria-label="Buscar proyectos" placeholder="Buscar autor, libro o código…" value={search} onChange={e=>setSearch(e.target.value)} onClear={()=>{setSearch('');update('q','');}}/>
    <Button type="submit" variant="secondary">Buscar</Button>
   </form>
   <select className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700" aria-label="Estado del portafolio" value={params.get('state')??'all'} onChange={e=>update('state',e.target.value)}>
    {STATE_OPTIONS.map(([value,label])=><option key={value} value={value}>{label}</option>)}
   </select>
  </FilterBar>
  {query.isPending&&<Skeleton label="Consultando proyectos y procesos…"/>}
  {query.error&&<div role="alert" className="ph-empty"><p>{query.error.message}</p><Button variant="secondary" className="mt-3" onClick={()=>query.refetch()}>Reintentar</Button></div>}
  {query.data&&<div className="portfolio-list-heading"><span>{query.data.total} {query.data.total===1?'proyecto':'proyectos'} en tu selección</span></div>}
  {items.length>0&&<Surface className="portfolio-list" aria-label="Lista de proyectos"><div className="portfolio-columns" aria-hidden="true"><span>Proyecto</span><span>Siguiente paso</span><span>Objetivo</span><span/></div>{items.map(p=><ProjectPortfolioRow key={p.id} project={p} chief={chief}/>)}</Surface>}
  {!items.length&&query.data&&<EmptyState>No hay proyectos para estos filtros.</EmptyState>}
  {query.data&&query.data.pages>1&&<Pagination total={query.data.total} page={query.data.page} pages={query.data.pages} onPage={n=>update('page',String(n))}/>}
 </div>;
 return embedded?content:<CrmSidebarLayout nav={chief?<JefaturaSidebar vista="proyectos"/>:<SpecialistSidebarNav/>} contentClassName="p-4 sm:p-7" contentMaxWidth="max-w-[1440px]">{content}</CrmSidebarLayout>;
}
