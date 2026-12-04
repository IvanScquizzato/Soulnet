// El cálculo de las feeds (docs/feed.md): Estética parecida, puntaje y reordenamiento. Funciones puras, solo con números:
// corren en un worker thread (worker.ts) y se prueban sin base de datos.
// Los textos (ids) se quedan en el hilo principal: acá los autores y los estilos son números, los posts son posiciones en
// una lista y los vectores estéticos, filas de una matriz. Como están llevados a largo 1, el parecido es el producto punto.
import { FEED, HOUR } from './config.js';

// De dónde vino un candidato (un bit por fuente).
export const SOURCE = { following: 1, yourStyles: 2, popular: 4, similar: 8, fresh: 16 } as const;
export type Source = keyof typeof SOURCE;
export const sourcesOf = (bits: number) => (Object.keys(SOURCE) as Source[]).filter((k) => bits & SOURCE[k]);

// Una lista de posts, un arreglo por dato.
export type Posts = {
  n: number;
  points: Float64Array;
  publishedAt: Float64Array; // ms
  author: Int32Array;
  style: Int32Array;
  version: Int32Array; // la fila de su vector, o −1 si no hay
  styleAuthor: Int32Array; // el autor original del estilo
  versionAuthor: Int32Array;
};

// Los vectores estéticos, uno por fila.
export type Matrix = { data: Float32Array; size: number };

// Quién mira. Sin cuenta, null.
export type Viewer = {
  id: number;
  follows: Int32Array; // a quiénes sigue
  affinity: { author: Int32Array; value: Float64Array }; // 0–1, solo con los autores con los que interactuó
  taste: { version: Int32Array; weight: Float64Array }; // vacío si todavía no tiene gusto
};

export type BatchQuery = {
  now: number;
  size: number;
  candidates: Posts & { sources: Uint8Array };
  vectors: Matrix;
  viewer: Viewer | null;
  // dónde buscar Estética parecida: los posts en memoria, desde `since`, sin los marcados en `skip` (los ya mostrados)
  pool: (Posts & { skip: Uint8Array; since: number; candidate: Int32Array }) | null;
};

export type BatchResult = {
  // los elegidos, en orden: una posición en `candidates` o, los que solo vinieron de Estética parecida, −1 − su posición
  // en `pool`
  picked: Int32Array;
  sources: Uint8Array;
  candidates: number; // cuántos hubo, con los de Estética parecida
  similar: number; // cuántos trajo Estética parecida
};

export const popularity = (points: number, ageMs: number) => {
  const { gain, delay, decay } = FEED.popularity;
  return (1 + points) ** gain / (Math.max(0, ageMs) / HOUR + delay) ** decay;
};

// El parecido entre dos filas. Sin vector (−1), 0.
export function similarity(m: Matrix, a: number, b: number) {
  if (a < 0 || b < 0) return 0;
  const { data, size } = m;
  let t = 0;
  for (let k = 0, i = a * size, j = b * size; k < size; k++, i++, j++) t += data[i] * data[j];
  return t;
}

// Lleva un vector a largo 1 (en ceros queda en ceros).
export function unit(v: ArrayLike<number>) {
  let t = 0;
  for (let i = 0; i < v.length; i++) t += v[i] * v[i];
  const len = Math.sqrt(t);
  return Float32Array.from({ length: v.length }, (_, i) => (len ? v[i] / len : 0));
}

// El gusto: la suma de los vectores con sus pesos, llevada a largo 1. Null si no hay nada que sumar.
export function tasteOf(m: Matrix, taste: Viewer['taste']) {
  const sum = new Float64Array(m.size);
  let any = false;
  taste.version.forEach((row, i) => {
    if (row < 0) return;
    any = true;
    for (let k = 0; k < m.size; k++) sum[k] += taste.weight[i] * m.data[row * m.size + k];
  });
  return any ? unit(sum) : null;
}

// Cuánto se parece cada versión a un vector; se calcula una vez por versión.
function similarityTo(m: Matrix, v: Float32Array | null) {
  const done = new Map<number, number>();
  return (row: number) => {
    if (!v || row < 0) return 0;
    let s = done.get(row);
    if (s === undefined) {
      s = 0;
      for (let k = 0, i = row * m.size; k < m.size; k++, i++) s += m.data[i] * v[k];
      done.set(row, s);
    }
    return s;
  };
}

