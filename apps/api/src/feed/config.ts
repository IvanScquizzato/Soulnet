// Los números ajustables de las feeds (docs/feed.md). Van todos acá, así se pueden probar otros sin tocar el resto.
// Este archivo lo cargan también los worker threads: no importa nada.

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const FEED = {
  // ---------- puntos de un post: peso de cada interacción (por usuario distinto, sin contar al autor) ----------
  weights: { like: 1, reply: 2, quote: 2, saveStyle: 8, useStyle: 12 },
  pointsWindow: 30 * DAY, // se recalculan los de los posts publicados en este tiempo

  // ---------- popularidad = (1 + P)^gain / (horas + delay)^decay ----------
  popularity: { gain: 0.8, delay: 2, decay: 1.5 },

  // ---------- candidatos ----------
  windows: [7 * DAY, 30 * DAY, null] as (number | null)[], // si hay menos de `minCandidates`, se pasa a la siguiente
  minCandidates: 200,
  hideShown: 72 * HOUR, // lo mostrado no se repite en este tiempo…
  fewCandidates: 20, // …salvo que haya menos de estos candidatos:
  hideShownFew: 24 * HOUR, // entonces, en este
  sources: { following: 300, yourStyles: 200, popular: 300, similar: 100, fresh: 100 },
  fresh: { within: 48 * HOUR, maxPoints: 5 },

  // ---------- gusto del usuario y afinidad con un autor ----------
  taste: { window: 90 * DAY, minInteractions: 5 },
  affinity: { window: 30 * DAY, full: 10 }, // con estos puntos dados a un autor, la afinidad es 1

  // ---------- puntaje = popularidad × (1 + follows·sigue + affinity·afinidad + yourStyle·tuEstilo + similar·parecido) ----------
  boost: { follows: 1.0, affinity: 0.5, yourStyle: 3.0, similar: 0.3 },

  // ---------- reordenamiento ----------
  order: {
    similarPenalty: 0.6, // ajustado = puntaje × (1 − esto × el mayor parecido con los últimos `lookback`)
    lookback: 3,
    every: 20, // cada tantos lugares…
    maxPerAuthor: 2, // …no más de estos del mismo autor
    maxPerStyle: 2, // …ni del mismo estilo
    tooSimilar: 0.9, // el parecido con el anterior tiene que ser menor
    similarOnlyEvery: 5, // los que vienen solo de Estética parecida: como mucho uno cada tantos lugares
    exploreEvery: 6, // uno de cada tantos lugares es para un post de Nuevos
  },

  // ---------- lotes ----------
  batchSize: 200,
  reuseBatch: 2 * MINUTE, // un pedido sin cursor antes de este tiempo sirve el mismo lote
  keepEntries: 7 * DAY,
  requestsPerMinute: 30, // a GET /feed, por usuario

  // ---------- sin cuenta ----------
  global: { size: 500, candidates: 1500, keep: 1 * HOUR },

  // ---------- proceso programado y memoria ----------
  jobMinutes: 5,
  // Los posts que se tienen en memoria para buscar Estética parecida: todos los de la primera ventana y, si son menos que
  // estos, los más recientes hasta completar (para cuando la ventana se amplía).
  memoryPosts: 20_000,
};
