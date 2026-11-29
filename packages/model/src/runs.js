// Operaciones puras sobre el texto (lista de fragmentos { t, s }).
import { MAX_LEN } from './constants.js';

export const runsLen = (r) => r.reduce((n, x) => n + x.t.length, 0);

// texto plano + estilo de cada carácter
export function flat(runs) {
  let t = '';
  const st = [];
  for (const r of runs) {
    t += r.t;
    for (let i = 0; i < r.t.length; i++) st.push(r.s);
  }
  return [t, st];
}

export function group(t, st) {
  const out = [];
  for (let i = 0; i < t.length; i++) {
    const l = out[out.length - 1];
    if (l && l.s === st[i]) l.t += t[i];
    else out.push({ t: t[i], s: st[i] });
  }
  return out;
}

// El cursor pertenece al fragmento del carácter anterior: así seguir escribiendo continúa ese estilo.
export function styleAt(runs, p) {
  const [, st] = flat(runs);
  return st.length ? st[Math.max(0, p - 1)] : 'base';
}

export function applyRange(runs, a, b, s) {
  const [t, st] = flat(runs);
  for (let i = a; i < b; i++) st[i] = s;
  return group(t, st);
}

const CTRL = /[\u0000-\u0009\u000b-\u001f\u007f​]/g;

// Reemplaza [a, b) por str con el estilo s. Devuelve los fragmentos nuevos y cuántos caracteres entraron.
export function insertAt(runs, a, b, str, s) {
  const [t, st] = flat(runs);
  const room = MAX_LEN - (t.length - (b - a));
  const clean = str.replace(/\r\n?/g, '\n').replace(CTRL, '').slice(0, Math.max(0, room));
  return {
    runs: group(t.slice(0, a) + clean + t.slice(b), st.slice(0, a).concat(Array(clean.length).fill(s), st.slice(b))),
    n: clean.length,
  };
}

// Al eliminar un estilo de texto, lo que lo usaba vuelve a Base.
export function dropStyle(runs, id) {
  const [t, st] = flat(runs);
  return group(t, st.map((x) => (x === id ? 'base' : x)));
}

// En qué carácter del texto va la galería: justo después del salto de línea que cierra el párrafo número `at`.
export function galPos(runs, at) {
  const [t] = flat(runs);
  if (at <= 0) return 0;
  let k = 0;
  for (let i = 0; i < t.length; i++) if (t[i] === '\n' && ++k === at) return i + 1;
  return t.length;
}

// Corta los fragmentos en la posición p: [lo de antes, lo de después].
export function splitRuns(runs, p) {
  const [t, st] = flat(runs);
  return [group(t.slice(0, p), st.slice(0, p)), group(t.slice(p), st.slice(p))];
}

// Después de qué párrafo está el cursor (para "Galería acá"): los saltos de línea antes de p, más uno.
export const paraAt = (runs, p) => (flat(runs)[0].slice(0, p).match(/\n/g) || []).length + 1;
