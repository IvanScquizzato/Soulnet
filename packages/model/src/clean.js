// Todo estilo pasa por clean() antes de guardarse y antes de renderizarse:
// solo claves conocidas, enums válidos, números acotados, colores hex y valores por defecto para lo que falta.
import {
  ENUM, FONT_KEYS, USER_FONT, isFont, RANGE, HEX, TS_ID, RUN_STYLE, FONT_REF, ASSET_ID, IMGURL, MAX_IMG, TEXK, SPACES, PROFILE_SPACES, COLOR_REF, KINDS, SHAPEK, ELEM_ID, MAX_DEPTH, INHP, INHK,
  AFXK, ABYK, MAX_ANIMS, MAX_LEN, MAX_FIELD, STYLE_VERSION, GAL_MAX, MEDIA_ID, clamp,
} from './constants.js';

// Estilo de texto extra: hereda de Base lo que vale 'base' / 'text'; el tamaño es un multiplicador del de Base.
export const TSDEF = { id: 't1', name: 'Estilo', font: 'base', scale: 1, color: 'text', bold: false, italic: false, upper: false, tracking: 0, fx: 'base' };

export const DEF_POST = [{ shape: 'rect', color: '#ffffff', x: 0.5, y: 0.5, w: 1, h: 1, soft: 0 }];
export const DEF_FEED = [
  { shape: 'rect', color: '#eef1ff', x: 0.5, y: 0.5, w: 1, h: 1, soft: 0 },
  { shape: 'circle', color: '#c9d3ff', x: 0.85, y: 0.15, w: 0.7, h: 0.7, soft: 0.35 },
];

export const DEF_TABS = [{ shape: 'rect', color: '#ffffff', x: 0.5, y: 0.5, w: 1, h: 1, soft: 0 }];

// `text` es el color del texto Base.
export const DEF = {
  version: STYLE_VERSION,
  type: 'post',
  font: 'inter', size: 18, bold: false, italic: false, upper: false, tracking: 0, leading: 1.5, align: 'left',
  text: '#1b1d1c', accent: '#3a55e8', textFx: 'none',
  // tipografía del nombre visible en el encabezado del post: 'base' (la del texto Base) o una de las familias
  nameFont: 'base',
  layers: null,
  border: 0, borderStyle: 'solid', borderColor: '#1b1d1c', borderLayer: 'over', radius: 18, pad: 24, shadow: 'soft', tilt: 0,
  // cómo se ve la galería (su contenido va aparte, en `gallery`)
  galShape: 'rect', galRadius: 12, galRatio: 'orig', galFit: 'cover', galWide: false, galDots: 'dots',
  textStyles: [
    { id: 't1', name: 'Título', font: 'base', scale: 1.45, color: 'text', bold: true, italic: false, upper: false, tracking: -0.01, fx: 'base' },
    { id: 't2', name: 'Susurro', font: 'base', scale: 0.9, color: 'accent', bold: false, italic: true, upper: false, tracking: 0, fx: 'base' },
  ],
};

// Un estilo de perfil (docs/editor-de-perfil.md) tiene lo mismo, menos la galería y la tipografía del nombre, y suma la
// tarjeta y la barra de pestañas. El marco (border … tilt) es el de la tarjeta.
export const PROFILE_ONLY = {
  layout: 'side', nameTs: 'base',
  avShape: 'circle', avSize: 64, avRing: 0, avRingColor: 'accent',
  followShape: 'pill', followColor: 'accent', followText: 'auto',
  tabGap: 12, tabFont: 'app', tabBold: false, tabUpper: false,
  tabMark: 'fill', tabMarkRadius: 22, tabMarkColor: 'accent', tabOn: 'auto', tabOff: 'text',
  tabBorder: 0, tabBorderStyle: 'solid', tabBorderColor: '#1b1d1c', tabBorderLayer: 'over', tabRadius: 26, tabShadow: 'none', tabTilt: 0,
};
export const POST_ONLY = ['nameFont', 'galShape', 'galRadius', 'galRatio', 'galFit', 'galWide', 'galDots'];
export const DEF_PROFILE = {
  ...Object.fromEntries(Object.entries(DEF).filter(([k]) => !POST_ONLY.includes(k))), type: 'profile', ...PROFILE_ONLY,
};
export const isProfile = (s) => !!s && s.type === 'profile';

