import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import type {SelloAuthorProgress} from '../../../shared/selloSource';
import {useMe} from '../auth/useAuth';
import {authorGet,authorPost} from './authorPortalApi';
import {EditorialFileSourceField,editorialSourcePayload,emptyFileSource} from '../lib/EditorialFileSourceField';
import {readEditorialFile} from '../lib/editorialFiles';
export function AuthorSelloSourceContent({projectId,data:d,onSaved}:{projectId:string;data:SelloAuthorProgress;onSaved:()=>Promise<void>}){
 const [source,setSource]=useState(emptyFileSource),[title,setTitle]=useState(''),[subtitle,setSubtitle]=useState(''),[requestKey]=useState(()=>crypto.randomUUID()),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <section className="ap-card ap-stack" aria-label="Tripa y título para Sello Editorial"><span className="ap-eyebrow">SELLO EDITORIAL</span><h2>Entrega tu tripa completa y el título</h2><p>Tu libro pasa directamente a Corrección. Proporciona la tripa completa y el título definitivo para iniciar Corrección y preparar la reunión creativa.</p>
  {d.blockedReason&&<p role="alert">{d.blockedReason}</p>}
  {d.source?<><p role="status">Entregaste la tripa completa y el título. Tu Especialista puede coordinar Corrección y la reunión creativa.</p><h3>{d.source.title}</h3>{d.source.subtitle&&<p>{d.source.subtitle}</p>}{!d.source.omitUpload&&<a href={'/api/autor/projects/'+projectId+'/sello-source/content'} target="_blank" rel="noreferrer">Abrir tu tripa entregada ↗</a>}</>:d.canSubmit&&<form className="ap-form" onSubmit={async e=>{e.preventDefault();if(busy||!title.trim())return;setBusy(true);setError('');try{const attachment=await editorialSourcePayload(source,readEditorialFile);await authorPost('/projects/'+projectId+'/sello-source',{...attachment,requestKey,title:title.trim(),subtitle:subtitle.trim()});await onSaved();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>
   <label className="ap-field">Título definitivo del libro<input required maxLength={500} value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/></label>
   <label className="ap-field">Subtítulo (opcional)<input maxLength={500} value={subtitle} disabled={busy} onChange={e=>setSubtitle(e.target.value)}/></label>
   <EditorialFileSourceField label="Tu tripa completa para Corrección" value={source} onChange={setSource} accept=".doc,.docx,.pdf" disabled={busy}/>
   {error&&<p role="alert">{error}</p>}<button className="ap-primary" disabled={busy||!title.trim()}>{busy?'Entregando…':'Entregar tripa y título'}</button>
  </form>}
 </section>;
}
export function AuthorSelloSource({projectId}:{projectId:string}){
 const cache=useQueryClient(),{data:user}=useMe();const q=useQuery({queryKey:['author-portal',user?.id,'sello-source',projectId],queryFn:()=>authorGet<SelloAuthorProgress>('/projects/'+projectId+'/sello-source'),refetchInterval:15000});
 if(q.isPending)return <p role="status">Consultando tu entrega…</p>;
 if(q.isError)return <section className="ap-card"><p role="alert">{q.error.message}</p><button className="ap-secondary" onClick={()=>q.refetch()}>Volver a intentar</button></section>;
 return <AuthorSelloSourceContent projectId={projectId} data={q.data} onSaved={async()=>{await cache.invalidateQueries({queryKey:['author-portal']});}}/>;
}
