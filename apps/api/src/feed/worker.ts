// El hilo de cálculo de las feeds (lo maneja ranker.ts con piscina). No usa la base ni OpenTelemetry: devuelve cuándo
// empezó y cuánto tardó cada parte, y el hilo principal arma con eso los spans y las métricas.
import { performance } from 'node:perf_hooks';
import { BatchQuery, BatchResult, order, score } from './rank.js';

export type Timed = BatchResult & { startedAt: number; endedAt: number; scoreMs: number; orderMs: number };

const now = () => performance.timeOrigin + performance.now();

export default function run(q: BatchQuery): Timed {
  const startedAt = now();
  const s = score(q);
  const scoredAt = now();
  const r = order(q, s);
  const endedAt = now();
  return { ...r, startedAt, endedAt, scoreMs: scoredAt - startedAt, orderMs: endedAt - scoredAt };
}