const CTRL = /[\u0000-\u001f\u007f]/g; // todos los caracteres de control
const CTRL_KEEP_NL = /[\u0000-\u0009\u000b-\u001f\u007f​]/g; // menos el salto de línea (y el espacio de ancho cero)

const hexOr = (v, d) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d);
const objs = (v) => (Array.isArray(v) ? v.filter((l) => l && typeof l === 'object' && !Array.isArray(l)) : []);

export function cleanTS(a) {
  if (!Array.isArray(a)) return DEF.textStyles.map((t) => ({ ...t }));
  const out = [];
  const seen = new Set();
  for (const o of a) {
    if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !TS_ID.test(o.id) || seen.has(o.id)) continue;
    seen.add(o.id);
    const name = typeof o.name === 'string' ? o.name.replace(CTRL, '').trim().slice(0, 18) : '';
    out.push({
      id: o.id,
      name: name || 'Estilo',
      font: isFont(o.font) ? o.font : 'base',
      scale: clamp(o.scale, 0.6, 2.5, 1),
      color: o.color === 'text' || o.color === 'accent' ? o.color : hexOr(o.color, 'text'),
      bold: o.bold === true,
      italic: o.italic === true,
      upper: o.upper === true,
      tracking: clamp(o.tracking, -0.05, 0.3, 0),
      fx: o.fx === 'base' || ENUM.textFx.includes(o.fx) ? o.fx : 'base',
    });
  }
  return out;
}

// Animaciones de un elemento: hasta 4, con efecto y "en función de qué" de listas cerradas y números acotados.
export function cleanAnims(a) {
  return objs(a).slice(0, MAX_ANIMS).map((o) => ({
    fx: AFXK.includes(o.fx) ? o.fx : 'float',
    by: ABYK.includes(o.by) ? o.by : 'time',
    amt: clamp(o.amt, 0, 1, 0.5),
    per: clamp(o.per, 0.5, 20, 3),
    cyc: clamp(o.cyc, 0.1, 4, 0.5),
  }));
}

// Un elemento. Su ubicación (space):
//  feed   = Fondo de la pantalla (fracciones de la pantalla visible, 0–1)
//  around = Alrededor del post (fracciones del post, −1–2 para poder salir); front=true va delante
//  post   = dentro del post (fracciones del post, 0–1); en un perfil, dentro de la tarjeta
//  tabs   = dentro de la barra de pestañas (fracciones de la barra, 0–1), solo en un perfil
// Si está dentro de otro elemento (`in`), su posición y tamaño son fracciones de la caja del contenedor;
// cleanLayers() le iguala la ubicación a la del contenedor y acota la posición según el contenedor.
// `forceSpace` se usa al migrar estilos viejos, donde la ubicación la da la clave de origen.
export function cleanLayer(o, forceSpace) {
  const sp = forceSpace || (PROFILE_SPACES.includes(o.space) ? o.space : 'post');
  const kind = KINDS.includes(o.kind) ? o.kind : 'fig'; // 'color' (o sin kind) pasa a figura
  const hasIn = typeof o.in === 'string' && ELEM_ID.test(o.in);
  const lo = sp === 'around' || hasIn ? -1 : 0;
  const hi = sp === 'around' || hasIn ? 2 : 1;
  const an = cleanAnims(o.anims);
  const ok = INHK[kind];
  const ih = Array.isArray(o.inh) ? INHP.filter((k) => o.inh.includes(k) && ok.includes(k)) : [];
  const geo = {
    ...(typeof o.id === 'string' && ELEM_ID.test(o.id) ? { id: o.id } : {}),
    ...(hasIn ? { in: o.in } : {}),
    space: sp,
    ...(sp === 'around' && o.front === true ? { front: true } : {}),
    // mantiene su forma: el alto va en fracciones del ANCHO de su referencia (ver keep.js)
    ...(o.keep === true ? { keep: true } : {}),
    shape: SHAPEK.includes(o.shape) ? o.shape : 'rect',
    x: clamp(o.x, lo, hi, 0.5),
    y: clamp(o.y, lo, hi, 0.5),
    w: clamp(o.w, 0.02, 3, 1),
    h: clamp(o.h, 0.02, 3, 1),
    soft: clamp(o.soft, 0, 1, 0),
    ...(an.length ? { anims: an } : {}),
    ...(ih.length ? { inh: ih } : {}),
  };
  const ts = typeof o.ts === 'string' && RUN_STYLE.test(o.ts) ? o.ts : 'base';
  if (kind === 'text') {
    return {
      kind, ...geo, shape: 'rect', soft: 0,
      text: typeof o.text === 'string' ? o.text.replace(/\r\n?/g, '\n').replace(CTRL_KEEP_NL, '').slice(0, MAX_FIELD) : '',
      ts,
      align: ENUM.align.includes(o.align) ? o.align : 'center',
    };
  }
  // grupo: no se ve; sus propiedades son para que las tomen los de adentro
  if (kind === 'group') return { kind, ...geo, color: hexOr(o.color, '#3a55e8'), ts };
  if (kind === 'image') {
    return {
      kind, ...geo,
      src: typeof o.src === 'string' && ASSET_ID.test(o.src) ? o.src : '',
      fit: o.fit === 'contain' ? 'contain' : 'cover',
    };
  }
  if (kind === 'tex') {
    return {
      kind, ...geo,
      tex: TEXK.includes(o.tex) ? o.tex : 'dots',
      color: hexOr(o.color, '#000000'),
      alpha: clamp(o.alpha, 0.02, 0.8, 0.15),
      scale: clamp(o.scale, 6, 60, 18),
    };
  }
  return { kind: 'fig', ...geo, color: hexOr(o.color, '#ffffff') };
}

