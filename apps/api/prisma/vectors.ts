// Calcula el vector estético y los rasgos de las versiones que no los tienen o que los tienen con otra fórmula
// (npm run db:vectors).
// `npm run db:migrate` lo corre después de las migraciones.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { refreshVectors } from '../src/style-vectors.js';

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

refreshVectors(db)
  .then((n) => console.log(`Vectores estéticos y rasgos: ${n ? `se calcularon los de ${n} versiones` : 'estaban todos al día'}.`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
