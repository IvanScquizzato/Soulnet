// Listas cerradas del modelo de estilo (ver "Modelo de estilo (v0)" en CLAUDE.md).

// [id, nombre, rol, pila CSS, tamaño cómodo en px]
export const FONTS = [
  ['inter', 'Inter', 'Neutra', "'Inter',system-ui,sans-serif", 18],
  ['fraunces', 'Fraunces', 'Editorial', "'Fraunces',Georgia,serif", 20],
  ['dmserif', 'DM Serif Display', 'Elegante', "'DM Serif Display',Georgia,serif", 21],
  ['spacemono', 'Space Mono', 'Código', "'Space Mono',ui-monospace,monospace", 16],
  ['vt323', 'VT323', 'Terminal', "'VT323',ui-monospace,monospace", 24],
  ['elite', 'Special Elite', 'Máquina', "'Special Elite',Courier,monospace", 18],
  ['caveat', 'Caveat', 'A mano', "'Caveat',cursive", 27],
  ['pacifico', 'Pacifico', 'Retro', "'Pacifico',cursive", 20],
  ['archivo', 'Archivo Black', 'Pesada', "'Archivo Black',Impact,sans-serif", 21],
  ['bungee', 'Bungee', 'Cartel', "'Bungee',Impact,sans-serif", 20],
  ['pixel', 'Press Start 2P', 'Pixel', "'Press Start 2P',ui-monospace,monospace", 13],
  ['comic', 'Comic Neue', 'Cómic', "'Comic Neue',sans-serif", 19],
  ['unbounded', 'Unbounded', 'Redonda', "'Unbounded',sans-serif", 18],
];
export const FMAP = Object.fromEntries(FONTS.map((f) => [f[0], f]));
// Las que agregan los usuarios van por su id (el que les da el servidor). Se aceptan por su forma: si existen lo valida el
// servidor al guardar. Su familia CSS sale del id, así el renderer no depende de que ya se haya cargado el catálogo.
export const USER_FONT = /^c[a-z0-9]{20,39}$/;
export const isFont = (id) => typeof id === 'string' && (Object.hasOwn(FMAP, id) || USER_FONT.test(id));
export const fontFamily = (id) => 'f-' + id;
export const fontStack = (id) => (Object.hasOwn(FMAP, id) ? FMAP[id][3] : USER_FONT.test(id) ? `'${fontFamily(id)}',system-ui,sans-serif` : FMAP.inter[3]);
// el tamaño cómodo, en px (de las agregadas no se sabe: el de Inter)
export const fontSize = (id) => (Object.hasOwn(FMAP, id) ? FMAP[id] : FMAP.inter)[4];

export const TEX = [
  ['dots', 'Puntos'], ['grid', 'Cuadrícula'], ['stripes', 'Rayas'], ['checker', 'Cuadros'],
  ['lines', 'Renglones'], ['scan', 'Escaneo'], ['grain', 'Grano'],
];
export const TEXK = TEX.map((t) => t[0]);

export const FX = [
  ['none', 'Ninguno'], ['soft', 'Sombra'], ['hard', 'Dura'], ['glow', 'Brillo'], ['outline', 'Contorno'], ['3d', '3D'],
];

export const SWATCHES = [
  '#ffffff', '#f3ead9', '#fff9c4', '#ffe1d6', '#ffb3e6', '#ece6ff', '#dff7ec', '#c6ebfc', '#ffe600', '#ff9f1c', '#ff5a36',
  '#ff38d1', '#6b47ff', '#3a55e8', '#12a46f', '#3dff8f', '#2ef2ff', '#1f3328', '#1d1a52', '#5a1a0f', '#1b1d1c', '#000000',
];

export const MAX_LEN = 600; // caracteres del texto del post
export const MAX_BIO = 300; // caracteres de la bio de un perfil
export const MAX_NAME = 50; // caracteres del nombre visible
export const MAX_FIELD = 200; // caracteres de un campo de texto
export const STYLE_VERSION = 3;

// Ubicaciones de los elementos, en orden de pintado.
export const SPACES = ['feed', 'around', 'post'];
// En un estilo de perfil (docs/editor-de-perfil.md), `post` es "Dentro de la tarjeta" y se suma `tabs`, "Dentro de las
// pestañas". Va en una lista aparte: el vector estético (vector.js) cuenta solo las de los posts.
export const PROFILE_SPACES = [...SPACES, 'tabs'];
export const TYPES = ['post', 'profile'];
export const spacesOf = (s) => (s.type === 'profile' ? PROFILE_SPACES : SPACES);
export const KINDS = ['fig', 'tex', 'text', 'image', 'group'];

// Formas: todas llenan la caja de ancho × alto del elemento (se estiran con ella).
export const SHAPES = [
  ['rect', 'Rectángulo'], ['circle', 'Círculo'], ['tri', 'Triángulo'], ['diamond', 'Rombo'],
  ['pent', 'Pentágono'], ['hex', 'Hexágono'], ['star', 'Estrella'], ['heart', 'Corazón'],
];
export const SHAPEK = SHAPES.map((s) => s[0]);

// Elementos dentro de otros: hasta 3 niveles.
export const MAX_DEPTH = 3;
export const ELEM_ID = /^e\d{1,6}$/;

// Herencia de grupo: qué propiedades puede tomar cada tipo del grupo más cercano que lo contiene.
export const INHP = ['color', 'shape', 'soft', 'ts'];
export const INHK = {
  fig: ['color', 'shape', 'soft'], tex: ['color', 'shape', 'soft'], image: ['shape', 'soft'], text: ['ts'], group: ['color', 'shape', 'soft', 'ts'],
};

