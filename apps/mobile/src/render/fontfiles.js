// Las 13 familias del catálogo (docs/modelo-de-estilo.md, "Fuentes"), para Skia. Se registran con el id del modelo
// como nombre de familia: el renderer pide la familia por el id, igual que fontStack() en la web.
export const FONT_FILES = {
  archivo: [require('../../assets/fonts/archivo-black-400-normal.ttf')],
  bungee: [require('../../assets/fonts/bungee-400-normal.ttf')],
  caveat: [require('../../assets/fonts/caveat-400-normal.ttf'), require('../../assets/fonts/caveat-700-normal.ttf')],
  comic: [require('../../assets/fonts/comic-neue-400-italic.ttf'), require('../../assets/fonts/comic-neue-400-normal.ttf'), require('../../assets/fonts/comic-neue-700-italic.ttf'), require('../../assets/fonts/comic-neue-700-normal.ttf')],
  dmserif: [require('../../assets/fonts/dm-serif-display-400-italic.ttf'), require('../../assets/fonts/dm-serif-display-400-normal.ttf')],
  fraunces: [require('../../assets/fonts/fraunces-400-italic.ttf'), require('../../assets/fonts/fraunces-400-normal.ttf'), require('../../assets/fonts/fraunces-700-italic.ttf'), require('../../assets/fonts/fraunces-700-normal.ttf')],
  inter: [require('../../assets/fonts/inter-400-italic.ttf'), require('../../assets/fonts/inter-400-normal.ttf'), require('../../assets/fonts/inter-700-italic.ttf'), require('../../assets/fonts/inter-700-normal.ttf')],
  pacifico: [require('../../assets/fonts/pacifico-400-normal.ttf')],
  pixel: [require('../../assets/fonts/press-start-2p-400-normal.ttf')],
  spacemono: [require('../../assets/fonts/space-mono-400-italic.ttf'), require('../../assets/fonts/space-mono-400-normal.ttf'), require('../../assets/fonts/space-mono-700-italic.ttf'), require('../../assets/fonts/space-mono-700-normal.ttf')],
  elite: [require('../../assets/fonts/special-elite-400-normal.ttf')],
  unbounded: [require('../../assets/fonts/unbounded-400-normal.ttf'), require('../../assets/fonts/unbounded-700-normal.ttf')],
  vt323: [require('../../assets/fonts/vt323-400-normal.ttf')],
};
