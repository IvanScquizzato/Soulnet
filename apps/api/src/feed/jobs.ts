// El proceso programado de las feeds (docs/feed.md), cada 5 minutos: recalcula los puntos, renueva lo que se tiene en
// memoria, arma la instantánea sin cuenta y borra los lotes viejos. Otros módulos le suman las suyas (`add`): la búsqueda,
// las muestras de los estilos y los vectores de todas las versiones. Cada tarea es una traza propia.
// Con varias instancias del servidor, un lock de PostgreSQL hace que las tareas de la base corran en una sola; la memoria la
// renueva cada una.
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import pg from 'pg';
import { config } from '../config.js';
import { PrismaService } from '../prisma.service.js';
import { inSpan, metric } from '../telemetry.js';
import { FEED } from './config.js';
import { FeedMemory } from './memory.js';
import { FeedService } from './feed.service.js';
import { recalcPoints } from './queries.js';

const LOCK = 7_630_001; // el número del lock (cualquiera, siempre el mismo)

@Injectable()
export class FeedJobs implements OnApplicationBootstrap {
  private readonly log = new Logger('Feed');
  private running: Promise<void> | null = null;
  private readonly more: { name: string; each: boolean; f: (now: number) => Promise<unknown> }[] = [];

  constructor(private readonly db: PrismaService, private readonly feed: FeedService, private readonly memory: FeedMemory) {}

  // Suma una tarea al final. `each`: la corre cada instancia (algo en memoria); si no, una sola (algo de la base).
  add(name: string, each: boolean, f: (now: number) => Promise<unknown>) {
    this.more.push({ name, each, f });
  }

  // al arrancar, enseguida (sin frenar el arranque)
  onApplicationBootstrap() {
    if (config.jobs) void this.run();
  }

  @Cron(`*/${FEED.jobMinutes} * * * *`)
  tick() {
    return this.run();
  }

  // Si la vez anterior todavía no terminó, no empieza otra. Que falle una tarea no frena a las demás.
  run(now = Date.now()) {
    return (this.running ??= this.all(now)
      .catch((e) => this.log.error(e, 'Falló el proceso programado'))
      .finally(() => { this.running = null; }));
  }

  private async all(now: number) {
    const unlock = await this.lock();
    try {
      if (unlock) await this.task('puntos', () => recalcPoints(this.db, now - FEED.pointsWindow));
      await this.task('memoria', () => this.memory.refresh(now));
      if (unlock) {
        await this.task('instantanea', () => this.feed.snapshot(now));
        await this.task('limpieza', () => this.feed.cleanup(now));
      }
      for (const t of this.more) if (t.each || unlock) await this.task(t.name, () => t.f(now));
    } finally {
      await unlock?.();
    }
  }

  private async task(name: string, f: () => Promise<unknown>) {
    const t = performance.now();
    try {
      await inSpan(`soulnet.programado.${name}`, f, { root: true });
      metric.job(name, performance.now() - t);
    } catch (e) {
      this.log.error(e, `Falló la tarea ${name}`);
    }
  }

  // El lock es de la conexión, así que va en una propia (las de Prisma se comparten): al cerrarla se suelta, también si el
  // servidor se cae. Null si lo tiene otra instancia.
  private async lock() {
    const c = new pg.Client({ connectionString: config.databaseUrl });
    c.on('error', () => {}); // si se corta, el lock se suelta solo
    await c.connect();
    const r = await c.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK]);
    if (r.rows[0].ok) return () => c.end();
    await c.end();
    return null;
  }
}
