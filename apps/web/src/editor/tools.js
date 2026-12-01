// Pestañas del panel inferior y sus subherramientas. Cada subherramienta muestra un solo control a la vez
// (a veces con un control secundario o una ayuda).
// `ts`: edita el estilo de texto elegido; `bl`: el elemento elegido; `an`: la animación elegida.
// `ih`: la propiedad se puede tomar "Del grupo" (si el elemento está dentro de un grupo).
import { ABY, NOAMT } from '@soulnet/model/constants';

const px = (v) => v + 'px';
const deg = (v) => v + '°';
const pct = (v) => Math.round(v * 100) + '%';
const em = (v) => v.toFixed(2) + ' em';
const hasBorder = (s) => s.border > 0;

const ALIGN = [['left', 'Izquierda'], ['center', 'Centro'], ['right', 'Derecha']];
const sizeRanges = [
  { t: 'range', bl: 1, k: 'w', label: 'Ancho', min: 0.05, max: 2, step: 0.01, f: pct },
  { t: 'range', bl: 1, k: 'h', label: 'Alto', min: 0.05, max: 2, step: 0.01, f: pct },
];
// mantener la forma: el alto sigue al ancho, así el elemento no se estira si el post se alarga
const keepCtl = { t: 'keep' };
const shapeCtl = [{ t: 'shapes', ih: 'shape' }, ...sizeRanges, keepCtl];
const trans = (hint) => [
  { t: 'range', bl: 1, ih: 'soft', k: 'soft', label: 'Distancia de transición', min: 0, max: 1, step: 0.01, f: pct },
  { t: 'hint', text: hint },
];
const space = ['ubic', 'Ubicación', [{ t: 'space' }]];
const order = ['orden', 'Orden', [{ t: 'layerops' }]];
const inFeed = (s, x) => x.layer.space === 'feed';

const curAnim = (x) => x.anim;
const hasAnim = (s, x) => !!curAnim(x);

