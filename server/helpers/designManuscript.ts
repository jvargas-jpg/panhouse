import {randomUUID} from 'node:crypto';
import {and,eq,isNull} from 'drizzle-orm';
import {approvalArtifacts,approvalRequests,authorDocuments,designHandoffs,disenoVersiones,fichaCalidadFases,fichasTrazabilidad,notificaciones,projectAssignments,proyectos,users,workItems} from '../db/schema/index.js';
import {ensure,authorNotice,portalAudit} from './authorPortal.js';
import {obtenerEspecialistaActual} from './carga.js';
import {crearWorkItemSiNoExiste} from './workItems.js';
import {automaticDeadline} from './planning/deadlines.js';
import {requestAuthorFinalReview} from './authorFinalReview.js';
import {asignarConHistorial} from './assignments.js';
import {queueDesignSlack} from './designSlack.js';
import type {Tx} from './tx.js';
type Row=typeof designHandoffs.$inferSelect;

// V0 is the supplied manuscript: the Validator comments it before Design can
// deliver V1. This does not record a fictitious delivery by the designer.
export async function prepareValidatorV0(tx:Tx,row:Row){
 const j=row.journey!;if(j.manuscriptVersions?.length)return row;
 const source=row.sources.manuscript;ensure(source&&row.layoutDesignId,'Falta la tripa para comentar');
 const file={...source,name:'V0 Tripa para comentar.'+source.name.split('.').pop()};
 const [v]=await tx.insert(disenoVersiones).values({disenoId:row.layoutDesignId,numero:0,entregaKey:randomUUID(),enlace:'https://drive.google.com/file/d/'+file.driveFileId+'/view',driveFileId:file.driveFileId,driveRevisionId:file.revisionId}).returning();
 await tx.insert(fichasTrazabilidad).values({proyectoId:row.projectId}).onConflictDoNothing();const [f]=await tx.select().from(fichasTrazabilidad).where(eq(fichasTrazabilidad.proyectoId,row.projectId));
 const wi=j.validatorWorkId??await crearWorkItemSiNoExiste(tx,{proyectoId:row.projectId,tipo:'calidad',businessKey:'design-preflight:'+row.id});
 const [q]=await tx.insert(fichaCalidadFases).values({fichaId:f!.id,numeroFase:1,ronda:1,pdfVersion:'V0',pdfUrl:v!.enlace,disenoVersionId:v!.id,workItemId:wi,solicitadoEn:new Date(),fecha:new Date().toISOString().slice(0,10),validatorRequestedAt:j.validatorRequestedAt?new Date(j.validatorRequestedAt):null,validatorRequestedById:j.validatorRequestedBy,dueAt:j.validatorDueAt?new Date(j.validatorDueAt):await automaticDeadline(tx,row.projectId,'quality',new Date().toISOString())}).returning();
 await tx.update(disenoVersiones).set({calidadFaseId:q!.id,calidadWorkItemId:wi}).where(eq(disenoVersiones.id,v!.id));
 const [updated]=await tx.update(designHandoffs).set({completedAt:null,journey:{...j,validatorWorkId:wi,manuscriptVersions:[{number:0,file,versionId:v!.id,validationId:q!.id}]}}).where(eq(designHandoffs.id,row.id)).returning();return updated!;
}

