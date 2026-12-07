import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import type {CreativeMeetingRecord} from '../../../shared/creativeMeeting';
import {authorGet,authorPost} from './authorPortalApi';
import {readUploadFile} from '../lib/EditorialFileSourceField';
import '../proyectos/creativeMeeting.css';
export function useAuthorCreativeMeetings(){return useQuery({queryKey:['author-portal','creative-meetings'],queryFn:()=>authorGet<{meetings:CreativeMeetingRecord[]}>('/creative-meetings'),refetchInterval:30000});}
export function AuthorBrandManual({projectId}:{projectId?:string}){
 const q=useAuthorCreativeMeetings();
 if(q.isError)return <p role="alert">No se pudo consultar la solicitud de manual de marca. <button className="ap-text-button" onClick={()=>q.refetch()}>Reintentar</button></p>;
 const meetings=(q.data?.meetings??[]).filter(m=>!projectId||m.projectId===projectId);
 if(!meetings.length)return null;
 return <section id="manual-de-marca" aria-label="Manual de marca"><h2>Tu identidad gráfica</h2>{meetings.map(m=><BrandManualUpload key={m.requestId} meeting={m}/>)}</section>;
}
function BrandManualUpload({meeting}:{meeting:CreativeMeetingRecord}){
 const cache=useQueryClient(),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [uploadKey,setUploadKey]=useState(()=>crypto.randomUUID()),sent=meeting.files.filter(f=>f.kind==='brand_manual');
 async function submit(e:React.FormEvent){
  e.preventDefault();if(!file||busy)return;setBusy(true);setError('');
  try{await authorPost('/creative-meetings/'+meeting.requestId+'/brand-manual',{file:await readUploadFile(file),uploadKey});await cache.invalidateQueries({queryKey:['author-portal']});setFile(null);setMessage('Manual de marca enviado. El Líder Creativo ya puede consultarlo.');setUploadKey(crypto.randomUUID());}
  catch(e){setError(e instanceof Error?e.message:'No se pudo enviar el manual.');}finally{setBusy(false);}
 }
 return <article className="ap-card"><span className="ap-eyebrow">REUNIÓN CREATIVA · {meeting.bookTitle}</span><h3>{sent.length?'Manual de marca recibido':'Enviar manual de marca'}</h3><p>{sent.length?'Puedes consultar tus archivos o enviar una versión actualizada.':'Tu Especialista indicó que tienes manual de marca o identidad gráfica. Compártelo para preparar la reunión creativa.'}</p><p>Tu archivo se comparte con el equipo creativo dentro del sistema.</p>
  {sent.length>0&&<ul className="cm-files">{sent.map(f=><li key={f.id}><a href={f.url} target="_blank" rel="noreferrer">{f.name} ↗</a></li>)}</ul>}
  <form className="cm-brand-upload" onSubmit={submit}><label>Archivo del manual de marca<input type="file" required disabled={busy} accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp" onChange={e=>{setFile(e.target.files?.[0]??null);setMessage('');setUploadKey(crypto.randomUUID());}}/></label><small>PDF, Word, PowerPoint, TXT o imágenes · Hasta 20 MB.</small><button className="ap-primary" disabled={busy||!file}>{busy?'Enviando…':sent.length?'Enviar nueva versión':'Enviar manual de marca'}</button></form>
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 </article>;
}
