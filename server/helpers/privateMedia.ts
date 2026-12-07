import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { CHAT_LIMITS, mediaKind } from '../../shared/messenger.js';
import { AuthorPortalError } from './authorPortal.js';

const directory=()=>resolve(process.env.PANHOUSE_MEDIA_DIR||'.data/private-media');
function location(key:string){if(!/^[a-f0-9-]{36}$/i.test(key))throw new Error('Invalid storage key');return resolve(directory(),key);}
export const privateMediaStream=(key:string)=>createReadStream(location(key));
export async function removePrivateMedia(key:string){await unlink(location(key)).catch((e:NodeJS.ErrnoException)=>{if(e.code!=='ENOENT')throw e;});}
export function validMediaSignature(header:Buffer,mime:string){
 if(mime==='image/png')return header.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(mime==='image/jpeg')return header[0]===255&&header[1]===216&&header[2]===255;
 if(mime==='image/gif')return /^GIF8[79]a/.test(header.toString('ascii',0,6));
 if(mime==='image/webp')return header.toString('ascii',0,4)==='RIFF'&&header.toString('ascii',8,12)==='WEBP';
 if(mime.endsWith('/webm'))return header.subarray(0,4).equals(Buffer.from([26,69,223,163]));
 if(mime.endsWith('/ogg'))return header.toString('ascii',0,4)==='OggS';
 if(mime==='audio/mpeg')return header.toString('ascii',0,3)==='ID3'||header[0]===255&&((header[1]??0)&224)===224;
 if(mime==='audio/wav'||mime==='audio/x-wav')return header.toString('ascii',0,4)==='RIFF'&&header.toString('ascii',8,12)==='WAVE';
 if(mime==='audio/mp4'||mime==='video/mp4'||mime==='video/quicktime')return header.toString('ascii',4,8)==='ftyp';
 return false;
}
/** Streams directly to private storage, with a bounded memory footprint and a server-enforced limit. */
export async function savePrivateMedia(input:Readable,name:string,mime:string,imagesOnly=false){
 const kind=mediaKind(mime);if(!kind||imagesOnly&&kind!=='image')throw new AuthorPortalError(415,'Formato no admitido. Usa una imagen, audio o vídeo compatible.');
 const limit=CHAT_LIMITS[kind],key=randomUUID(),hash=createHash('sha256');let size=0,header=Buffer.alloc(0);
 await mkdir(directory(),{recursive:true});
 try{
  await pipeline(input,new Transform({transform(chunk:Buffer,_encoding,done){size+=chunk.length;if(size>limit)return done(new AuthorPortalError(413,`El archivo supera el límite de ${limit/1024**2} MB`));if(header.length<512)header=Buffer.concat([header,chunk.subarray(0,512-header.length)]);hash.update(chunk);done(null,chunk);}}),createWriteStream(location(key),{flags:'wx',mode:0o600}));
  if(!size||!validMediaSignature(header,mime))throw new AuthorPortalError(415,'El contenido del archivo no corresponde al formato indicado');
  return {storageKey:key,name:name.replace(/[\\/\x00-\x1f\x7f]/g,'_').slice(0,180),mime,size,sha256:hash.digest('hex')};
 }catch(error){await removePrivateMedia(key);throw error;}
}
export async function servePrivateMedia(req:FastifyRequest,reply:FastifyReply,file:{storageKey:string;size:number;mime:string;name:string}){
 const path=location(file.storageKey),exists=await stat(path).catch(()=>null);
 if(!exists||exists.size!==file.size)throw new AuthorPortalError(404,'Archivo no disponible');
 reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').header('Accept-Ranges','bytes').header('Content-Disposition',`inline; filename*=UTF-8''${encodeURIComponent(file.name).replace(/'/g,'%27')}`).type(file.mime);
 let start=0,end=file.size-1;
 if(req.headers.range){
  const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if(!match||!match[1]&&!match[2])return reply.code(416).header('Content-Range',`bytes */${file.size}`).send();
  if(!match[1])start=Math.max(0,file.size-Number(match[2]));else {start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=file.size)return reply.code(416).header('Content-Range',`bytes */${file.size}`).send();
  reply.code(206).header('Content-Range',`bytes ${start}-${end}/${file.size}`);
 }
 return reply.header('Content-Length',end-start+1).send(createReadStream(path,{start,end}));
}
