import { useRef, useState } from 'react';
import type { PreparacionProyecto } from '../../../shared/operacionEspecialista';
import { INITIAL_PREPARATION_DOCUMENTS, DOCUMENT_ACCEPT, VIDEO_ACCEPT, DOCUMENT_UPLOAD_LIMIT, VIDEO_UPLOAD_LIMIT, type PreparationDocumentCampo } from '../../../shared/preparationDocuments';
import { apiFetch } from '../lib/api';
import './preparationFiles.css';
import {isOmittedFileUrl} from '../../../shared/developmentFiles';

function FileIcon({video=false}:{video?:boolean}){
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{video?<><rect x="3" y="5" width="13" height="14" rx="3"/><path d="m16 10 5-3v10l-5-3"/></>:<><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></>}</svg>;
}

export function PreparationFilesSummary({preparation,complete,notice,onContinue,onBack}:{preparation:PreparacionProyecto;complete:boolean;notice?:string|null;onContinue:()=>void;onBack:()=>void}){
 const count=INITIAL_PREPARATION_DOCUMENTS.filter(d=>preparation[d.field]).length;
 return <div className="initial-files-summary">
  <header className="initial-files-summary-header">
   <span className={'initial-files-summary-mark'+(complete?' is-complete':'')} aria-hidden="true">{complete?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6"/></svg>:<FileIcon/>}</span>
   <div><p className="initial-files-summary-eyebrow">{complete?'Carga completada':'Documentos del proyecto'}</p><h2>Archivos iniciales del proyecto</h2><p className="initial-files-summary-description">{complete?'Todo listo. Tus documentos están organizados y puedes seguir con el proyecto.':'Consulta los archivos registrados para esta etapa.'}</p></div>
  </header>
  <div className="initial-files-summary-toolbar"><span className="initial-files-summary-count">{count} de {INITIAL_PREPARATION_DOCUMENTS.length} archivos guardados</span>{preparation.workspace?.rootFolderUrl&&<a href={preparation.workspace.rootFolderUrl} target="_blank" rel="noopener noreferrer">Ver carpeta en Drive <span aria-hidden="true">↗</span></a>}</div>
  <ul className="initial-files-summary-grid" aria-label="Archivos del proyecto">{INITIAL_PREPARATION_DOCUMENTS.map(document=>{
   const url=preparation[document.field];
   const content=<><span className={'initial-files-summary-file-icon'+(document.video?' is-video':'')}><FileIcon video={document.video}/></span><span className="initial-files-summary-file-text"><strong>{document.label}</strong><span>{isOmittedFileUrl(url)?'Omitido en desarrollo':url?'Guardado en el proyecto':'Pendiente de cargar'}</span></span><span className="initial-files-summary-open">{url?<>Abrir <span aria-hidden="true">↗</span></>:'Pendiente'}</span></>;
   return <li key={document.campo}>{url?<a className="initial-files-summary-file" href={url} target="_blank" rel="noopener noreferrer" aria-label={'Abrir '+document.label}>{content}</a>:<div className="initial-files-summary-file is-pending">{content}</div>}</li>;
  })}</ul>
  {notice&&<p className="pg-warning">{notice}</p>}
  <footer className="initial-files-summary-footer"><div><strong>{complete?'Ya puedes continuar':'Archivos en consulta'}</strong><p>{complete?'Sigue con el próximo paso del recorrido.':'Vuelve al recorrido para consultar los siguientes pasos.'}</p></div><button type="button" className="pg-primary initial-files-continue" onClick={complete?onContinue:onBack}>{complete?'Continuar':'Volver al recorrido'} <span aria-hidden="true">→</span></button></footer>
 </div>;
}

function FileSlot({id,document,url,enabled,onSaved,onBusy}:{id:string;document:typeof INITIAL_PREPARATION_DOCUMENTS[number];url:string|null;enabled:boolean;onSaved:()=>void;onBusy:(busy:boolean)=>void}){
 const [mode,setMode]=useState<'file'|'drive'>('file'),[link,setLink]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dragging,setDragging]=useState(false),[savedUrl,setSavedUrl]=useState<string|null>(null);
 const currentUrl=savedUrl??url;
 const lock=useRef(false),input=useRef<HTMLInputElement>(null);
 const run=async(work:()=>Promise<{url:string}>)=>{
  if(lock.current||!enabled)return;
  lock.current=true;setBusy(true);onBusy(true);setError('');
  try{const result=await work();setSavedUrl(result.url);onSaved();}catch(e){setError((e as Error).message);}finally{lock.current=false;setBusy(false);onBusy(false);if(input.current)input.current.value='';}
 };
 const receive=(file?:File)=>{
  if(!file||!enabled||lock.current)return;
  const allowed=(document.video?VIDEO_ACCEPT:DOCUMENT_ACCEPT).split(',');
  const max=document.video?VIDEO_UPLOAD_LIMIT:DOCUMENT_UPLOAD_LIMIT;
  if(!allowed.includes('.'+file.name.split('.').pop()?.toLowerCase())||!file.size||file.size>max){setError(`Selecciona ${document.video?'un video MP4, WebM, MOV o MKV de hasta 500 MB':'un PDF, Word, Excel, ODT, RTF o TXT de hasta 20 MB'}.`);return;}
  void run(()=>apiFetch<{url:string}>(`/proyectos/${id}/preparacion-inicial/documentos/${document.campo}/archivo?name=${encodeURIComponent(file.name)}`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file}));
 };
 return <article className={'initial-file'+(currentUrl?' initial-file-done':'')} aria-label={document.label}>
  <div className="initial-file-heading"><h3>{document.label}</h3><span className={'initial-file-status'+(currentUrl?' initial-file-status-done':'')}>{isOmittedFileUrl(currentUrl)?'✓ Omitido · desarrollo':currentUrl?'✓ Guardado':'Pendiente'}</span></div>
  {currentUrl&&!isOmittedFileUrl(currentUrl)?<a className="initial-file-link" href={currentUrl} target="_blank" rel="noopener noreferrer">Abrir archivo en la carpeta del proyecto ↗</a>:<>
   <div className="initial-file-methods" role="group" aria-label={'Cómo cargar '+document.label}>
    <button type="button" aria-pressed={mode==='file'} disabled={!enabled||busy} onClick={()=>setMode('file')}>Subir archivo</button>
    <button type="button" aria-pressed={mode==='drive'} disabled={!enabled||busy} onClick={()=>setMode('drive')}>Enlace de Drive</button>
    {import.meta.env.DEV&&<button type="button" disabled={!enabled||busy} onClick={()=>{void run(()=>apiFetch<{url:string}>(`/proyectos/${id}/preparacion-inicial/documentos/${document.campo}/omitir`,{method:'POST',body:'{}'}));}}>Archivo ya enviado · desarrollo</button>}
   </div>
   {isOmittedFileUrl(currentUrl)&&<p role="status">Paso registrado sin subir archivos. Puedes cargar el archivo cuando quieras.</p>}
   {mode==='file'?<label className={'pg-dropzone initial-file-dropzone'+(dragging?' initial-file-dragging':'')+(!enabled||busy?' initial-file-disabled':'')}
    onDragOver={e=>{e.preventDefault();if(enabled)setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={e=>{e.preventDefault();setDragging(false);receive(e.dataTransfer.files[0]);}}>
    <span>{busy?'Subiendo a la carpeta del proyecto…':'Arrastra el archivo aquí o'}</span><span className="pg-dropzone-button">Seleccionar archivo</span><small>{document.video?'MP4, WebM, MOV o MKV · Hasta 500 MB':'PDF, Word, Excel, ODT, RTF o TXT · Hasta 20 MB'}</small>
    <input ref={input} aria-label={'Subir '+document.label} type="file" accept={document.video?VIDEO_ACCEPT:DOCUMENT_ACCEPT} disabled={!enabled||busy} onChange={e=>receive(e.target.files?.[0])}/>
   </label>:<form className="initial-file-drive" onSubmit={e=>{e.preventDefault();void run(()=>apiFetch<{url:string}>(`/proyectos/${id}/preparacion-inicial/documentos/importar`,{method:'POST',body:JSON.stringify({campo:document.campo,url:link.trim()})}));}}>
    <label>Enlace de {document.label}<input type="url" required value={link} disabled={!enabled||busy} placeholder="https://drive.google.com/…" onChange={e=>setLink(e.target.value)}/></label>
    <p>El sistema descargará el archivo y lo subirá a la raíz del proyecto. El archivo debe permitir la descarga y ser accesible para la cuenta de Drive conectada.</p>
    <button type="submit" className="pg-primary" disabled={!enabled||busy||!link.trim()}>{busy?'Importando archivo…':'Importar a la carpeta del proyecto'}</button>
   </form>}
   {busy&&<p role="status">{mode==='drive'?'Descargando y guardando en Drive…':'Guardando archivo en Drive…'}</p>}
   {error&&<p className="initial-file-error" role="alert">{error}</p>}
  </>}
 </article>;
}

export function PreparationFiles({id,preparation,onSaved}:{id:string;preparation:PreparacionProyecto;onSaved:()=>void}){
 const [busyField,setBusyField]=useState<PreparationDocumentCampo|null>(null);
 const ready=preparation.workspace?.status==='READY'&&!preparation.workspace.contextChanged;
 const count=INITIAL_PREPARATION_DOCUMENTS.filter(d=>preparation[d.field]).length;
 return <div className="initial-files">
  <div className="initial-files-intro"><p>Importa desde un enlace de Drive o arrastra cada archivo desde tu equipo. Todos se guardan en la raíz de la carpeta del proyecto.</p><p className="initial-files-count" role="status">{count} de {INITIAL_PREPARATION_DOCUMENTS.length} archivos guardados</p>
   {ready&&preparation.workspace?.rootFolderUrl&&<a href={preparation.workspace.rootFolderUrl} target="_blank" rel="noopener noreferrer">Abrir carpeta del proyecto ↗</a>}
  </div>
  {!ready&&<p className="pg-warning" role="status">Crea primero las carpetas del proyecto para importar o subir archivos.</p>}
  <div className="initial-files-list">{INITIAL_PREPARATION_DOCUMENTS.map(document=><FileSlot key={document.campo} id={id} document={document} url={preparation[document.field]} enabled={!!ready&&preparation.editable&&(busyField===null||busyField===document.campo)} onSaved={onSaved} onBusy={busy=>setBusyField(busy?document.campo:null)}/>)}</div>
 </div>;
}
