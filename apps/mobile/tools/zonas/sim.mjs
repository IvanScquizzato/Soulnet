// Simulación de zonas precalculadas (cuadros en el atlas). Uso: node sim.mjs extrema | samples
// gen.mjs es una copia de src/data/gen.js con los imports cambiados para correr en Node.
// Simulación: zonas precalculadas (cuadros en el atlas) para un post. Ver la explicación en el chat.
import { extremo, samples } from './gen.mjs';

const DPR = 2.5, SW = 432, SH = 960, CW = 396;      // Moto g84: 1080 x 2400 px, densidad 2,5; tarjeta = 432 - 2*18
const CELL = 3;                                     // grilla de 3 dp (7,5 px)
const GX = SW / CELL, GY = SH / CELL, NC = GX * GY, NW = Math.ceil(NC / 32);
const SCREEN_PX = 1080 * 2400;
const TOL_PX = 1.5, TOL_OP = 3 / 255, TOL_HUE = 3;  // salto máximo entre dos cuadros guardados
const LOOP_MAX = 12;                                // un bucle de tiempo puede durar hasta 12 s
const NSTATES = 24;

// alto de la tarjeta (estimado: líneas de texto + márgenes + encabezado y pie)
function cardH(post) {
  const s = post.s; const inner = CW - 2 * s.pad; let h = 2 * s.pad + 90;
  for (const r of post.runs) {
    const ts = s.textStyles.find((x) => x.id === r.s); const fs = s.size * (ts ? ts.scale : 1);
    const perLine = Math.max(1, Math.floor(inner / (fs * 0.55)));
    for (const para of r.t.split('\n')) if (para.length) h += Math.ceil(para.length / perLine) * fs * s.leading;
  }
  return h;
}

function animOut(list, t, p) {
  const o = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, op: 1, hue: 0 };
  for (const a of list) {
    const v = (a.by === 'scroll' ? 0 : t / a.per) + (a.by === 'time' ? 0 : (p * a.cyc) / 2);
    const S = Math.sin(2 * Math.PI * v), C = Math.cos(2 * Math.PI * v), m = a.amt;
    switch (a.fx) {
      case 'float': o.dy -= S * m * 0.15; break;
      case 'sway': o.dx += S * m * 0.15; break;
      case 'orbit': o.dx += S * m * 0.12; o.dy -= (1 - C) * m * 0.12; break;
      case 'pulse': { const k = 1 + S * m * 0.3; o.sx *= k; o.sy *= k; break; }
      case 'stretch': o.sx *= 1 + S * m * 0.3; o.sy *= 1 - S * m * 0.3; break;
      case 'rock': o.rot += S * m * 30; break;
      case 'spin': o.rot += 360 * v; break;
      case 'blink': o.op *= 1 - (m * (1 - C)) / 2; break;
      case 'rainbow': o.hue += 360 * v; break;
    }
  }
  return o;
}

const mul = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3]];
const ap = (A, x, y) => [A[0] * x + A[1] * y, A[2] * x + A[3] * y];

function build(post) {
  const H = cardH(post);
  const L = post.s.layers;
  const byId = Object.fromEntries(L.map((l) => [l.id, l]));
  const els = L.map((l, i) => ({ l, i, kids: [] }));
  const E = Object.fromEntries(els.map((e) => [e.l.id, e]));
  for (const e of els) if (e.l.in && E[e.l.in]) { e.par = E[e.l.in]; e.par.kids.push(e); }
  for (const e of els) {
    let r = e; while (r.par) r = r.par; e.root = r;
    e.space = r.l.space; e.front = !!r.l.front;
    e.chain = []; for (let a = e; a; a = a.par) e.chain.push(a);       // e, padre, abuelo...
    e.anims = e.chain.flatMap((a) => a.l.anims || []);
    e.draws = e.l.kind !== 'group';
    const sharp = e.l.kind !== 'fig' || !e.l.soft;
    e.sharp = sharp;
  }
  // orden de dibujo: Fondo, Alrededor detrás, tarjeta, Post, contenido, Alrededor delante
  const grp = (pred) => els.filter(pred);
  const seq = [...grp((e) => e.space === 'feed'), ...grp((e) => e.space === 'around' && !e.front), 'card',
    ...grp((e) => e.space === 'post'), 'content', ...grp((e) => e.space === 'around' && e.front)];
  seq.forEach((e, k) => { if (typeof e === 'object') e.ord = k; });
  return { post, H, els, seq, ordCard: seq.indexOf('card'), ordContent: seq.indexOf('content') };
}

