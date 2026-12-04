// Lo que se calcula de los datos de cada versión: el vector estético (docs/feed.md, "Vector estético") y los rasgos
// (docs/busqueda.md, "Rasgos de un estilo"). Una versión no cambia nunca, así que se calcula una sola vez, al crearla, y
// se guarda con qué fórmula. Si una fórmula cambia (VECTOR_VERSION, TRAITS_VERSION), se recalcula en todas.
// Las versiones de perfil no tienen vector: la feed no las usa.
import { TRAITS_VERSION, VECTOR_VERSION, clean, styleTraits, styleVector } from '@soulnet/model';
import type { PrismaClient } from './generated/prisma/client.js';

// Lo que se guarda con una versión nueva. `data` ya pasó por clean().
export const lookOf = (data: { type?: string }) => ({
  traits: styleTraits(data) as string[],
  traitsVersion: TRAITS_VERSION,
  ...(data.type === 'profile' ? {} : { vector: styleVector(data) as number[], vectorVersion: VECTOR_VERSION }),
});

// Calcula lo que falta o es de otra fórmula. Devuelve en cuántas versiones. (El uso normal es `npm run db:vectors`.)
export async function refreshVectors(db: PrismaClient, size = 200) {
  for (let done = 0; ; ) {
    const rows = await db.styleVersion.findMany({
      where: { OR: [{ traitsVersion: { not: TRAITS_VERSION } }, { type: 'post', vectorVersion: { not: VECTOR_VERSION } }] },
      take: size,
      select: { id: true, data: true },
    });
    if (!rows.length) return done;
    await db.$transaction(rows.map((r) => db.styleVersion.update({ where: { id: r.id }, data: lookOf(clean(r.data)), select: { id: true } })));
    done += rows.length;
  }
}
