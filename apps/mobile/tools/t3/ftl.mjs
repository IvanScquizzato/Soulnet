// Sexta prueba: los fps de la pantalla según FrameTimeline, leídos de una traza de Perfetto (.pftrace) sin
// trace_processor. Lee solo los paquetes frame_timeline_event (TracePacket, campo 76) y cuenta los cuadros que
// SurfaceFlinger presentó de las capas de la app (ActualSurfaceFrameStart, con su FrameEnd).
//   node tools/t3/ftl.mjs <traza.pftrace> <pid> [surfaceview] [hz]
// Con surfaceview, solo las capas SurfaceView[…] (el hilo propio); si no, las demás capas de la app.
// Devuelve JSON: cuadros presentados, fps, cuadros perdidos (los huecos entre presentaciones, en períodos de la
// pantalla) y cuántos marcó FrameTimeline como descartados o con retraso, por capa.
import { readFileSync } from 'node:fs';

function varint(b, o) {
  let x = 0n;
  let s = 0n;
  for (;;) {
    const c = b[o.p++];
    x |= BigInt(c & 127) << s;
    if (c < 128) return x;
    s += 7n;
  }
}
// los campos de un mensaje: [número, tipo, valor] (valor: BigInt para varint y fijos, [inicio, fin] para los largos)
export function* fields(b, start, end) {
  const o = { p: start };
  while (o.p < end) {
    const key = Number(varint(b, o));
    const f = key >>> 3;
    const w = key & 7;
    if (w === 0) yield [f, w, varint(b, o)];
    else if (w === 1) { yield [f, w, b.readBigUInt64LE(o.p)]; o.p += 8; }
    else if (w === 2) { const n = Number(varint(b, o)); yield [f, w, [o.p, o.p + n]]; o.p += n; }
    else if (w === 5) { yield [f, w, BigInt(b.readUInt32LE(o.p))]; o.p += 4; }
    else throw new Error(`tipo de campo ${w} en ${o.p}`);
  }
}
export const msg = (b, r) => {
  const m = {};
  for (const [f, w, v] of fields(b, r[0], r[1])) m[f] = w === 2 ? v : Number(v);
  return m;
};

export function frameTimeline(file, pid, { surfaceView = false, hz = 60 } = {}) {
  const b = readFileSync(file);
  const open = new Map(); // cookie -> { layer, present, jank, ts }
  const done = [];
  for (const [f, w, r] of fields(b, 0, b.length)) {
    if (f !== 1 || w !== 2) continue;
    let ts = null;
    let ev = null;
    for (const [pf, pw, pv] of fields(b, r[0], r[1])) {
      if (pf === 8 && pw === 0) ts = pv;
      else if (pf === 76 && pw === 2) ev = pv;
    }
    if (!ev) continue;
    for (const [ef, ew, er] of fields(b, ev[0], ev[1])) {
      if (ew !== 2) continue;
      if (ef === 4) {
        // ActualSurfaceFrameStart: cookie 1, pid 4, layer_name 5, present_type 6, jank_type 9
        const m = msg(b, er);
        if (m[4] !== pid) continue;
        const layer = m[5] ? b.toString('utf8', m[5][0], m[5][1]) : '';
        if (/^SurfaceView\[/.test(layer) !== surfaceView) continue;
        open.set(m[1], { layer, present: m[6] || 0, jank: m[9] || 0, ts });
      } else if (ef === 5) {
        // FrameEnd: cookie 1
        const m = msg(b, er);
        const s = open.get(m[1]);
        if (s) { open.delete(m[1]); s.end = ts; done.push(s); }
      }
    }
  }
  const per = 1e9 / hz;
  const out = {};
  for (const layer of [...new Set(done.map((s) => s.layer))]) {
    const L = done.filter((s) => s.layer === layer);
    // presentados: a tiempo, tarde o antes (1, 2, 3); descartados: 4
    const shown = L.filter((s) => s.present >= 1 && s.present <= 3 && s.end != null).map((s) => Number(s.end)).sort((a, c) => a - c);
    if (shown.length < 2) { out[layer] = { frames: shown.length }; continue; }
    const span = (shown[shown.length - 1] - shown[0]) / 1e9;
    let lost = 0;
    for (let k = 1; k < shown.length; k++) { const x = Math.round((shown[k] - shown[k - 1]) / per) - 1; if (x > 0) lost += x; }
    out[layer] = {
      frames: shown.length, secs: +span.toFixed(2), fps: +((shown.length - 1) / span).toFixed(1),
      lostPct: +((100 * lost) / (lost + shown.length - 1)).toFixed(1),
      dropped: L.filter((s) => s.present === 4).length, late: L.filter((s) => s.present === 2).length,
      // (jank_type es una máscara: 1 = sin tirón; 64 = la app no llegó a tiempo)
      janky: L.filter((s) => s.jank > 1).length, appMissed: L.filter((s) => s.jank & 64).length,
    };
  }
  // la capa con más cuadros es la de la feed
  const main = Object.entries(out).sort((a, c) => (c[1].frames || 0) - (a[1].frames || 0))[0];
  return { main: main ? { layer: main[0], ...main[1] } : null, layers: out };
}

if (process.argv[1] && process.argv[1].endsWith('ftl.mjs')) {
  const [file, pid, sv, hz] = process.argv.slice(2);
  console.log(JSON.stringify(frameTimeline(file, +pid, { surfaceView: sv === 'surfaceview', hz: +(hz || 60) }), null, 1));
}
