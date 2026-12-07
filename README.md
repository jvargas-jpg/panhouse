# Panhouse Gestor Editorial — backend

Esqueleto inicial del backend. Node 22 + TypeScript + Fastify + Drizzle
ORM (Postgres) + BullMQ (Redis) + argon2 + sesión en cookie httpOnly.

## Requisitos

- Node.js 22+
- Docker y Docker Compose (solo para Postgres y Redis en desarrollo)

## Levantar el entorno local

```bash
cp .env.example .env
docker compose up -d
npm install
npm run db:generate   # genera el SQL de migración a partir del esquema
npm run db:migrate    # aplica las migraciones a la base de datos
npm run db:seed       # siembra catálogos base (unidades, presupuestos, servicios)
npm run dev            # levanta la API con recarga en caliente
```

La API queda en `http://localhost:3000` (o el puerto que configures en
`PORT`). El worker de BullMQ se levanta aparte, en otra terminal:

```bash
npm run worker
```

Ambos (`dev` y `worker`) corren fuera de Docker; solo Postgres y Redis
están containerizados, para iterar rápido.

## Variables de entorno

Ver [.env.example](.env.example). Los puertos de Postgres y Redis
(`POSTGRES_PORT`, `REDIS_PORT`) son configurables para no chocar con
otros contenedores que ya tengas corriendo. `DATABASE_URL` y `REDIS_URL`
deben mantenerse en sincronía manualmente con esos valores.

## Migraciones

El esquema vive en [server/db/schema/](server/db/schema/). Tras
modificarlo:

```bash
npm run db:generate   # crea el archivo SQL en server/db/migrations
npm run db:migrate    # lo aplica
```

## Tests

```bash
npm test
```

Los tests corren contra una base de datos separada
(`<POSTGRES_DB>_test`), creada automáticamente por Docker la primera vez
que se levanta el contenedor de Postgres (ver
[docker/postgres-init/01-create-test-db.sh](docker/postgres-init/01-create-test-db.sh)).
Si ya tenías el volumen de Postgres creado antes de este cambio, créala
a mano una vez:

```bash
docker compose exec postgres createdb -U panhouse panhouse_test
```

`npm test` migra automáticamente esa base antes de correr la suite
(`tests/globalSetup.ts`) y trunca las tablas entre cada test.

## Estructura

```
server/
  routes/       endpoints Fastify
  middleware/   requireAuth / requireRole (verificación siempre en servidor)
  helpers/      password, sesión, validación, reglas de negocio (pausas)
  services/     integraciones externas — MOCK hasta tener credenciales
  queue/        BullMQ (conexión, colas, workers)
  db/
    schema/     definición Drizzle (una tabla = un archivo)
    migrations/ SQL generado por drizzle-kit
```

## Pendiente (fuera de alcance de este esqueleto)

- Integraciones reales de Google Drive, WhatsApp, Claude y transcripción
  (hoy son mocks en `server/services/`, a la espera de credenciales).
- Definición detallada de la ficha de trazabilidad (hoy es un JSON
  flexible en `fichas_trazabilidad`).
- Fases y pasos específicos del proceso editorial: se cargan como datos
  en `fases`, `pasos` y `servicio_fases`, nunca hardcodeados en código.


## Contrato y entrega de Corrección

La guía solicita el contrato a partir de la última tripa completa aprobada por el Autor. El servidor cuenta sus páginas y conserva una copia de esa revisión en la carpeta raíz `Corrección`, con el nombre `Tripa completa para corregir`.

- `APP_FRONTEND_URL=http://localhost:5173` mantiene los enlaces de prueba en local. Talento Humano y el corrector abren rutas públicas sin cuenta; los enlaces se invalidan al confirmar el envío del contrato o al completar la entrega, respectivamente.
- La solicitud se envía a `jvargas@editorialpanhouse.com` mediante `SMTP_URL` y `MAIL_FROM`. Si el envío falla queda en la cola y el Especialista puede reintentarlo. El worker también procesa la cola.
- `PANHOUSE_EXTERNAL_LINK_SECRET` debe ser un secreto aleatorio de al menos 32 caracteres; es obligatorio en producción. Cambiarlo invalida los enlaces emitidos.
- El conteo de PDF es directo. Para Word se necesita LibreOffice (`PANHOUSE_SOFFICE_PATH`, si no está en la ubicación habitual) o Microsoft Word instalado en Windows. Se repagina el documento; no se estima por número de palabras.
- La duración admite de 1 a 5 días corridos y cuenta la fecha de inicio como el primer día.
- Los archivos revisado y corregido son obligatorios; el informe técnico BPG es opcional. Guardarlos no completa la etapa: el corrector debe pulsar **Completar y enviar**.
- El modo de desarrollo admite el marcado de archivo ya enviado, sin fabricar páginas ni archivos descargables. Esta omisión se rechaza en producción.
