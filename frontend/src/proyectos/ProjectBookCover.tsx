import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
interface CoverStatus {canUpload:boolean;reason:string;url:string|null;uploadedAt:string|null}
export function ProjectBookCover({id}:{id:string}){
 const cache=useQueryClient(),input=useRef<HTMLInputElement>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 const status=useQuery({queryKey:['project-book-cover',id],queryFn:()=>apiFetch<CoverStatus>('/proyectos/'+id+'/book-cover')});
 async function upload(file:File){
  setError('');setSaved(false);if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)){setError('Usa una imagen JPG, PNG, WebP o GIF de la cara frontal de la portada.');return;}if(file.size>20*1024**2){setError('La imagen puede pesar hasta 20 MB.');return;}
  setBusy(true);try{const result=await apiFetch<CoverStatus>('/proyectos/'+id+'/book-cover?'+new URLSearchParams({name:file.name,mime:file.type}),{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'}});cache.setQueryData(['project-book-cover',id],result);void cache.invalidateQueries({queryKey:['author-portal']});setSaved(true);}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <details className="pg-native pg-book-cover"><summary>Portada del libro en el portal del Autor</summary>{status.isPending?<p>Cargando portada…</p>:status.isError?<p role="alert">{status.error.message}</p>:<><p>{status.data.reason}</p>{status.data.url&&<img src={status.data.url} alt="Portada aprobada que se muestra en el portal del Autor" style={{width:150,maxHeight:210,objectFit:'contain',margin:'15px 0',boxShadow:'6px 9px 18px #0002'}}/>}<p>Sube solo la cara frontal, sin lomo ni contraportada. Se respetan las proporciones de la imagen; una portada vertical cercana a 468 × 641 px funciona bien. JPG, PNG, WebP o GIF · hasta 20 MB.</p><input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file);}}/><button type="button" className="pg-secondary" disabled={!status.data.canUpload||busy} onClick={()=>input.current?.click()}>{busy?'Subiendo portada…':status.data.url?'Actualizar imagen de portada':'Subir imagen de portada aprobada'}</button>{saved&&<p role="status">La portada ya aparece en el libro del Autor.</p>}</>}{error&&<p role="alert">{error}</p>}</details>;
}
