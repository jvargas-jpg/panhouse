import { Link } from 'react-router-dom';
import type { AuthorJourney as Journey, AuthorJourneyPhase } from '../../../shared/authorJourney';
import './authorJourney.css';
import { AuthorJourneyExpandButton, JourneyGraph } from './AuthorJourneyGraph';
function PhaseProgress({phase}:{phase:AuthorJourneyPhase}){
 const percent=phase.totalSteps?Math.round(phase.completedSteps/phase.totalSteps*100):0;
 return <div className="aj-phase-progress"><span>{phase.completedSteps} de {phase.totalSteps} pasos completados</span><div className="aj-track" role="progressbar" aria-label={'Avance · '+phase.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{width:percent+'%'}}/></div></div>;
}
export function AuthorJourneySnapshot({journey,projectId}:{journey:Journey;projectId:string}){
 const phase=journey.phases.find(p=>p.id===journey.currentPhase);
 return <section className="aj-snapshot" aria-label="Ahora en tu libro"><div><span className="aj-kicker">AHORA EN TU LIBRO</span><h2>{journey.headline}</h2>{journey.detail.trim()&&journey.detail.trim()!==journey.headline.trim()&&<p>{journey.detail}</p>}{journey.responsible&&<span className="aj-owner">Siguiente paso · {journey.responsible}</span>}</div><div className="aj-snapshot-progress">{phase&&<><strong>{phase.label}</strong><PhaseProgress phase={phase}/></>}<AuthorJourneyExpandButton journey={journey}/><Link to={'/autor/proyectos/'+projectId+'#recorrido'}>Ver el recorrido completo →</Link></div></section>;
}
export function AuthorJourneyTimeline({journey}:{journey:Journey}){
 return <section className="aj-timeline aj-timeline-map" id="recorrido" aria-labelledby="aj-heading"><header><span className="aj-kicker">EL RECORRIDO DE TU LIBRO</span><h2 id="aj-heading">Cada paso cuenta</h2></header><JourneyGraph journey={journey}/></section>;
}
