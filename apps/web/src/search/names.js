// Los nombres de lo que una búsqueda nombra por su id: el estilo del filtro Estilo y lo de "Parecido a". Al abrir un enlace
// hay que pedirlos; se recuerdan mientras la aplicación está abierta.
import { useEffect, useReducer } from 'react';
import { MY_STYLES } from '@soulnet/model/search';
import { api } from '../app/api.js';
import { handleOf, styleOf, toPost } from '../app/convert.js';

// 'estilo:<id>' -> { name, versions? }; 'like:<valor>' -> { of, s, assets, post? }
const known = new Map();
const waiting = new Map();
const subs = new Set();
const learn = (k, v) => { known.set(k, v); for (const f of subs) f(); };

export const styleId = (o) => o.split('.')[0];
export const nameOf = (k) => known.get(k) || null;
export const learnStyle = (id, name) => { if (!known.has('estilo:' + id)) learn('estilo:' + id, { name }); };

async function ask(k) {
  const id = k.slice(k.indexOf(':') + 1);
  if (k.startsWith('estilo:')) {
    const st = await api.style(id);
    return { name: st.name, versions: st.versions };
  }
  if (id.startsWith('post:')) {
    const p = toPost(await api.post(id.slice(5)));
    return { of: handleOf(p.author), s: p.s, assets: p.assets, post: p };
  }
  const v = await api.versionByKey(id);
  if (!v) return null;
  return { of: (await api.style(v.styleId)).name, ...styleOf(v) };
}
// `full`: también las versiones del estilo
function want(k, full) {
  const x = known.get(k);
  if (waiting.has(k) || (known.has(k) && !(full && x && !x.versions))) return;
  waiting.set(k, ask(k).then((v) => learn(k, v), () => { if (!known.has(k)) learn(k, null); }).finally(() => waiting.delete(k)));
}

// Pide los nombres que les faltan a estas búsquedas y vuelve a dibujar cuando llegan.
export function useNames(list, full = false) {
  const [, again] = useReducer((n) => n + 1, 0);
  useEffect(() => { subs.add(again); return () => { subs.delete(again); }; }, []);
  const keys = list.flatMap((s) => [
    ...(s.f.estilo && s.f.estilo[0] !== MY_STYLES ? ['estilo:' + styleId(s.f.estilo[0])] : []), ...(s.like ? ['like:' + s.like] : []),
  ]).join(' ');
  useEffect(() => { for (const k of keys.split(' ').filter(Boolean)) want(k, full); }, [keys, full]);
}