// Las `k` posiciones con mayor valor que cumplen, de mayor a menor, sin ordenar la lista entera: se guardan en un montículo
// con el peor arriba. Con el mismo valor, gana el que está antes.
export function topK(n: number, k: number, value: (i: number) => number, ok: (i: number) => boolean) {
  const heap: { i: number; v: number }[] = [];
  const worse = (a: { i: number; v: number }, b: { i: number; v: number }) => (a.v !== b.v ? a.v < b.v : a.i > b.i);
  const down = () => {
    for (let p = 0; ; ) {
      let w = p;
      for (const c of [2 * p + 1, 2 * p + 2]) if (c < heap.length && worse(heap[c], heap[w])) w = c;
      if (w === p) return;
      [heap[p], heap[w]] = [heap[w], heap[p]];
      p = w;
    }
  };
  for (let i = 0; i < n; i++) {
    if (!ok(i)) continue;
    const x = { i, v: value(i) };
    if (heap.length < k) {
      heap.push(x);
      for (let c = heap.length - 1; c > 0; ) {
        const p = (c - 1) >> 1;
        if (!worse(heap[c], heap[p])) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        c = p;
      }
    } else if (k && worse(heap[0], x)) {
      heap[0] = x;
      down();
    }
  }
  return heap.sort((a, b) => (worse(a, b) ? 1 : -1)).map((x) => x.i);
}

// Lo que necesita el reordenamiento de cada candidato.
export type Scored = { n: number; score: Float64Array; author: Int32Array; style: Int32Array; version: Int32Array; sources: Uint8Array };

// El puntaje de cada candidato.
export function scoreAll(p: Posts, now: number, viewer: Viewer | null, similarTo: (row: number) => number) {
  const out = new Float64Array(p.n);
  const follows = new Set(viewer?.follows);
  const affinity = new Map<number, number>();
  viewer?.affinity.author.forEach((a, i) => affinity.set(a, viewer.affinity.value[i]));
  const b = FEED.boost;
  for (let i = 0; i < p.n; i++) {
    let k = 1;
    if (viewer) {
      if (follows.has(p.author[i])) k += b.follows;
      k += b.affinity * (affinity.get(p.author[i]) ?? 0);
      if (p.styleAuthor[i] === viewer.id || p.versionAuthor[i] === viewer.id) k += b.yourStyle;
      k += b.similar * similarTo(p.version[i]);
    }
    out[i] = popularity(p.points[i], now - p.publishedAt[i]) * k;
  }
  return out;
}

const onlySimilar = (bits: number) => bits === SOURCE.similar;

// El reordenamiento: arma la lista de a un lugar. En cada uno va el candidato con mayor puntaje ajustado que cumple las
// reglas; si ninguno las cumple todas, se relajan de a una, en orden. Da exactamente el mismo orden que aplicar las reglas
// tal como están escritas (test/feed.rank.spec.ts lo compara), pero mucho más rápido:
// - los candidatos van ordenados por puntaje: como el ajustado nunca lo supera, la búsqueda se corta en el primero cuyo
//   puntaje no supera al mejor ajustado encontrado;
// - cada candidato guarda su parecido con los últimos 3 elegidos: al elegir uno se calcula un solo producto punto;
// - cuántos hay de cada autor y de cada estilo en los últimos 19 lugares se lleva contado.
// Con el mismo puntaje ajustado gana el de mayor puntaje y, si también es el mismo, el que estaba antes en la lista.
export function rerank(c: Scored, m: Matrix, size: number): Int32Array {
  const R = FEED.order;
  const n = c.n;
  const order = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => c.score[b] - c.score[a] || a - b);
  // todo en el orden del puntaje, con los vectores uno al lado del otro
  const score = Float64Array.from(order, (i) => c.score[i]);
  const sources = Uint8Array.from(order, (i) => c.sources[i]);
  const dense = (ids: Int32Array) => {
    const seen = new Map<number, number>();
    const out = Int32Array.from(order, (i) => {
      let k = seen.get(ids[i]);
      if (k === undefined) seen.set(ids[i], (k = seen.size));
      return k;
    });
    return { of: out, count: new Int32Array(seen.size) };
  };
  const author = dense(c.author);
  const style = dense(c.style);
  const D = m.size;
  const vec = new Float32Array(n * D); // sin vector, ceros: parecido 0 con todos
  order.forEach((i, p) => {
    if (c.version[i] >= 0) vec.set(m.data.subarray(c.version[i] * D, (c.version[i] + 1) * D), p * D);
  });

  const taken = new Uint8Array(n);
  const sims = Array.from({ length: R.lookback }, () => new Float64Array(n)); // con los últimos elegidos, en ronda
  const total = Math.min(size, n);
  const out = new Int32Array(total);
  const chosen: number[] = [];
  let prev = -1;
  let prevSims = sims[0];

  // cuántas reglas hay que relajar para que pueda ir en este lugar (0: las cumple todas)
  const level = (i: number, similarFull: boolean) => {
    if (prev >= 0 && (author.of[i] === author.of[prev] || author.count[author.of[i]] >= R.maxPerAuthor)) return 4;
    if (prev >= 0 && (style.of[i] === style.of[prev] || style.count[style.of[i]] >= R.maxPerStyle)) return 3;
    if (similarFull && onlySimilar(sources[i])) return 2;
    if (prev >= 0 && prevSims[i] >= R.tooSimilar) return 1;
    return 0;
  };

  let first = 0; // los de antes ya se eligieron todos
  const best = [-1, -1, -1, -1, -1];
  const bestScore = [0, 0, 0, 0, 0];
  const find = (explore: boolean, similarFull: boolean) => {
    best.fill(-1);
    for (let i = first; i < n; i++) {
      if (taken[i]) continue;
      if (best[0] >= 0 && score[i] <= bestScore[0]) break;
      if (explore && !(sources[i] & SOURCE.fresh)) continue;
      const l = level(i, similarFull);
      if (explore && l) continue; // el lugar de Nuevos no relaja reglas
      let s = 0;
      for (const q of sims) if (q[i] > s) s = q[i];
      const adjusted = score[i] * (1 - R.similarPenalty * s);
      if (best[l] < 0 || adjusted > bestScore[l]) {
        best[l] = i;
        bestScore[l] = adjusted;
      }
    }
    return best.find((i) => i >= 0) ?? -1;
  };

  for (let p = 0; p < total; p++) {
    let similarFull = false;
    for (let k = Math.max(0, p - R.similarOnlyEvery + 1); k < p; k++) if (onlySimilar(sources[chosen[k]])) similarFull = true;
    let i = (p + 1) % R.exploreEvery === 0 ? find(true, similarFull) : -1;
    if (i < 0) i = find(false, similarFull);

    out[p] = order[i];
    chosen.push(i);
    taken[i] = 1;
    while (first < n && taken[first]) first++;
    prev = i;
    author.count[author.of[i]]++;
    style.count[style.of[i]]++;
    const left = p - R.every + 1; // el que sale de los últimos 19
    if (left >= 0) {
      author.count[author.of[chosen[left]]]--;
      style.count[style.of[chosen[left]]]--;
    }
    prevSims = sims[p % R.lookback]; // reemplaza al más viejo
    for (let j = first; j < n; j++) {
      if (taken[j]) continue;
      let t = 0;
      for (let k = 0, a = i * D, b = j * D; k < D; k++, a++, b++) t += vec[a] * vec[b];
      prevSims[j] = t;
    }
  }
  return out;
}