export async function afterJourneyValidation(tx:Tx,designId:string,qualityId:string){
 const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.layoutDesignId,designId));if(!row?.journey)return;
 const j=row.journey,latest=j.manuscriptVersions?.at(-1),[q]=await tx.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,qualityId));ensure(latest?.validationId===qualityId&&q?.aprobado,'Validación vigente no disponible');
 if(q.numeroFase>=3){
  ensure(j.authorApprovedVersionId,'El Autor debe aprobar antes de cerrar la Revisión Final');
  await tx.update(designHandoffs).set({completedAt:null,journey:{...j,finalReviewApprovedAt:new Date().toISOString()}}).where(eq(designHandoffs.id,row.id));
  await queueDesignSlack(tx,row.id,`final-review-approved:${qualityId}`,`Revisión Final aprobada: ${latest.file.name}. En espera de la solicitud de paquete final del Especialista.`);return;
 }
 const prior=j.reviews.manuscript?.at(-1);if(prior?.versionId===latest.versionId&&prior.status==='pending'){
  const [request]=await tx.select().from(approvalRequests).where(eq(approvalRequests.id,prior.approvalId));
  if(request)await tx.update(disenoVersiones).set({enviadaAutorEn:request.requestedAt,feedbackAutorDueAt:request.dueAt}).where(eq(disenoVersiones.id,latest.versionId));
  return;
 }
 const [p]=await tx.select().from(proyectos).where(eq(proyectos.id,row.projectId)),specialist=await obtenerEspecialistaActual(row.projectId,p!.especialistaId,tx);ensure(specialist,'Especialista no disponible');
 ensure((await tx.select({id:users.id}).from(users).where(and(eq(users.autorId,p!.autorId),eq(users.rol,'autor'),eq(users.activo,true))))[0],'El Autor necesita acceso a su dashboard');
 const [document]=await tx.insert(authorDocuments).values({projectId:p!.id,authorId:p!.autorId,title:latest.file.name,version:`V${latest.number}`,driveFileId:latest.file.driveFileId,revisionId:latest.file.revisionId,mimeType:latest.file.mimeType,category:'diseno',sharedBy:specialist}).returning();
 const approvalId=randomUUID(),[wait]=await tx.insert(workItems).values({proyectoId:p!.id,tipo:'aprobacion_autor',businessKey:approvalId,estado:'bloqueado',gateBloqueante:'ESPERANDO_AUTOR'}).returning();
 const now=new Date(),dueAt=await automaticDeadline(tx,p!.id,'quality_approval',now.toISOString());
 await tx.insert(approvalRequests).values({id:approvalId,projectId:p!.id,authorId:p!.autorId,type:'version_validada',title:latest.file.name,instructions:'El Validador confirmó los cambios. Descarga y revisa la tripa. Aprueba esta versión o adjunta el archivo con tus comentarios; también puedes agregar comentarios escritos como complemento. Si solicitas cambios, volverán al Validador, quien los enviará al diseñador. Recibirás otra versión después de su validación. Tras tu aprobación comenzará la Revisión Final.',originId:latest.versionId,originWorkItemId:q.workItemId!,waitWorkItemId:wait!.id,requestedBy:specialist,requestedAt:now,dueAt,previousId:prior?.approvalId,designReview:{handoffId:row.id,slot:'manuscript'}});
 await tx.update(disenoVersiones).set({enviadaAutorEn:now,feedbackAutorDueAt:dueAt}).where(eq(disenoVersiones.id,latest.versionId));
 await tx.insert(approvalArtifacts).values({approvalId,documentId:document!.id});
 await tx.update(designHandoffs).set({completedAt:null,journey:{...j,reviews:{...j.reviews,manuscript:[...(j.reviews.manuscript??[]),{versionId:latest.versionId,approvalId,number:latest.number,file:latest.file,status:'pending'}]}}}).where(eq(designHandoffs.id,row.id));
 await authorNotice(tx,p!.autorId,p!.id,`Tripa validada pendiente de tu aprobación: ${latest.file.name}`,`/autor/aprobaciones/${approvalId}`,`approval:${approvalId}`);
 await queueDesignSlack(tx,row.id,`validator-approved:${qualityId}`,`${latest.file.name}: cambios confirmados por el Validador. Esperando aprobación del Autor.`);
}

