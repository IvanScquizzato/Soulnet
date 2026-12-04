// Búsqueda (docs/busqueda.md): qué se puede filtrar, cleanSearch() para leer la ruta de la aplicación y validar los
// pedidos de la API, y cómo coincide el texto. Lo comparten el cliente y el servidor. Funciones puras.
import { AFX, FONTS, FOLLOW_SHAPES, LAYOUTS, SHAPES, TAB_MARKS, TEX } from './constants.js';

export const SEARCH_TABS = [['posts', 'Posts'], ['perfiles', 'Perfiles'], ['estilos', 'Estilos']];
const TABK = SEARCH_TABS.map((t) => t[0]);
export const SEARCH_MAX = { text: 100, words: 8, options: 20, users: 5 };

// Los colores que se pueden buscar, con su muestra.
export const SEARCH_COLORS = [
  ['rojo', 'Rojo', '#e5484d'], ['naranja', 'Naranja', '#f2811d'], ['amarillo', 'Amarillo', '#f5d90a'], ['verde', 'Verde', '#46a758'],
  ['cian', 'Cian', '#12b5c9'], ['azul', 'Azul', '#3e63dd'], ['violeta', 'Violeta', '#8e4ec6'], ['rosa', 'Rosa', '#e93d82'],
  ['blanco', 'Blanco', '#f5f5f5'], ['gris', 'Gris', '#8b8d98'], ['negro', 'Negro', '#0b0b0e'],
];

// Opciones de "De" y de "Estilo" que no son un @usuario ni un estilo (un @usuario y un id no llevan guiones).
export const BY_FOLLOWED = 'cuentas-que-sigo';
export const MY_STYLES = 'mis-creados';

const ALL = TABK;
const LINES = [['solid', 'Borde sólido'], ['dashed', 'Borde de guiones'], ['dotted', 'Borde de puntos'], ['double', 'Borde doble']];
const SHADOWS = [['soft', 'Sombra suave'], ['hard', 'Sombra dura'], ['glow', 'Sombra de brillo']];
const DATES = [['24h', 'Últimas 24 h'], ['7d', 'Últimos 7 días'], ['30d', 'Últimos 30 días'], ['1a', 'Último año'], ['rango', 'Entre dos fechas']];
const pre = (k, list) => list.map(([id, name]) => [k + '-' + id, name]);

