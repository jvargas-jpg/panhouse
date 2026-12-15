import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { approvalArtifacts, approvalRequests, authorDocuments, editorialAssets, capitulos, editorialBlockers, editorialDeliveries, notificaciones, pausas, projectDriveFolders, projectDriveWorkspaces, proyectos, reunionesExtraccion, reunionExtraccionSolicitudes, servicios, users, workItems } from '../db/schema/index.js';
import { withCorporateDrive, type CorporateDriveOperation } from '../modules/integrations/google-drive/corporate.js';
import type { ProjectDriveStorageProvider } from '../modules/integrations/google-drive/provider.js';
import type { EditorialReviewFile, EditorialReviewGuide, EditorialReviewMetadata, EditorialReviewResponse, EditorialReviewVersion, SubmitEditorialReview } from '../../shared/editorialReview.js';
import { authorNotice, ensure, portalAudit, portalProject, decideApproval } from './authorPortal.js';
import { automaticDeadline } from './planning/deadlines.js';
import type { AuthenticatedUser } from './session.js';
import type { Tx } from './tx.js';
import { diaCaracas } from './atencionEspecialista.js';
import { sincronizarCapituloEditorial } from './editorialInterventions.js';
import { crearWorkItemSiNoExiste } from './workItems.js';
import { calcularFechaPautadaFeedbackCapitulo, calcularFechaPautadaFeedbackTripa } from './edicionSla.js';
import {isPrivateEditorialFile,readEditorialPrivateFile,saveEditorialPrivateFile} from './editorialPrivateFiles.js';
import {assertEditorialOwner,ensureEditorialFolder,kitReady,listEditorialAssets} from './editorialAssets.js';
import {allowEarlyMeetingCompletion} from './meetingCompletionPolicy.js';
import {editorialDriveUrl,readEditorialDriveSource} from './editorialFileSource.js';

import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {isOmittedFileId,OMITTED_FILE_PREFIX,omittedFileUrl} from '../../shared/developmentFiles.js';
import {rawChapterScopeFor} from './crudoChapters.js';
import {PRELIMINARY_SLOTS} from '../../shared/editorialAssets.js';
import {crudoManuscriptContext} from './crudoManuscript.js';

const fileSchema=z.object({name:z.string().trim().min(1).max(180),contentBase64:z.string().min(4).max(28_000_000)}).strict();
const titlesSchema=z.array(z.string().trim().min(2).max(200)).min(1).max(5).refine(t=>new Set(t.map(s=>s.toLocaleLowerCase())).size===t.length,'No repitas los títulos propuestos');
export const submitEditorialReviewSchema=z.object({kind:z.enum(['chapter','manuscript','titles']),chapterNumber:z.number().int().min(1).max(200).optional(),expectedVersion:z.number().int().min(0),requestKey:z.string().uuid(),file:fileSchema.optional(),driveUrl:editorialDriveUrl.optional(),omitUpload:z.literal(true).optional(),proposedTitles:titlesSchema.optional(),chaptersConfirmed:z.boolean().optional()}).strict().refine(v=>v.kind==='titles'?!v.file&&!v.driveUrl&&!v.omitUpload:[v.file,v.driveUrl,v.omitUpload].filter(Boolean).length===1,'Selecciona un archivo o un enlace de Drive');
export const editorialDecisionSchema=z.object({decision:z.enum(['approved','changes_requested']),feedback:z.string().trim().max(20000).optional(),selectedTitle:z.string().trim().max(200).optional(),file:fileSchema.optional(),driveUrl:editorialDriveUrl.optional(),omitUpload:z.literal(true).optional()}).strict().refine(v=>[v.file,v.driveUrl,v.omitUpload].filter(Boolean).length<=1,'Selecciona un archivo o un enlace de Drive');
type ReviewRow=typeof approvalRequests.$inferSelect;

