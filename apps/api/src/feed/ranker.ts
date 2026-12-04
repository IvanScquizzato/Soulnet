// El grupo de worker threads que calcula las feeds (docs/feed.md, "Fuera del hilo principal") y los parecidos de la búsqueda: Node atiende todos los
// pedidos con un solo hilo, y un cálculo de decenas de milisegundos ahí los frenaría a todos.
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { pathToFileURL } from 'node:url';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Piscina } from 'piscina';
import { metric } from '../telemetry.js';
import type { BatchQuery, Posts } from './rank.js';
import type { SimilarQuery } from '../search/score.js';
import type { Timed, TimedSimilar } from './worker.js';

// Sin compilar (en los tests), los hilos cargan el TypeScript con tsx. Compilado, nada: los hilos no heredan los argumentos
// del proceso (--import ./instrumentation.js), porque no inicializan OpenTelemetry.
const source = import.meta.url.endsWith('.ts');
const execArgv = source ? ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href] : [];

const buffers = (p: Posts) => [p.points, p.publishedAt, p.author, p.style, p.version, p.styleAuthor, p.versionAuthor].map((a) => a.buffer as ArrayBuffer);

@Injectable()
export class Ranker implements OnModuleDestroy {
  private readonly pool = new Piscina({
    filename: new URL(source ? './worker.ts' : './worker.js', import.meta.url).href,
    minThreads: 1,
    maxThreads: Math.max(1, availableParallelism() - 1),
    idleTimeout: 60_000,
    execArgv,
  });
  private readonly stopMeasuring = metric.queue(() => this.pool.queueSize);

  // Los datos del pedido se transfieren (dejan de estar en este hilo); la memoria compartida no se copia.
  async run(q: BatchQuery): Promise<Timed & { queuedAt: number }> {
    const transferList = [...buffers(q.candidates), q.candidates.sources.buffer as ArrayBuffer];
    if (q.pool) transferList.push(q.pool.skip.buffer as ArrayBuffer, q.pool.candidate.buffer as ArrayBuffer);
    const queuedAt = performance.timeOrigin + performance.now();
    const r: Timed = await this.pool.run(q, { transferList });
    return { ...r, queuedAt };
  }

  // Las versiones más parecidas a una, entre las primeras `n` filas de la matriz (memoria compartida).
  async similar(q: SimilarQuery): Promise<TimedSimilar & { queuedAt: number }> {
    const queuedAt = performance.timeOrigin + performance.now();
    const r: TimedSimilar = await this.pool.run(q, { name: 'similar' });
    return { ...r, queuedAt };
  }

  async onModuleDestroy() {
    this.stopMeasuring();
    await this.pool.destroy();
  }
}