// Cada filtro: `tabs`, en qué pestañas está; `many`, si se pueden elegir varias opciones (con `all`, arranca en "Todas");
// `none`, cómo se llama no elegir ninguna (los de una sola opción); `look`, de estética: qué rasgos tiene cada opción
// (traits.js; alcanza con uno); `me`, qué opciones dependen de quién mira. `options`: [id, nombre].
export const SEARCH_FILTERS = [
  { id: 'colores', name: 'Colores', tabs: ALL, many: true, all: true, options: SEARCH_COLORS, look: (o) => ['color:' + o] },
  { id: 'fuente', name: 'Tipografía', tabs: ALL, many: true, options: FONTS.map((f) => [f[0], f[1]]), look: (o) => ['fuente:' + o] },
  { id: 'forma', name: 'Formas', tabs: ALL, many: true, options: SHAPES, look: (o) => ['forma:' + o] },
  {
    id: 'movimiento', name: 'Movimiento', tabs: ALL, many: true,
    options: [['quieto', 'Quieto'], ['animado', 'Con movimiento'], ...AFX.map((a) => [a[0], a[1]]), ['time', 'Con el tiempo'], ['scroll', 'Al deslizar']],
    look: (o) => [o === 'quieto' || o === 'animado' ? o : o === 'time' || o === 'scroll' ? 'anim-por:' + o : 'anim:' + o],
  },

  // los de Posts
  { id: 'tiene', name: 'Tiene', tabs: ['posts'], many: true, options: [['fotos', 'Fotos'], ['videos', 'Videos'], ['cita', 'Cita a otro post'], ['texto', 'Solo texto']] },
  { id: 'tipo', name: 'Tipo', tabs: ['posts'], none: 'Posts', options: [['respuestas', 'Respuestas'], ['todo', 'Todo']] },
  // los de Perfiles
  { id: 'relacion', name: 'Relación', tabs: ['perfiles'], options: [['sigo', 'Que sigo'], ['no-sigo', 'Que no sigo'], ['me-siguen', 'Que me siguen']], me: () => true },
  { id: 'puesto', name: 'Perfil', tabs: ['perfiles'], options: [['estilo', 'Con estilo de perfil'], ['vidrio', 'De vidrio']] },
  { id: 'seguidores', name: 'Seguidores', tabs: ['perfiles'], options: [['10', 'Más de 10'], ['100', 'Más de 100'], ['1000', 'Más de 1.000'], ['10000', 'Más de 10.000']] },
  { id: 'crea', name: 'Crea estilos', tabs: ['perfiles'], options: [['si', 'Crea estilos']] },
  // los de Estilos
  { id: 'tipo', name: 'Tipo', tabs: ['estilos'], none: 'Los dos', options: [['post', 'Post'], ['perfil', 'Perfil']] },

  { id: 'de', name: 'De', tabs: ['posts'], free: 'user', many: true, options: [[BY_FOLLOWED, 'Cuentas que sigo']], me: (o) => o === BY_FOLLOWED },
  { id: 'de', name: 'De', tabs: ['estilos'], free: 'user', many: true, options: [] },
  // un estilo (su id: todas sus versiones; o <id>.<número>: una sola). En Perfiles solo se pone desde la hoja de Estilo.
  { id: 'estilo', name: 'Estilo', tabs: ['posts'], free: 'style', options: [[MY_STYLES, 'Mis estilos creados']], me: (o) => o === MY_STYLES },
  { id: 'estilo', name: 'Estilo', tabs: ['perfiles'], free: 'style', options: [], hidden: true },
  { id: 'mios', name: 'Míos', tabs: ['estilos'], many: true, options: [['creados', 'Creados por mí'], ['tengo', 'Que tengo'], ['no-tengo', 'Que no tengo']], me: () => true },
  { id: 'guardado', name: 'Guardado por', tabs: ['estilos'], options: [['10', 'Más de 10'], ['100', 'Más de 100'], ['1000', 'Más de 1.000']] },
  { id: 'fecha', name: 'Fecha', tabs: ['posts', 'estilos'], none: 'Cualquiera', options: DATES },

  // el resto de los de estética
  { id: 'luz', name: 'Luz', tabs: ALL, options: [['clara', 'Claro'], ['oscura', 'Oscuro']], look: (o) => ['luz:' + o] },
  { id: 'intensidad', name: 'Intensidad', tabs: ALL, options: [['colorido', 'Colorido'], ['apagado', 'Apagado']], look: (o) => [o] },
  { id: 'efecto', name: 'Efecto de texto', tabs: ALL, many: true, options: [['soft', 'Suave'], ['hard', 'Duro'], ['glow', 'Brillo'], ['outline', 'Contorno'], ['3d', '3D']], look: (o) => ['efecto:' + o] },
  {
    id: 'elementos', name: 'Elementos', tabs: ALL, many: true,
    options: [['fig', 'Figuras'], ['tex', 'Texturas'], ['text', 'Campos de texto'], ['image', 'Imágenes'], ['group', 'Grupos'], ['letras', 'Letras rellenas']],
    look: (o) => [o === 'letras' ? 'letras-rellenas' : 'elemento:' + o],
  },
  { id: 'textura', name: 'Patrón de textura', tabs: ALL, many: true, options: TEX, look: (o) => ['textura:' + o] },
  { id: 'lugar', name: 'Ubicación', tabs: ALL, many: true, options: [['fondo', 'Con Fondo de pantalla'], ['alrededor', 'Con Alrededor']], look: (o) => ['lugar:' + o] },
  {
    id: 'marco', name: 'Marco', tabs: ALL, many: true,
    options: [
      ['borde', 'Con borde'], ...pre('borde', LINES), ['sombra', 'Con sombra'], ...pre('sombra', SHADOWS), ['inclinado', 'Inclinado'],
      ['rectas', 'Esquinas rectas'], ['redondeadas', 'Esquinas redondeadas'], ['muy-redondeadas', 'Esquinas muy redondeadas'],
    ],
    look: (o) => (o === 'borde' ? LINES.map((l) => 'borde:' + l[0]) : o === 'sombra' ? SHADOWS.map((l) => 'sombra:' + l[0])
      : o === 'inclinado' ? [o] : o.includes('redond') || o === 'rectas' ? ['esquinas:' + o] : [o.replace('-', ':')]),
  },
  {
    id: 'perfil', name: 'Perfil', tabs: ['perfiles', 'estilos'], many: true,
    options: [...pre('tarjeta', LAYOUTS), ...pre('avatar', SHAPES), ...pre('seguir', FOLLOW_SHAPES), ...pre('pestanas', TAB_MARKS)],
    look: (o) => [o.replace('-', ':')],
  },
];
export const filtersOf = (tab) => SEARCH_FILTERS.filter((d) => d.tabs.includes(tab));
export const filterOf = (tab, id) => SEARCH_FILTERS.find((d) => d.id === id && d.tabs.includes(tab));

