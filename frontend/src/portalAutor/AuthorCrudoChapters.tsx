import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import type {CrudoAuthorProgress} from '../../../shared/crudoChapter';
import {EDITORIAL_SLOTS,PRELIMINARY_SLOTS,type EditorialAssetSlot} from '../../../shared/editorialAssets';
import {useMe} from '../auth/useAuth';
import {authorGet,authorPost} from './authorPortalApi';
import {EditorialFileSourceField,editorialSourcePayload,emptyFileSource} from '../lib/EditorialFileSourceField';
import {readEditorialFile} from '../lib/editorialFiles';

export function AuthorSourceForm({projectId,number,slot,disabled,onSaved,showFinal=false}:{projectId:string;number?:number;slot?:EditorialAssetSlot;disabled:boolean;onSaved:()=>Promise<void>;showFinal?:boolean}){
 const [source,setSource]=useState(emptyFileSource),[final,setFinal]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [requestKey]=useState(()=>crypto.randomUUID());
 return <form className="ap-form" onSubmit={async e=>{e.preventDefault();if(busy||disabled)return;setBusy(true);setError('');try{
  const file=await editorialSourcePayload(source,readEditorialFile);
  await authorPost('/projects/'+projectId+(slot?'/preliminaries':'/raw-chapters'),{...file,requestKey,...(slot?{slot}:{number,finalChapter:final})});
  await onSaved();
 }catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>
  <EditorialFileSourceField label={slot?EDITORIAL_SLOTS[slot].label:'Tu capítulo '+number+' sin editar'} value={source} onChange={setSource} accept=".doc,.docx,.pdf" disabled={disabled||busy}/>
  {!slot&&showFinal&&<label className="ap-field"><span><input type="checkbox" checked={final} disabled={disabled||busy} onChange={e=>setFinal(e.target.checked)}/> Este es el último capítulo de mi libro</span></label>}
  {error&&<p role="alert">{error}</p>}
  <button className="ap-primary" disabled={disabled||busy}>{busy?'Entregando…':slot?'Entregar '+EDITORIAL_SLOTS[slot].label:'Entregar capítulo '+number}</button>
 </form>;
}

export function AuthorCrudoChapterContent({projectId,data:d,onSaved}:{projectId:string;data:CrudoAuthorProgress;onSaved:()=>Promise<void>}){
 const labels:Record<string,string>={awaiting_source:'Pendiente de tu entrega',received:'Editor preparando la versión editada',pending:'Revisa y aprueba la versión editada',approved:'Versión editada aprobada por ti',changes_requested:'Editor aplicando tus comentarios',cancelled:'Esperando una nueva versión del Editor'};
 return <section className="ap-card ap-stack" aria-label="Tus capítulos y preliminares" id="capitulos-crudos"><span className="ap-eyebrow">CRUDO CAPÍTULO</span><h2>Entrega tu libro, capítulo a capítulo</h2><p>Entrega un capítulo sin editar. Tu Editor lo acomoda y te envía la versión editada para que la apruebes o pidas cambios. Después podrás entregar el siguiente.</p>
  {d.blockedReason&&<p role="status">{d.blockedReason}</p>}
  {d.chapters.map(c=><article className="ap-document" key={c.number}><div><h3>Capítulo {c.number}</h3><p>{labels[c.state]??c.state}</p>{c.source&&!c.source.omitUpload&&<a href={'/api/autor/projects/'+projectId+'/raw-chapters/'+c.number+'/content'} target="_blank" rel="noreferrer">Tu original entregado ↗</a>}</div>{c.approvalId&&c.state==='pending'&&<Link className="ap-primary" to={'/autor/aprobaciones/'+c.approvalId}>Revisar versión editada</Link>}</article>)}
  {d.nextNumber!==null&&<><h3>Tu próximo capítulo · {d.nextNumber}</h3>{!d.canSubmit&&!d.blockedReason&&<p>Primero revisa y aprueba el capítulo editado anterior. Su aprobación habilitará la siguiente entrega.</p>}<AuthorSourceForm key={'chapter-'+d.nextNumber} projectId={projectId} number={d.nextNumber} disabled={!d.canSubmit} onSaved={onSaved} showFinal={!d.scopeConfirmed}/></>}
  <h3>Al terminar tus capítulos · Preliminares</h3><p>Después de entregar el último capítulo, envía Sobre el autor, Prólogo, Dedicatoria y Agradecimientos. El Editor los reunirá con los capítulos aprobados y te enviará la tripa completa para aprobación.</p>
  {!d.rawChaptersComplete&&<p>La entrega de preliminares se habilitará al enviar todos los capítulos e indicar el último.</p>}
  {PRELIMINARY_SLOTS.map(slot=>{const versions=d.preliminaries.filter(a=>a.slot===slot),latest=versions[0];return <article key={slot} className="ap-stack"><h3>{EDITORIAL_SLOTS[slot].label}</h3>{latest&&<a href={latest.url} target="_blank" rel="noreferrer">Entregado · {latest.name}</a>}{d.canSubmitPreliminaries&&<AuthorSourceForm key={slot+'-'+versions.length} projectId={projectId} slot={slot} disabled={false} onSaved={onSaved}/>}</article>;})}
 </section>;
}

export function AuthorCrudoChapters({projectId}:{projectId:string}){
 const cache=useQueryClient(),{data:user}=useMe();
 const query=useQuery({queryKey:['author-portal',user?.id,'raw-chapters',projectId],queryFn:()=>authorGet<CrudoAuthorProgress>('/projects/'+projectId+'/raw-chapters'),refetchInterval:15000});
 const onSaved=async()=>{await cache.invalidateQueries({queryKey:['author-portal']});};
 if(query.isPending)return <p role="status">Consultando tus capítulos…</p>;
 if(query.isError)return <section className="ap-card"><p role="alert">{query.error.message}</p><button className="ap-secondary" onClick={()=>query.refetch()}>Volver a intentar</button></section>;
 return <AuthorCrudoChapterContent projectId={projectId} data={query.data} onSaved={onSaved}/>;
}
