import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { buildApp } from '../server/app.js';
import { db } from '../server/db/client.js';
import { authorCredentialTokens, authorMailOutbox, autores, notificaciones, preparacionesProyecto, proyectos, proyectosAutores, users, workItems } from '../server/db/schema/index.js';
import { createSession } from '../server/helpers/session.js';
import { deliverAuthorMail } from '../server/helpers/authorMail.js';
import * as audit from '../server/helpers/auditLog.js';
import { initialMeetingPath } from '../server/helpers/primerContacto.js';
import { limpiarBaseDeDatos } from './helpers/db.js';
import { crearAutor, crearProyectoDePrueba, crearUsuario } from './helpers/fixtures.js';

const smtp=vi.hoisted(()=>({send:vi.fn(async()=>({messageId:'test'}))}));
vi.mock('nodemailer',()=>({default:{createTransport:()=>({sendMail:smtp.send})}}));
const meetUrl='https://meet.google.com/abc-defg-hij';
async function fixture(){
 const specialist=await crearUsuario('especialista'),foreignSpecialist=await crearUsuario('especialista');
 const project=await crearProyectoDePrueba({especialistaId:specialist.id});
 await db.update(autores).set({email:['author@panhouse.test']}).where(eq(autores.id,project.autorId));
 const author=await crearUsuario('autor',project.autorId),other=await crearAutor({email:['other@panhouse.test']}),outsider=await crearUsuario('autor',other.id);
 const app=buildApp();await app.ready();
 const cookie=async(id:string)=>'panhouse_sid='+await createSession(id);
 const cs=await cookie(specialist.id),ca=await cookie(author.id),cf=await cookie(foreignSpecialist.id),co=await cookie(outsider.id);
 const req=(method:'GET'|'POST'|'PATCH',path:string,who=cs,payload?:unknown)=>app.inject({method,url:'/api'+path,headers:{cookie:who},...(payload?{payload:payload as any}:{})});
 const send=(url=meetUrl,who=cs)=>req('POST',`/proyectos/${project.id}/primer-contacto/enviar`,who,{meetUrl:url});
 const stop=()=>req('POST',`/proyectos/${project.id}/primer-contacto/parar`,cs,{});
 const prep=async()=>(await db.select().from(preparacionesProyecto).where(eq(preparacionesProyecto.proyectoId,project.id)))[0];
 const meetings=async(who=ca)=>(await req('GET','/autor/meetings',who)).json().meetings;
 const notices=()=>db.select().from(notificaciones).where(and(eq(notificaciones.proyectoId,project.id),eq(notificaciones.rolDestino,'autor')));
 const mails=async()=>(await db.select().from(authorMailOutbox)).filter(m=>m.key.startsWith('initial-meeting:'));
 return {app,req,project,specialist,author,other,outsider,cs,ca,cf,co,send,stop,prep,meetings,notices,mails};
}
describe('Primer contacto: invitación, reloj y reunión del autor',()=>{
 beforeEach(async()=>{await limpiarBaseDeDatos();smtp.send.mockClear();});
 afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});
 it('envía al autor sin parar el reloj; expone Meet en inicio y detalle solo a sus autores',async()=>{
  const f=await fixture();try{
   expect(await f.meetings()).toEqual([]);
   const r=await f.send();expect(r.statusCode,r.body).toBe(200);
   const p=await f.prep();expect(p?.reunionOperativaMeetUrl).toBe(meetUrl);expect(p?.reunionOperativaEnviadaEn).toBeInstanceOf(Date);expect(p?.primerContactoEn).toBeNull();expect(p?.reunionOperativaRealizada).toBe(false);
   expect(await f.meetings()).toEqual([expect.objectContaining({projectId:f.project.id,kind:'operativa_inicial',meetUrl,fechaHora:null})]);
   expect((await f.req('GET',`/autor/projects/${f.project.id}`,f.ca)).json().meetings).toHaveLength(1);
   expect(await f.meetings(f.co)).toEqual([]);expect((await f.req('GET',`/autor/projects/${f.project.id}`,f.co)).statusCode).toBe(404);
   expect(await f.notices()).toEqual([expect.objectContaining({usuarioDestinoId:f.author.id,targetPath:initialMeetingPath(f.project.id),leido:false})]);
   expect(await f.mails()).toEqual([expect.objectContaining({userId:f.author.id,path:initialMeetingPath(f.project.id),sentAt:null})]);
  }finally{await f.app.close();}
 });
 it('Parar marca realizada, retira el aviso y cancela correo pendiente; el segundo clic conserva la hora',async()=>{
  const f=await fixture();try{
   await f.send();const r=await f.stop();expect(r.statusCode,r.body).toBe(200);
   const p=await f.prep();expect(p?.primerContactoEn).toBeInstanceOf(Date);expect(p?.reunionOperativaRealizada).toBe(true);expect(p?.reunionOperativaFecha).toEqual(p?.primerContactoEn);
   expect(await f.meetings()).toEqual([]);expect((await f.req('GET',`/autor/projects/${f.project.id}`,f.ca)).json().meetings).toEqual([]);
   expect((await f.notices()).every(n=>n.leido&&!n.mensaje.includes('Tienes una reunión'))).toBe(true);expect(await f.mails()).toHaveLength(0);
   const repeat=await f.stop();expect(repeat.statusCode).toBe(200);expect(repeat.json().alreadyStopped).toBe(true);expect((await f.prep())?.primerContactoEn).toEqual(p?.primerContactoEn);
   expect((await f.send()).statusCode).toBe(409);
  }finally{await f.app.close();}
 });
 it('deduplica clics de envío concurrentes',async()=>{
  const f=await fixture();try{const results=await Promise.all([f.send(),f.send()]);for(const r of results)expect(r.statusCode,r.body).toBe(200);expect(results.map(r=>r.json().alreadySent).sort()).toEqual([false,true]);expect(await f.notices()).toHaveLength(1);expect(await f.mails()).toHaveLength(1);}finally{await f.app.close();}
 });
 it('actualiza el enlace, reemplaza el aviso anterior y mantiene el reloj activo',async()=>{
  const f=await fixture();try{
   await f.send();const next='https://meet.google.com/xyz-uvwx-rst';expect((await f.send(next)).statusCode).toBe(200);
   const notices=await f.notices();expect(notices).toHaveLength(2);expect(notices.filter(n=>!n.leido)).toHaveLength(1);expect(await f.mails()).toHaveLength(1);
   expect((await f.meetings())[0].meetUrl).toBe(next);expect((await f.prep())?.primerContactoEn).toBeNull();
  }finally{await f.app.close();}
 });
 it('incluye coautores y mantiene fuera a autores ajenos',async()=>{
  const f=await fixture();try{
   await db.insert(proyectosAutores).values({proyectoId:f.project.id,autorId:f.other.id});
   expect((await f.send()).statusCode).toBe(200);expect(await f.meetings(f.co)).toHaveLength(1);expect(await f.notices()).toHaveLength(2);expect(await f.mails()).toHaveLength(2);
   await f.stop();expect(await f.meetings(f.co)).toHaveLength(0);expect((await f.notices()).every(n=>n.leido)).toBe(true);
  }finally{await f.app.close();}
 });
 it('rechaza enlaces ajenos o incompletos y exige enviar antes de parar',async()=>{
  const f=await fixture();try{
   for(const url of ['http://meet.google.com/abc-defg-hij','https://evil.test/abc-defg-hij','https://meet.google.com.evil.test/abc-defg-hij','https://meet.google.com/','https://user:pass@meet.google.com/abc-defg-hij'])expect((await f.send(url)).statusCode,url).toBe(400);
   expect((await f.stop()).statusCode).toBe(409);expect(await f.prep()).toBeUndefined();expect(await f.notices()).toHaveLength(0);
  }finally{await f.app.close();}
 });
 it('impide enviar o parar al Especialista ajeno y al autor',async()=>{
  const f=await fixture();try{
   for(const who of [f.cf,f.ca]){expect((await f.send(meetUrl,who)).statusCode).toBe(403);expect((await f.req('POST',`/proyectos/${f.project.id}/primer-contacto/parar`,who,{})).statusCode).toBe(403);}
   expect(await f.prep()).toBeUndefined();
  }finally{await f.app.close();}
 });
 it('protege proyectos cerrados y preparaciones con procesos posteriores',async()=>{
  const f=await fixture();try{
   await db.update(proyectos).set({estado:'retirado'}).where(eq(proyectos.id,f.project.id));expect((await f.send()).statusCode).toBe(409);
   await db.update(proyectos).set({estado:'en_proceso'}).where(eq(proyectos.id,f.project.id));
   await db.insert(workItems).values({proyectoId:f.project.id,tipo:'edicion',estado:'en_progreso'});expect((await f.send()).statusCode).toBe(409);
  }finally{await f.app.close();}
 });
 it('si falta correo de un coautor revierte toda la invitación',async()=>{
  const f=await fixture();try{
   const missing=await crearAutor();await db.insert(proyectosAutores).values({proyectoId:f.project.id,autorId:missing.id});
   const r=await f.send();expect(r.statusCode,r.body).toBe(409);expect(await f.prep()).toBeUndefined();expect(await f.notices()).toHaveLength(0);expect(await f.mails()).toHaveLength(0);expect(await db.select().from(authorCredentialTokens)).toHaveLength(0);
  }finally{await f.app.close();}
 });
 it('prepara el acceso al portal para coautores sin cuenta',async()=>{
  const f=await fixture();try{
   const fresh=await crearAutor({email:['new.author@panhouse.test']});await db.insert(proyectosAutores).values({proyectoId:f.project.id,autorId:fresh.id});
   const r=await f.send();expect(r.statusCode,r.body).toBe(200);
   const [u]=await db.select().from(users).where(eq(users.autorId,fresh.id));expect(u?.rol).toBe('autor');expect(u?.activo).toBe(false);
   expect(await db.select().from(authorCredentialTokens).where(eq(authorCredentialTokens.userId,u!.id))).toHaveLength(1);expect(await f.mails()).toHaveLength(2);
  }finally{await f.app.close();}
 });
 it('no reactiva una cuenta deshabilitada administrativamente',async()=>{
  const f=await fixture();try{await db.update(users).set({activo:false}).where(eq(users.id,f.author.id));expect((await f.send()).statusCode).toBe(409);expect(await f.prep()).toBeUndefined();expect(await db.select().from(authorCredentialTokens)).toHaveLength(0);}finally{await f.app.close();}
 });
 it('revierte reloj y avisos si falla la transacción al parar',async()=>{
  const f=await fixture();try{
   await f.send();vi.spyOn(audit,'registrarEvento').mockRejectedValueOnce(new Error('simulated audit failure'));
   expect((await f.stop()).statusCode).toBe(500);expect((await f.prep())?.primerContactoEn).toBeNull();expect((await f.prep())?.reunionOperativaRealizada).toBe(false);
   expect(await f.meetings()).toHaveLength(1);expect((await f.notices())[0]?.leido).toBe(false);expect(await f.mails()).toHaveLength(1);
  }finally{await f.app.close();}
 });
 it('el guardado de contacto anterior también limpia la invitación pendiente',async()=>{
  const f=await fixture();try{
   await f.send();expect((await f.req('PATCH',`/proyectos/${f.project.id}/preparacion-inicial`,f.cs,{primerContactoEn:new Date().toISOString()})).statusCode).toBe(200);
   expect(await f.meetings()).toHaveLength(0);expect((await f.notices())[0]?.leido).toBe(true);expect(await f.mails()).toHaveLength(0);
  }finally{await f.app.close();}
 });
 it('el trabajador descarta invitaciones que ya fueron completadas',async()=>{
  const f=await fixture();try{
   await f.send();await db.update(preparacionesProyecto).set({primerContactoEn:new Date(),reunionOperativaRealizada:true}).where(eq(preparacionesProyecto.proyectoId,f.project.id));
   vi.stubEnv('SMTP_URL','smtp://test.invalid');vi.stubEnv('MAIL_FROM','test@panhouse.test');
   expect(await deliverAuthorMail()).toEqual({configured:true,sent:0});expect(smtp.send).not.toHaveBeenCalled();expect(await f.mails()).toHaveLength(0);
  }finally{await f.app.close();}
 });
 it('el correo de invitación dirige al proyecto autenticado con su enlace de Meet disponible',async()=>{
  const f=await fixture();try{
   await f.send();vi.stubEnv('SMTP_URL','smtp://test.invalid');vi.stubEnv('MAIL_FROM','test@panhouse.test');
   expect(await deliverAuthorMail()).toEqual({configured:true,sent:1});expect(smtp.send).toHaveBeenCalledTimes(1);
   const payload=(smtp.send.mock.calls as unknown as Array<[{to:string;text:string;html:string}]>)[0]![0];
   expect(payload.to).toBe('author@panhouse.test');expect(payload.text).toContain('Tienes una reunión operativa inicial');expect(payload.text).toContain(initialMeetingPath(f.project.id));
   expect((await f.mails())[0]?.sentAt).toBeInstanceOf(Date);expect((await f.meetings())[0].meetUrl).toBe(meetUrl);
  }finally{await f.app.close();}
 });
});
