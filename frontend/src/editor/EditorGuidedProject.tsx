import { useEffect,useState, type FormEvent } from 'react';
import type { EditorialReviewGuide, EditorialReviewKind, EditorialReviewVersion } from '../../../shared/editorialReview';
import { readEditorialFile } from '../lib/editorialFiles';
import { submitEditorReview } from './editorApi';
import { EdicionExtraccionWizard } from './EditorMiTrabajo';
import { GuideStepLayout, type GuideJourneyStep } from '../proyectos/GuideStepLayout';
import { EDITOR_GUIDE_STAGES, editorGuideContext } from './editorGuidePresentation';
import './editorGuide.css';
import {EditorialAssetsPanel,KIT_SLOTS} from './EditorialAssetsPanel';
import {EDITORIAL_SLOTS,PRELIMINARY_SLOTS} from '../../../shared/editorialAssets';
import {apiFetch} from '../lib/api';
import {EditorialFileSourceField,editorialSourcePayload,emptyFileSource} from '../lib/EditorialFileSourceField';

const statusLabel=(review:EditorialReviewVersion|null)=>!review?'Por enviar':({pending:'Esperando al Autor',approved:'Aprobado por el Autor',changes_requested:'Feedback por aplicar',cancelled:'Solicitud retirada'}[review.status]);
export function TitleProposalFields({titles,onChange,disabled=false}:{titles:string[];onChange:(titles:string[])=>void;disabled?:boolean}){
  return <fieldset className="mw-title-fields" disabled={disabled}><legend>Posibles títulos</legend><p>El Autor podrá elegir uno o pedir nuevas propuestas después de aprobar la tripa.</p>{titles.map((title,index)=><div className="mw-title-row" key={index}><label>Propuesta {index+1}<input required minLength={2} maxLength={200} value={title} onChange={e=>onChange(titles.map((t,i)=>i===index?e.target.value:t))}/></label>{titles.length>1&&<button type="button" className="eo-text-button" aria-label={'Eliminar propuesta '+(index+1)} onClick={()=>onChange(titles.filter((_,i)=>i!==index))}>Eliminar</button>}</div>)}<button type="button" className="ec-secondary" disabled={titles.length>=5} onClick={()=>onChange([...titles,''])}>Añadir otro título</button></fieldset>;
}
export function ReviewStatus({review}:{review:EditorialReviewVersion|null}){
  if(!review)return null;
  return <div className={'mw-review-status mw-review-'+review.status} role="status"><strong>{statusLabel(review)} · v{review.metadata.version}</strong>{review.metadata.omitUpload&&<p>Archivo omitido en desarrollo.</p>}{review.response?.omitUpload&&<p>Archivo con comentarios omitido en desarrollo.</p>}{review.status==='pending'&&<p>El Autor recibió esta versión en su dashboard. Te notificaremos cuando responda.</p>}{review.status==='approved'&&<p>Esta versión quedó aprobada y se conserva en el historial.</p>}{review.feedback&&<blockquote>{review.feedback}</blockquote>}{review.response?.feedbackFile&&<a className="ec-primary" href={review.response.feedbackFile.url} target="_blank" rel="noreferrer">Descargar {review.metadata.kind==='chapter'?`capítulo ${review.metadata.chapterNumber}`:'tripa'} con feedback ↗</a>}{review.file&&<a className="ec-secondary" href={review.file.url} target="_blank" rel="noreferrer">Abrir versión enviada ↗</a>}</div>;
}
function ReviewHistory({items}:{items:EditorialReviewVersion[]}){
  if(!items.length)return null;
  return <details className="mw-review-history"><summary>Historial de versiones ({items.length})</summary><ol>{items.map(r=><li key={r.id}><strong>v{r.metadata.version} · {statusLabel(r)}</strong><small>{new Date(r.requestedAt).toLocaleString('es-VE',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Caracas'})}</small>{r.file&&<a href={r.file.url} target="_blank" rel="noreferrer">Descargar versión</a>}{r.response?.feedbackFile&&<a href={r.response.feedbackFile.url} target="_blank" rel="noreferrer">Descargar feedback</a>}{r.feedback&&<p>{r.feedback}</p>}{r.response?.selectedTitle&&<p>Título elegido: {r.response.selectedTitle}</p>}</li>)}</ol></details>;
}
function ReviewUploadForm({guide,kind,number,previous,onDone}:{guide:EditorialReviewGuide;kind:EditorialReviewKind;number?:number;previous:EditorialReviewVersion|null;onDone:()=>Promise<void>}){
  const [source,setSource]=useState(emptyFileSource),[titles,setTitles]=useState(previous?.metadata.proposedTitles??['']),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [requestKey]=useState(()=>crypto.randomUUID());
  async function submit(e:FormEvent){
    e.preventDefault();if(busy)return;setBusy(true);setError('');
    try{
      const attachment=kind==='titles'?{}:await editorialSourcePayload(source,readEditorialFile);
      await submitEditorReview(guide.projectId,{kind,chapterNumber:number,expectedVersion:previous?.metadata.version??0,requestKey,
        ...attachment,...(kind==='titles'?{proposedTitles:titles.map(t=>t.trim())}:{}),...(kind==='manuscript'?{chaptersConfirmed:confirmed}:{})});
      await onDone();
    }catch(e){setError(e instanceof Error?e.message:'No se pudo enviar la revisión.');}finally{setBusy(false);}
  }
  const next=(previous?.metadata.version??0)+1;
  return <form className="ep-form mw-review-form" onSubmit={submit}><fieldset disabled={busy||!!guide.blockedReason||!guide.authorHasAccount}>
    <legend>{kind==='titles'?'Enviar nuevas propuestas':`Subir ${kind==='chapter'?`Capítulo ${number}`:'tripa completa'} · v${next}`}</legend>
    {previous?.status==='changes_requested'&&<p>Aplica los comentarios y envía una nueva versión. La anterior y su feedback se conservan.</p>}
    {kind!=='titles'&&<><EditorialFileSourceField label="Documento Word o PDF" value={source} onChange={setSource} accept=".doc,.docx,.pdf"/><small>Hasta 20 MB · {kind==='chapter'?`Se guardará como Capítulo ${number} v${next} en Edición.`:`Tripa completa v${next}: revisión interna hasta la aprobación del Autor.`}</small></>}
    {kind==='titles'&&<TitleProposalFields titles={titles} onChange={setTitles}/>}
    {kind==='manuscript'&&<><p>{guide.mode==='crudo_manuscript'?'Edita la tripa entregada por el Autor e incluye sus preliminares. Si solicita cambios, descarga su archivo con comentarios y envía la siguiente versión.':'Incluye los preliminares y todos los capítulos. Los borradores y comentarios quedan dentro del sistema; solo la tripa aprobada se guarda en Drive.'}</p><label className="mw-check-label"><input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{guide.mode==='crudo_manuscript'?'Confirmo que esta versión editada contiene la tripa y todos los preliminares del Autor.':'Confirmo que esta tripa incluye todos los capítulos aprobados y los preliminares del libro.'}</label></>}
    {error&&<p role="alert" className="eo-error">{error}</p>}<button className="ec-primary" disabled={busy}>{busy?'Guardando y enviando…':kind==='titles'?'Enviar títulos al Autor':`Guardar v${next} y enviar al Autor`}</button>
  </fieldset></form>;
}
export function EditorGuidedProject({guide:g,onBack,onRefetch}:{guide:EditorialReviewGuide;onBack:()=>void;onRefetch:()=>Promise<void>}){
  const [setupError,setSetupError]=useState('');
  useEffect(()=>{let active=true;void apiFetch('/editores/proyectos/'+g.projectId+'/preparar-edicion',{method:'POST'}).catch(e=>{if(active)setSetupError(e instanceof Error?e.message:'No se pudo preparar la carpeta de estructura.');});return()=>{active=false;};},[g.projectId]);
  // Refreshing saved data updates progress, but only the Editor advances the screen.
  const [chosenStep,setStep]=useState<string>(g.currentStep),[chapter,setChapter]=useState<number|null>(null),[extra,setExtra]=useState('');
  const [audioContinuing,setAudioContinuing]=useState(false),[audioError,setAudioError]=useState('');
  async function continueAudio(){
    if(audioContinuing)return;setAudioContinuing(true);setAudioError('');
    try{await apiFetch('/editores/proyectos/'+g.projectId+'/audiocapitulos/continuar',{method:'POST',body:'{}'});await onRefetch();setStep('manuscript');}
    catch(e){setAudioError(e instanceof Error?e.message:'No se pudo continuar. Inténtalo de nuevo.');}
    finally{setAudioContinuing(false);}
  }
  const step=chosenStep as EditorialReviewGuide['currentStep'];
  const numbers=g.chapters.map(c=>c.number),activeNumber=chapter??g.chapters.find(c=>c.latest?.status==='changes_requested'||!c.latest)?.number??numbers[0]??1;
  const current=g.chapters.find(c=>c.number===activeNumber);
  const crudo=g.mode==='crudo_chapter';
  const tripa=g.mode==='crudo_manuscript';
  const allApproved=g.chapters.length>0&&g.chapters.every(c=>c.latest?.status==='approved')&&(!crudo||g.scopeConfirmed===true);
  const interviewsComplete=!!g.extraction?.sesiones.length&&g.extraction.sesiones.every(s=>s.realizada&&s.videoUrl&&s.notasGeminiUrl)&&(!g.extraction.sesiones.some(s=>s.tipo==='estructura')||!!g.assets?.some(a=>a.slot==='structure_proposal'));
  const steps:GuideJourneyStep[]=tripa?[{id:'manuscript',label:'Tripa · Edición y aprobación',complete:g.manuscript?.status==='approved'},{id:'titles',label:'Título del libro',complete:g.titles?.status==='approved',disabled:g.manuscript?.status!=='approved'}]:[...(g.extraction||g.currentStep==='interviews'?[{id:'interviews',label:'Entrevistas',complete:interviewsComplete}]:[]),{id:'chapters',label:'Capítulos',complete:allApproved},{id:'kit',label:'Kit editorial',complete:!!g.kitComplete,disabled:g.currentStep==='interviews'},{id:'audio',label:'Audiocapítulos · opcional',complete:!!g.audioStepContinuedAt,disabled:!g.chapters.some(c=>c.latest?.status==='approved')},{id:'manuscript',label:'Tripa completa',complete:g.manuscript?.status==='approved',disabled:!allApproved||!g.kitComplete||!g.audioStepContinuedAt&&!g.manuscript},{id:'titles',label:'Título del libro',complete:g.titles?.status==='approved',disabled:g.manuscript?.status!=='approved'}];
  const activeStep=step==='complete'?steps.length-1:Math.max(0,steps.findIndex(s=>s.id===step));
  return <section className="editor-guided-project" aria-label="Guía de edición del proyecto">
   <GuideStepLayout stage={tripa&&step==='manuscript'?{...EDITOR_GUIDE_STAGES.manuscript,description:'Recibe la tripa completa del Autor y sus preliminares, incluidos o por separado. Envía la versión editada para su aprobación.',tip:'El Autor aprueba la versión editada o devuelve el archivo con comentarios. Repite la revisión hasta su aprobación; después envía las propuestas de título.'}:EDITOR_GUIDE_STAGES[step]} context={editorGuideContext(g,step,activeNumber)} onBack={onBack} backLabel="Volver a Mi trabajo" steps={steps} current={activeStep} onSelectStep={index=>setStep(steps[index].id!)} stepsAriaLabel="Pasos de edición">
    <header className="editor-guide-project"><span className="pg-eyebrow">GUÍA DE EDICIÓN</span><h1>{g.title}</h1><p>{g.authors}</p></header>
    {setupError&&<p role="alert">{setupError}</p>}
    {g.blockedReason&&<p className="eo-error" role="alert">{g.blockedReason}</p>}{!g.authorHasAccount&&<p className="eo-notice">El Autor necesita una cuenta activa. Solicita al Especialista que lo invite para poder enviarle los capítulos.</p>}
    {step==='interviews'&&(g.extraction?.sesiones.length?<EdicionExtraccionWizard projectId={g.projectId} extraction={g.extraction} onRefetch={()=>{void onRefetch();}} structureProposalComplete={!!g.assets?.some(a=>a.slot==='structure_proposal')} structureProposal={<EditorialAssetsPanel guide={g} slots={['structure_proposal']} onDone={onRefetch}/>} onContinue={()=>setStep('chapters')}/>:<div className="mw-wizard-card"><h2>Esperando el cronograma de entrevistas</h2><p>El Especialista debe programar las sesiones de extracción antes de comenzar. Cuando estén listas, aparecerán aquí.</p></div>)}
    {step==='kit'&&(crudo?<><article className="mw-wizard-card"><h2>Preliminares del Autor</h2><p>El Autor entrega sus preliminares después de enviar todos los capítulos. Descárgalos y únelos a los capítulos aprobados para preparar la tripa completa.</p>{PRELIMINARY_SLOTS.map(slot=>{const file=g.assets?.find(a=>a.slot===slot);return <p key={slot}>{EDITORIAL_SLOTS[slot].label} · {file?<a href={file.url} target="_blank" rel="noreferrer">Descargar {file.name}</a>:'Esperando entrega del Autor'}</p>;})}</article><EditorialAssetsPanel guide={g} slots={['synopsis','summary']} onDone={onRefetch} onContinue={()=>setStep('audio')}/></>:<EditorialAssetsPanel guide={g} slots={KIT_SLOTS} directory onDone={onRefetch} onContinue={()=>setStep('audio')}/>)}
    {step==='audio'&&<><EditorialAssetsPanel guide={g} slots={['audio']} onDone={onRefetch} onContinue={()=>{void continueAudio();}} continuing={audioContinuing}/>{audioError&&<p role="alert" className="eo-error">{audioError}</p>}</>}
    {step==='chapters'&&<>
      <div className="mw-wizard-card"><span className="ap-eyebrow">UN CAPÍTULO, UNA REVISIÓN A LA VEZ</span><h2>Capítulos para revisar con el Autor</h2><p>{crudo?'El Autor entrega cada capítulo crudo desde su portal. Descarga el original, edítalo y envía tu versión para que el Autor la apruebe o solicite cambios.':'Sube cada capítulo. Cuando el Autor devuelva sus comentarios, descarga su archivo y envía la siguiente versión hasta que lo apruebe.'}</p>
        <nav className="mw-chapter-grid" aria-label="Capítulos del proyecto">{g.chapters.map(c=><button type="button" key={c.number} aria-pressed={activeNumber===c.number} onClick={()=>setChapter(c.number)}><strong>Capítulo {c.number}</strong><small>{crudo&&!c.source?'Esperando entrega del Autor':statusLabel(c.latest)}{c.latest?` · v${c.latest.metadata.version}`:''}</small></button>)}</nav>
        {!crudo&&!g.manuscript&&<form className="mw-add-chapter" onSubmit={e=>{e.preventDefault();setChapter(Number(extra));setExtra('');}}><label>Añadir otro capítulo<input aria-label="Número del nuevo capítulo" type="number" min={1} max={200} required value={extra} onChange={e=>setExtra(e.target.value)}/></label><button className="ec-secondary">Abrir capítulo</button></form>}
      </div>
      <article className="mw-wizard-card mw-chapter-focus"><h2>Capítulo {activeNumber}</h2><ReviewStatus review={current?.latest??null}/>
        {crudo&&(current?.source?<p>{current.source.omitUpload?'Crudo del Autor registrado sin archivo en desarrollo.':<a className="ec-secondary" href={'/api/editores/proyectos/'+g.projectId+'/crudos/'+activeNumber} target="_blank" rel="noreferrer">Descargar crudo del Autor · Capítulo {activeNumber}</a>}</p>:<p>Esperando que el Autor entregue el capítulo {activeNumber}. Podrás editarlo y enviarlo para aprobación cuando lo recibas.</p>)}
        {(!crudo||current?.source)&&(!current?.latest||['changes_requested','cancelled'].includes(current.latest.status))&&!g.manuscript&&g.currentStep!=='interviews'&&<ReviewUploadForm key={`chapter-${activeNumber}-${current?.latest?.id??'new'}`} guide={g} kind="chapter" number={activeNumber} previous={current?.latest??null} onDone={onRefetch}/>}
        <ReviewHistory items={current?.history??[]}/>
      </article>
      {crudo&&!g.scopeConfirmed&&g.chapters.length>0&&g.chapters.every(c=>c.latest?.status==='approved')&&<p>Esperando el siguiente capítulo del Autor. El Autor debe indicar cuál es su último capítulo para cerrar esta entrega.</p>}
      {allApproved&&<button className="ec-primary mw-wizard-continue" onClick={()=>setStep(g.kitComplete?'audio':'kit')}>Todos los capítulos están aprobados · Continuar →</button>}
    </>}
    {step==='manuscript'&&<article className="mw-wizard-card"><span className="ap-eyebrow">EL LIBRO COMPLETO</span><h2>Tripa completa</h2><p>{tripa?'Descarga la tripa que entregó el Autor, edítala y devuélvela para su aprobación.':'Reúne los preliminares y los capítulos aprobados en un solo archivo.'}</p>
      {tripa&&(g.rawManuscript?<><p>{g.rawManuscript.omitUpload?'Tripa del Autor registrada sin archivo en desarrollo.':<a className="ec-secondary" href={'/api/editores/proyectos/'+g.projectId+'/tripa-original'} target="_blank" rel="noreferrer">Descargar tripa original del Autor</a>}</p>{g.rawManuscript.preliminariesIncluded?<p>El Autor confirmó que todos los preliminares están incluidos en esta tripa.</p>:<div><h3>Preliminares entregados por el Autor</h3>{PRELIMINARY_SLOTS.map(slot=>{const asset=g.assets?.find(a=>a.slot===slot);return <p key={slot}>{EDITORIAL_SLOTS[slot].label} · {asset?<a href={asset.url} target="_blank" rel="noreferrer">Descargar {asset.name}</a>:'Esperando entrega del Autor'}</p>;})}</div>}</>:<p>Esperando la tripa completa del Autor. Podrás enviar tu edición cuando recibas su original y los preliminares.</p>)}
      <ReviewStatus review={g.manuscript}/>
      {(tripa?!!g.rawManuscript&&g.preliminariesComplete:allApproved&&g.kitComplete)&&(!g.manuscript||['changes_requested','cancelled'].includes(g.manuscript.status))&&<ReviewUploadForm key={g.manuscript?.id??'manuscript-new'} guide={g} kind="manuscript" previous={g.manuscript} onDone={onRefetch}/>}
      {g.manuscript?.metadata.proposedTitles&&<div className="mw-title-preview"><h3>Títulos enviados con esta versión</h3><ol>{g.manuscript.metadata.proposedTitles.map(t=><li key={t}>{t}</li>)}</ol></div>}
      <ReviewHistory items={g.history.filter(r=>r.metadata.kind==='manuscript')}/>
      {g.manuscript?.status==='approved'&&<button className="ec-primary mw-wizard-continue" onClick={()=>setStep('titles')}>Continuar a la elección del título →</button>}
    </article>}
    {(step==='titles'||step==='complete')&&<article className="mw-wizard-card"><span className="ap-eyebrow">EL NOMBRE DE SU HISTORIA</span><h2>{g.titles?.status==='approved'?'Título aprobado':'Títulos propuestos al Autor'}</h2><ReviewStatus review={g.titles}/>
      {g.titles?.status==='approved'?<div className="mw-approved-title"><h3>{g.selectedTitle}</h3><p>{tripa?'El Autor aprobó la tripa editada con los preliminares y eligió el título. La edición está lista para el siguiente proceso editorial.':'El Autor aprobó todos los capítulos, la tripa completa y el título. La edición está lista para el siguiente proceso editorial.'}</p></div>:(!g.titles||['changes_requested','cancelled'].includes(g.titles.status))&&g.manuscript?.status==='approved'?<ReviewUploadForm key={g.titles?.id??'titles-new'} guide={g} kind="titles" previous={g.titles} onDone={onRefetch}/>:<ol className="mw-title-preview">{g.titles?.metadata.proposedTitles?.map(t=><li key={t}>{t}</li>)}</ol>}
      <ReviewHistory items={g.history.filter(r=>r.metadata.kind==='titles')}/>
    </article>}
   </GuideStepLayout>
  </section>;
}
