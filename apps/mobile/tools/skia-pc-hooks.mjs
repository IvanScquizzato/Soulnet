import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const LIB = new URL('../node_modules/@shopify/react-native-skia/lib/module/skia/', import.meta.url).href;
// (las fotos de los Ejemplos son SVG y en la web piden un navegador: acá no se dibujan)
const SKIA = `export * from '${LIB}types/index.js'; import { JsiSkApi } from '${LIB}web/JsiSkia.js'; export const Skia = JsiSkApi(globalThis.CanvasKit); Skia.SVG = { MakeFromString: () => ({ width: () => 100, height: () => 100 }) };`;
// (lo de react-native no se usa al preparar: alcanza con que se pueda importar)
const P = 'const P=()=>new Proxy(function(){}, { get:(t,k)=>k===Symbol.toPrimitive?()=>0:P(), apply:()=>P(), construct:()=>P() });';
const NAMES = ['createWorkletRuntime', 'runOnRuntimeAsync', 'runOnRuntime', 'runOnUISync', 'scheduleOnRN', 'scheduleOnUI', 'Platform', 'PixelRatio', 'makeMutable', 'Image'];
export async function resolve(s, c, next) {
  if (s === '@shopify/react-native-skia') return { url: 'skia:pc', shortCircuit: true };
  if (/^react(-native|$)/.test(s)) return { url: 'stub:' + s, shortCircuit: true };
  if (s.startsWith('.') && c.parentURL && c.parentURL.startsWith('file:')) {
    for (const x of ['', '.web.js', '.js', '/index.js']) {
      const u = new URL(s + x, c.parentURL);
      if (existsSync(u) && statSync(u).isFile()) return { url: u.href, shortCircuit: true };
    }
  }
  return next(s, c);
}
export async function load(u, c, next) {
  if (u === 'skia:pc') return { format: 'module', shortCircuit: true, source: SKIA };
  if (u.startsWith('stub:')) return { format: 'module', shortCircuit: true, source: `${P}export default P();${NAMES.map((n) => `export const ${n}=P();`).join('')}` };
  if (u.endsWith('.json')) return { format: 'module', shortCircuit: true, source: 'export default ' + readFileSync(fileURLToPath(u), 'utf8') };
  if (u.startsWith(LIB) || u.includes('/apps/mobile/src/')) return { format: 'module', shortCircuit: true, source: readFileSync(fileURLToPath(u), 'utf8') };
  return next(u, c);
}