async function editorProject(projectId:string,actor:AuthenticatedUser,client:typeof db|Tx=db,lock=false){
  return assertEditorialOwner(projectId,actor,client,lock);
}
export async function projectBlocked(p:typeof proyectos.$inferSelect,client:typeof db|Tx){
  if(['retirado','culminado','stand_by','pausado'].includes(p.estado))return 'El proyecto está cerrado o en pausa.';
  const [pause]=await client.select({id:pausas.id}).from(pausas).where(and(eq(pausas.proyectoId,p.id),sql`${pausas.fechaInicio}<=now()`,sql`(${pausas.fechaFin} IS NULL OR ${pausas.fechaFin}>now())`));
  if(pause)return 'El proyecto está en pausa.';
  const [blocker]=await client.select({reason:editorialBlockers.reason}).from(editorialBlockers).innerJoin(workItems,eq(workItems.id,editorialBlockers.workItemId)).where(and(eq(workItems.proyectoId,p.id),isNull(editorialBlockers.resolvedAt)));
  return blocker?`Resuelve el bloqueo editorial: ${blocker.reason}`:null;
}
async function reviews(projectId:string,client:typeof db|Tx=db){
  return client.select().from(approvalRequests).where(and(eq(approvalRequests.projectId,projectId),sql`${approvalRequests.editorialReview} IS NOT NULL`)).orderBy(desc(approvalRequests.requestedAt),desc(approvalRequests.id));
}
function latest(rows:ReviewRow[],kind:EditorialReviewMetadata['kind'],number?:number){
  return rows.filter(r=>r.editorialReview?.kind===kind&&(kind!=='chapter'||r.editorialReview.chapterNumber===number)).sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0]??null;
}
async function chapterNumbers(projectId:string,client:typeof db|Tx){
  const raw=await rawChapterScopeFor(projectId,client);
  if(raw.applies)return raw.numbers;
  const chapters=await client.select({number:capitulos.numero}).from(capitulos).where(eq(capitulos.proyectoId,projectId));
  const sessions=await client.select({number:reunionesExtraccion.numero}).from(reunionesExtraccion).where(and(eq(reunionesExtraccion.proyectoId,projectId),eq(reunionesExtraccion.tipo,'capitulo')));
  return [...new Set([...chapters,...sessions].map(c=>c.number))].sort((a,b)=>a-b);
}
async function interviewsReady(p:typeof proyectos.$inferSelect,client:typeof db|Tx){
  const [service]=await client.select({code:servicios.codigo}).from(servicios).where(eq(servicios.id,p.servicioId));
  if(service?.code!=='EF')return true;
  const sessions=await client.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,p.id));
  const assets=await client.select({slot:editorialAssets.slot}).from(editorialAssets).where(eq(editorialAssets.projectId,p.id));
  return sessions.some(s=>s.tipo==='capitulo')&&sessions.every(s=>s.realizada&&s.videoUrl&&s.notasGeminiUrl)&&(!sessions.some(s=>s.tipo==='estructura')||assets.some(a=>a.slot==='structure_proposal'));
}
export async function getEditorialReviewGuide(projectId:string,actor:AuthenticatedUser):Promise<EditorialReviewGuide>{
  const p=await editorProject(projectId,actor),rows=await reviews(projectId);
  const files=await db.select({approvalId:approvalArtifacts.approvalId,name:authorDocuments.title,id:authorDocuments.id}).from(approvalArtifacts).innerJoin(authorDocuments,eq(authorDocuments.id,approvalArtifacts.documentId)).where(eq(authorDocuments.projectId,projectId));
  const snapshots=rows.map((r):EditorialReviewVersion=>{
    const file=files.find(f=>f.approvalId===r.id);
    return {id:r.id,status:r.status,metadata:r.editorialReview!,response:r.editorialResponse?{...r.editorialResponse,...(r.editorialResponse.feedbackFile?{feedbackFile:{...r.editorialResponse.feedbackFile,url:`/api/editores/proyectos/${projectId}/revisiones/${r.id}/feedback`}}:{})}:null,
      feedback:r.feedback,requestedAt:r.requestedAt.toISOString(),decidedAt:r.decidedAt?.toISOString()??null,file:file?{name:file.name,url:`/api/editores/proyectos/${projectId}/revisiones/${r.id}/archivo`}:null};
  });
  const snapshot=(r:ReviewRow|null)=>r?snapshots.find(s=>s.id===r.id)!:null;
  const raw=await rawChapterScopeFor(projectId);
  const tripa=await crudoManuscriptContext(projectId);
  const numbers=tripa.applies?[]:await chapterNumbers(projectId,db);
  const chapters=numbers.map(number=>({number,...(raw.applies?{source:raw.chapters.find(c=>c.numero===number)?.crudoAutor??null}:{}),latest:snapshot(latest(rows,'chapter',number)),history:snapshots.filter(r=>r.metadata.kind==='chapter'&&r.metadata.chapterNumber===number).sort((a,b)=>b.metadata.version-a.metadata.version)}));
  const manuscript=snapshot(latest(rows,'manuscript')),titles=snapshot(latest(rows,'titles'));
  const ready=await interviewsReady(p,db),allApproved=chapters.length>0&&chapters.every(c=>c.latest?.status==='approved')&&(!raw.applies||raw.confirmed),assets=await listEditorialAssets(projectId),kitComplete=await kitReady(projectId);
  const [account]=await db.select({id:users.id}).from(users).where(and(eq(users.autorId,p.autorId),eq(users.rol,'autor'),eq(users.activo,true)));
  const [service]=await db.select({code:servicios.codigo}).from(servicios).where(eq(servicios.id,p.servicioId));
  const authors=await db.execute<{names:string}>(sql`SELECT string_agg(a.nombre, ', ' ORDER BY a.nombre) names FROM autores a WHERE a.id=${p.autorId} OR a.id IN (SELECT autor_id FROM proyectos_autores WHERE proyecto_id=${p.id})`);
  const sessions=await db.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,p.id)).orderBy(reunionesExtraccion.numero);
  const changes=await db.select().from(reunionExtraccionSolicitudes).where(and(eq(reunionExtraccionSolicitudes.proyectoId,p.id),eq(reunionExtraccionSolicitudes.estado,'pendiente')));
  return {projectId,title:p.tituloDefinitivo??p.titulo??'Proyecto editorial',authors:authors.rows[0]?.names??p.codigo,serviceCode:service?.code??'',
    ...(raw.applies?{mode:'crudo_chapter' as const,scopeConfirmed:raw.confirmed,rawChaptersComplete:raw.confirmed&&chapters.length>0&&chapters.every(c=>c.source),preliminariesComplete:PRELIMINARY_SLOTS.every(slot=>assets.some(a=>a.slot===slot))}:{}),
    ...(tripa.applies?{mode:'crudo_manuscript' as const,rawManuscript:tripa.source,preliminariesComplete:tripa.preliminariesComplete}:{}),
    currentStep:tripa.applies?manuscript?.status!=='approved'?'manuscript':titles?.status!=='approved'?'titles':'complete':!ready?'interviews':!allApproved?'chapters':!kitComplete?'kit':!manuscript&&!p.audiocapitulosContinuadoEn?'audio':manuscript?.status!=='approved'?'manuscript':titles?.status!=='approved'?'titles':'complete',
    blockedReason:await projectBlocked(p,db),authorHasAccount:!!account,chapters,manuscript,titles,history:snapshots,selectedTitle:titles?.response?.selectedTitle??null,
    assets:assets.map(a=>({...a,omitUpload:isOmittedFileId(a.driveFileId),url:isOmittedFileId(a.driveFileId)?omittedFileUrl(a.driveFileId.slice(OMITTED_FILE_PREFIX.length)):`https://drive.google.com/file/d/${a.driveFileId}/view`,createdAt:a.createdAt.toISOString()})),kitComplete,audioStepContinuedAt:p.audiocapitulosContinuadoEn?.toISOString()??null,
    extraction:service?.code==='EF'&&sessions.length?{allowEarlyCompletion:allowEarlyMeetingCompletion(),sesiones:sessions.filter((s):s is typeof s&{tipo:'estructura'|'capitulo'}=>s.tipo!=='operativa').sort((a,b)=>Number(b.tipo==='estructura')-Number(a.tipo==='estructura')||a.numero-b.numero).map(s=>{
      const c=changes.find(c=>c.reunionId===s.id);
      return {id:s.id,numero:s.numero,tipo:s.tipo,fechaHora:s.fechaHora?.toISOString()??null,duracionMinutos:s.duracionMinutos,realizada:s.realizada,meetUrl:s.meetUrl,videoUrl:s.videoUrl,notasGeminiUrl:s.notasGeminiUrl,
        solicitudCambio:c?.solicitadoPor==='autor'?{id:c.id,fechaHoraPropuesta:c.fechaHoraPropuesta.toISOString(),motivo:c.motivo}:null,
        solicitudCambioPropia:c?.solicitadoPor==='editor'?{id:c.id,fechaHoraPropuesta:c.fechaHoraPropuesta.toISOString()}:null};
    })}:undefined};
}

