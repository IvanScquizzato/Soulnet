// Convertir un estilo entre post y perfil (docs/editor-de-perfil.md, "Convertir entre post y perfil"). Las dos reciben y
// devuelven estilos ya pasados por clean(). Lo que comparten se copia tal cual: el texto Base, los estilos de texto, el
// marco (el del post es el de la tarjeta) y lo de Fondo y Alrededor.
import { clean, isProfile, DEF_TABS } from './clean.js';
import { newId } from './tree.js';

// El estilo de texto del nombre al convertir un post: su tipografía del nombre, 1.4×, negrita, en el color de acento.
const nameStyle = (font) => ({ name: 'Nombre', font, scale: 1.4, color: 'accent', bold: true, italic: false, upper: false, tracking: 0, fx: 'base' });
const same = (a, b) => JSON.stringify({ ...a, id: 0, name: '' }) === JSON.stringify({ ...b, id: 0, name: '' });

export function postToProfile(s) {
  if (isProfile(s)) return s;
  const { nameFont, ...rest } = s;
  const cand = { id: '', ...nameStyle(nameFont) };
  const cur = s.textStyles.find((t) => same(t, cand));
  let textStyles = s.textStyles;
  let nameTs = cur && cur.id;
  if (!cur) {
    nameTs = 't' + (Math.max(0, ...s.textStyles.map((t) => +t.id.slice(1))) + 1);
    let name = 'Nombre';
    for (let n = 2; s.textStyles.some((t) => t.name === name); n++) name = 'Nombre ' + n;
    textStyles = [...s.textStyles, { ...cand, id: nameTs, name }];
  }
  const first = s.layers.find((l) => l.space === 'post' && l.kind === 'fig');
  const tabs = { kind: 'fig', ...DEF_TABS[0], id: newId(s), space: 'tabs', color: first ? first.color : DEF_TABS[0].color };
  // clean() descarta las claves de la galería y completa lo del perfil con sus valores por defecto
  return clean({ ...rest, type: 'profile', textStyles, nameTs, layers: [...s.layers, tabs] });
}

export function profileToPost(s) {
  if (!isProfile(s)) return s;
  const t = s.textStyles.find((x) => x.id === s.nameTs);
  return clean({ ...s, type: 'post', nameFont: t ? t.font : 'base' });
}

// El estilo como del tipo que hace falta.
export const asType = (s, type) => (type === 'profile' ? postToProfile(s) : profileToPost(s));