export const TOOLS = [
  {
    id: 'estilos', name: 'Estilos',
    lists: {
      main: [
        ['completos', 'Estilos completos', [{ t: 'presets' }]],
        ['paletas', 'Solo colores', [{ t: 'palettes' }]],
        ['azar', 'Sorpréndeme', [{ t: 'azar' }]],
      ],
      // con tus estilos a mano: Mis estilos va primera (elegir el estilo y la versión que se modifica)
      mine: [
        ['mis', 'Mis estilos', [{ t: 'mystyles' }]],
        ['completos', 'Estilos completos', [{ t: 'presets' }]],
        ['paletas', 'Solo colores', [{ t: 'palettes' }]],
        ['azar', 'Sorpréndeme', [{ t: 'azar' }]],
      ],
    },
  },
  {
    id: 'texto', name: 'Texto',
    lists: {
      // Base
      base: [
        ['tipo', 'Tipografía', [{ t: 'fonts' }]],
        ['tnombre', 'Tipografía del nombre', [{ t: 'fonts', nm: 1 }, { t: 'hint', text: 'La del nombre visible en el encabezado de tu post. Su color es el de acento.' }]],
        ['tam', 'Tamaño', [{ t: 'range', k: 'size', label: 'Tamaño de letra', min: 12, max: 40, step: 1, f: px }]],
        ['color', 'Color', [{ t: 'swatch', targets: [['text', 'Texto'], ['accent', 'Acento']], hint: 'El acento tiñe tu nombre, el avatar y los efectos.' }]],
        ['estilo', 'Estilo', [{ t: 'toggles', items: [['bold', 'Negrita'], ['italic', 'Itálica'], ['upper', 'Mayúsculas']] }, { t: 'seg', k: 'align', o: ALIGN }]],
        ['efecto', 'Efecto', [{ t: 'fx' }]],
        ['ajuste', 'Ajuste fino', [
          { t: 'range', k: 'leading', label: 'Interlineado', min: 1, max: 2.2, step: 0.05, f: (v) => v.toFixed(2) },
          { t: 'range', k: 'tracking', label: 'Espacio entre letras', min: -0.05, max: 0.3, step: 0.01, f: em },
        ]],
      ],
      // estilo de texto extra
      extra: [
        ['tipo', 'Tipografía', [{ t: 'fonts', ts: 1 }]],
        ['tam', 'Tamaño', [{ t: 'range', ts: 1, k: 'scale', label: 'Tamaño respecto del texto Base', min: 0.6, max: 2.5, step: 0.05, f: (v) => v.toFixed(2) + '×' }]],
        ['color', 'Color', [{ t: 'swatch', ts: 1, targets: [['color', 'Color']] }]],
        ['estilo', 'Estilo', [{ t: 'toggles', ts: 1, items: [['bold', 'Negrita'], ['italic', 'Itálica'], ['upper', 'Mayúsculas']] }]],
        ['efecto', 'Efecto', [{ t: 'fx', ts: 1 }]],
        ['ajuste', 'Ajuste fino', [{ t: 'range', ts: 1, k: 'tracking', label: 'Espacio entre letras', min: -0.05, max: 0.3, step: 0.01, f: em }]],
        ['nombre', 'Nombre', [{ t: 'tsname' }]],
      ],
    },
  },
  {
    // Galería: fotos y videos adjuntos (contenido del post). Sin galería, solo el botón para crearla.
    id: 'galeria', name: 'Galería',
    lists: {
      main: [
        ['cont', 'Contenido', [{ t: 'galitems' }]],
        ['lugar', 'Lugar', [{ t: 'galplace' }]],
        ['prop', 'Proporción', [
          { t: 'label', text: 'Proporción' },
          { t: 'galratio' },
          { t: 'seg', k: 'galFit', o: [['cover', 'Cubrir'], ['contain', 'Contener']] },
          { t: 'hint', text: 'Todas las fotos y videos comparten la caja. Cubrir la llena y recorta; Contener los muestra enteros. Original usa la proporción del primero.' },
        ]],
        ['forma', 'Forma', [
          { t: 'galshapes' },
          { t: 'range', k: 'galRadius', label: 'Esquinas', min: 0, max: 40, step: 1, f: px, when: (s) => s.galShape === 'rect' },
          { t: 'hint', text: 'La forma recorta toda la galería.', when: (s) => s.galShape !== 'rect' },
        ]],
        ['ind', 'Indicador', [
          { t: 'seg', k: 'galDots', o: [['dots', 'Puntos'], ['count', 'Número'], ['none', 'Nada']] },
          { t: 'hint', text: 'Solo se ve si hay más de una foto o video.' },
        ]],
      ],
      empty: [['nueva', 'Galería', [{ t: 'galempty' }]]],
    },
  },
  {
    id: 'elementos', name: 'Elementos',
    lists: {
      fig: [
        space,
        ['color', 'Color', [
          { t: 'swatch', bl: 1, ih: 'color', targets: [['color', 'Color']], hint: 'Para mover una figura, arrastrá su punto.' },
          { t: 'hint', text: 'Está en el fondo: ocupa la pantalla mientras tu post está al centro y, al deslizar, se transforma en el del post siguiente.', when: inFeed },
        ]],
        ['forma', 'Forma', shapeCtl],
        ['trans', 'Transición', trans('Cuánto tarda en fundirse con lo que tiene detrás, en proporción al post (o a la pantalla, si está en el fondo).')],
        order,
      ],
      tex: [
        space,
        ['patron', 'Patrón', [{ t: 'tex' }]],
        ['tcolor', 'Color', [{ t: 'swatch', bl: 1, ih: 'color', targets: [['color', 'Color']] }]],
        ['intens', 'Intensidad', [
          { t: 'range', bl: 1, k: 'alpha', label: 'Intensidad', min: 0.02, max: 0.8, step: 0.01, f: pct },
          { t: 'range', bl: 1, k: 'scale', label: 'Escala', min: 6, max: 60, step: 1, f: px, when: (s, x) => x.layer.tex !== 'grain' },
        ]],
        ['forma', 'Forma', shapeCtl],
        ['trans', 'Transición', trans('Cuánto tarda la textura en desvanecerse hacia afuera de su forma.')],
        order,
      ],
      text: [
        space,
        ['cont', 'Texto', [{ t: 'eltext' }]],
        ['testilo', 'Estilo', [{ t: 'elts', ih: 'ts' }, { t: 'seg', bl: 1, k: 'align', o: ALIGN }]],
        ['caja', 'Caja', [...sizeRanges, keepCtl]],
        order,
      ],
      image: [
        space,
        ['img', 'Imagen', [{ t: 'elimg' }, { t: 'seg', bl: 1, k: 'fit', o: [['cover', 'Cubrir'], ['contain', 'Contener']] }]],
        ['forma', 'Forma', shapeCtl],
        ['trans', 'Transición', trans('Cuánto tarda la imagen en desvanecerse hacia afuera de su forma.')],
        order,
      ],
      // grupo: sus propiedades las toman los elementos de adentro que las tienen en "Del grupo"
      group: [
        space,
        ['gcolor', 'Color', [{ t: 'swatch', bl: 1, ih: 'color', targets: [['color', 'Color']] }, { t: 'hint', text: 'La toman las figuras y texturas del grupo que tienen el color "Del grupo".' }]],
        ['gforma', 'Forma', [{ t: 'shapes', ih: 'shape' }, { t: 'hint', text: 'La toman las figuras, texturas e imágenes del grupo que tienen la forma "Del grupo". El grupo en sí no recorta.' }]],
        ['gtrans', 'Transición', [{ t: 'range', bl: 1, ih: 'soft', k: 'soft', label: 'Distancia de transición', min: 0, max: 1, step: 0.01, f: pct }, { t: 'hint', text: 'La toman los elementos del grupo que tienen la transición "Del grupo".' }]],
        ['gtexto', 'Estilo de texto', [{ t: 'elts', ih: 'ts' }, { t: 'hint', text: 'Lo toman los campos de texto del grupo que tienen el estilo "Del grupo".' }]],
        ['caja', 'Caja', [...sizeRanges, keepCtl, { t: 'hint', text: 'Lo de adentro se mueve y se escala con la caja del grupo.' }]],
        order,
      ],
    },
  },
  {
    id: 'marco', name: 'Marco',
    lists: {
      main: [
        ['esq', 'Esquinas', [{ t: 'range', k: 'radius', label: 'Redondeo de esquinas', min: 0, max: 40, step: 1, f: px }]],
        ['borde', 'Capa', [
          { t: 'range', k: 'border', label: 'Grosor de la capa', min: 0, max: 8, step: 0.5, f: px },
          { t: 'seg', k: 'borderStyle', o: [['solid', 'Sólido'], ['dashed', 'Guiones'], ['dotted', 'Puntos'], ['double', 'Doble']], when: hasBorder },
          { t: 'seg', k: 'borderLayer', o: [['under', 'Debajo'], ['over', 'Encima'], ['top', 'Encima de todo']], when: hasBorder },
          { t: 'hint', text: 'Debajo: los elementos del post la tapan. Encima: va sobre los elementos del post. Encima de todo: también sobre los de alrededor que van delante.', when: hasBorder },
        ]],
        ['bcolor', 'Color de la capa', [
          { t: 'swatch', targets: [['borderColor', 'Capa']], when: hasBorder },
          { t: 'empty', text: 'Primero dale grosor a la capa.', when: (s) => !hasBorder(s) },
        ]],
        ['sombra', 'Sombra', [{ t: 'seg', k: 'shadow', o: [['none', 'Ninguna'], ['soft', 'Suave'], ['hard', 'Dura'], ['glow', 'Brillo']] }, { t: 'hint', text: 'La sombra dura y el brillo usan el color de acento.' }]],
        ['aire', 'Aire', [{ t: 'range', k: 'pad', label: 'Aire interior', min: 12, max: 48, step: 1, f: px }]],
        ['incl', 'Inclinación', [{ t: 'range', k: 'tilt', label: 'Inclinación', min: -4, max: 4, step: 0.5, f: deg }]],
      ],
    },
  },
  {
    // Las subherramientas son las animaciones del elemento elegido (se arman en el panel); este es el control de cada una.
    id: 'anim', name: 'Animaciones',
    lists: {
      main: [
        ['anim', 'Animación', [
          { t: 'animfixed', when: (s, x) => x.animSel === 'fixed' },
          { t: 'empty', text: 'Este elemento no tiene animaciones. Tocá "+ Animación" para agregarle una.', when: (s, x) => x.animSel === null },
          { t: 'animfx', when: hasAnim },
          { t: 'label', text: 'En función de', when: hasAnim },
          { t: 'seg', an: 1, k: 'by', o: ABY, when: hasAnim },
          { t: 'animranges', when: hasAnim },
          { t: 'animdel', when: hasAnim },
        ]],
      ],
    },
  },
];

