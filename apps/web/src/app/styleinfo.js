// Lo que cambia de un estilo (su nombre, los autores, cuántos lo tienen guardado, si lo tenés vos, cuántos posts lo usan): no
// viene con los posts, se pide al mostrarlo. Lo comparten la hoja de Estilo y, en escritorio, la tarjeta del panel: guardar
// desde una se ve en la otra.
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { useApp } from './ctx.js';

const known = new Map(); // id -> { st, epoch }
const subs = new Set();
const put = (id, st, epoch) => { known.set(id, { st, epoch }); for (const f of subs) f(id); };

// p: el post (o { version, s, user }, un perfil). wait: se espera antes de pedirlo (ms): al deslizar rápido, no se pide el de
// cada post por el que se pasa. Devuelve el estilo (o null mientras llega) y guardar / dejar de tener, que registra el post.
export function useStyleInfo(p, wait = 0) {
  const app = useApp();
  const { epoch, toast } = app;
  const id = (p.version && p.version.styleId) || null;
  const [, tick] = useState(0);
  useEffect(() => {
    const f = (x) => { if (x === id) tick((n) => n + 1); };
    subs.add(f);
    return () => subs.delete(f);
  }, [id]);
  useEffect(() => {
    if (!id) return undefined;
    let off = false;
    const t = setTimeout(() => {
      api.style(id).then((x) => { if (!off) put(id, x, epoch); }).catch((e) => { if (!off && !wait) toast(e.message); });
    }, wait);
    return () => { off = true; clearTimeout(t); };
  }, [id, epoch, toast, wait]);
  const k = id && known.get(id);
  const st = k && k.epoch === epoch ? k.st : null;

  const toggle = useCallback(async () => {
    if (!st) return;
    const on = !st.savedByMe;
    const pending = { do: 'saveStyle', id: st.id, post: p.id };
    if (!app.gate(pending)) return;
    put(st.id, { ...st, savedByMe: on, savedCount: st.savedCount + (on ? 1 : -1) }, epoch);
    try {
      await (on ? api.saveStyle(st.id, p.id) : api.unsaveStyle(st.id)); // (desde un perfil no hay post)
      toast(on ? 'Se guardó en Mis estilos.' : 'Ya no tenés este estilo.');
    } catch (e) { put(st.id, st, epoch); app.fail(e, on ? pending : { do: 'enter' }); }
  }, [st, p.id, app, epoch, toast]);
  return [st, toggle];
}
