import {createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {and,eq,isNull,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '../db/client.js';
import {designContacts,designHandoffs,direccionesCreativas,disenos,pausas,projectDriveFolders,projectDriveWorkspaces,proyectos} from '../db/schema/index.js';
import {env} from '../config/env.js';
import {ensure,portalAudit} from './authorPortal.js';
import {obtenerEspecialistaActual} from './carga.js';
import {decodeFile} from './editorialReview.js';
import {editorialDriveUrl,readEditorialDriveSource} from './editorialFileSource.js';
import {parseEditorialDriveId} from './editorDrive.js';
import {crearWorkItemSiNoExiste} from './workItems.js';
import {recibirDisenoExternoEnTransaccion} from './diseno.js';
import {withCorporateDrive,type CorporateDriveOperation} from '../modules/integrations/google-drive/corporate.js';
import type {ProjectDriveStorageProvider} from '../modules/integrations/google-drive/provider.js';
import type {AuthenticatedUser} from './session.js';
import type {Tx} from './tx.js';
import {DESIGN_SOURCE_LABELS,DESIGN_DELIVERY_LABELS,type DesignInputSlot,type DesignSourceSlot,type DesignDeliverySlot,type DesignStoredFile,type DesignHandoffView} from '../../shared/designHandoff.js';
import {projectWorkflowFacts,type WorkflowFacts} from './finalPackage.js';
import {queueDesignSlack} from './designSlack.js';

type Client=typeof db|Tx;
type Row=typeof designHandoffs.$inferSelect;
export const designFileSchema=z.object({requestKey:z.string().uuid(),file:z.object({name:z.string().min(1).max(180),contentBase64:z.string().min(4).max(28_000_000)}).strict().optional(),driveUrl:editorialDriveUrl.optional()}).strict().refine(v=>!!v.file!==!!v.driveUrl,'Selecciona un archivo Word/PDF o un enlace de Drive');
type FileInput=z.infer<typeof designFileSchema>;
async function project(projectId:string,client:Client=db,lock=false){
 const query=client.select().from(proyectos).where(eq(proyectos.id,projectId));const [p]=await(lock?query.for('update'):query);ensure(p,'Proyecto no encontrado',404);
 ensure(!['pausado','stand_by','culminado','retirado'].includes(p.estado),'El proyecto está cerrado o en pausa');
 ensure(!(await client.select({id:pausas.id}).from(pausas).where(and(eq(pausas.proyectoId,projectId),sql`${pausas.fechaInicio}<=now() AND (${pausas.fechaFin} IS NULL OR ${pausas.fechaFin}>now())`)))[0],'El proyecto está en pausa');return p;
}
export async function designOwner(projectId:string,actor:AuthenticatedUser,client:Client=db,lock=false){
 const p=await project(projectId,client,lock);ensure(actor.rol==='especialista'&&await obtenerEspecialistaActual(p.id,p.especialistaId,client)===actor.id,'Proyecto de otro Especialista',403);return p;
}
const owner=designOwner;
export async function designReadiness(projectId:string,client:Client=db){
 return designReadinessFromFacts(await projectWorkflowFacts(projectId,client));
}
function designReadinessFromFacts(facts:WorkflowFacts){
 const p=facts.p,creative=facts.creative.find(c=>c.tipo==='concepto_portada');
 const proposals=facts.proposals.filter(p=>p.direccionCreativaId===creative?.id);
 const proposal=proposals.find(p=>p.fechaAprobadaAutor&&p.fechaAprobadaRrpp&&p.estado!=='No seleccionada');
 const workflow=facts.guidedCreative.find(w=>w.requestId===creative?.id),files=facts.creativeFiles.filter(f=>f.requestId===creative?.id);
 const pdf=proposal?files.find(f=>f.proposalId===proposal.id&&proposal.enlace?.includes(f.id)&&f.mimeType==='application/pdf'&&f.driveUrl):undefined;
 const pdfUrl=workflow?pdf?.driveUrl:creative?.recursoConceptoPdfUrl;
 const image=proposal?facts.covers.find(c=>c.approvalKey==='concept:'+proposal.id):undefined;
 const briefReady=workflow?workflow.data.briefs.at(-1)?.status==='approved'&&!!workflow.data.briefs.at(-1)?.driveUrl:!!creative?.briefEnlace&&!!creative.fechaBriefAprobadoAutor;
 const correction=facts.correction.find(c=>c.alcance==='tripa_completa'),external=facts.externalCorrections;
 const openCorrection=facts.correction.filter(c=>facts.works.some(w=>w.id===c.workItemId&&!['completado','cancelado'].includes(w.estado)));
 const requirements=[{label:'Título definitivo confirmado',satisfied:!!p.tituloDefinitivo},{label:'Brief firmado y portada aprobada por RRPP y Autor',satisfied:!!briefReady&&!!proposal},{label:'PDF aprobado archivado en Diseño / Portada aprobada',satisfied:!!pdfUrl},{label:'Imagen aprobada archivada en Diseño / Portada aprobada',satisfied:!!image?.driveUrl},{label:'Corrección completada con tripa revisada y corregida',satisfied:!!correction?.fechaEntrega&&!!correction.controlCambiosUrl&&!!correction.corregidoUrl&&!openCorrection.length&&external.every(e=>!!e.completedAt)}];
 return {p,authorName:facts.authorName,creative,correction,pdfUrl,image,requirements,ready:requirements.every(r=>r.satisfied),approvalKey:[proposal?.id,pdfUrl,image?.id,correction?.id].join(':')};
}
function secret(){const value=process.env.PANHOUSE_EXTERNAL_LINK_SECRET;ensure(value&&value.length>=32||env.NODE_ENV!=='production','Configura PANHOUSE_EXTERNAL_LINK_SECRET para los enlaces externos',503);return value||'panhouse-development:'+env.PAYMENT_SSO_SECRET;}
function token(row:Row){return createHmac('sha256',secret()).update(`design-handoff:v1:${row.id}:${row.linkNonce}`).digest('hex');}
function designerUrl(row:Row){return new URL('/externo/diseno#'+row.id+'.'+token(row),env.APP_FRONTEND_URL).href;}
const fileUrl=(file:DesignStoredFile)=>'https://drive.google.com/file/d/'+file.driveFileId+'/view';
function publicFiles<T extends string>(files:Partial<Record<T,DesignStoredFile>>,staff:boolean){return Object.fromEntries(Object.entries(files).map(([key,value])=>{const f=value as DesignStoredFile;return [key,{name:f.name,url:staff?fileUrl(f):''}];}));}
function view(context:Awaited<ReturnType<typeof designReadiness>>,row?:Row,staff=true):DesignHandoffView{
 const sources={...row?.sources};if(!staff&&row?.journey&&!row.journey.authorContinuedAt){delete sources.manuscript;delete sources.synopsis;}
 return {authorName:context.authorName,id:row?.id??null,title:context.p.tituloDefinitivo??context.p.codigo,ready:context.ready,requirements:context.requirements,files:publicFiles(sources,staff),deliveries:row?.journey?{}:publicFiles(row?.deliveries??{},staff),designerUrl:staff&&row?.issuedAt&&context.ready&&context.approvalKey===row.approvalKey?designerUrl(row):null,issuedAt:row?.issuedAt?.toISOString()??null,completedAt:row?.completedAt?.toISOString()??null};
}
export async function designHandoffStatus(projectId:string,actor:AuthenticatedUser){await owner(projectId,actor);const [row]=await db.select().from(designHandoffs).where(eq(designHandoffs.projectId,projectId));return (await import('./designJourney.js')).journeyView(view(await designReadiness(projectId),row),row,true);}
export function designHandoffStage(facts:WorkflowFacts){return {...designReadinessFromFacts(facts),row:facts.designHandoffs[0]};}
export async function designFolders(projectId:string,integration:{id:string;storageContextId:string},storage:ProjectDriveStorageProvider,client:Client){
 const [ws]=await client.select().from(projectDriveWorkspaces).where(eq(projectDriveWorkspaces.projectId,projectId));ensure(ws?.status==='READY'&&ws.integrationId===integration.id&&ws.storageContextId===integration.storageContextId,'Las carpetas de Drive no están listas o cambió la conexión');
 const rows=await client.select().from(projectDriveFolders).where(and(eq(projectDriveFolders.workspaceId,ws.id),eq(projectDriveFolders.status,'READY'))),design=rows.find(f=>f.key==='DESIGN');ensure(design,'La carpeta Diseño no está disponible');
 const child=async(key:string,label:string)=>{
  const existing=rows.find(f=>f.key===key);if(existing)return existing.driveFolderId;
  const remote=(await storage.listFolders({parentFolderId:design.driveFolderId})).find(f=>f.name===label&&!f.trashed&&f.parents.includes(design.driveFolderId))??await storage.createFolder({name:label,parentFolderId:design.driveFolderId,appProperties:{panhouseProjectId:projectId,panhouseFolderKey:key}});
  await client.insert(projectDriveFolders).values({workspaceId:ws.id,key,parentFolderKey:'DESIGN',driveFolderId:remote.providerFileId,driveUrl:remote.webViewLink??'https://drive.google.com/drive/folders/'+remote.providerFileId,displayName:label,templatePath:'Diseño/'+label,status:'READY'});return remote.providerFileId;
 };
 return {design:design.driveFolderId,sample:()=>child('DESIGN_SAMPLE','Tripa para muestra'),input:()=>child('DESIGN_LAYOUT_INPUT','Tripa para diagramar')};
}
const folders=designFolders;
export async function storeDesignFile(storage:ProjectDriveStorageProvider,parent:string,name:string,input:FileInput):Promise<DesignStoredFile>{
 ensure(storage.uploadFile&&storage.pinAuthorRevision,'Drive no permite guardar y conservar los archivos',503);
 const source=input.file??await readEditorialDriveSource(input.driveUrl!,storage),decoded=decodeFile(source),saved=await storage.uploadFile({name:name+'.'+decoded.ext,mimeType:decoded.mimeType,parentFolderId:parent,content:decoded.content});
 try{return {driveFileId:saved.providerFileId,...await storage.pinAuthorRevision(saved.providerFileId),name:name+'.'+decoded.ext,uploadKey:input.requestKey};}catch(error){await storage.deleteFileOrFolder(saved.providerFileId).catch(()=>{});throw error;}
}
const store=storeDesignFile;
async function withStored<T>(storage:ProjectDriveStorageProvider,save:()=>Promise<DesignStoredFile>,commit:(file:DesignStoredFile)=>Promise<T>){const file=await save();try{return await commit(file);}catch(error){await storage.deleteFileOrFolder(file.driveFileId).catch(()=>{});throw error;}}
export async function uploadDesignSource(projectId:string,slot:DesignInputSlot,input:FileInput,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 input=designFileSchema.parse(input);await owner(projectId,actor);
 return operate(async({integration,storage})=>db.transaction(async tx=>{
  await owner(projectId,actor,tx,true);const context=await designReadiness(projectId,tx);ensure(context.ready,'Completa Creativa y Corrección antes de preparar Diseño');
  let [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.projectId,projectId));ensure(!row?.issuedAt,'El material ya fue compartido con Diseño');
  ensure(row?.designerId,'Elige primero al diseñador del proyecto');
  if(row.sources[slot]?.uploadKey===input.requestKey)return {ok:true};
  const target=await folders(projectId,integration,storage,tx),parent=slot==='sample'?await target.sample():await target.input();
  return withStored(storage,()=>store(storage,parent,DESIGN_SOURCE_LABELS[slot],input),async file=>{await tx.update(designHandoffs).set({sources:{...row.sources,[slot]:file},creativeId:context.creative!.id,correctionId:context.correction!.id,approvalKey:context.approvalKey}).where(eq(designHandoffs.id,row.id));await portalAudit(tx,actor.id,projectId,'DISENO_MATERIAL_PREPARADO',row.id,{slot,name:file.name});return {ok:true};});
 }));
}
export async function issueDesignLink(projectId:string,actor:AuthenticatedUser,operate:CorporateDriveOperation=withCorporateDrive){
 await owner(projectId,actor);
 return operate(async({storage,integration})=>db.transaction(async tx=>{
  await owner(projectId,actor,tx,true);const context=await designReadiness(projectId,tx);ensure(context.ready,'Faltan archivos aprobados de Creativa o Corrección');
  const [row]=await tx.select().from(designHandoffs).where(eq(designHandoffs.projectId,projectId));ensure(row,'Sube primero los archivos para Diseño');
  ensure(row.approvalKey===context.approvalKey,'Cambió el material aprobado. Vuelve a preparar los archivos de Diseño');
  ensure(row.designerId&&row.slackDestination,'Elige primero al diseñador y su destino de Slack');
  if(row.issuedAt){ensure(row.journey||!row.completedAt,'El diseñador ya completó su entrega');if(row.journey)await queueDesignSlack(tx,row.id,`design-invite:${row.id}:${row.designerId}`,'Tienes un proyecto pendiente. Ingresa al siguiente enlace para ver la bienvenida y preparar cubierta extendida y muestra de diagramación.');return {url:designerUrl(row)};}
  const missing=(['sample','manuscript','synopsis'] as const).filter(s=>!row.sources[s]);ensure(!missing.length,'Falta subir: '+missing.map(s=>DESIGN_SOURCE_LABELS[s]).join(', '),400);
  ensure(storage.pinAuthorRevision,'Drive no permite conservar las versiones aprobadas',503);
  const pin=async(url:string,name:string)=>{const driveFileId=parseEditorialDriveId(url);return {driveFileId,...await storage.pinAuthorRevision!(driveFileId),name};};
  const pdf=await pin(context.pdfUrl!,'Portada aprobada.pdf'),image=await pin(context.image!.driveUrl!,context.image!.name),target=await folders(projectId,integration,storage,tx);
  const open=await tx.select().from(disenos).where(and(eq(disenos.proyectoId,projectId),isNull(disenos.cerradoEn)));ensure(open.every(d=>[row.coverDesignId,row.sampleDesignId,row.layoutDesignId].includes(d.id)),'Ya hay trabajos de Diseño abiertos. Continúa su entrega antes de generar otro enlace');
  const [designer]=await tx.select().from(designContacts).where(eq(designContacts.id,row.designerId));
   const create=async(tipo:'cubierta_extendida'|'diagramacion'|'muestra_diagramacion')=>{
   const wi=await crearWorkItemSiNoExiste(tx,{proyectoId:projectId,tipo:'diseno',businessKey:'portal:'+row.id+':'+tipo});
   const [d]=await tx.insert(disenos).values({proyectoId:projectId,workItemId:wi,direccionCreativaId:context.creative!.id,tipo,solicitudKey:randomUUID(),fuenteUrl:tipo==='diagramacion'?fileUrl(row.sources.manuscript!):tipo==='muestra_diagramacion'?fileUrl(row.sources.sample!):fileUrl(pdf),correccionId:context.correction!.id,preparacionConfirmada:true,externalProviderName:designer!.name}).returning();return d!.id;
  };
  const coverDesignId=row.coverDesignId??await create('cubierta_extendida'),sampleDesignId=row.sampleDesignId??await create('muestra_diagramacion'),layoutDesignId=row.layoutDesignId??await create('diagramacion');
  await tx.update(direccionesCreativas).set({resultadoFinal:'aprobado',recursoConceptoPdfUrl:context.pdfUrl,recursoImagenUrl:context.image!.driveUrl}).where(eq(direccionesCreativas.id,context.creative!.id));
  const [saved]=await tx.update(designHandoffs).set({sources:{...row.sources,coverPdf:pdf,coverImage:image},coverDesignId,sampleDesignId,layoutDesignId,journey:{version:2,reviews:{}},issuedAt:new Date()}).where(eq(designHandoffs.id,row.id)).returning();
  await queueDesignSlack(tx,row.id,`design-invite:${row.id}:${row.designerId}`,'Tienes un proyecto pendiente. Ingresa al siguiente enlace para ver la bienvenida y preparar cubierta extendida y muestra de diagramación.');
  await portalAudit(tx,actor.id,projectId,'DISENO_ENLACE_GENERADO',row.id,{});return {url:designerUrl(saved!)};
 }));
}
export async function authorizedDesign(id:string,provided:string,client:Client=db,lock=false){
 const [initial]=await client.select().from(designHandoffs).where(eq(designHandoffs.id,id));ensure(initial?.issuedAt&&/^[a-f0-9]{64}$/.test(provided),'Enlace no disponible',404);
 ensure(timingSafeEqual(Buffer.from(provided,'hex'),Buffer.from(token(initial),'hex')),'Enlace no disponible',404);
 await project(initial.projectId,client,lock);const [row]=await client.select().from(designHandoffs).where(eq(designHandoffs.id,id));ensure(row,'Enlace no disponible',404);
 const context=await designReadiness(row.projectId,client);ensure(context.ready&&context.approvalKey===row.approvalKey,'El material aprobado cambió. Solicita un nuevo enlace al Especialista');return {row,context};
}
const authorized=authorizedDesign;
export async function designSlackLink(id:string,client:Client=db,manuscript=false){const [row]=await client.select().from(designHandoffs).where(eq(designHandoffs.id,id));if(!row)return null;const context=await designReadiness(row.projectId,client);if(!context.ready||context.approvalKey!==row.approvalKey)return null;await project(row.projectId,client);const url=new URL(designerUrl(row));if(manuscript)url.searchParams.set('fase','tripa');return url.href;}
export async function externalDesignView(id:string,provided:string){const {row,context}=await authorized(id,provided);return (await import('./designJourney.js')).journeyView(view(context,row,false),row,false);}
export async function downloadDesignSource(id:string,provided:string,slot:DesignSourceSlot,operate:CorporateDriveOperation=withCorporateDrive){
 const {row}=await authorized(id,provided),file=row.sources[slot];ensure(file,'Archivo no disponible',404);
 if(row.journey&&(slot==='manuscript'||slot==='synopsis'))await (await import('./designJourney.js')).ensureManuscriptAccess(row);
 const content=await operate(async({storage,integration})=>{await folders(row.projectId,integration,storage,db);ensure(storage.readAuthorRevision,'Drive no permite descargar la versión aprobada',503);return storage.readAuthorRevision(file.driveFileId,file.revisionId);});await authorized(id,provided);return {...file,content};
}
export async function uploadDesignDelivery(id:string,provided:string,slot:DesignDeliverySlot,input:FileInput,operate:CorporateDriveOperation=withCorporateDrive){
 input=designFileSchema.parse(input);await authorized(id,provided);
 const {row:initial}=await authorized(id,provided);if(initial.journey)return (await import('./designJourney.js')).uploadJourneyDelivery(id,provided,slot,input,operate);
 ensure(slot!=='sample','Esta entrega anterior solo admite cubierta y tripa',400);
 return operate(async({storage,integration})=>db.transaction(async tx=>{
  const {row}=await authorized(id,provided,tx,true);ensure(!row.completedAt,'La entrega ya está completada');if(row.deliveries[slot]?.uploadKey===input.requestKey)return {ok:true};
  const target=await folders(row.projectId,integration,storage,tx);
  return withStored(storage,()=>store(storage,target.design,slot==='cover'?'V0 Cubierta':'V0 Tripa',input),async file=>{await tx.update(designHandoffs).set({deliveries:{...row.deliveries,[slot]:file}}).where(eq(designHandoffs.id,id));await portalAudit(tx,null,row.projectId,'DISENO_EXTERNO_ARCHIVO_RECIBIDO',id,{slot,name:file.name});return {ok:true};});
 }));
}
export async function completeDesignDelivery(id:string,provided:string){return db.transaction(async tx=>{
 const {row}=await authorized(id,provided,tx,true);if(row.completedAt)return {ok:true};
 if(row.journey)return (await import('./designJourney.js')).continueDesigner(tx,row);
 const missing=(['cover','manuscript'] as const).filter(s=>!row.deliveries[s]);ensure(!missing.length,'Falta subir: '+missing.map(s=>DESIGN_DELIVERY_LABELS[s]).join(' y '),400);
 for(const slot of ['cover','manuscript'] as const){const f=row.deliveries[slot]!;ensure(await recibirDisenoExternoEnTransaccion(tx,slot==='cover'?row.coverDesignId!:row.layoutDesignId!,{id:f.driveFileId,revisionId:f.revisionId,numero:0,providerEmail:null},true),'La versión de Diseño cambió. Actualiza la entrega');}
 await tx.update(designHandoffs).set({completedAt:new Date()}).where(eq(designHandoffs.id,id));
 await portalAudit(tx,null,row.projectId,'DISENO_EXTERNO_ENTREGA_COMPLETADA',id,{});await tx.execute(sql`SELECT pg_notify('panhouse_author_portal',${JSON.stringify({projectId:row.projectId})})`);return {ok:true};
});}