export async function continueEditorialAudio(projectId:string,actor:AuthenticatedUser){
 return db.transaction(async tx=>{
  const p=await editorProject(projectId,actor,tx,true),blocked=await projectBlocked(p,tx);
  ensure(!blocked,blocked??'El proyecto no está disponible');
  const numbers=await chapterNumbers(projectId,tx),rows=await reviews(projectId,tx);
  const raw=await rawChapterScopeFor(projectId,tx);
  ensure(!raw.applies||raw.confirmed,'El Autor debe confirmar y entregar el último capítulo antes de continuar');
  ensure(numbers.length>0&&numbers.every(number=>latest(rows,'chapter',number)?.status==='approved'),'Completa la aprobación de los capítulos antes de continuar');
  ensure(await kitReady(projectId,tx),'Completa el kit editorial antes de continuar');
  if(!p.audiocapitulosContinuadoEn){
   await tx.update(proyectos).set({audiocapitulosContinuadoEn:new Date()}).where(eq(proyectos.id,projectId));
   await portalAudit(tx,actor.id,projectId,'EDICION_AUDIOCAPITULOS_CONTINUADO',projectId,{});
  }
  return {ok:true};
 });
}

export function decodeFile(file:EditorialReviewFile){
  const ext=file.name.split('.').pop()?.toLowerCase();
  const mimeType=ext?({pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'} as Record<string,string>)[ext]:undefined;
  ensure(mimeType&&!/[\x00-\x1f]/.test(file.name),'Selecciona un documento Word o PDF',400);
  const content=Buffer.from(file.contentBase64,'base64');
  ensure(content.length>0&&content.length<=20*1024*1024&&content.toString('base64')===file.contentBase64,'El documento debe pesar entre 1 byte y 20 MB',400);
  const valid=ext==='pdf'?content.subarray(0,5).toString()==='%PDF-':ext==='docx'?content[0]===0x50&&content[1]===0x4b:content.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex'));
  ensure(valid,'El contenido del archivo no coincide con el formato Word o PDF',400);
  return {content,mimeType,ext:ext!};
}
async function reviewFolder(storage:ProjectDriveStorageProvider,editingId:string,key:string,name:string,number?:number){
  const ensureFolder=async(parent:string,folderKey:string,folderName:string)=>{
    const existing=(await storage.listFolders({parentFolderId:parent})).find(f=>!f.trashed&&f.appProperties.panhouseEditorialReview===folderKey);
    return existing??storage.createFolder({name:folderName,parentFolderId:parent,appProperties:{panhouseEditorialReview:folderKey}});
  };
  const root=await ensureEditorialFolder(storage,editingId,key,name);
  return number===undefined?root:ensureFolder(root.providerFileId,`chapter_${number}`,`Capítulo ${number}`);
}
async function editingFolder(tx:Tx,p:typeof proyectos.$inferSelect,integrationId:string,contextId:string){
  const [workspace]=await tx.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,p.id));
  ensure(workspace?.status==='READY'&&workspace.integrationId===integrationId&&workspace.storageContextId===contextId,'El espacio documental no está listo o cambió la conexión de Drive');
  const [folder]=await tx.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId,workspace.id),eq(projectDriveFolders.key,'EDITING'),eq(projectDriveFolders.status,'READY')));
  ensure(folder?.driveFolderId,'La carpeta de Edición no está disponible');return folder.driveFolderId;
}
async function manuscriptFolder(tx:Tx,projectId:string,storage:ProjectDriveStorageProvider,editingId:string,feedback=false){
  const [folder]=await tx.select({id:projectDriveFolders.driveFolderId}).from(projectDriveFolders).innerJoin(projectDriveWorkspaces,eq(projectDriveWorkspaces.id,projectDriveFolders.workspaceId)).where(and(eq(projectDriveWorkspaces.projectId,projectId),eq(projectDriveFolders.key,feedback?'FULL_MANUSCRIPT_FEEDBACK':'FULL_MANUSCRIPT'),eq(projectDriveFolders.status,'READY')));
  return folder?{providerFileId:folder.id}:reviewFolder(storage,editingId,feedback?'manuscript_feedback':'manuscript_drafts',feedback?'Tripa con feedback':'Tripa completa');
}
async function createReview(tx:Tx,p:typeof proyectos.$inferSelect,workItemId:string,originId:string,metadata:EditorialReviewMetadata,actorId:string,previousId?:string,documentId?:string){
  const label=metadata.kind==='chapter'?`Capítulo ${metadata.chapterNumber}`:metadata.kind==='manuscript'?'Tripa completa':'Títulos propuestos';
  const type=metadata.kind==='chapter'?'capitulo':metadata.kind==='manuscript'?'tripa_completa':'titulos_propuestos';
  const id=randomUUID(),today=diaCaracas(new Date());
  const due=metadata.kind==='titles'?null:await automaticDeadline(tx,p.id,metadata.kind==='chapter'?'chapter_feedback':'manuscript_feedback',new Date().toISOString());
  const [wait]=await tx.insert(workItems).values({proyectoId:p.id,tipo:'aprobacion_autor',businessKey:id,estado:'bloqueado',gateBloqueante:'ESPERANDO_AUTOR',observaciones:label}).returning();
  const [review]=await tx.insert(approvalRequests).values({id,projectId:p.id,authorId:p.autorId,type,title:`${label} · v${metadata.version}`,
    instructions:metadata.kind==='titles'?'Elige uno de los títulos propuestos o pulsa No aprobar para solicitar otras propuestas. Puedes añadir un comentario opcional.':'Revisa esta versión. Puedes aprobarla o subir el documento con tus comentarios para que el Editor prepare una nueva versión.',
    originId,originWorkItemId:workItemId,waitWorkItemId:wait!.id,requestedBy:actorId,previousId,dueAt:due,editorialReview:metadata}).returning();
  if(documentId)await tx.insert(approvalArtifacts).values({approvalId:id,documentId});
  await tx.update(workItems).set({estado:'bloqueado',gateBloqueante:'ESPERANDO_AUTOR',fechaFinReal:null}).where(eq(workItems.id,workItemId));
  await authorNotice(tx,p.autorId,p.id,metadata.kind==='chapter'?`Tienes un capítulo que revisar: ${label} v${metadata.version}.`:metadata.kind==='titles'?'Tienes títulos propuestos para elegir.':`Tienes una nueva versión de la tripa completa para revisar: v${metadata.version}.`,`/autor/aprobaciones/${id}`,`approval:${id}`);
  await portalAudit(tx,actorId,p.id,'APROBACION_AUTOR_CREADA',id,{type,version:metadata.version,chapter:metadata.chapterNumber});
  return review!;
}
export async function submitEditorialReview(projectId:string,input:SubmitEditorialReview,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
  input=submitEditorialReviewSchema.parse(input);
  if(input.omitUpload)assertDevelopmentFileOmission();
  await editorProject(projectId,actor);
  if(input.file)decodeFile(input.file);
  if(input.kind==='titles')titlesSchema.parse(input.proposedTitles);
  return operate(async({integration,storage})=>db.transaction(async tx=>{
    const p=await editorProject(projectId,actor,tx,true);
    const tripa=await crudoManuscriptContext(projectId,tx);
    if(tripa.applies){
      ensure(input.kind!=='chapter','Crudo Tripa se edita y aprueba como un libro completo',400);
      ensure(tripa.source,'Espera a que el Autor entregue su tripa completa');
      ensure(tripa.preliminariesComplete,'Espera los preliminares del Autor o su confirmación de que están incluidos en la tripa');
    }
    const rows=await reviews(projectId,tx),repeated=rows.find(r=>r.editorialReview?.requestKey===input.requestKey);
    if(repeated){
      ensure(repeated.editorialReview?.kind===input.kind&&repeated.editorialReview.chapterNumber===input.chapterNumber,'Esta clave de envío ya pertenece a otra entrega');
      return {id:repeated.id,version:repeated.editorialReview!.version};
    }
    ensure(!await projectBlocked(p,tx),'El proyecto tiene un bloqueo o está en pausa');
    ensure(await interviewsReady(p,tx),'Completa las entrevistas, sus grabaciones y sus notas antes de subir capítulos');
    const current=latest(rows,input.kind,input.chapterNumber);
    ensure((current?.editorialReview?.version??0)===input.expectedVersion,'La revisión cambió. Actualiza la guía antes de enviar otra versión');
    ensure(!current||['changes_requested','cancelled'].includes(current.status),'Esta entrega ya está aprobada o está esperando al Autor');
    if(input.kind==='titles'){
      ensure(!input.file,'Las propuestas de títulos se escriben en la lista, sin adjuntar un archivo',400);
      if(current)ensure(input.proposedTitles?.some(t=>!current.editorialReview?.proposedTitles?.some(old=>old.toLocaleLowerCase()===t.toLocaleLowerCase())),'Propón al menos un título diferente a los que el Autor no aprobó',400);
    }
    const [account]=await tx.select({id:users.id}).from(users).where(and(eq(users.autorId,p.autorId),eq(users.rol,'autor'),eq(users.activo,true)));
    ensure(account,'El Autor necesita una cuenta activa en su portal. Solicita al Especialista que lo invite.');
    const editingId=await editingFolder(tx,p,integration.id,integration.storageContextId);
    let workItemId:string,originId:string;
    if(input.kind==='chapter'){
      ensure(input.chapterNumber,'Indica el número del capítulo',400);
      ensure(!latest(rows,'manuscript'),'La revisión de la tripa completa ya comenzó');
      let [chapter]=await tx.select().from(capitulos).where(and(eq(capitulos.proyectoId,p.id),eq(capitulos.numero,input.chapterNumber)));
      const raw=await rawChapterScopeFor(p.id,tx);
      if(raw.applies)ensure(chapter?.crudoAutor,'Espera a que el Autor entregue el crudo de este capítulo antes de editarlo');
      if(!chapter)[chapter]=await tx.insert(capitulos).values({proyectoId:p.id,numero:input.chapterNumber}).returning();
      const today=diaCaracas(new Date());
      await tx.update(capitulos).set({fechaInicioEditor:chapter!.fechaInicioEditor??today,fechaEntregaEditor:today,fechaEnvioAutor:today,fechaRespuestaReal:null,fechaPautadaFeedback:calcularFechaPautadaFeedbackCapitulo(today)}).where(eq(capitulos.id,chapter!.id));
      const sync=await sincronizarCapituloEditorial(tx,chapter!.id,'editor',true);ensure(sync,'No se pudo preparar el capítulo');
      workItemId=sync.workItemId;originId=chapter!.id;
    }else{
      const raw=await rawChapterScopeFor(p.id,tx);
      ensure(!raw.applies||raw.confirmed&&raw.numbers.length>0&&raw.numbers.every(n=>raw.chapters.some(c=>c.numero===n&&c.crudoAutor)),'El Autor debe entregar todos sus capítulos y confirmar el último antes de revisar la tripa');
      const numbers=await chapterNumbers(p.id,tx);
      if(!tripa.applies)ensure(numbers.length>0&&numbers.every(n=>latest(rows,'chapter',n)?.status==='approved'),'Todos los capítulos deben estar aprobados por el Autor');
      if(input.kind==='manuscript'){
       ensure(input.chaptersConfirmed===true,tripa.applies?'Confirma que la tripa editada incluye los preliminares del Autor':'Confirma que la tripa incluye todos los capítulos aprobados',400);
       if(!tripa.applies){ensure(await kitReady(p.id,tx),'Completa el kit editorial y los preliminares antes de enviar la tripa');ensure(p.audiocapitulosContinuadoEn||latest(rows,'manuscript'),'Abre Audiocapítulos y pulsa Continuar antes de enviar la tripa');}
      }
      else ensure(latest(rows,'manuscript')?.status==='approved','El Autor debe aprobar la tripa completa antes de elegir el título');
      workItemId=await crearWorkItemSiNoExiste(tx,{proyectoId:p.id,tipo:'edicion',businessKey:'tripa_completa'});originId=workItemId;
    }
    const [work]=await tx.select().from(workItems).where(eq(workItems.id,workItemId));
    ensure(!work?.gateBloqueante||work.gateBloqueante==='ESPERANDO_AUTOR','Resuelve el bloqueo editorial antes de enviar al Autor');
    ensure(!rows.some(r=>r.originWorkItemId===workItemId&&r.status==='pending'),'Ya existe una revisión pendiente del Autor');
    const version=(current?.editorialReview?.version??0)+1;
    const decoded=input.kind==='titles'||input.omitUpload?null:decodeFile(input.file??await readEditorialDriveSource(input.driveUrl!,storage));
    let documentId:string|undefined;
    if(input.omitUpload){
      const applied=input.kind==='chapter'&&current?.status==='changes_requested';
      if(input.kind==='chapter')await reviewFolder(storage,editingId,applied?'chapter_feedback_applied':'chapter_edited',applied?'Capítulos con feedback aplicado':'Capítulos editados',input.chapterNumber);
      else await manuscriptFolder(tx,p.id,storage,editingId);
      await portalAudit(tx,actor.id,p.id,'EDICION_DOCUMENTO_OMITIDO_DESARROLLO',workItemId,{kind:input.kind,version});
    }
    if(decoded){
      ensure(storage.uploadFile&&storage.pinAuthorRevision,'Drive no permite guardar y conservar esta versión');
      const applied=input.kind==='chapter'&&current?.status==='changes_requested';
      const name=`${input.kind==='chapter'?`Capítulo ${input.chapterNumber}`:'Tripa completa'} v${version}.${decoded.ext}`;
      const stored=input.kind==='manuscript'?{...await saveEditorialPrivateFile(decoded.content),mimeType:decoded.mimeType}:await(async()=>{
        const folder=await reviewFolder(storage,editingId,applied?'chapter_feedback_applied':'chapter_edited',applied?'Capítulos con feedback aplicado':'Capítulos editados',input.chapterNumber);
        const file=await storage.uploadFile!({name,mimeType:decoded.mimeType,parentFolderId:folder.providerFileId,content:decoded.content});
        return {driveFileId:file.providerFileId,...await storage.pinAuthorRevision!(file.providerFileId)};
      })();
      const [document]=await tx.insert(authorDocuments).values({projectId:p.id,authorId:p.autorId,title:name,version:`v${version}`,...stored,sharedBy:actor.id}).returning();
      documentId=document!.id;
      if(input.kind==='chapter')await tx.insert(editorialDeliveries).values({projectId:p.id,workItemId,submittedBy:actor.id,driveFileId:stored.driveFileId,driveUrl:`https://drive.google.com/file/d/${stored.driveFileId}/view`,observaciones:`${name}${applied?' · Feedback aplicado':''} enviado al Autor`});
    }
    const review=await createReview(tx,p,workItemId,originId,{kind:input.kind,version,requestKey:input.requestKey,...(input.omitUpload?{omitUpload:true as const}:{}),...(input.kind==='chapter'?{chapterNumber:input.chapterNumber}:{}),...(input.proposedTitles?{proposedTitles:input.proposedTitles}:{})},actor.id,current?.id,documentId);
    return {id:review.id,version};
  }));
}

