// Para correr en la PC lo que usa Skia (la preparación de los posts en JavaScript), con CanvasKit en lugar del Skia del celular:
//   node --import ./tools/skia-pc.mjs <archivo>
import { createRequire, register } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.CanvasKit = await require('canvaskit-wasm/bin/full/canvaskit.js')();
register('./skia-pc-hooks.mjs', import.meta.url);
