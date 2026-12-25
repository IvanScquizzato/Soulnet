import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Para probar en Node lo que no toca Skia: los módulos nativos se reemplazan por objetos vacíos y lo que no tiene
// extensión se busca con .js
export async function resolve(s, c, next) {
  if (/^(@shopify|react-native)/.test(s)) return { url: 'stub:' + s, shortCircuit: true };
  try { return await next(s, c); } catch (e) { if (s.startsWith('.')) return next(s + '.js', c); throw e; }
}
export async function load(u, c, next) {
  if (u.endsWith('.json')) return { format: 'module', shortCircuit: true, source: 'export default ' + readFileSync(fileURLToPath(u), 'utf8') };
  if (!u.startsWith('stub:')) return next(u, { ...c, format: u.includes('/src/') ? 'module' : c.format });
  const names = ['Skia', 'AlphaType', 'ColorType', 'BlendMode', 'PaintStyle', 'TileMode', 'ClipOp', 'BlurStyle', 'ImageFormat', 'VertexMode', 'FilterMode', 'MipmapMode', 'TextAlign', 'TextDirection', 'PlaceholderAlignment', 'TextBaseline', 'FillType', 'StrokeCap', 'StrokeJoin', 'ColorChannel', 'PathOp', 'createWorkletRuntime', 'runOnRuntimeAsync', 'runOnRuntime', 'scheduleOnRN', 'scheduleOnUI', 'Platform', 'PixelRatio', 'makeMutable', 'FontWeight', 'FontSlant'];
  return { format: 'module', shortCircuit: true, source: 'const P=()=>new Proxy(function(){}, { get:(t,k)=>k===Symbol.toPrimitive?()=>0:P(), apply:()=>P(), construct:()=>P() });export default P();' + names.map((n) => `export const ${n}=P();`).join('') };
}
