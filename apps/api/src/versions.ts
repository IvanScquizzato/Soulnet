// Versiones de estilo que se mandan una sola vez (CLAUDE.md, "Versiones de estilo: se mandan una sola vez").
// - Una versión no cambia nunca, así que el cliente la guarda. Cada post lleva solo la clave corta de su versión
//   (`styleVersion: "2f"`, StyleVersion.key en base 36).
// - El cliente avisa con el encabezado X-Known-Versions qué versiones ya tiene; la respuesta trae en `versions`
//   completas solo las que le faltan, una vez cada una, en el mismo pedido.
// - GET /versions/:key: la parte cacheable de una versión, para el caso raro en que al cliente le falta una (con el
//   mapa `files` de sus imágenes, que suma signer.ts).
import { Controller, ExecutionContext, Get, NotFoundException, Param, Res, createParamDecorator } from '@nestjs/common';
import type { Response } from 'express';
import { Me, Public } from './auth.js';
import { Prisma } from './generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import { FILES_EXTRA } from './signer.js';
import { imagesOf, visibleTo } from './views.js';

export const KNOWN_HEADER = 'X-Known-Versions';
export const MAX_KNOWN = 200;

// La clave como viaja: base 36, en minúsculas.
export const keyText = (k: number) => k.toString(36);

// De texto a clave; null si está mal formada.
export function parseKey(s: unknown): number | null {
  if (typeof s !== 'string' || !/^[0-9a-z]{1,10}$/.test(s)) return null;
  const n = parseInt(s, 36);
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
}

// Las claves que el cliente ya tiene (encabezado X-Known-Versions). Se ignoran, sin error, las mal formadas y las que
// pasen de 200.
export function parseKnown(h: unknown): Set<number> {
  const out = new Set<number>();
  if (typeof h !== 'string') return out;
  for (const s of h.split(',').slice(0, MAX_KNOWN)) {
    const k = parseKey(s.trim());
    if (k !== null) out.add(k);
  }
  return out;
}

export const Known = createParamDecorator((_: unknown, ctx: ExecutionContext): Set<number> =>
  parseKnown(ctx.switchToHttp().getRequest().headers[KNOWN_HEADER.toLowerCase()]),
);

// Lo que se cachea de una versión: solo lo que no cambia nunca.
export const cacheableSelect = {
  key: true,
  id: true,
  styleId: true,
  number: true,
  type: true,
  name: true,
  data: true,
  images: { select: { assetId: true, fileId: true } },
} satisfies Prisma.StyleVersionSelect;

type CacheableRow = Prisma.StyleVersionGetPayload<{ select: typeof cacheableSelect }>;

export const cacheableView = (v: CacheableRow) => ({
  key: keyText(v.key),
  id: v.id,
  styleId: v.styleId,
  number: v.number,
  type: v.type,
  name: v.name,
  data: v.data,
  images: imagesOf(v.images),
});

type WithVersion = { styleVersion?: string; quote?: unknown; replyTo?: unknown };

// Las claves de versión que usan estos posts, con sus citas y sus posts respondidos (un post borrado no lleva versión).
function keysOf(posts: unknown[], into: Set<string>) {
  for (const p of posts as (WithVersion | null | undefined)[]) {
    if (!p) continue;
    if (p.styleVersion) into.add(p.styleVersion);
    keysOf([p.quote, p.replyTo], into);
  }
  return into;
}

// El mapa `clave → versión` de las versiones que usan estos posts (o un perfil) y que el cliente no tiene, en una sola consulta.
// `extra`: los archivos de las imágenes de las versiones que usan y que el cliente ya tiene (no viajan en `versions`,
// pero sus URLs vencen, así que van en `files`).
export async function versionsFor(db: PrismaService, known: Set<number>, posts: unknown[]) {
  const used = [...keysOf(posts, new Set())].map(parseKey).filter((k): k is number => k !== null);
  const want = used.filter((k) => !known.has(k));
  const have = used.filter((k) => known.has(k));
  const [rows, imgs] = await Promise.all([
    want.length ? db.styleVersion.findMany({ where: { key: { in: want } }, select: cacheableSelect }) : [],
    have.length ? db.styleImage.findMany({ where: { version: { key: { in: have } } }, select: { fileId: true } }) : [],
  ]);
  return {
    versions: Object.fromEntries(rows.map((r) => [keyText(r.key), cacheableView(r)])),
    extra: imgs.map((i) => i.fileId),
  };
}

// Una lista de posts: { items, next, versions } (y `files`, que suma signer.ts).
export async function listResponse<T>(db: PrismaService, known: Set<number>, r: { items: T[]; next: string | null }) {
  const v = await versionsFor(db, known, r.items);
  return { items: r.items, next: r.next, versions: v.versions, [FILES_EXTRA]: v.extra };
}

// Un solo post: { post, versions } (y `files`).
export async function postResponse<T>(db: PrismaService, known: Set<number>, post: T) {
  const v = await versionsFor(db, known, [post]);
  return { post, versions: v.versions, [FILES_EXTRA]: v.extra };
}

// Un perfil, con su versión de perfil puesta: { ...perfil, versions } (y `files`).
export async function profileResponse<T extends { profileVersion: string | null }>(db: PrismaService, known: Set<number>, user: T) {
  const v = await versionsFor(db, known, user.profileVersion ? [{ styleVersion: user.profileVersion }] : []);
  return { ...user, versions: v.versions, [FILES_EXTRA]: v.extra };
}

@Controller('versions')
export class VersionsController {
  constructor(private readonly db: PrismaService) {}

  // Solo si quien pide la puede ver (las públicas, y las privadas a su autor). Si no existe o no la puede ver, el mismo
  // 404: las claves son correlativas y no tienen que dejar adivinar versiones privadas.
  @Public({ shared: true })
  @Get(':key')
  async get(@Param('key') raw: string, @Res({ passthrough: true }) res: Response, @Me() me?: string) {
    const key = parseKey(raw);
    const v = key === null ? null : await this.db.styleVersion.findFirst({
      where: { key, ...visibleTo(me) },
      select: { ...cacheableSelect, isPublic: true },
    });
    if (!v) throw new NotFoundException('No existe esa versión o no la podés ver');
    res.setHeader('Cache-Control', v.isPublic ? 'public, max-age=31536000, immutable' : 'private');
    return cacheableView(v);
  }
}