// Qué filtros, con qué opciones, dependen de quién mira (sin cuenta, hay que entrar).
export const needsMe = (s) => filtersOf(s.tab).some((d) => d.me && (s.f[d.id] || []).some(d.me));

// ---------- orden ----------

const ORDERS = {
  posts: [['relevantes', 'Relevantes'], ['destacados', 'Destacados'], ['recientes', 'Recientes'], ['parecidos', 'Parecidos']],
  perfiles: [['relevantes', 'Relevantes'], ['seguidos', 'Más seguidos'], ['recientes', 'Recientes']],
  estilos: [['relevantes', 'Relevantes'], ['guardados', 'Más guardados'], ['usados', 'Más usados'], ['recientes', 'Recientes'], ['parecidos', 'Parecidos']],
};
// los que valen para una búsqueda
export const ordersOf = (s) => ORDERS[s.tab].filter(([o]) => (o === 'relevantes' ? !!searchTerms(s.q).length : o === 'parecidos' ? !!s.like : true));
export const defaultOrder = (s) => (s.like ? 'parecidos' : searchTerms(s.q).length ? 'relevantes' : ORDERS[s.tab].find(([o]) => o !== 'relevantes')[0]);

// ---------- leer y escribir una búsqueda ----------

const USERNAME = /^[a-z0-9_]{3,30}$/;
const STYLE = /^[a-z0-9]{8,40}(\.[1-9]\d{0,5})?$/;
const LIKE = /^([0-9a-z]{1,7}|post:[a-z0-9]{8,40})$/;
const CTRL = /[\u0000-\u001f\u007f\u2028\u2029]/g;

// lo que vino en un parámetro, como texto (uno repetido llega como lista)
const str = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(',') : typeof v === 'string' ? v : '');
const day = (v) => {
  const s = str(v);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00Z') : null;
  return d && !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s && d.getUTCFullYear() >= 1970 ? s : null;
};

// El texto buscado: sin caracteres de control, hasta 100 caracteres y 8 palabras.
export function cleanText(v) {
  const s = str(v).replace(CTRL, ' ').replace(/\s+/g, ' ').trim();
  const cut = [...s].slice(0, SEARCH_MAX.text).join('');
  const words = [...cut.matchAll(WORD)];
  const last = words[SEARCH_MAX.words];
  return (last ? cut.slice(0, last.index) : cut).trim();
}

// Una búsqueda válida a partir de los parámetros de una ruta o de un pedido. Lo desconocido se descarta, sin error.
// { tab, q, f: { <filtro>: [opciones] }, modo: { <filtro>: 'todas' | 'cualquiera' }, desde, hasta, like, orden, vista }
// `modo` solo tiene los que no son el de siempre.
export function cleanSearch(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const tab = TABK.includes(p.tab) ? p.tab : 'posts';
  const s = { tab, q: cleanText(p.q), f: {}, modo: {}, desde: null, hasta: null, like: null, orden: '', vista: tab === 'posts' && p.vista === 'grilla' ? 'grilla' : 'feed' };
  for (const d of filtersOf(tab)) {
    const ok = (o) => d.options.some((x) => x[0] === o) || (d.free === 'user' && USERNAME.test(o)) || (d.free === 'style' && STYLE.test(o));
    let list = [...new Set(str(p[d.id]).split(',').map((o) => (d.free === 'user' ? o.trim().toLowerCase().replace(/^@/, '') : o.trim())).filter(ok))];
    // "Cuentas que sigo" va en lugar de los @usuarios
    if (d.free === 'user') list = list.includes(BY_FOLLOWED) ? [BY_FOLLOWED] : list.slice(0, SEARCH_MAX.users);
    list = list.slice(0, d.many ? SEARCH_MAX.options : 1);
    if (!list.length) continue;
    s.f[d.id] = list;
    const m = str(p[d.id + 'Modo']);
    if (hasMode(d) && (m === 'todas' || m === 'cualquiera') && (m === 'todas') !== !!d.all) s.modo[d.id] = m;
  }
  if (s.f.fecha && s.f.fecha[0] === 'rango') {
    let [a, b] = [day(p.desde), day(p.hasta)];
    if (a && b && a > b) [a, b] = [b, a];
    if (a || b) { s.desde = a; s.hasta = b; } else delete s.f.fecha;
  }
  if (tab !== 'perfiles' && LIKE.test(str(p.like))) s.like = str(p.like);
  const o = str(p.orden);
  s.orden = ordersOf(s).some((x) => x[0] === o) ? o : defaultOrder(s);
  return s;
}

