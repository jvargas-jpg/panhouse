/** Local example-data completion authorized by the user on 2026-11-24. */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { db, pool } from '../server/db/client.js';
import { env } from '../server/config/env.js';
import * as s from '../server/db/schema/index.js';
import { proyectarIngreso } from '../shared/planificacion.js';
import { evaluarPreparacionComercial } from '../server/helpers/preparacionComercial.js';
import { evaluarPreparacionRrpp } from '../server/helpers/preparacionRrpp.js';
import { seccionFichaEditorialSchema, seccionMatrizIngresoSchema } from '../server/helpers/rrppIngresoSchema.js';
import { projectWorkflowFactsMany } from '../server/helpers/finalPackage.js';
import { projectPlanning } from '../server/helpers/planning/projectPlan.js';
import { synchronizePlanning } from '../server/helpers/planning/synchronize.js';

const batch = 'DEMO_COMPLETAR_COMERCIAL_RRPP_2026_11_24';
const note = 'DEMO · Datos de ejemplo completados por solicitud del usuario el 24/11/2026. No representan acuerdos ni evaluaciones reales.';
const target = new URL(env.DATABASE_URL);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = join(process.env.USERPROFILE!, '.codex', 'backups', 'panhouse', 'intake-' + stamp);
const empty = (value: unknown) => value == null || typeof value === 'string' && !value.trim() || Array.isArray(value) && !value.length;
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const topics = ['Memorias y aprendizajes personales', 'Liderazgo y crecimiento personal', 'Historias familiares', 'Bienestar y hábitos cotidianos'];
const titles = ['Los caminos de la memoria', 'Una nueva mirada', 'Las voces del tiempo', 'El valor de empezar'];