// Modelos anteriores: bg (Post), feedBg (Fondo), bg1/bg2/degradado y textura global.
function legacyBg(v, o, def, space) {
  let out = typeof v === 'string' && HEX.test(v)
    ? [cleanLayer({ color: v }, space)]
    : objs(v).map((l) => cleanLayer(l, space));
  if (!out.length && o && typeof o.bg1 === 'string' && HEX.test(o.bg1)) {
    out = [cleanLayer({ color: o.bg1 }, space)];
    if (o.bgType === 'gradient' && typeof o.bg2 === 'string' && HEX.test(o.bg2)) {
      const a = ((typeof o.angle === 'number' && Number.isFinite(o.angle) ? o.angle : 135) * Math.PI) / 180;
      out.push(cleanLayer({ shape: 'circle', color: o.bg2, x: 0.5 + Math.sin(a) / 2, y: 0.5 - Math.cos(a) / 2, w: 1.2, h: 1.2, soft: 0.7 }, space));
    }
  }
  if (!out.length) out = def.map((l) => cleanLayer(l, space));
  // la textura global vieja pasa a ser un rectángulo que cubre todo
  if (o && TEXK.includes(o.tex)) {
    out.push(cleanLayer({ kind: 'tex', tex: o.tex, color: o.texColor, alpha: o.texAlpha, scale: o.texScale }, space));
  }
  return out;
}