// Los candidatos de las consultas con los de Estética parecida agregados al final.
function withSimilar(q: BatchQuery, picked: number[]) {
  const c = q.candidates;
  const sources = Uint8Array.from(c.sources);
  const extra: number[] = [];
  for (const i of picked) {
    const k = q.pool!.candidate[i];
    if (k >= 0) sources[k] |= SOURCE.similar;
    else extra.push(i);
  }
  const n = c.n + extra.length;
  const join = <A extends Float64Array | Int32Array>(a: A, b: A) => {
    const r = new (a.constructor as new (n: number) => A)(n);
    r.set(a);
    extra.forEach((i, k) => (r[c.n + k] = b[i]));
    return r;
  };
  const p = q.pool!;
  const all = new Uint8Array(n).fill(SOURCE.similar);
  all.set(sources);
  const posts: Posts = extra.length
    ? {
        n,
        points: join(c.points, p.points),
        publishedAt: join(c.publishedAt, p.publishedAt),
        author: join(c.author, p.author),
        style: join(c.style, p.style),
        version: join(c.version, p.version),
        styleAuthor: join(c.styleAuthor, p.styleAuthor),
        versionAuthor: join(c.versionAuthor, p.versionAuthor),
      }
    : c;
  return { posts, sources: all, extra };
}

// El puntaje de todos los candidatos (con los de Estética parecida).
export function score(q: BatchQuery) {
  const taste = q.viewer ? tasteOf(q.vectors, q.viewer.taste) : null;
  const similarTo = similarityTo(q.vectors, taste);
  const p = q.pool;
  const me = q.viewer?.id;
  const picked = taste && p
    ? topK(p.n, FEED.sources.similar, (i) => similarTo(p.version[i]), (i) => !p.skip[i] && p.publishedAt[i] > p.since && p.author[i] !== me && p.version[i] >= 0)
    : [];
  const { posts, sources, extra } = picked.length ? withSimilar(q, picked) : { posts: q.candidates as Posts, sources: q.candidates.sources, extra: [] as number[] };
  const scored: Scored = { n: posts.n, score: scoreAll(posts, q.now, q.viewer, similarTo), author: posts.author, style: posts.style, version: posts.version, sources };
  return { scored, extra, similar: picked.length };
}

// Los elegidos, en orden.
export function order(q: BatchQuery, s: ReturnType<typeof score>): BatchResult {
  const idx = rerank(s.scored, q.vectors, q.size);
  return {
    picked: idx.map((i) => (i < q.candidates.n ? i : -1 - s.extra[i - q.candidates.n])),
    sources: Uint8Array.from(idx, (i) => s.scored.sources[i]),
    candidates: s.scored.n,
    similar: s.similar,
  };
}