async function run() {
 assert(env.NODE_ENV === 'development' && ['localhost', '127.0.0.1'].includes(target.hostname) && target.pathname === '/panhouse', 'Only local development Panhouse is allowed');
 const rows = await db.select({p:s.proyectos, a:s.autores, service:s.servicios, budget:s.presupuestos, f:s.fichasTrazabilidad})
  .from(s.proyectos).innerJoin(s.autores, eq(s.autores.id,s.proyectos.autorId)).innerJoin(s.servicios,eq(s.servicios.id,s.proyectos.servicioId))
  .innerJoin(s.presupuestos,eq(s.presupuestos.id,s.proyectos.presupuestoId)).leftJoin(s.fichasTrazabilidad,eq(s.fichasTrazabilidad.proyectoId,s.proyectos.id)).orderBy(s.proyectos.codigo);
 const chapters = await db.select().from(s.capitulos);
 const proposals = rows.map(({p,a,service,budget,f},i) => {
  const old = f ?? {} as NonNullable<typeof f>;
  const values: Record<string, any> = {};
  const fill = (key: string, value: unknown) => { if(empty((old as any)[key])) values[key] = value; };
  const actual = Math.max(0,...chapters.filter(c=>c.proyectoId===p.id).map(c=>c.numero));
  const range = old.capitulosPactados?.match(/^(\d+)\s+a\s+(\d+)$/);
  if (!/^\d+$/.test(old.capitulosPactados ?? '')) {
   // Existing chapters are a lower bound; an example scope may also include future chapters.
   values.capitulosPactados = String(Math.max(actual,range ? Math.ceil((Number(range[1])+Number(range[2]))/2) : 8));
  }
  fill('paginasPactadas','150');
  fill('criterioExtra','DEMO · Redacción clara, revisión de coherencia y conservación de la voz del autor.');
  fill('condicionesEspeciales',[]);
  fill('ingresoFechaIngreso',p.fechaProcesoIngreso ?? p.fechaRealInicio ?? p.fechaProgramadaInicio);
  fill('ingresoServicioEjecucion','Normal');
  fill('ingresoServicioAlianza',false);
  fill('ingresoServicioPresupuesto',['Plata','Oro','Platinium'].includes(budget.nombre) ? budget.nombre : 'Oro');
  if(service.codigo==='CR') fill('ingresoServicioSubtipoCrudo','Capítulo');
  let merged = {...old,...values};
  const schedule = proyectarIngreso(service,merged);
  const end = schedule?.fechaFinComprometida.toISOString().slice(0,10) ?? p.fechaFinProyectada ?? '2027-05-23';
  fill('ingresoFechaCierre',end);
  fill('fechaDeseadaCulminacion',p.fechaDeseadaAutor ?? p.fechaFinProyectada ?? end);
  fill('temaGeneral',topics[i%topics.length]);
  fill('posibleTituloLibro',p.titulo ?? `${titles[i%titles.length]} · ${p.codigo}`);
  fill('coleccionPanhouse','Literatura');
  fill('tonoEstilo','Cercano, narrativo y reflexivo');
  fill('publicoSexo','Mixto');
  fill('publicoEdad','Adultos');
  fill('publicoPerfil','Lectores adultos interesados en experiencias personales, aprendizaje y crecimiento.');
  fill('propositoSocial','DEMO · Compartir experiencias y fomentar la lectura y la reflexión.');
  fill('objetivoComercial',['Posicionar al autor','Presentación del libro']);
  fill('matrizCiudadResidencia','Caracas');
  fill('matrizEstadoReunion','Reunión de ingreso');
  fill('matrizPropietario',i%2 ? 'Daniel Valente' : 'Paola Morales');
  fill('matrizVentaCruzada',['Impresión']);
  for(const key of ['ingresoObservaciones','matrizObservacionesComerciales']) {
   const previous = (old as any)[key] as string | null;
   if(!previous?.includes(note)) values[key] = [previous,note].filter(Boolean).join('\n');
  }
  const doc = `/demo/intake-20261124/${p.codigo}.html`;
  for(const [key,anchor] of [['matrizLinkResumen','resumen'],['matrizLinkDiagnostico','diagnostico']]) {
   if(empty((old as any)[key]) || /^https:\/\/example\.com\//.test((old as any)[key] ?? '')) values[key] = doc+'#'+anchor;
  }
  // The HTML generated below contains these three explicit example documents.
  for(const key of ['matrizBienvenidaGenerada','matrizDiagnosticoGenerado','matrizIngresoGenerado']) if(!(old as any)[key]) values[key] = true;
  merged = {...old,...values};
  for(const key of Object.keys(values)) if(JSON.stringify((old as any)[key])===JSON.stringify(values[key])) delete values[key];
  seccionFichaEditorialSchema.parse(Object.fromEntries(Object.keys(seccionFichaEditorialSchema.shape).map(k=>[k,(merged as any)[k]]).filter(([,v])=>v!==undefined)));
  seccionMatrizIngresoSchema.parse(Object.fromEntries(Object.keys(seccionMatrizIngresoSchema.shape).map(k=>[k,(merged as any)[k]]).filter(([,v])=>v!==undefined)));
  assert(evaluarPreparacionComercial({...p,...merged,autores:[{id:a.id}]}).listoParaRrpp,p.codigo+' incomplete Comercial');
  assert(evaluarPreparacionRrpp(merged,service.codigo).listoParaJefatura,p.codigo+' incomplete RRPP');
  return {p,a,service,old,values,merged};
 });
 const summary = {batch,total:proposals.length,changed:proposals.filter(x=>Object.keys(x.values).length).length,exactChapterScopes:proposals.filter(x=>'capitulosPactados' in x.values).length,fields:proposals.reduce((n,x)=>n+Object.keys(x.values).length,0)};
 if(!process.argv.includes('--apply') || summary.changed===0) { console.log(JSON.stringify({...summary,mode:'preview'},null,2)); return; }
 await mkdir(backupDir,{recursive:true});
 const dump=spawnSync('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['-h',target.hostname,'-p',target.port||'5432','-U',decodeURIComponent(target.username),'-d',target.pathname.slice(1),'-Fc','-f',join(backupDir,'before-intake.dump')],{env:{...process.env,PGPASSWORD:decodeURIComponent(target.password)},encoding:'utf8',windowsHide:true});
 assert(dump.status===0,'Backup failed: '+dump.stderr);
 await writeFile(join(backupDir,'changes.json'),JSON.stringify(proposals.map(({p,old,values})=>({id:p.id,codigo:p.codigo,before:Object.fromEntries(Object.keys(values).map(k=>[k,(old as any)[k]??null])),after:values})),null,2));
 const output=join(process.cwd(),'frontend','public','demo','intake-20261124');
 await mkdir(output,{recursive:true});
 for(const {p,a,service,merged:f} of proposals) {
  const fields = [['Proyecto',p.codigo],['Autor',a.nombre],['Servicio',service.nombre],['Ingreso',f.ingresoFechaIngreso],['Título tentativo',f.posibleTituloLibro],['Tema',f.temaGeneral],['Capítulos',f.capitulosPactados],['Páginas',f.paginasPactadas],['Fecha deseada',f.fechaDeseadaCulminacion],['Público',f.publicoPerfil],['Tono',f.tonoEstilo]];
  const table='<dl>'+fields.map(([k,v])=>`<dt>${escape(k)}</dt><dd>${escape(v)}</dd>`).join('')+'</dl>';
  await writeFile(join(output,p.codigo+'.html'),`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ingreso DEMO ${escape(p.codigo)}</title><style>body{font:16px/1.6 system-ui;max-width:850px;margin:40px auto;padding:0 24px;color:#243147}aside{background:#fff3cd;padding:16px;border-radius:8px}dt{font-weight:700;margin-top:12px}dd{margin:0}section{border-top:1px solid #ddd;margin-top:32px;padding-top:20px}nav a{margin-right:16px}</style><h1>Documentos de ingreso · ${escape(p.codigo)}</h1><aside>${escape(note)}</aside><nav><a href="#resumen">Resumen</a><a href="#diagnostico">Diagnóstico</a><a href="#ingreso">Ingreso</a><a href="#bienvenida">Bienvenida</a></nav><section id="resumen"><h2>Resumen de ingreso de ejemplo</h2>${table}</section><section id="diagnostico"><h2>Diagnóstico editorial de ejemplo</h2><p>Ficha de práctica para ${escape(f.posibleTituloLibro)}. El enfoque propuesto es ${escape(f.temaGeneral)}; el tono es ${escape(f.tonoEstilo)}.</p><p>Recomendaciones de ejemplo: acordar una estructura de ${escape(f.capitulosPactados)} capítulos, desarrollar el contenido conforme al servicio y revisar coherencia, estilo y adecuación al público objetivo. Este documento no acredita una evaluación de un manuscrito real.</p></section><section id="ingreso"><h2>Documento de ingreso de ejemplo</h2>${table}<p>Responsable de la matriz: ${escape(f.matrizPropietario)}.</p><p>Las fechas son las guardadas en la ficha de práctica. Este documento no constituye un contrato ni una aprobación editorial.</p></section><section id="bienvenida"><h2>Bienvenida de ejemplo</h2><p>Bienvenido/a, ${escape(a.nombre)}, a tu proyecto de práctica en PanHouse. El equipo utilizará esta ficha para ensayar la coordinación entre Comercial, RRPP y Producción.</p><p>Mensaje generado localmente; no enviado al autor.</p></section></html>`,'utf8');
 }
 const unchangedProjectRows=JSON.stringify((await db.select().from(s.proyectos)).sort((a,b)=>a.id.localeCompare(b.id)));
 await db.transaction(async tx=>{
  await tx.execute(sql`select pg_advisory_xact_lock(24112026)`);
  for(const {p,old,values} of proposals) {
   if(!Object.keys(values).length) continue;
   const [current]=await tx.select().from(s.fichasTrazabilidad).where(eq(s.fichasTrazabilidad.proyectoId,p.id)).for('update');
   assert(JSON.stringify(current??{})===JSON.stringify(old),'Concurrent edit detected for '+p.codigo);
   if(current) await tx.update(s.fichasTrazabilidad).set(values).where(eq(s.fichasTrazabilidad.proyectoId,p.id));
   else await tx.insert(s.fichasTrazabilidad).values({proyectoId:p.id,...values});
   await tx.insert(s.auditLogs).values({accion:batch,entityType:'proyecto',entityId:p.id,proyectoId:p.id,detalles:{requestedBy:'Usuario local',exampleData:true,fields:Object.keys(values),before:Object.fromEntries(Object.keys(values).map(k=>[k,(old as any)[k]??null])),after:values,backupDir,documents:'/demo/intake-20261124/'+p.codigo+'.html'}});
   await synchronizePlanning(tx,p.id,batch);
  }
  const facts=await projectWorkflowFactsMany(proposals.map(x=>x.p.id),tx);
  for(const f of facts) {
   assert(evaluarPreparacionComercial({...f.p,...f.traceability[0],autores:[{id:f.p.autorId}]}).listoParaRrpp,f.p.codigo+' incomplete Comercial');
   assert(evaluarPreparacionRrpp(f.traceability[0]!,f.serviceCode).listoParaJefatura,f.p.codigo+' incomplete RRPP');
   const planning=projectPlanning(f,new Date().toISOString());
   assert(planning.scopeConfirmed,f.p.codigo+' scope still unknown');
  }
  assert.equal(JSON.stringify((await tx.select().from(s.proyectos)).sort((a,b)=>a.id.localeCompare(b.id))),unchangedProjectRows,'Project workflow changed');
 });
 const facts=await projectWorkflowFactsMany(proposals.map(x=>x.p.id));
 const pending=facts.map(f=>({codigo:f.p.codigo,planning:projectPlanning(f,new Date().toISOString())})).filter(x=>x.planning.generalGap===null).map(x=>({codigo:x.codigo,motivo:x.planning.gapMessage}));
 const report={...summary,backupDir,documentFiles:proposals.length,comercialComplete:facts.length,rrppComplete:facts.length,gapCalculated:facts.length-pending.length,pending};
 await writeFile(join(backupDir,'result.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report,null,2));
}
run().finally(()=>pool.end());