export function cleanLayers(o, profile = false) {
  let out = Array.isArray(o.layers)
    ? objs(o.layers).map((l) => cleanLayer(l))
    : [
      ...legacyBg(o.feedBg, null, DEF_FEED, 'feed'),
      ...objs(o.around).map((l) => cleanLayer(l, 'around')),
      ...legacyBg(o.bg, o, DEF_POST, 'post'),
      ...(profile ? DEF_TABS.map((l) => cleanLayer(l, 'tabs')) : []),
    ];
  if (!out.length) out = [cleanLayer({ kind: 'fig' })];

  // ids únicos: los que faltan o se repiten reciben uno nuevo
  const used = new Set();
  let mx = Math.max(0, ...out.map((l) => (l.id ? +l.id.slice(1) : 0)));
  for (const l of out) {
    if (!l.id || used.has(l.id)) l.id = 'e' + ++mx;
    used.add(l.id);
  }

  // `in` solo puede apuntar a un elemento que exista, sin ciclos y con hasta 3 niveles
  const by = new Map(out.map((l) => [l.id, l]));
  for (const l of out) {
    if (l.in) {
      const p = by.get(l.in);
      if (!p || p === l) delete l.in;
    }
  }
  for (let changed = true, guard = 0; changed && guard < 50; guard++) {
    changed = false;
    for (const l of out) {
      let d = 0;
      let p = l;
      const seen = new Set([l]);
      while (p.in) {
        p = by.get(p.in);
        if (!p || seen.has(p)) { delete l.in; changed = true; break; }
        seen.add(p);
        d++;
      }
      if (l.in && d > MAX_DEPTH) { delete l.in; changed = true; }
    }
  }

  // Orden de pintado: Fondo, Alrededor, Post; cada elemento seguido de lo que tiene dentro (de atrás hacia adelante).
  // Lo de adentro hereda la ubicación del contenedor de primer nivel y pierde `front`; su posición va de 0 a 1
  // (de −1 a 2 dentro de un grupo, que no recorta). Lo heredado de un grupo se copia del grupo más cercano,
  // que ya está resuelto porque se recorre de afuera hacia adentro.
  const kids = new Map();
  for (const l of out) {
    if (l.in) {
      if (!kids.has(l.in)) kids.set(l.in, []);
      kids.get(l.in).push(l);
    }
  }
  const res = [];
  const walk = (l, root, par, grp) => {
    res.push(l);
    if (par) {
      l.space = root.space;
      delete l.front;
      const [lo, hi] = par.kind === 'group' ? [-1, 2] : [0, 1];
      l.x = clamp(l.x, lo, hi, 0.5);
      l.y = clamp(l.y, lo, hi, 0.5);
    }
    if (l.inh) {
      if (!grp) delete l.inh;
      else for (const k of l.inh) l[k] = grp[k];
    }
    for (const k of kids.get(l.id) || []) walk(k, root, l, l.kind === 'group' ? l : grp);
  };
  // (en un estilo de post no hay pestañas: lo de `tabs` se quita con lo que tiene dentro)
  for (const sp of profile ? PROFILE_SPACES : SPACES) for (const l of out) if (!l.in && l.space === sp) walk(l, l, null, null);
  return res.length ? res : [{ ...cleanLayer({ kind: 'fig' }), id: 'e1' }];
}

/** @param {any} o @returns {Record<string, any>} */
export function clean(o) {
  const profile = isProfile(o);
  const def = profile ? DEF_PROFILE : DEF;
  const s = { ...def };
  if (!o || typeof o !== 'object' || Array.isArray(o)) {
    return { ...s, textStyles: cleanTS(), layers: cleanLayers({}) };
  }
  for (const k in def) {
    const v = o[k];
    const d = def[k];
    if (k === 'type') continue;
    else if (k === 'version') s[k] = STYLE_VERSION;
    else if (k === 'textStyles') s[k] = cleanTS(v);
    else if (k === 'layers') s[k] = cleanLayers(o, profile);
    else if (FONT_KEYS[k]) s[k] = FONT_KEYS[k].includes(v) || isFont(v) ? v : d;
    else if (k === 'nameTs') s[k] = typeof v === 'string' && RUN_STYLE.test(v) ? v : 'base'; // si no existe, se ve como Base
    else if (COLOR_REF[k]) s[k] = COLOR_REF[k].includes(v) ? v : hexOr(v, d);
    else if (ENUM[k]) { if (ENUM[k].includes(v)) s[k] = v; }
    else if (RANGE[k]) s[k] = clamp(v, RANGE[k][0], RANGE[k][1], d);
    else if (typeof d === 'boolean') { if (typeof v === 'boolean') s[k] = v; }
    else s[k] = hexOr(v, d);
  }
  return s;
}

