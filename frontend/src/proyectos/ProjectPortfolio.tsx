import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { GuidedPortfolio, GuidedProjectSummary } from '../../../shared/projectPortfolio';
import { apiFetch } from '../lib/api';
import { useMe } from '../auth/useAuth';
import { CrmSidebarLayout } from '../layout/CrmSidebarLayout';
import { SpecialistSidebarNav } from '../layout/RoleProjectNavigation';
import { JefaturaSidebar } from '../jefatura/JefaturaSidebar';
import { PageHeader, Surface, FilterBar, SearchInput, StatusBadge, Button, Skeleton, EmptyState, Pagination } from '../design-system/components';
import { RrppIcon } from '../rrpp/RrppIcons';
import { ChapterProgress, ProjectProgress, progressFor } from './ProjectProgress';
import './projectPortfolio.css';
import { ProjectPlanningSummary } from './ProjectPlanning';

const STATE_OPTIONS: [string,string][] = [
 ['all','Proyectos activos'],['risk','Requieren atención por riesgo'],['actionable','Con acciones disponibles'],
 ['waiting','Con esperas'],['blocked','Con bloqueos'],['closed','Históricos y cerrados'],
];

export function ProjectPortfolioRow({ project: p, chief = false }: { project: GuidedProjectSummary; chief?: boolean }) {
 const target='/proyectos/'+p.id;
 const mainLabel=p.mainProcess?.label??(p.specialist||['culminado','retirado'].includes(p.macroState)?'Procesos editoriales completados':'Asignación pendiente');
 const due=p.dueAt ? new Intl.DateTimeFormat('es-VE',{day:'numeric',month:'short',year:'numeric',timeZone:p.dueAt.length===10?'UTC':'America/Caracas'}).format(new Date(p.dueAt.length===10?p.dueAt+'T12:00:00Z':p.dueAt)) : null;
 const progress=p.mainProcess?progressFor(p.mainProcess):{label:mainLabel,detail:p.specialist?'Consulta el recorrido editorial del proyecto':'Jefatura debe asignar un Especialista',tone:'neutral' as const};
 return <Surface className="portfolio-card" aria-label={p.title}>
  <header className="portfolio-card-header">
   <div className="portfolio-project-identity">
    <span className="portfolio-book"><RrppIcon nombre="libro"/></span>
    <div><span className="portfolio-code">#{p.code} <span>· {p.service}</span></span><Link to={target} className="portfolio-title">{p.title}</Link><p>{p.authors}</p></div>
   </div>
   <StatusBadge tone={p.planning?.riskLevel==='late'?'danger':p.planning?.riskLevel==='risk'?'warning':undefined}>{p.planning?.riskLevel==='late'?p.planning.gapMessage:p.planning?.riskLevel==='risk'?'En riesgo':p.planning?.riskLevel==='normal'?'A tiempo':p.macroState.replaceAll('_',' ')}</StatusBadge>
  </header>
  <div className="portfolio-process-heading"><span>Proceso principal</span><Link to={p.mainProcess?target+'?proceso='+p.mainProcess.id:target}>{mainLabel}<RrppIcon nombre="flecha" className="h-3 w-3"/></Link></div>
  <Link to={p.mainProcess?target+'?proceso='+p.mainProcess.id:target} className="portfolio-progress-link"><ProjectProgress progress={progress}/></Link>
  {p.mainProcess&&<ChapterProgress path={p.mainProcess}/>}
  {p.planning&&<ProjectPlanningSummary planning={p.planning} compact/>}
  {p.parallelProcesses.length>0&&<div className="portfolio-parallel"><p className="portfolio-kicker">También en marcha</p><ul aria-label="Procesos paralelos">
   {p.parallelProcesses.map(path=><li key={path.id}>
    <Link to={target+'?proceso='+path.id} className="portfolio-parallel-link"><strong>{path.label}</strong><StatusBadge tone={path.waitingFor?'warning':path.state==='Bloqueado'?'neutral':'info'}>{path.waitingFor?'Esperando a '+path.waitingFor:path.state==='Bloqueado'?'Bloqueado':path.requiresAction?'Acción disponible':path.state}</StatusBadge></Link>
    <p>{progressFor(path).label}{path.assignee?' · '+path.assignee:''}</p>
    <ChapterProgress path={path}/>
   </li>)}
  </ul></div>}
  {p.risks.length>0&&<div className="portfolio-risks">{p.risks.map((risk,i)=><p key={i}><RrppIcon nombre="riesgo" className="h-4 w-4"/>{risk.message}</p>)}</div>}
  <footer className="portfolio-card-footer">
   <div>{chief&&<span><RrppIcon nombre="persona" className="h-4 w-4"/>{p.specialist??'Especialista pendiente'}</span>}<span><RrppIcon nombre="calendario" className="h-4 w-4"/>{due?'Objetivo: '+due:'Sin fecha objetivo'}</span></div>
   <Link className="portfolio-open" to={target}>{chief?'Supervisar proyecto':p.actionable?'Continuar proyecto':'Consultar proyecto'}<span aria-hidden="true">↗</span></Link>
  </footer>
 </Surface>;
}

export function ProjectPortfolio({ embedded=false }: {embedded?:boolean}) {
 const {data:user}=useMe(),[params,setParams]=useSearchParams(),[search,setSearch]=useState(params.get('q')??'');
 const chief=user?.rol==='jefe_area';
 useEffect(()=>setSearch(params.get('q')??''),[params]);
 const query=useQuery({queryKey:['project-portfolio',user?.id,params.get('q'),params.get('page'),params.get('state')],queryFn:()=>apiFetch<GuidedPortfolio>('/proyectos/guia-portafolio?'+new URLSearchParams({search:params.get('q')??'',page:params.get('page')??'1',state:params.get('state')??'all'})),enabled:!!user&&['especialista','jefe_area'].includes(user.rol),refetchInterval:15000});
 const update=(key:string,value:string)=>setParams(old=>{const p=new URLSearchParams(old);p.set(key,value);if(key!=='page')p.delete('page');return p;});
 const items=query.data?.items??[];
 const content=<div className="portfolio-page">
  {!embedded&&<PageHeader eyebrow={(chief?'Jefatura':'Especialista')+' · Gestión editorial'} title="Proyectos" description="Cada historia, su siguiente paso. Sigue las entregas, revisiones y respuestas de tu equipo." action={<span role="status" className={'portfolio-live'+(query.isError?' portfolio-live-error':'')}><span className="portfolio-status-dot"/>{query.isError?'Error de actualización':query.isFetching?'Actualizando…':'Actualización automática'}</span>}/>}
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
  {query.data&&<div className="portfolio-list-heading"><span>{query.data.total} {query.data.total===1?'proyecto':'proyectos'}</span><span>Estado y siguiente paso</span></div>}
  <div className="portfolio-list">{items.map(p=><ProjectPortfolioRow key={p.id} project={p} chief={chief}/>)}</div>
  {!items.length&&query.data&&<EmptyState>No hay proyectos para estos filtros.</EmptyState>}
  {query.data&&<Pagination total={query.data.total} page={query.data.page} pages={query.data.pages} onPage={n=>update('page',String(n))}/>}
 </div>;
 return embedded?content:<CrmSidebarLayout nav={chief?<JefaturaSidebar vista="proyectos"/>:<SpecialistSidebarNav/>} contentClassName="p-4 sm:p-7" contentMaxWidth="max-w-[1440px]">{content}</CrmSidebarLayout>;
}
