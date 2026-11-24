import { PassThrough } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { sessionContext } from '../helpers/session.js';
import { verificarAccesoFichaViva } from '../helpers/fichaViva.js';
import { AuthorPortalEvents } from '../helpers/authorPortalEvents.js';

// Reutiliza el bus transaccional de PostgreSQL. Solo emite señales; los datos
// siempre se consultan de nuevo con los permisos del expediente.
export async function projectEventsRoutes(app:FastifyInstance) {
 const events=new AuthorPortalEvents();
 app.addHook('preClose',async()=>events.close());
 app.get('/proyectos/:id/events',{preHandler:[requireAuth,requireRole('especialista','jefe_area','rrpp','admin')]},async(req,reply)=>{
  const {id}=z.object({id:z.string().uuid()}).parse(req.params),actor=req.user!;
  await verificarAccesoFichaViva(id,actor);
  const token=req.cookies[env.SESSION_COOKIE_NAME]!,stream=new PassThrough();
  let closed=false,release:(()=>void)|undefined,flush:ReturnType<typeof setTimeout>|undefined,heartbeat:ReturnType<typeof setInterval>|undefined;
  let processing=Promise.resolve();
  const close=()=>{if(closed)return;closed=true;release?.();clearTimeout(flush);clearInterval(heartbeat);stream.end();};
  const authorized=async()=>{
   const current=await sessionContext(token);
   if(current?.user.id!==actor.id||current.user.rol!==actor.rol)return false;
   try{await verificarAccesoFichaViva(id,current.user);return true;}catch{return false;}
  };
  const write=(message:string)=>{if(!closed&&!stream.write(message))close();};
  reply.raw.on('close',close);stream.on('error',close);
  try{
   release=await events.subscribe({disconnect:close,change:event=>{
    if(closed||event.projectId!==id||flush)return;
    flush=setTimeout(()=>{flush=undefined;processing=processing.then(async()=>{if(!await authorized())close();else write('event: change\ndata: {}\n\n');}).catch(close);},20);
   }});
  }catch{close();return reply.code(503).send({error:'No se pudo conectar la actualización en vivo'});}
  if(closed){release();return;}
  reply.headers({'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'private, no-store','X-Accel-Buffering':'no'});
  void reply.send(stream);write('retry: 1000\nevent: ready\ndata: {}\n\n');
  heartbeat=setInterval(()=>{processing=processing.then(async()=>{if(!await authorized())close();else write(': keep-alive\n\n');}).catch(close);},15000);heartbeat.unref();
  return reply;
 });
}