export async function decideEditorialReview(id:string,input:z.infer<typeof editorialDecisionSchema>,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
  input=editorialDecisionSchema.parse(input);
  if(input.omitUpload)assertDevelopmentFileOmission();
  const [initial]=await db.select().from(approvalRequests).where(eq(approvalRequests.id,id));ensure(initial?.editorialReview,'Revisión editorial no encontrada',404);
  await portalProject(initial.projectId,actor);ensure(actor.rol==='autor'&&initial.authorId===actor.autorId,'Revisión no encontrada',404);
  ensure(initial.status==='pending','Esta decisión ya está registrada');
  const metadata=initial.editorialReview;
  ensure(metadata.kind==='titles'||!input.selectedTitle,'La elección de título corresponde a la revisión de títulos',400);
  if(input.decision==='approved')ensure(!input.file&&!input.driveUrl&&!input.omitUpload,'Aprueba el documento o sube comentarios, no ambas acciones',400);
  if(metadata.kind==='titles'){
    ensure(!input.file&&!input.driveUrl&&!input.omitUpload,'Los títulos se responden eligiendo una propuesta o con un comentario',400);
    if(input.decision==='approved')ensure(input.selectedTitle&&metadata.proposedTitles?.includes(input.selectedTitle),'Elige uno de los títulos propuestos',400);
  }else if(input.decision==='changes_requested')ensure(input.file||input.driveUrl||input.omitUpload,'Sube el documento con tus comentarios antes de enviarlo al Editor',400);
  const response:EditorialReviewResponse={...(input.omitUpload?{omitUpload:true as const}:{}),...(input.selectedTitle?{selectedTitle:input.selectedTitle}:{})};
  if(metadata.kind==='manuscript')return operate(async({integration,storage})=>db.transaction(async tx=>{
    const p=await portalProject(initial.projectId,actor,tx,true);
    const [current]=await tx.select().from(approvalRequests).where(eq(approvalRequests.id,id));ensure(current?.status==='pending','Esta decisión ya está registrada');
    ensure(!await projectBlocked(p,tx),'El proyecto está bloqueado o en pausa');
    if(input.file||input.driveUrl){
      const decoded=decodeFile(input.file??await readEditorialDriveSource(input.driveUrl!,storage)),stored=await saveEditorialPrivateFile(decoded.content);
      response.feedbackFile={id:stored.driveFileId,revisionId:stored.revisionId,mimeType:decoded.mimeType,name:`Tripa completa v${metadata.version} con feedback.${decoded.ext}`,url:''};
    }
    if(input.decision==='approved'&&metadata.omitUpload){
      assertDevelopmentFileOmission();
      const editingId=await editingFolder(tx,p,integration.id,integration.storageContextId);
      await manuscriptFolder(tx,p.id,storage,editingId);
      await portalAudit(tx,actor.id,p.id,'EDICION_TRIPA_APROBADA_SIN_ARCHIVO_DESARROLLO',id,{});
    }else if(input.decision==='approved'){
      const [source]=await tx.select({d:authorDocuments}).from(approvalArtifacts).innerJoin(authorDocuments,eq(authorDocuments.id,approvalArtifacts.documentId)).where(eq(approvalArtifacts.approvalId,id));ensure(source,'Documento no encontrado');
      const bytes=isPrivateEditorialFile(source.d.driveFileId)?await readEditorialPrivateFile(source.d.driveFileId):await storage.readAuthorRevision!(source.d.driveFileId,source.d.revisionId);
      const editingId=await editingFolder(tx,p,integration.id,integration.storageContextId),folder=await manuscriptFolder(tx,p.id,storage,editingId);
      ensure(storage.uploadFile,'Drive no permite guardar la tripa aprobada');
      const file=await storage.uploadFile({name:source.d.title.replace(/(\.[^.]+)$/,' aprobada$1'),mimeType:source.d.mimeType,parentFolderId:folder.providerFileId,content:bytes});
      await tx.insert(editorialDeliveries).values({projectId:p.id,workItemId:current.originWorkItemId,submittedBy:current.requestedBy,driveFileId:file.providerFileId,driveUrl:`https://drive.google.com/file/d/${file.providerFileId}/view`,observaciones:`Tripa completa v${metadata.version} aprobada por el Autor`});
      await tx.update(proyectos).set({manuscritoUrl:`https://drive.google.com/file/d/${file.providerFileId}/view`}).where(eq(proyectos.id,p.id));
    }
    return decideApproval(id,{decision:input.decision,feedback:input.feedback,editorialResponse:response},actor,tx);
  }));
  if(!input.file&&!input.driveUrl&&!input.omitUpload)return decideApproval(id,{decision:input.decision,feedback:input.feedback,editorialResponse:response},actor);
  return operate(async({integration,storage})=>db.transaction(async tx=>{
    const p=await portalProject(initial.projectId,actor,tx,true);
    const [current]=await tx.select().from(approvalRequests).where(eq(approvalRequests.id,id));ensure(current?.status==='pending','Esta decisión ya está registrada');
    ensure(!await projectBlocked(p,tx),'El proyecto está bloqueado o en pausa');
    const decoded=input.omitUpload?null:decodeFile(input.file??await readEditorialDriveSource(input.driveUrl!,storage));
    const editingId=await editingFolder(tx,p,integration.id,integration.storageContextId);
    if(!input.omitUpload)ensure(storage.uploadFile&&storage.pinAuthorRevision,'Drive no permite guardar esta revisión');
    const chapter=metadata.kind==='chapter';
    const folder=chapter?await reviewFolder(storage,editingId,'chapter_feedback','Capítulos con feedback',metadata.chapterNumber):await manuscriptFolder(tx,p.id,storage,editingId,true);
    if(!decoded){
      await portalAudit(tx,actor.id,p.id,'EDICION_FEEDBACK_OMITIDO_DESARROLLO',id,{});
      return decideApproval(id,{decision:input.decision,feedback:input.feedback,editorialResponse:response},actor,tx);
    }
    const name=`${chapter?`Capítulo ${metadata.chapterNumber}`:'Tripa completa'} v${metadata.version} con feedback.${decoded.ext}`;
    const file=await storage.uploadFile!({name,mimeType:decoded.mimeType,parentFolderId:folder.providerFileId,content:decoded.content});
    const revision=await storage.pinAuthorRevision!(file.providerFileId);
    response.feedbackFile={id:file.providerFileId,name,url:`https://drive.google.com/file/d/${file.providerFileId}/view`,mimeType:revision.mimeType,revisionId:revision.revisionId};
    return decideApproval(id,{decision:input.decision,feedback:input.feedback,editorialResponse:response},actor,tx);
  }));
}

