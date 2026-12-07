import { apiFetch } from '../lib/api';
import { CHAT_LIMITS, mediaKind, type ChatAttachment, type ChatContact, type ChatPage } from '../../../shared/messenger';
export const getContacts=(signal?:AbortSignal)=>apiFetch<{contacts:ChatContact[]}>('/chat/contacts',{signal});
export const getMessages=(id:string,query:string='',signal?:AbortSignal)=>apiFetch<ChatPage>('/chat/conversations/'+id+'/messages'+query,{signal});
export function uploadAttachment(id:string,file:File,onProgress:(percent:number)=>void,signal:AbortSignal):Promise<ChatAttachment>{
 const mime=file.type.split(';')[0],kind=mediaKind(mime);if(!kind)return Promise.reject(new Error('Formato no admitido. Elige una imagen, audio o vídeo.'));
 if(file.size>CHAT_LIMITS[kind])return Promise.reject(new Error(`El límite por ${kind==='image'?'imagen':kind==='audio'?'audio':'vídeo'} es de ${CHAT_LIMITS[kind]/1024**2} MB`));
 return new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest();xhr.open('POST','/api/chat/conversations/'+id+'/attachments?'+new URLSearchParams({name:file.name,mime}));xhr.withCredentials=true;xhr.setRequestHeader('Content-Type','application/octet-stream');
  const abort=()=>xhr.abort();signal.addEventListener('abort',abort,{once:true});const done=()=>signal.removeEventListener('abort',abort);
  xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(Math.round(e.loaded/e.total*100));};
  xhr.onload=()=>{done();let body:{attachment?:ChatAttachment;error?:string}={};try{body=JSON.parse(xhr.responseText);}catch{/* A disconnected proxy may not return JSON. */}if(xhr.status>=200&&xhr.status<300&&body.attachment)resolve(body.attachment);else reject(new Error(body.error??'No se pudo subir el archivo'));};
  xhr.onerror=()=>{done();reject(new Error('Se perdió la conexión al subir el archivo'));};xhr.onabort=()=>{done();reject(new DOMException('Subida cancelada','AbortError'));};
  if(signal.aborted){done();reject(new DOMException('Subida cancelada','AbortError'));}else xhr.send(file);
 });
}
