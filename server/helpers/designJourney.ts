import {randomUUID,randomBytes} from 'node:crypto';
import {and,desc,eq,isNull,sql} from 'drizzle-orm';
import {db} from '../db/client.js';
import {approvalArtifacts,approvalRequests,authorDocuments,autores,designContacts,designHandoffs,disenos,disenoVersiones,fichaCalidadFases,fichasTrazabilidad,notificaciones,projectAssignments,proyectos,users,workItems} from '../db/schema/index.js';
import {ensure,authorNotice,portalAudit,portalProject,decideApproval} from './authorPortal.js';
import {authorizedDesign,designOwner,designFolders,storeDesignFile,designFileSchema,designReadiness} from './designHandoff.js';
import {decodeFile} from './editorialReview.js';
import {readEditorialDriveSource} from './editorialFileSource.js';
import {saveEditorialPrivateFile,readEditorialPrivateFile,deleteEditorialPrivateFile} from './editorialPrivateFiles.js';
import {asignarConHistorial} from './assignments.js';
import {crearWorkItemSiNoExiste} from './workItems.js';
import {obtenerEspecialistaActual} from './carga.js';
import {automaticDeadline} from './planning/deadlines.js';
import {queueDesignSlack,designSlackStatus} from './designSlack.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import type {AuthenticatedUser} from './session.js';
import type {Tx} from './tx.js';
import type {DesignHandoffView,DesignDeliverySlot,DesignReviewSlot,DesignStoredFile} from '../../shared/designHandoff.js';
import {prepareValidatorV0,applyManuscriptAuthorDecision} from './designManuscript.js';
import {manuscriptJourneyState} from '../../shared/designJourneyState.js';
import {validationWorkIdentity} from '../../shared/validationWork.js';
type Row=typeof designHandoffs.$inferSelect;
type Input=ReturnType<typeof designFileSchema.parse>;
const labels={cover:'Cubierta extendida',sample:'Muestra de diagramación',manuscript:'Tripa'};
const last=(row:Row,slot:DesignReviewSlot)=>row.journey?.reviews[slot]?.at(-1);
export const initialDesignApproved=(row:Row)=>['cover','sample'].every(s=>last(row,s as DesignReviewSlot)?.status==='approved');
async function validator(row:Row,client:typeof db|Tx=db){
 if(!row.journey?.validatorWorkId)return undefined;
 const latest=row.journey.manuscriptVersions?.at(-1),[q]=latest?await client.select({workId:fichaCalidadFases.workItemId}).from(fichaCalidadFases).where(eq(fichaCalidadFases.id,latest.validationId)):[];
 const [a]=await client.select({assignment:projectAssignments,name:users.nombre}).from(projectAssignments).innerJoin(users,eq(users.id,projectAssignments.usuarioId)).where(and(eq(projectAssignments.workItemId,q?.workId??row.journey.validatorWorkId),eq(projectAssignments.tipo,'validador'),isNull(projectAssignments.finalizadoEn),eq(users.activo,true),eq(users.rol,'validador')));return a;
}
export async function ensureManuscriptAccess(row:Row,_client:typeof db|Tx=db){ensure(initialDesignApproved(row)&&row.journey?.authorContinuedAt,'La tripa se habilita después de la aprobación de ambos archivos y la bienvenida de diagramación');}
export async function journeyView(base:DesignHandoffView,row:Row|undefined,staff:boolean):Promise<DesignHandoffView>{
 if(!row)return base;
 const [designer]=row.designerId?await db.select().from(designContacts).where(eq(designContacts.id,row.designerId)):[];
 base={...base,designerId:row.designerId,designerName:designer?.name??null,...(staff?{slack:await designSlackStatus(row.id,row.slackDestination)}:{})};if(!row.journey){const versions=await db.select({id:disenoVersiones.id}).from(disenoVersiones).innerJoin(disenos,eq(disenos.id,disenoVersiones.disenoId)).where(eq(disenos.proyectoId,row.projectId)).limit(1);return {...base,legacyPending:!row.completedAt&&!Object.keys(row.deliveries).length&&!versions.length};}
 const j=row.journey,a=await validator(row),latest=j.manuscriptVersions?.at(-1),[q]=latest?await db.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,latest.validationId)):[];
 const approved=initialDesignApproved(row),canManuscript=approved&&!!j.authorContinuedAt;
 if(!staff&&!canManuscript){delete base.files.manuscript;delete base.files.synopsis;}
 const authorReview=j.reviews.manuscript?.at(-1),finalReview=!!j.finalReviewStartedAt,state=manuscriptJourneyState(j,q,!!a);
 const stage=j.manuscriptVersions?.length&&(staff?!!j.validatorRequestedAt:canManuscript)?state.stage:!staff?(canManuscript?'manuscript':approved?'manuscript_welcome':j.startedAt?'author_review':'welcome'):j.specialistContinuedAt?(!j.validatorRequestedAt?'validator_request':!a?'validator_assignment':'manuscript'):approved?'author_approved':j.startedAt?'author_review':'welcome';
 return {...base,deliveries:staff?Object.fromEntries(Object.entries({...j.approvedFiles,...row.deliveries}).map(([slot,f])=>[slot,{name:f.name,url:'https://drive.google.com/file/d/'+f.driveFileId+'/view'}])):{},stage,
 tracking:j.specialistContinuedAt?state.tracking:undefined,
 designerStarted:!!j.startedAt,designerContinued:!!j.authorContinuedAt,specialistContinued:!!j.specialistContinuedAt,
 reviews:Object.fromEntries((['cover','sample'] as const).flatMap(s=>{const v=last(row,s);return v?[[s,{number:v.number,name:v.file.name,status:v.status,feedback:v.feedback,hasFeedbackFile:!!v.feedbackFile}]]:[];})),
 history:(['cover','sample'] as const).flatMap(s=>(j.reviews[s]??[]).map(v=>({slot:s,number:v.number,name:v.file.name,status:v.status}))),
 validator:{name:a?.name??'Por asignar',assigned:!!a,started:!!q?.iniciadoEn||!!a&&j.validatorWelcomeAssignmentId===a.assignment.id,status:state.tracking.validator},
 authorReview:authorReview?{number:authorReview.number,name:authorReview.file.name,status:authorReview.status,feedback:staff?authorReview.feedback:undefined,hasFeedbackFile:staff&&!!authorReview.feedbackFile}:undefined,
 finalReview:{started:finalReview,approved:!!j.finalReviewApprovedAt},
 finalPackage:{requested:!!j.finalPackageRequestedAt,received:!!j.finalPackage,name:j.finalPackage?.name,url:staff&&j.finalPackage?'https://drive.google.com/file/d/'+j.finalPackage.driveFileId+'/view':undefined,approvedFiles:[...(last(row,'cover')?.status==='approved'?[{label:'Cubierta aprobada final',name:last(row,'cover')!.file.name}]:[]),...(j.finalReviewApprovedAt&&latest?[{label:'Tripa aprobada en Revisión Final',name:latest.file.name}]:[])]},
 manuscript:latest?{number:latest.number,name:latest.file.name,status:q?.aprobado?'approved':q?.revisadoEn?'changes_requested':'pending',feedback:q?.observaciones??undefined,hasFeedbackFile:!!q?.revisadoEn&&q.aprobado===false&&!!q.commentsUpload}:undefined,
 };
}
export async function startDesignJourney(id:string,token:string){return db.transaction(async tx=>{const {row}=await authorizedDesign(id,token,tx,true);ensure(row.journey,'Guía no disponible');if(!row.journey.startedAt){await tx.update(designHandoffs).set({journey:{...row.journey,startedAt:new Date().toISOString()}}).where(eq(designHandoffs.id,id));await portalAudit(tx,null,row.projectId,'DISENO_GUIA_INICIADA',id,{});}return {ok:true};});}
async function privateFile(input:Input,operate:CorporateDriveOperation){const source=input.file??await operate(async({storage})=>readEditorialDriveSource(input.driveUrl!,storage)),decoded=decodeFile(source);return {...await saveEditorialPrivateFile(decoded.content),mimeType:decoded.mimeType,name:decoded.ext,uploadKey:input.requestKey};}
export async function uploadJourneyDelivery(id:string,token:string,slot:DesignDeliverySlot,input:Input,operate=withCorporateDrive){
 const {row}=await authorizedDesign(id,token);ensure(row.journey?.startedAt,'Lee la bienvenida y pulsa Continuar antes de subir archivos');
 if(slot==='manuscript')return uploadManuscript(id,token,input,operate);
 const file=await privateFile(input,operate);
 try{return await db.transaction(async tx=>{
  const {row,context}=await authorizedDesign(id,token,tx,true),j=row.journey!;const previous=last(row,slot);
  if(j.reviews[slot]?.some(v=>v.file.uploadKey===input.requestKey)){await deleteEditorialPrivateFile(file.driveFileId);return {ok:true};}
  ensure(!previous||['changes_requested','cancelled'].includes(previous.status),'Espera la respuesta del Autor antes de subir otra versión');ensure(!j.authorContinuedAt,'La revisión inicial ya terminó');
  const specialist=await obtenerEspecialistaActual(row.projectId,context.p.especialistaId,tx);ensure(specialist,'El proyecto necesita un Especialista asignado');
  const [account]=await tx.select().from(users).where(and(eq(users.autorId,context.p.autorId),eq(users.rol,'autor'),eq(users.activo,true)));ensure(account,'El Autor necesita acceso a su dashboard antes de recibir la muestra');
  const designId=slot==='cover'?row.coverDesignId:row.sampleDesignId;ensure(designId,'Trabajo de Diseño no disponible');const [d]=await tx.select().from(disenos).where(eq(disenos.id,designId));ensure(d,'Trabajo no disponible');
  const number=(previous?.number??-1)+1;file.name=`V${number} ${labels[slot]}.${file.name}`;
  const dueAt=await automaticDeadline(tx,row.projectId,slot==='cover'?'cover_approval':'sample_approval',new Date().toISOString());
  const [v]=await tx.insert(disenoVersiones).values({disenoId:designId,numero:number,entregaKey:input.requestKey,enlace:'/api/autor/documents',driveFileId:file.driveFileId,driveRevisionId:file.revisionId,enviadaAutorEn:new Date(),feedbackAutorDueAt:dueAt}).returning();
  const [document]=await tx.insert(authorDocuments).values({projectId:row.projectId,authorId:context.p.autorId,title:labels[slot],version:`V${number}`,driveFileId:file.driveFileId,revisionId:file.revisionId,mimeType:file.mimeType,category:'diseno',sharedBy:specialist}).returning();
  await tx.update(disenoVersiones).set({enlace:`/api/autor/documents/${document!.id}/content`}).where(eq(disenoVersiones.id,v!.id));
  const approvalId=randomUUID();const [wait]=await tx.insert(workItems).values({proyectoId:row.projectId,tipo:'aprobacion_autor',businessKey:approvalId}).returning();const waitId=wait!.id;
  await tx.update(workItems).set({estado:'bloqueado',gateBloqueante:'ESPERANDO_AUTOR'}).where(eq(workItems.id,waitId));
  await tx.insert(approvalRequests).values({id:approvalId,projectId:row.projectId,authorId:context.p.autorId,type:slot==='cover'?'cubierta_extendida':'muestra_diagramacion',title:file.name,instructions:'Descarga y revisa esta versión. Puedes aprobarla o enviar comentarios escritos o un PDF/Word con anotaciones. El diseñador recibirá tu respuesta y preparará la siguiente versión.',originId:v!.id,originWorkItemId:d.workItemId,waitWorkItemId:waitId,requestedBy:specialist,dueAt,previousId:previous?.approvalId,designReview:{handoffId:id,slot}});
  await tx.insert(approvalArtifacts).values({approvalId,documentId:document!.id});
  await tx.update(workItems).set({estado:'bloqueado',gateBloqueante:'ESPERANDO_AUTOR',fechaFinReal:null}).where(eq(workItems.id,d.workItemId));
  await tx.update(designHandoffs).set({journey:{...j,reviews:{...j.reviews,[slot]:[...(j.reviews[slot]??[]),{versionId:v!.id,approvalId,number,file,status:'pending' as const}]}}}).where(eq(designHandoffs.id,id));
  await authorNotice(tx,context.p.autorId,row.projectId,`Nueva revisión de Diseño: ${file.name}`,`/autor/aprobaciones/${approvalId}`,`approval:${approvalId}`);await portalAudit(tx,null,row.projectId,'DISENO_REVISION_AUTOR_ENVIADA',id,{slot,number,approvalId});return {ok:true};
 });}catch(error){await deleteEditorialPrivateFile(file.driveFileId).catch(()=>{});throw error;}
}
export async function checkInitialDesignReview(tx:Tx,r:typeof approvalRequests.$inferSelect){
 const m=r.designReview;ensure(m,'Revisión de Diseño no disponible');const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.id,m.handoffId));ensure(row&&row.projectId===r.projectId&&last(row,m.slot)?.approvalId===r.id&&(m.slot==='manuscript'?row.journey?.manuscriptVersions?.at(-1)?.versionId===r.originId&&!row.journey.finalReviewStartedAt:!row.journey?.authorContinuedAt),'Existe otra versión o la revisión ya terminó');
 // Recheck the original creative approval and pause state at decision time.
 const {designSlackLink}=await import('./designHandoff.js');ensure(await designSlackLink(row.id,tx),'El material aprobado cambió');return row;
}
export async function applyInitialDesignDecision(tx:Tx,r:typeof approvalRequests.$inferSelect,approved:boolean,feedback:string|null,now:Date){
 const row=await checkInitialDesignReview(tx,r);if(r.designReview!.slot==='manuscript')return applyManuscriptAuthorDecision(tx,row,r,approved,feedback,now);const slot=r.designReview!.slot,j=row.journey!,versions=[...j.reviews[slot]!],v={...versions.at(-1)!,status:approved?'approved' as const:'changes_requested' as const,feedback:feedback??undefined};versions[versions.length-1]=v;
 const updated={...j,reviews:{...j.reviews,[slot]:versions}};await tx.update(designHandoffs).set({journey:updated}).where(eq(designHandoffs.id,row.id));
 await tx.update(disenoVersiones).set(approved?{aprobadaAutorEn:now}:{feedback,feedbackEn:now}).where(eq(disenoVersiones.id,r.originId));
 await tx.update(disenos).set({cerradoEn:approved?now:null}).where(eq(disenos.id,slot==='cover'?row.coverDesignId!:row.sampleDesignId!));
 if(!approved)await queueDesignSlack(tx,row.id,`author-feedback:${r.id}`,`${v.file.name}: el Autor envió comentarios. Ingresa para aplicar los ajustes.`);
 else if(initialDesignApproved({...row,journey:updated}))await queueDesignSlack(tx,row.id,`manuscript-invite:${row.id}`,'El Autor aprobó la cubierta extendida y la muestra. El Validador recibirá la tripa para preparar los comentarios V0. Espera su entrega; te avisaremos por Slack cuando puedas aplicarlos.');
}
export async function cancelInitialDesignReview(tx:Tx,r:typeof approvalRequests.$inferSelect,reason:string){
 if(!r.designReview)return;const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.id,r.designReview.handoffId));if(!row?.journey||last(row,r.designReview.slot)?.approvalId!==r.id)return;
 const j=row.journey,slot=r.designReview.slot,versions=[...j.reviews[slot]!];versions[versions.length-1]={...versions.at(-1)!,status:'cancelled',feedback:reason};await tx.update(designHandoffs).set({journey:{...j,reviews:{...j.reviews,[slot]:versions}}}).where(eq(designHandoffs.id,row.id));await tx.update(disenoVersiones).set({feedback:reason,feedbackEn:new Date()}).where(eq(disenoVersiones.id,r.originId));
}
export async function decideDesignAuthor(id:string,input:{decision:'approved'|'changes_requested';feedback?:string;file?:{name:string;contentBase64:string}},actor:AuthenticatedUser){
 const [initial]=await db.select().from(approvalRequests).where(eq(approvalRequests.id,id));ensure(initial?.designReview,'Aprobación no encontrada',404);await portalProject(initial.projectId,actor);ensure(actor.rol==='autor'&&initial.authorId===actor.autorId,'Aprobación no encontrada',404);
 ensure(initial.designReview.slot!=='manuscript'||input.decision==='approved'||input.file,'Adjunta la tripa con tus comentarios; los comentarios escritos son opcionales',400);
 let file:DesignStoredFile|undefined;if(input.file){ensure(input.decision==='changes_requested','Adjunta comentarios al solicitar cambios',400);const decoded=decodeFile(input.file);file={...await saveEditorialPrivateFile(decoded.content),mimeType:decoded.mimeType,name:'Comentarios del Autor.'+decoded.ext};}
 try{return await db.transaction(async tx=>{
  await portalProject(initial.projectId,actor,tx,true);const [r]=await tx.select().from(approvalRequests).where(eq(approvalRequests.id,id));ensure(r?.status==='pending','La decisión ya fue registrada');const row=await checkInitialDesignReview(tx,r),j=row.journey!,slot=r.designReview!.slot;
  if(file){const versions=[...j.reviews[slot]!];versions[versions.length-1]={...versions.at(-1)!,feedbackFile:file};await tx.update(designHandoffs).set({journey:{...j,reviews:{...j.reviews,[slot]:versions}}}).where(eq(designHandoffs.id,row.id));await tx.update(approvalRequests).set({designResponse:{feedbackFileName:file.name}}).where(eq(approvalRequests.id,id));}
  return decideApproval(id,{decision:input.decision,feedback:input.feedback?.trim()||(file?'Consulta el documento adjunto con comentarios.':undefined)},actor,tx);
 });}catch(error){if(file)await deleteEditorialPrivateFile(file.driveFileId).catch(()=>{});throw error;}
}
export async function continueDesigner(tx:Tx,row:Row){const j=row.journey!;ensure(initialDesignApproved(row),'El Autor debe aprobar cubierta y muestra antes de continuar');if(!j.authorContinuedAt){await tx.update(designHandoffs).set({journey:{...j,authorContinuedAt:new Date().toISOString()}}).where(eq(designHandoffs.id,row.id));await tx.insert(notificaciones).values({proyectoId:row.projectId,rolDestino:'especialista',mensaje:'El diseñador inició la diagramación de la tripa completa.',targetPath:`/proyectos/${row.projectId}?proceso=diseno`});}return {ok:true};}
export async function specialistDesignContinue(projectId:string,actor:AuthenticatedUser){return db.transaction(async tx=>{await designOwner(projectId,actor,tx,true);const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.projectId,projectId));ensure(row?.journey&&initialDesignApproved(row),'Espera la aprobación de ambos archivos por el Autor');await tx.update(designHandoffs).set({journey:{...row.journey,specialistContinuedAt:row.journey.specialistContinuedAt??new Date().toISOString()}}).where(eq(designHandoffs.id,row.id));await queueDesignSlack(tx,row.id,`manuscript-invite:${row.id}`,'El Autor aprobó la cubierta extendida y la muestra. El Validador recibirá la tripa para preparar los comentarios V0. Espera su entrega; te avisaremos por Slack cuando puedas aplicarlos.');return {ok:true};});}
export async function requestDesignValidator(projectId:string,actor:AuthenticatedUser){return db.transaction(async tx=>{await designOwner(projectId,actor,tx,true);const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.projectId,projectId));ensure(row?.journey?.specialistContinuedAt&&initialDesignApproved(row),'Continúa el seguimiento del Autor antes de solicitar Validador');if(row.journey.validatorRequestedAt){await prepareValidatorV0(tx,row);return {ok:true};}const latest=row.journey.manuscriptVersions?.at(-1),[q]=latest?await tx.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,latest.validationId)):[];const workId=q?.workItemId??await crearWorkItemSiNoExiste(tx,{proyectoId:projectId,tipo:'calidad',businessKey:'design-preflight:'+row.id}),now=new Date();if(q)await tx.update(fichaCalidadFases).set({validatorRequestedAt:now,validatorRequestedById:actor.id}).where(eq(fichaCalidadFases.id,q.id));await tx.update(designHandoffs).set({journey:{...row.journey,validatorWorkId:workId,validatorRequestedAt:now.toISOString(),validatorRequestedBy:actor.id}}).where(eq(designHandoffs.id,row.id));await tx.insert(notificaciones).values({proyectoId:projectId,rolDestino:'jefe_area',mensaje:'Diseño: Autor aprobó cubierta y muestra. Solicitud de Validador pendiente.',targetPath:'/?vista=asignaciones&equipo=validadores'});const [requested]=await tx.select().from(designHandoffs).where(eq(designHandoffs.id,row.id));await prepareValidatorV0(tx,requested!);await portalAudit(tx,actor.id,projectId,'DISENO_VALIDADOR_SOLICITADO',row.id,{});return {ok:true};});}
export async function assignDesignPreflight(id:string,validatorId:string,actor:{id:string;rol:string},dueAt?:string){
 const [initial]=await db.select().from(designHandoffs).where(eq(designHandoffs.id,id));if(!initial?.journey)return false;
 ensure(actor.rol==='jefe_area','Solo Jefatura asigna Validador',403);
 const currentId=await db.transaction(async tx=>{
  const [p]=await tx.select().from(proyectos).where(eq(proyectos.id,initial.projectId)).for('update');ensure(p&&!['pausado','stand_by','culminado','retirado'].includes(p.estado),'Proyecto no disponible');
  const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.id,id));ensure(row?.journey?.validatorRequestedAt&&row.journey.validatorWorkId&&initialDesignApproved(row),'Solicita Validador antes de asignar');
  const prepared=await prepareValidatorV0(tx,row),latest=prepared.journey!.manuscriptVersions?.at(-1);ensure(latest,'Tripa no disponible');return latest.validationId;
 });
 await (await import('./validaciones.js')).assignValidator(currentId,validatorId,dueAt,actor as {id:string;rol:'jefe_area'});return true;
}

