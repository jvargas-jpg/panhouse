import type { GuidePath, GuideProgress } from '../../../shared/projectGuide';
import { RrppIcon } from '../rrpp/RrppIcons';
import './projectPortfolio.css';

export function progressFor(path: GuidePath): GuideProgress {
 return path.progress??{label:path.currentStep,detail:path.waitingFor?'Esperando a '+path.waitingFor:path.instruction,tone:path.waitingFor?'waiting':path.state==='Completado'?'success':path.state==='Bloqueado'?'neutral':'info'};
}

export function ProjectProgress({progress, compact=false}:{progress:GuideProgress;compact?:boolean}) {
 return <div className={'portfolio-progress portfolio-tone-'+progress.tone+(compact?' portfolio-progress-compact':'')}>
  <span className="portfolio-progress-icon"><RrppIcon nombre={progress.tone==='success'?'check':progress.tone==='waiting'?'actividad':progress.tone==='danger'?'riesgo':'rapido'}/></span>
  <div><span className="portfolio-kicker">Estado actual</span><strong>{progress.label}</strong>{progress.detail&&<p>{progress.detail}</p>}</div>
 </div>;
}

export function ChapterProgress({path}:{path:GuidePath}) {
 if(!path.chapters?.length)return null;
 return <div className="portfolio-chapters">
  <div className="portfolio-chapters-heading"><span>Seguimiento de capítulos</span><span>{path.chapters.length} en total</span></div>
  <ul aria-label="Estado de cada capítulo">{path.chapters.map(c=><li key={c.chapter} className={'portfolio-chapter portfolio-tone-'+c.tone}>
   <span className="portfolio-chapter-number">{String(c.chapter).padStart(2,'0')}</span>
   <div><strong>{c.label}</strong><p><span className="portfolio-status-dot"/>{c.detail}</p></div>
  </li>)}</ul>
 </div>;
}
