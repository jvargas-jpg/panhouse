import {CreativeIndicadoresPage} from './CreativeIndicadoresPage';
import {CreativeRequestsPage} from './CreativeRequestsPage';
import {creativeRequestFilters} from './creativeRequestRoutes';
import {CreativePortfolioPage} from './CreativePortfolioPage';
import {creativePortfolioFilters} from './creativePortfolioRoutes';
import {creativeWorkFilters} from './creativeWorkRoutes';
import {CreativeWorkInbox} from './CreativeWorkInbox';
import {Link,useNavigate,useSearchParams} from 'react-router-dom';
import {useMe} from '../auth/useAuth';
import {CrmSidebarLayout} from '../layout/CrmSidebarLayout';

import { retornoProyecto } from '../layout/RoleProjectNavigation';
import {Card} from '../proyectos/fichaViva/FichaElements';
import {CreativeSidebarNav} from './CreativeSidebarNav';
import {CreativeActivityList,CreativeAttentionList,CreativeDeadlines,CreativeEmpty,CreativeKpis,CreativePendingRequests,creativeDate} from './CreativeDashboardParts';
import {useCreativeActivity,useCreativeRequests,useCreativeDashboard,useCreativeWork,useCreativePortfolio,useCreativeDetail} from './creativeApi';
import {CreativeWorkflowPanel} from '../proyectos/CreativeWorkflowPanel';
import {CreativeMeetingSummary} from '../proyectos/CreativeMeetingSummary';
import {CreativeWorkDialog} from './CreativeWorkDialog';
import '../proyectos/fichaViva/fichaViva.css';
import './creativeLeader.css';

