import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import type {CrudoManuscriptProgress} from '../../../shared/crudoManuscript';
import {EDITORIAL_SLOTS,PRELIMINARY_SLOTS} from '../../../shared/editorialAssets';
import {useMe} from '../auth/useAuth';
import {authorGet,authorPost} from './authorPortalApi';
import {AuthorSourceForm} from './AuthorCrudoChapters';
import {EditorialFileSourceField,editorialSourcePayload,emptyFileSource} from '../lib/EditorialFileSourceField';
import {readEditorialFile} from '../lib/editorialFiles';

function ManuscriptSourceForm({projectId,disabled,onSaved}:{projectId:string;disabled:boolean;onSaved:()=>Promise<void>}){
 const [source,setSource]=useState(emptyFileSource),[preliminaries,setPreliminaries]=useState(''),[requestKey]=useState(()=>crypto.randomUUID()),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <form className="ap-form" onSubmit={async e=>{e.preventDefault();if(disabled||busy||!preliminaries)return;setBusy(true);setError('');try{
  const attachment=await editorialSourcePayload(source,readEditorialFile);
  await authorPost('/projects/'+projectId+'/raw-manuscript',{...attachment,requestKey,preliminariesIncluded:preliminaries==='included'});await onSaved();
 }catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>
  <EditorialFileSourceField label="Tu tripa completa sin editar" value={source} onChange={setSource} accept=".doc,.docx,.pdf" disabled={disabled||busy}/>
  <label className="ap-field">¿Los preliminares ya están dentro de esta tripa?<select required disabled={disabled||busy} value={preliminaries} onChange={e=>setPreliminaries(e.target.value)}><option value="">Selecciona una opción</option><option value="included">Sí, ya incluye todos mis preliminares</option><option value="separate">No, entregaré los preliminares por separado</option></select></label>
  {error&&<p role="alert">{error}</p>}<button className="ap-primary" disabled={disabled||busy||!preliminaries}>{busy?'Entregando…':'Entregar mi tripa completa'}</button>
 </form>;
}
export function AuthorCrudoManuscriptContent({projectId,data:d,onSaved}:{projectId:string;data:CrudoManuscriptProgress;onSaved:()=>Promise<void>}){
 const status=d.review?.status==='approved'?'Aprobaste la tripa editada. El siguiente paso es elegir el título.':d.review?.status==='pending'?'Tienes una versión editada que revisar. Puedes aprobarla o devolver el archivo con comentarios.':d.review?.status==='changes_requested'?'El Editor está aplicando los comentarios de tu archivo y te enviará una nueva versión.':d.source?d.preliminariesComplete?'El Editor recibió tu tripa y sus preliminares para preparar la versión editada.':'El Editor recibió tu tripa. Faltan los preliminares para completar la edición.':'Entrega tu tripa completa al Editor para comenzar.';
 return <section className="ap-card ap-stack" aria-label="Tu tripa completa y preliminares"><span className="ap-eyebrow">CRUDO TRIPA</span><h2>Tu libro completo, listo para editar</h2><p>Entrega la tripa completa. Si ya contiene tus preliminares, basta con ese archivo; si no, podrás entregarlos por separado.</p><p role="status">{status}</p>
  {d.blockedReason&&<p role="alert">{d.blockedReason}</p>}
  {d.canSubmit&&<ManuscriptSourceForm projectId={projectId} disabled={false} onSaved={onSaved}/>}
  {d.source&&!d.source.omitUpload&&<a href={'/api/autor/projects/'+projectId+'/raw-manuscript/content'} target="_blank" rel="noreferrer">Abrir tu tripa original entregada ↗</a>}
  {d.source?.preliminariesIncluded&&<p>Confirmaste que los preliminares ya están incluidos en tu tripa. No necesitas entregarlos de nuevo.</p>}
  {d.source&&!d.source.preliminariesIncluded&&<><h3>Tus preliminares por separado</h3>{PRELIMINARY_SLOTS.map(slot=>{const versions=d.preliminaries.filter(a=>a.slot===slot),latest=versions[0];return <article className="ap-stack" key={slot}><h3>{EDITORIAL_SLOTS[slot].label}</h3>{latest&&<a href={latest.url} target="_blank" rel="noreferrer">Entregado · {latest.name}</a>}{d.canSubmitPreliminaries&&<AuthorSourceForm key={slot+'-'+versions.length} projectId={projectId} slot={slot} disabled={false} onSaved={onSaved}/>}</article>;})}</>}
  {d.review?.status==='pending'&&<Link className="ap-primary" to={'/autor/aprobaciones/'+d.review.id}>Revisar la tripa editada</Link>}
  {d.selectedTitle&&<p>Título aprobado: <strong>{d.selectedTitle}</strong></p>}
  <p>El Editor te devolverá la tripa editada. Apruébala o envía el archivo con tus comentarios; el ciclo se repite hasta que la apruebes. Después recibirás propuestas de título para elegir uno o pedir otra tanda.</p>
 </section>;
}
export function AuthorCrudoManuscript({projectId}:{projectId:string}){
 const cache=useQueryClient(),{data:user}=useMe();
 const query=useQuery({queryKey:['author-portal',user?.id,'raw-manuscript',projectId],queryFn:()=>authorGet<CrudoManuscriptProgress>('/projects/'+projectId+'/raw-manuscript'),refetchInterval:15000});
 const onSaved=async()=>{await cache.invalidateQueries({queryKey:['author-portal']});};
 if(query.isPending)return <p role="status">Consultando tu entrega de la tripa…</p>;
 if(query.isError)return <section className="ap-card"><p role="alert">{query.error.message}</p><button className="ap-secondary" onClick={()=>query.refetch()}>Volver a intentar</button></section>;
 return <AuthorCrudoManuscriptContent projectId={projectId} data={query.data} onSaved={onSaved}/>;
}