// referencia (px lógicos) y transformación de un elemento en un estado. rel: coordenadas del post sin su corrimiento
function frameOf(P, e, t, p, rel) {
  const l = e.l; let RW, RH, cx, cy, M;
  if (e.par) {
    const f = frameOf(P, e.par, t, p, rel);
    RW = f.w; RH = f.h; M = f.M;
    const o = animOut(l.anims || [], t, p);
    const [ox, oy] = ap(M, (l.x - 0.5 + o.dx) * RW, (l.y - 0.5 + o.dy) * RH);
    cx = f.cx + ox; cy = f.cy + oy;
    const r = (o.rot * Math.PI) / 180;
    M = mul(M, mul([Math.cos(r), -Math.sin(r), Math.sin(r), Math.cos(r)], [o.sx, 0, 0, o.sy]));
    const w = l.w * RW, h = (l.keep ? l.h * RW : l.h * RH);
    return { cx, cy, M, w, h, RW, RH, op: f.op * o.op, hue: o.hue };
  }
  let X0 = 0, Y0 = 0;
  if (e.space === 'feed') { RW = SW; RH = SH; }
  else { RW = CW; RH = P.H; X0 = (SW - CW) / 2; Y0 = rel ? (SH - P.H) / 2 : SH / 2 - p * (SH / 2 + P.H / 2) - P.H / 2; }
  const o = animOut(l.anims || [], t, p);
  cx = X0 + (l.x + o.dx) * RW; cy = Y0 + (l.y + o.dy) * RH;
  const r = (o.rot * Math.PI) / 180;
  M = mul([Math.cos(r), -Math.sin(r), Math.sin(r), Math.cos(r)], [o.sx, 0, 0, o.sy]);
  return { cx, cy, M, w: l.w * RW, h: (l.keep ? l.h * RW : l.h * RH), RW, RH, op: o.op, hue: o.hue };
}
// caja dibujada: con su transición (desenfoque) alrededor
const boxOf = (e, f) => ({ bw: f.w + 2 * (e.l.soft || 0) * f.RW, bh: f.h + 2 * (e.l.soft || 0) * f.RH });
function inShape(shape, u, v) {          // u, v en -0.5..0.5
  if (Math.abs(u) > 0.5 || Math.abs(v) > 0.5) return false;
  if (shape === 'circle' || shape === 'pent' || shape === 'hex' || shape === 'heart') return u * u + v * v <= 0.25;
  if (shape === 'tri' || shape === 'diamond' || shape === 'star') return Math.abs(u) + Math.abs(v) <= 0.5;
  return true;
}
function corners(e, f) {
  const { bw, bh } = boxOf(e, f);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const [x, y] = ap(f.M, (a * bw) / 2, (b * bh) / 2); return [f.cx + x, f.cy + y]; });
}
// celdas que cubre un elemento (con los recortes de sus contenedores y de la tarjeta)
function cover(P, e, t, p) {
  const bits = new Uint32Array(NW);
  if (!e.draws) return bits;
  const fs = e.chain.map((a) => frameOf(P, a, t, p, false));
  const tests = e.chain.map((a, k) => {
    if (k > 0 && a.l.kind === 'group') return null;
    const f = fs[k]; const { bw, bh } = k === 0 ? boxOf(a, f) : { bw: f.w, bh: f.h };
    const det = f.M[0] * f.M[3] - f.M[1] * f.M[2];
    const Mi = [f.M[3] / det, -f.M[1] / det, -f.M[2] / det, f.M[0] / det];
    const shape = a.l.kind === 'fig' || a.l.kind === 'tex' || a.l.kind === 'image' ? a.l.shape : 'rect';
    return (x, y) => { const [u, v] = ap(Mi, x - f.cx, y - f.cy); return inShape(shape, u / bw, v / bh); };
  }).filter(Boolean);
  let card = null;
  if (e.space === 'post') { const Y0 = SH / 2 - p * (SH / 2 + P.H / 2) - P.H / 2; card = [(SW - CW) / 2, Y0, (SW + CW) / 2, Y0 + P.H]; }
  const cs = corners(e, fs[0]);
  let x0 = Math.min(...cs.map((c) => c[0])), x1 = Math.max(...cs.map((c) => c[0]));
  let y0 = Math.min(...cs.map((c) => c[1])), y1 = Math.max(...cs.map((c) => c[1]));
  if (card) { x0 = Math.max(x0, card[0]); x1 = Math.min(x1, card[2]); y0 = Math.max(y0, card[1]); y1 = Math.min(y1, card[3]); }
  const gx0 = Math.max(0, Math.floor(x0 / CELL)), gx1 = Math.min(GX - 1, Math.floor(x1 / CELL));
  const gy0 = Math.max(0, Math.floor(y0 / CELL)), gy1 = Math.min(GY - 1, Math.floor(y1 / CELL));
  for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
    const x = (gx + 0.5) * CELL, y = (gy + 0.5) * CELL;
    let ok = true; for (const tst of tests) if (!tst(x, y)) { ok = false; break; }
    if (ok) { const c = gy * GX + gx; bits[c >> 5] |= 1 << (c & 31); }
  }
  return bits;
}
const pop = (b) => { let n = 0; for (let i = 0; i < b.length; i++) { let v = b[i]; v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); n += (((v + (v >>> 4)) & 0xf0f0f0f) * 0x1010101) >>> 24; } return n; };
const inter = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] & b[i]) return true; return false; };

