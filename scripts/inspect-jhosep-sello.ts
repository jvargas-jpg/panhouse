/** Read-only verification after the requested Sello restart. */
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {db,pool} from '../server/db/client.js';
import {users} from '../server/db/schema/index.js';
import {projectWorkflowFacts} from '../server/helpers/finalPackage.js';
import {obtenerCommandCenter} from '../server/helpers/projectCommandCenter.js';
import {authorProjects} from '../server/helpers/authorPortal.js';
import {authorSelloSource} from '../server/helpers/selloSource.js';
import {resolveWorkspaceTemplate} from '../server/modules/project-workspaces/templates.js';
import {evaluarGateMomentoReunionCreativa} from '../server/helpers/gates.js';
try{
 const id='780af42e-f864-4938-9a63-2117055698f8',facts=await projectWorkflowFacts(id),p=facts.p;
 assert.equal(p.codigo,'12E469');assert.equal(facts.serviceCode,'SE');assert.equal(facts.traceability[0]?.ingresoServicioSubtipoCrudo,null);assert.equal(p.editorId,null);assert.equal(p.selloTripaAutor,null);assert.equal(p.tituloDefinitivo,null);
 assert.equal(facts.chapters.length+facts.approvals.length+facts.correction.length+facts.creative.length+facts.extraction.length,0);
 const [author]=await db.select().from(users).where(eq(users.autorId,p.autorId));assert(author?.rol==='autor');
 const source=await authorSelloSource(id,author),project=(await authorProjects(author)).find(p=>p.id===id);
 const center=await obtenerCommandCenter(id,{id:p.especialistaId!,rol:'especialista'});
 assert.equal(center.preparacion.workspace.status,'NOT_CONFIGURED');assert.equal(center.guide?.currentPath,'preparacion_inicial');assert(!center.guide?.paths.some(p=>p.id==='edicion'));assert(!center.guide?.planning?.activities.some(a=>a.processId==='edicion'));
 assert.equal(source.source,null);assert.equal(source.canSubmit,false);assert(source.blockedReason?.includes('carpetas'));
 assert.equal(evaluarGateMomentoReunionCreativa({...p,servicioCodigo:facts.serviceCode}).desbloqueado,false);
 const template=resolveWorkspaceTemplate({serviceCode:'SE',crudoSubtype:null,conditions:[],authorName:'Jhosep Vargas',projectCode:p.codigo});
 assert(!template.plan.some(f=>f.key==='EDITING'||f.templatePath.includes('Edición')));assert(template.plan.some(f=>f.key==='CORRECTION_INPUT'));
 console.log(JSON.stringify({project:p.codigo,service:facts.serviceCode,currentPath:center.guide?.currentPath,workspace:center.preparacion.workspace.status,authorTitle:null,authorManuscript:null,editor:null,authorPortal:project?.journey?.headline,authorDelivery:source.blockedReason,template:template.key,editionFolders:0,productionRecords:0},null,2));
}finally{await pool.end();}
