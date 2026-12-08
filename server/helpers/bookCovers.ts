import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { bookCovers, creativeWorkflowFiles, direccionesCreativas, fichaDisenoPropuestas, projectDriveFolders, projectDriveWorkspaces, proyectos } from '../db/schema/index.js';
import { ensure, portalProject } from './authorPortal.js';
import type { AuthenticatedUser } from './session.js';
import type { Readable } from 'node:stream';
import { privateMediaStream, removePrivateMedia, savePrivateMedia } from './privateMedia.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import {approvedCoverFolder} from './approvedCoverDrive.js';
async function approvedCoverKeys(projectId:string){
 const r=await db.execute(sql`SELECT key FROM (
  SELECT 'design:'||v.id AS key,v.aprobada_autor_en AS at FROM diseno_versiones v JOIN disenos d ON d.id=v.diseno_id WHERE d.proyecto_id=${projectId} AND d.tipo='cubierta_extendida' AND v.aprobada_autor_en IS NOT NULL AND (v.feedback_en IS NULL OR v.feedback_en<v.aprobada_autor_en)
  UNION ALL SELECT 'concept:'||fp.id,fp.fecha_aprobada_autor::timestamptz FROM ficha_diseno_propuestas fp JOIN fichas_trazabilidad f ON f.id=fp.ficha_id WHERE f.proyecto_id=${projectId} AND fp.fecha_aprobada_autor IS NOT NULL AND fp.estado='Aprobada por autor'
  UNION ALL SELECT 'legacy:'||md5(propuesta_portada_url),updated_at FROM proyectos WHERE id=${projectId} AND portada_decision_autor='aprobada' AND propuesta_portada_url IS NOT NULL
 ) approvals ORDER BY (key LIKE 'legacy:%'),at DESC,key DESC`);
 return r.rows.map(row=>String(row.key));
}
async function approvalKey(projectId:string){return (await approvedCoverKeys(projectId))[0];}
async function isCreativeLeaderForProject(projectId:string,userId:string){
 const r=await db.execute(sql`SELECT 1 FROM project_assignments pa JOIN direcciones_creativas dc ON dc.work_item_id=pa.work_item_id JOIN work_items wi ON wi.id=dc.work_item_id WHERE wi.proyecto_id=${projectId} AND pa.tipo='lider_creativo' AND pa.usuario_id=${userId} AND pa.finalizado_en IS NULL LIMIT 1`);
 return r.rows.length>0;
}
// El Líder Creativo no pasa por portalProject (ese helper solo conoce
// autor/especialista/jefe_area): se valida con su propia asignación
// activa de dirección creativa sobre el proyecto.
export async function ensureCoverAccess(projectId:string,actor:AuthenticatedUser){
 if(actor.rol==='lider_creativo'){ensure(await isCreativeLeaderForProject(projectId,actor.id),'Proyecto no encontrado',404);return;}
 await portalProject(projectId,actor);
}
export async function currentBookCover(projectId:string){
 const keys=await approvedCoverKeys(projectId);if(!keys.length)return null;
 const [cover]=await db.select().from(bookCovers).where(and(eq(bookCovers.projectId,projectId),inArray(bookCovers.approvalKey,keys))).orderBy(desc(bookCovers.createdAt),desc(bookCovers.id)).limit(1);return cover??null;
}
export async function authorCoverUrls(ids:string[]){
 const entries=await Promise.all(ids.map(async id=>{const cover=await currentBookCover(id);return [id,cover?'/api/autor/projects/'+id+'/cover?v='+cover.id:null] as const;}));return new Map(entries);
}
const UPLOADER_ROLES=['especialista','lider_creativo'] as const;
export async function bookCoverStatus(projectId:string,actor:AuthenticatedUser){
 await ensureCoverAccess(projectId,actor);const key=await approvalKey(projectId),cover=await currentBookCover(projectId);
 const canUpload=(UPLOADER_ROLES as readonly string[]).includes(actor.rol)&&!!key;
 return {canUpload,canArchive:canUpload&&cover?.approvalKey===key&&!cover.driveUrl,archiveRequired:!!cover&&!cover.driveUrl,reason:key?'Sube la imagen frontal de la portada aprobada. Se guardará en Diseño → Portada aprobada, junto al PDF, y actualizará el mockup del Autor.':'La portada debe estar aprobada por el Autor antes de subir su imagen.',url:cover?'/api/proyectos/'+projectId+'/book-cover/image?v='+cover.id:null,driveUrl:cover?.driveUrl??null,uploadedAt:cover?.createdAt??null};
}
/** Recupera las imágenes cargadas antes del archivo en Drive, sin volver a pedir el original. */
export async function archiveExistingBookCover(projectId:string,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 await ensureCoverAccess(projectId,actor);ensure((UPLOADER_ROLES as readonly string[]).includes(actor.rol),'Acceso no autorizado',403);
 const cover=await currentBookCover(projectId);ensure(cover,'No hay una imagen guardada para archivar',404);
 ensure(cover.approvalKey===await approvalKey(projectId),'La imagen guardada corresponde a otra aprobación. Sube la imagen vigente.',409);
 if(cover.driveUrl)return bookCoverStatus(projectId,actor);
 const source=privateMediaStream(cover.storageKey);
 try{return await uploadBookCover(projectId,actor,source,cover.name,cover.mime,operate);}finally{source.destroy();}
}
export async function uploadBookCover(projectId:string,actor:AuthenticatedUser,input:Readable,name:string,mime:string,operate:CorporateDriveOperation=withCorporateDrive){
 await ensureCoverAccess(projectId,actor);ensure((UPLOADER_ROLES as readonly string[]).includes(actor.rol),'Acceso no autorizado',403);const key=await approvalKey(projectId);ensure(key,'Primero se necesita la aprobación de la portada por el Autor',409);
 const file=await savePrivateMedia(input,name,mime,true);
 try{
  await operate(async({integration,storage})=>{
   const [workspace]=await db.select().from(projectDriveWorkspaces).where(and(eq(projectDriveWorkspaces.projectId,projectId),eq(projectDriveWorkspaces.status,'READY')));
   ensure(workspace&&workspace.integrationId===integration.id&&workspace.storageContextId===integration.storageContextId,'El espacio de Drive del proyecto no está disponible.');
   const [design]=await db.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId,workspace.id),eq(projectDriveFolders.key,'DESIGN'),eq(projectDriveFolders.status,'READY')));
   ensure(design,'La carpeta de Diseño no está disponible.');ensure(storage.uploadFile,'La conexión no admite subir archivos.');
   const folder=await approvedCoverFolder(storage,projectId,design.driveFolderId),content=privateMediaStream(file.storageKey);
   let remoteId:string|undefined;
   try{
    const saved=await storage.uploadFile({name:file.name,mimeType:file.mime,content,parentFolderId:folder,appProperties:{panhouseProjectId:projectId,panhouseApprovalKey:key,panhouseAsset:'approved_cover_image'}});remoteId=saved.providerFileId;
    ensure(remoteId,'Drive no confirmó la imagen de portada.');const driveUrl=saved.webViewLink??'https://drive.google.com/file/d/'+remoteId+'/view';
    await db.transaction(async tx=>{
     await tx.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,projectId)).for('update');
     await ensureCoverAccess(projectId,actor);ensure(await approvalKey(projectId)===key,'La aprobación cambió mientras se subía la imagen. Revisa la portada vigente.',409);
     await tx.insert(bookCovers).values({...file,projectId,uploadedBy:actor.id,approvalKey:key,driveUrl});
     if(key.startsWith('concept:')){
      const [proposal]=await tx.select().from(fichaDisenoPropuestas).where(eq(fichaDisenoPropuestas.id,key.slice('concept:'.length)));
      if(proposal?.direccionCreativaId){
       const files=await tx.select().from(creativeWorkflowFiles).where(and(eq(creativeWorkflowFiles.proposalId,proposal.id),eq(creativeWorkflowFiles.mimeType,'application/pdf'))),pdf=files.find(f=>f.driveUrl&&proposal.enlace?.includes(f.id));
       if(pdf)await tx.update(direccionesCreativas).set({resultadoFinal:'aprobado',recursoImagenUrl:driveUrl,recursoConceptoPdfUrl:pdf.driveUrl}).where(and(eq(direccionesCreativas.id,proposal.direccionCreativaId),sql`${direccionesCreativas.fechaBriefAprobadoAutor} IS NOT NULL`));
      }
     }
     await tx.execute(sql`SELECT pg_notify('panhouse_author_portal',${JSON.stringify({projectId})})`);
    });
   }catch(error){if(remoteId)await storage.deleteFileOrFolder(remoteId).catch(()=>{});throw error;}
   finally{content.destroy();}
  });
 }catch(e){await removePrivateMedia(file.storageKey);throw e;}
 return bookCoverStatus(projectId,actor);
}
