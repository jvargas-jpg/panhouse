/** One-shot local reset explicitly requested by the user on 2026-11-23. */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, pool } from '../server/db/client.js';
import { env } from '../server/config/env.js';
import * as s from '../server/db/schema/index.js';
import { projectWorkflowFacts } from '../server/helpers/finalPackage.js';
import { projectPlanning } from '../server/helpers/planning/projectPlan.js';
import { synchronizePlanning } from '../server/helpers/planning/synchronize.js';
import { evaluarPreparacionComercial } from '../server/helpers/preparacionComercial.js';
import { evaluarPreparacionRrpp } from '../server/helpers/preparacionRrpp.js';

const batch='LISA_DEMO_RESET_2026_11_23';
const target=new URL(env.DATABASE_URL);
assert(env.NODE_ENV==='development'&&['localhost','127.0.0.1'].includes(target.hostname)&&target.pathname==='/panhouse','Only local development Panhouse is allowed');
assert(process.argv.includes('--apply'),'Pass --apply to execute this explicitly requested reset');
const now=new Date(),asOf=now.toISOString();
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const day=(offset:number)=>new Date(new Date(today+'T12:00:00Z').getTime()+offset*86400000).toISOString().slice(0,10);
const [lisa]=await db.select().from(s.users).where(eq(s.users.email,'lisa.demo@panhouse.test'));
assert(lisa?.activo&&lisa.nombre==='Lisa Demo'&&lisa.rol==='especialista','Lisa account mismatch');
assert(!(await db.select().from(s.auditLogs).where(eq(s.auditLogs.accion,batch))).length,'This one-shot reset was already applied');
const original=await db.select().from(s.proyectos).where(eq(s.proyectos.especialistaId,lisa.id));
assert(original.length===4,'Project scope changed; review before resetting');
const ids=original.map(p=>p.id);
const [chief]=await db.select().from(s.users).where(eq(s.users.email,'jefatura.demo@panhouse.test'));
assert(chief?.activo&&chief.rol==='jefe_area','Missing demo chief');
const [ghost]=await db.select().from(s.servicios).where(and(eq(s.servicios.codigo,'EF'),eq(s.servicios.activo,true)));
const [unit]=await db.select().from(s.unidades).where(eq(s.unidades.nombre,'PanHouse'));
const [budget]=await db.select().from(s.presupuestos).where(eq(s.presupuestos.nombre,'Oro'));
assert(ghost&&unit&&budget,'Missing editorial catalogs');
const backupDir=join(process.env.USERPROFILE!,'.codex','backups','panhouse','lisa-'+asOf.replace(/[:.]/g,'-'));
await mkdir(backupDir,{recursive:true});
const dump=spawnSync('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['-h',target.hostname,'-p',target.port||'5432','-U',decodeURIComponent(target.username),'-d',target.pathname.slice(1),'-Fc','-f',join(backupDir,'before-reset.dump')],{env:{...process.env,PGPASSWORD:decodeURIComponent(target.password)},encoding:'utf8',windowsHide:true});
assert(dump.status===0,'Backup failed: '+dump.stderr);
const result=await db.transaction(async tx=>{
 await tx.execute(sql`select pg_advisory_xact_lock(23112026)`);
 await tx.select().from(s.proyectos).where(inArray(s.proyectos.id,ids)).for('update');
 const untouched=await tx.execute(sql`select id,to_jsonb(p) data from proyectos p where not(id=any(${sql.param(ids)}::uuid[])) order by id`);
 const before=JSON.stringify(untouched.rows);
 // Preserve intake fields, authors, payments and existing corporate Drive references.
 const keepTables=new Set(['fichas_trazabilidad','proyectos_autores','pagos','project_drive_workspaces','author_documents']);
 const children=await tx.execute(sql`select distinct tc.table_name,kcu.column_name from information_schema.referential_constraints rc join information_schema.table_constraints tc on tc.constraint_name=rc.constraint_name and tc.constraint_schema=rc.constraint_schema join information_schema.key_column_usage kcu on kcu.constraint_name=tc.constraint_name and kcu.constraint_schema=tc.constraint_schema join information_schema.constraint_column_usage ccu on ccu.constraint_name=rc.unique_constraint_name and ccu.constraint_schema=rc.unique_constraint_schema where ccu.table_name='proyectos' and tc.table_schema='public'`);
 const removed:Record<string,number>={};
 let pending=children.rows.filter((r:any)=>!keepTables.has(r.table_name)) as {table_name:string;column_name:string}[];
 // Restrict edges may need their child removed first. Each attempt remains inside this transaction.
 while(pending.length){
  const retry:typeof pending=[];let progress=false;
  for(const r of pending){
   await tx.execute(sql`savepoint reset_child`);
   try{
    const deleted=await tx.execute(sql`delete from ${sql.identifier(r.table_name)} where ${sql.identifier(r.column_name)}=any(${sql.param(ids)}::uuid[])`);
    removed[r.table_name]=deleted.rowCount??0;progress=true;await tx.execute(sql`release savepoint reset_child`);
   }catch(e:any){await tx.execute(sql`rollback to savepoint reset_child`);await tx.execute(sql`release savepoint reset_child`);if(e.code!=='23503')throw e;retry.push(r);}
  }
  assert(progress,'Unresolved dependency while resetting: '+retry.map(r=>r.table_name).join(','));pending=retry;
 }
 const newTitles=['Los caminos del agua','La memoria del horizonte','Volver a empezar','El oficio de construir sueños','Donde nace la calma'];
 const names=['Clara Montiel','Rafael Salcedo','Valentina Leal','Tomás Arrieta','Gabriela Cárdenas'];
 const projects=[...original];
 for(let i=0;i<5;i++){
  const [author]=await tx.insert(s.autores).values({nombre:'DEMO Ghost · '+names[i],nombreArtistico:names[i],email:[`ghost.lisa.${i+1}.20261123@panhouse.test`],pais:'Venezuela',nacionalidad:['Venezuela'],ocupacion:'Autor de demostración',personalidad:['Creativa'],categoria:'Estándar'}).returning();
  const [p]=await tx.insert(s.proyectos).values({autorId:author!.id,servicioId:ghost.id,unidadId:unit.id,presupuestoId:budget.id,codigo:randomBytes(3).toString('hex').toUpperCase(),titulo:newTitles[i],fechaProgramadaInicio:today,especialistaId:lisa.id,jefeAreaId:chief.id}).returning();
  await tx.insert(s.proyectosAutores).values({proyectoId:p!.id,autorId:author!.id});projects.push(p!);
 }
 const report=[];
 for(const [i,p] of projects.entries()){
  const objective=day(210+i*3);
  const [service]=await tx.select().from(s.servicios).where(eq(s.servicios.id,p.servicioId));
  const [old]=await tx.select().from(s.fichasTrazabilidad).where(eq(s.fichasTrazabilidad.proyectoId,p.id));
  const [author]=await tx.select().from(s.autores).where(eq(s.autores.id,p.autorId));
  const [projectBudget]=await tx.select().from(s.presupuestos).where(eq(s.presupuestos.id,p.presupuestoId));
  const existingIntake=Object.fromEntries(Object.entries(old??{}).filter(([k])=>/^(ingreso|matriz)/.test(k)||['capitulosPactados','paginasPactadas','criterioExtra','condicionesEspeciales','temaGeneral','posibleTituloLibro','coleccionPanhouse','tonoEstilo','publicoSexo','publicoEdad','publicoPerfil','propositoSocial','objetivoComercial'].includes(k)));
  const filled:any={
   capitulosPactados:'6 a 10',paginasPactadas:'150',criterioExtra:'DEMO · Mantener un estilo claro y cercano.',condicionesEspeciales:[],
   ingresoServicioEjecucion:'Normal',ingresoServicioAlianza:false,ingresoServicioPresupuesto:['Plata','Oro','Platinium'].includes(projectBudget!.nombre)?projectBudget!.nombre:'Oro',
   temaGeneral:'Experiencias personales y aprendizajes de vida',posibleTituloLibro:p.titulo??'Historias y aprendizajes · '+author!.nombre,
   coleccionPanhouse:'Literatura',tonoEstilo:'Cercano, narrativo y reflexivo',publicoSexo:'Mixto',publicoEdad:'Adultos',publicoPerfil:'Lectores de historias personales y crecimiento individual',
   propositoSocial:'DEMO · Compartir experiencias y promover la lectura.',objetivoComercial:['Posicionar al autor','Presentación del libro'],
   matrizCiudadResidencia:'Caracas',matrizEstadoReunion:'Reunión de ingreso',matrizPropietario:'Paola Morales',
   matrizVentaCruzada:['Impresión'],matrizObservacionesComerciales:'DEMO · Datos de ingreso completos para practicar el flujo editorial.',
  };
  for(const [key,value] of Object.entries(existingIntake))if(value!==null&&value!==undefined&&value!==''&&(!Array.isArray(value)||value.length))filled[key]=value;
  Object.assign(filled,{ingresoFechaIngreso:today,ingresoFechaCierre:objective,fechaDeseadaCulminacion:objective,ingresoServicioEjecucion:'Normal',ingresoTiempoExpresMeses:null,
   ingresoObservaciones:'DEMO · Reinicio solicitado el '+today+'. Comercial y RRPP completos; Producción pendiente de iniciar.',
   matrizContratoFirmado:true,matrizBienvenidaGenerada:true,matrizDiagnosticoGenerado:true,matrizIngresoGenerado:true,
   matrizLinkResumen:old?.matrizLinkResumen||`https://example.com/panhouse-demo/${p.codigo}/resumen`,matrizLinkDiagnostico:old?.matrizLinkDiagnostico||`https://example.com/panhouse-demo/${p.codigo}/diagnostico`,matrizFechaReunionCreativa:null});
  if(service!.codigo==='CR')filled.ingresoServicioSubtipoCrudo??='Capítulo';
  else filled.ingresoServicioSubtipoCrudo=null;
  await tx.delete(s.fichasTrazabilidad).where(eq(s.fichasTrazabilidad.proyectoId,p.id));
  await tx.insert(s.fichasTrazabilidad).values({id:old?.id,proyectoId:p.id,...filled});
  await tx.update(s.proyectos).set({estado:'en_proceso',categoriaStandBy:null,especialistaId:lisa.id,jefeAreaId:p.jefeAreaId??chief.id,editorId:null,correctorId:null,disenadorId:null,
   tituloDefinitivo:null,subtituloDefinitivo:null,fechaProgramadaInicio:today,fechaRealInicio:null,fechaDeseadaAutor:objective,fechaFinProyectada:objective,fechaProcesoIngreso:today,
   fechaExtraccionContenido:null,fechaCreacionContenido:null,fechaFeedbackTripa:null,fechaAsignacionCorreccion:null,fechaAsignacionDiseno:null,fechaTripaDiagramada:null,fechaAprobacionFinal:null,
   expressDecision:null,expressFechaEstandar:null,expressFechaDeseada:null,expressDecididoPorId:null,expressDecididoEn:null,expressMotivo:null,
   notificadoRrpp:true,notificadoJefatura:true,propuestaPortadaUrl:null,portadaDecisionAutor:'pendiente',portadaFeedback:null}).where(eq(s.proyectos.id,p.id));
  await tx.insert(s.projectAssignments).values([{proyectoId:p.id,tipo:'especialista',usuarioId:lisa.id,asignadoPorId:chief.id,asignadoEn:now},{proyectoId:p.id,tipo:'jefe_area',usuarioId:p.jefeAreaId??chief.id,asignadoPorId:chief.id,asignadoEn:now}]);
  await tx.insert(s.workItems).values([{proyectoId:p.id,tipo:'intake_rrpp',estado:'completado',fechaInicioReal:today,fechaFinReal:today,observaciones:'DEMO · Comercial y RRPP completos.'},{proyectoId:p.id,tipo:'asignacion_especialista',estado:'completado',fechaInicioReal:today,fechaFinReal:today},{proyectoId:p.id,tipo:'preparacion_inicial',estado:'pendiente'}]);
  await tx.insert(s.preparacionesProyecto).values({proyectoId:p.id});
  await tx.insert(s.auditLogs).values({actorId:lisa.id,accion:batch,entityType:'proyecto',entityId:p.id,proyectoId:p.id,detalles:{requestedBy:'Usuario local',kind:i<original.length?'reset':'new_ghost',backup:backupDir,newTarget:objective,demoIntake:true},createdAt:now});
  await synchronizePlanning(tx,p.id,batch,asOf);
  const facts=await projectWorkflowFacts(p.id,tx),plan=projectPlanning(facts,asOf);
  assert(evaluarPreparacionComercial({...facts.p,...facts.traceability[0],autores:[{id:p.autorId}]}).listoParaRrpp,'Incomplete Comercial');
  assert(evaluarPreparacionRrpp(facts.traceability[0]!,service!.codigo).listoParaJefatura,'Incomplete RRPP');
  assert(!plan.activities.some(a=>a.isLate),'A clock is already late after reset');
  assert(plan.generalGap===null||plan.generalGap<=0,'General GAP is already late');
  report.push({id:p.id,codigo:p.codigo,autor:author!.nombre,servicio:service!.codigo,nuevo:i>=original.length,inicio:today,objetivo:objective,comercialCompleto:true,rrppCompleto:true,etapasVencidas:0});
 }
 assert.equal(JSON.stringify((await tx.execute(sql`select id,to_jsonb(p) data from proyectos p where not(id=any(${sql.param(projects.map(p=>p.id))}::uuid[])) order by id`)).rows),before,'Other projects changed');
 return {batch,lisa:lisa.nombre,backupDir,reset:original.length,created:5,total:projects.length,removed,projects:report};
});
await writeFile(join(backupDir,'result.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));
await pool.end();