// de qué depende el aspecto de un elemento: 'S' quieto, 'P' solo del scroll, 'T' solo del tiempo (con su bucle), 'X' de los dos
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function clock(anims) {
  let hasP = false, pers = [];
  for (const a of anims) { if (a.by !== 'time') hasP = true; if (a.by !== 'scroll') pers.push(Math.round(a.per * 100)); }
  if (hasP && pers.length) return { k: 'X' };
  if (hasP) return { k: 'P' };
  if (!pers.length) return { k: 'S' };
  let L = pers[0]; for (const q of pers.slice(1)) { L = (L / gcd(L, q)) * q; if (L > LOOP_MAX * 100) return { k: 'X', why: 'bucle' }; }
  return { k: 'T', L: L / 100 };
}
function joinClock(a, b) {
  if (a.k === 'X' || b.k === 'X') return { k: 'X' };
  if (a.k === 'S') return b; if (b.k === 'S') return a;
  if (a.k === 'P' && b.k === 'P') return a;
  if (a.k === 'T' && b.k === 'T') { const A = Math.round(a.L * 100), B = Math.round(b.L * 100); const L = (A / gcd(A, B)) * B; return L > LOOP_MAX * 100 ? { k: 'X', why: 'bucle' } : { k: 'T', L: L / 100 }; }
  return { k: 'X' };
}

