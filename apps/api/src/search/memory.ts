// Los vectores estéticos de todas las versiones públicas de post, para buscar parecidos (docs/busqueda.md, "Parecidos").
// En memoria compartida con los worker threads (unos 6 MB cada 20.000 versiones). Los renueva el proceso programado: una
// versión no cambia nunca, así que solo se suman las que se hicieron públicas desde la última vez.
// TODO: cuando haya más de 100.000 versiones públicas, pasar a pgvector (docs/feed.md, "Implementación").
import { Injectable } from '@nestjs/common';
import { VECTOR_VERSION } from '@soulnet/model';
import { Vectors } from '../feed/memory.js';
import { PrismaService } from '../prisma.service.js';

const PAGE = 5000;
const MARGIN = 10 * 60_000; // por las que se estaban publicando en ese momento

export class SearchVectors {
  readonly ids: string[] = []; // la versión de cada fila
  readonly vectors = new Vectors(1024);
  since = 0;
}

@Injectable()
export class SearchMemory {
  private current: SearchVectors | null = null;
  private loading: Promise<SearchVectors> | null = null;

  constructor(private readonly db: PrismaService) {}

  // Lo que hay (la primera vez, lo carga).
  async get() {
    return this.current ?? this.refresh();
  }

  refresh(now = Date.now()) {
    return (this.loading ??= this.load(now).finally(() => { this.loading = null; }));
  }

  clear() {
    this.current = null;
  }

  private async load(now: number) {
    const m = this.current ?? new SearchVectors();
    for (let last: string | null = null; ; ) {
      const rows: { id: string; vector: number[] }[] = await this.db.styleVersion.findMany({
        where: { type: 'post', isPublic: true, vectorVersion: VECTOR_VERSION, publishedAt: { gt: new Date(m.since - MARGIN) }, ...(last ? { id: { gt: last } } : {}) },
        orderBy: { id: 'asc' },
        take: PAGE,
        select: { id: true, vector: true },
      });
      for (const r of rows) if (m.vectors.add(r.id, r.vector)) m.ids.push(r.id);
      if (rows.length < PAGE) break;
      last = rows[rows.length - 1].id;
    }
    m.since = now;
    return (this.current = m);
  }
}
