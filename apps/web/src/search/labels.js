// Cómo se dice una búsqueda: el resumen de cada filtro activo ("Violeta + Rosa", "Últimos 7 días") y el de la búsqueda
// entera, para las recientes ("Posts · Violeta + Rosa · Con movimiento").
import { BY_FOLLOWED, MY_STYLES, SEARCH_COLORS, SEARCH_TABS, defaultOrder, filtersOf, ordersOf, wantsAll } from '@soulnet/model/search';
import { TRAITS } from '@soulnet/model/traits';
import { nameOf, styleId } from './names.js';

export const tabName = (tab) => SEARCH_TABS.find((t) => t[0] === tab)[1];
export const colorHex = Object.fromEntries(SEARCH_COLORS.map(([id, , hex]) => [id, hex]));
const pct = Math.round(TRAITS.colorMin * 100);

const day = (d, year) => new Date(d + 'T00:00:00Z').toLocaleDateString('es', { day: 'numeric', month: 'short', year: year ? 'numeric' : undefined, timeZone: 'UTC' });
const range = (a, b) => {
  const year = [a, b].some((d) => d && +d.slice(0, 4) !== new Date().getUTCFullYear());
  return a && b ? (a === b ? day(a, year) : `${day(a, year)} – ${day(b, year)}`) : a ? `Desde el ${day(a, year)}` : `Hasta el ${day(b, year)}`;
};

// Las partes del filtro Perfil: sus opciones se llaman igual que las de otros (un avatar "Círculo", un botón "Contorno").
export const PROFILE_PARTS = [['tarjeta', 'Tarjeta'], ['avatar', 'Forma del avatar'], ['seguir', 'Botón Seguir'], ['pestanas', 'Indicador de pestañas']];
const PART = { tarjeta: 'Tarjeta', avatar: 'Avatar', seguir: 'Seguir', pestanas: 'Pestañas' };

// El nombre de una opción, para leerla sola (sin el rótulo de su filtro al lado).
function optionName(d, o) {
  const name = (d.options.find((x) => x[0] === o) || [])[1];
  if (d.free === 'user') return o === BY_FOLLOWED ? name : '@' + o;
  if (d.free === 'style') {
    if (o === MY_STYLES) return name;
    const st = nameOf('estilo:' + styleId(o));
    const v = o.split('.')[1];
    return (st ? st.name : 'Un estilo') + (v ? ' · v' + v : '');
  }
  switch (d.id) {
    case 'tipo': return d.tabs[0] === 'posts' ? (o === 'todo' ? 'Posts y respuestas' : name) : 'De ' + name.toLowerCase();
    case 'seguidores': return name + ' seguidores';
    case 'guardado': return 'Guardado por más de ' + o;
    case 'efecto': return 'Texto: ' + name;
    case 'textura': return 'Textura: ' + name;
    case 'perfil': return `${PART[o.split('-')[0]]}: ${name}`;
    default: return name;
  }
}

export function filterText(s, d) {
  const list = s.f[d.id];
  if (d.id === 'fecha' && list[0] === 'rango') return range(s.desde, s.hasta);
  const names = list.map((o) => optionName(d, o));
  const sep = wantsAll(s, d) ? ' + ' : ' o ';
  return names.length <= 3 ? names.join(sep) : `${names.slice(0, 2).join(sep)} y ${names.length - 2} más`;
}
export const likeText = (s) => { const l = nameOf('like:' + s.like); return l ? 'Parecidos a ' + l.of : 'Parecidos'; };
export const orderText = (s) => (ordersOf(s).find((o) => o[0] === s.orden) || ['', ''])[1];
export const ownOrder = (s) => s.orden !== defaultOrder(s);

export const summary = (s) => [
  tabName(s.tab), ...(s.like ? [likeText(s)] : []), ...filtersOf(s.tab).filter((d) => s.f[d.id]).map((d) => filterText(s, d)), ...(ownOrder(s) ? [orderText(s)] : []),
].join(' · ');

// Debajo de los colores: qué se va a buscar.
const JOIN = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1]);
export function colorsText(s, d) {
  const list = s.f[d.id] || [];
  if (!list.length) return 'Tocá uno o varios.';
  const what = tabName(s.tab);
  const names = list.map((o) => d.options.find((x) => x[0] === o)[1].toLowerCase());
  if (list.length === 1) return `${what} donde el ${names[0]} pesa al menos un ${pct}%.`;
  return wantsAll(s, d) ? `${what} que tienen ${JOIN(names)}, todos juntos.` : `${what} con cualquiera de estos colores.`;
}
