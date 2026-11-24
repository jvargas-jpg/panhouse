import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../server/app.js';
import { db, pool } from '../server/db/client.js';
import { fichasTrazabilidad, proyectos } from '../server/db/schema/index.js';
import { createSession, destroySession } from '../server/helpers/session.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import { crearProyectoDePrueba, crearUsuario } from './helpers/fixtures.js';

async function fixture(){
 const specialist=await crearUsuario('especialista'),other=await crearUsuario('especialista'),chief=await crearUsuario('jefe_edicion'),editor=await crearUsuario('editor');
 const project=await crearProyectoDePrueba({especialistaId:specialist.id}),foreign=await crearProyectoDePrueba({especialistaId:other.id});
 await db.insert(fichasTrazabilidad).values({proyectoId:project.id});
 const token=await createSession(specialist.id),otherToken=await createSession(other.id),chiefToken=await createSession(chief.id);
 const app=buildApp(),commands=buildApp();await commands.ready();const origin=await app.listen({port:0,host:'127.0.0.1'});
 const controllers:AbortController[]=[],readers:Promise<void>[]=[];
 async function stream(){
  const controller=new AbortController();controllers.push(controller);
  const response=await fetch(origin+`/api/proyectos/${project.id}/events`,{headers:{cookie:'panhouse_sid='+token},signal:controller.signal});
  expect(response.status).toBe(200);expect(response.headers.get('content-type')).toContain('text/event-stream');
  const reader=response.body!.getReader(),events:Array<{kind:string;data:string}>=[];let ended=false;
  readers.push((async()=>{let pending='';try{for(;;){const next=await reader.read();if(next.done)break;pending+=new TextDecoder().decode(next.value);let end:number;while((end=pending.indexOf('\n\n'))>=0){const entry=pending.slice(0,end);pending=pending.slice(end+2);const kind=entry.match(/^event: (.+)$/m)?.[1];if(kind)events.push({kind,data:entry.match(/^data: (.+)$/m)?.[1]??''});}}}catch(error){if(!controller.signal.aborted)throw error;}finally{ended=true;}})());
  await vi.waitFor(()=>expect(events.some(e=>e.kind==='ready')).toBe(true));
  return {events,count:()=>events.filter(e=>e.kind==='change').length,ended:()=>ended,stop:()=>controller.abort()};
 }
 const call=(method:'GET'|'POST'|'PATCH',url:string,payload?:object,cookie=token)=>commands.inject({method,url:'/api'+url,headers:{cookie:'panhouse_sid='+cookie},payload});
 return {app,commands,project,foreign,editor,token,otherToken,chiefToken,stream,call,close:async()=>{controllers.forEach(c=>c.abort());await Promise.all(readers);await app.close();await commands.close();}};
}
describe('Cambios del proyecto en vivo',()=>{
 beforeEach(limpiarBaseDeDatos);
 it('una asignación de otra instancia llega después del commit y permite consultar al editor confirmado',async()=>{
  const f=await fixture();try{
   const stream=await f.stream();
   expect((await f.call('POST',`/proyectos/${f.project.id}/solicitar-editor`)).statusCode).toBe(201);
   await vi.waitFor(()=>expect(stream.count()).toBeGreaterThan(0));const before=stream.count();
   const result=await f.call('PATCH',`/proyectos/${f.project.id}/editor`,{editorId:f.editor.id},f.chiefToken);expect(result.statusCode,result.body).toBe(200);
   await vi.waitFor(()=>expect(stream.count()).toBeGreaterThan(before));
   const center=await f.call('GET',`/proyectos/${f.project.id}/command-center`);expect(center.statusCode,center.body).toBe(200);
   expect(center.json().guide.paths.find((p:{id:string})=>p.id==='edicion')).toMatchObject({assignee:f.editor.nombre,requirements:expect.arrayContaining([expect.objectContaining({id:'editor',satisfied:true})])});
   expect(stream.events.every(e=>e.data==='{}')).toBe(true);
  }finally{await f.close();}
 });
 it('aísla proyectos, rechaza accesos ajenos y descarta cambios revertidos',async()=>{
  const f=await fixture();try{
   expect((await f.call('GET',`/proyectos/${f.project.id}/events`,undefined,f.otherToken)).statusCode).toBe(403);
   expect((await f.commands.inject({method:'GET',url:`/api/proyectos/${f.project.id}/events`})).statusCode).toBe(401);
   const stream=await f.stream(),client=await pool.connect();
   try{
    await client.query('BEGIN');await client.query('UPDATE proyectos SET titulo=$2 WHERE id=$1',[f.project.id,'Revertido']);await client.query('ROLLBACK');
    await db.update(proyectos).set({titulo:'Proyecto ajeno'}).where(eq(proyectos.id,f.foreign.id));
    await new Promise(r=>setTimeout(r,150));expect(stream.count()).toBe(0);
    await db.update(proyectos).set({titulo:'Confirmado'}).where(eq(proyectos.id,f.project.id));await vi.waitFor(()=>expect(stream.count()).toBe(1));
   }finally{client.release();}
  }finally{await f.close();}
 });
 it('revocar la sesión cierra el canal y reconectar entrega una señal de sincronización',async()=>{
  const f=await fixture();try{
   const first=await f.stream();first.stop();await vi.waitFor(()=>expect(first.ended()).toBe(true));
   const second=await f.stream();expect(second.events[0]?.kind).toBe('ready');
   await destroySession(f.token);await db.update(proyectos).set({titulo:'Cambio posterior'}).where(eq(proyectos.id,f.project.id));
   await vi.waitFor(()=>expect(second.ended()).toBe(true));expect(second.count()).toBe(0);
  }finally{await f.close();}
 });
});
