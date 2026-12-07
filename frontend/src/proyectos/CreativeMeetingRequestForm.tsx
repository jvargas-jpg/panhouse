import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import type {CreativeMeetingDefaults,CreativeMeetingInput} from '../../../shared/creativeMeeting';
import {apiFetch} from '../lib/api';
import {readUploadFile} from '../lib/EditorialFileSourceField';
import {SocialNetworksSection} from '../autores/SocialNetworksSection';
import {filasDesdeRedesSociales,redesSocialesDesdeFilas} from '../autores/redesSocialesForm';
import {solicitarDireccionCreativa} from './direccionCreativaApi';
import './creativeMeeting.css';
const labels=['Fecha y Autor','Manual de marca','Redes sociales','Sinopsis','Título del libro','Subtítulo','Referencias','Revisar y enviar'];
export function CreativeMeetingRequestForm({projectId,onSaved,onCancel}:{projectId:string;onSaved:()=>void;onCancel?:()=>void}){
 const q=useQuery({queryKey:['creative-meeting-defaults',projectId],queryFn:()=>apiFetch<CreativeMeetingDefaults>('/proyectos/'+projectId+'/reunion-creativa/formulario')});
 if(q.isPending)return <p role="status">Preparando formulario de reunión creativa…</p>;
 if(q.isError)return <div role="alert"><p>{q.error.message}</p><button type="button" className="pg-secondary" onClick={()=>q.refetch()}>Reintentar</button></div>;
 return <MeetingForm key={projectId} projectId={projectId} defaults={q.data} onSaved={onSaved} onCancel={onCancel}/>;
}
function MeetingForm({projectId,defaults,onSaved,onCancel}:{projectId:string;defaults:CreativeMeetingDefaults;onSaved:()=>void;onCancel?:()=>void}){
 const [step,setStep]=useState(0),[meetingAt,setMeetingAt]=useState(''),[brand,setBrand]=useState<boolean|null>(null),[networks,setNetworks]=useState(()=>filasDesdeRedesSociales(defaults.socialNetworks)),[synopsis,setSynopsis]=useState('');
 const [subtitleMode,setSubtitleMode]=useState<CreativeMeetingInput['subtitleMode']|''>(''),[subtitle,setSubtitle]=useState(defaults.subtitle??''),[examplesText,setExamplesText]=useState(''),[files,setFiles]=useState<File[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[sent,setSent]=useState(false);
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;setError('');
  if(step<labels.length-1){if(step===1&&brand===null||step===5&&!subtitleMode)return;setStep(step+1);return;}
  setBusy(true);
  try{
   if(brand===null||!subtitleMode)throw Error('Completa las opciones del formulario.');
   const data:CreativeMeetingInput={meetingAt:new Date(meetingAt+':00-04:00').toISOString(),hasBrandManual:brand,socialNetworks:redesSocialesDesdeFilas(networks)??{},synopsis,subtitleMode,...(subtitleMode==='custom'?{subtitle:subtitle.trim()}:{}),examplesText:examplesText.trim(),references:await Promise.all(files.map(f=>readUploadFile(f)))};
   await solicitarDireccionCreativa(projectId,data);setSent(true);onSaved();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo enviar la solicitud.');}finally{setBusy(false);}
 }
 function addFiles(incoming:File[]){
  const combined=[...files,...incoming];
  if(combined.length>10||combined.some(f=>f.size>20*1024**2)||combined.reduce((n,f)=>n+f.size,0)>30*1024**2){setError('Puedes añadir hasta 10 archivos: 20 MB por archivo y 30 MB en total.');return;}
  setError('');setFiles(combined);
 }
 if(sent)return <div className="cm-confirmation" role="status"><h3>Solicitud de reunión creativa enviada</h3><p>El Líder Creativo podrá consultar el formulario y las referencias.{brand?' El Autor tiene pendiente enviar su manual de marca.':''}</p></div>;
 return <form className="cm-form" aria-label="Solicitud de reunión creativa" onSubmit={submit}>
  <header><span className="cm-eyebrow">REUNIÓN CREATIVA</span><h3>{labels[step]}</h3><p>Paso {step+1} de {labels.length}</p><div className="cm-track" role="progressbar" aria-label="Pasos del formulario" aria-valuenow={step+1} aria-valuemin={1} aria-valuemax={labels.length}><i style={{width:((step+1)/labels.length*100)+'%'}}/></div></header>
  <fieldset disabled={busy} className="cm-fields">
   {step===0&&<><p>Acuerda previamente la fecha y hora con el Autor y el Líder Creativo por los canales habituales.</p><label>Fecha y hora de reunión · Caracas<input required type="datetime-local" value={meetingAt} onChange={e=>setMeetingAt(e.target.value)}/></label><label>Nombre del Autor<input aria-label="Nombre del Autor" readOnly value={defaults.authorName}/><small>Completado desde el proyecto.</small></label></>}
   {step===1&&<><h4>¿El Autor contiene manual de marca?</h4><p>Indica si el Autor cuenta con manual de marca y/o identidad gráfica.</p><div className="cm-choices">{[true,false].map(value=><label key={String(value)}><input required type="radio" name="has-brand-manual" checked={brand===value} onChange={()=>setBrand(value)}/>{value?'Sí':'No'}</label>)}</div>{brand&&<p className="cm-note">Al enviar esta solicitud, el Autor verá «Enviar manual de marca» en su portal.</p>}</>}
   {step===2&&<><p>Añade una o varias redes sociales del Autor. Puedes conservar las registradas en Comercial.</p><SocialNetworksSection filas={networks} onChange={setNetworks}/></>}
   {step===3&&<label>Sinopsis del libro<textarea required minLength={10} maxLength={20000} rows={8} value={synopsis} onChange={e=>setSynopsis(e.target.value)} placeholder="Describe la historia y las ideas principales del libro…"/></label>}
   {step===4&&<label>Título del libro<input aria-label="Título del libro" readOnly value={defaults.bookTitle}/><small>Completado con el título confirmado del proyecto.</small>{!defaults.bookTitle&&<span role="alert">Confirma el título del proyecto antes de enviar la solicitud.</span>}</label>}
   {step===5&&<><h4>Subtítulo del libro</h4><div className="cm-choices">{([['pending','Subtítulo por definir'],['none','No lleva subtítulo'],['custom','Otro']] as const).map(([value,label])=><label key={value}><input required type="radio" name="subtitle-mode" checked={subtitleMode===value} onChange={()=>setSubtitleMode(value)}/>{label}</label>)}</div>{subtitleMode==='custom'&&<label>Escribe el subtítulo<input required maxLength={300} value={subtitle} onChange={e=>setSubtitle(e.target.value)}/></label>}</>}
   {step===6&&<><label>Ejemplos visuales, escritos o gráficos enviados por el Autor<textarea rows={5} maxLength={10000} value={examplesText} onChange={e=>setExamplesText(e.target.value)} placeholder="Añade las ideas o referencias que compartió el Autor…"/></label><label>Adjuntar ejemplos<input aria-label="Adjuntar ejemplos" type="file" multiple accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp" onChange={e=>{addFiles(Array.from(e.target.files??[]));e.target.value='';}}/><small>Hasta 10 archivos · 20 MB por archivo · 30 MB en total.</small></label><p className="cm-note">Se guardan en el sistema para que el Líder Creativo pueda consultarlos.</p><ul className="cm-files">{files.map((file,i)=><li key={i}><span>{file.name}</span><button type="button" aria-label={'Quitar '+file.name} onClick={()=>setFiles(files.filter((_,index)=>i!==index))}>Quitar</button></li>)}</ul></>}
   {step===7&&<div className="cm-review"><h4>Revisa la solicitud antes de enviarla</h4><dl><div><dt>Fecha y hora · Caracas</dt><dd>{meetingAt.replace('T',' · ')}</dd></div><div><dt>Autor</dt><dd>{defaults.authorName}</dd></div><div><dt>Título</dt><dd>{defaults.bookTitle}</dd></div><div><dt>Manual de marca</dt><dd>{brand?'Sí · Se solicitará al Autor':'No'}</dd></div><div><dt>Redes sociales</dt><dd>{networks.filter(n=>n.valor.trim()).map(n=>n.plataforma+': '+n.valor).join(' · ')||'Sin redes registradas'}</dd></div><div><dt>Subtítulo</dt><dd>{subtitleMode==='custom'?subtitle:subtitleMode==='none'?'No lleva subtítulo':'Subtítulo por definir'}</dd></div></dl><h4>Sinopsis</h4><p className="cm-prose">{synopsis}</p><h4>Referencias</h4><p className="cm-prose">{examplesText||'Sin descripción adicional.'}</p><ul>{files.map((f,i)=><li key={i}>{f.name}</li>)}</ul></div>}
  </fieldset>
  {error&&<p role="alert" className="cm-error">{error}</p>}
  <footer>{step>0?<button type="button" className="pg-secondary" disabled={busy} onClick={()=>{setError('');setStep(step-1);}}>Anterior</button>:onCancel&&<button type="button" className="pg-secondary" onClick={onCancel}>Cancelar</button>}<button type="submit" className="pg-primary" disabled={busy||step===4&&!defaults.bookTitle}>{busy?'Enviando solicitud…':step===7?'Enviar solicitud de reunión creativa':'Siguiente →'}</button></footer>
 </form>;
}
