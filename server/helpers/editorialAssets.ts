import {and,desc,eq,isNull,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db/client.js';
import {approvalRequests,editorialAssets,projectAssignments,projectDriveFolders,projectDriveWorkspaces,proyectos,reunionesExtraccion,servicios,users} from '../db/schema/index.js';
import {EDITORIAL_SLOTS,KIT_SLOTS,PRELIMINARY_SLOTS,type EditorialAssetSlot} from '../../shared/editorialAssets.js';
import {ensure,portalAudit,portalProject} from './authorPortal.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import type {ProjectDriveStorageProvider} from '../modules/integrations/google-drive/provider.js';
import type {AuthenticatedUser} from './session.js';
import type {Tx} from './tx.js';
import {editorialDriveUrl,readEditorialDriveSource} from './editorialFileSource.js';

import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {omittedFileId} from '../../shared/developmentFiles.js';

const keys=Object.keys(EDITORIAL_SLOTS) as [EditorialAssetSlot,...EditorialAssetSlot[]];
export const editorialAssetUploadSchema=z.object({slot:z.enum(keys),chapterNumber:z.number().int().min(1).max(200).optional(),requestKey:z.string().uuid(),file:z.object({name:z.string().min(1).max(180),contentBase64:z.string().min(4).max(70_000_000)}).strict().optional(),driveUrl:editorialDriveUrl.optional(),omitUpload:z.literal(true).optional()}).strict().refine(v=>[v.file,v.driveUrl,v.omitUpload].filter(Boolean).length===1,'Selecciona un archivo, un enlace de Drive o la opción de desarrollo');
export async function assertEditorialOwner(projectId:string,actor:AuthenticatedUser,tx:typeof db|Tx=db,lock=false){
 ensure(actor.rol==='editor','Esta acción corresponde al Editor',403);
 const q=tx.select().from(proyectos).where(eq(proyectos.id,projectId));const [p]=await(lock?q.for('update'):q);
 const [assignment]=await tx.select().from(projectAssignments).where(and(eq(projectAssignments.proyectoId,projectId),eq(projectAssignments.tipo,'editor'),isNull(projectAssignments.workItemId))).orderBy(desc(projectAssignments.asignadoEn),desc(projectAssignments.id));
 ensure(p&&(assignment?!assignment.finalizadoEn&&assignment.usuarioId===actor.id:p.editorId===actor.id),'Proyecto no encontrado o asignado a otro Editor',404);
 return p;
}
export async function ensureEditorialFolder(storage:ProjectDriveStorageProvider,parent:string,key:string,name:string){
 const alias=({chapter_edited:'EDITING_OUTPUT',chapter_feedback:'EDITING_FEEDBACK',chapter_feedback_applied:'EDITING_FEEDBACK_APPLIED'} as Record<string,string>)[key]??key;
 const existing=(await storage.listFolders({parentFolderId:parent})).find(f=>!f.trashed&&(f.appProperties.panhouseEditorialReview===key||f.appProperties.key===key||f.appProperties.panhouseFolderKey===alias||f.name===name));
 return existing??storage.createFolder({name,parentFolderId:parent,appProperties:{panhouseEditorialReview:key,key}});
}
export async function editorialEditingFolder(projectId:string,integration:{id:string;storageContextId:string},tx:typeof db|Tx=db){
 const [ws]=await tx.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,projectId));
 ensure(ws?.status==='READY'&&ws.integrationId===integration.id&&ws.storageContextId===integration.storageContextId,'El espacio documental no está listo o cambió la conexión');
 const [folder]=await tx.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId,ws.id),eq(projectDriveFolders.key,'EDITING'),eq(projectDriveFolders.status,'READY')));
 ensure(folder?.driveFolderId,'La carpeta de Edición no está disponible');return folder.driveFolderId;
}
export async function setupEditorialFolders(projectId:string,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 await assertEditorialOwner(projectId,actor);
 return operate(async({integration,storage})=>{
  const editing=await editorialEditingFolder(projectId,integration);
  const [structure]=await db.select({id:reunionesExtraccion.id}).from(reunionesExtraccion).where(and(eq(reunionesExtraccion.proyectoId,projectId),eq(reunionesExtraccion.tipo,'estructura')));
  if(structure)await ensureEditorialFolder(storage,editing,'ESTRUCTURA','Estructura de capítulos');
  await assertEditorialOwner(projectId,actor);return {ok:true};
 });
}
export async function listEditorialAssets(projectId:string){return db.select().from(editorialAssets).where(eq(editorialAssets.projectId,projectId)).orderBy(desc(editorialAssets.createdAt),desc(editorialAssets.id));}
export async function kitReady(projectId:string,tx:typeof db|Tx=db){
 const {crudoChapterContext}=await import('./crudoChapters.js'),context=await crudoChapterContext(projectId,tx);
 const assets=await tx.select({slot:editorialAssets.slot,role:users.rol}).from(editorialAssets).innerJoin(users,eq(users.id,editorialAssets.uploadedBy)).where(eq(editorialAssets.projectId,projectId));
 return KIT_SLOTS.every(slot=>assets.some(a=>a.slot===slot&&(!context.applies||!PRELIMINARY_SLOTS.includes(slot)||a.role==='autor')));
}
export async function uploadEditorialAsset(projectId:string,input:z.infer<typeof editorialAssetUploadSchema>,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 input=editorialAssetUploadSchema.parse(input);if(input.omitUpload)assertDevelopmentFileOmission();
 const author=actor.rol==='autor';
 const {rawChapterScopeFor}=await import('./crudoChapters.js');
 const {crudoManuscriptContext}=await import('./crudoManuscript.js');
 const authorize=async(tx:typeof db|Tx=db,lock=false)=>{
  const p=author?await portalProject(projectId,actor,tx,lock):await assertEditorialOwner(projectId,actor,tx,lock);
  const scope=await rawChapterScopeFor(projectId,tx);
  const tripa=await crudoManuscriptContext(projectId,tx);
  if(author){
   ensure((scope.applies||tripa.applies)&&PRELIMINARY_SLOTS.includes(input.slot),'Solo puedes entregar los preliminares de tu proyecto Crudo',403);
   ensure(input.chapterNumber===undefined,'Los preliminares corresponden al libro completo',400);
   if(scope.applies)ensure(scope.confirmed&&scope.numbers.length>0&&scope.numbers.every(n=>scope.chapters.some(c=>c.numero===n&&c.crudoAutor)),'Entrega todos tus capítulos y confirma el último antes de enviar los preliminares');
   if(tripa.applies)ensure(!tripa.source?.preliminariesIncluded,'Los preliminares ya están incluidos en la tripa entregada');
  }else if(scope.applies||tripa.applies)ensure(!PRELIMINARY_SLOTS.includes(input.slot),'Los preliminares de Crudo los entrega el Autor',403);
  return p;
 };
 await authorize();
 return operate(async({integration,storage})=>db.transaction(async tx=>{
  const p=await authorize(tx,true);const {projectBlocked}=await import('./editorialReview.js');ensure(!await projectBlocked(p,tx),'El proyecto está cerrado, bloqueado o en pausa');
  const [retry]=await tx.select().from(editorialAssets).where(and(eq(editorialAssets.projectId,projectId),eq(editorialAssets.requestKey,input.requestKey)));if(retry){ensure(retry.slot===input.slot&&retry.chapterNumber===(input.chapterNumber??null),'La clave corresponde a otra entrega');return retry;}
  const sessions=await tx.select().from(reunionesExtraccion).where(eq(reunionesExtraccion.proyectoId,projectId));
  const decisions=await tx.select().from(approvalRequests).where(eq(approvalRequests.projectId,projectId));
  if(input.slot==='structure_proposal')ensure(!decisions.some(r=>r.editorialReview?.kind==='chapter'),'La revisión de capítulos ya comenzó; la estructura queda conservada');
  if(KIT_SLOTS.includes(input.slot))ensure(!decisions.some(r=>r.editorialReview?.kind==='manuscript'),'La tripa ya está en revisión; los preliminares de esta entrega quedan conservados');
  const source=input.omitUpload?null:input.file??await readEditorialDriveSource(input.driveUrl!,storage,50*1024**2);
  if(source){
  ensure(!/[\\/\x00-\x1f]/.test(source.name),'Nombre de archivo inválido',400);
  const content=Buffer.from(source.contentBase64,'base64');ensure(content.length>0&&content.length<=50*1024*1024&&content.toString('base64')===source.contentBase64,'Archivo inválido o mayor de 50 MB',400);
  }
  const editing=await editorialEditingFolder(projectId,integration,tx);let parent=editing,approvedVersion:number|null=null;
  if(input.slot==='structure_proposal'){
   const structure=sessions.find(s=>s.tipo==='estructura');
   ensure(structure,'Este proyecto no tiene reunión de estructura');
   ensure(structure.realizada,'Realiza primero la reunión de estructura antes de subir la propuesta');
   parent=(await ensureEditorialFolder(storage,editing,'ESTRUCTURA','Estructura de capítulos')).providerFileId;
  }else{
   const [service]=await tx.select({code:servicios.codigo}).from(servicios).where(eq(servicios.id,p.servicioId));
   ensure(service?.code!=='EF'||sessions.length>0&&sessions.every(s=>s.realizada&&s.videoUrl&&s.notasGeminiUrl),'Completa todas las extracciones antes de subir documentos');
   if(input.slot==='audio'){
    ensure(input.chapterNumber,'Selecciona el capítulo aprobado',400);
    const rows=await tx.select().from(approvalRequests).where(and(eq(approvalRequests.projectId,projectId),eq(approvalRequests.type,'capitulo')));
    const latest=rows.filter(r=>r.editorialReview?.kind==='chapter'&&r.editorialReview.chapterNumber===input.chapterNumber).sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
    ensure(latest?.status==='approved','El audiocapítulo debe corresponder a la última versión aprobada por el Autor');
    approvedVersion=latest.editorialReview!.version;
    ensure(!source||/\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i.test(source.name),'Selecciona un archivo de audio',400);
    parent=(await ensureEditorialFolder(storage,editing,'AUDIOCHAPTERS','Audiocapítulos')).providerFileId;
   }else{
    parent=(await ensureEditorialFolder(storage,editing,'EDITORIAL_KIT','Kit editorial')).providerFileId;
    if(EDITORIAL_SLOTS[input.slot].folder==='preliminaries')parent=(await ensureEditorialFolder(storage,parent,'PRELIMINARIES','Preliminares')).providerFileId;
   }
  }
  const existing=await tx.select({version:editorialAssets.version}).from(editorialAssets).where(and(eq(editorialAssets.projectId,projectId),eq(editorialAssets.slot,input.slot),input.chapterNumber?eq(editorialAssets.chapterNumber,input.chapterNumber):isNull(editorialAssets.chapterNumber)));
  const version=existing.reduce((n,a)=>Math.max(n,a.version),0)+1;
  const ext=source?.name.includes('.')?source.name.split('.').pop()!.toLowerCase():'';
  const name=`${EDITORIAL_SLOTS[input.slot].label}${input.slot==='audio'?' '+input.chapterNumber+' · Capítulo v'+approvedVersion:''} v${version}${ext?'.'+ext:''}`;
  const mimeType=({pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',ogg:'audio/ogg',txt:'text/plain'} as Record<string,string>)[ext]??'application/octet-stream';
  let driveFileId=omittedFileId(parent);
  if(source){
   ensure(storage.uploadFile,'Drive no permite subir archivos');
   const file=await storage.uploadFile({name,mimeType,parentFolderId:parent,content:Buffer.from(source.contentBase64,'base64')});
   driveFileId=file.providerFileId;
  }
  const [asset]=await tx.insert(editorialAssets).values({projectId,slot:input.slot,chapterNumber:input.chapterNumber??null,version,name,mimeType,driveFileId,uploadedBy:actor.id,requestKey:input.requestKey}).returning();
  await portalAudit(tx,actor.id,projectId,input.omitUpload?'EDICION_DOCUMENTO_OMITIDO_DESARROLLO':'EDICION_DOCUMENTO_CARGADO',asset!.id,{slot:input.slot,version,chapterNumber:input.chapterNumber,approvedChapterVersion:approvedVersion});
  await tx.execute(sql`select pg_notify('panhouse_author_portal',${JSON.stringify({projectId})})`);return asset!;
 }));
}
export async function authorPreliminaryContent(projectId:string,assetId:string,actor:AuthenticatedUser){
 ensure(actor.rol==='autor','Acceso no autorizado',403);await portalProject(projectId,actor);
 const [asset]=await db.select().from(editorialAssets).where(and(eq(editorialAssets.id,assetId),eq(editorialAssets.projectId,projectId)));
 ensure(asset&&PRELIMINARY_SLOTS.includes(asset.slot),'Documento no encontrado',404);
 const source=await withCorporateDrive(async({storage})=>readEditorialDriveSource(`https://drive.google.com/file/d/${asset.driveFileId}/view`,storage,50*1024**2));
 return {name:asset.name,mimeType:asset.mimeType,content:Buffer.from(source.contentBase64,'base64')};
}
