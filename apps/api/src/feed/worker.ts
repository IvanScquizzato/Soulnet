// El hilo de cálculo de las feeds y de los parecidos de la búsqueda (lo maneja ranker.ts con piscina). No usa la base ni OpenTelemetry: devuelve cuándo
// empezó y cuánto tardó cada parte, y el hilo principal arma con eso los spans y las métricas.
import { performance } from 'node:perf_hooks';
import { type Similar, type SimilarQuery, mostSimilar } from '../search/score.js';
import { BatchQuery, BatchResult, order, score } from './rank.js';

export type Timed = BatchResult & { startedAt: number; endedAt: number; scoreMs: number; orderMs: number };

export type TimedSimilar = Similar & { startedAt: number; endedAt: number };

const now = () => performance.timeOrigin + performance.now();

export default function run(q: BatchQuery): Timed {
  const startedAt = now();
  const s = score(q);
  const scoredAt = now();
  const r = order(q, s);
  const endedAt = now();
  return { ...r, startedAt, endedAt, scoreMs: scoredAt - startedAt, orderMs: endedAt - scoredAt };
}

// Las versiones más parecidas a una (docs/busqueda.md, "Parecidos").
export function similar(q: SimilarQuery): TimedSimilar {
  const startedAt = now();
  return { ...mostSimilar(q), startedAt, endedAt: now() };
}
