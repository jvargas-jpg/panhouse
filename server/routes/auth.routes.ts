import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import { users,securityEvents } from '../db/schema/index.js';
import { verifyPassword } from '../helpers/password.js';
import { createSession, destroySession } from '../helpers/session.js';
import { parseOrReply } from '../helpers/validate.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';

const avatarSchema = z.string().max(350_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/).refine(value => {
  const [header, data] = value.split(',');
  if (!header || !data) return false;
  const bytes = Buffer.from(data!, 'base64');
  if (header!.includes('/png')) return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (header!.includes('/jpeg')) return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
}, 'La foto debe ser una imagen PNG, JPG o WebP válida.');
const profileSchema = z.object({ nombre: z.string().trim().min(2).max(100), avatarUrl: avatarSchema.nullable().optional() }).strict();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(env.SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: env.SESSION_TTL_HOURS * 3600,
  });
}

// No hay POST /register: crear cuentas de equipo (o de autor) es una
// acción administrativa, no un formulario público — ver
// server/db/createUser.ts para provisión manual mientras no exista el
// flujo real de alta/baja de usuarios (RF pendiente).
export async function authRoutes(app: FastifyInstance) {
  app.post('/login', async (request, reply) => {
    if(request.headers.origin&&request.headers.origin!==new URL(env.APP_FRONTEND_URL).origin)return reply.code(403).send({error:'Origen no autorizado'});
    const body = parseOrReply(loginSchema, request.body, reply);
    if (!body) return;

    const user = await db.query.users.findFirst({ where: eq(users.email, body.email) });
    if (!user || !user.activo || ['disenador','corrector'].includes(user.rol) || !(await verifyPassword(user.passwordHash, body.password))) {
      await db.insert(securityEvents).values({action:'LOGIN_FAILURE',targetUserId:user?.id??null,ip:request.ip.slice(0,64),userAgent:request.headers['user-agent']?.slice(0,400)});
      return reply.code(401).send({ error: 'Credenciales inválidas' });
    }

    const token = await createSession(user.id,{ip:request.ip,userAgent:request.headers['user-agent']});
    setSessionCookie(reply, token);

    return reply.send({
      user: { id: user.id, email: user.email, nombre: user.nombre, rol: user.rol, avatarUrl: user.avatarUrl },
    });
  });

  app.post('/logout', { preHandler: requireAuth }, async (request, reply) => {
    const token = request.cookies[env.SESSION_COOKIE_NAME];
    if (token) await destroySession(token);
    reply.clearCookie(env.SESSION_COOKIE_NAME, { path: '/' });
    return reply.send({ ok: true });
  });

  app.get('/me', { preHandler: requireAuth }, async (request, reply) => {
    return reply.send({ user: request.user });
  });

  app.patch('/profile', { preHandler: [requireAuth, requireRole('comercial', 'rrpp', 'jefe_area')] }, async (request, reply) => {
    const body = parseOrReply(profileSchema, request.body, reply);
    if (!body) return;
    const [updated] = await db.update(users).set({ nombre: body.nombre,
      ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}), updatedAt: new Date(),
    }).where(eq(users.id, request.user!.id)).returning({ nombre: users.nombre, avatarUrl: users.avatarUrl });
    return reply.send({ user: { ...request.user!, ...updated } });
  });
}
