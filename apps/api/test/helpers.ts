import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { FontsController } from '../src/fonts.controller.js';
import { PrismaService } from '../src/prisma.service.js';
import { setup } from '../src/setup.js';

export type Ctx = { app: INestApplication; db: PrismaService };

export async function makeApp(): Promise<Ctx> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication({ logger: false });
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
}

// Cliente HTTP identificado como un usuario (o anónimo).
export const as = (c: Ctx, userId?: string) => {
  const h = request(c.app.getHttpServer());
  const wrap = (r: request.Test) => (userId ? r.set('X-User-Id', userId) : r);
  return {
    get: (u: string) => wrap(h.get(u)),
    post: (u: string, body?: object) => wrap(h.post(u)).send(body ?? {}),
    patch: (u: string, body?: object) => wrap(h.patch(u)).send(body ?? {}),
    put: (u: string) => wrap(h.put(u)),
    del: (u: string) => wrap(h.delete(u)),
  };
};

export async function user(c: Ctx, username: string) {
  const r = await as(c).post('/users', { username, displayName: username });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body.id as string;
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
  return r.body;
}
