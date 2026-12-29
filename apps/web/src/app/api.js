// Cliente de la API de Soulnet (apps/api). Quién pide lo dice la cookie de la sesión (docs/cuentas.md), que el navegador
// manda sola: no hay tokens en el cliente.
import * as versions from './versions.js';
import * as files from './files.js';
import * as fonts from '../render/fontreg.js';

export const API = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

// El servidor respondió que falta una sesión ('no_session') o elegir el @usuario ('no_profile'); si no, null.
export const authCode = (e) => (e && e.status === 401 && e.body && (e.body.code === 'no_session' || e.body.code === 'no_profile') ? e.body.code : null);
let authLost = () => {};
// `f(código)`: se llama con cada uno de esos 401 (useSession.js)
export const onAuthLost = (f) => { authLost = f; };

async function req(method, path, body, extra, signal) {
  const headers = { ...extra };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(API + path, { method, headers, credentials: 'include', signal, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    if (signal && signal.aborted) throw e; // ya no hace falta
    throw new ApiError(0, 'No se pudo conectar con el servidor.');
  }
  if (r.status === 204) return null;
  const data = await r.json().catch(() => null);
  // las URLs firmadas de los archivos que nombra la respuesta (files.js)
  if (r.ok && data && typeof data === 'object' && data.files) files.absorb(data.files);
  if (!r.ok) {
    const m = data && (Array.isArray(data.message) ? data.message.join(' ') : data.message);
    const e = new ApiError(r.status, typeof m === 'string' ? m : `Error ${r.status}`, data);
    if (authCode(e)) authLost(authCode(e));
    throw e;
  }
  return data;
}

const get = (p) => req('GET', p);
const post = (p, b) => req('POST', p, b ?? {});
const put = (p, b) => req('PUT', p, b);
const del = (p) => req('DELETE', p);
const qs = (o) => {
  const e = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? '?' + e.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') : '';
};
const enc = encodeURIComponent;

// ---------- posts y versiones de estilo ----------
// Cada post trae solo la clave de su versión (`styleVersion`); las versiones van aparte, una sola vez, y se guardan en
// el caché (versions.js). El pedido avisa con X-Known-Versions cuáles ya se tienen.
async function withKnown(method, path, body, signal) {
  const known = await versions.knownKeys();
  const r = await req(method, path, body, known.length ? { 'X-Known-Versions': known.join(',') } : undefined, signal);
  versions.absorb(r && r.versions);
  return r;
}

// La versión de cada post (y de su cita y del post al que responde): primero en `versions` de la respuesta (ya
// guardada), después en el caché y, si falta, con GET /versions/:key. Queda en `style`, como la usa toPost().
const fetchVersion = (key) => get(`/versions/${enc(key)}`);
async function hydrate(p) {
  if (!p) return p;
  if (p.styleVersion) {
    p.style = await versions.get(p.styleVersion, fetchVersion);
    versions.touch(p.styleVersion); // se va a dibujar: cuenta como usada
  }
  await Promise.all([hydrate(p.quote), hydrate(p.replyTo)]);
  return p;
}

const postList = async (path, signal) => {
  const r = await withKnown('GET', path, undefined, signal);
  await Promise.all(r.items.map(hydrate));
  return { items: r.items, next: r.next };
};
const lookOf = async (key) => {
  const look = key ? await versions.get(key, fetchVersion) : null;
  if (look) versions.touch(look.key);
  return look;
};
// Un usuario con los datos de su versión de perfil (en `look`; null: el perfil se ve con el aspecto de la aplicación).
const dressed = async (u) => u && { ...u, look: await lookOf(u.profileVersion) };
const withLook = async (method, path, body) => {
  const { versions: _v, files: _f, ...u } = await withKnown(method, path, body);
  return dressed(u);
};
const onePost = async (method, path, body) => hydrate((await withKnown(method, path, body)).post);

export const api = {
  // cuentas e inicio de sesión
  authMethods: () => get('/auth/methods'), // ['google', 'apple', 'email']
  sendCode: (email) => post('/auth/email-otp/send-verification-otp', { email, type: 'sign-in' }),
  enterCode: (email, otp) => post('/auth/sign-in/email-otp', { email, otp }),
  // la página del proveedor a la que hay que ir: { url }
  social: (provider, back) => post('/auth/sign-in/social', { provider, callbackURL: back, errorCallbackURL: back }),
  devLogin: (username) => post('/auth/dev-login', { username }),
  signOut: () => post('/auth/sign-out'),
  signOutAll: () => post('/auth/revoke-sessions'),
  me: () => get('/me'), // { user, needsProfile, suggested }
  createProfile: (b) => post('/users', b),
  usernameAvailable: (username) => get(`/users/available?username=${enc(username)}`), // { available, reason }

  // usuarios y seguimientos
  user: (u) => withLook('GET', `/users/${enc(u)}`),
  // { displayName, bio, avatarId, profileVersionId }: solo lo que cambia
  updateMe: (b) => withLook('PATCH', '/me', b),
  userPosts: (u, cursor) => postList(`/users/${enc(u)}/posts${qs({ cursor })}`),
  userReplies: (u, cursor) => postList(`/users/${enc(u)}/replies${qs({ cursor })}`),
  userLikes: (u, cursor) => postList(`/users/${enc(u)}/likes${qs({ cursor })}`),
  userStyles: (u) => get(`/users/${enc(u)}/styles`).then((r) => r.items),
  follow: (u) => put(`/users/${enc(u)}/follow`),
  unfollow: (u) => del(`/users/${enc(u)}/follow`),

  // feed
  feed: (cursor) => postList(`/feed${qs({ cursor })}`),
  following: (cursor) => postList(`/feed/following${qs({ cursor })}`),

  // búsqueda (docs/busqueda.md): `p` son los parámetros de la ruta de la aplicación (searchParams)
  searchPosts: (p, cursor, signal) => postList(`/search/posts${qs({ ...p, tab: null, cursor })}`, signal),
  searchUsers: async (p, cursor, signal) => {
    const r = await withKnown('GET', `/search/users${qs({ ...p, tab: null, cursor })}`, undefined, signal);
    return { items: await Promise.all(r.items.map(dressed)), next: r.next };
  },
  // cada estilo, con la versión que coincide en `look` y, de muestra, un post o (en las de perfil) un usuario
  searchStyles: async (p, cursor, signal) => {
    const r = await withKnown('GET', `/search/styles${qs({ ...p, tab: null, cursor })}`, undefined, signal);
    const items = await Promise.all(r.items.map(async (x) => ({ ...x, look: await lookOf(x.version), sample: await hydrate(x.sample), sampleUser: await dressed(x.sampleUser) })));
    return { items, next: r.next };
  },
  suggest: async (q, signal) => {
    const r = await withKnown('GET', `/search/suggest${qs({ q })}`, undefined, signal);
    return {
      users: await Promise.all(r.users.map(dressed)),
      styles: await Promise.all(r.styles.map(async (x) => ({ ...x, look: await lookOf(x.version) }))),
    };
  },
  versionByKey: (key) => lookOf(key),

  // posts
  post: (id) => onePost('GET', `/posts/${enc(id)}`),
  replies: (id, cursor) => postList(`/posts/${enc(id)}/replies${qs({ cursor, limit: 50 })}`),
  createPost: (b) => onePost('POST', '/posts', b),
  deletePost: (id) => del(`/posts/${enc(id)}`),
  like: (id) => put(`/posts/${enc(id)}/like`),
  unlike: (id) => del(`/posts/${enc(id)}/like`),

  // estilos
  style: (id) => get(`/styles/${enc(id)}`),
  myStyles: () => get('/me/styles').then((r) => r.items),
  // fromPostId: el post desde cuya hoja de Estilo se guarda (docs/feed.md, "Puntos de un post")
  saveStyle: (id, fromPostId) => put(`/me/styles/${enc(id)}`, fromPostId ? { fromPostId } : undefined),
  unsaveStyle: (id) => del(`/me/styles/${enc(id)}`),
  version: (id, n) => get(`/styles/${enc(id)}/versions/${n}`),
  createStyle: (b) => post('/styles', b),
  createVersion: (id, b) => post(`/styles/${enc(id)}/versions`, b),
  publishVersion: (id, n) => post(`/styles/${enc(id)}/versions/${n}/publish`),

  // fuentes
  fonts: () => get('/fonts').then((r) => r.items),
  myFonts: () => get('/me/fonts').then((r) => r.items),
  saveFont: (id) => put(`/me/fonts/${enc(id)}`),
  unsaveFont: (id) => del(`/me/fonts/${enc(id)}`),
  createFont: (b) => post('/fonts', b),

  // archivos
  createFile: (b) => post('/files', b),
  completeFile: (id, b) => post(`/files/${enc(id)}/complete`, b),
  // renovar URLs firmadas (hasta 100 ids): { files }
  fileUrls: (ids) => post('/files/urls', { ids }),
};

files.configure({ renew: (ids) => api.fileUrls(ids) });
fonts.configure({ all: () => api.fonts(), mine: () => api.myFonts() });
