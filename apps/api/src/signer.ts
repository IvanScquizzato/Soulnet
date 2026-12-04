// Archivos: URLs firmadas que viajan con los datos (CLAUDE.md, "Archivos: URLs firmadas que viajan con los datos").
// - Las respuestas nombran los archivos por su id, nunca por su URL: `avatar` de un usuario, `file` de cada elemento de
//   la galería y de una fuente, e `images` de una versión (a1 → id).
// - Un interceptor global busca esos ids en cada respuesta y le suma `files: { id → { url, expiresAt } }`, con cada
//   archivo una sola vez. Una respuesta puede sumar además ids que no nombra (FILES_EXTRA): los de las imágenes de las
//   versiones que el cliente ya tiene, que no viajan en `versions` pero cuyas URLs vencen.
// - Una respuesta solo nombra lo que quien pide puede ver (un post borrado no trae su galería; las versiones se filtran
//   con visibleTo), así que alcanza con firmar lo que nombra. Los archivos que no terminaron de subirse no se firman
//   nunca. POST /files/urls, que recibe ids cualquiera, comprueba quién puede ver cada uno (files.controller.ts).
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { mergeMap } from 'rxjs';
import { PrismaService } from './prisma.service.js';
import { StorageService } from './storage.service.js';
import { inSpan } from './telemetry.js';

// Ids de archivo que una respuesta suma sin nombrarlos (una propiedad símbolo: no se manda en el JSON).
export const FILES_EXTRA = Symbol('filesExtra');

export type SignedFiles = Record<string, { url: string; expiresAt: string }>;

// Las claves que nombran archivos. No se recorre lo que no puede nombrarlos (los datos del estilo y el texto).
const SKIP = new Set(['data', 'text']);

const isPlain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

// Los ids de archivo que nombra una respuesta. `named`: si tiene alguna clave que nombra archivos (aunque esté vacía).
export function collectFileIds(body: unknown) {
  const ids = new Set<string>();
  let named = false;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    if (!isPlain(v)) return;
    for (const [k, x] of Object.entries(v)) {
      if (k === 'avatar' || k === 'file') {
        if (typeof x === 'string') { named = true; ids.add(x); continue; }
        if (x === null) { named = true; continue; }
      } else if (k === 'images' && isPlain(x)) {
        named = true;
        for (const id of Object.values(x)) if (typeof id === 'string') ids.add(id);
        continue;
      } else if (SKIP.has(k)) continue;
      walk(x);
    }
  };
  walk(body);
  return { ids, named };
}

@Injectable()
export class FileSigner {
  constructor(private readonly db: PrismaService, private readonly storage: StorageService) {}

  // Firma los archivos listos de esta lista (los pendientes y los que no existen no aparecen).
  async sign(ids: Iterable<string>): Promise<SignedFiles> {
    const uniq = [...new Set(ids)];
    if (!uniq.length) return {};
    return inSpan('soulnet.files.firmar', async (span) => {
      const out = await this.signAll(uniq);
      span.setAttribute('urls', Object.keys(out).length);
      return out;
    });
  }

  private async signAll(uniq: string[]): Promise<SignedFiles> {
    const rows = await this.db.file.findMany({ where: { id: { in: uniq }, status: 'ready' }, select: { id: true, key: true } });
    const now = Date.now();
    const out: SignedFiles = {};
    for (const r of rows) {
      const s = await this.storage.downloadUrl(r.key, now);
      out[r.id] = { url: s.url, expiresAt: s.expiresAt.toISOString() };
    }
    return out;
  }

  // Le suma a la respuesta el mapa `files`, si nombra archivos.
  async attach(body: unknown) {
    if (!isPlain(body)) return body;
    const { ids, named } = collectFileIds(body);
    const extra = (body as { [FILES_EXTRA]?: Iterable<string> })[FILES_EXTRA];
    if (!named && !extra) return body;
    if (extra) for (const id of extra) ids.add(id);
    const prev = isPlain(body.files) ? (body.files as SignedFiles) : {};
    return { ...body, files: { ...prev, ...(await this.sign(ids)) } };
  }
}

@Injectable()
export class FilesInterceptor implements NestInterceptor {
  constructor(private readonly signer: FileSigner) {}
  intercept(_: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(mergeMap((body) => this.signer.attach(body)));
  }
}
