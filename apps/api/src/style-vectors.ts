// El vector estético de las versiones (docs/feed.md, "Vector estético"). Una versión no cambia nunca, así que se calcula
// una sola vez, al crearla, y se guarda con qué fórmula. Si la fórmula cambia (VECTOR_VERSION), se recalculan todos.
// Las versiones de perfil no tienen: la feed no las usa.
import { VECTOR_VERSION, clean, styleVector } from '@soulnet/model';
import type { PrismaClient } from './generated/prisma/client.js';

// Lo que se guarda con una versión nueva. `data` ya pasó por clean().
export const vectorOf = (data: unknown) => ({ vector: styleVector(data) as number[], vectorVersion: VECTOR_VERSION });

// Calcula los que faltan o son de otra fórmula. Devuelve cuántos. (El uso normal es `npm run db:vectors`.)
export async function refreshVectors(db: PrismaClient, size = 200) {
  for (let done = 0; ; ) {
    const rows = await db.styleVersion.findMany({ where: { type: 'post', vectorVersion: { not: VECTOR_VERSION } }, take: size, select: { id: true, data: true } });
    if (!rows.length) return done;
    await db.$transaction(rows.map((r) => db.styleVersion.update({ where: { id: r.id }, data: vectorOf(clean(r.data)), select: { id: true } })));
    done += rows.length;
  }
}
