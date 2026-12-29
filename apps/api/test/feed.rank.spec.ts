// El cálculo de las feeds (src/feed/rank.ts), sin base de datos.
import { FEED, HOUR } from '../src/feed/config.js';
import { BatchQuery, Matrix, Posts, SOURCE, Scored, order, popularity, rerank, score, similarity, sourcesOf, topK, unit } from '../src/feed/rank.js';

// números al azar, siempre los mismos para la misma semilla
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const matrix = (rows: number[][]): Matrix => {
  const size = rows[0].length;
  const data = new Float32Array(rows.length * size);
  rows.forEach((r, i) => data.set(unit(r), i * size));
  return { data, size };
};

type Item = { score: number; author: number; style: number; version?: number; from?: number };
const scored = (items: Item[]): Scored => ({
  n: items.length,
  score: Float64Array.from(items, (x) => x.score),
  author: Int32Array.from(items, (x) => x.author),
  style: Int32Array.from(items, (x) => x.style),
  version: Int32Array.from(items, (x) => x.version ?? -1),
  sources: Uint8Array.from(items, (x) => x.from ?? SOURCE.popular),
});

// Las reglas tal como están escritas en docs/feed.md, sin ninguna optimización.
function direct(c: Scored, m: Matrix, size: number) {
  const left = Array.from({ length: c.n }, (_, i) => i).sort((a, b) => c.score[b] - c.score[a] || a - b);
  const out: number[] = [];
  const sim = (a: number, b: number) => similarity(m, c.version[a], c.version[b]);
  while (out.length < size && left.length) {
    const prev = out[out.length - 1];
    const last19 = out.slice(-19);
    const rules = [
      (i: number) => prev === undefined || sim(prev, i) < 0.9,
      (i: number) => c.sources[i] !== SOURCE.similar || !out.slice(-4).some((j) => c.sources[j] === SOURCE.similar),
      (i: number) => prev === undefined || (c.style[i] !== c.style[prev] && last19.filter((j) => c.style[j] === c.style[i]).length < 2),
      (i: number) => prev === undefined || (c.author[i] !== c.author[prev] && last19.filter((j) => c.author[j] === c.author[i]).length < 2),
    ];
    const adjusted = (i: number) => c.score[i] * (1 - 0.6 * Math.max(0, ...out.slice(-3).map((j) => sim(j, i))));
    const best = (list: number[]) => list.reduce((b, i) => (b < 0 || adjusted(i) > adjusted(b) ? i : b), -1);
    let pick = -1;
    if ((out.length + 1) % 6 === 0) pick = best(left.filter((i) => c.sources[i] & SOURCE.fresh && rules.every((r) => r(i))));
    for (let relaxed = 0; pick < 0; relaxed++) pick = best(left.filter((i) => rules.slice(relaxed).every((r) => r(i))));
    out.push(pick);
    left.splice(left.indexOf(pick), 1);
  }
  return out;
}