export async function applyManuscriptAuthorDecision(tx:Tx,row:Row,r:typeof approvalRequests.$inferSelect,approved:boolean,feedback:string|null,now:Date){
 const j=row.journey!,versions=[...j.reviews.manuscript!],latest=versions.at(-1)!;versions[versions.length-1]={...latest,status:approved?'approved':'changes_requested',feedback:feedback??undefined};
 await tx.update(disenoVersiones).set(approved?{aprobadaAutorEn:now}:{feedback,feedbackEn:now}).where(eq(disenoVersiones.id,r.originId));
 let updated={...j,reviews:{...j.reviews,manuscript:versions}};
 if(approved){
  const [v]=await tx.select().from(disenoVersiones).where(eq(disenoVersiones.id,r.originId)),[q]=await tx.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,v!.calidadFaseId!));ensure(q?.aprobado,'Se requiere la validación previa');
  const final=await requestAuthorFinalReview(tx,q,v!,row.projectId,undefined,true);
  const [a]=await tx.select().from(projectAssignments).where(and(eq(projectAssignments.workItemId,q.workItemId!),eq(projectAssignments.tipo,'validador'),isNull(projectAssignments.finalizadoEn)));ensure(a,'Falta el Validador de este proyecto');
  await asignarConHistorial(tx,{proyectoId:row.projectId,workItemId:final.workItemId!,tipo:'validador',usuarioId:a.usuarioId,asignadoPorId:a.asignadoPorId});
  await tx.update(fichaCalidadFases).set({validatorRequestedAt:now,validatorRequestedById:r.requestedBy}).where(eq(fichaCalidadFases.id,final.id));
  updated={...updated,authorApprovedVersionId:r.originId,finalReviewStartedAt:now.toISOString(),manuscriptVersions:j.manuscriptVersions!.map(v=>v.versionId===r.originId?{...v,validationId:final.id}:v)};
  await tx.insert(notificaciones).values({proyectoId:row.projectId,rolDestino:'validador',usuarioDestinoId:a.usuarioId,mensaje:'El Autor aprobó la tripa. Comienza la Revisión Final y envía tus comentarios al diseñador.',targetPath:`/?validacion=${final.id}`});
  await queueDesignSlack(tx,row.id,`author-approved:${r.id}`,'El Autor aprobó la tripa. Revisión Final iniciada: espera los nuevos comentarios del Validador.');
 }else{
  const [v]=await tx.select().from(disenoVersiones).where(eq(disenoVersiones.id,r.originId)),[old]=await tx.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,v!.calidadFaseId!));ensure(old?.aprobado,'Se requiere la validación previa');
  const [a]=await tx.select().from(projectAssignments).where(and(eq(projectAssignments.workItemId,old.workItemId!),eq(projectAssignments.tipo,'validador'),isNull(projectAssignments.finalizadoEn)));ensure(a,'Falta el Validador de este proyecto');
  const wi=await crearWorkItemSiNoExiste(tx,{proyectoId:row.projectId,tipo:'calidad',businessKey:'author-feedback:'+r.id}),rounds=await tx.select().from(fichaCalidadFases).where(and(eq(fichaCalidadFases.fichaId,old.fichaId),eq(fichaCalidadFases.numeroFase,2)));
  const [returned]=await tx.insert(fichaCalidadFases).values({fichaId:old.fichaId,numeroFase:2,ronda:Math.max(0,...rounds.map(q=>q.ronda))+1,pdfUrl:v!.enlace,pdfVersion:`V${v!.numero}`,fecha:now.toISOString().slice(0,10),workItemId:wi,disenoVersionId:v!.id,solicitadoEn:now,validatorRequestedAt:now,validatorRequestedById:r.requestedBy,dueAt:await automaticDeadline(tx,row.projectId,'quality',now.toISOString())}).returning();
  await asignarConHistorial(tx,{proyectoId:row.projectId,workItemId:wi,tipo:'validador',usuarioId:a.usuarioId,asignadoPorId:a.asignadoPorId});
  await tx.update(disenoVersiones).set({calidadFaseId:returned!.id,calidadWorkItemId:wi}).where(eq(disenoVersiones.id,v!.id));
  updated={...updated,authorFeedbackValidationId:returned!.id,manuscriptVersions:j.manuscriptVersions!.map(v=>v.versionId===r.originId?{...v,validationId:returned!.id}:v)};
  await tx.insert(notificaciones).values({proyectoId:row.projectId,rolDestino:'validador',usuarioDestinoId:a.usuarioId,mensaje:`El Autor devolvió ${latest.file.name} con comentarios. Revísalos y envía el archivo comentado al diseñador.`,targetPath:`/?validacion=${returned!.id}`});
  await queueDesignSlack(tx,row.id,`author-feedback:${r.id}`,`${latest.file.name}: el Autor envió comentarios al Validador. Espera sus indicaciones antes de preparar la siguiente versión.`);
 }
 await tx.update(designHandoffs).set({completedAt:null,journey:updated}).where(eq(designHandoffs.id,row.id));
 await portalAudit(tx,r.recordedBy??null,row.projectId,approved?'DISENO_AUTOR_TRIPA_APROBADA':'DISENO_AUTOR_TRIPA_COMENTARIOS',r.id,{});
}
