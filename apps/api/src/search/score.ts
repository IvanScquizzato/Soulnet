// Los puntajes de la búsqueda (docs/busqueda.md, "Relevancia" y "Parecidos"). Funciones puras. La relevancia la calcula la
// base al ordenar (queries.ts arma la misma fórmula en SQL con los mismos pesos; los tests comparan las dos).
// Este archivo lo cargan también los worker threads: no importa nada de la aplicación.
import { type Matrix, topK } from '../feed/rank.js';
import { SEARCH } from './config.js';

// Cuánto suma que a algo lo elija mucha gente: crece cada vez más despacio.
export const boost = (weight: number, n: number) => 1 + weight * Math.log(1 + n);

// `rank`: ts_rank_cd del texto. `points`: los de la feed.
export const postRelevance = (rank: number, points: number) => rank * boost(SEARCH.postPoints, points);

// `username` y `name`: parecido (por trigramas, 0–1) de cada uno con lo buscado; `bio`: ts_rank_cd en la bio.
// (El @usuario exacto va siempre primero, aparte de esto.)
export const userRelevance = (u: { username: number; name: number; bio: number; followers: number }) =>
  (Math.max(u.username, u.name) + SEARCH.bio * u.bio) * boost(SEARCH.followers, u.followers);

// `names`: el parecido del nombre del estilo y de los de sus versiones.
export const styleRelevance = (names: number[], saves: number) => Math.max(0, ...names) * boost(SEARCH.saves, saves);

// ---------- parecidos ----------

export type SimilarQuery = {
  vectors: Matrix;
  n: number; // cuántas filas mirar
  target: Float32Array; // el vector con el que se comparan, de largo 1
};
export type Similar = { rows: Int32Array; similar: Float32Array };

// Las filas más parecidas a un vector, de la más parecida a la menos, hasta `max` y con parecido de al menos `min`.
export function mostSimilar({ vectors: { data, size }, n, target }: SimilarQuery, { max, min } = SEARCH.similar): Similar {
  const value = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    let t = 0;
    for (let k = 0; k < size; k++, j++) t += data[j] * target[k];
    value[i] = t;
  }
  const rows = Int32Array.from(topK(n, max, (i) => value[i], (i) => value[i] >= min));
  return { rows, similar: Float32Array.from(rows, (i) => value[i]) };
}
