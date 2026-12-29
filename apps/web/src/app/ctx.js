// Estado común de la aplicación: quién soy, avisos, la hoja de Estilo y las acciones del pie de los posts.
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { api } from './api.js';
import { postLink } from './router.js';
import { patchFeeds } from './store.js';

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

// Una lista de posts con las acciones del pie (me gusta con respuesta inmediata, Estilo y Compartir).
export function usePostList(initial = []) {
  const app = useApp();
  const [posts, setPosts] = useState(initial);
  // también el post al que responde, si vino con la respuesta (puede estar en la lista solo por eso)
  const patch = useCallback((id, f) => {
    patchFeeds(id, f); // Inicio no se vuelve a pedir al volver: tiene que enterarse
    setPosts((list) => list.map((p) => {
      const q = p.id === id ? { ...p, ...f(p) } : p;
      return q.replyTo && q.replyTo.id === id ? { ...q, replyTo: { ...q.replyTo, ...f(q.replyTo) } } : q;
    }));
  }, []);
  const act = useMemo(() => ({
    onLike: async (p) => {
      const pending = { do: 'like', id: p.id };
      if (!app.gate(pending)) return;
      const on = !p.likedByMe;
      patch(p.id, (x) => ({ likedByMe: on, likeCount: x.likeCount + (on ? 1 : -1) }));
      try {
        await (on ? api.like(p.id) : api.unlike(p.id));
      } catch (e) {
        patch(p.id, (x) => ({ likedByMe: !on, likeCount: x.likeCount + (on ? -1 : 1) }));
        app.fail(e, on ? pending : { do: 'enter' });
      }
    },
    onStyle: (p) => app.openStyle(p),
    // compartir el enlace al post (no cambia el dominio)
    onShare: async (p) => {
      const url = postLink(p.id);
      try {
        if (navigator.share) { await navigator.share({ url }); return; }
      } catch (e) { if (e && e.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(url); app.toast('Enlace copiado.'); } catch { app.toast(url); }
    },
  }), [app, patch]);
  return [posts, setPosts, act];
}

// último estilo usado para publicar (lo muestra la barra de responder)
const LAST = 'soulnet-last-style';
export function lastStyle() {
  try { return JSON.parse(localStorage.getItem(LAST)) || null; } catch { return null; }
}
export function clearLastStyle() {
  try { localStorage.removeItem(LAST); } catch { /* sin almacenamiento */ }
}
export function setLastStyle(v) {
  try { localStorage.setItem(LAST, JSON.stringify(v)); } catch { /* sin almacenamiento */ }
}
