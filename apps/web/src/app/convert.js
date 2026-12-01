// De lo que devuelve la API a lo que necesita el renderer. Todo estilo, texto y galería vuelve a pasar por el modelo
// antes de dibujarse (principio 2), aunque el servidor ya lo haya limpiado.
import { clean, cleanRuns, cleanGallery } from '@soulnet/model/clean';

export const handleOf = (u) => '@' + u.username;

// "ahora", "hace 12 min", "hace 3 h", "hace 2 días" y, después de una semana, la fecha
export function timeAgo(iso, now = Date.now()) {
  const t = new Date(iso).getTime();
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return 'ahora';
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 7) return d === 1 ? 'hace 1 día' : `hace ${d} días`;
  return new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' });
}

export const joinedAt = (iso) => 'Se unió en ' + new Date(iso).toLocaleDateString('es', { month: 'long', year: 'numeric' });

export const fmtCount = (n) => (n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.', ',') + ' mil' : n.toLocaleString('es'));

// Una versión de estilo con sus datos -> { s, assets }
export function styleOf(v) {
  return { s: clean(v && v.data), assets: (v && v.images) || {} };
}

// Un post de la API -> lo que dibuja la feed. Un post borrado no trae nada de su contenido.
export function toPost(p) {
  const base = {
    id: p.id, author: p.author, replyToId: p.replyToId, replyCount: p.replyCount, publishedAt: p.publishedAt,
    meta: { name: p.author.displayName, handle: handleOf(p.author), time: timeAgo(p.publishedAt) },
  };
  // el post al que responde, si vino con la respuesta (las respuestas de un perfil)
  if (p.replyTo) base.replyTo = toPost(p.replyTo);
  if (p.deleted) return { ...base, deleted: true, s: null };
  const runs = cleanRuns(p.text) || [];
  const media = {};
  if (p.gallery) for (const it of p.gallery.items) media[it.id] = it.url;
  return {
    ...base,
    deleted: false,
    s: clean(p.style.data),
    assets: p.style.images || {},
    runs,
    gallery: cleanGallery(p.gallery, runs),
    media,
    version: p.style,
    likeCount: p.likeCount,
    quoteCount: p.quoteCount || 0,
    likedByMe: p.likedByMe,
    // el post que cita (con su estilo, su texto y su galería) y, si el citado cita a otro, el @usuario de ese otro
    quote: p.quote ? { ...toPost(p.quote), quotesUser: p.quote.quotesUser || null } : null,
  };
}

// Para la vista previa del editor: los posts de la feed con la forma de los posts de ejemplo.
export const asSample = (p) => ({
  s: p.s, runs: p.runs, gallery: p.gallery, media: p.media, assets: p.assets, quote: p.quote,
  name: p.meta.name, handle: p.meta.handle, time: p.meta.time, likes: p.likeCount, comments: p.replyCount, quotes: p.quoteCount,
});
