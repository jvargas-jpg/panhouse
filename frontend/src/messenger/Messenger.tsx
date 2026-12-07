import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMe } from '../auth/useAuth';
import { apiFetch } from '../lib/api';
import { getContacts, getMessages, uploadAttachment } from './messengerApi';
import type { ChatAttachment, ChatContact, ChatMessage } from '../../../shared/messenger';
import './messenger.css';

const post=<T,>(path:string,body:unknown,options:RequestInit={})=>apiFetch<T>('/chat'+path,{method:'POST',body:JSON.stringify(body),...options});
const stamp=(date:string)=>new Date(date).toLocaleTimeString('es-VE',{hour:'2-digit',minute:'2-digit'});
function Presence({online}:{online:boolean}){return <span className={'pm-presence '+(online?'online':'offline')} title={online?'Activo ahora':'No activo'} aria-label={online?'Activo ahora':'No activo'}/>;}
function ChatIcon(){return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M21 11.5a9 9 0 0 1-9 9H4l-2 2v-11a9 9 0 0 1 19 0Z"/><path d="M7 10h10M7 14h6"/></svg>;}
export function Messenger(){
 const {data:user}=useMe();
 if(!user||!['autor','especialista'].includes(user.rol)||user.adminView)return null;
 return <MessengerSession key={user.id} userId={user.id} author={user.rol==='autor'}/>;
}
function MessengerSession({userId,author}:{userId:string;author:boolean}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<string|null>(null),[visible,setVisible]=useState(()=>document.visibilityState==='visible');
 const pendingProject=useRef<string|null>(null),bubble=useRef<HTMLButtonElement>(null),panel=useRef<HTMLElement>(null),cache=useQueryClient();
 const contacts=useQuery({queryKey:['chat',userId,'contacts'],queryFn:({signal})=>getContacts(signal),refetchInterval:visible?4000:false});
 const rows=contacts.data?.contacts??[],current=rows.find(c=>c.id===selected),unread=rows.reduce((sum,c)=>sum+c.unread,0);
 useEffect(()=>{if(open&&!selected&&rows.length===1&&!pendingProject.current)setSelected(rows[0].id);},[open,selected,rows]);
 useEffect(()=>{
  const clientId=crypto.randomUUID();
  const heartbeat=(active:boolean)=>void post('/presence',{clientId,active},{keepalive:!active}).catch(()=>{});
  const visibility=()=>{const active=document.visibilityState==='visible';setVisible(active);heartbeat(active);};
  const hide=()=>heartbeat(false);visibility();const timer=setInterval(visibility,20000);
  document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);hide();};
 },[userId]);
 useEffect(()=>{
  const launch=(e:Event)=>{const projectId=(e as CustomEvent<{projectId?:string}>).detail?.projectId;pendingProject.current=projectId??null;setOpen(true);if(!projectId)setSelected(rows.length===1?rows[0].id:null);void contacts.refetch();};
  window.addEventListener('panhouse:open-chat',launch);return ()=>window.removeEventListener('panhouse:open-chat',launch);
 },[rows,contacts.refetch]);
 useEffect(()=>{if(!open)return;const projectId=pendingProject.current;if(projectId){const match=rows.find(c=>c.projects.some(p=>p.id===projectId&&p.current))??rows.find(c=>c.projects.some(p=>p.id===projectId));if(match){setSelected(match.id);pendingProject.current=null;}else if(!contacts.isFetching){setSelected(null);pendingProject.current=null;}}},[rows,open,contacts.isFetching]);
 useEffect(()=>{if(open){const field=panel.current?.querySelector('textarea');if(field)field.focus();else panel.current?.focus();}},[open,selected]);
 const refresh=()=>{void cache.invalidateQueries({queryKey:['chat',userId,'contacts']});};
 const close=()=>{setOpen(false);bubble.current?.focus();};
 return <div className="pm-widget">
  <aside hidden={!open} className="pm-panel" role="dialog" aria-label="Conversaciones" tabIndex={-1} ref={panel} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close();}}}>
   <header className="pm-header">{current&&rows.length>1&&<button type="button" className="pm-icon" aria-label="Volver a conversaciones" onClick={()=>setSelected(null)}>‹</button>}{current?<><span className="pm-avatar">{current.name.charAt(0)}<Presence online={current.online}/></span><div><strong>{current.name}</strong><small>{current.online?'Activo ahora':'No activo'}</small></div></>:<div><strong>{author?'Tu equipo editorial':'Tus conversaciones'}</strong><small>{unread?unread+' mensajes sin leer':'Conectamos tu historia'}</small></div>}<button type="button" className="pm-icon pm-close" aria-label="Minimizar chat" onClick={close}>−</button></header>
   {contacts.isError&&<p className="pm-error" role="status">No se pudo actualizar el chat. <button type="button" onClick={()=>void contacts.refetch()}>Reintentar</button></p>}
   {current?<ChatThread key={current.id} contact={current} visible={visible&&open} refresh={refresh}/>:<div className="pm-contacts">
    {contacts.isPending?<p className="pm-empty">Cargando conversaciones…</p>:!rows.length?<p className="pm-empty">{author?'Tu conversación aparecerá cuando tengas un especialista asignado.':'Aquí aparecerán los autores de tus proyectos que tienen cuenta en el portal.'}</p>:rows.map(contact=><button type="button" className={'pm-contact '+(contact.unread?'unread':'')} key={contact.id} onClick={()=>setSelected(contact.id)}>
     <span className="pm-avatar">{contact.name.charAt(0)}<Presence online={contact.online}/></span><span className="pm-contact-copy"><strong>{contact.name}</strong><small>{contact.lastMessage??contact.projects.map(p=>p.title).join(' · ')}</small><span>{contact.projects.some(p=>p.current)?author?'Tu especialista':'Proyecto asignado':'Proyecto anterior'} · {contact.online?'Activo':'No activo'}</span></span>{contact.unread>0&&<b className="pm-count" aria-label={contact.unread+' mensajes sin leer'}>{contact.unread>99?'99+':contact.unread}</b>}
    </button>)}
   </div>}
   <footer className="pm-privacy">Mensajes privados · No se envían al buzón de notificaciones</footer>
  </aside>
  <button ref={bubble} type="button" className="pm-bubble" aria-haspopup="dialog" aria-expanded={open} aria-label={open?'Minimizar chat':`Abrir chat${unread?', '+unread+' mensajes sin leer':''}`} onClick={()=>{if(open)close();else{setOpen(true);if(rows.length===1)setSelected(rows[0].id);}}}><ChatIcon/>{unread>0&&<span className="pm-badge">{unread>99?'99+':unread}</span>}</button>
 </div>;
}
function ChatThread({contact,visible,refresh}:{contact:ChatContact;visible:boolean;refresh:()=>void}){
 const [messages,setMessages]=useState<ChatMessage[]>([]),[older,setOlder]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[connectionError,setConnectionError]=useState(''),[moreBusy,setMoreBusy]=useState(false),[peerRead,setPeerRead]=useState(0);
 const [text,setText]=useState(''),[files,setFiles]=useState<ChatAttachment[]>([]),[upload,setUpload]=useState<string|null>(null),[sending,setSending]=useState(false),[recording,setRecording]=useState(false),[seconds,setSeconds]=useState(0);
 const viewport=useRef<HTMLDivElement>(null),fileInput=useRef<HTMLInputElement>(null),stick=useRef(true),latest=useRef(0),readThrough=useRef(0),queue=useRef(files),controller=useRef<AbortController|null>(null),recorder=useRef<MediaRecorder|null>(null),mic=useRef<MediaStream|null>(null),alive=useRef(true),retryKey=useRef<string|null>(null);
 queue.current=files;
 const merge=(incoming:ChatMessage[])=>{setMessages(previous=>[...new Map([...previous,...incoming].map(m=>[m.id,m])).values()].sort((a,b)=>a.id-b.id));};
 useEffect(()=>{
  alive.current=true;const abort=new AbortController();let stopped=false,timer:ReturnType<typeof setTimeout>;
  const poll=async()=>{try{const page=await getMessages(contact.id,latest.current?'?after='+latest.current:'',abort.signal);if(stopped)return;if(!latest.current)setOlder(page.hasMore);latest.current=Math.max(latest.current,...page.messages.map(m=>m.id));merge(page.messages);setPeerRead(page.peerReadThrough);setLoading(false);setConnectionError('');timer=setTimeout(poll,page.hasMore&&latest.current?100:3000);}catch(e){if(stopped)return;setLoading(false);setConnectionError((e as Error).message);timer=setTimeout(poll,5000);}};
  if(visible)void poll();
  return ()=>{stopped=true;clearTimeout(timer);abort.abort();};
 },[contact.id,visible]);
 const markRead=()=>{
  if(!visible||!document.hasFocus()||!stick.current||!latest.current||latest.current<=readThrough.current)return;
  const through=latest.current;readThrough.current=through;
  void post('/conversations/'+contact.id+'/read',{through}).then(refresh).catch(()=>{readThrough.current=0;});
 };
 useLayoutEffect(()=>{if(stick.current&&viewport.current)viewport.current.scrollTop=viewport.current.scrollHeight;markRead();},[messages,visible]);
 useEffect(()=>{window.addEventListener('focus',markRead);return ()=>window.removeEventListener('focus',markRead);});
 useEffect(()=>()=>{alive.current=false;controller.current?.abort();if(recorder.current?.state==='recording')recorder.current.stop();mic.current?.getTracks().forEach(t=>t.stop());for(const file of queue.current)void apiFetch('/chat/attachments/'+file.id,{method:'DELETE',keepalive:true}).catch(()=>{});},[contact.id]);
 useEffect(()=>{if(!recording)return;setSeconds(0);const timer=setInterval(()=>setSeconds(n=>{if(n>=299){recorder.current?.stop();return n;}return n+1;}),1000);return ()=>clearInterval(timer);},[recording]);
 useEffect(()=>{if(!visible&&recorder.current?.state==='recording')recorder.current.stop();},[visible]);
 async function attach(picked:File[]){
  if(upload||sending)return;if(files.length+picked.length>5){setError('Puedes adjuntar hasta 5 archivos por mensaje');return;}setError('');const abort=new AbortController();controller.current=abort;
  try{for(const file of picked){setUpload('Subiendo '+file.name+' · 0%');const attachment=await uploadAttachment(contact.id,file,p=>{if(alive.current)setUpload('Subiendo '+file.name+' · '+p+'%');},abort.signal);if(!alive.current){void apiFetch('/chat/attachments/'+attachment.id,{method:'DELETE'}).catch(()=>{});return;}setFiles(previous=>{const next=[...previous,attachment];queue.current=next;return next;});retryKey.current=null;}}
  catch(e){if(alive.current&&(e as Error).name!=='AbortError')setError((e as Error).message);}finally{if(alive.current)setUpload(null);controller.current=null;}
 }
 async function record(){
  if(recording){recorder.current?.stop();return;}
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){setError('Este navegador no permite grabar audio. Puedes adjuntar un archivo de audio.');return;}
  try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(!alive.current){stream.getTracks().forEach(t=>t.stop());return;}mic.current=stream;
   const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));const rec=new MediaRecorder(stream,mime?{mimeType:mime}:undefined),chunks:BlobPart[]=[];recorder.current=rec;let bytes=0;
   rec.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>=49*1024**2&&rec.state==='recording')rec.stop();}};
   rec.onerror=()=>{setError('No se pudo grabar el audio');stream.getTracks().forEach(t=>t.stop());setRecording(false);};
   rec.onstop=()=>{stream.getTracks().forEach(t=>t.stop());if(!alive.current)return;setRecording(false);const type=rec.mimeType.split(';')[0]||'audio/webm',blob=new Blob(chunks,{type});if(blob.size)void attach([new File([blob],'Audio-'+new Date().toISOString().replace(/[:.]/g,'-')+(type==='audio/mp4'?'.m4a':type==='audio/ogg'?'.ogg':'.webm'),{type})]);};rec.start(1000);setRecording(true);setError('');
  }catch{setError('No se pudo acceder al micrófono. Revisa el permiso del navegador.');}
 }
 async function send(){
  if(sending||upload||recording||(!text.trim()&&!files.length))return;setSending(true);setError('');retryKey.current??=crypto.randomUUID();
  try{const result=await post<{message:ChatMessage}>('/conversations/'+contact.id+'/messages',{text:text.trim(),attachmentIds:files.map(f=>f.id),clientKey:retryKey.current});if(!alive.current)return;queue.current=[];setFiles([]);setText('');retryKey.current=null;stick.current=true;merge([result.message]);refresh();}
  catch(e){if(alive.current)setError((e as Error).message);}finally{if(alive.current)setSending(false);}
 }
 async function loadOlder(){setMoreBusy(true);const el=viewport.current,oldHeight=el?.scrollHeight??0;try{const page=await getMessages(contact.id,'?before='+messages[0].id);stick.current=false;merge(page.messages);setOlder(page.hasMore);requestAnimationFrame(()=>{if(el)el.scrollTop+=el.scrollHeight-oldHeight;});}catch(e){setError((e as Error).message);}finally{setMoreBusy(false);}}
 return <><div className="pm-project-label" title={contact.projects.map(p=>p.title).join(' · ')}>{contact.projects.map(p=>p.title).join(' · ')}</div><div className="pm-messages" ref={viewport} onScroll={()=>{const el=viewport.current;if(el){stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<45;markRead();}}} aria-label={'Mensajes con '+contact.name}>
  {older&&<button type="button" className="pm-older" disabled={moreBusy} onClick={()=>void loadOlder()}>{moreBusy?'Cargando…':'Ver mensajes anteriores'}</button>}
  {loading?<p className="pm-empty">Cargando mensajes…</p>:!messages.length&&<p className="pm-empty">Este es tu espacio para hablar con {contact.name}. Puedes compartir mensajes, imágenes, audios y vídeos.</p>}
  {messages.map((message,index)=><div key={message.id} className={'pm-message '+(message.mine?'mine':'theirs')}>{(index===0||new Date(messages[index-1].sentAt).toDateString()!==new Date(message.sentAt).toDateString())&&<div className="pm-day">{new Date(message.sentAt).toLocaleDateString('es-VE',{day:'numeric',month:'long'})}</div>}<div className="pm-message-body">{message.text&&<p>{message.text}</p>}{message.attachments.map(file=><div className="pm-media" key={file.id}>{file.kind==='image'?<a href={file.url} target="_blank" rel="noopener noreferrer"><img src={file.url} alt={file.name} loading="lazy" onLoad={()=>{if(stick.current&&viewport.current)viewport.current.scrollTop=viewport.current.scrollHeight;}}/></a>:file.kind==='audio'?<audio controls preload="none" src={file.url} aria-label={file.name}/>:<video controls playsInline preload="metadata" src={file.url} aria-label={file.name}/>}<a className="pm-file-name" href={file.url} target="_blank" rel="noopener noreferrer">{file.name} · {(file.size/1024**2).toFixed(1)} MB</a></div>)}<small>{stamp(message.sentAt)}{message.mine&&message.id===messages.filter(m=>m.mine).at(-1)?.id?' · '+(peerRead>=message.id?'Visto':'Enviado'):''}</small></div></div>)}
 </div>{(error||connectionError)&&<p className="pm-error" role="alert">{error||connectionError}</p>}{!contact.canSend?<p className="pm-empty">Esta cuenta no está disponible. Puedes consultar la conversación anterior.</p>:<form className="pm-compose" onSubmit={e=>{e.preventDefault();void send();}}>
  {files.length>0&&<div className="pm-queue">{files.map(file=><span key={file.id}>{file.kind==='audio'?'♫ ':file.kind==='video'?'▷ ':'▧ '}{file.name}<button type="button" disabled={sending} aria-label={'Retirar '+file.name} onClick={()=>{setFiles(previous=>{const next=previous.filter(f=>f.id!==file.id);queue.current=next;return next;});retryKey.current=null;void apiFetch('/chat/attachments/'+file.id,{method:'DELETE'}).catch(()=>{});}}>×</button></span>)}</div>}
  {upload&&<p className="pm-upload" role="status">{upload}<button type="button" onClick={()=>controller.current?.abort()}>Cancelar</button></p>}
  {recording&&<p className="pm-recording" role="status">● Grabando {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')} · Máximo 5 min</p>}
  <textarea aria-label="Escribe un mensaje" placeholder="Escribe un mensaje…" value={text} maxLength={10000} rows={2} disabled={sending} onChange={e=>{setText(e.target.value);retryKey.current=null;}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}}}/>
  <div className="pm-tools"><input ref={fileInput} type="file" multiple hidden accept="image/jpeg,image/png,image/webp,image/gif,audio/mpeg,audio/mp4,audio/ogg,audio/webm,audio/wav,video/mp4,video/webm,video/quicktime,video/ogg" onChange={e=>{const picked=Array.from(e.target.files??[]);e.target.value='';void attach(picked);}}/><button type="button" className="pm-icon" disabled={!!upload||sending||recording||files.length>=5} aria-label="Adjuntar fotos, audios o vídeos" title="Imagen 20 MB · Audio 50 MB · Vídeo 200 MB" onClick={()=>fileInput.current?.click()}>＋</button><button type="button" className={'pm-icon '+(recording?'recording':'')} disabled={!!upload||sending||(!recording&&files.length>=5)} aria-label={recording?'Terminar grabación':'Grabar audio'} onClick={()=>void record()}>{recording?'■':'♫'}</button><small>20 MB foto · 50 MB audio · 200 MB vídeo</small><button className="pm-send" disabled={sending||!!upload||recording||(!text.trim()&&!files.length)}>{sending?'…':'Enviar'}</button></div>
 </form>}</>;
}