// Animaciones: qué cambia (efecto sobre una propiedad) y en función de qué (tiempo, scroll o los dos).
// [id, nombre, propiedad]
export const AFX = [
  ['float', 'Flotar', 'pos'], ['sway', 'Vaivén', 'pos'], ['orbit', 'Órbita', 'pos'],
  ['pulse', 'Latir', 'size'], ['stretch', 'Estirar', 'size'],
  ['rock', 'Balanceo', 'rot'], ['spin', 'Girar', 'rot'],
  ['blink', 'Parpadear', 'op'],
  ['rainbow', 'Arcoíris', 'color'],
];
export const AFXK = AFX.map((a) => a[0]);
export const AFXN = Object.fromEntries(AFX.map((a) => [a[0], a[1]]));
export const APROP = [['pos', 'Posición'], ['size', 'Tamaño'], ['rot', 'Giro'], ['op', 'Opacidad'], ['color', 'Color']];
export const ABY = [['time', 'Tiempo'], ['scroll', 'Scroll'], ['both', 'Tiempo y scroll']];
export const ABYK = ABY.map((b) => b[0]);
export const NOAMT = new Set(['spin', 'rainbow']); // sin intensidad
export const MAX_ANIMS = 4;
export const ANIMDEF = { fx: 'float', by: 'time', amt: 0.5, per: 3, cyc: 0.5 };

// Galería: fotos y videos adjuntos (contenido del post, aparte del estilo). El estilo guarda solo cómo se ve.
export const GAL_MAX = 16;
export const MEDIA_ID = /^m\d{1,6}$/;
export const GAL_RATIOS = [['orig', 'Original'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:4', '3:4'], ['2:3', '2:3'], ['9:16', '9:16'], ['3:2', '3:2'], ['16:9', '16:9']];
export const GAL_RATIO = { '1:1': 1, '4:5': 0.8, '3:4': 0.75, '2:3': 2 / 3, '9:16': 9 / 16, '3:2': 1.5, '16:9': 16 / 9 };
export const GAL_VIDEO_MAX_S = 60;
export const GAL_VIDEO_MAX_BYTES = 100e6;

// Perfil (docs/editor-de-perfil.md): disposición de la tarjeta, botón Seguir e indicador de la pestaña elegida.
export const LAYOUTS = [['side', 'Al costado'], ['center', 'Centrada'], ['big', 'Avatar grande']];
export const FOLLOW_SHAPES = [['pill', 'Pastilla'], ['rect', 'Rectángulo'], ['outline', 'Contorno']];
export const TAB_MARKS = [['fill', 'Relleno'], ['underline', 'Subrayado'], ['outline', 'Contorno'], ['none', 'Solo color']];
// la barra de pestañas tiene un alto fijo: 4 px de margen y botones de 44
export const TABS_H = 52;

// (las tipografías, además, pueden ser una agregada por un usuario: ver FONT_KEYS)
export const ENUM = {
  font: FONTS.map((f) => f[0]),
  align: ['left', 'center', 'right'],
  textFx: FX.map((f) => f[0]),
  borderStyle: ['solid', 'dashed', 'dotted', 'double'],
  borderLayer: ['under', 'over', 'top'],
  shadow: ['none', 'soft', 'hard', 'glow'],
  galShape: SHAPEK,
  galRatio: GAL_RATIOS.map((r) => r[0]),
  galFit: ['cover', 'contain'],
  galDots: ['dots', 'count', 'none'],
  layout: LAYOUTS.map((l) => l[0]),
  avShape: SHAPEK,
  followShape: FOLLOW_SHAPES.map((f) => f[0]),
  tabMark: TAB_MARKS.map((m) => m[0]),
  tabBorderStyle: ['solid', 'dashed', 'dotted', 'double'],
  tabBorderLayer: ['under', 'over', 'top'],
  tabShadow: ['none', 'soft', 'hard', 'glow'],
};
// Las tipografías de un estilo y lo que pueden valer además de una fuente (los estilos de texto tienen la suya, o 'base').
export const FONT_KEYS = { font: [], nameFont: ['base'], tabFont: ['app', 'base'] };
export const RANGE = {
  size: [12, 40], tracking: [-0.05, 0.3], leading: [1, 2.2], border: [0, 8], radius: [0, 40], pad: [12, 48], tilt: [-4, 4], galRadius: [0, 40],
  avSize: [40, 120], avRing: [0, 6], tabGap: [0, 32], tabMarkRadius: [0, 22], tabBorder: [0, 8], tabRadius: [0, 26], tabTilt: [-4, 4],
};
// Colores del perfil que, además de un hex, pueden seguir a otro color del estilo o elegirse solos.
export const COLOR_REF = {
  avRingColor: ['accent'], followColor: ['accent'], followText: ['auto'], tabMarkColor: ['accent', 'text'], tabOn: ['auto'], tabOff: ['text'],
};

export const HEX = /^#[0-9a-f]{6}$/i;
export const TS_ID = /^t\d{1,6}$/;
export const RUN_STYLE = /^(base|t\d{1,6})$/;
// la fuente propia de un fragmento (`f`): el id de una fuente del catálogo (las 13 familias u otra agregada por un usuario)
export const FONT_REF = /^[A-Za-z0-9_-]{1,40}$/;
export const ASSET_ID = /^a\d{1,6}$/;
export const IMGURL = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
export const MAX_IMG = 4e6;

export const clamp = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