describe('reordenamiento', () => {
  // [candidatos, autores, estilos, versiones, qué tan parecidos son]
  const cases: [number, number, number, number, number][] = [
    [300, 200, 200, 200, 0], [300, 40, 60, 80, 0.5], [250, 8, 12, 20, 0.5], [200, 3, 3, 5, 0.9], [150, 100, 2, 4, 0.95], [60, 1, 1, 1, 0], [5, 3, 3, 3, 0], [120, 60, 60, 1, 0],
  ];
  it.each(cases.flatMap((c) => [1, 2, 3].map((seed) => [...c, seed] as const)))(
    '%i candidatos de %i autores, %i estilos y %i versiones (parecido %d, semilla %i): mismo orden que las reglas directas',
    (n, authors, styles, versions, alike, seed) => {
      const r = random(seed * 1000 + n + authors);
      const base = Array.from({ length: 12 }, r);
      const m = matrix(Array.from({ length: versions }, () => base.map((b) => alike * b + (1 - alike) * (r() < 0.6 ? 0 : r()))));
      const froms = [1, 2, 4, 8, 8, 16, 20, 5];
      const c = scored(Array.from({ length: n }, () => ({
        // con repetidos, para probar los empates
        score: Math.round(r() ** 3 * 50) / 10, author: Math.floor(r() * authors), style: Math.floor(r() * styles),
        version: r() < 0.05 ? -1 : Math.floor(r() * versions), from: froms[Math.floor(r() * froms.length)],
      })));
      expect(Array.from(rerank(c, m, 200))).toEqual(direct(c, m, 200));
    },
  );

  const far = matrix(Array.from({ length: 40 }, (_, i) => Array.from({ length: 40 }, (_, k) => (i === k ? 1 : 0)))); // nada se parece

  it('nunca dos seguidos del mismo autor o estilo, ni más de 2 cada 20, mientras haya alternativas', () => {
    // el autor 0 y el estilo 0 tienen los mejores puntajes
    const c = scored([
      ...Array.from({ length: 10 }, (_, i) => ({ score: 100 - i, author: 0, style: 100 + i })),
      ...Array.from({ length: 10 }, (_, i) => ({ score: 80 - i, author: 200 + i, style: 0 })),
      ...Array.from({ length: 60 }, (_, i) => ({ score: 10 - i / 100, author: 300 + i, style: 300 + i })),
    ]);
    const got = Array.from(rerank(c, far, 60));
    for (const ids of [c.author, c.style]) {
      got.forEach((i, p) => {
        if (p) expect(ids[i]).not.toBe(ids[got[p - 1]]);
        expect(got.slice(Math.max(0, p - 19), p + 1).filter((j) => ids[j] === ids[i]).length).toBeLessThanOrEqual(2);
      });
    }
  });

  it('si ninguno cumple, se relajan en orden: el parecido, Estética parecida, el estilo y el autor', () => {
    const m = matrix([[1, 0], [0, 1]]);
    const first = { score: 100, author: 1, style: 1, version: 0, from: SOURCE.similar };
    const sameAuthor = { score: 50, author: 1, style: 2, version: 1 };
    const sameStyle = { score: 40, author: 2, style: 1, version: 1 };
    const similarOnly = { score: 30, author: 3, style: 3, version: 1, from: SOURCE.similar };
    const alike = { score: 20, author: 4, style: 4, version: 0 };
    const ok = { score: 1, author: 5, style: 5, version: 1 };
    const second = (...rest: Item[]) => rerank(scored([first, ...rest]), m, 2)[1];
    expect(second(sameAuthor, sameStyle, similarOnly, alike, ok)).toBe(5);
    expect(second(sameAuthor, sameStyle, similarOnly, alike)).toBe(4);
    expect(second(sameAuthor, sameStyle, similarOnly)).toBe(3);
    expect(second(sameAuthor, sameStyle)).toBe(2);
    expect(second(sameAuthor)).toBe(1);
  });

  it('el 6.º lugar (y el 12.º…) es para uno de Nuevos; si no hay, sigue como siempre', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ score: 100 - i, author: i, style: i }));
    const c = scored([...many, { score: 0.1, author: 90, style: 90, from: SOURCE.fresh }, { score: 0.2, author: 91, style: 91, from: SOURCE.fresh }]);
    const got = Array.from(rerank(c, far, 18));
    expect(got[5]).toBe(31);
    expect(got[11]).toBe(30);
    expect(got[17]).toBe(15); // ya no quedan
    expect(got.filter((i) => i < 30)).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });

  it('los que vienen solo de Estética parecida ocupan como mucho 1 de cada 5 lugares', () => {
    const c = scored([
      ...Array.from({ length: 20 }, (_, i) => ({ score: 100 - i, author: i, style: i, from: SOURCE.similar })),
      ...Array.from({ length: 40 }, (_, i) => ({ score: 10 - i / 10, author: 50 + i, style: 50 + i })),
    ]);
    const places = Array.from(rerank(c, far, 30)).flatMap((i, p) => (c.sources[i] === SOURCE.similar ? [p] : []));
    expect(places).toEqual([0, 5, 10, 15, 20, 25]);
  });
});

