import { Fragment, type CSSProperties, type ReactNode } from 'react';
import type { GuidePath, ProjectGuide } from '../../../shared/projectGuide';
import { RrppIcon } from '../rrpp/RrppIcons';
import { progressFor } from './ProjectProgress';
import './projectProcessMap.css';

// Presentation groups describe parallel work; availability always comes from the guide.
const GROUPS = [
 {label:'El punto de partida',ids:['preparacion_inicial']},
 {label:'Contactar al Autor',ids:['primer_contacto']},
 {label:'Organizar el material',ids:['organizar_documentos']},
 {label:'Planificar el trabajo',ids:['registrar_cronogramas','programar_extraccion']},
 {label:'Edición del manuscrito',ids:['edicion']},
 {label:'Contenido y concepto',ids:['correccion','direccion_creativa']},
 {label:'Dar forma al libro',ids:['diseno']},
 {label:'Revisión editorial',ids:['calidad','revision_interna_cubierta','validacion_cubierta']},
 {label:'Preparar la salida',ids:['soporte_digital','lanzamiento']},
 {label:'Del archivo al papel',ids:['impresion']},
 {label:'Llegar a los lectores',ids:['distribucion']},
];
const DELIVERY_PROCESSES=new Set(['soporte_digital','lanzamiento','impresion','distribucion']);

export function processMapStages(paths:GuidePath[]) {
 const applicable=paths.filter(p=>p.state!=='No aplica');
 const groups=GROUPS.map(group=>({...group,paths:group.ids.flatMap(id=>applicable.filter(p=>p.id===id))})).filter(group=>group.paths.length);
 const known=new Set(GROUPS.flatMap(g=>g.ids));
 const other=applicable.filter(p=>!known.has(p.id));
 if(other.length) {
  const delivery=groups.findIndex(g=>g.paths.some(p=>DELIVERY_PROCESSES.has(p.id)));
  groups.splice(delivery<0?groups.length:delivery,0,{label:'Otros procesos del servicio',ids:other.map(p=>p.id),paths:other});
 }
 return groups;
}

function BranchLines({paths,incoming,connected}:{paths:GuidePath[];incoming:boolean;connected:boolean}) {
 return <><svg className="flow-connectors" viewBox="0 0 1000 32" preserveAspectRatio="none" aria-hidden="true">
  {incoming?<>
   <path className={connected?'flow-line-done':''} d="M500 0V16"/>
   {paths.map((path,i)=>{const x=1000*(i+.5)/paths.length;return <path key={path.id} className={connected?'flow-line-done':''} d={`M500 16H${x}V32`}/>;})}
  </>:<>
   {paths.map((path,i)=>{const x=1000*(i+.5)/paths.length;return <path key={path.id} className={path.state==='Completado'?'flow-line-done':''} d={`M${x} 0V16H500`}/>;})}
   <path className={connected?'flow-line-done':''} d="M500 16V32"/>
  </>}
 </svg>{paths.length>1&&<svg className="flow-mobile-connectors" viewBox="0 0 1000 32" preserveAspectRatio="none" aria-hidden="true"><path className={connected?'flow-line-done':''} d={incoming?'M500 0V16H1V32':'M1 0V16H500V32'}/></svg>}</>;
}

