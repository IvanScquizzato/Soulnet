// Pestañas del panel inferior y sus subherramientas. Cada subherramienta muestra un solo control a la vez
// (a veces con un control secundario o una ayuda).
// `ts`: edita el estilo de texto elegido; `bl`: el elemento elegido; `an`: la animación elegida.
// El editor de perfil (docs/editor-de-perfil.md) tiene las mismas, menos Galería y con Tarjeta y Pestañas: build(true).
// `ih`: la propiedad se puede tomar "Del grupo" (si el elemento está dentro de un grupo).
import { ABY, FOLLOW_SHAPES, NOAMT, TAB_MARKS } from '@soulnet/model/constants';
import { bgHex, followLook, ratio, tabColors } from '@soulnet/model/color';
import { clean } from '@soulnet/model/clean';
import { PRESETS } from '@soulnet/model/presets';
import { postToProfile } from '@soulnet/model/profile';

// el estilo completo Limpio, convertido a perfil: con lo que arranca un estilo de perfil nuevo
export const cleanProfile = () => postToProfile(clean((PRESETS.find(([n]) => n === 'Limpio') || [0, null])[1]));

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

const BORDER_STYLES = [['solid', 'Sólido'], ['dashed', 'Guiones'], ['dotted', 'Puntos'], ['double', 'Doble']];
const BORDER_LAYERS = [['under', 'Debajo'], ['over', 'Encima'], ['top', 'Encima de todo']];
const SHADOWS = [['none', 'Ninguna'], ['soft', 'Suave'], ['hard', 'Dura'], ['glow', 'Brillo']];
const SHADOW_HINT = { t: 'hint', text: 'La sombra dura y el brillo usan el color de acento.' };

// solo en un perfil: la tarjeta y la barra de pestañas
const hasTabBorder = (s) => s.tabBorder > 0;
const tabBg = (s) => bgHex(s, 0.375, 0.5, 'tabs');
const CARD_TOOL = {
  id: 'tarjeta', name: 'Tarjeta',
  lists: {
    main: [
      ['disp', 'Disposición', [{ t: 'layouts' }]],
      ['avatar', 'Avatar', [
        { t: 'avphoto' },
        { t: 'keyshapes', k: 'avShape' },
        { t: 'range', k: 'avSize', label: 'Tamaño', min: 40, max: 120, step: 1, f: px },
        { t: 'range', k: 'avRing', label: 'Anillo', min: 0, max: 6, step: 0.5, f: px },
        { t: 'refswatch', targets: [['avRingColor', 'Color del anillo', [['accent', 'Acento']]]], when: (s) => s.avRing > 0 },
      ]],
      ['boton', 'Botón', [
        { t: 'seg', k: 'followShape', o: FOLLOW_SHAPES },
        {
          t: 'refswatch', targets: [['followColor', 'Color', [['accent', 'Acento']]], ['followText', 'Texto', [['auto', 'Automático']]]],
          ct: (s) => { const f = followLook(s); return f.outline ? ratio(f.color, bgHex(s, 0.85, 0.2)) : ratio(f.text, f.color); },
        },
        { t: 'hint', text: 'En Contorno, el texto va del mismo color que el borde.', when: (s) => s.followShape === 'outline' },
      ]],
    ],
  },
};
const TABS_TOOL = {
  id: 'pestanas', name: 'Pestañas',
  lists: {
    main: [
      ['rotulos', 'Rótulos', [
        { t: 'fonts', tab: 1 },
        { t: 'toggles', items: [['tabBold', 'Negrita'], ['tabUpper', 'Mayúsculas']] },
        { t: 'hint', text: 'Los rótulos no cambian: son la navegación del perfil.' },
      ]],
      ['indicador', 'Indicador', [
        { t: 'seg', k: 'tabMark', o: TAB_MARKS },
        { t: 'range', k: 'tabMarkRadius', label: 'Esquinas', min: 0, max: 22, step: 1, f: px, when: (s) => s.tabMark === 'fill' || s.tabMark === 'outline' },
        { t: 'hint', text: 'Tocá un rótulo en tu perfil para ver cómo se mueve.' },
      ]],
      ['colores', 'Colores', [
        {
          t: 'refswatch',
          targets: [['tabMarkColor', 'Indicador', [['accent', 'Acento'], ['text', 'Como el texto']]], ['tabOn', 'Elegido', [['auto', 'Automático']]], ['tabOff', 'Los demás', [['text', 'Como el texto']]]],
          ct: (s) => { const c = tabColors(s); return ratio(c.on, s.tabMark === 'fill' ? c.mark : tabBg(s)); },
        },
      ]],
      ['tmarco', 'Marco', [{
        t: 'parts', items: [
          ['capa', 'Capa', [
            { t: 'range', k: 'tabBorder', label: 'Grosor de la capa', min: 0, max: 8, step: 0.5, f: px },
            { t: 'seg', k: 'tabBorderStyle', o: BORDER_STYLES, when: hasTabBorder },
            { t: 'seg', k: 'tabBorderLayer', o: BORDER_LAYERS, when: hasTabBorder },
          ]],
          ['color', 'Color', [
            { t: 'refswatch', targets: [['tabBorderColor', 'Color de la capa', []]], when: hasTabBorder },
            { t: 'empty', text: 'Primero dale grosor a la capa.', when: (s) => !hasTabBorder(s) },
          ]],
          ['esq', 'Esquinas', [{ t: 'range', k: 'tabRadius', label: 'Redondeo de esquinas', min: 0, max: 26, step: 1, f: px }]],
          ['sombra', 'Sombra', [{ t: 'seg', k: 'tabShadow', o: SHADOWS }, SHADOW_HINT]],
          ['incl', 'Inclinación', [{ t: 'range', k: 'tabTilt', label: 'Inclinación', min: -4, max: 4, step: 0.5, f: deg }]],
        ],
      }]],
      ['sep', 'Separación', [
        { t: 'range', k: 'tabGap', label: 'Separación de la tarjeta', min: 0, max: 32, step: 1, f: px },
        { t: 'hint', text: 'Con 0, la barra queda pegada a la tarjeta.' },
      ]],
    ],
  },
};

