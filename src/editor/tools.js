// Pestañas del panel inferior y sus subherramientas. Cada subherramienta muestra un solo control a la vez
// (a veces con un control secundario o una ayuda). `ts`: edita el estilo de texto elegido; `bl`: el elemento elegido.

const px = (v) => v + 'px';
const deg = (v) => v + '°';
const pct = (v) => Math.round(v * 100) + '%';
const em = (v) => v.toFixed(2) + ' em';
const hasBorder = (s) => s.border > 0;

const ALIGN = [['left', 'Izquierda'], ['center', 'Centro'], ['right', 'Derecha']];
const SHAPE = [['rect', 'Rectángulo'], ['circle', 'Círculo']];
const sizeRanges = [
  { t: 'range', bl: 1, k: 'w', label: 'Ancho', min: 0.05, max: 2, step: 0.01, f: pct },
  { t: 'range', bl: 1, k: 'h', label: 'Alto', min: 0.05, max: 2, step: 0.01, f: pct },
];
const shapeCtl = [{ t: 'seg', bl: 1, k: 'shape', o: SHAPE }, ...sizeRanges];
const trans = (hint) => [
  { t: 'range', bl: 1, k: 'soft', label: 'Distancia de transición', min: 0, max: 1, step: 0.01, f: pct },
  { t: 'hint', text: hint },
];
const space = ['ubic', 'Ubicación', [{ t: 'space' }]];
const order = ['orden', 'Orden', [{ t: 'layerops' }]];

export const TOOLS = [
  {
    id: 'estilos', name: 'Estilos',
    lists: {
      main: [
        ['completos', 'Estilos completos', [{ t: 'presets' }]],
        ['paletas', 'Solo colores', [{ t: 'palettes' }]],
      ],
    },
  },
  {
    id: 'texto', name: 'Texto',
    lists: {
      // Base
      base: [
        ['tipo', 'Tipografía', [{ t: 'fonts' }]],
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
    id: 'elementos', name: 'Elementos',
    lists: {
      color: [
        space,
        ['color', 'Color', [
          { t: 'swatch', bl: 1, targets: [['color', 'Color']], hint: 'Para mover un color, arrastrá su punto.' },
          { t: 'hint', text: 'Está en el fondo: ocupa la pantalla mientras tu post está al centro y, al deslizar, se transforma en el del post siguiente.', when: (s, x) => x.layer.space === 'feed' },
        ]],
        ['forma', 'Forma', shapeCtl],
        ['trans', 'Transición', trans('Cuánto tarda en fundirse con lo que tiene detrás, en proporción al post (o a la pantalla, si está en el fondo).')],
        order,
      ],
      tex: [
        space,
        ['patron', 'Patrón', [{ t: 'tex' }]],
        ['tcolor', 'Color', [{ t: 'swatch', bl: 1, targets: [['color', 'Color']] }]],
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
        ['testilo', 'Estilo', [{ t: 'elts' }, { t: 'seg', bl: 1, k: 'align', o: ALIGN }]],
        ['caja', 'Caja', sizeRanges],
        order,
      ],
      image: [
        space,
        ['img', 'Imagen', [{ t: 'elimg' }, { t: 'seg', bl: 1, k: 'fit', o: [['cover', 'Cubrir'], ['contain', 'Contener']] }]],
        ['forma', 'Forma', shapeCtl],
        ['trans', 'Transición', trans('Cuánto tarda la imagen en desvanecerse hacia afuera de su forma.')],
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
];

export const T_ESTILOS = 0;
export const T_TEXTO = 1;
export const T_ELEMENTOS = 2;
export const T_MARCO = 3;

export const KNAME = { color: 'Color', tex: 'Textura', text: 'Texto', image: 'Imagen' };
export const SPACE_LABEL = { feed: 'Fondo', around: 'Alrededor', post: 'Post' };
export const SPACE_HINT = {
  feed: 'Fijo en la pantalla, detrás de todo. Al deslizar, se transforma en el fondo del post siguiente.',
  around: 'Sigue al post al deslizar y puede salir de sus bordes. Va detrás del post: se ve lo que asoma.',
  front: 'Sigue al post al deslizar y puede salir de sus bordes. Va delante del post: tapa lo que tenga debajo, texto incluido.',
  post: 'Dentro del post, recortado por sus bordes.',
};