function DashboardSkeleton(){return <div className="cl-loading" role="status" aria-label="Cargando trabajo creativo"><div className="cl-kpis">{[1,2,3,4].map(i=><div key={i}/>)}</div><div className="cl-loading-panels"><div/><div/></div></div>;}
export function CreativeLeaderDashboardPage(){
  const {data:user}=useMe(),[params,setParams]=useSearchParams(),navigate=useNavigate();
  const vista=['mi-trabajo','proyectos-creativos','solicitudes','indicadores'].includes(params.get('vista')??'')?params.get('vista')!:'inicio';
  const inWork=vista==='mi-trabajo'||vista==='solicitudes',showRequests=vista==='solicitudes'||vista==='mi-trabajo'&&params.get('bandeja')==='solicitudes';
  const query=useCreativeDashboard(params.get('orden')==='fecha'?'fecha':'accion',vista==='inicio'),activity=useCreativeActivity(vista==='inicio');
  const work=useCreativeWork(creativeWorkFilters(params),inWork&&!showRequests);
  const portfolio=useCreativePortfolio(creativePortfolioFilters(params),vista==='proyectos-creativos');
  const requestInbox=useCreativeRequests(showRequests?creativeRequestFilters(params):{},inWork);
  const openedWork=useCreativeDetail(params.get('trabajo')??''),guidedWork=openedWork.data?.meetingForm?openedWork.data:null;
  const data=query.data,actions=inWork?(showRequests?requestInbox.data?.counts.actionableWork:work.data?.counts.actionable):vista==='proyectos-creativos'?portfolio.data?.counts.actionable:data?.totalActions,requests=inWork?requestInbox.data?.counts.pending:vista==='proyectos-creativos'?portfolio.data?.counts.requests:data?.pendingRequests;
  const names:Record<string,string>={inicio:'Hola, '+(user?.nombre??'Líder Creativo'),'mi-trabajo':'Mi trabajo','proyectos-creativos':'Proyectos creativos',solicitudes:'Solicitudes'};
  const subtitles:Record<string,string>={inicio:'Aquí tienes el estado de tu trabajo creativo.','mi-trabajo':'Todas tus tareas creativas, organizadas por estado y prioridad.','proyectos-creativos':'Contexto, entregas y próximos pasos de tus intervenciones.',solicitudes:'Solicitudes creativas disponibles para recibir y comenzar.'};
  const close=()=>{const target=retornoProyecto(params.get('volver'));if(target)navigate(target);else setParams(p=>{for(const key of ['trabajo','accion','concepto','proyecto','workItem'])p.delete(key);return p;});};
  return <CrmSidebarLayout nav={<CreativeSidebarNav active={vista} actions={actions} requests={requests}/>}
    contentMaxWidth="max-w-[1700px]" contentClassName="cl-shell" >


    <div className="cl-body">{!guidedWork&&!['proyectos-creativos','solicitudes','indicadores'].includes(vista)&&<header className="cl-header"><div><span className="cl-eyebrow">DIRECCIÓN CREATIVA</span><h1>{names[vista]}</h1><p>{subtitles[vista]}</p></div>{vista!=='mi-trabajo'&&<time dateTime={new Date().toISOString()}>{creativeDate(new Date().toISOString(),{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</time>}</header>}
      {!guidedWork&&inWork&&<nav className="cwg-work-tabs" aria-label="Bandeja de Mi trabajo"><Link to="/?vista=mi-trabajo" aria-current={!showRequests?'page':undefined}>Trabajo en curso</Link><Link to="/?vista=mi-trabajo&bandeja=solicitudes" aria-current={showRequests?'page':undefined}>Solicitudes recibidas{requestInbox.data?.counts.pending?' · '+requestInbox.data.counts.pending:''}</Link></nav>}
      {guidedWork?<main className="cl-creative-project"><CreativeWorkflowPanel key={guidedWork.id} projectId={guidedWork.project.id} requestId={guidedWork.id} onBack={close} backLabel="Volver a Mi trabajo" materials={<details className="cwg-card"><summary>Formulario, manual de marca y referencias del Autor</summary><CreativeMeetingSummary meeting={guidedWork.meetingForm}/></details>}/></main>:vista==='indicadores'?<CreativeIndicadoresPage/>:inWork?(showRequests?<CreativeRequestsPage/>:<><Link className="cl-panel-caption" to="/?vista=mi-trabajo&bandeja=solicitudes">{requestInbox.data?.counts.pending?`Tienes ${requestInbox.data.counts.pending} solicitudes por revisar →`:'Revisar solicitudes recibidas →'}</Link><CreativeWorkInbox/></>):vista==='proyectos-creativos'?<CreativePortfolioPage/>:query.isPending?<DashboardSkeleton/>:query.isError?<Card title="No se pudo consultar tu trabajo creativo"><CreativeEmpty><p role="alert">{query.error.message}</p><button className="fv-button" onClick={()=>query.refetch()}>Reintentar</button></CreativeEmpty></Card>:data&&<>
        {vista==='inicio'&&<><CreativePendingRequests data={data}/><CreativeKpis data={data}/><div className="cl-dashboard-grid">
          <Card title="Requieren tu atención" icon="grid" className="cl-attention" action={<Link to="/?vista=mi-trabajo">Ver todas las tareas →</Link>}><p className="cl-panel-caption">Tareas creativas asignadas y pendientes.</p><CreativeAttentionList tasks={data.attention}/></Card>
          <aside className="cl-right-rail"><Card title="Próximos vencimientos" icon="clock" action={<Link to="/?vista=mi-trabajo&orden=fecha">Ver todos →</Link>}><CreativeDeadlines tasks={data.deadlines}/></Card>
            <Card title="Actividad reciente" icon="clock">{activity.isPending?<div className="cl-activity-skeleton" role="status" aria-label="Cargando actividad"/>:activity.isError?<CreativeEmpty><p role="alert">No se pudo consultar la actividad.</p><button onClick={()=>activity.refetch()}>Reintentar actividad</button></CreativeEmpty>:<CreativeActivityList items={activity.data?.items??[]}/>}</Card></aside>
        </div></>}
        <p className="cl-updated">Actualizado {creativeDate(data.updatedAt,{hour:'2-digit',minute:'2-digit'})}<button onClick={()=>{void query.refetch();if(vista==='inicio')void activity.refetch();}}>Actualizar</button></p>
      </>}
    </div>
    {params.get('trabajo')&&!guidedWork&&!openedWork.isPending&&<CreativeWorkDialog id={params.get('trabajo')!} actionType={params.get('accion')} conceptId={params.get('concepto')} onClose={close}/>}
  </CrmSidebarLayout>;
}