// cuadros que necesita una zona y su caja (en coordenadas del post o de la pantalla, sin el corrimiento del post)
function framesOf(P, members, ck) {
  if (ck.k === 'S') return { frames: 1, ...bboxOver(P, members, [[0, 0]]) };
  const N = ck.k === 'P' ? 4000 : Math.ceil(ck.L * 240);
  const st = []; for (let i = 0; i <= N; i++) st.push(ck.k === 'P' ? [0, -1 + (2 * i) / N] : [(ck.L * i) / N, 0]);
  let acc = 0, frames = 1, prev = null;
  for (const [t, p] of st) {
    const cur = members.map((e) => { const f = frameOf(P, e, t, p, true); return { c: corners(e, f), op: f.op, hue: f.hue, tol: tolOf(e, f) }; });
    if (prev) {
      let m = 0;
      cur.forEach((c, k) => {
        const q = prev[k];
        for (let j = 0; j < 4; j++) m = Math.max(m, Math.hypot(c.c[j][0] - q.c[j][0], c.c[j][1] - q.c[j][1]) / c.tol);
        m = Math.max(m, Math.abs(c.op - q.op) / TOL_OP, Math.abs(c.hue - q.hue) / TOL_HUE);
      });
      acc += m; if (acc >= 1) { frames++; acc = 0; }
    }
    prev = cur;
  }
  return { frames, ...bboxOver(P, members, st.filter((_, i) => i % 20 === 0)) };
}
function tolOf(e, f) {           // en px lógicos: 1,5 px; lo desenfocado tolera medio desvío
  const tol = TOL_PX / DPR;
  if (e.sharp) return tol;
  const sigma = ((e.l.soft || 0) * (f.RW + f.RH)) / 2 / 4;
  return Math.max(tol, sigma / 2);
}
function bboxOver(P, members, st) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, scale = 1;
  for (const [t, p] of st) for (const e of members) {
    if (!e.draws) continue;
    const f = frameOf(P, e, t, p, true);
    for (const [x, y] of corners(e, f)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  // resolución: toda la zona desenfocada → grilla gruesa (2,5 puntos por desvío, como el código)
  const drawn = members.filter((e) => e.draws);
  if (drawn.length && drawn.every((e) => !e.sharp)) {
    const f0 = frameOf(P, drawn[0], 0, 0, true);
    const sig = Math.min(...drawn.map((e) => { const f = frameOf(P, e, 0, 0, true); return ((e.l.soft * (f.RW + f.RH)) / 2 / 4) * DPR; }));
    scale = Math.min(1, 2.5 / sig); void f0;
  }
  if (P.cardClip && members.every((e) => e.space === 'post')) { /* la tarjeta recorta: no se usa */ }
  return { bw: Math.max(0, x1 - x0) * DPR, bh: Math.max(0, y1 - y0) * DPR, scale };
}

function analyze(post, label) {
  const T0 = Date.now();
  const P = build(post);
  const { els } = P;
  // estados para medir el área: el post cerca del centro (p de -0,6 a 0,6), tiempos al azar con semilla
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const states = Array.from({ length: NSTATES }, () => [rnd() * 60, -0.6 + 1.2 * rnd()]);
  for (const e of els) { e.ck = clock(e.anims); e.cov = states.map(([t, p]) => cover(P, e, t, p)); e.area = e.cov.reduce((s, b) => s + pop(b), 0) / NSTATES; }
  const cellPx = (CELL * DPR) ** 2;
  const scr = (cells) => (cells * cellPx) / SCREEN_PX;
  const base = { fondo: 0, post: 0 };
  for (const e of els) base[e.space === 'feed' ? 'fondo' : 'post'] += e.area;
  const overlaps = (a, b) => a.cov.some((c, i) => inter(c, b.cov[i]));
  // contenido de la tarjeta (texto): quieto, bloquea zonas que lo crucen
  const H = P.H;
  const contentCov = states.map(([t, p]) => { const b = new Uint32Array(NW); const Y0 = SH / 2 - p * (SH / 2 + H / 2) - H / 2; const pad = post.s.pad;
    for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) { const x = (gx + .5) * CELL, y = (gy + .5) * CELL; if (x > (SW - CW) / 2 + pad && x < (SW + CW) / 2 - pad && y > Y0 + 50 && y < Y0 + H - 40) { const c = gy * GX + gx; b[c >> 5] |= 1 << (c & 31); } } return b; });
  const content = { ord: P.ordContent, cov: contentCov, draws: true, block: true };

  const saved = (Z) => { let s = 0; for (let i = 0; i < NSTATES; i++) { const u = new Uint32Array(NW); let sum = 0; for (const e of Z) { if (!e.draws) continue; sum += pop(e.cov[i]); for (let w = 0; w < NW; w++) u[w] |= e.cov[i][w]; } s += sum - pop(u); } return s / NSTATES; };
  const zoneCov = (Z) => states.map((_, i) => { const u = new Uint32Array(NW); for (const e of Z) for (let w = 0; w < NW; w++) u[w] |= e.cov[i][w]; return u; });
  // ¿se puede? mismo grupo de espacio; lo que se dibuja entre medio y se superpone tiene que estar adentro
  const sameSide = (a, b) => (a.space === 'feed') === (b.space === 'feed');
  function closure(Z) {
    let ck = Z.reduce((c, e) => joinClock(c, e.ck), { k: 'S' });
    if (ck.k === 'X') return null;
    for (let iter = 0; iter < 200; iter++) {
      const lo = Math.min(...Z.map((e) => e.ord)), hi = Math.max(...Z.map((e) => e.ord));
      const zc = zoneCov(Z);
      const needed = [...els, content].filter((k) => !Z.includes(k) && k.ord > lo && k.ord < hi && k.draws && k.cov.some((c, i) => inter(c, zc[i])));
      // un grupo no dibuja, pero si un hijo está adentro, sus hermanos que se crucen también
      if (!needed.length) return { Z, ck };
      const k = needed[0];
      if (k.block || !sameSide(k, Z[0])) return null;
      ck = joinClock(ck, k.ck); if (ck.k === 'X') return null;
      Z = [...Z, k];
    }
    return null;
  }
  const cost = (Z, ck) => { const fr = framesOf(P, Z, ck); const bytes = fr.bw * fr.bh * fr.scale * fr.scale * 4 * fr.frames; return { ...fr, MB: bytes / 2 ** 20 }; };

  // búsqueda: cada elemento elegible como semilla; se agrega el vecino que más ahorra por MB mientras la zona mejore
  const elig = els.filter((e) => e.draws && e.ck.k !== 'X' && e.area > 0);
  const zones = []; const used = new Set();
  for (const seed of [...elig].sort((a, b) => b.area - a.area)) {
    if (used.has(seed)) continue;
    let cur = closure([seed]); if (!cur) continue;
    let best = { ...cur, sv: saved(cur.Z), c: cost(cur.Z, cur.ck) };
    for (;;) {
      const zc = zoneCov(best.Z);
      const cands = elig.filter((k) => !best.Z.includes(k) && !used.has(k) && sameSide(k, seed) && k.cov.some((c, i) => inter(c, zc[i])));
      let pick = null;
      for (const k of cands) {
        const nz = closure([...best.Z, k]); if (!nz || nz.Z.some((e) => used.has(e))) continue;
        const c = cost(nz.Z, nz.ck); if (c.MB > 16) continue;
        const sv = saved(nz.Z);
        const score = sv / Math.max(c.MB, 0.05);
        if (sv > best.sv && (!pick || score > pick.score)) pick = { ...nz, sv, c, score };
      }
      if (!pick) break;
      best = pick;
    }
    if (best.Z.length > 1 && best.sv > 0) { zones.push(best); best.Z.forEach((e) => used.add(e)); }
  }
  zones.sort((a, b) => b.sv / Math.max(b.c.MB, .05) - a.sv / Math.max(a.c.MB, .05));
  const ms = Date.now() - T0;

  const cnt = {}; for (const e of els.filter((x) => x.draws)) { const k = e.ck.k + (e.ck.why ? '(bucle)' : ''); cnt[k] = (cnt[k] || 0) + 1; }
  console.log(`\n=== ${label}: ${els.length} elementos, tarjeta ${CW}x${Math.round(H)} dp`);
  console.log('elementos por lo que los mueve:', JSON.stringify(cnt), '(S quieto, P solo scroll, T solo tiempo con bucle <= 12 s, X tiempo y scroll o bucle largo)');
  console.log(`área pintada por cuadro (sin zonas): Fondo ${scr(base.fondo).toFixed(2)} + post ${scr(base.post).toFixed(2)} = ${scr(base.fondo + base.post).toFixed(2)} pantallas`);
  let accMB = 0, accSv = 0;
  for (const z of zones) {
    accMB += z.c.MB; accSv += z.sv;
    console.log(`  zona ${z.ck.k}${z.ck.L ? ' ' + z.ck.L + 's' : ''} [${z.Z.map((e) => e.l.id + (e.ck.k === 'S' ? '·q' : '')).join(' ')}] ${z.c.frames} cuadros, ${Math.round(z.c.bw)}x${Math.round(z.c.bh)} px x${z.c.scale.toFixed(2)} → ${z.c.MB.toFixed(2)} MB, ahorra ${scr(z.sv).toFixed(3)} pantallas/cuadro (${(z.sv / (base.fondo + base.post) * 100).toFixed(1)} %)   acumulado ${accMB.toFixed(1)} MB, ${(accSv / (base.fondo + base.post) * 100).toFixed(1)} %`);
  }
  if (!zones.length) console.log('  ninguna zona');
  console.log(`tiempo de cálculo: ${ms} ms`);
  return { base: base.fondo + base.post, zones, ms };
}

const which = process.argv[2] || 'extrema';
if (which === 'extrema') for (const sd of [200, 201, 202]) analyze(extremo(sd), 'Toda extrema, post x' + (sd - 200));
else { const s = samples(); s.forEach((p, i) => analyze(p, 'Ejemplo ' + (p.name || i))); }