export async function designPreflightRequests(actor:{id:string;rol:string},projectId?:string){
 const rows=await db.select({row:designHandoffs,p:proyectos}).from(designHandoffs).innerJoin(proyectos,eq(proyectos.id,designHandoffs.projectId)).where(projectId?eq(proyectos.id,projectId):undefined);const items=[];
 for(const {row,p} of rows){if(!row.journey?.validatorRequestedAt||row.journey.manuscriptVersions?.length||['pausado','stand_by','culminado','retirado'].includes(p.estado))continue;if(actor.rol==='especialista'&&await obtenerEspecialistaActual(p.id,p.especialistaId)!==actor.id)continue;const a=await validator(row);if(actor.rol==='validador'&&a?.assignment.usuarioId!==actor.id)continue;items.push({id:row.id,projectId:p.id,title:p.tituloDefinitivo||p.titulo||p.codigo,author:'',...validationWorkIdentity('diagramacion',1),phase:'Diseño · asignación de Validador',round:1,version:'Preparando V0',dueAt:row.journey.validatorDueAt??null,pages:null,provider:'Diseñador externo',validator:a?.name??null,validatorId:a?.assignment.usuarioId??null,requested:true,assigned:!!a,waitingForDesign:true,status:a?'Esperando archivos del diseñador':'Esperando asignación de Jefatura'});}return items;
}
// Compatibility for assignments created before the manuscript was made
// available to the Validator. Always check the active assignment on every visit.
export async function designValidatorWelcome(id:string,actor:{id:string;rol:string},start=false){
 const [initial]=await db.select().from(designHandoffs).where(eq(designHandoffs.id,id));if(!initial?.journey)return null;
 return db.transaction(async tx=>{
  await tx.select().from(proyectos).where(eq(proyectos.id,initial.projectId)).for('update');const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.id,id));ensure(row?.journey&&!row.journey.manuscriptVersions?.length,'La versión ya llegó. Abre la revisión actual desde tu bandeja',404);
  const a=await validator(row,tx);ensure(actor.rol==='validador'&&a?.assignment.usuarioId===actor.id,'Validación no encontrada',404);ensure(await (await import('./designHandoff.js')).designSlackLink(id,tx),'El material aprobado cambió');
  const started=row.journey.validatorWelcomeAssignmentId===a.assignment.id;if(start&&!started){await tx.update(designHandoffs).set({journey:{...row.journey,validatorWelcomeAssignmentId:a.assignment.id,validatorStartedAt:new Date().toISOString()}}).where(eq(designHandoffs.id,id));await portalAudit(tx,actor.id,row.projectId,'DISENO_VALIDADOR_GUIA_INICIADA',id,{assignmentId:a.assignment.id});}
  const [p]=await tx.select().from(proyectos).where(eq(proyectos.id,row.projectId)),[author]=await tx.select().from(autores).where(eq(autores.id,p!.autorId));
  return {id,title:p!.tituloDefinitivo||p!.titulo||p!.codigo,author:author?.nombre??'',...validationWorkIdentity('diagramacion',1),phase:'Diseño · Validación',phaseNumber:1,round:1,version:'Pendiente de entrega',dueAt:row.journey.validatorDueAt??null,provider:'Diseñador externo',assignmentId:a.assignment.id,started:started||start,waitingForDesign:true,canApprove:false,upload:null,materials:[]};
 });
}
async function uploadManuscript(id:string,token:string,input:Input,operate:CorporateDriveOperation){return operate(async({integration,storage})=>db.transaction(async tx=>{
 const {row,context}=await authorizedDesign(id,token,tx,true);await ensureManuscriptAccess(row,tx);const j=row.journey!,previous=j.manuscriptVersions?.at(-1);ensure(previous,'Espera V0 con comentarios del Validador antes de entregar V1');ensure(!j.finalReviewApprovedAt&&!j.finalPackageRequestedAt,'La Revisión Final ya fue aprobada');if(j.manuscriptVersions?.some(v=>v.file.uploadKey===input.requestKey))return {ok:true};
 const [old]=previous?await tx.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,previous.validationId)):[];ensure(old?.revisadoEn&&old.aprobado===false,'Espera los comentarios del Validador antes de subir otra versión');
 const number=(previous?.number??-1)+1,target=await designFolders(row.projectId,integration,storage,tx),file=await storeDesignFile(storage,target.design,`V${number} Tripa`,input),created=[file.driveFileId];
 try{
  const approvedFiles={...j.approvedFiles};for(const slot of ['cover','sample'] as const){if(approvedFiles[slot])continue;const accepted=last(row,slot)!;const content=await readEditorialPrivateFile(accepted.file.driveFileId);const saved=await storeDesignFile(storage,target.design,accepted.file.name.replace(/\.[^.]+$/,''),{requestKey:randomUUID(),file:{name:accepted.file.name,contentBase64:content.toString('base64')}});created.push(saved.driveFileId);approvedFiles[slot]=saved;}
  const [v]=await tx.insert(disenoVersiones).values({disenoId:row.layoutDesignId!,numero:number,entregaKey:input.requestKey,enlace:'https://drive.google.com/file/d/'+file.driveFileId+'/view',driveFileId:file.driveFileId,driveRevisionId:file.revisionId}).returning();
  await tx.insert(fichasTrazabilidad).values({proyectoId:row.projectId}).onConflictDoNothing();const [ficha]=await tx.select().from(fichasTrazabilidad).where(eq(fichasTrazabilidad.proyectoId,row.projectId));const wi=await crearWorkItemSiNoExiste(tx,{proyectoId:row.projectId,tipo:'calidad',businessKey:'diseno-version:'+v!.id}),phase=j.finalReviewStartedAt?3:number===0?1:2;
  const priorRounds=await tx.select({round:fichaCalidadFases.ronda}).from(fichaCalidadFases).where(and(eq(fichaCalidadFases.fichaId,ficha!.id),eq(fichaCalidadFases.numeroFase,phase)));
  const [q]=await tx.insert(fichaCalidadFases).values({fichaId:ficha!.id,numeroFase:phase,ronda:Math.max(0,...priorRounds.map(r=>r.round))+1,pdfVersion:`V${number}`,pdfUrl:v!.enlace,disenoVersionId:v!.id,workItemId:wi,solicitadoEn:new Date(),fecha:new Date().toISOString().slice(0,10),validatorRequestedAt:j.validatorRequestedAt?new Date(j.validatorRequestedAt):null,validatorRequestedById:j.validatorRequestedBy,dueAt:old?.dueAt??(j.validatorDueAt?new Date(j.validatorDueAt):null)??await automaticDeadline(tx,row.projectId,'quality',new Date().toISOString()),cambiosPorVerificar:old?.cantidadComentarios}).returning();
  await tx.update(disenoVersiones).set({calidadFaseId:q!.id,calidadWorkItemId:wi,handoffEn:new Date()}).where(eq(disenoVersiones.id,v!.id));
  const a=await validator(row,tx);if(a)await asignarConHistorial(tx,{proyectoId:row.projectId,workItemId:wi,tipo:'validador',usuarioId:a.assignment.usuarioId,asignadoPorId:a.assignment.asignadoPorId});
  const [d]=await tx.update(disenos).set({cerradoEn:new Date()}).where(eq(disenos.id,row.layoutDesignId!)).returning();await tx.update(workItems).set({estado:'completado',fechaFinReal:new Date().toISOString().slice(0,10)}).where(eq(workItems.id,d!.workItemId));
  await tx.update(designHandoffs).set({journey:{...j,approvedFiles,manuscriptVersions:[...(j.manuscriptVersions??[]),{number,file,versionId:v!.id,validationId:q!.id}]},deliveries:{...row.deliveries,manuscript:file}}).where(eq(designHandoffs.id,id));
  if(j.validatorWorkId&&!previous)await tx.update(workItems).set({estado:'completado',fechaFinReal:new Date().toISOString().slice(0,10)}).where(eq(workItems.id,j.validatorWorkId));
  if(a)await tx.insert(notificaciones).values({proyectoId:row.projectId,rolDestino:'validador',usuarioDestinoId:a.assignment.usuarioId,mensaje:`Diseño entregó V${number} Tripa para tu revisión.`,targetPath:`/?validacion=${q!.id}`});await portalAudit(tx,null,context.p.id,'DISENO_TRIPA_ENVIADA_VALIDADOR',id,{number,validationId:q!.id});return {ok:true};
 }catch(error){for(const fileId of created)await storage.deleteFileOrFolder(fileId).catch(()=>{});throw error;}
}));}
export async function downloadDesignFeedback(id:string,token:string,slot:DesignDeliverySlot,operate:CorporateDriveOperation=withCorporateDrive){const {row}=await authorizedDesign(id,token);if(slot!=='manuscript'){const file=last(row,slot)?.feedbackFile;ensure(file,'No hay archivo con comentarios',404);return {...file,content:await readEditorialPrivateFile(file.driveFileId)};}
 await ensureManuscriptAccess(row);const latest=row.journey!.manuscriptVersions?.at(-1);ensure(latest,'No hay versión para revisar',404);const [q]=await db.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,latest.validationId));ensure(q?.revisadoEn&&q.aprobado===false&&q.commentsUpload,'No hay comentarios disponibles',404);const f=q.commentsUpload;return {name:f.name,mimeType:f.name.endsWith('.docx')?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':f.name.endsWith('.doc')?'application/msword':'application/pdf',content:await operate(async({storage,integration})=>{await designFolders(row.projectId,integration,storage,db);ensure(storage.readAuthorRevision,'Drive no permite descargar revisiones');return storage.readAuthorRevision(f.fileId,f.revisionId);})};}
export async function configureDesignSlack(projectId:string,destination:string|null,actor:AuthenticatedUser){await designOwner(projectId,actor);ensure(destination===null||/^[UCGD][A-Z0-9]{8,30}$/.test(destination),'Usa el ID de usuario o canal de Slack',400);return db.transaction(async tx=>{await designOwner(projectId,actor,tx,true);const [row]=await tx.update(designHandoffs).set({slackDestination:destination}).where(eq(designHandoffs.projectId,projectId)).returning();ensure(row,'Prepara los archivos de Diseño antes de configurar Slack');return {ok:true};});}
export async function listDesignContacts(){return db.select({id:designContacts.id,name:designContacts.name,slackUserId:designContacts.slackUserId}).from(designContacts).orderBy(designContacts.name);}
export async function saveDesignContact(input:{id?:string;name:string;slackUserId?:string|null}){
 const value={name:input.name.trim(),slackUserId:input.slackUserId||null};ensure(value.name.length>=2&&value.name.length<=120,'Escribe el nombre del diseñador',400);ensure(!value.slackUserId||/^U[A-Z0-9]{8,30}$/.test(value.slackUserId),'Usa el ID de miembro de Slack del diseñador (U…)',400);
 return db.transaction(async tx=>{const [contact]=input.id?await tx.update(designContacts).set(value).where(eq(designContacts.id,input.id)).returning():await tx.insert(designContacts).values(value).returning();ensure(contact,'Diseñador no encontrado',404);await tx.update(designHandoffs).set({slackDestination:value.slackUserId}).where(eq(designHandoffs.designerId,contact.id));return {id:contact.id};});
}
export async function assignDesignContact(projectId:string,designerId:string,actor:AuthenticatedUser){return db.transaction(async tx=>{
 await designOwner(projectId,actor,tx,true);let [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.projectId,projectId));const [contact]=await tx.select().from(designContacts).where(eq(designContacts.id,designerId));ensure(contact,'Diseñador no encontrado',404);ensure(contact.slackUserId,'Configura el ID de Slack del diseñador antes de seleccionarlo');
 if(!row){const context=await designReadiness(projectId,tx);ensure(context.ready,'Completa Creativa y Corrección antes de elegir diseñador');[row]=await tx.insert(designHandoffs).values({projectId,creativeId:context.creative!.id,correctionId:context.correction!.id,approvalKey:context.approvalKey,linkNonce:randomBytes(32).toString('hex'),journey:{version:2,reviews:{}}}).returning();}ensure(row,'No se pudo preparar Diseño');
 if(!row.journey){const versions=await tx.select({id:disenoVersiones.id}).from(disenoVersiones).innerJoin(disenos,eq(disenos.id,disenoVersiones.disenoId)).where(eq(disenos.proyectoId,projectId)).limit(1);ensure(!row.completedAt&&!Object.keys(row.deliveries).length&&!versions.length,'La entrega anterior ya tiene trabajo registrado; conserva su revisión');[row]=await tx.update(designHandoffs).set({journey:{version:2,reviews:{}},issuedAt:null}).where(eq(designHandoffs.id,row.id)).returning();}ensure(row,'No se pudo preparar Diseño');
 ensure(!row.journey?.startedAt||row.designerId===designerId,'El diseñador ya inició el trabajo. Conserva su asignación');
 await tx.update(designHandoffs).set({designerId,slackDestination:contact.slackUserId}).where(eq(designHandoffs.id,row.id));for(const id of [row.coverDesignId,row.sampleDesignId,row.layoutDesignId])if(id)await tx.update(disenos).set({externalProviderName:contact.name}).where(eq(disenos.id,id));await portalAudit(tx,actor.id,projectId,'DISENO_DISENADOR_SELECCIONADO',row.id,{designerId});return {ok:true};
});}
