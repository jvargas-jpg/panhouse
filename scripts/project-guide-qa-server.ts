/** Local, disposable QA: no workers, corporate Drive or outbound email. */
import 'dotenv/config';
import { Pool } from 'pg';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
const name=process.env.PANHOUSE_QA_DB??'panhouse_operation_preview';
if(!/^panhouse_(guide|operation)_preview(?:_[a-z0-9_]+)?$/.test(name)||name.length>63)throw Error('Invalid disposable QA database name');
const source=new URL(process.env.DATABASE_URL!);
if(!['localhost','127.0.0.1'].includes(source.hostname))throw Error('QA requires local PostgreSQL');
const admin=new Pool({connectionString:source.toString()});
if((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[name])).rowCount)throw Error('QA database exists; it will not be overwritten.');
await admin.query(`CREATE DATABASE "${name}"`);await admin.end();
source.pathname='/'+name;process.env.DATABASE_URL=source.toString();process.env.NODE_ENV='development';
process.env.APP_FRONTEND_URL='http://127.0.0.1:5177';
const {db}=await import('../server/db/client.js');
await migrate(db,{migrationsFolder:'./server/db/migrations'});
const schema=await import('../server/db/schema/index.js');
const {crearUsuario,crearProyectoDePrueba,completarPreparacionDePrueba}=await import('../tests/helpers/fixtures.js');
const {solicitarEditor}=await import('../server/helpers/proyectos.js');
const {createSession}=await import('../server/helpers/session.js');
const specialist=await crearUsuario('especialista'),chief=await crearUsuario('jefe_area'),editorChief=await crearUsuario('jefe_edicion');
await db.update(schema.users).set({nombre:'Elena · Especialista QA'}).where(eq(schema.users.id,specialist.id));
await db.update(schema.users).set({nombre:'Jefatura QA'}).where(eq(schema.users.id,chief.id));
const initial=await crearProyectoDePrueba({especialistaId:specialist.id,jefeAreaId:chief.id});
await db.update(schema.servicios).set({codigo:'EF',nombre:'Escritura Fantasma'}).where(eq(schema.servicios.id,initial.servicioId));
await db.update(schema.proyectos).set({titulo:'La casa de las palabras',notificadoJefatura:true}).where(eq(schema.proyectos.id,initial.id));
await db.update(schema.autores).set({nombre:'Elisa Vega'}).where(eq(schema.autores.id,initial.autorId));
await db.insert(schema.fichasTrazabilidad).values({proyectoId:initial.id});
await db.insert(schema.projectAssignments).values({proyectoId:initial.id,tipo:'especialista',usuarioId:specialist.id,asignadoPorId:chief.id});
const waiting=await crearProyectoDePrueba({especialistaId:specialist.id,jefeAreaId:chief.id});
await db.update(schema.proyectos).set({servicioId:initial.servicioId,titulo:'El oficio de recordar',notificadoJefatura:true}).where(eq(schema.proyectos.id,waiting.id));
await db.update(schema.autores).set({nombre:'Andrés Méndez'}).where(eq(schema.autores.id,waiting.autorId));
await db.insert(schema.fichasTrazabilidad).values({proyectoId:waiting.id});
await completarPreparacionDePrueba(waiting.id);await solicitarEditor(waiting.id,specialist.id);
const unassigned=await crearProyectoDePrueba({jefeAreaId:chief.id});
await db.update(schema.proyectos).set({servicioId:initial.servicioId,titulo:'Una historia por comenzar',notificadoJefatura:true}).where(eq(schema.proyectos.id,unassigned.id));
await db.insert(schema.fichasTrazabilidad).values({proyectoId:unassigned.id});
const portfolio:Record<string,string>={};
if(process.env.PANHOUSE_QA_PORTFOLIO==='1') {
 const {asignarEditor}=await import('../server/helpers/proyectos.js');
 const {crearCapitulo,actualizarCapituloAutor,actualizarCapituloEditor}=await import('../server/helpers/capitulos.js');
 const editor=await crearUsuario('editor');
 for(const p of [initial,waiting])await db.update(schema.proyectos).set({fechaRealInicio:'2026-11-23',fechaProgramadaInicio:'2026-11-23',fechaObjetivo:'2027-03-31'}).where(eq(schema.proyectos.id,p.id));
 await db.update(schema.users).set({nombre:'Mateo Ríos'}).where(eq(schema.users.id,editor.id));
 for(const [key,title] of [['assigned','El mapa de los días'],['chapters','Donde habitan las historias']]) {
  const p=await crearProyectoDePrueba({especialistaId:specialist.id,jefeAreaId:chief.id});
  await db.update(schema.proyectos).set({servicioId:initial.servicioId,titulo:title,notificadoJefatura:true,fechaRealInicio:'2026-11-23',fechaProgramadaInicio:'2026-11-23',fechaObjetivo:'2027-03-31'}).where(eq(schema.proyectos.id,p.id));
  await db.insert(schema.fichasTrazabilidad).values({proyectoId:p.id});
  await completarPreparacionDePrueba(p.id);
  await solicitarEditor(p.id,specialist.id);await asignarEditor(p.id,editor.id,editorChief.id);
  portfolio[key!]=p.id;
  if(key==='chapters')for(const numero of [1,2,3]) {
   await crearCapitulo(p.id,numero,editor.id);
   await actualizarCapituloEditor(p.id,numero,{fechaInicioEditor:'2026-11-18',fechaEntregaEditor:'2026-11-19'},editor.id);
   if(numero<3)await actualizarCapituloAutor(p.id,numero,{fechaEnvioAutor:'2026-11-20',...(numero===2?{fechaRespuestaReal:'2026-11-21'}:{})},specialist.id);
  }
 }
 if(process.env.PANHOUSE_QA_PROCESS_MAP==='1') {
  const p=await crearProyectoDePrueba({especialistaId:specialist.id,jefeAreaId:chief.id});
  await db.update(schema.servicios).set({codigo:'SE',nombre:'Sello editorial'}).where(eq(schema.servicios.id,p.servicioId));
  await db.update(schema.proyectos).set({titulo:'El jardín de las posibilidades',notificadoJefatura:true,fechaRealInicio:'2026-11-23',fechaProgramadaInicio:'2026-11-23'}).where(eq(schema.proyectos.id,p.id));
  await db.insert(schema.fichasTrazabilidad).values({proyectoId:p.id});await completarPreparacionDePrueba(p.id);
  portfolio.creative=p.id;
 }
}
const {buildApp}=await import('../server/app.js');
if(process.env.PANHOUSE_QA_PLANNING==='1'){
 const p=await crearProyectoDePrueba({especialistaId:specialist.id,jefeAreaId:chief.id});
 const editor=await crearUsuario('editor');
 await db.update(schema.proyectos).set({servicioId:initial.servicioId,titulo:'QA EF · La ruta de una historia',tituloDefinitivo:'La ruta de una historia',subtituloDefinitivo:'Un libro en movimiento',notificadoJefatura:true,fechaRealInicio:'2026-11-02',fechaFinProyectada:'2026-12-10'}).where(eq(schema.proyectos.id,p.id));
 await db.insert(schema.fichasTrazabilidad).values({proyectoId:p.id,capitulosPactados:'2'});
 await completarPreparacionDePrueba(p.id);
 await db.update(schema.proyectos).set({editorId:editor.id}).where(eq(schema.proyectos.id,p.id));
 await db.insert(schema.projectAssignments).values({proyectoId:p.id,tipo:'editor',usuarioId:editor.id,asignadoPorId:editorChief.id});
 const [c]=await db.insert(schema.capitulos).values({proyectoId:p.id,numero:1,fechaInicioEditor:'2026-11-02',fechaEntregaEditor:'2026-11-09',fechaEnvioAutor:'2026-11-09',fechaRespuestaReal:'2026-11-15'}).returning();
 await db.insert(schema.capitulos).values({proyectoId:p.id,numero:2,fechaInicioEditor:'2026-11-16'});
 const chapters=await db.select().from(schema.capitulos).where(eq(schema.capitulos.proyectoId,p.id));
 for(const c of chapters)await db.insert(schema.workItems).values({proyectoId:p.id,tipo:'edicion',businessKey:'capitulo:'+c.id,estado:c.numero===1?'completado':'en_progreso',fechaInicioReal:c.numero===1?'2026-11-15':'2026-11-16',fechaFinReal:c.numero===1?'2026-11-16':null});
 await db.update(schema.capitulos).set({fechaEntregaEditor:'2026-11-16'}).where(eq(schema.capitulos.id,c!.id));
 await db.insert(schema.reunionesExtraccion).values({proyectoId:p.id,numero:2,fechaHora:new Date('2026-11-16T04:00:00Z'),duracionMinutos:60,realizada:true,videoUrl:'https://example.test/extraction-2',notasGeminiUrl:'https://example.test/notes-2'});
 await db.insert(schema.auditLogs).values([{proyectoId:p.id,actorId:specialist.id,accion:'CAPITULO_EDITOR_ENTREGADO',entityType:'capitulo',entityId:c!.id,detalles:{numero:1,fecha:'2026-11-09'}},{proyectoId:p.id,actorId:specialist.id,accion:'CAPITULO_FEEDBACK_APLICADO',entityType:'capitulo',entityId:c!.id,detalles:{numero:1,fecha:'2026-11-16'}}]);
 await db.insert(schema.direccionesCreativas).values({proyectoId:p.id,workItemId:await db.insert(schema.workItems).values({proyectoId:p.id,tipo:'direccion_creativa'}).returning().then(r=>r[0]!.id),tipo:'concepto_portada',fechaSolicitud:'2026-11-16'});
 const {synchronizePlanning}=await import('../server/helpers/planning/synchronize.js');
 await db.transaction(tx=>synchronizePlanning(tx,p.id,'QA_SCENARIO','2026-11-23T12:00:00Z'));
 portfolio.planning=p.id;
}
const app=buildApp();
const qaAdmin=process.env.PANHOUSE_QA_PLANNING==='1'?await crearUsuario('admin'):null;
const roles={especialista:specialist.id,jefatura:chief.id,edicion:editorChief.id,...(qaAdmin?{admin:qaAdmin.id}:{})};
app.get<{Params:{role:string};Querystring:{project?:string}}>('/api/__qa/session/:role',async(req,reply)=>{
 const id=roles[req.params.role as keyof typeof roles];if(!id)return reply.code(404).send();
 const token=await createSession(id);
 const project=req.query.project==='waiting'?waiting.id:req.query.project==='initial'?initial.id:null;
 return reply.setCookie('panhouse_sid',token,{path:'/',httpOnly:true,sameSite:'lax'}).redirect(project?'/proyectos/'+project:'/');
});
app.get('/api/__qa/context',async()=>({initial:initial.id,waiting:waiting.id,unassigned:unassigned.id,portfolio}));
await app.listen({host:'127.0.0.1',port:3017});
console.log('Project Guide QA ready on 3017; Vite 5177. Database: '+name+'. No external services.');