const build = (pr) => [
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
        pr
          ? ['tnombre', 'Estilo del nombre', [{ t: 'namets' }, { t: 'hint', text: 'Tocá la bio o el nombre en tu perfil para escribir.' }]]
          : ['tnombre', 'Tipografía del nombre', [{ t: 'fonts', nm: 1 }, { t: 'hint', text: 'La del nombre visible en el encabezado de tu post. Su color es el de acento.' }]],
        ['tam', 'Tamaño', [{ t: 'range', k: 'size', label: 'Tamaño de letra', min: 12, max: 40, step: 1, f: px }]],
        ['color', 'Color', [{ t: 'swatch', targets: [['text', 'Texto'], ['accent', 'Acento']], hint: pr ? 'El acento tiñe el avatar, el botón, el indicador de las pestañas y los efectos.' : 'El acento tiñe tu nombre, el avatar y los efectos.' }]],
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
  ...(pr ? [CARD_TOOL, TABS_TOOL] : [{
    // Galería: fotos y videos adjuntos (contenido del post). Sin galería, solo el botón para crearla.
    id: 'galeria', name: 'Galería',
    lists: {
      main: [
        ['cont', 'Contenido', [{ t: 'galitems' }]],
        ['lugar', 'Lugar', [{ t: 'galplace' }]],
        ['prop', 'Proporción', [
          { t: 'label', ph: 1, text: 'Proporción' },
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
  }]),
  {
    id: 'elementos', name: 'Elementos',
    lists: {
      fig: [
        space,
        ['color', 'Color', [
          { t: 'swatch', bl: 1, ih: 'color', targets: [['color', 'Color']], hint: 'Para mover una figura, arrastrá su punto.' },
          { t: 'hint', text: pr ? 'Está en el fondo: ocupa la pantalla arriba de todo de tu perfil y, al deslizar, se transforma en el del primer post.' : 'Está en el fondo: ocupa la pantalla mientras tu post está al centro y, al deslizar, se transforma en el del post siguiente.', when: inFeed },
        ]],
        ['forma', 'Forma', shapeCtl],
        ['trans', 'Transición', trans('Cuánto tarda en fundirse con lo que tiene detrás, en proporción ' + (pr ? 'a la tarjeta o a las pestañas' : 'al post') + ' (o a la pantalla, si está en el fondo).')],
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
          { t: 'seg', k: 'borderStyle', o: BORDER_STYLES, when: hasBorder },
          { t: 'seg', k: 'borderLayer', o: BORDER_LAYERS, when: hasBorder },
          { t: 'hint', text: `Debajo: los elementos ${pr ? 'de la tarjeta' : 'del post'} la tapan. Encima: va sobre los elementos ${pr ? 'de la tarjeta' : 'del post'}. Encima de todo: también sobre los de alrededor que van delante.`, when: hasBorder },
        ]],
        ['bcolor', 'Color de la capa', [
          { t: 'swatch', targets: [['borderColor', 'Capa']], when: hasBorder },
          { t: 'empty', text: 'Primero dale grosor a la capa.', when: (s) => !hasBorder(s) },
        ]],
        ['sombra', 'Sombra', [{ t: 'seg', k: 'shadow', o: SHADOWS }, SHADOW_HINT]],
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

export const TOOLS = build(false);
export const PROFILE_TOOLS = build(true);

export const T_ESTILOS = 'estilos';
export const T_TEXTO = 'texto';
export const T_GALERIA = 'galeria';
export const T_TARJETA = 'tarjeta';
export const T_PESTANAS = 'pestanas';
export const T_ELEMENTOS = 'elementos';
export const T_MARCO = 'marco';
export const T_ANIM = 'anim';

// los deslizadores de una animación, en una sola fila
export const ANIM_RANGES = [
  { t: 'range', an: 1, half: 1, k: 'amt', label: 'Intensidad', min: 0, max: 1, step: 0.01, f: pct, when: (a) => !NOAMT.has(a.fx) },
  { t: 'range', an: 1, half: 1, k: 'per', label: 'Duración', min: 0.5, max: 20, step: 0.5, f: (v) => (+v).toFixed(1) + ' s', when: (a) => a.by !== 'scroll' },
  { t: 'range', an: 1, half: 1, k: 'cyc', label: 'Con el scroll', min: 0.1, max: 4, step: 0.05, f: (v) => (+v).toFixed(2) + ' ciclos', when: (a) => a.by !== 'time' },
];

export const SPACE_LABEL = { feed: 'Fondo', around: 'Alrededor', post: 'Dentro' };
// los rótulos de la fila de elementos, según el tipo del estilo
export const groupLabel = (s, space) => ({ feed: 'Fondo', around: 'Alrededor', post: s.type === 'profile' ? 'Tarjeta' : 'Post', tabs: 'Pestañas' })[space];
export const spaceHint = (s) => (s.type === 'profile' ? {
  feed: 'Fijo en la pantalla, detrás de todo. Al deslizar, se transforma en el fondo del primer post.',
  around: 'Sigue a la tarjeta al deslizar y puede salir de sus bordes. Va detrás de la tarjeta y de las pestañas: se ve lo que asoma.',
  front: 'Sigue a la tarjeta al deslizar y puede salir de sus bordes. Va delante de la tarjeta y de las pestañas: tapa lo que tenga debajo, salvo los botones.',
  post: 'Dentro de la tarjeta, recortado por sus bordes.',
  tabs: 'Dentro de las pestañas, recortado por sus bordes.',
} : SPACE_HINT);
const SPACE_HINT = {
  feed: 'Fijo en la pantalla, detrás de todo. Al deslizar, se transforma en el fondo del post siguiente.',
  around: 'Sigue al post al deslizar y puede salir de sus bordes. Va detrás del post: se ve lo que asoma.',
  front: 'Sigue al post al deslizar y puede salir de sus bordes. Va delante del post: tapa lo que tenga debajo, texto incluido.',
  post: 'Dentro del post, recortado por sus bordes.',
};
export const BYS = { time: 'tiempo', scroll: 'scroll', both: 'tiempo y scroll' };

// La animación fija de lo de Fondo y Alrededor (no se guarda: sale de la ubicación).
export function fixedAnim(l, parName, profile = false) {
  if (l.space === 'feed') {
    return {
      name: 'Transformarse',
      text: (parName ? `Se transforma junto con ${parName}, que está en el fondo. ` : '') + (profile ? 'Al deslizar hasta el primer post, se transforma en el elemento del mismo número de su fondo (forma, tamaño, posición y color), o se desvanece si no hay uno compatible. Va con el scroll y no se puede quitar. Las animaciones que agregues se suman a esta.' : 'Al pasar al siguiente post, se transforma en el elemento del mismo número del fondo del post siguiente (forma, tamaño, posición y color), o se desvanece si no hay uno compatible. Va con el scroll y no se puede quitar: el fondo de cada post tiene que dar paso al del siguiente. Las animaciones que agregues se suman a esta.'),
    };
  }
  if (l.space === 'around') {
    return {
      name: 'Desvanecerse',
      text: (parName ? `Se desvanece junto con ${parName}. ` : '') + (profile ? 'Al deslizar hasta el primer post, se desvanece mientras aparece lo de alrededor de ese post. Va con el scroll y no se puede quitar. Las animaciones que agregues se suman a esta.' : 'Al pasar al siguiente post, se desvanece mientras aparece lo de alrededor del siguiente. Va con el scroll y no se puede quitar: lo de alrededor de cada post tiene que dejarle lugar al del siguiente. Las animaciones que agregues se suman a esta.'),
    };
  }
  return null;
}
