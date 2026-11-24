import { PassThrough } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { and, inArray } from 'drizzle-orm';
import { db } from '../db/client.js';
import { proyectos } from '../db/schema/index.js';
import { env } from '../config/env.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { sessionContext } from '../helpers/session.js';
import { authorScope } from '../helpers/authorPortal.js';
import { AuthorPortalEvents, type PortalChange } from '../helpers/authorPortalEvents.js';

export async function authorPortalEventsRoutes(app:FastifyInstance){
 const events=new AuthorPortalEvents();
 app.addHook('preClose',async()=>events.close());
 app.get('/events',{preHandler:[requireAuth,requireRole('autor')]},async(req,reply)=>{
  const actor=req.user!;
  if(!actor.autorId)return reply.code(403).send({error:'La cuenta no está vinculada a un autor'});
  const token=req.cookies[env.SESSION_COOKIE_NAME]!;
  const stream=new PassThrough();
  let closed=false,release:(()=>void)|undefined,flush:ReturnType<typeof setTimeout>|undefined,heartbeat:ReturnType<typeof setInterval>|undefined;
  let pending:PortalChange[]=[],processing=Promise.resolve();
  const close=()=>{if(closed)return;closed=true;release?.();clearTimeout(flush);clearInterval(heartbeat);stream.end();};
  const sessionValid=async()=>{
   const current=await sessionContext(token);
   return current?.user.id===actor.id&&current.user.rol==='autor'&&current.user.autorId===actor.autorId;
  };
  const write=(text:string)=>{if(closed)return;if(!stream.write(text))close();};
  const refresh=async(batch:PortalChange[])=>{
   if(closed)return;if(!await sessionValid()){close();return;}
   const direct=batch.some(e=>e.userId?e.userId===actor.id:e.authorId===actor.autorId);
   const ids=[...new Set(batch.filter(e=>!e.userId&&e.projectId).map(e=>e.projectId!))];
   const owned=!direct&&ids.length?(await db.select({id:proyectos.id}).from(proyectos).where(and(inArray(proyectos.id,ids),authorScope(actor.autorId!))).limit(1)).length>0:false;
   // No project IDs, links or business fields are exposed on this connection.
   if(direct||owned)write('event: change\ndata: {}\n\n');
  };
  reply.raw.on('close',close);stream.on('error',close);
  try{
   release=await events.subscribe({disconnect:close,change:event=>{
    pending.push(event);if(flush||closed)return;
    flush=setTimeout(()=>{flush=undefined;const batch=pending;pending=[];processing=processing.then(()=>refresh(batch)).catch(close);},20);
   }});
  }catch{close();return reply.code(503).send({error:'No se pudo conectar la actualización en vivo'});}
  if(closed){release();return;}
  reply.headers({'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'private, no-store','X-Accel-Buffering':'no'});
  void reply.send(stream);
  write('retry: 1000\nevent: ready\ndata: {}\n\n');
  heartbeat=setInterval(()=>{processing=processing.then(async()=>{if(!await sessionValid())close();else write(': keep-alive\n\n');}).catch(close);},15000);
  heartbeat.unref();
  return reply;
 });
}
