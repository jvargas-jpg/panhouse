import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { bookCovers } from '../db/schema/index.js';
import { ensure, portalProject } from './authorPortal.js';
import type { AuthenticatedUser } from './session.js';
import type { Readable } from 'node:stream';
import { removePrivateMedia, savePrivateMedia } from './privateMedia.js';
async function approvedCoverKeys(projectId:string){
 const r=await db.execute(sql`SELECT key FROM (
  SELECT 'design:'||v.id AS key,v.aprobada_autor_en AS at FROM diseno_versiones v JOIN disenos d ON d.id=v.diseno_id WHERE d.proyecto_id=${projectId} AND d.tipo='cubierta_extendida' AND v.aprobada_autor_en IS NOT NULL AND (v.feedback_en IS NULL OR v.feedback_en<v.aprobada_autor_en)
  UNION ALL SELECT 'concept:'||fp.id,fp.fecha_aprobada_autor::timestamptz FROM ficha_diseno_propuestas fp JOIN fichas_trazabilidad f ON f.id=fp.ficha_id WHERE f.proyecto_id=${projectId} AND fp.fecha_aprobada_autor IS NOT NULL AND fp.estado='Aprobada por autor'
  UNION ALL SELECT 'legacy:'||md5(propuesta_portada_url),updated_at FROM proyectos WHERE id=${projectId} AND portada_decision_autor='aprobada' AND propuesta_portada_url IS NOT NULL
 ) approvals ORDER BY (key LIKE 'legacy:%'),at DESC,key DESC`);
 return r.rows.map(row=>String(row.key));
}
async function approvalKey(projectId:string){return (await approvedCoverKeys(projectId))[0];}
export async function currentBookCover(projectId:string){
 const keys=await approvedCoverKeys(projectId);if(!keys.length)return null;
 const [cover]=await db.select().from(bookCovers).where(and(eq(bookCovers.projectId,projectId),inArray(bookCovers.approvalKey,keys))).orderBy(desc(bookCovers.createdAt),desc(bookCovers.id)).limit(1);return cover??null;
}
export async function authorCoverUrls(ids:string[]){
 const entries=await Promise.all(ids.map(async id=>{const cover=await currentBookCover(id);return [id,cover?'/api/autor/projects/'+id+'/cover?v='+cover.id:null] as const;}));return new Map(entries);
}
export async function bookCoverStatus(projectId:string,actor:AuthenticatedUser){
 await portalProject(projectId,actor);const key=await approvalKey(projectId),cover=await currentBookCover(projectId);
 return {canUpload:actor.rol==='especialista'&&!!key,reason:key?'Sube la imagen frontal de la portada aprobada. Se verá en el libro del Autor.':'La portada debe estar aprobada por el Autor antes de subir su imagen.',url:cover?'/api/proyectos/'+projectId+'/book-cover/image?v='+cover.id:null,uploadedAt:cover?.createdAt??null};
}
export async function uploadBookCover(projectId:string,actor:AuthenticatedUser,input:Readable,name:string,mime:string){
 await portalProject(projectId,actor);ensure(actor.rol==='especialista','Acceso no autorizado',403);const key=await approvalKey(projectId);ensure(key,'Primero se necesita la aprobación de la portada por el Autor',409);
 const file=await savePrivateMedia(input,name,mime,true);
 try{
  await portalProject(projectId,actor);ensure(await approvalKey(projectId)===key,'La aprobación cambió mientras se subía la imagen. Revisa la portada vigente.',409);
  await db.transaction(async tx=>{await tx.insert(bookCovers).values({...file,projectId,uploadedBy:actor.id,approvalKey:key});await tx.execute(sql`SELECT pg_notify('panhouse_author_portal',${JSON.stringify({projectId})})`);});
 }catch(e){await removePrivateMedia(file.storageKey);throw e;}
 return bookCoverStatus(projectId,actor);
}
