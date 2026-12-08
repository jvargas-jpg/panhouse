import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import {invalidarOperacion} from './operacionQueries';
interface CoverStatus {canUpload:boolean;canArchive?:boolean;archiveRequired?:boolean;reason:string;url:string|null;driveUrl?:string|null;uploadedAt:string|null}
export function ProjectBookCover({id,inline=false}:{id:string;inline?:boolean}){
 const cache=useQueryClient(),input=useRef<HTMLInputElement>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 const status=useQuery({queryKey:['project-book-cover',id],queryFn:()=>apiFetch<CoverStatus>('/proyectos/'+id+'/book-cover')});
 function updated(result:CoverStatus){cache.setQueryData(['project-book-cover',id],result);void cache.invalidateQueries({queryKey:['author-portal']});invalidarOperacion(cache,id);void cache.invalidateQueries({queryKey:['creative-leader']});setSaved(true);}
 async function archive(){setBusy(true);setError('');setSaved(false);try{updated(await apiFetch<CoverStatus>('/proyectos/'+id+'/book-cover/archive',{method:'POST',body:'{}'}));}catch(error){setError((error as Error).message);}finally{setBusy(false);}}
 async function upload(file:File){
  setError('');setSaved(false);if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)){setError('Usa una imagen JPG, PNG, WebP o GIF de la cara frontal de la portada.');return;}if(file.size>20*1024**2){setError('La imagen puede pesar hasta 20 MB.');return;}
  setBusy(true);try{updated(await apiFetch<CoverStatus>('/proyectos/'+id+'/book-cover?'+new URLSearchParams({name:file.name,mime:file.type}),{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'}}));}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const content=<>{status.isPending?<p role="status">Cargando portada…</p>:status.isError?<div role="alert"><p>{status.error.message}</p><button type="button" className={inline?'cwg-secondary':'pg-secondary'} onClick={()=>status.refetch()}>Reintentar carga de portada</button></div>:<>
  <p>{status.data.reason}</p>
  {status.data.url&&<img src={status.data.url} alt="Imagen de la portada aprobada" style={{width:150,maxWidth:'100%',maxHeight:210,objectFit:'contain',margin:'15px 0',boxShadow:'6px 9px 18px #0002'}}/>}
  {status.data.driveUrl&&<p><a href={status.data.driveUrl} target="_blank" rel="noreferrer">Abrir imagen en Diseño / Portada aprobada ↗</a></p>}
  {status.data.archiveRequired&&<div className="cwg-notice"><p>La imagen ya está guardada para el mockup. Falta archivarla en Diseño → Portada aprobada para completar Creativa y continuar.</p><button type="button" className={inline?'cwg-primary':'pg-primary'} disabled={!status.data.canArchive||busy} onClick={()=>void archive()}>{busy?'Guardando imagen en Diseño…':'Guardar imagen existente en Diseño'}</button></div>}
  <p>Sube solo la cara frontal, sin lomo ni contraportada. Se respetan las proporciones de la imagen; una portada vertical cercana a 468 × 641 px funciona bien. JPG, PNG, WebP o GIF · hasta 20 MB.</p>
  <input ref={input} type="file" aria-label="Imagen de portada aprobada" accept="image/jpeg,image/png,image/webp,image/gif" hidden style={{display:'none'}} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file);}}/>
  <button type="button" className={inline?'cwg-primary':'pg-secondary'} disabled={!status.data.canUpload||busy} onClick={()=>input.current?.click()}>{busy?'Guardando imagen en Diseño…':status.data.url?'Actualizar imagen de portada':'Subir imagen de portada aprobada'}</button>
  {saved&&<p role="status">Imagen guardada en Diseño → Portada aprobada. El mockup del Autor ya está actualizado.</p>}
 </>}{error&&<p role="alert">{error}</p>}</>;
 return inline?<section className="cwg-book-cover" aria-label="Imagen en Diseño → Portada aprobada"><h4>Imagen de portada aprobada</h4><p>La imagen se guarda en Diseño → Portada aprobada, junto al PDF aprobado. También actualiza automáticamente el mockup del libro en el dashboard del Autor.</p>{content}</section>:<details className="pg-native pg-book-cover"><summary>Imagen en Diseño → Portada aprobada</summary>{content}</details>;
}