// Called inside the same transaction as the canonical author decision.
export async function applyEditorialReviewDecision(tx:Tx,r:ReviewRow,p:typeof proyectos.$inferSelect){
  const metadata=r.editorialReview;if(!metadata)return;
  const approved=r.status==='approved';
  if(metadata.kind==='chapter'){
    await tx.update(capitulos).set({fechaRespuestaReal:diaCaracas(new Date())}).where(eq(capitulos.id,r.originId));
    const numbers=await chapterNumbers(p.id,tx),rows=await reviews(p.id,tx);
    const raw=await rawChapterScopeFor(p.id,tx);
    if(approved&&(!raw.applies||raw.confirmed)&&numbers.length>0&&numbers.every(n=>latest(rows,'chapter',n)?.status==='approved')){
      const nextId=await crearWorkItemSiNoExiste(tx,{proyectoId:p.id,tipo:'edicion',businessKey:'tripa_completa'});
      await tx.update(workItems).set({estado:'en_progreso'}).where(and(eq(workItems.id,nextId),eq(workItems.estado,'pendiente')));
    }
  }
  if(metadata.kind==='titles'&&approved){
    ensure(r.editorialResponse?.selectedTitle&&metadata.proposedTitles?.includes(r.editorialResponse.selectedTitle),'Elige un título propuesto',400);
    await tx.update(proyectos).set({tituloDefinitivo:r.editorialResponse.selectedTitle}).where(eq(proyectos.id,p.id));
    await tx.update(workItems).set({estado:'completado',gateBloqueante:null,fechaFinReal:diaCaracas(new Date())}).where(eq(workItems.id,r.originWorkItemId));
    await tx.update(workItems).set({estado:'completado',gateBloqueante:null,fechaFinReal:diaCaracas(new Date())}).where(and(eq(workItems.proyectoId,p.id),eq(workItems.tipo,'edicion'),eq(workItems.businessKey,'default')));
  }
  if(p.editorId)await tx.insert(notificaciones).values({proyectoId:p.id,rolDestino:'editor',usuarioDestinoId:p.editorId,
    mensaje:approved?`El Autor aprobó ${r.title}.${metadata.kind==='manuscript'?' Envía entre 1 y 5 propuestas de título.':''}`:metadata.kind==='titles'?'El Autor no aprobó ningún título. Envía nuevas propuestas.':`Tienes feedback del Autor para ${r.title}. Descarga sus comentarios y sube la siguiente versión.`,
    targetPath:`/?vista=mi-trabajo&guideProject=${p.id}`});
}