function ProcessNode({path,number,current,supervise,onSelect}:{path:GuidePath;number:number;current:boolean;supervise:boolean;onSelect:(id:string)=>void}) {
 const done=path.state==='Completado';
 const locked=path.state==='Bloqueado';
 const waiting=!done&&!locked&&!!path.waitingFor;
 const tone=done?'done':locked?'locked':waiting?'waiting':'available';
 const reasons=[...new Set(path.blockingReasons?.length?path.blockingReasons:path.requirements.filter(r=>!r.satisfied).map(r=>r.label))];
 const state=done?'Completado':locked?'Bloqueado':waiting?'En espera':path.state==='En curso'?'En curso':'Disponible';
 return <article className={'flow-node flow-node-'+tone+(current?' flow-node-current':'')} data-process={path.id}>
  <button type="button" className="flow-node-button" disabled={locked} onClick={()=>onSelect(path.id)} aria-label={`${done?'Consultar':locked?'Etapa bloqueada:':'Abrir'} ${path.label}`} aria-current={current?'step':undefined}>
   <div className="flow-node-meta"><span className="flow-node-number">{String(number).padStart(2,'0')}</span><span className="flow-node-state"><RrppIcon nombre={done?'check':locked?'candado':waiting?'actividad':'rapido'} className="h-3.5 w-3.5"/>{state}</span></div>
   <h3>{path.label}</h3>
   <p className="flow-node-step">{done?'Etapa completada':progressFor(path).label}</p>
   {path.assignee&&<p className="flow-node-person"><RrppIcon nombre="persona" className="h-3.5 w-3.5"/>{path.assignee}</p>}
   <div className="flow-node-action"><span>{current?'Estás aquí':done?'Ver lo realizado':locked?'Completa los requisitos':waiting?'Ver seguimiento':supervise?'Consultar etapa':'Abrir etapa'}</span>{!locked&&<RrppIcon nombre="flecha" className="h-4 w-4"/>}</div>
  </button>
  {locked&&<div className="flow-node-requirements"><span><RrppIcon nombre="candado" className="h-3.5 w-3.5"/>Para habilitar esta etapa</span><ul>{(reasons.length?reasons:['Completar los requisitos pendientes de este proceso']).map(reason=><li key={reason}>{reason}</li>)}</ul></div>}
 </article>;
}

export function ProjectProcessMap({guide,onSelect,children}:{guide:ProjectGuide;onSelect:(id:string)=>void;children:ReactNode}) {
 const stages=processMapStages(guide.paths);
 const paths=stages.flatMap(stage=>stage.paths);
 const completed=paths.filter(p=>p.state==='Completado').length;
 const deliveryIndex=stages.findIndex(g=>g.paths.some(p=>DELIVERY_PROCESSES.has(p.id)));
 const convergence=<div className={'flow-convergence'+(guide.finalPackage.prepared?' flow-convergence-done':!guide.finalPackage.canPrepare?' flow-convergence-locked':'')}><span className="flow-convergence-dot"><RrppIcon nombre={guide.finalPackage.prepared?'check':guide.finalPackage.canPrepare?'capas':'candado'} className="h-4 w-4"/></span>{children}</div>;
 let number=0;
 return <section className="process-map" aria-label="Procesos del proyecto">
  <header className="flow-heading"><div><p className="pg-eyebrow">Tu recorrido editorial</p><h2>Un paso más cerca de tu libro</h2><p>Sigue la línea hacia abajo. Cada etapa muestra lo que hiciste y lo que necesitas para continuar.</p></div><span className="flow-count"><strong>{completed}<span> / {paths.length}</span></strong>etapas completadas</span></header>
  <ul className="flow-legend" aria-label="Leyenda del recorrido"><li><i className="flow-key-done"/>Completado</li><li><i className="flow-key-available"/>Disponible</li><li><RrppIcon nombre="actividad" className="h-3.5 w-3.5"/>En espera</li><li><RrppIcon nombre="candado" className="h-3.5 w-3.5"/>Bloqueado</li></ul>
  {stages.length===0&&<p className="flow-empty">Este proyecto todavía no tiene procesos editoriales disponibles.</p>}
  <div className="flow-stages">{stages.map((stage,index)=>{
   const previous=stages[index-1];
   const previousDone=index===deliveryIndex?guide.finalPackage.prepared:!!previous&&previous.paths.every(p=>p.state==='Completado');
   const allDone=stage.paths.every(p=>p.state==='Completado');
   return <Fragment key={stage.label}>{index===deliveryIndex&&convergence}<section className={'flow-stage'+(stage.paths.length>1?' flow-stage-branched':'')+(previousDone?' flow-stage-connected':'')} style={{'--flow-columns':stage.paths.length} as CSSProperties} aria-label={stage.label}>
    <div className="flow-stage-heading"><span>{stage.label}</span>{stage.paths.length>1&&<small><RrppIcon nombre="capas" className="h-3 w-3"/>Caminos en paralelo</small>}</div>
    {(index>0||stage.paths.length>1)&&<BranchLines paths={stage.paths} incoming connected={previousDone}/>}
    <div className="flow-stage-cards">{stage.paths.map(path=><ProcessNode key={path.id} path={path} number={++number} current={path.id===guide.currentPath} supervise={guide.mode==='supervise'} onSelect={onSelect}/>)}</div>
    <BranchLines paths={stage.paths} incoming={false} connected={allDone}/>
   </section></Fragment>;
  })}</div>
  {deliveryIndex<0&&convergence}
 </section>;
}
