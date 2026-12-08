import {useId,useState} from 'react';
import type {EditorialReviewFile} from '../../../shared/editorialReview';
import './editorialFileSource.css';
export interface EditorialFileSourceValue {file:File|null;driveUrl:string;omitUpload?:true}
export const emptyFileSource=():EditorialFileSourceValue=>({file:null,driveUrl:''});
export function EditorialFileSourceField({value,onChange,label,accept,disabled=false,omitDescription,omitLabel,allowOmit=true}:{value:EditorialFileSourceValue;onChange:(value:EditorialFileSourceValue)=>void;label:string;accept?:string;disabled?:boolean;omitDescription?:string;omitLabel?:string;allowOmit?:boolean}){
 const [mode,setMode]=useState<'file'|'drive'|'omit'>('file'),id=useId();
 return <div className="editorial-file-source"><span>{label}</span><div className="editorial-source-options" role="group" aria-label={'Origen de '+label}>{(import.meta.env.DEV&&allowOmit?['file','drive','omit'] as const:['file','drive'] as const).map(option=><button type="button" disabled={disabled} key={option} aria-pressed={mode===option} onClick={()=>{if(option!==mode){setMode(option);onChange(option==='omit'?{...emptyFileSource(),omitUpload:true}:emptyFileSource());}}}>{option==='file'?'Subir archivo':option==='drive'?'Enlace de Drive':(omitLabel??'Archivo ya enviado · desarrollo')}</button>)}</div>{mode==='omit'?<p role="status">{omitDescription??'Se registrará este paso sin subir archivos. Se crearán las carpetas necesarias.'}</p>:mode==='file'?<label htmlFor={id}>Seleccionar archivo<input id={id} type="file" accept={accept} required disabled={disabled} onChange={e=>onChange({file:e.target.files?.[0]??null,driveUrl:''})}/></label>:<label htmlFor={id}>Enlace del archivo en Drive<input aria-label="Enlace del archivo en Drive" id={id} type="url" required value={value.driveUrl} disabled={disabled} placeholder="https://drive.google.com/…" onChange={e=>onChange({file:null,driveUrl:e.target.value})}/><small>Comparte el archivo con la cuenta conectada o permite verlo y descargarlo a cualquiera con el enlace. Importaremos una copia.</small></label>}</div>;
}
export async function readUploadFile(file:File,limit=20*1024**2):Promise<EditorialReviewFile>{
 if(!file.size||file.size>limit)throw new Error(`Selecciona un archivo de hasta ${limit/1024**2} MB.`);
 const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return {name:file.name,contentBase64:btoa(binary)};
}
export async function editorialSourcePayload(source:EditorialFileSourceValue,reader:(file:File)=>Promise<EditorialReviewFile>=readUploadFile){
 if(source.omitUpload)return {omitUpload:true as const};
 if(source.driveUrl.trim())return {driveUrl:source.driveUrl.trim()};
 if(!source.file)throw new Error('Selecciona un archivo o pega un enlace de Drive.');
 return {file:await reader(source.file)};
}
