import {and,eq,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db/client.js';
import {approvalRequests,editorialAssets,fichasTrazabilidad,notificaciones,projectAssignments,proyectos,servicios,users} from '../db/schema/index.js';
import type {AuthenticatedUser} from './session.js';
import type {Tx} from './tx.js';
import {ensure,portalAudit,portalProject} from './authorPortal.js';
import {assertEditorialOwner,editorialEditingFolder,ensureEditorialFolder} from './editorialAssets.js';
import {decodeFile,projectBlocked} from './editorialReview.js';
import {editorialDriveUrl,readEditorialDriveSource} from './editorialFileSource.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import {isCrudoManuscript,type RawManuscriptSubmission,type CrudoManuscriptProgress} from '../../shared/crudoManuscript.js';
import {PRELIMINARY_SLOTS} from '../../shared/editorialAssets.js';
import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {isOmittedFileId,omittedFileId} from '../../shared/developmentFiles.js';

export async function crudoManuscriptContext(projectId:string,client:typeof db|Tx=db){
 const [row]=await client.select({code:servicios.codigo,subtype:fichasTrazabilidad.ingresoServicioSubtipoCrudo,source:proyectos.crudoTripaAutor}).from(proyectos).innerJoin(servicios,eq(servicios.id,proyectos.servicioId)).leftJoin(fichasTrazabilidad,eq(fichasTrazabilidad.proyectoId,proyectos.id)).where(eq(proyectos.id,projectId));
 const assets=await client.select({slot:editorialAssets.slot}).from(editorialAssets).innerJoin(users,eq(users.id,editorialAssets.uploadedBy)).where(and(eq(editorialAssets.projectId,projectId),eq(users.rol,'autor')));
 const preliminariesComplete=!!row?.source?.preliminariesIncluded||PRELIMINARY_SLOTS.every(slot=>assets.some(a=>a.slot===slot));
 return {applies:isCrudoManuscript(row?.code,row?.subtype),source:row?.source??null,preliminariesComplete};
}
export const rawManuscriptSchema=z.object({requestKey:z.string().uuid(),preliminariesIncluded:z.boolean(),file:z.object({name:z.string().trim().min(1).max(180),contentBase64:z.string().min(4).max(28_000_000)}).strict().optional(),driveUrl:editorialDriveUrl.optional(),omitUpload:z.literal(true).optional()}).strict().refine(v=>[v.file,v.driveUrl,v.omitUpload].filter(Boolean).length===1,'Selecciona tu tripa completa en Word o PDF');

export async function authorRawManuscript(projectId:string,actor:AuthenticatedUser):Promise<CrudoManuscriptProgress>{
 ensure(actor.rol==='autor','Acceso no autorizado',403);const p=await portalProject(projectId,actor);
 const context=await crudoManuscriptContext(projectId);ensure(context.applies,'Este proyecto no corresponde a Crudo Tripa',400);
 const rows=await db.select().from(approvalRequests).where(and(eq(approvalRequests.projectId,projectId),sql`${approvalRequests.editorialReview} IS NOT NULL`));
 const latest=(kind:string)=>rows.filter(r=>r.editorialReview?.kind===kind).sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
 const review=latest('manuscript'),titles=latest('titles'),blockedReason=await projectBlocked(p,db);
 const assets=await db.select({asset:editorialAssets}).from(editorialAssets).innerJoin(users,eq(users.id,editorialAssets.uploadedBy)).where(and(eq(editorialAssets.projectId,projectId),eq(users.rol,'autor'))).orderBy(sql`${editorialAssets.createdAt} desc`);
 return {source:context.source,preliminariesComplete:context.preliminariesComplete,blockedReason,canSubmit:!blockedReason&&!context.source&&!review,
  canSubmitPreliminaries:!blockedReason&&!review&&!context.source?.preliminariesIncluded,
  preliminaries:assets.map(a=>a.asset).filter(a=>PRELIMINARY_SLOTS.includes(a.slot)).map(a=>({...a,omitUpload:isOmittedFileId(a.driveFileId),createdAt:a.createdAt.toISOString(),url:`/api/autor/projects/${projectId}/preliminaries/${a.id}/content`})),
  review:review?{id:review.id,status:review.status,version:review.editorialReview!.version}:null,selectedTitle:titles?.status==='approved'?titles.editorialResponse?.selectedTitle??null:null};
}
export async function submitRawManuscript(projectId:string,input:z.infer<typeof rawManuscriptSchema>,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 input=rawManuscriptSchema.parse(input);ensure(actor.rol==='autor','Solo el Autor puede entregar la tripa original',403);await portalProject(projectId,actor);
 if(input.omitUpload)assertDevelopmentFileOmission();if(input.file)decodeFile(input.file);
 return operate(async({integration,storage})=>db.transaction(async tx=>{
  const p=await portalProject(projectId,actor,tx,true),context=await crudoManuscriptContext(projectId,tx);
  ensure(context.applies,'Este proyecto no corresponde a Crudo Tripa',400);ensure(!await projectBlocked(p,tx),'El proyecto está cerrado, bloqueado o en pausa');
  if(context.source?.requestKey===input.requestKey)return context.source;
  ensure(!context.source,'La tripa original ya fue entregada. Envía los ajustes desde su revisión');
  const [review]=await tx.select({id:approvalRequests.id}).from(approvalRequests).where(and(eq(approvalRequests.projectId,projectId),sql`${approvalRequests.editorialReview} IS NOT NULL`));
  ensure(!review,'La revisión editorial ya comenzó');
  const editing=await editorialEditingFolder(projectId,integration,tx);
  let source:RawManuscriptSubmission;
  if(input.omitUpload)source={requestKey:input.requestKey,fileId:omittedFileId(input.requestKey),name:'Tripa original del Autor',mimeType:'application/pdf',revisionId:'omitted',submittedBy:actor.id,submittedAt:new Date().toISOString(),preliminariesIncluded:input.preliminariesIncluded,omitUpload:true};
  else{
   const decoded=decodeFile(input.file??await readEditorialDriveSource(input.driveUrl!,storage));
   ensure(storage.uploadFile&&storage.pinAuthorRevision,'Drive no permite conservar esta entrega');
   const folder=await ensureEditorialFolder(storage,editing,'RAW_AUTHOR_MANUSCRIPT','Tripa original del Autor'),name=`Tripa original del Autor.${decoded.ext}`;
   const file=await storage.uploadFile({name,mimeType:decoded.mimeType,parentFolderId:folder.providerFileId,content:decoded.content}),pin=await storage.pinAuthorRevision(file.providerFileId);
   source={requestKey:input.requestKey,fileId:file.providerFileId,name,mimeType:pin.mimeType,revisionId:pin.revisionId,submittedBy:actor.id,submittedAt:new Date().toISOString(),preliminariesIncluded:input.preliminariesIncluded};
  }
  await tx.update(proyectos).set({crudoTripaAutor:source}).where(eq(proyectos.id,projectId));
  const [assignment]=await tx.select({id:projectAssignments.usuarioId}).from(projectAssignments).where(and(eq(projectAssignments.proyectoId,projectId),eq(projectAssignments.tipo,'editor'),sql`${projectAssignments.workItemId} IS NULL AND ${projectAssignments.finalizadoEn} IS NULL`));
  if(assignment?.id??p.editorId)await tx.insert(notificaciones).values({proyectoId:projectId,rolDestino:'editor',usuarioDestinoId:assignment?.id??p.editorId,mensaje:'El Autor entregó su tripa completa para edición.',targetPath:`/?vista=mi-trabajo&guideProject=${projectId}`});
  await portalAudit(tx,actor.id,projectId,'TRIPA_CRUDA_AUTOR_ENTREGADA',projectId,{requestKey:input.requestKey,preliminariesIncluded:input.preliminariesIncluded});
  const {synchronizePlanning}=await import('./planning/synchronize.js');await synchronizePlanning(tx,projectId,'TRIPA_CRUDA_AUTOR_ENTREGADA');
  return source;
 }));
}
export async function rawManuscriptContent(projectId:string,actor:AuthenticatedUser){
 if(actor.rol==='editor')await assertEditorialOwner(projectId,actor);else{ensure(actor.rol==='autor','Acceso no autorizado',403);await portalProject(projectId,actor);}
 const context=await crudoManuscriptContext(projectId),source=context.source;ensure(context.applies&&source&&!source.omitUpload,'Documento no encontrado',404);
 const content=await withCorporateDrive(async({storage})=>{ensure(storage.readAuthorRevision,'La revisión no está disponible');return storage.readAuthorRevision(source.fileId,source.revisionId);});
 return {content,name:source.name,mimeType:source.mimeType};
}
