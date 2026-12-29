// Las sugerencias para lo que se está escribiendo: hasta 3 perfiles y 3 estilos cuyo nombre empieza así. Se piden después
// de un momento sin escribir; cada letra cancela el pedido anterior. Mientras llegan, quedan las de antes.
import { useEffect, useState } from 'react';
import { cleanText } from '@soulnet/model/search';
import { api } from '../app/api.js';
import { SEARCH } from './config.js';

const NONE = { users: [], styles: [] };

export default function useSuggest(text) {
  const q = cleanText(text);
  const [got, setGot] = useState(NONE);
  useEffect(() => {
    if (!q) { setGot(NONE); return undefined; }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      // sin sugerencias se puede buscar igual
      api.suggest(q, ctl.signal).then((r) => { if (!ctl.signal.aborted) setGot(r); }, () => { if (!ctl.signal.aborted) setGot(NONE); });
    }, SEARCH.suggestMs);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);
  return q ? got : NONE;
}
