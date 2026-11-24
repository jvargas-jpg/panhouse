import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../server/app.js';
import { db, pool } from '../server/db/client.js';
import { autores, preparacionesProyecto, proyectos, proyectosAutores, users } from '../server/db/schema/index.js';
import { createSession, destroySession } from '../server/helpers/session.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import { crearAutor, crearProyectoDePrueba, crearUsuario } from './helpers/fixtures.js';
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const meetUrl='https://meet.google.com/abc-defg-hij';
interface EventStream {events:Array<{kind:string;data:unknown}>;response:Response;stop:()=>Promise<void>;ended:()=>boolean;count:()=>number}

async function fixture(){
 const specialist=await crearUsuario('especialista'),project=await crearProyectoDePrueba({especialistaId:specialist.id});
 await db.update(autores).set({email:['invited@panhouse.test']}).where(eq(autores.id,project.autorId));
 const author=await crearUsuario('autor',project.autorId),other=await crearAutor({email:['other@panhouse.test']}),outsider=await crearUsuario('autor',other.id);
 const token=await createSession(author.id),otherToken=await createSession(outsider.id),staffToken=await createSession(specialist.id);
 // Streams and commands run in separate Fastify instances, sharing only PostgreSQL.
 const app=buildApp(),commands=buildApp();await commands.ready();const origin=await app.listen({port:0,host:'127.0.0.1'});
 const streams:EventStream[]=[];
 async function stream(sessionToken=token):Promise<EventStream>{
  const controller=new AbortController();const response=await fetch(origin+'/api/autor/events',{headers:{cookie:'panhouse_sid='+sessionToken},signal:controller.signal});
  expect(response.status).toBe(200);expect(response.headers.get('content-type')).toContain('text/event-stream');expect(response.headers.get('cache-control')).toContain('no-store');
  const reader=response.body!.getReader(),events:Array<{kind:string;data:unknown}>=[];let ended=false;
  const reading=(async()=>{let pending='';try{for(;;){const next=await reader.read();if(next.done)break;pending+=new TextDecoder().decode(next.value);let end:number;while((end=pending.indexOf('\n\n'))>=0){const entry=pending.slice(0,end);pending=pending.slice(end+2);const kind=entry.match(/^event: (.+)$/m)?.[1];if(kind)events.push({kind,data:JSON.parse(entry.match(/^data: (.+)$/m)?.[1]??'{}')});}}}catch(error){if(!controller.signal.aborted)throw error;}finally{ended=true;}})();
  const value={events,response,stop:async()=>{controller.abort();await reading;},ended:()=>ended,count:()=>events.filter(e=>e.kind==='change').length};streams.push(value);
  await vi.waitFor(()=>expect(events.some(e=>e.kind==='ready')).toBe(true));return value;
 }
 const send=()=>commands.inject({method:'POST',url:`/api/proyectos/${project.id}/primer-contacto/enviar`,headers:{cookie:'panhouse_sid='+staffToken},payload:{meetUrl}});
 const stop=()=>commands.inject({method:'POST',url:`/api/proyectos/${project.id}/primer-contacto/parar`,headers:{cookie:'panhouse_sid='+staffToken},payload:{}});
 const meetings=async()=>(await commands.inject({method:'GET',url:'/api/autor/meetings',headers:{cookie:'panhouse_sid='+token}})).json().meetings;
 const close=async()=>{for(const stream of streams)await stream.stop();await app.close();await commands.close();};
 return {app,commands,origin,project,author,other,outsider,token,otherToken,staffToken,stream,send,stop,meetings,close};
}
describe('Actualización del Portal Autor después de confirmar el backend',()=>{
 beforeEach(limpiarBaseDeDatos);
 it('envío y Parar llegan al autor correcto desde otra instancia, con los datos ya guardados',async()=>{
  const f=await fixture();try{
   const own=await f.stream(),foreign=await f.stream(f.otherToken);
   const sent=await f.send();expect(sent.statusCode,sent.body).toBe(200);
   await vi.waitFor(()=>expect(own.count()).toBeGreaterThan(0));expect((await f.meetings())[0].meetUrl).toBe(meetUrl);
   const before=own.count();expect((await f.stop()).statusCode).toBe(200);
   await vi.waitFor(()=>expect(own.count()).toBeGreaterThan(before));expect(await f.meetings()).toEqual([]);
   expect(foreign.count()).toBe(0);expect(own.events.every(e=>JSON.stringify(e.data)==='{}')).toBe(true);
  }finally{await f.close();}
 });
 it('no publica cambios sin commit ni cuando la transacción se revierte',async()=>{
  const f=await fixture();try{
   const own=await f.stream(),client=await pool.connect();
   try{
    await client.query('BEGIN');await client.query('INSERT INTO preparaciones_proyecto (proyecto_id,reunion_operativa_meet_url,reunion_operativa_enviada_en) VALUES ($1,$2,now())',[f.project.id,meetUrl]);
    await wait(120);expect(own.count()).toBe(0);await client.query('ROLLBACK');await wait(120);expect(own.count()).toBe(0);
    await client.query('BEGIN');await client.query('INSERT INTO preparaciones_proyecto (proyecto_id,reunion_operativa_meet_url,reunion_operativa_enviada_en) VALUES ($1,$2,now())',[f.project.id,meetUrl]);
    await wait(120);expect(own.count()).toBe(0);await client.query('COMMIT');await vi.waitFor(()=>expect(own.count()).toBe(1));
   }finally{await client.query('ROLLBACK');client.release();}
  }finally{await f.close();}
 });
 it('también actualiza al coautor y le permite limpiar datos al retirarse su acceso',async()=>{
  const f=await fixture();try{
   await db.insert(proyectosAutores).values({proyectoId:f.project.id,autorId:f.other.id});
   const own=await f.stream(),coauthor=await f.stream(f.otherToken);await f.send();await vi.waitFor(()=>expect(coauthor.count()).toBeGreaterThan(0));
   await wait(100);const before=coauthor.count();await db.delete(proyectosAutores).where(eq(proyectosAutores.autorId,f.other.id));
   await vi.waitFor(()=>expect(coauthor.count()).toBeGreaterThan(before));expect(own.count()).toBeGreaterThan(0);
  }finally{await f.close();}
 });
 it('al reconectar entrega ready para sincronizar cambios ocurridos sin conexión',async()=>{
  const f=await fixture();try{
   const first=await f.stream();await first.stop();await f.send();const reconnected=await f.stream();expect(reconnected.events[0]?.kind).toBe('ready');expect((await f.meetings())[0].meetUrl).toBe(meetUrl);
  }finally{await f.close();}
 });
 it('valida sesión y rol al conectar, y cierra una sesión revocada antes de notificar',async()=>{
  const f=await fixture();try{
   expect((await f.commands.inject({method:'GET',url:'/api/autor/events'})).statusCode).toBe(401);
   expect((await f.commands.inject({method:'GET',url:'/api/autor/events',headers:{cookie:'panhouse_sid='+f.staffToken}})).statusCode).toBe(403);
   const own=await f.stream();await destroySession(f.token);await f.send();await vi.waitFor(()=>expect(own.ended()).toBe(true));expect(own.count()).toBe(0);
  }finally{await f.close();}
 });
 it('escucha cambios guardados por trabajadores y desconecta al desactivar la cuenta',async()=>{
  const f=await fixture();try{
   const own=await f.stream();await db.insert(preparacionesProyecto).values({proyectoId:f.project.id,reunionOperativaEnviadaEn:new Date(),reunionOperativaMeetUrl:meetUrl});await vi.waitFor(()=>expect(own.count()).toBe(1));
   await db.update(users).set({activo:false}).where(eq(users.id,f.author.id));await db.update(proyectos).set({titulo:'Cambió el proyecto'}).where(eq(proyectos.id,f.project.id));await vi.waitFor(()=>expect(own.ended()).toBe(true));expect(own.count()).toBe(1);
  }finally{await f.close();}
 });
 it('el cierre del servidor termina las conexiones activas sin dejarlas colgadas',async()=>{
  const f=await fixture();try{const own=await f.stream();await f.app.close();expect(own.ended()).toBe(true);}finally{await f.close();}
 });
});
