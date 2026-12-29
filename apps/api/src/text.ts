// Un texto con estilos que manda el cliente (el de un post o la bio de un perfil): pasa por cleanRuns() (principio 2) y
// la fuente propia de un fragmento tiene que existir en el catálogo; si no, el fragmento usa la de su estilo de texto.
import { MAX_LEN, clean, cleanRuns, keepFonts, userFonts } from '@soulnet/model';
import { PrismaService } from './prisma.service.js';

export type Run = { t: string; s: string; f?: string };

async function known(db: PrismaService, ids: string[]) {
  return new Set((await db.font.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((f) => f.id));
}

export async function cleanText(db: PrismaService, raw: unknown, max: number = MAX_LEN): Promise<Run[] | null> {
  const text = cleanRuns(raw, max) as Run[] | null;
  const fids = [...new Set((text ?? []).map((r) => r.f).filter((f): f is string => !!f))];
  if (!text || !fids.length) return text;
  const ok = await known(db, fids);
  return cleanRuns(text.map((r) => (r.f && !ok.has(r.f) ? { t: r.t, s: r.s } : r)), max) as Run[];
}

// Los datos de un estilo: pasan por clean() y las fuentes que agregaron los usuarios tienen que existir en el catálogo; si no,
// queda el valor por defecto.
export async function cleanStyle(db: PrismaService, raw: unknown) {
  const data = clean(raw);
  const ids = userFonts(data);
  return ids.length ? keepFonts(data, await known(db, ids)) : data;
}
