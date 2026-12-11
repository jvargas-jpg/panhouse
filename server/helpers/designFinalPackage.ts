import {eq} from 'drizzle-orm';
import {db} from '../db/client.js';
import {designHandoffs,disenoVersiones,fichaCalidadFases,notificaciones} from '../db/schema/index.js';
import {authorizedDesign,designOwner,designFolders} from './designHandoff.js';
import {ensure,portalAudit} from './authorPortal.js';
import {queueDesignSlack} from './designSlack.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import type {AuthenticatedUser} from './session.js';
import type {Tx} from './tx.js';
type Row=typeof designHandoffs.$inferSelect;
async function approvedPackageSources(tx:Tx,row:Row){
 const j=row.journey,latest=j?.manuscriptVersions?.at(-1),cover=j?.reviews.cover?.at(-1),author=j?.reviews.manuscript?.at(-1);
 ensure(j?.finalReviewApprovedAt&&j.authorApprovedVersionId&&latest&&cover?.status==='approved'&&author?.status==='approved'&&author.versionId===j.authorApprovedVersionId,'Espera la aprobación del Autor y la Revisión Final');
 const [v]=await tx.select().from(disenoVersiones).where(eq(disenoVersiones.id,latest.versionId)),[q]=await tx.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,latest.validationId));
 ensure(v?.calidadFaseId===q?.id&&q?.numeroFase===3&&q.aprobado&&q.revisadoEn,'La Revisión Final vigente no está aprobada');
 return [{label:'Cubierta aprobada final',name:cover.file.name},{label:'Tripa aprobada en Revisión Final',name:latest.file.name}];
}
export async function requestDesignFinalPackage(projectId:string,actor:AuthenticatedUser){return db.transaction(async tx=>{
 await designOwner(projectId,actor,tx,true);const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.projectId,projectId));ensure(row?.journey,'Guía no disponible');
 const files=await approvedPackageSources(tx,row);if(row.journey.finalPackageRequestedAt)return {ok:true};
 await tx.update(designHandoffs).set({completedAt:null,journey:{...row.journey,finalPackageRequestedAt:new Date().toISOString(),finalPackageRequestedBy:actor.id}}).where(eq(designHandoffs.id,row.id));
 await queueDesignSlack(tx,row.id,`final-package:${row.id}`,`Por medio del presente solicitamos el paquete final. A continuación se detallan las versiones aprobadas:\n${files.map(f=>`${f.label}: ${f.name}`).join('\n')}\nPrepara y sube el paquete final en tu guía.`);
 await portalAudit(tx,actor.id,projectId,'DISENO_PAQUETE_FINAL_SOLICITADO',row.id,{files});return {ok:true};
});}
export async function uploadDesignFinalPackage(id:string,token:string,input:{requestKey:string;file:{name:string;contentBase64:string}},operate:CorporateDriveOperation=withCorporateDrive){
 const encoded=input.file.contentBase64,content=Buffer.from(encoded,'base64');
 ensure(/\.zip$/i.test(input.file.name)&&!/[\x00-\x1f]/.test(input.file.name)&&content.length>=4&&content.length<=20*1024*1024&&content.toString('base64')===encoded&&content.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04])),'Selecciona un ZIP válido de hasta 20 MB',400);
 return operate(async({integration,storage})=>db.transaction(async tx=>{
  const {row}=await authorizedDesign(id,token,tx,true);ensure(row.journey?.finalPackageRequestedAt,'El Especialista debe solicitar el paquete final');await approvedPackageSources(tx,row);
  if(row.journey.finalPackage){ensure(row.journey.finalPackage.uploadKey===input.requestKey,'El paquete final ya fue recibido');return {ok:true};}
  const folders=await designFolders(row.projectId,integration,storage,tx);ensure(storage.uploadFile,'Drive no permite subir el paquete final');const saved=await storage.uploadFile({parentFolderId:folders.design,name:'Paquete final.zip',mimeType:'application/zip',content});
  try{
   ensure(storage.pinAuthorRevision,'Drive no permite conservar la revisión');const revision=await storage.pinAuthorRevision(saved.providerFileId);
   const file={driveFileId:saved.providerFileId,revisionId:revision.revisionId,mimeType:'application/zip',name:'Paquete final.zip',uploadKey:input.requestKey};
   await tx.update(designHandoffs).set({completedAt:new Date(),journey:{...row.journey,finalPackage:file}}).where(eq(designHandoffs.id,id));
   await tx.insert(notificaciones).values({proyectoId:row.projectId,rolDestino:'especialista',usuarioDestinoId:row.journey.finalPackageRequestedBy,mensaje:'El diseñador subió el paquete final. Ya está disponible para revisión.',targetPath:`/proyectos/${row.projectId}?proceso=diseno`});
   await portalAudit(tx,null,row.projectId,'DISENO_PAQUETE_FINAL_RECIBIDO',row.id,{});return {ok:true};
  }catch(error){await storage.deleteFileOrFolder(saved.providerFileId).catch(()=>{});throw error;}
 }));
}
