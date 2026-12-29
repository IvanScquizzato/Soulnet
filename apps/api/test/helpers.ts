import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { FeedMemory } from '../src/feed/memory.js';
import { FontsController } from '../src/fonts.controller.js';
import { SearchMemory } from '../src/search/memory.js';
import { SearchLimit } from '../src/search/search.controller.js';
import { PrismaService } from '../src/prisma.service.js';
import { OPTIONS, setup } from '../src/setup.js';

export type Ctx = { app: NestExpressApplication; db: PrismaService };

export async function makeApp(): Promise<Ctx> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication<NestExpressApplication>({ ...OPTIONS, logger: false });
  setup(app);
  await app.init();
  return { app, db: app.get(PrismaService) };
}

// Deja la base vacía (TRUNCATE no dispara los triggers que impiden borrar) y repone el catálogo de fuentes.
export async function reset(c: Ctx) {
  const t = await c.db.$queryRawUnsafe<{ tablename: string }[]>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  );
  await c.db.$executeRawUnsafe(`TRUNCATE ${t.map((x) => `"${x.tablename}"`).join(', ')} CASCADE`);
  await c.app.get(FontsController).onApplicationBootstrap();
  // lo que las feeds y la búsqueda tienen en memoria era de la base de antes
  c.app.get(FeedMemory).clear();
  c.app.get(SearchMemory).clear();
  c.app.get(SearchLimit).searches.clear();
  c.app.get(SearchLimit).suggestions.clear();
}

export const ORIGIN = 'http://app.test'; // el origen de la aplicación en los tests (env.ts)

// Las cookies que dejó una respuesta, para mandarlas en las siguientes.
export const cookiesOf = (r: request.Response) =>
  ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((x) => x.split(';')[0]).join('; ');

// Cliente HTTP con esas cookies (o sin sesión). `ip`: desde dónde se pide.
export const withCookie = (c: Ctx, cookie?: string, ip?: string) => {
  const h = request(c.app.getHttpServer());
  const wrap = (r: request.Test) => {
    r.set('Origin', ORIGIN);
    if (ip) r.set('X-Forwarded-For', ip);
    return cookie ? r.set('Cookie', cookie) : r;
  };
  return {
    get: (u: string) => wrap(h.get(u)),
    post: (u: string, body?: object) => wrap(h.post(u)).send(body ?? {}),
    patch: (u: string, body?: object) => wrap(h.patch(u)).send(body ?? {}),
    put: (u: string) => wrap(h.put(u)),
    del: (u: string) => wrap(h.delete(u)),
  };
};

// Cliente HTTP identificado como un usuario (con la cookie que dio dev-login) o sin sesión.
const sessions = new Map<string, string>();
export const as = (c: Ctx, userId?: string) => withCookie(c, userId && sessions.get(userId));

export async function devLogin(c: Ctx, username: string) {
  const r = await withCookie(c).post('/auth/dev-login', { username });
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  return cookiesOf(r);
}

// Un usuario con su cuenta y una sesión abierta.
export async function user(c: Ctx, name: string) {
  const username = name.toLowerCase();
  const u = await c.db.user.create({
    data: { username, displayName: name, feed: { create: {} }, account: { create: { email: `${username}@soulnet.test`, emailVerified: true } } },
  });
  sessions.set(u.id, await devLogin(c, username));
  return u.id;
}

// Sube un archivo como lo haría el cliente: pide la URL firmada, sube directo al almacenamiento y confirma.
export async function upload(c: Ctx, me: string, kind: string, mime: string, bytes: Buffer, meta: object = {}) {
  const r = await as(c, me).post('/files', { kind, mime, size: bytes.length });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  const put = await fetch(r.body.upload.url, { method: 'PUT', headers: r.body.upload.headers, body: new Uint8Array(bytes) });
  if (!put.ok) throw new Error(`PUT ${put.status}: ${await put.text()}`);
  const done = await as(c, me).post(`/files/${r.body.file.id}/complete`, meta);
  if (done.status !== 201) throw new Error(JSON.stringify(done.body));
  return done.body.id as string;
}

export const png = (n = 64) => Buffer.alloc(n, 7);

// Un estilo mínimo; clean() completa lo que falta.
export const styleData = (extra: object = {}) => ({ font: 'vt323', size: 22, accent: '#ff3366', ...extra });

export async function newStyle(c: Ctx, me: string, extra: object = {}) {
  const r = await as(c, me).post('/styles', { name: 'Mi estilo', data: styleData(), ...extra });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body as { id: string; versions: { id: string; number: number; isPublic: boolean }[] };
}

export async function newPost(c: Ctx, me: string, versionId: string, extra: object = {}) {
  const r = await as(c, me).post('/posts', { styleVersionId: versionId, text: [{ t: 'Hola', s: 'base' }], ...extra });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body.post;
}