// Si en un filtro se puede elegir "Cualquiera / Todas" (en "De" no: cada post y cada estilo tiene un solo autor).
export const hasMode = (d) => !!d.many && !d.free;
// Si en un filtro tienen que cumplirse todas las opciones elegidas.
export const wantsAll = (s, d) => hasMode(d) && (s.modo[d.id] ? s.modo[d.id] === 'todas' : !!d.all);

// Los parámetros de una búsqueda, para la ruta y para la API: cleanSearch(searchParams(s)) es la misma búsqueda.
export function searchParams(s) {
  const p = { tab: s.tab };
  if (s.q) p.q = s.q;
  for (const d of filtersOf(s.tab)) {
    if (!s.f[d.id] || !s.f[d.id].length) continue;
    p[d.id] = s.f[d.id].join(',');
    if (s.modo[d.id]) p[d.id + 'Modo'] = s.modo[d.id];
  }
  if (s.f.fecha && s.f.fecha[0] === 'rango') { if (s.desde) p.desde = s.desde; if (s.hasta) p.hasta = s.hasta; }
  if (s.like) p.like = s.like;
  if (s.orden && s.orden !== defaultOrder(s)) p.orden = s.orden;
  if (s.vista === 'grilla') p.vista = 'grilla';
  return p;
}

// cuántos filtros hay puestos (el orden y el texto no son filtros)
export const countFilters = (s) => Object.keys(s.f).length + (s.like ? 1 : 0);
// "Buscar vacío": sin texto ni filtros
export const isEmptySearch = (s) => !s.q && !countFilters(s);

// Los rasgos que tiene que tener una versión: una lista de grupos, y de cada grupo alcanza con uno.
export function traitGroups(s) {
  const out = [];
  for (const d of filtersOf(s.tab)) {
    if (!d.look || !s.f[d.id]) continue;
    const list = s.f[d.id].map(d.look);
    if (wantsAll(s, d)) out.push(...list);
    else out.push(list.flat());
  }
  return out;
}

// ---------- el texto ----------

const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;
// letras que no se separan en letra + acento, como las reemplaza unaccent (la base)
const LIGS = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'ı': 'i', 'þ': 'th' };
const plainChar = (c) => {
  const x = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/[\u0300-\u036f]/g, '');
  return LIGS[x] || x;
};
// sin acentos ni mayúsculas
export const plainText = (t) => [...t].map(plainChar).join('');

// Las palabras de un texto, sin acentos ni mayúsculas, con dónde empiezan y terminan en el original.
const wordsOf = (t) => [...t.matchAll(WORD)].map((m) => ({ w: plainText(m[0]), a: m.index, b: m.index + m[0].length }));

// Lo que se busca: cada palabra (que tiene que aparecer, quizá a medio escribir) y cada frase entre comillas (exacta).
// [{ words: ['atardecer'], phrase: false }, …]
export function searchTerms(q) {
  const out = [];
  const add = (t, phrase) => {
    const words = wordsOf(t).map((x) => x.w);
    if (!words.length) return;
    if (phrase) out.push({ words, phrase: true });
    else for (const w of words) out.push({ words: [w], phrase: false });
  };
  let i = 0;
  for (const m of q.matchAll(/"([^"]*)"|“([^”]*)”|«([^»]*)»/g)) {
    add(q.slice(i, m.index), false);
    add(m[1] ?? m[2] ?? m[3], true);
    i = m.index + m[0].length;
  }
  add(q.slice(i), false);
  return out;
}

// Los rangos del texto que coinciden con lo buscado ([[inicio, fin], …], en caracteres del texto plano, como los cuenta
// JavaScript): cada palabra que empieza con una de las buscadas y cada frase. Los que se tocan van juntos.
export function matchRanges(text, q) {
  const ws = wordsOf(text);
  const hit = [];
  for (const { words, phrase } of searchTerms(q)) {
    for (let i = 0; i + words.length <= ws.length; i++) {
      const ok = phrase ? words.every((w, j) => ws[i + j].w === w) : ws[i].w.startsWith(words[0]);
      if (ok) hit.push([ws[i].a, ws[i + words.length - 1].b]);
    }
  }
  hit.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const out = [];
  for (const [a, b] of hit) {
    const l = out[out.length - 1];
    if (l && a <= l[1]) l[1] = Math.max(l[1], b);
    else out.push([a, b]);
  }
  return out;
}
