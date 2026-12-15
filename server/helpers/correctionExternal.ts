import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {and,desc,eq,isNull,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db/client.js';
import {approvalRequests,approvalArtifacts,authorDocuments,autores,authorMailOutbox,contratosCorreccion,correcciones,externalCorrectionContracts,notificaciones,pausas,projectDriveFolders,projectDriveWorkspaces,proyectos,servicios,users,workItems} from '../db/schema/index.js';
import {env} from '../config/env.js';
import {ensure,portalAudit} from './authorPortal.js';
import {obtenerEspecialistaActual} from './carga.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import {isPrivateEditorialFile,readEditorialPrivateFile} from './editorialPrivateFiles.js';
import {editorialDriveUrl,readEditorialDriveSource} from './editorialFileSource.js';
import {decodeFile} from './editorialReview.js';
import {countDocumentPages} from './documentPages.js';
import {crearWorkItemSiNoExiste} from './workItems.js';
import {diaCaracas} from './atencionEspecialista.js';
import {assertDevelopmentFileOmission} from './developmentFiles.js';
import {omittedFileId} from '../../shared/developmentFiles.js';
import {CONTRACT_TYPES,DESIGN_SERVICES,EXTERNAL_CONTRACTORS,CORRECTION_FILE_LABELS,contractEndDate,type CorrectionContractSnapshot,type CorrectionStoredFile,type CorrectionFileSlot,type CorrectionContractStatus} from '../../shared/correctionContract.js';
import type {AuthenticatedUser} from './session.js';
import type {Tx} from './tx.js';
import type {ProjectDriveStorageProvider} from '../modules/integrations/google-drive/provider.js';

export const CONTRACT_RECIPIENT='jvargas@editorialpanhouse.com';
export const correctionContractSchema=z.object({requestKey:z.string().uuid(),approvalId:z.string().uuid(),contractTypes:z.array(z.enum(CONTRACT_TYPES)).min(1).max(CONTRACT_TYPES.length).refine(v=>new Set(v).size===v.length),contractor:z.enum(EXTERNAL_CONTRACTORS),designService:z.enum(DESIGN_SERVICES).nullable().optional(),subtitle:z.string().trim().max(500),days:z.number().int().min(1).max(5),startDate:z.string().date(),observations:z.string().trim().max(10000).default('')}).strict().refine(v=>v.contractTypes.includes('Diseño editorial')?!!v.designService:!v.designService,'Selecciona un tipo de servicio solo cuando contrates Diseño editorial');
export const correctionExternalFileSchema=z.object({requestKey:z.string().uuid(),file:z.object({name:z.string().min(1).max(180),contentBase64:z.string().min(4).max(28_000_000)}).strict().optional(),driveUrl:editorialDriveUrl.optional(),omitUpload:z.literal(true).optional()}).strict().refine(v=>[v.file,v.driveUrl,v.omitUpload].filter(Boolean).length===1,'Selecciona un archivo o un enlace de Drive');
type ExternalRow=typeof externalCorrectionContracts.$inferSelect;
const pageCache=new Map<string,number>();
function signature(row:ExternalRow,purpose:'talento'|'corrector'){
 const secret=process.env.PANHOUSE_EXTERNAL_LINK_SECRET;
 ensure(secret&&secret.length>=32||env.NODE_ENV!=='production','Configura PANHOUSE_EXTERNAL_LINK_SECRET para habilitar los enlaces externos',503);
 return createHmac('sha256',secret||'panhouse-development:'+env.PAYMENT_SSO_SECRET).update(`external-correction:v1:${row.contractId}:${purpose}:${row.linkNonce}`).digest('hex');
}
export function externalCorrectionUrl(row:ExternalRow,purpose:'talento'|'corrector'){
 return new URL(`/externo/${purpose==='talento'?'contrato':'correccion'}#${row.contractId}.${signature(row,purpose)}`,env.APP_FRONTEND_URL).href;
}
async function owner(projectId:string,actor:AuthenticatedUser,tx:typeof db|Tx=db,lock=false,readOnly=false){
 const query=tx.select().from(proyectos).where(eq(proyectos.id,projectId));const [p]=await(lock?query.for('update'):query);
 ensure(p,'Proyecto no encontrado',404);ensure(readOnly&&actor.rol==='jefe_area'||actor.rol==='especialista'&&await obtenerEspecialistaActual(projectId,p.especialistaId,tx)===actor.id,'Este proyecto corresponde a otro Especialista',403);
 if(!readOnly)ensure(!['culminado','retirado','pausado','stand_by'].includes(p.estado),'El proyecto está cerrado o en pausa');
 if(!readOnly)ensure(!(await tx.select({id:pausas.id}).from(pausas).where(and(eq(pausas.proyectoId,p.id),sql`${pausas.fechaInicio}<=now()`,sql`(${pausas.fechaFin} is null or ${pausas.fechaFin}>now())`)))[0],'El proyecto está en pausa');return p;
}
async function approved(projectId:string,tx:typeof db|Tx=db){
 const [p]=await tx.select({source:proyectos.selloTripaAutor,code:servicios.codigo}).from(proyectos).innerJoin(servicios,eq(servicios.id,proyectos.servicioId)).where(eq(proyectos.id,projectId));
 if(p?.code==='SE'){
  const s=p.source;ensure(s,'El Autor debe entregar la tripa completa y el título para Sello Editorial');
  if(s.omitUpload)assertDevelopmentFileOmission();
  return {referenceId:s.requestKey,version:1,sourceKind:'author' as const,document:s.omitUpload?null:{id:null,driveFileId:s.fileId,revisionId:s.revisionId,title:s.name,mimeType:s.mimeType}};
 }
 const rows=await tx.select().from(approvalRequests).where(and(eq(approvalRequests.projectId,projectId),eq(approvalRequests.status,'approved'),sql`${approvalRequests.editorialReview}->>'kind'='manuscript'`));
 const review=rows.sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];ensure(review,'El Autor debe aprobar la tripa completa antes de solicitar el contrato');
 const [document]=await tx.select({d:authorDocuments}).from(approvalArtifacts).innerJoin(authorDocuments,eq(authorDocuments.id,approvalArtifacts.documentId)).where(and(eq(approvalArtifacts.approvalId,review.id),isNull(authorDocuments.revokedAt)));
 if(!document){ensure(review.editorialReview?.omitUpload,'No se encontró el archivo de la tripa aprobada');assertDevelopmentFileOmission();}
 return {referenceId:review.id,version:review.editorialReview!.version,sourceKind:'editorial_approval' as const,document:document?.d??null};
}
async function readSource(d:{driveFileId:string;revisionId:string},storage:ProjectDriveStorageProvider){
 if(isPrivateEditorialFile(d.driveFileId))return readEditorialPrivateFile(d.driveFileId);
 ensure(storage.readAuthorRevision,'Drive no permite leer la versión aprobada',503);return storage.readAuthorRevision(d.driveFileId,d.revisionId);
}
async function pages(content:Buffer,name:string){const key=createHash('sha256').update(content).digest('hex');if(pageCache.has(key))return pageCache.get(key)!;const n=await countDocumentPages(content,name);if(pageCache.size>=128)pageCache.delete(pageCache.keys().next().value!);pageCache.set(key,n);return n;}
async function names(projectId:string,actor:AuthenticatedUser,tx:typeof db|Tx=db){
 const [specialist]=await tx.select({name:users.nombre}).from(users).where(eq(users.id,actor.id));
 const authors=await tx.execute<{name:string}>(sql`select string_agg(a.nombre, ', ' order by a.nombre) name from autores a where a.id=(select autor_id from proyectos where id=${projectId}) or a.id in(select autor_id from proyectos_autores where proyecto_id=${projectId})`);
 return {specialist:specialist?.name??actor.nombre,author:authors.rows[0]?.name??''};
}
export async function correctionContractContext(projectId:string,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 const p=await owner(projectId,actor),source=await approved(projectId),labels=await names(projectId,actor);
 ensure(p.tituloDefinitivo,'Falta el título definitivo aprobado del libro');
 const total=source.document?await operate(async({storage})=>pages(await readSource(source.document!,storage),source.document!.title)):null;
 return {...labels,title:p.tituloDefinitivo,subtitle:p.subtituloDefinitivo??'',pages:total,approvalId:source.referenceId,approvedVersion:source.version,sourceKind:source.sourceKind,developmentOmitted:!source.document};
}
async function correctionFolder(projectId:string,integration:{id:string;storageContextId:string},tx:typeof db|Tx=db){
 const [ws]=await tx.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,projectId));
 ensure(ws?.status==='READY'&&ws.integrationId===integration.id&&ws.storageContextId===integration.storageContextId,'Las carpetas del proyecto no están listas o cambió la conexión de Drive');
 const [folder]=await tx.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId,ws.id),eq(projectDriveFolders.key,'CORRECTION'),eq(projectDriveFolders.status,'READY')));
 ensure(folder?.driveFolderId,'No se encontró la carpeta Corrección en la raíz del proyecto');return folder.driveFolderId;
}
async function store(storage:ProjectDriveStorageProvider,parent:string,name:string,mimeType:string,content:Buffer):Promise<CorrectionStoredFile>{
 ensure(storage.uploadFile&&storage.pinAuthorRevision,'Drive no permite guardar y conservar los archivos',503);
 const file=await storage.uploadFile({name,mimeType,parentFolderId:parent,content});
 try{return {driveFileId:file.providerFileId,...await storage.pinAuthorRevision(file.providerFileId),name};}
 catch(error){await storage.deleteFileOrFolder(file.providerFileId).catch(()=>{});throw error;}
}
export function correctionContractMessage(s:CorrectionContractSnapshot){return `Solicito contrato con los siguientes datos:\n\nEspecialista encargado: ${s.specialistName}\nTipo de contrato: ${s.contractTypes.join(', ')}\nContratado: ${s.contractor}\n${s.designService?'Tipo de servicio de diseño: '+s.designService+'\n':''}Título del libro: ${s.title}\nSubtítulo: ${s.subtitle||'Sin subtítulo'}\nAutor: ${s.author}\nDuración: ${s.days} día(s) corridos, contando el inicio como primer día\nFecha de inicio: ${s.startDate}\nFecha de culminación: ${s.endDate}\nNúmero de páginas: ${s.pages??'Archivo omitido en desarrollo'}\n${s.sourceKind==='author'?'Tripa entregada por el Autor':'Tripa aprobada por el Autor'}: v${s.approvedVersion}\nObservaciones: ${s.observations||'Sin observaciones'}\n\nEntra aquí para avisar que el contrato fue enviado.`;}
export async function requestExternalCorrection(projectId:string,input:z.infer<typeof correctionContractSchema>,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 input=correctionContractSchema.parse(input);await owner(projectId,actor);
 ensure(process.env.PANHOUSE_EXTERNAL_LINK_SECRET&&process.env.PANHOUSE_EXTERNAL_LINK_SECRET.length>=32||env.NODE_ENV!=='production','Configura PANHOUSE_EXTERNAL_LINK_SECRET para habilitar los enlaces externos',503);
 return operate(async({integration,storage})=>db.transaction(async tx=>{
  const p=await owner(projectId,actor,tx,true);
  const [retry]=await tx.select().from(externalCorrectionContracts).where(eq(externalCorrectionContracts.requestKey,input.requestKey));if(retry){ensure(retry.projectId===projectId,'Clave de solicitud no válida');return {id:retry.contractId};}
  const previous=await tx.select().from(externalCorrectionContracts).where(eq(externalCorrectionContracts.projectId,projectId));ensure(!previous.some(r=>!r.completedAt),'Ya hay una solicitud de Corrección en curso');
  const active=await tx.select({id:correcciones.id}).from(correcciones).innerJoin(workItems,eq(workItems.id,correcciones.workItemId)).where(and(eq(correcciones.proyectoId,projectId),sql`${workItems.estado} not in ('completado','cancelado')`));
  ensure(!active.length,'Este proyecto ya tiene una intervención de Corrección abierta. Continúa esa intervención antes de solicitar otra.');
  const source=await approved(projectId,tx);ensure(source.referenceId===input.approvalId,'Cambió la tripa aprobada. Actualiza el formulario antes de enviarlo');ensure(p.tituloDefinitivo,'Falta el título definitivo aprobado');
  const content=source.document?await readSource(source.document,storage):null;
  const total=content?await pages(content,source.document!.title):null;
  const parent=await correctionFolder(projectId,integration,tx),labels=await names(projectId,actor,tx);
  const id=randomUUID(),workItemId=await crearWorkItemSiNoExiste(tx,{proyectoId:projectId,tipo:'correccion',businessKey:'tripa_completa:external:'+id});
  const [c]=await tx.insert(correcciones).values({proyectoId:projectId,workItemId,alcance:'tripa_completa',paginas:total,correctorNombre:input.contractor,freelance:true}).returning();
  await tx.insert(contratosCorreccion).values({id,correccionId:c!.id,ronda:1,correctorNombre:input.contractor,requestedById:actor.id});
  const snapshot:CorrectionContractSnapshot={specialistId:actor.id,specialistName:labels.specialist,contractTypes:input.contractTypes,contractor:input.contractor,designService:input.designService??null,title:p.tituloDefinitivo,subtitle:input.subtitle,author:labels.author,days:input.days,startDate:input.startDate,endDate:contractEndDate(input.startDate,input.days),pages:total,observations:input.observations,approvalId:source.referenceId,documentId:source.document?.id??null,approvedVersion:source.version,sourceKind:source.sourceKind,developmentOmitted:!source.document};
  const copied=content?await store(storage,parent,'Tripa completa para corregir.'+source.document!.title.split('.').pop()!.toLowerCase(),source.document!.mimeType,content):null;
  const [row]=await tx.insert(externalCorrectionContracts).values({contractId:id,projectId,requestKey:input.requestKey,linkNonce:randomBytes(32).toString('hex'),snapshot,source:copied}).returning();
  const url=externalCorrectionUrl(row!,'talento');
  await tx.insert(authorMailOutbox).values({key:'correction-contract:'+id,userId:actor.id,projectId,to:CONTRACT_RECIPIENT,subject:`Solicitud de contrato · ${snapshot.title} · ${snapshot.contractor}`,message:correctionContractMessage(snapshot),path:url}).onConflictDoNothing();
  await tx.update(proyectos).set({subtituloDefinitivo:input.subtitle||null}).where(eq(proyectos.id,projectId));
  await tx.update(workItems).set({estado:'bloqueado',gateBloqueante:'CONTRATO_EXTERNO_PENDIENTE'}).where(eq(workItems.id,workItemId));
  await portalAudit(tx,actor.id,projectId,'CONTRATO_EXTERNO_SOLICITADO',id,{approvalId:source.referenceId,pages:total,recipient:CONTRACT_RECIPIENT});return {id};
 }));
}
export async function externalCorrectionStatus(projectId:string,actor:AuthenticatedUser):Promise<CorrectionContractStatus|null>{
 await owner(projectId,actor,db,false,true);
 const [row]=await db.select().from(externalCorrectionContracts).where(eq(externalCorrectionContracts.projectId,projectId)).orderBy(desc(externalCorrectionContracts.createdAt)).limit(1);if(!row)return null;
 const [contract]=await db.select().from(contratosCorreccion).where(eq(contratosCorreccion.id,row.contractId));
 const [mail]=await db.select({sentAt:authorMailOutbox.sentAt}).from(authorMailOutbox).where(eq(authorMailOutbox.key,'correction-contract:'+row.contractId));
 return {id:row.contractId,correctionId:contract!.correccionId,snapshot:row.snapshot,state:row.completedAt?'completed':row.hrConfirmedAt?'in_progress':'waiting_contract',files:row.files,sourceAvailable:!!row.source,mailSentAt:mail?.sentAt?.toISOString()??null,mailConfigured:!!process.env.SMTP_URL&&!!process.env.MAIL_FROM,correctorUrl:row.hrConfirmedAt&&!row.completedAt?externalCorrectionUrl(row,'corrector'):null,...(env.NODE_ENV!=='production'&&!row.hrConfirmedAt?{talentPreviewUrl:externalCorrectionUrl(row,'talento')}:{})};
}
async function authorized(id:string,token:string,purpose:'talento'|'corrector',tx:typeof db|Tx=db,lock=false){
 const query=tx.select().from(externalCorrectionContracts).where(eq(externalCorrectionContracts.contractId,id));const [row]=await(lock?query.for('update'):query);
 ensure(row&&/^[a-f0-9]{64}$/.test(token),'Enlace no válido',404);ensure(timingSafeEqual(Buffer.from(token),Buffer.from(signature(row,purpose))),'Enlace no válido',404);
 ensure(purpose==='talento'?!row.hrConfirmedAt:!!row.hrConfirmedAt&&!row.completedAt,'Este enlace ya no está disponible',410);
 const [p]=await tx.select().from(proyectos).where(eq(proyectos.id,row.projectId));ensure(p&&!['culminado','retirado','pausado','stand_by'].includes(p.estado),'El proyecto no está disponible');return row;
}
export async function externalCorrectionView(id:string,token:string,purpose:'talento'|'corrector'){
 const row=await authorized(id,token,purpose);return {snapshot:row.snapshot,sourceAvailable:!!row.source,files:Object.fromEntries(Object.entries(row.files).map(([slot,file])=>[slot,{name:file.name,omitUpload:file.omitUpload??false}]))};
}
export async function confirmExternalContract(id:string,token:string){return db.transaction(async tx=>{
 const row=await authorized(id,token,'talento',tx,true),now=new Date();
 const [contract]=await tx.select().from(contratosCorreccion).where(eq(contratosCorreccion.id,id));ensure(contract?.estado==='pendiente','El contrato ya cambió');
 await tx.update(externalCorrectionContracts).set({hrConfirmedAt:now}).where(eq(externalCorrectionContracts.contractId,id));
 await tx.update(contratosCorreccion).set({estado:'resuelta',reviewedAt:now,resolvedAt:now,motivo:'Talento Humano confirmó el envío mediante enlace de un solo uso.'}).where(eq(contratosCorreccion.id,id));
 const [c]=await tx.update(correcciones).set({contratoConfirmado:true,fechaAsignada:row.snapshot.startDate,asignadoEn:now,fechaInicio:row.snapshot.startDate,iniciadoEn:now,dueAt:new Date(row.snapshot.endDate+'T23:59:59-04:00')}).where(eq(correcciones.id,contract.correccionId)).returning();
 await tx.update(workItems).set({estado:'en_progreso',gateBloqueante:null}).where(eq(workItems.id,c!.workItemId));
 const [project]=await tx.select({owner:proyectos.especialistaId}).from(proyectos).where(eq(proyectos.id,row.projectId));
 const ownerId=await obtenerEspecialistaActual(row.projectId,project?.owner??null,tx)??row.snapshot.specialistId;
 await tx.insert(notificaciones).values({proyectoId:row.projectId,rolDestino:'especialista',usuarioDestinoId:ownerId,mensaje:'Contrato enviado por Talento Humano. Corrección en proceso; comparte el enlace con el corrector.',targetPath:`/proyectos/${row.projectId}?proceso=correccion`});
 await portalAudit(tx,null,row.projectId,'CONTRATO_EXTERNO_ENVIO_CONFIRMADO',id,{recipient:CONTRACT_RECIPIENT});return {ok:true};
});}
export async function uploadExternalCorrection(id:string,token:string,slot:CorrectionFileSlot,input:z.infer<typeof correctionExternalFileSchema>,operate:CorporateDriveOperation=withCorporateDrive){
 input=correctionExternalFileSchema.parse(input);if(input.omitUpload)assertDevelopmentFileOmission();await authorized(id,token,'corrector');
 return operate(async({integration,storage})=>db.transaction(async tx=>{
  const row=await authorized(id,token,'corrector',tx,true),parent=await correctionFolder(row.projectId,integration,tx);
  if(row.files[slot]?.uploadKey===input.requestKey)return {name:row.files[slot]!.name};
  const source=input.omitUpload?null:input.file??await readEditorialDriveSource(input.driveUrl!,storage);
  let saved:CorrectionStoredFile;
  if(source){const decoded=decodeFile(source);saved=await store(storage,parent,CORRECTION_FILE_LABELS[slot]+'.'+decoded.ext,decoded.mimeType,decoded.content);}
  else saved={driveFileId:omittedFileId(parent),revisionId:'development',mimeType:'application/octet-stream',name:CORRECTION_FILE_LABELS[slot],omitUpload:true};
  saved.uploadKey=input.requestKey;
  await tx.update(externalCorrectionContracts).set({files:{...row.files,[slot]:saved}}).where(eq(externalCorrectionContracts.contractId,id));
  await portalAudit(tx,null,row.projectId,'CORRECCION_EXTERNA_ARCHIVO_RECIBIDO',id,{slot,name:saved.name,omitted:!!input.omitUpload});return {name:saved.name};
 }));
}
export async function downloadExternalCorrection(id:string,token:string,operate:CorporateDriveOperation=withCorporateDrive){
 const row=await authorized(id,token,'corrector');ensure(row.source,'La tripa fue omitida durante la prueba de desarrollo. No hay un archivo para descargar');
 const content=await operate(async({storage})=>readSource(row.source!,storage));await authorized(id,token,'corrector');return {...row.source,content};
}
export async function completeExternalCorrection(id:string,token:string){return db.transaction(async tx=>{
 const row=await authorized(id,token,'corrector',tx,true);
 const missing=(['reviewed','corrected'] as const).filter(slot=>!row.files[slot]);ensure(!missing.length,'Se te olvidó subir: '+missing.map(slot=>CORRECTION_FILE_LABELS[slot]).join(' y '),400);
 const [contract]=await tx.select().from(contratosCorreccion).where(eq(contratosCorreccion.id,id));ensure(contract,'Contrato no encontrado',404);
 const now=new Date(),url=(file:CorrectionStoredFile)=>file.omitUpload?`https://drive.google.com/drive/folders/${file.driveFileId.slice('development-omitted:'.length)}#panhouse-development-omitted`:`https://drive.google.com/file/d/${file.driveFileId}/view`;
 const [c]=await tx.update(correcciones).set({controlCambiosUrl:url(row.files.reviewed!),corregidoUrl:url(row.files.corrected!),informeTecnicoUrl:row.files.report?url(row.files.report):null,fechaEntrega:diaCaracas(now),entregadoEn:now}).where(eq(correcciones.id,contract.correccionId)).returning();
 await tx.update(externalCorrectionContracts).set({completedAt:now}).where(eq(externalCorrectionContracts.contractId,id));
 await tx.update(workItems).set({estado:'completado',gateBloqueante:null,fechaFinReal:diaCaracas(now)}).where(eq(workItems.id,c!.workItemId));
 const [project]=await tx.select({owner:proyectos.especialistaId}).from(proyectos).where(eq(proyectos.id,row.projectId));
 const ownerId=await obtenerEspecialistaActual(row.projectId,project?.owner??null,tx)??row.snapshot.specialistId;
 await tx.insert(notificaciones).values({proyectoId:row.projectId,rolDestino:'especialista',usuarioDestinoId:ownerId,mensaje:'El corrector completó y envió los archivos revisado y corregido. Puedes continuar la guía.',targetPath:`/proyectos/${row.projectId}?proceso=correccion`});
 await portalAudit(tx,null,row.projectId,'CORRECCION_EXTERNA_COMPLETADA',id,{files:Object.keys(row.files)});return {ok:true};
});}
