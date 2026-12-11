import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { limpiarBaseDeDatos } from './helpers/db.js';
import { crearUsuario } from './helpers/fixtures.js';
import { crearAppDePrueba } from './helpers/testApp.js';

describe('Autenticación', () => {
  beforeEach(async () => {
    await limpiarBaseDeDatos();
  });

  // Crear cuentas es una acción administrativa, no un formulario
  // público — ver server/db/createUser.ts. Este test deja fijado que
  // la ruta no vuelva a existir por accidente.
  it('POST /api/auth/register no existe (registro público cerrado)', async () => {
    const app = crearAppDePrueba();
    await app.ready();

    const respuesta = await request(app.server).post('/api/auth/register').send({
      email: 'quien-sea@panhouse.test',
      password: 'password123',
      nombre: 'Quien Sea',
      rol: 'direccion',
    });

    expect(respuesta.status).toBe(404);

    await app.close();
  });

  it('permite iniciar sesión con credenciales válidas y devuelve cookie httpOnly', async () => {
    const app = crearAppDePrueba();
    await app.ready();

    const usuario = await crearUsuario('direccion');

    const respuesta = await request(app.server).post('/api/auth/login').send({
      email: usuario.email,
      password: 'password123',
    });

    expect(respuesta.status).toBe(200);
    const cookie = respuesta.headers['set-cookie']?.[0];
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);

    await app.close();
  });

  it('rechaza el login con contraseña incorrecta', async () => {
    const app = crearAppDePrueba();
    await app.ready();

    const usuario = await crearUsuario('comercial');

    const respuesta = await request(app.server).post('/api/auth/login').send({
      email: usuario.email,
      password: 'incorrecta',
    });

    expect(respuesta.status).toBe(401);

    await app.close();
  });

  it('rechaza el login de un correo que no existe', async () => {
    const app = crearAppDePrueba();
    await app.ready();

    const respuesta = await request(app.server).post('/api/auth/login').send({
      email: 'no-existe@panhouse.test',
      password: 'password123',
    });

    expect(respuesta.status).toBe(401);

    await app.close();
  });

  it('GET /api/auth/me devuelve el usuario autenticado usando la cookie de sesión', async () => {
    const app = crearAppDePrueba();
    await app.ready();

    const usuario = await crearUsuario('direccion');

    const login = await request(app.server).post('/api/auth/login').send({
      email: usuario.email,
      password: 'password123',
    });
    const cookie = login.headers['set-cookie'];
    if (!cookie) throw new Error('El login no devolvió cookie de sesión');

    const respuesta = await request(app.server).get('/api/auth/me').set('Cookie', cookie);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.user.email).toBe(usuario.email);

    await app.close();
  });

  it.each(['comercial', 'rrpp', 'jefe_area'] as const)('guarda el perfil propio de %s y lo conserva al iniciar una nueva sesión', async (rol) => {
    const app = crearAppDePrueba(); await app.ready();
    try {
      const user = await crearUsuario(rol);
      const credentials = { email: user.email, password: 'password123' };
      const login = await request(app.server).post('/api/auth/login').send(credentials);
      const cookie = login.headers['set-cookie']!;
      const avatarUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVxkAAAAASUVORK5CYII=';
      const response = await request(app.server).patch('/api/auth/profile').set('Cookie', cookie).send({ nombre: '  Ana Comercial  ', avatarUrl });
      expect(response.status).toBe(200);
      expect(response.body.user).toMatchObject({ id: user.id, nombre: 'Ana Comercial', avatarUrl, rol });
      const secondLogin = await request(app.server).post('/api/auth/login').send(credentials);
      expect(secondLogin.body.user).toMatchObject({ nombre: 'Ana Comercial', avatarUrl });
      const me = await request(app.server).get('/api/auth/me').set('Cookie', secondLogin.headers['set-cookie']!);
      expect(me.body.user).toMatchObject({ nombre: 'Ana Comercial', avatarUrl });
      const withoutPhoto = await request(app.server).patch('/api/auth/profile').set('Cookie', cookie).send({ nombre: 'Ana Comercial', avatarUrl: null });
      expect(withoutPhoto.body.user.avatarUrl).toBeNull();
    } finally { await app.close(); }
  });

  it('rechaza cambios de identidad ajena, campos administrativos y fotos inválidas', async () => {
    const app = crearAppDePrueba(); await app.ready();
    try {
      const owner = await crearUsuario('comercial');
      const other = await crearUsuario('comercial');
      expect((await request(app.server).patch('/api/auth/profile').send({ nombre: 'Sin sesión' })).status).toBe(401);
      const login = await request(app.server).post('/api/auth/login').send({ email: owner.email, password: 'password123' });
      const cookie = login.headers['set-cookie']!;
      for (const body of [
        { nombre: 'Intruso', id: other.id }, { nombre: 'Intruso', rol: 'admin' }, { nombre: ' ' },
        { nombre: 'Ana', avatarUrl: 'data:image/svg+xml;base64,PHN2Zz4=' },
        { nombre: 'Ana', avatarUrl: 'data:image/png;base64,aW52YWxpZA==' },
        { nombre: 'Ana', avatarUrl: 'https://example.test/photo.png' },
      ]) expect((await request(app.server).patch('/api/auth/profile').set('Cookie', cookie).send(body)).status).toBe(400);
      const unchanged = await request(app.server).get('/api/auth/me').set('Cookie', cookie);
      expect(unchanged.body.user.nombre).toBe(owner.nombre);
      expect(unchanged.body.user.rol).toBe('comercial');
    } finally { await app.close(); }
  });
});
