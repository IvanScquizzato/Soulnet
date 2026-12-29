// De lo que devuelve la API a lo que necesita el renderer. Todo estilo, texto y galería vuelve a pasar por el modelo
// antes de dibujarse (principio 2), aunque el servidor ya lo haya limpiado.
import { clean, cleanRuns, cleanGallery, userFonts } from '@soulnet/model/clean';
import { MAX_BIO } from '@soulnet/model/constants';
import { wantFonts } from '../render/fontreg.js';
import { ref, refsOf } from './files.js';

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

// Una versión de estilo con sus datos -> { s, assets }. Sus imágenes (a1 → id de archivo) pasan a referencias
// "file:<id>", que se convierten en URLs firmadas al dibujar (files.js).
export function styleOf(v) {
  return { s: cleanFonts(v && v.data), assets: refsOf(v && v.images) };
}
// (las fuentes agregadas que usa se piden si todavía no están)
export function cleanFonts(data) {
  const s = clean(data);
  wantFonts(userFonts(s));
  return s;
}
const runsOf = (a, max) => {
  const runs = cleanRuns(a, max) || [];
  wantFonts(runs.filter((r) => r.f).map((r) => r.f));
  return runs;
};

// La bio de un usuario: texto con estilos. (Una de antes, guardada en el dispositivo, puede ser texto plano.)
export const bioOf = (u) => runsOf(typeof u.bio === 'string' ? [{ t: u.bio, s: 'base' }] : u.bio, MAX_BIO);

// Lo que muestra la tarjeta de un perfil, aparte del estilo.
export const profileUser = (u) => ({
  name: u.displayName, handle: handleOf(u), photo: ref(u.avatar),
  stats: [
    [fmtCount(u.followerCount), u.followerCount === 1 ? 'seguidor' : 'seguidores'],
    [fmtCount(u.followingCount), 'siguiendo'],
    [null, joinedAt(u.createdAt)],
  ],
});

// Un post de la API -> lo que dibuja la feed. Un post borrado no trae nada de su contenido.
export function toPost(p) {
  const base = {
    id: p.id, author: p.author, replyToId: p.replyToId, replyCount: p.replyCount, publishedAt: p.publishedAt,
    meta: { name: p.author.displayName, handle: handleOf(p.author), time: timeAgo(p.publishedAt), avatar: ref(p.author.avatar) },
  };
  // el post al que responde, si vino con la respuesta (las respuestas de un perfil)
  if (p.replyTo) base.replyTo = toPost(p.replyTo);
  if (p.deleted) return { ...base, deleted: true, s: null };
  const runs = runsOf(p.text);
  const media = {};
  if (p.gallery) for (const it of p.gallery.items) media[it.id] = ref(it.file);
  return {
    ...base,
    deleted: false,
    // la versión llega del caché de versiones (api.js); si no se pudo conseguir, se dibuja con el estilo por defecto
    s: cleanFonts(p.style && p.style.data),
    assets: refsOf(p.style && p.style.images),
    runs,
    gallery: cleanGallery(p.gallery, runs),
    media,
    // solo lo que no cambia de la versión (clave, id, estilo, número y nombre); lo demás lo pide la hoja de Estilo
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
  name: p.meta.name, handle: p.meta.handle, time: p.meta.time, avatar: p.meta.avatar, likes: p.likeCount, comments: p.replyCount, quotes: p.quoteCount,
});
