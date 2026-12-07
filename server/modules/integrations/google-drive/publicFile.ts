import {Readable} from 'node:stream';
import {DriveIntegrationError} from './errors.js';
import {VIDEO_TRANSFER_TIMEOUT} from './publicVideo.js';

export async function downloadPublicDriveFile(fileId:string,resourceKey?:string){
  if(!/^[\w-]{10,}$/.test(fileId)||resourceKey&&!/^[\w-]+$/.test(resourceKey))throw new DriveIntegrationError('INVALID_RESPONSE',400);
  const signal=AbortSignal.timeout(VIDEO_TRANSFER_TIMEOUT);
  const binary=new URL('https://drive.usercontent.google.com/download');binary.search=new URLSearchParams({id:fileId,export:'download',confirm:'t',...(resourceKey?{resourcekey:resourceKey}:{})}).toString();
  for(const initial of [binary,new URL(`https://docs.google.com/document/d/${fileId}/export?format=docx`)]){
    let url=initial;
    for(let redirects=0;redirects<=5;redirects++){
      const response=await fetch(url,{redirect:'manual',signal});
      if([301,302,303,307,308].includes(response.status)){
        await response.body?.cancel();const location=response.headers.get('location');if(!location)break;const next=new URL(location,url);
        if(next.protocol!=='https:'||next.username||next.password||next.port||!(next.hostname==='drive.usercontent.google.com'||next.hostname==='docs.google.com'||next.hostname.endsWith('.googleusercontent.com')))break;
        url=next;continue;
      }
      if(response.status===429){await response.body?.cancel();throw new DriveIntegrationError('RATE_LIMITED',429);}
      if(response.status>=500){await response.body?.cancel();throw new DriveIntegrationError('GOOGLE_UNAVAILABLE',503);}
      const mimeType=response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()??'';
      if(!response.ok||!response.body||!mimeType||['text/html','application/xhtml+xml','application/json'].includes(mimeType)){await response.body?.cancel();break;}
      const disposition=response.headers.get('content-disposition')??'';
      let name=disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];try{if(name)name=decodeURIComponent(name);}catch{name=undefined;}
      name??=disposition.match(/filename="([^"]+)"/i)?.[1]??disposition.match(/filename=([^;]+)/i)?.[1]?.trim();
      const extension=({'application/pdf':'.pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'.docx','application/msword':'.doc','text/plain':'.txt','image/png':'.png','image/jpeg':'.jpg','audio/mpeg':'.mp3','audio/mp4':'.m4a','audio/wav':'.wav','audio/ogg':'.ogg','video/mp4':'.mp4'} as Record<string,string>)[mimeType]??'';
      return {name:name??'Documento de Drive'+extension,mimeType,size:Number(response.headers.get('content-length'))||undefined,content:Readable.fromWeb(response.body)};
    }
  }
  throw new DriveIntegrationError('PUBLIC_FILE_UNAVAILABLE',400);
}
