import { useId, useState, type CSSProperties } from 'react';
import { Dialog } from '../design-system/Dialog';
import type { AuthorJourney } from '../../../shared/authorJourney';
import { authorJourneyMap } from './authorJourneyMap';
import './authorJourneyMap.css';
const states={completed:'Completado',active:'En curso',waiting:'En espera',pending:'Pendiente',blocked:'Espera pasos previos'};
export function JourneyGraph({journey}:{journey:AuthorJourney}){
 const map=authorJourneyMap(journey),prefix=useId(),[hovered,setHovered]=useState<string|null>(null),[selected,setSelected]=useState<string|null>(null);
 const open=hovered??selected;
 return <div className="aj-map" onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setSelected(null);setHovered(null);(e.target as HTMLElement).blur();}}} onPointerDown={e=>{if(!(e.target as HTMLElement).closest('.aj-map-node')){setSelected(null);setHovered(null);}}}>
  <div className="aj-map-key"><span><i className="completed"/>Completado</span><span><i className="active"/>En curso / espera</span><span><i/>Pendiente</span>{journey.paused&&<b>En pausa</b>}</div>
  <p className="aj-map-hint">Señala o toca un punto para saber qué pasa ahí.</p>
  <div className="aj-map-canvas" style={{height:map.height}}>
   <svg viewBox={`0 0 600 ${map.height}`} preserveAspectRatio="none" aria-hidden="true" className="aj-map-lines">{map.edges.map(edge=>{
    const from=map.nodes.find(n=>n.id===edge.from)!,to=map.nodes.find(n=>n.id===edge.to)!;
    const middle=(from.y+to.y)/2,d=`M ${from.x} ${from.y+8} C ${from.x} ${middle}, ${to.x} ${middle}, ${to.x} ${to.y-8}`;
    const state=from.state==='completed'&&to.state==='completed'?'completed':from.state==='completed'&&['active','waiting'].includes(to.state)?'active':'pending';
    return <path key={edge.from+':'+edge.to} d={d} className={state} data-from={edge.from} data-to={edge.to} vectorEffect="non-scaling-stroke"/>;
   })}</svg>
   {map.nodes.map(node=>{
    const showing=open===node.id,tipId=prefix+'-'+node.id,completed=node.steps.filter(s=>s.state==='completed').length;
    return <div key={node.id} className={'aj-map-node '+node.state+(showing?' is-open':'')+(node.x<300?' on-left':node.x>300?' on-right':'')+(node.y<150?' tip-below':'')} style={{left:node.x/6+'%',top:node.y} as CSSProperties} onPointerEnter={e=>{if(e.pointerType==='mouse')setHovered(node.id);}} onPointerLeave={()=>setHovered(null)} onFocus={()=>setHovered(node.id)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)){setHovered(null);setSelected(null);}}}>
     <button type="button" className="aj-map-point" aria-label={node.label+' · '+states[node.state]} aria-current={node.state==='active'?'step':undefined} aria-describedby={showing?tipId:undefined} aria-expanded={showing} onClick={e=>{if(selected===node.id){setSelected(null);setHovered(null);e.currentTarget.blur();}else setSelected(node.id);}}>
      <span className="aj-map-dot" aria-hidden="true">{node.state==='completed'?'✓':''}</span><span className="aj-map-label">{node.label}</span>
     </button>
     {showing&&<div className="aj-map-tooltip" id={tipId} role="tooltip"><strong>{node.label}<span>{states[node.state]}</span></strong><p>{node.description}</p>{node.currentDetail&&node.state!=='completed'&&<p className="aj-map-now">{node.currentDetail}</p>}<small>{completed} de {node.steps.length} pasos completados{node.steps.some(s=>s.responsible)?' · '+[...new Set(node.steps.map(s=>s.responsible).filter(Boolean))].join(', '):''}</small></div>}
    </div>;
   })}
  </div>
  {!journey.scopeConfirmed&&<p className="aj-map-scope">El recorrido se completará al confirmar el alcance del libro.</p>}
 </div>;
}
export function AuthorJourneyExpandButton({journey}:{journey:AuthorJourney}){
 const [open,setOpen]=useState(false);
 return <><button type="button" className="aj-ampliar" onClick={()=>setOpen(true)} aria-haspopup="dialog">Ampliar <span aria-hidden="true">↗</span></button>{open&&<Dialog className="aj-graph-dialog" title="El recorrido de tu libro" onClose={()=>setOpen(false)}><JourneyGraph journey={journey}/></Dialog>}</>;
}
