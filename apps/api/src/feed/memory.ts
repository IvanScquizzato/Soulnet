// Lo que las feeds tienen en memoria (docs/feed.md, "Estética parecida"): los vectores de las versiones que usan los posts
// de la ventana y, de esos posts, lo que hace falta para puntuarlos. Lo renueva el proceso programado; no se lee de la base
// en cada lote. Está en memoria compartida (SharedArrayBuffer): todos los hilos leen la misma, sin copiarla.
import { Injectable } from '@nestjs/common';
import { VECTOR_SIZE } from '@soulnet/model';
import { PrismaService } from '../prisma.service.js';
import { PostRow, memoryPosts } from './queries.js';
import { Posts, unit } from './rank.js';

const shared = <A>(C: new (b: SharedArrayBuffer) => A, n: number, bytes: number) => new C(new SharedArrayBuffer(Math.max(1, n) * bytes));

// Los vectores por versión, uno por fila, llevados a largo 1. Solo crece: una versión no cambia nunca.
export class Vectors {
  readonly size = VECTOR_SIZE;
  private readonly rows = new Map<string, number>();
  private capacity: number;
  data: Float32Array;

  constructor(capacity: number) {
    this.capacity = Math.max(64, capacity);
    this.data = shared(Float32Array, this.capacity * this.size, 4);
  }

  // la fila de una versión, o −1
  row = (id: string) => this.rows.get(id) ?? -1;

  get count() {
    return this.rows.size;
  }

  // false: ya estaba o no es un vector de los de ahora
  add(id: string, vector: ArrayLike<number>) {
    if (this.rows.has(id) || vector.length !== this.size) return false;
    if (this.rows.size === this.capacity) {
      // los cálculos que ya salieron siguen leyendo la de antes
      const old = this.data;
      this.capacity *= 2;
      this.data = shared(Float32Array, this.capacity * this.size, 4);
      this.data.set(old);
    }
    this.data.set(unit(vector), this.rows.size * this.size);
    this.rows.set(id, this.rows.size);
    return true;
  }
}

// Una foto de la memoria: los números que se le pasan a un hilo valen solo dentro de la misma foto.
export class Snapshot {
  private readonly ids = new Map<string, number>(); // usuarios y estilos → número
  readonly index = new Map<string, number>(); // post → su posición en `posts`
  posts: Posts;

  constructor(private readonly db: PrismaService, readonly rows: PostRow[], readonly vectors: Vectors) {
    rows.forEach((r, i) => this.index.set(r.id, i));
    this.posts = this.pack(rows, true);
  }

  id(s: string) {
    let n = this.ids.get(s);
    if (n === undefined) this.ids.set(s, (n = this.ids.size));
    return n;
  }

  pack(rows: PostRow[], share = false): Posts {
    const n = rows.length;
    const f = (g: (r: PostRow) => number) => {
      const a = share ? shared(Float64Array, n, 8) : new Float64Array(n);
      rows.forEach((r, i) => (a[i] = g(r)));
      return a as Float64Array;
    };
    const t = (g: (r: PostRow) => number) => {
      const a = share ? shared(Int32Array, n, 4) : new Int32Array(n);
      rows.forEach((r, i) => (a[i] = g(r)));
      return a as Int32Array;
    };
    return {
      n,
      points: f((r) => r.points),
      publishedAt: f((r) => r.publishedAt.getTime()),
      author: t((r) => this.id(r.authorId)),
      style: t((r) => this.id(r.styleId)),
      version: t((r) => this.vectors.row(r.versionId)),
      styleAuthor: t((r) => this.id(r.styleAuthorId)),
      versionAuthor: t((r) => this.id(r.versionAuthorId)),
    };
  }

  // Trae los vectores que falten de estas versiones (las de posts más nuevos que la foto y las del gusto de alguien).
  async need(versionIds: Iterable<string>) {
    await loadVectors(this.db, this.vectors, versionIds);
  }
}

async function loadVectors(db: PrismaService, v: Vectors, versionIds: Iterable<string>) {
  const missing = [...new Set(versionIds)].filter((id) => v.row(id) < 0);
  for (let i = 0; i < missing.length; i += 5000) {
    const rows = await db.styleVersion.findMany({ where: { id: { in: missing.slice(i, i + 5000) } }, select: { id: true, vector: true } });
    for (const r of rows) v.add(r.id, r.vector);
  }
}

@Injectable()
export class FeedMemory {
  private current: Snapshot | null = null;
  private loading: Promise<Snapshot> | null = null;

  constructor(private readonly db: PrismaService) {}

  // La foto actual (la primera vez, la carga).
  async get() {
    return this.current ?? this.refresh();
  }

  // Vuelve a leer los posts de la ventana y los vectores que no tenía.
  refresh(now = Date.now()) {
    return (this.loading ??= this.load(now).finally(() => { this.loading = null; }));
  }

  clear() {
    this.current = null;
  }

  private async load(now: number) {
    const rows = await memoryPosts(this.db, now);
    const ids = new Set(rows.map((r) => r.versionId));
    const vectors = new Vectors(Math.ceil(ids.size * 1.25));
    const old = this.current?.vectors;
    // los que ya estaban no se vuelven a pedir (y los que ningún post de la ventana usa, se van)
    if (old) for (const id of ids) { const r = old.row(id); if (r >= 0) vectors.add(id, old.data.subarray(r * old.size, (r + 1) * old.size)); }
    await loadVectors(this.db, vectors, ids);
    return (this.current = new Snapshot(this.db, rows, vectors));
  }
}