describe('puntaje', () => {
  const now = 1e12;
  const posts = (list: Partial<Record<keyof Omit<Posts, 'n'>, number>>[]): Posts => ({
    n: list.length,
    points: Float64Array.from(list, (p) => p.points ?? 0),
    publishedAt: Float64Array.from(list, (p) => p.publishedAt ?? now - HOUR),
    author: Int32Array.from(list, (p) => p.author ?? 1),
    style: Int32Array.from(list, (p, i) => p.style ?? i),
    version: Int32Array.from(list, (p) => p.version ?? 0),
    styleAuthor: Int32Array.from(list, (p) => p.styleAuthor ?? 1),
    versionAuthor: Int32Array.from(list, (p) => p.versionAuthor ?? 1),
  });
  const query = (p: Posts, o: Partial<BatchQuery> = {}): BatchQuery => ({
    now, size: 200, candidates: { ...p, sources: new Uint8Array(p.n).fill(SOURCE.popular) }, vectors: matrix([[1, 0], [0, 1], [1, 1]]), pool: null,
    viewer: { id: 0, follows: new Int32Array(), affinity: { author: new Int32Array(), value: new Float64Array() }, taste: { version: new Int32Array(), weight: new Float64Array() } }, ...o,
  });

  it('popularidad = (1 + P)^0.8 / (horas + 2)^1.5', () => {
    expect(popularity(0, 0)).toBeCloseTo(1 / 2 ** 1.5, 12);
    expect(popularity(31, 14 * HOUR)).toBeCloseTo(32 ** 0.8 / 64, 12);
    expect(popularity(0, -5 * HOUR)).toBe(popularity(0, 0));
  });

  it('suma lo que pesa seguir al autor, la afinidad, tu estilo y el parecido', () => {
    const p = posts([{}, { author: 2 }, { author: 3 }, { styleAuthor: 0 }, { versionAuthor: 0 }, { version: 1 }]);
    const viewer = { id: 0, follows: Int32Array.of(2), affinity: { author: Int32Array.of(3), value: Float64Array.of(0.4) }, taste: { version: Int32Array.of(1), weight: Float64Array.of(5) } };
    const b = popularity(0, HOUR);
    const got = Array.from(score(query(p, { viewer })).scored.score, (x) => x / b);
    [1, 2, 1.2, 4, 4, 1.3].forEach((x, i) => expect(got[i]).toBeCloseTo(x, 6));
    // sin cuenta, solo la popularidad
    expect(Array.from(score(query(p, { viewer: null })).scored.score)).toEqual(Array(6).fill(b));
  });

  it('Estética parecida busca en los posts en memoria: sin los mostrados, los propios ni los de antes de la ventana', () => {
    const p = posts([{ version: 1 }, { version: 0 }]);
    const pool = posts([
      { version: 1 }, // 0: ya es candidato
      { version: 1 }, // 1: mostrado
      { version: 1, author: 0 }, // 2: propio
      { version: 1, publishedAt: now - 100 * HOUR }, // 3: viejo
      { version: 2, author: 9 }, // 4
      { version: -1 }, // 5: sin vector
    ]);
    const q = query(p, {
      viewer: { ...query(p).viewer!, taste: { version: Int32Array.of(1), weight: Float64Array.of(5) } },
      pool: { ...pool, skip: Uint8Array.of(0, 1, 0, 0, 0, 0), candidate: Int32Array.of(0, -1, -1, -1, -1, -1), since: now - 50 * HOUR },
    });
    const r = order(q, score(q));
    const from = Object.fromEntries(Array.from(r.picked, (x, i) => [x, sourcesOf(r.sources[i])]));
    expect(from).toEqual({ 0: ['popular', 'similar'], 1: ['popular'], [-1 - 4]: ['similar'] });
    expect(r).toMatchObject({ candidates: 3, similar: 2 });
  });

  it('topK da lo mismo que ordenar la lista entera', () => {
    const r = random(7);
    const v = Array.from({ length: 500 }, () => Math.floor(r() * 60));
    const all = v.map((_, i) => i).filter((i) => i % 3).sort((a, b) => v[b] - v[a] || a - b);
    for (const k of [0, 1, 100, 1000]) expect(topK(v.length, k, (i) => v[i], (i) => i % 3 !== 0)).toEqual(all.slice(0, k));
  });

  it('los números del archivo de configuración son los de docs/feed.md', () => {
    expect(FEED.weights).toEqual({ like: 1, reply: 2, quote: 2, saveStyle: 8, useStyle: 12 });
    expect(FEED.boost).toEqual({ follows: 1, affinity: 0.5, yourStyle: 3, similar: 0.3 });
    expect(FEED.sources).toEqual({ following: 300, yourStyles: 200, popular: 300, similar: 100, fresh: 100 });
  });
});
