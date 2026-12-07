import type {EditorialTracking} from '../../../shared/editorialAssets';
import './editorialTracking.css';
function Person(){return <svg viewBox="0 0 64 72" aria-hidden="true"><circle cx="32" cy="21" r="14"/><path d="M8 68V57a24 24 0 0 1 48 0v11Z"/></svg>;}
const CHAPTER_STATES:Record<string,string>={approved:'Aprobado',pending:'Autor revisando',changes_requested:'Editor aplicando feedback',draft:'Editor preparando',cancelled:'Pendiente de nueva versión'};
export function EditorialTrackingPanel({tracking:t,canContinue,busy,onContinue}:{tracking:EditorialTracking;canContinue:boolean;busy:boolean;onContinue:()=>void}){
 return <section className="editorial-tracking" aria-label="Seguimiento de Editor y Autor">
  <h2>{t.complete?'Edición completada':'El libro se construye entre los dos'}</h2>
  <div className="editorial-people" aria-live="polite">{[{role:'EDITOR',name:t.editorName,status:t.editorStatus},{role:'AUTOR',name:t.authorName,status:t.authorStatus}].map(p=><article key={p.role} className={t.complete?'is-complete':''}><div className="editorial-person"><Person/></div><span>{p.role}</span><h3>{p.name}</h3><p>{p.status}</p></article>)}</div>
  {t.chapters.length>0&&<ul className="editorial-chapter-status">{t.chapters.map(c=><li key={c.number} className={c.state==='approved'?'is-approved':''}><strong>Capítulo {c.number} · {c.version}</strong><span>{CHAPTER_STATES[c.state]??c.state}</span></li>)}</ul>}
  <p className="editorial-audio-status">Audiocapítulos opcionales registrados: {t.audioCount}</p>
  <ul className="pg-requirements">{t.requirements.map(r=><li key={r.label} className={r.satisfied?'pg-done':''}><span aria-hidden="true">{r.satisfied?'✓':'○'}</span>{r.label}</li>)}</ul>
  <div className="editorial-final-title"><label htmlFor="editorial-approved-title">{t.approvedTitle?'Título aprobado por el Autor':'A la espera del título aprobado'}</label><input id="editorial-approved-title" readOnly value={t.approvedTitle??''} placeholder="El título aparecerá aquí cuando el Autor elija uno"/><button type="button" className="pg-primary" disabled={!t.complete||!canContinue||busy} onClick={onContinue}>{busy?'Continuando…':'Continuar →'}</button></div>
 </section>;
}
