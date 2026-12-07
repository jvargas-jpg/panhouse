import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Approval, AuthorMeeting, AuthorProject } from './authorPortalApi';
import './authorHome.css';
import { AuthorJourneySnapshot } from './AuthorJourney';
import { AuthorJourneyExpandButton } from './AuthorJourneyGraph';
import { openMessenger } from '../messenger/openMessenger';

function HomeIcon({kind}:{kind:'arrow'|'left'|'right'|'video'|'book'}){
 const paths={arrow:'M4 12h16m-6-6 6 6-6 6',left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',video:'M14 8V6H3v12h11v-2l7 4V4l-7 4Zm0 0v8',book:'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 3H20v19H6.5A2.5 2.5 0 0 1 4 19.5v-14A2.5 2.5 0 0 1 6.5 3Z'};
 return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]}/></svg>;
}
function ProjectCover({project,index}:{project:AuthorProject;index:number}){
 const [failed,setFailed]=useState<string|null>(null);
 const image=project.coverUrl&&failed!==project.coverUrl;
 return <div className="ah-cover" style={{'--cover-hue':[205,155,25,270,350][index%5]} as CSSProperties} aria-hidden="true">
  {image?<img className="ah-cover-image" src={project.coverUrl!} alt="" onError={()=>setFailed(project.coverUrl!)}/>:<><span className="ah-cover-imprint">PANHOUSE<br/><small>CASA EDITORIAL</small></span>
  <span className="ah-cover-orbit"/><span className="ah-cover-title">{project.title??'Tu nuevo libro'}</span>
  <span className="ah-cover-service">{project.service}</span></>}
 </div>;
}
function ProjectShelf({projects,currentId}:{projects:AuthorProject[];currentId:string}){
 const row=useRef<HTMLDivElement>(null),[edges,setEdges]=useState({left:false,right:false});
 useEffect(()=>{
  const element=row.current;if(!element)return;
  const update=()=>setEdges({left:element.scrollLeft>2,right:element.scrollLeft+element.clientWidth<element.scrollWidth-2});
  update();element.addEventListener('scroll',update,{passive:true});const observer=new ResizeObserver(update);observer.observe(element);
  return ()=>{element.removeEventListener('scroll',update);observer.disconnect();};
 },[projects.length]);
 return <section className="ah-library" aria-labelledby="ah-library-heading">
  <div className="ah-section-heading"><div><span className="ah-kicker">HISTORIAS QUE CONECTAN</span><h2 id="ah-library-heading">Tu biblioteca <span>{String(projects.length).padStart(2,'0')}</span></h2></div>
   <div className="ah-library-controls"><Link to="/autor/proyectos">Ver todos <HomeIcon kind="arrow"/></Link><button type="button" aria-label="Proyectos anteriores" disabled={!edges.left} onClick={()=>row.current?.scrollBy({left:-row.current.clientWidth*.75,behavior:'smooth'})}><HomeIcon kind="left"/></button><button type="button" aria-label="Proyectos siguientes" disabled={!edges.right} onClick={()=>row.current?.scrollBy({left:row.current.clientWidth*.75,behavior:'smooth'})}><HomeIcon kind="right"/></button></div>
  </div>
  <div className="ah-shelf" ref={row}>
   {projects.map((project,index)=><Link className="ah-project-tile" to={'/autor/proyectos/'+project.id} key={project.id} aria-label={'Abrir '+(project.title??'Tu nuevo libro')}>
    <div className="ah-tile-art"><ProjectCover project={project} index={index}/><span className="ah-tile-open"><HomeIcon kind="arrow"/></span>{project.id===currentId&&<span className="ah-tile-current">PROYECTO ACTUAL</span>}</div>
    <div className="ah-tile-caption"><h3>{project.title??'Tu nuevo libro'}</h3><p><span className={project.status==='En curso'?'ah-live-dot':''}/>{project.stageLabel}<span className="ah-tile-divider">·</span>{project.status}</p></div>
   </Link>)}
  </div>
  {projects.length===1&&<p className="ah-library-note">Tu primera historia con PanHouse. Aquí encontrarás también tus próximos proyectos.</p>}
 </section>;
}