export async function editorialReviewContent(projectId:string,reviewId:string,feedback:boolean,actor:AuthenticatedUser){
  await editorProject(projectId,actor);
  const [review]=await db.select().from(approvalRequests).where(and(eq(approvalRequests.id,reviewId),eq(approvalRequests.projectId,projectId)));
  ensure(review?.editorialReview,'Revisión no encontrada',404);
  let file:{driveFileId:string;revisionId:string;mimeType:string;title:string};
  if(feedback){const f=review.editorialResponse?.feedbackFile;ensure(f,'Feedback no encontrado',404);file={driveFileId:f.id,revisionId:f.revisionId,mimeType:f.mimeType,title:f.name};}
  else{
    const [document]=await db.select({d:authorDocuments}).from(approvalArtifacts).innerJoin(authorDocuments,eq(authorDocuments.id,approvalArtifacts.documentId)).where(and(eq(approvalArtifacts.approvalId,reviewId),isNull(authorDocuments.revokedAt)));
    ensure(document,'Documento no encontrado',404);file=document.d;
  }
  const content=isPrivateEditorialFile(file.driveFileId)?await readEditorialPrivateFile(file.driveFileId):await withCorporateDrive(async({storage})=>{ensure(storage.readAuthorRevision,'La revisión no está disponible');return storage.readAuthorRevision(file.driveFileId,file.revisionId);});
  await editorProject(projectId,actor);
  return {content,mimeType:file.mimeType,name:file.title};
}