export const T_ESTILOS = 0;
export const T_TEXTO = 1;
export const T_GALERIA = 2;
export const T_ELEMENTOS = 3;
export const T_MARCO = 4;
export const T_ANIM = 5;

// los deslizadores de una animación, en una sola fila
export const ANIM_RANGES = [
  { t: 'range', an: 1, half: 1, k: 'amt', label: 'Intensidad', min: 0, max: 1, step: 0.01, f: pct, when: (a) => !NOAMT.has(a.fx) },
  { t: 'range', an: 1, half: 1, k: 'per', label: 'Duración', min: 0.5, max: 20, step: 0.5, f: (v) => (+v).toFixed(1) + ' s', when: (a) => a.by !== 'scroll' },
  { t: 'range', an: 1, half: 1, k: 'cyc', label: 'Con el scroll', min: 0.1, max: 4, step: 0.05, f: (v) => (+v).toFixed(2) + ' ciclos', when: (a) => a.by !== 'time' },
];

export const SPACE_LABEL = { feed: 'Fondo', around: 'Alrededor', post: 'Dentro' };
export const GROUP_LABEL = { feed: 'Fondo', around: 'Alrededor', post: 'Post' };
export const SPACE_HINT = {
  feed: 'Fijo en la pantalla, detrás de todo. Al deslizar, se transforma en el fondo del post siguiente.',
  around: 'Sigue al post al deslizar y puede salir de sus bordes. Va detrás del post: se ve lo que asoma.',
  front: 'Sigue al post al deslizar y puede salir de sus bordes. Va delante del post: tapa lo que tenga debajo, texto incluido.',
  post: 'Dentro del post, recortado por sus bordes.',
};
export const BYS = { time: 'tiempo', scroll: 'scroll', both: 'tiempo y scroll' };

// La animación fija de lo de Fondo y Alrededor (no se guarda: sale de la ubicación).
export function fixedAnim(l, parName) {
  if (l.space === 'feed') {
    return {
      name: 'Transformarse',
      text: (parName ? `Se transforma junto con ${parName}, que está en el fondo. ` : '') + 'Al pasar al siguiente post, se transforma en el elemento del mismo número del fondo del post siguiente (forma, tamaño, posición y color), o se desvanece si no hay uno compatible. Va con el scroll y no se puede quitar: el fondo de cada post tiene que dar paso al del siguiente. Las animaciones que agregues se suman a esta.',
    };
  }
  if (l.space === 'around') {
    return {
      name: 'Desvanecerse',
      text: (parName ? `Se desvanece junto con ${parName}. ` : '') + 'Al pasar al siguiente post, se desvanece mientras aparece lo de alrededor del siguiente. Va con el scroll y no se puede quitar: lo de alrededor de cada post tiene que dejarle lugar al del siguiente. Las animaciones que agregues se suman a esta.',
    };
  }
  return null;
}