export function AuthorHomeShowcase({name,projects,meetings,pendingApprovals,children,brandManualPending=false}:{name:string;projects:AuthorProject[];meetings:AuthorMeeting[];pendingApprovals:Approval[];children?:ReactNode;brandManualPending?:boolean}){
 const project=projects.find(p=>!['Publicado','Cerrado'].includes(p.status))??projects[0];
 if(!project)return <div className="ah-welcome"><HomeIcon kind="book"/><span className="ah-kicker">TU ESPACIO EDITORIAL</span><h1>Hola, {name}</h1><p>Tu próxima historia empieza aquí.</p><p>Cuando tengas un proyecto con PanHouse, encontrarás aquí su recorrido y a tu equipo editorial.</p></div>;
 const initial=meetings.find(m=>m.projectId===project.id&&m.kind==='operativa_inicial');
 const meeting=initial??meetings.find(m=>m.projectId===project.id&&m.isCurrent);
 const meetingLabel=meeting?.kind==='operativa_inicial'?'Tienes una reunión operativa inicial':meeting?`${meeting.tipo==='estructura'?'Reunión de estructura':'Entrevista '+(meeting.numero??'')} · ${meeting.fechaHora?new Date(meeting.fechaHora).toLocaleString('es-VE',{timeZone:'America/Caracas',dateStyle:'medium',timeStyle:'short'}):'Fecha por confirmar'}`:'';
 const approval=pendingApprovals.find(a=>a.projectId===project.id);
 return <>
  <section className="ap-hero ah-hero" aria-labelledby="ah-featured-title">
   <img className="ah-hero-backdrop" src="/images/author-library-hero.jpg" alt="" fetchPriority="high"/>
   <div className="ah-hero-shade"/>
   <header className="ah-hero-header"><div><span className="ah-kicker">TU ESPACIO EDITORIAL</span><p>Hola, {name}<span className="ah-greeting-dot">.</span></p></div><span className="ah-library-label"><HomeIcon kind="book"/>{projects.length===1?'Una historia en camino':projects.length+' historias contigo'}</span></header>
   <div className="ah-hero-main"><div className="ah-hero-content">
    <div className="ah-featured-label"><span/>TU PROYECTO ACTUAL</div>
    <h1 id="ah-featured-title">{project.title??'Tu nuevo libro'}</h1>
    <div className="ah-hero-meta"><span className="ah-project-status"><i className={project.status==='En curso'?'ah-live-dot':''}/>{project.status}</span><span>{project.service}</span><span>{project.stageLabel}</span></div>
    <p className="ah-hero-description">{project.journey?<>{project.journey.headline}{project.journey.detail.trim()&&project.journey.detail.trim()!==project.journey.headline.trim()&&<><br/>{project.journey.detail}</>}</>:project.status==='Publicado'?<>Tu historia ya tiene un lugar en el mundo.<br/>Vuelve a descubrir el recorrido de tu libro.</>:<>Tu historia está tomando forma.<br/>Cada paso nos acerca a tu próximo libro.</>}</p>
    <div className="ah-hero-actions"><Link className="ah-button ah-button-primary" to={'/autor/proyectos/'+project.id}>Ver mi proyecto <HomeIcon kind="arrow"/></Link>{brandManualPending&&<a className="ah-button ah-button-glass" href="#manual-de-marca">Enviar manual de marca <HomeIcon kind="arrow"/></a>}{meeting?.meetUrl&&meeting.canJoin!==false&&<a className="ah-button ah-button-glass" href={meeting.meetUrl} target="_blank" rel="noopener noreferrer"><HomeIcon kind="video"/>Unirse a la reunión (Meet)</a>}{!meeting&&approval&&<Link className="ah-button ah-button-glass" to={'/autor/aprobaciones/'+approval.id}>Revisar entrega <HomeIcon kind="arrow"/></Link>}</div>
    {meeting&&<div className="ah-next-action ap-meeting-initial"><span className="ah-live-dot"/><p><strong>{meetingLabel}</strong><span>{meeting.kind==='operativa_inicial'?'Tu Especialista compartió el enlace para reunirse contigo.':meeting.timing==='late'?'La hora prevista ya pasó. El enlace de esta sesión sigue disponible hasta terminar el día en Caracas.':meeting.meetUrl?'Este acceso corresponde a tu próxima entrevista.':'Tu Editor compartirá el enlace de esta sesión.'}</span></p></div>}
    {!meeting&&approval&&<div className="ah-next-action"><span className="ah-action-dot"/><p><strong>Tienes una entrega por revisar</strong><span>{approval.title}</span></p></div>}
   </div><Link className="ah-hero-book" to={'/autor/proyectos/'+project.id} aria-label={'Ver el libro '+(project.title??'Tu nuevo libro')}><span className="ah-book-pedestal"/><ProjectCover project={project} index={0}/><span className="ah-book-caption">{project.coverUrl?'Tu portada aprobada':'Tu libro está tomando forma'}</span></Link></div>
   <div className="ah-hero-footer"><div className="ah-journey"><div><span>EL RECORRIDO DE TU LIBRO</span><strong>{project.journey?`${project.journey.completedSteps} pasos completados`:`Etapa ${project.stage+1} de 7`} <span>· {project.stageLabel}</span></strong></div>{project.journey?<div className="aj-hero-track" role="progressbar" aria-label="Avance editorial registrado" aria-valuenow={project.journey.progressPercent??undefined} aria-valuemin={0} aria-valuemax={100} aria-valuetext={project.journey.progressPercent===null?'Alcance por confirmar':project.journey.progressPercent+'%'}><i style={{width:(project.journey.progressPercent??0)+'%'}}/></div>:<div className="ah-stage-track" role="progressbar" aria-label="Etapa editorial" aria-valuenow={project.stage+1} aria-valuemin={1} aria-valuemax={7}>{Array.from({length:7},(_,index)=><i key={index} className={index<project.stage?'done':index===project.stage?'current':''}/>)}</div>}{(!project.journey||project.nextMilestone.trim()!==project.journey.headline.trim())&&<p>Ahora <span>→</span> {project.nextMilestone}</p>}</div>
    {project.journey&&<AuthorJourneyExpandButton journey={project.journey}/>}<div className="ah-specialist"><span className="ah-specialist-avatar">{project.specialist?.charAt(0)??'P'}</span><div><span>TU ESPECIALISTA</span><strong>{project.specialist??'Por asignar'}</strong>{project.specialist&&<button type="button" onClick={()=>openMessenger(project.id)}>Comunicarme con el especialista</button>}</div></div>
   </div>
  </section>
  {project.journey&&<AuthorJourneySnapshot journey={project.journey} projectId={project.id}/>}
  <ProjectShelf projects={projects} currentId={project.id}/>
  {children&&<div className="ah-home-details">{children}</div>}
 </>;
}
