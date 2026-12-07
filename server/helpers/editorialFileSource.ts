import {z} from 'zod';
import {AuthorPortalError,ensure} from './authorPortal.js';
import {safeDriveError} from '../modules/integrations/google-drive/errors.js';
import type {ProjectDriveStorageProvider} from '../modules/integrations/google-drive/provider.js';

export const editorialDriveUrl=z.string().trim().url().max(2000).superRefine((value,ctx)=>{
  let u:URL;try{u=new URL(value);}catch{ctx.addIssue({code:'custom',message:'Pega un enlace válido de Google Drive'});return;}
  if(u.protocol!=='https:'||!['drive.google.com','docs.google.com'].includes(u.hostname)||u.username||u.password||u.port||!driveFileId(value)||u.searchParams.get('resourcekey')&&!/^[\w-]+$/.test(u.searchParams.get('resourcekey')!))ctx.addIssue({code:'custom',message:'Pega un enlace válido de un archivo de Google Drive'});
});
function driveFileId(value:string){const u=new URL(value);return u.pathname.match(/\/d\/([\w-]{10,})(?:\/|$)/)?.[1]??(/^[\w-]{10,}$/.test(u.searchParams.get('id')??'')?u.searchParams.get('id'):null);}
export async function readEditorialDriveSource(url:string,storage:ProjectDriveStorageProvider,limit=20*1024**2){
  url=editorialDriveUrl.parse(url);const u=new URL(url),input={fileId:driveFileId(url)!,...(u.searchParams.get('resourcekey')?{resourceKey:u.searchParams.get('resourcekey')!}:{})};
  ensure(storage.downloadFile,'Drive no permite descargar archivos');
  let download;
  try{download=await storage.downloadFile(input);}catch(e){const error=safeDriveError(e);if(!['NOT_FOUND','DRIVE_ACCESS_DENIED'].includes(error.code)||!storage.downloadPublicFile)throw error;download=await storage.downloadPublicFile(input);}
  const chunks:Buffer[]=[];let size=0;
  try{
    if(download.size&&download.size>limit)throw new AuthorPortalError(413,`El archivo supera el límite de ${limit/1024**2} MB`);
    ensure(download.mimeType!=='text/html'&&download.mimeType!=='application/vnd.google-apps.folder','El enlace debe permitir descargar un archivo, no una carpeta ni una página de acceso',400);
    for await(const chunk of download.content){const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=bytes.length;if(size>limit)throw new AuthorPortalError(413,`El archivo supera el límite de ${limit/1024**2} MB`);chunks.push(bytes);}
    ensure(size>0,'El archivo está vacío',400);
    return {name:download.name.replace(/[\\/\x00-\x1f]/g,'_').slice(0,180),contentBase64:Buffer.concat(chunks).toString('base64')};
  }finally{download.content.destroy();}
}