// Las fuentes agregadas por usuarios que usa un estilo (ya pasado por clean()).
export const userFonts = (s) => [...new Set([...Object.keys(FONT_KEYS).map((k) => s[k]), ...s.textStyles.map((t) => t.font)].filter((f) => typeof f === 'string' && USER_FONT.test(f)))];
// El estilo sin las fuentes que no están en `ok`: en su lugar va el valor por defecto (en un estilo de texto, "Como Base").
/** @param {Record<string, any>} s @param {Set<string>} ok @returns {Record<string, any>} */
export function keepFonts(s, ok) {
  const bad = new Set(userFonts(s).filter((f) => !ok.has(f)));
  if (!bad.size) return s;
  const out = { ...s, textStyles: s.textStyles.map((t) => (bad.has(t.font) ? { ...t, font: 'base' } : t)) };
  for (const k of Object.keys(FONT_KEYS)) if (bad.has(s[k])) delete out[k];
  return clean(out);
}

// El texto: fragmentos { t, s }, s = 'base' o id de un estilo de texto. Nunca HTML.
// `max`: cuántos caracteres (la bio de un perfil usa MAX_BIO).
export function cleanRuns(a, max = MAX_LEN) {
  if (!Array.isArray(a)) return null;
  const out = [];
  let n = 0;
  for (const r of a) {
    if (!r || typeof r !== 'object' || typeof r.t !== 'string' || n >= max) continue;
    const t = r.t.replace(/\r\n?/g, '\n').replace(CTRL_KEEP_NL, '').slice(0, max - n);
    const s = typeof r.s === 'string' && RUN_STYLE.test(r.s) ? r.s : 'base';
    // fuente propia del fragmento (opcional): el estilo de texto no cambia, solo la tipografía
    const f = typeof r.f === 'string' && FONT_REF.test(r.f) ? r.f : null;
    if (!t) continue;
    n += t.length;
    const l = out[out.length - 1];
    if (l && l.s === s && (l.f || null) === f) l.t += t;
    else out.push(f ? { t, s, f } : { t, s });
  }
  return out;
}

// Imágenes subidas (aparte del estilo): solo data URLs de imagen en base64 y de menos de 4 MB.
export function cleanAssets(a) {
  const out = {};
  if (a && typeof a === 'object' && !Array.isArray(a)) {
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (ASSET_ID.test(k) && typeof v === 'string' && v.length < MAX_IMG && IMGURL.test(v)) out[k] = v;
    }
  }
  return out;
}

// Solo se guardan las imágenes que algún elemento usa.
export function usedAssets(s, assets) {
  const out = {};
  for (const l of s.layers) if (l.kind === 'image' && assets[l.src]) out[l.src] = assets[l.src];
  return out;
}

// Galería: fotos y videos adjuntos. Es contenido (como el texto), no estilo: null o { at, items }.
// `at` = cuántos párrafos del texto van antes de la galería (0 = arriba), acotado a la cantidad de párrafos.
// Cada item: { id: 'm' + número, type: 'image' | 'video', ar: ancho / alto, dur: segundos (solo videos) }.
// Los archivos van aparte, por id. `text` son los fragmentos del post (o el texto plano).
export function cleanGallery(g, text) {
  if (!g || typeof g !== 'object' || Array.isArray(g) || !Array.isArray(g.items)) return null;
  const seen = new Set();
  const items = [];
  for (const o of g.items) {
    if (items.length >= GAL_MAX) break;
    if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !MEDIA_ID.test(o.id) || seen.has(o.id)) continue;
    if (o.type !== 'image' && o.type !== 'video') continue;
    seen.add(o.id);
    const it = { id: o.id, type: o.type, ar: clamp(o.ar, 0.2, 5, 1) };
    if (o.type === 'video') it.dur = clamp(o.dur, 0, 60, 0);
    items.push(it);
  }
  if (!items.length) return null;
  const P = parasOf(text);
  // si falta o no es un número, va abajo del texto
  return { at: Math.max(0, Math.min(P, Math.round(clamp(g.at, 0, 1e6, P)))), items };
}

// cantidad de párrafos: cada línea separada por un salto de línea
export function parasOf(text) {
  const t = typeof text === 'string' ? text : Array.isArray(text) ? text.map((r) => (r && typeof r.t === 'string' ? r.t : '')).join('') : '';
  return (t.match(/\n/g) || []).length + 1;
}
