import type { GuidePath } from '../../../shared/projectGuide';
import type { EditorialTracking } from '../../../shared/editorialAssets';
import './editorialInteraction.css';

type Interaction = Pick<EditorialTracking, 'editorName' | 'authorName' | 'editorStatus' | 'authorStatus' | 'complete'>;

// La vista inicial usa los mismos hechos que la guía, incluso sin entregas nuevas.
export function initialEditorialInteraction(path: GuidePath, authorName: string): Interaction {
 const base = { editorName: path.assignee ?? 'Editor por asignar', authorName, complete: path.state === 'Completado' };
 if (base.complete) return { ...base, editorStatus: 'Edición completada', authorStatus: 'Edición completada' };
 if (!path.requirements.some(r => r.id === 'editor' && r.satisfied) && !path.assignee)
  return { ...base, editorStatus: 'Esperando asignación de Editor', authorStatus: 'Esperando al Editor' };
 if (path.action?.kind === 'chapter_author')
  return { ...base, editorStatus: `Capítulo ${path.action.chapter} entregado`, authorStatus: `Esperando el envío del capítulo ${path.action.chapter}` };
 if (path.waitingFor === 'Autor') {
  const chapter = path.currentStep.match(/Capítulo\s+\d+/i)?.[0];
  return { ...base, editorStatus: 'Esperando la respuesta del Autor', authorStatus: 'Revisando la entrega editorial' + (chapter ? ' · ' + chapter : '') };
 }
 if (path.waitingFor === 'Editor')
  return { ...base, editorStatus: path.currentStep === 'Inicio de edición' ? 'Preparando el inicio de edición' : path.currentStep, authorStatus: 'Esperando la entrega del Editor' };
 return { ...base, editorStatus: path.currentStep, authorStatus: 'Esperando el siguiente paso de edición' };
}

function Silhouette({ editor }: { editor: boolean }) {
 return <svg viewBox="0 0 112 120" aria-hidden="true" focusable="false">
  <circle cx="56" cy="33" r="21" fill="currentColor"/>
  <path d="M16 112V94a40 40 0 0 1 80 0v18Z" fill="currentColor"/>
  {editor ? <g fill="none" stroke="var(--ph-bg)" strokeWidth="3"><rect x="37" y="28" width="16" height="12" rx="4"/><rect x="59" y="28" width="16" height="12" rx="4"/><path d="M53 32h6M48 69l8 11 8-11m-8 11v24"/></g>
   : <path d="m38 72 18 15 18-15M56 87v17" fill="none" stroke="var(--ph-bg)" strokeWidth="3"/>}
 </svg>;
}

export function EditorialInteraction({ interaction: t, handoff = false }: { interaction: Interaction; handoff?: boolean }) {
 const working = (status: string) => /preparando|creando|editando|aplicando|registrando|realizando trabajo/i.test(status);
 const reviewing = /revisando|eligiendo/i.test(t.authorStatus);
 const editorActive = !t.complete && working(t.editorStatus);
 const authorActive = !t.complete && (reviewing || working(t.authorStatus));
 const feedback = /feedback|corregid|nuevas propuestas/i.test(t.editorStatus + ' ' + t.authorStatus) && editorActive;
 const direction = (authorActive && !reviewing) || feedback ? 'to-editor' : 'to-author';
 const moving = editorActive || authorActive;
 const label = t.complete ? 'Edición completada' : handoff ? 'Envío al Autor pendiente' : reviewing ? 'Revisión del Autor' : feedback ? 'Ajustes del Editor' : editorActive ? 'Preparando entrega' : authorActive ? 'Preparando material' : 'En espera';
 return <section className={'editorial-interaction ' + (t.complete ? 'is-complete' : direction)} aria-label="Interacción entre Editor y Autor" aria-live="polite">
  {[{ role: 'Editor', name: t.editorName, status: t.editorStatus, active: editorActive }, { role: 'Autor', name: t.authorName, status: t.authorStatus, active: authorActive }].map((p, i) => <article key={p.role} className={'editorial-actor editorial-actor-' + i + (p.active ? ' is-active' : '')}>
   <div className="editorial-silhouette"><Silhouette editor={i === 0}/><span className="editorial-actor-indicator" aria-hidden="true">{t.complete ? '✓' : p.active ? '•••' : '◷'}</span></div>
   <span className="editorial-actor-role">{p.role}</span><h3>{p.name}</h3><p>{p.status}</p>
  </article>)}
  <div className={'editorial-exchange' + (moving ? ' is-moving' : '')}>
   <div className="editorial-exchange-track" aria-hidden="true"><span className="editorial-exchange-line"/><span className="editorial-exchange-document"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{t.complete ? <path d="m5 12 4 4L19 6"/> : moving || handoff ? <><path d="M6 3h8l4 4v14H6ZM14 3v5h4M9 12h6M9 16h4"/></> : <><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></>}</svg></span></div>
   <span className="editorial-exchange-label">{label}</span>
  </div>
 </section>;
}
