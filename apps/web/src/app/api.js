// Cliente de la API de Soulnet (apps/api). Cada pedido dice quién es con el encabezado X-User-Id.
// TODO(producto): el registro y el inicio de sesión no están definidos en CLAUDE.md; mientras tanto, solo para
// desarrollo, se entra con un nombre de usuario existente y se guarda su id en el navegador.
export const API = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '');

const KEY = 'soulnet-user-id';
let userId = null;
try { userId = localStorage.getItem(KEY); } catch { /* sin almacenamiento */ }

export const getUserId = () => userId;
export function setUserId(id) {
  userId = id;
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch { /* sin almacenamiento */ }
}

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function req(method, path, body) {
  const headers = {};
  if (userId) headers['X-User-Id'] = userId;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor.');
  }
  if (r.status === 204) return null;
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const m = data && (Array.isArray(data.message) ? data.message.join(' ') : data.message);
    throw new ApiError(r.status, typeof m === 'string' ? m : `Error ${r.status}`, data);
  }
  return data;
}

const get = (p) => req('GET', p);
const post = (p, b) => req('POST', p, b ?? {});
const put = (p) => req('PUT', p);
const del = (p) => req('DELETE', p);
const qs = (o) => {
  const e = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? '?' + e.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') : '';
};
const enc = encodeURIComponent;

export const api = {
  // usuarios y seguimientos
  createUser: (b) => post('/users', b),
  me: () => get('/me'),
  user: (u) => get(`/users/${enc(u)}`),
  userPosts: (u, cursor) => get(`/users/${enc(u)}/posts${qs({ cursor })}`),
  userReplies: (u, cursor) => get(`/users/${enc(u)}/replies${qs({ cursor })}`),
  userLikes: (u, cursor) => get(`/users/${enc(u)}/likes${qs({ cursor })}`),
  userStyles: (u) => get(`/users/${enc(u)}/styles`),
  follow: (u) => put(`/users/${enc(u)}/follow`),
  unfollow: (u) => del(`/users/${enc(u)}/follow`),

  // feed
  feed: (cursor) => get(`/feed${qs({ cursor })}`),
  following: (cursor) => get(`/feed/following${qs({ cursor })}`),

  // posts
  post: (id) => get(`/posts/${enc(id)}`),
  replies: (id, cursor) => get(`/posts/${enc(id)}/replies${qs({ cursor, limit: 50 })}`),
  createPost: (b) => post('/posts', b),
  deletePost: (id) => del(`/posts/${enc(id)}`),
  like: (id) => put(`/posts/${enc(id)}/like`),
  unlike: (id) => del(`/posts/${enc(id)}/like`),

  // estilos
  style: (id) => get(`/styles/${enc(id)}`),
  myStyles: () => get('/me/styles'),
  saveStyle: (id) => put(`/me/styles/${enc(id)}`),
  unsaveStyle: (id) => del(`/me/styles/${enc(id)}`),
  version: (id, n) => get(`/styles/${enc(id)}/versions/${n}`),
  createStyle: (b) => post('/styles', b),
  createVersion: (id, b) => post(`/styles/${enc(id)}/versions`, b),
  publishVersion: (id, n) => post(`/styles/${enc(id)}/versions/${n}/publish`),

  // fuentes
  fonts: () => get('/fonts'),
  myFonts: () => get('/me/fonts'),
  saveFont: (id) => put(`/me/fonts/${enc(id)}`),
  unsaveFont: (id) => del(`/me/fonts/${enc(id)}`),
  createFont: (b) => post('/fonts', b),

  // archivos
  createFile: (b) => post('/files', b),
  completeFile: (id, b) => post(`/files/${enc(id)}/complete`, b),
};

// El id del Archivo de una URL de esta API (`${API}/files/<id>`), o null si no es una.
export function fileIdOf(url) {
  if (typeof url !== 'string' || !url.startsWith(API + '/files/')) return null;
  const id = url.slice(API.length + 7);
  return /^[a-z0-9]{1,40}$/i.test(id) ? id : null;
}
