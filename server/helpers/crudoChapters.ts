import {and,eq,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db/client.js';
import {approvalRequests,capitulos,fichasTrazabilidad,notificaciones,projectAssignments,proyectos,reunionesExtraccion,reunionExtraccionSolicitudes,servicios} from '../db/schema/index.js';
import type {AuthenticatedUser} from './session.js';
import type {Tx} from './tx.js';
import {ensure,portalProject,portalAudit} from './authorPortal.js';
import {assertEditorialOwner,editorialEditingFolder,ensureEditorialFolder} from './editorialAssets.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import {editorialDriveUrl,readEditorialDriveSource} from './editorialFileSource.js';
import {decodeFile,projectBlocked} from './editorialReview.js';
import {sincronizarCapituloEditorial} from './editorialInterventions.js';
import {isCrudoChapter,rawChapterScope,type EditorialWelcomeMeeting,type RawChapterSubmission} from '../../shared/crudoChapter.js';
import {omittedFileId} from '../../shared/developmentFiles.js';
import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {listEditorialAssets} from './editorialAssets.js';
import {PRELIMINARY_SLOTS} from '../../shared/editorialAssets.js';
import type {CrudoAuthorProgress} from '../../shared/crudoChapter.js';

export async function crudoChapterContext(projectId:string,client:typeof db|Tx=db){
 const [row]=await client.select({code:servicios.codigo,subtype:fichasTrazabilidad.ingresoServicioSubtipoCrudo,agreed:fichasTrazabilidad.capitulosPactados})
  .from(proyectos).innerJoin(servicios,eq(servicios.id,proyectos.servicioId)).leftJoin(fichasTrazabilidad,eq(fichasTrazabilidad.proyectoId,proyectos.id)).where(eq(proyectos.id,projectId));
 return {applies:isCrudoChapter(row?.code,row?.subtype),agreed:row?.agreed};
}
export async function rawChapterScopeFor(projectId:string,client:typeof db|Tx=db){
 const context=await crudoChapterContext(projectId,client);
 const chapters=await client.select().from(capitulos).where(eq(capitulos.proyectoId,projectId));
 return {...rawChapterScope(chapters,context.agreed),chapters,applies:context.applies};
}
export async function welcomeMeeting(projectId:string,client:typeof db|Tx=db):Promise<EditorialWelcomeMeeting|null>{
 const [m]=await client.select().from(reunionesExtraccion).where(and(eq(reunionesExtraccion.proyectoId,projectId),eq(reunionesExtraccion.tipo,'operativa')));
 if(!m)return null;
 const [change]=await client.select().from(reunionExtraccionSolicitudes).where(and(eq(reunionExtraccionSolicitudes.reunionId,m.id),eq(reunionExtraccionSolicitudes.estado,'pendiente')));
 return {id:m.id,fechaHora:m.fechaHora?.toISOString()??null,duracionMinutos:m.duracionMinutos,meetUrl:m.meetUrl,realizada:m.realizada,
  ...(change?{change:{id:change.id,proposedBy:change.solicitadoPor,fechaHora:change.fechaHoraPropuesta.toISOString(),motivo:change.motivo}}:{})};
}
export const rawChapterSchema=z.object({number:z.number().int().min(1).max(200),requestKey:z.string().uuid(),finalChapter:z.boolean().optional(),
 file:z.object({name:z.string().trim().min(1).max(180),contentBase64:z.string().min(4).max(28_000_000)}).strict().optional(),driveUrl:editorialDriveUrl.optional(),omitUpload:z.literal(true).optional(),
}).strict().refine(v=>[v.file,v.driveUrl,v.omitUpload].filter(Boolean).length===1,'Selecciona un documento Word o PDF');
export async function authorRawChapters(projectId:string,actor:AuthenticatedUser):Promise<CrudoAuthorProgress>{
 ensure(actor.rol==='autor','Acceso no autorizado',403);const p=await portalProject(projectId,actor);
 const scope=await rawChapterScopeFor(projectId);ensure(scope.applies,'Este proyecto no corresponde a Crudo Capítulo',400);
 const rows=await db.select().from(approvalRequests).where(and(eq(approvalRequests.projectId,projectId),sql`${approvalRequests.editorialReview}->>'kind'='chapter'`));
 const chapters=scope.numbers.map(number=>{
  const source=scope.chapters.find(c=>c.numero===number)?.crudoAutor??null;
  const review=rows.filter(r=>r.editorialReview?.chapterNumber===number).sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
  return {number,source,state:review?.status??(source?'received':'awaiting_source'),approvalId:review?.id??null};
 });
 const rawChaptersComplete=scope.confirmed&&chapters.length>0&&chapters.every(c=>c.source);
 const nextNumber=rawChaptersComplete?null:scope.confirmed?chapters.find(c=>!c.source)?.number??null:(chapters.at(-1)?.number??0)+1;
 const [manuscript]=await db.select({id:approvalRequests.id}).from(approvalRequests).where(and(eq(approvalRequests.projectId,projectId),sql`${approvalRequests.editorialReview}->>'kind'='manuscript'`));
 const blockedReason=await projectBlocked(p,db);
 const assets=await listEditorialAssets(projectId);
 return {scopeConfirmed:scope.confirmed,chapters,nextNumber,rawChaptersComplete,blockedReason,
  canSubmit:!blockedReason&&!manuscript&&nextNumber!==null&&(nextNumber===1||chapters.find(c=>c.number===nextNumber-1)?.state==='approved'),
  canSubmitPreliminaries:!blockedReason&&!manuscript&&rawChaptersComplete,
  preliminaries:assets.filter(a=>PRELIMINARY_SLOTS.includes(a.slot)).map(a=>({...a,createdAt:a.createdAt.toISOString(),url:`/api/autor/projects/${projectId}/preliminaries/${a.id}/content`}))};
}
export async function submitRawChapter(projectId:string,input:z.infer<typeof rawChapterSchema>,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 input=rawChapterSchema.parse(input);ensure(actor.rol==='autor','Solo el Autor puede entregar sus capítulos',403);
 await portalProject(projectId,actor);if(input.omitUpload)assertDevelopmentFileOmission();if(input.file)decodeFile(input.file);
 return operate(async({integration,storage})=>db.transaction(async tx=>{
  const p=await portalProject(projectId,actor,tx,true),scope=await rawChapterScopeFor(projectId,tx);
  ensure(scope.applies,'Este proyecto no corresponde a Crudo Capítulo',400);
  ensure(!await projectBlocked(p,tx),'El proyecto está cerrado o en pausa');
  const previous=scope.chapters.find(c=>c.numero===input.number);
  if(previous?.crudoAutor?.requestKey===input.requestKey)return previous.crudoAutor;
  ensure(!previous?.crudoAutor,'Este capítulo ya fue entregado; los ajustes se envían en su revisión');
  ensure(!scope.chapters.some(c=>c.crudoAutor?.requestKey===input.requestKey),'Esta entrega ya pertenece a otro capítulo');
  ensure(!previous?.fechaEntregaEditor,'La edición de este capítulo ya fue entregada');
  ensure(!scope.confirmed||scope.numbers.includes(input.number),'El capítulo supera el alcance confirmado');
  const next=scope.numbers.find(number=>!scope.chapters.find(c=>c.numero===number)?.crudoAutor)??(scope.numbers.at(-1)??0)+1;
  ensure(input.number===next,'Entrega los capítulos en orden, uno por uno');
  if(input.number>1){
   const decisions=await tx.select().from(approvalRequests).where(and(eq(approvalRequests.projectId,p.id),sql`${approvalRequests.editorialReview}->>'kind'='chapter'`));
   const previousReview=decisions.filter(r=>r.editorialReview?.chapterNumber===input.number-1).sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
   ensure(previousReview?.status==='approved','Aprueba la versión editada del capítulo anterior antes de entregar el siguiente');
  }
  if(input.finalChapter)ensure(!scope.confirmed||input.number===Math.max(...scope.numbers),'El último capítulo debe coincidir con el alcance confirmado');
  const [manuscript]=await tx.select({id:approvalRequests.id}).from(approvalRequests).where(and(eq(approvalRequests.projectId,p.id),sql`${approvalRequests.editorialReview}->>'kind'='manuscript'`));
  ensure(!manuscript,'La revisión de la tripa completa ya comenzó');
  const editing=await editorialEditingFolder(p.id,integration,tx);
  let source:RawChapterSubmission;
  if(input.omitUpload)source={requestKey:input.requestKey,fileId:omittedFileId(input.requestKey),name:`Capítulo ${input.number} · Crudo del Autor`,mimeType:'application/pdf',revisionId:'omitted',submittedAt:new Date().toISOString(),submittedBy:actor.id,omitUpload:true};
  else{
   const decoded=decodeFile(input.file??await readEditorialDriveSource(input.driveUrl!,storage));
   ensure(storage.uploadFile&&storage.pinAuthorRevision,'Drive no permite conservar esta entrega');
   const folder=await ensureEditorialFolder(storage,editing,'RAW_AUTHOR_CHAPTERS','Capítulos crudos del Autor');
   const name=`Capítulo ${input.number} · Crudo del Autor.${decoded.ext}`;
   const file=await storage.uploadFile({name,mimeType:decoded.mimeType,parentFolderId:folder.providerFileId,content:decoded.content});
   const pinned=await storage.pinAuthorRevision(file.providerFileId);
   source={requestKey:input.requestKey,fileId:file.providerFileId,name,mimeType:pinned.mimeType,revisionId:pinned.revisionId,submittedAt:new Date().toISOString(),submittedBy:actor.id};
  }
  if(input.finalChapter)source.finalChapter=true;
  let chapter=previous;
  if(chapter)await tx.update(capitulos).set({crudoAutor:source}).where(eq(capitulos.id,chapter.id));
  else [chapter]=await tx.insert(capitulos).values({proyectoId:p.id,numero:input.number,crudoAutor:source}).returning();
  await sincronizarCapituloEditorial(tx,chapter!.id,'crear');
  const [assignment]=await tx.select().from(projectAssignments).where(and(eq(projectAssignments.proyectoId,p.id),eq(projectAssignments.tipo,'editor'),sql`${projectAssignments.workItemId} IS NULL AND ${projectAssignments.finalizadoEn} IS NULL`));
  const editor=assignment?.usuarioId??p.editorId;
  if(editor)await tx.insert(notificaciones).values({proyectoId:p.id,rolDestino:'editor',usuarioDestinoId:editor,mensaje:`El Autor entregó el crudo del capítulo ${input.number}.`,targetPath:`/?vista=mi-trabajo&guideProject=${p.id}`});
  await portalAudit(tx,actor.id,p.id,'CAPITULO_CRUDO_AUTOR_ENTREGADO',chapter!.id,{number:input.number,requestKey:input.requestKey,finalChapter:!!input.finalChapter});
  return source;
 }));
}
export async function rawChapterContent(projectId:string,number:number,actor:AuthenticatedUser){
 if(actor.rol==='editor')await assertEditorialOwner(projectId,actor);else {ensure(actor.rol==='autor','Acceso no autorizado',403);await portalProject(projectId,actor);}
 const [chapter]=await db.select().from(capitulos).where(and(eq(capitulos.proyectoId,projectId),eq(capitulos.numero,number)));
 const source=chapter?.crudoAutor;ensure(source&&!source.omitUpload,'Documento no encontrado',404);
 const content=await withCorporateDrive(async({storage})=>{ensure(storage.readAuthorRevision,'La revisión no está disponible');return storage.readAuthorRevision(source.fileId,source.revisionId);});
 return {content,name:source.name,mimeType:source.mimeType};
}
