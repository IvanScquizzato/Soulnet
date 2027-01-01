// Decimosexta prueba (docs/tecnologia.md, "Pintar menos en los posts: mallas justas, lo tapado y el desvanecido"). Se incluye
// adentro de la clase VkR (SpikeVk.h), antes de buildFrame.
// - vnucleo: buildOcc dibuja en la profundidad las mallas interiores (coreTris).
// - vfondoc: el Fondo se recorta en la CPU debajo de la figura que cubre la tarjeta (cutFondo).
// - vdesv: los posts desvanecidos se dibujan enteros y encima se repinta el Fondo con la opacidad que falta (desvCells).
struct W16 {
  double cutPx = 0, desvPx = 0, msCore = 0, msFondo = 0, msDesv = 0;  // (px de la pantalla; ms de la CPU)
  int cores = 0, holes = 0, desvPosts = 0, desvNo = 0, over = 0;
} w16_;

// ---------- lo opaco de una operación ----------
// ¿La opacidad final de la operación es 1 en este cuadro?
bool opaque16(const PostGeo &g, const OpI &o) const {
  const double a = g.focus * ((o.fl & F_AW) ? g.aw : 1.0) * (o.node >= 0 ? g.ne[o.node * ST + 12] : 1.0);
  return a >= 254.5 / 255;
}
const float *matOf(const PostGeo &g, const OpI &o) const { return o.node >= 0 ? g.ne + o.node * ST : g.P->post0; }
// ¿Está subida la caja (todos sus pedazos)?
bool boxReady(const Prog &P, int spr) {
  if (const BoxG *B = splitOf(P, spr)) {
    for (const auto &p : B->pcs) if (bpm()[static_cast<uint32_t>(p.page) & 0xFFFF] == NONE) return false;
    return !B->pcs.empty();
  }
  return bpm()[static_cast<uint32_t>(P.SPR[static_cast<size_t>(spr) * SS]) & 0xFFFF] != NONE;
}
// la malla interior en las coordenadas del post: el centro y los vértices de alrededor (se dibuja como abanico desde el centro)
bool coreOf16(PostGeo &g, const OpI &o, std::vector<PV> &p) {
  Prog &P = *g.P;
  const float *m = matOf(g, o);
  p.clear();
  if (o.occ == 1) {
    const Obj &ob = P.objs[o.spr];
    Prim pr;
    Engine::get().buildFan(pr, m, ob.pts, ob.bw, ob.bh);
    for (size_t i = 0; i <= ob.pts.size(); i++) p.push_back({pr.pos[i].fX, pr.pos[i].fY, 1});
  } else if (o.occ == 2) {
    if (!boxReady(P, o.spr)) return false;
    const float *S = P.SPR.data() + o.spr * SS;
    for (size_t i = 0; i + 1 < o.occUV.size(); i += 2) {
      const double lx = S[2] + o.occUV[i] * S[4], ly = S[3] + o.occUV[i + 1] * S[5];
      p.push_back({static_cast<float>(m[0] * lx + m[2] * ly + m[4]), static_cast<float>(m[1] * lx + m[3] * ly + m[5]), 1});
    }
  }
  return p.size() >= 4;
}

// ---------- vfondoc ----------
// un punto de un pedazo del Fondo: en lo local de la figura que lo tapa (para cortar) y el vértice que se manda
struct FV { double x, y; vkc::DV v; };
static FV lerpF(const FV &A, const FV &B, int ax, double at) {
  // (siempre en el mismo sentido: dos pedazos vecinos calculan el mismo punto)
  const double va = (ax ? A.y : A.x) - at, vb = (ax ? B.y : B.x) - at;
  const bool sw = va > vb;
  const FV &P = sw ? B : A, &Q = sw ? A : B;
  const double vp = sw ? vb : va, vq = sw ? va : vb, t = vp / (vp - vq);
  FV r = P;
  r.x = P.x + (Q.x - P.x) * t; r.y = P.y + (Q.y - P.y) * t;
  (ax ? r.y : r.x) = at;
  auto L = [&](float a, float b) { return static_cast<float>(a + (static_cast<double>(b) - a) * t); };
  for (int k = 0; k < 2; k++) { r.v.pos[k] = L(P.v.pos[k], Q.v.pos[k]); r.v.uv[k] = L(P.v.uv[k], Q.v.uv[k]); }
  for (int k = 0; k < 4; k++) { r.v.col[k] = L(P.v.col[k], Q.v.col[k]); r.v.x[k] = L(P.v.x[k], Q.v.x[k]); }
  r.v.hue = L(P.v.hue, Q.v.hue);
  return r;
}
static void cutF(const std::vector<FV> &in, int ax, double at, std::vector<FV> &lo, std::vector<FV> &hi) {
  lo.clear(); hi.clear();
  const size_t n = in.size();
  bool a = false, b = false;
  for (size_t i = 0; i < n; i++) {
    const FV &A = in[i], &B = in[(i + 1) % n];
    const double va = (ax ? A.y : A.x) - at, vb = (ax ? B.y : B.x) - at;
    if (va <= 0) lo.push_back(A);
    if (va >= 0) hi.push_back(A);
    if (va < 0) a = true;
    if (va > 0) b = true;
    if ((va < 0 && vb > 0) || (va > 0 && vb < 0)) { const FV r = lerpF(A, B, ax, at); lo.push_back(r); hi.push_back(r); }
  }
  // (entero de un solo lado, aunque tenga un borde justo en la recta)
  if (!a) lo.clear();
  if (!b) hi.clear();
  if (lo.size() < 3) lo.clear();
  if (hi.size() < 3) hi.clear();
}
// un punto más en el borde del polígono que está sobre y = at, donde lo cortan de los otros lados
static void addOn(std::vector<FV> &p, double at, double x) {
  for (size_t i = 0; i < p.size(); i++) {
    const FV A = p[i], B = p[(i + 1) % p.size()];
    if (A.y != at || B.y != at) continue;
    if (!((A.x < x && B.x > x) || (A.x > x && B.x < x))) continue;
    p.insert(p.begin() + static_cast<long>(i) + 1, lerpF(A, B, 0, x));
    return;
  }
}
// un polígono convexo como abanico, desde un vértice que no esté sobre la recta y = at (si la hay: on)
static void fanF(const std::vector<FV> &p, bool on, double at, std::vector<vkc::DV> &out) {
  size_t s = 0;
  if (on) while (s + 1 < p.size() && p[s].y == at) s++;
  for (size_t i = 1; i + 1 < p.size(); i++) {
    out.push_back(p[s].v); out.push_back(p[(s + i) % p.size()].v); out.push_back(p[(s + i + 1) % p.size()].v);
  }
}
static double areaF(const std::vector<FV> &p) {
  double a = 0;
  for (size_t i = 0; i < p.size(); i++) { const auto &A = p[i].v.pos, &B = p[(i + 1) % p.size()].v.pos; a += static_cast<double>(A[0]) * B[1] - static_cast<double>(B[0]) * A[1]; }
  return std::fabs(a) / 2;
}
// lo que tapa un post: la matriz (de lo local a la pantalla) y el rectángulo en lo local
struct Hole16 { double m[6], r[4]; };
bool holeOf(PostGeo &g, Hole16 &out) {
  Prog &P = *g.P;
  CardF C;
  bool cd = false;
  double best = 0;
  for (const OpI &o : g.ops) {
    if (!(o.fl & F_CARD) || !o.top || !o.occ || !opaque16(g, o)) continue;
    const float *m = matOf(g, o);
    const double sx = std::hypot(m[0], m[1]), sy = std::hypot(m[2], m[3]), det = std::fabs(static_cast<double>(m[0]) * m[3] - static_cast<double>(m[1]) * m[2]);
    if (sx < 1e-3 || sy < 1e-3) continue;
    double x0, y0, x1, y1;
    if (o.occ == 1) {
      const Obj &ob = P.objs[o.spr];
      if (ob.pts.size() != 4) continue;
      double a0 = 9, b0 = 9, a1 = -9, b1 = -9;
      for (auto &q : ob.pts) { a0 = std::min<double>(a0, q.fX); a1 = std::max<double>(a1, q.fX); b0 = std::min<double>(b0, q.fY); b1 = std::max<double>(b1, q.fY); }
      bool rect = true;
      for (auto &q : ob.pts) rect = rect && (q.fX == static_cast<float>(a0) || q.fX == static_cast<float>(a1)) && (q.fY == static_cast<float>(b0) || q.fY == static_cast<float>(b1));
      if (!rect) continue;
      const double ex = 1 / (g.dpr * sx), ey = 1 / (g.dpr * sy);
      x0 = (a0 - 0.5) * ob.bw + ex; x1 = (a1 - 0.5) * ob.bw - ex; y0 = (b0 - 0.5) * ob.bh + ey; y1 = (b1 - 0.5) * ob.bh - ey;
    } else {
      if (!o.hasRect || !boxReady(P, o.spr)) continue;
      const float *S = P.SPR.data() + o.spr * SS;
      x0 = S[2] + o.rect[0] * S[4]; y0 = S[3] + o.rect[1] * S[5]; x1 = S[2] + o.rect[2] * S[4]; y1 = S[3] + o.rect[3] * S[5];
    }
    if (x1 <= x0 || y1 <= y0 || (x1 - x0) * (y1 - y0) * det <= best) continue;
    if (!cd) { C = cardOf(g); cd = true; }
    if (!C.ok) return false;
    // lo local -> la tarjeta
    const double q[6] = {C.ia * m[0] + C.ic * m[1], C.ib * m[0] + C.id * m[1], C.ia * m[2] + C.ic * m[3], C.ib * m[2] + C.id * m[3],
                         C.ia * m[4] + C.ic * m[5] + C.ie, C.ib * m[4] + C.id * m[5] + C.iff};
    // las esquinas redondeadas: el mejor de tres rectángulos adentro de la tarjeta
    const double r = std::max(0.0, C.X[2] - C.X[1]), k = 0.2929 * r + 0.5 / g.dpr;
    const double in[3][4] = {{C.X[1] + k, C.Y[1] + k, C.X[4] - k, C.Y[4] - k}, {C.X[2], C.Y[1], C.X[3], C.Y[4]}, {C.X[1], C.Y[2], C.X[4], C.Y[3]}};
    const double cardA = (C.X[4] - C.X[1]) * (C.Y[4] - C.Y[1]);
    const double sc = std::max(std::hypot(q[0], q[1]), std::hypot(q[2], q[3]));
    for (const auto &I : in) {
      if (I[2] <= I[0] || I[3] <= I[1]) continue;
      double a0 = x0, b0 = y0, a1 = x1, b1 = y1;
      if (std::fabs(q[1]) < 1e-6 * sc && std::fabs(q[2]) < 1e-6 * sc && q[0] > 0 && q[3] > 0) {
        a0 = std::max(a0, (I[0] - q[4]) / q[0]); a1 = std::min(a1, (I[2] - q[4]) / q[0]);
        b0 = std::max(b0, (I[1] - q[5]) / q[3]); b1 = std::min(b1, (I[3] - q[5]) / q[3]);
      } else {
        // (girada respecto de la tarjeta: se achica desde su centro hasta que las 4 esquinas caen adentro)
        const double cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, ux = q[0] * cx + q[2] * cy + q[4], uy = q[1] * cx + q[3] * cy + q[5];
        if (ux <= I[0] || ux >= I[2] || uy <= I[1] || uy >= I[3]) continue;
        double f = 1;
        for (int c = 0; c < 4; c++) {
          const double hx = (c == 0 || c == 3 ? x0 : x1) - cx, hy = (c < 2 ? y0 : y1) - cy;
          const double dx = q[0] * hx + q[2] * hy, dy = q[1] * hx + q[3] * hy;
          if (dx > 0) f = std::min(f, (I[2] - ux) / dx); else if (dx < 0) f = std::min(f, (I[0] - ux) / dx);
          if (dy > 0) f = std::min(f, (I[3] - uy) / dy); else if (dy < 0) f = std::min(f, (I[1] - uy) / dy);
        }
        a0 = cx + (x0 - cx) * f; a1 = cx + (x1 - cx) * f; b0 = cy + (y0 - cy) * f; b1 = cy + (y1 - cy) * f;
      }
      if (a1 <= a0 || b1 <= b0) continue;
      const double A = (a1 - a0) * (b1 - b0) * det;
      if (A < 0.3 * cardA || A <= best) continue;
      best = A;
      for (int c = 0; c < 6; c++) out.m[c] = m[c];
      out.m[5] += g.top;
      out.r[0] = a0; out.r[1] = b0; out.r[2] = a1; out.r[3] = b1;
    }
  }
  return best > 0;
}
void cutFondo() {
  Engine &E = Engine::get();
  const auto t0 = Clock::now();
  const double px2 = static_cast<double>(E.dpr) * E.dpr, th = E.cfg.vmesh3 > 0 ? E.cfg.vmesh3 : 1000;
  std::vector<FV> tri, poly, top, rest, mid, bot, lf, r2, rt, cen;
  for (PostGeo *g : vis) {
    if (g->inst) continue;
    Hole16 H;
    if (!holeOf(*g, H)) continue;
    const double det = H.m[0] * H.m[3] - H.m[1] * H.m[2];
    if (std::fabs(det) < 1e-9) continue;
    const double ia = H.m[3] / det, ib = -H.m[1] / det, ic = -H.m[2] / det, id = H.m[0] / det;
    const double X0 = H.r[0], Y0 = H.r[1], X1 = H.r[2], Y1 = H.r[3];
    bool any = false;
    for (FC &c : fondoCmds) {
      if (c.t == 2 || c.count < 3) continue;
      std::vector<vkc::DV> out;
      double cut = 0;
      auto put = [&](const vkc::DV &v) { FV f; f.v = v; f.x = ia * (v.pos[0] - H.m[4]) + ic * (v.pos[1] - H.m[5]); f.y = ib * (v.pos[0] - H.m[4]) + id * (v.pos[1] - H.m[5]); return f; };
      auto emit = [&]() {
        if (poly.size() < 3) return;
        cutF(poly, 1, Y0, top, rest);
        if (!top.empty()) { addOn(top, Y0, X0); addOn(top, Y0, X1); fanF(top, true, Y0, out); }
        if (rest.empty()) return;
        cutF(rest, 1, Y1, mid, bot);
        if (!bot.empty()) { addOn(bot, Y1, X0); addOn(bot, Y1, X1); fanF(bot, true, Y1, out); }
        if (mid.empty()) return;
        cutF(mid, 0, X0, lf, r2);
        if (!lf.empty()) fanF(lf, false, 0, out);
        if (r2.empty()) return;
        cutF(r2, 0, X1, cen, rt);
        if (!rt.empty()) fanF(rt, false, 0, out);
        // (lo de adentro, afuera de la pantalla, no ahorra nada)
        std::vector<PV> sp, sc;
        for (auto &p : cen) sp.push_back({p.v.pos[0], p.v.pos[1], 1});
        if (sp.size() >= 3) clipRect(sp, 0, 0, E.vw, E.vh, sc);
        double a = 0;
        for (size_t i = 0; i < sc.size(); i++) { const PV &A = sc[i], &B = sc[(i + 1) % sc.size()]; a += static_cast<double>(A.x) * B.y - static_cast<double>(B.x) * A.y; }
        cut += std::fabs(a) / 2 * px2;
      };
      poly.clear();
      for (uint32_t i = c.first; i + 3 <= c.first + c.count; i += 3) {
        const vkc::DV *T = dv.data() + i;
        // (los triángulos seguidos de un mismo abanico, juntos: si siguen formando un polígono convexo del mismo color y la
        // textura cae igual)
        if (!poly.empty() && sameV(T[0], poly[0].v) && sameV(T[1], poly.back().v) && flatV(poly[0].v, T[2]) && flatV(poly[0].v, poly[1].v) && flatV(poly[0].v, poly[2].v) && joins(poly, T[2])) {
          poly.push_back(put(T[2]));
          continue;
        }
        emit();
        poly.clear();
        for (int q = 0; q < 3; q++) poly.push_back(put(T[q]));
      }
      emit();
      if (cut < th || dv.size() + out.size() > CAP_DV) continue;
      c.first = static_cast<uint32_t>(dv.size());
      c.count = static_cast<uint32_t>(out.size());
      dv.insert(dv.end(), out.begin(), out.end());
      w16_.cutPx += cut;
      any = true;
    }
    if (any) w16_.holes++;
  }
  // (una figura del Fondo tapada entera)
  fondoCmds.erase(std::remove_if(fondoCmds.begin(), fondoCmds.end(), [](const FC &c) { return c.count == 0; }), fondoCmds.end());
  w16_.msFondo += msSince(t0);
}
static bool sameV(const vkc::DV &a, const vkc::DV &b) { return a.pos[0] == b.pos[0] && a.pos[1] == b.pos[1] && a.uv[0] == b.uv[0] && a.uv[1] == b.uv[1] && flatV(a, b); }
static bool flatV(const vkc::DV &a, const vkc::DV &b) {
  for (int k = 0; k < 4; k++) if (a.col[k] != b.col[k] || a.info[k] != b.info[k]) return false;
  return a.hue == b.hue;
}
static bool joins(const std::vector<FV> &p, const vkc::DV &v) {
  // convexo: v del mismo lado de los dos últimos lados y del primero
  const size_t n = p.size();
  auto cr = [](const float *a, const float *b, const float *c) { return (static_cast<double>(b[0]) - a[0]) * (static_cast<double>(c[1]) - a[1]) - (static_cast<double>(b[1]) - a[1]) * (static_cast<double>(c[0]) - a[0]); };
  const double s = cr(p[0].v.pos, p[1].v.pos, p[2].v.pos);
  if (s == 0) return false;
  const double g = s > 0 ? 1 : -1;
  if (g * cr(p[n - 2].v.pos, p[n - 1].v.pos, v.pos) < 0 || g * cr(p[n - 1].v.pos, v.pos, p[0].v.pos) <= 0 || g * cr(v.pos, p[0].v.pos, p[1].v.pos) < 0) return false;
  // la textura: la misma cuenta que en el primer triángulo
  const double a = cr(v.pos, p[1].v.pos, p[2].v.pos) / s, b = cr(p[0].v.pos, v.pos, p[2].v.pos) / s, c = 1 - a - b;
  for (int k = 0; k < 2; k++) if (std::fabs(a * p[0].v.uv[k] + b * p[1].v.uv[k] + c * p[2].v.uv[k] - v.uv[k]) > 2e-5) return false;
  return true;
}

// ---------- vdesv ----------
// el tramo del Fondo a baja resolución, si en este cuadro el Fondo es solo ese tramo (con la pantalla entera y opaco)
bool desvOK_ = false;
struct { double x0, y0, den; int rx, ry; } desvR_{};
std::vector<SkIRect> desvOver_;  // (la verificación: donde se pisan dos posts)
std::vector<std::array<double, 3>> desvPosts_;
static constexpr int DCS = 32;
int dnx_ = 0, dny_ = 0;
// las celdas de 32 px de la pantalla que tocan los elementos de un post
void desvTouch(PostGeo &g, int s, std::vector<uint8_t> &on) {
  Engine &E = Engine::get();
  Prog &P = *g.P;
  const double dpr = E.dpr;
  const int W = static_cast<int>(std::ceil(E.vw * dpr)), H = static_cast<int>(std::ceil(E.vh * dpr));
  dnx_ = (W + DCS - 1) / DCS; dny_ = (H + DCS - 1) / DCS;
  on.assign(static_cast<size_t>(dnx_) * dny_, 0);
  auto range = [&](double a, double b, int n, int &i0, int &i1) { i0 = std::max(0, static_cast<int>(std::floor(std::max(-1e6, a) / DCS))); i1 = std::min(n - 1, static_cast<int>(std::floor(std::min(1e6, b) / DCS))); };
  auto bounds = [&](const Quad4 &q) {
    double b[4] = {1e9, 1e9, -1e9, -1e9};
    for (int k = 0; k < 4; k++) { b[0] = std::min(b[0], q.x[k]); b[2] = std::max(b[2], q.x[k]); b[1] = std::min(b[1], q.y[k]); b[3] = std::max(b[3], q.y[k]); }
    return std::array<double, 4>{b[0] * dpr, (b[1] + g.top) * dpr, b[2] * dpr, (b[3] + g.top) * dpr};
  };
  const bool hasCard = g.card[2] > g.card[0] && g.card[3] > g.card[1];
  std::array<double, 4> card{-1e6, -1e6, 1e6, 1e6};
  if (hasCard) card = bounds(quadOf(P.post0, g.card[0], g.card[1], g.card[2], g.card[3]));
  std::vector<PV> pp, poly, band;
  std::vector<uint32_t> ps;
  for (size_t q = 0; q < g.ops.size(); q++) {
    const OpI &o = g.ops[q];
    if (o.i1 <= o.i0) continue;
    double pad = 2;
    if (o.kind == K_LAY) {
      const LayerI &L = g.lays[o.sub];
      if (g.res[o.sub] == R_SKIP) { while (q + 1 < g.ops.size() && g.ops[q + 1].i0 < L.in1) q++; continue; }
      if (g.res[o.sub] == R_PRE && g.kept[o.sub]) {
        // (vlhalf: lo pintado en el cuadro anterior, corrido con el post)
        const SkIRect d = g.dev[o.sub];
        const HL &h = g.hl[o.sub];
        auto mark = [&](const SkIRect &c) {
          int a0, a1, b0, b1;
          range(d.fLeft + c.fLeft, d.fLeft + c.fRight - 1, dnx_, a0, a1); range(d.fTop + c.fTop, d.fTop + c.fBottom - 1, dny_, b0, b1);
          for (int y = b0; y <= b1; y++) for (int x = a0; x <= a1; x++) on[static_cast<size_t>(y) * dnx_ + x] = 1;
        };
        if (h.hasCells) for (const SkIRect &c : h.cells) mark(c); else mark(SkIRect::MakeWH(d.width(), d.height()));
        while (q + 1 < g.ops.size() && g.ops[q + 1].i0 < L.in1) q++;
      }
      continue;  // (si no, lo de adentro)
    }
    if (o.kind == K_LOW) continue;
    for (const LowI &L : g.lows) if (o.i0 >= L.in0 && o.i0 < L.in1) pad = 8;  // (dos texels de la de baja resolución)
    SkRect r;
    if (!opBounds(g, o.k * OPS, r, true)) continue;
    double x0 = r.fLeft * dpr - pad, y0 = r.fTop * dpr - pad, x1 = r.fRight * dpr + pad, y1 = r.fBottom * dpr + pad;
    // (lo que lo recorta: la tarjeta y sus contenedores)
    double cx0 = -1e6, cy0 = -1e6, cx1 = 1e6, cy1 = 1e6;
    auto clip = [&](const std::array<double, 4> &c) { cx0 = std::max(cx0, c[0] - 1); cy0 = std::max(cy0, c[1] - 1); cx1 = std::min(cx1, c[2] + 1); cy1 = std::min(cy1, c[3] + 1); };
    if ((o.fl & F_CARD) && hasCard) clip(card);
    Quad4 cq[3];
    for (int k = 0, n = contQ(g, o, cq); k < n; k++) clip(bounds(cq[k]));
    x0 = std::max(x0, cx0); y0 = std::max(y0, cy0); x1 = std::min(x1, cx1); y1 = std::min(y1, cy1);
    if (x1 <= x0 || y1 <= y0) continue;
    int a0, a1, b0, b1;
    range(x0, x1, dnx_, a0, a1); range(y0, y1, dny_, b0, b1);
    bool full = true;
    for (int y = b0; y <= b1 && full; y++) for (int x = a0; x <= a1; x++) if (!on[static_cast<size_t>(y) * dnx_ + x]) { full = false; break; }
    if (full) continue;
    if (!opPrims(g, o, s, pp, ps)) continue;
    for (size_t k = 0; k < ps.size(); k++) {
      const size_t e = k + 1 < ps.size() ? ps[k + 1] : pp.size();
      poly.assign(pp.begin() + static_cast<long>(ps[k]), pp.begin() + static_cast<long>(e));
      for (auto &p : poly) { p.x = static_cast<float>(p.x * dpr); p.y = static_cast<float>((p.y + g.top) * dpr); }
      for (int y = b0; y <= b1; y++) {
        clipRect(poly, -1e9, y * DCS - pad, 1e9, (y + 1) * DCS + pad, band);
        if (band.empty()) continue;
        double u0 = 1e9, u1 = -1e9;
        for (auto &p : band) { u0 = std::min<double>(u0, p.x); u1 = std::max<double>(u1, p.x); }
        int c0, c1;
        range(std::max(u0 - pad, x0), std::min(u1 + pad, x1), dnx_, c0, c1);
        for (int x = c0; x <= c1; x++) on[static_cast<size_t>(y) * dnx_ + x] = 1;
      }
    }
  }
}
// los posts desvanecidos: después de lo suyo y antes del que sigue, el Fondo encima, con lo que les falta de opacidad
bool desvSeg(PostGeo &g, int s, const std::vector<uint8_t> &on, const std::vector<uint8_t> &before, Seg &out) {
  (void)s;
  Engine &E = Engine::get();
  const double dpr = E.dpr;
  const int W = static_cast<int>(std::ceil(E.vw * dpr)), H = static_cast<int>(std::ceil(E.vh * dpr));
  const float a = static_cast<float>(1 - g.fade);
  const uint32_t seq = g.seqBase + static_cast<uint32_t>(g.P->ops.size() / OPS) + 1;
  const size_t f0 = dv.size();
  // (los tramos seguidos de cada fila; el mismo en la de abajo, en un solo rectángulo)
  struct Run { int x0, x1, y0; };
  std::vector<Run> open, now;
  auto quad = [&](const Run &r, int y1) {
    const double X[2] = {r.x0 * DCS / dpr, std::min(W, r.x1 * DCS) / dpr}, Y[2] = {r.y0 * DCS / dpr, std::min(H, y1 * DCS) / dpr};
    w16_.desvPx += (X[1] - X[0]) * (Y[1] - Y[0]) * dpr * dpr;
    const int ix[6][2] = {{0, 0}, {1, 0}, {1, 1}, {0, 0}, {1, 1}, {0, 1}};
    for (auto &c : ix) {
      vkc::DV v{};
      v.pos[0] = static_cast<float>(X[c[0]]); v.pos[1] = static_cast<float>(Y[c[1]]);
      v.uv[0] = static_cast<float>((desvR_.rx + 1 + (X[c[0]] - desvR_.x0) * desvR_.den) / lowW);
      v.uv[1] = static_cast<float>((desvR_.ry + 1 + (Y[c[1]] - desvR_.y0) * desvR_.den) / lowH);
      v.col[0] = v.col[1] = v.col[2] = v.col[3] = a;
      v.info[0] = 4;  // S_LOW
      v.info[3] = seq;
      dv.push_back(v);
    }
  };
  for (int y = 0; y <= dny_; y++) {
    now.clear();
    for (int x = 0; y < dny_ && x < dnx_;) {
      const size_t at = static_cast<size_t>(y) * dnx_;
      if (!on[at + x]) { x++; continue; }
      int e = x;
      while (e < dnx_ && on[at + e]) { if (!before.empty() && before[at + e]) { w16_.over++; if (snapping) desvOver_.push_back(SkIRect::MakeXYWH(e * DCS, y * DCS, DCS, DCS)); } e++; }
      Run r{x, e, y};
      for (const Run &o : open) if (o.x0 == x && o.x1 == e) r.y0 = o.y0;
      now.push_back(r);
      x = e;
    }
    for (const Run &o : open) {
      bool on2 = false;
      for (const Run &r : now) on2 = on2 || (r.x0 == o.x0 && r.x1 == o.x1);
      if (!on2) quad(o, y);
    }
    open.swap(now);
  }
  if (dv.size() == f0) return false;
  out = Seg();
  out.t = 5;
  out.first = static_cast<uint32_t>(f0);
  out.count = static_cast<uint32_t>(dv.size() - f0);
  w16_.desvPosts++;
  return true;
}
// los posts de la pasada principal en su orden; con vdesv, cada uno desvanecido con su repintado después
void mainDesv(int s) {
  Engine &E = Engine::get();
  const auto t0 = Clock::now();
  double ms = 0;
  std::vector<uint8_t> acc, on;
  const size_t n = mainOrd_.size();
  auto ext = [&](const PostGeo &g, double &a, double &b) {
    const int i = g.P->i;
    a = g.top - g.P->ovTop; b = g.top + (E.rs[2 * i + 1] - E.rs[2 * i]) + g.P->ovBottom;
  };
  for (size_t k = 0; k < n; k++) {
    if (!mainOrd_[k].g) continue;
    PostGeo &g = *mainOrd_[k].g;
    emitRange(g, g.iOff, g.iOff + g.iN, mainSegs, 0, 0);
    // (sus celdas hacen falta si se desvanece o si lo pisa uno que viene después y se desvanece)
    bool need = g.desv;
    double a, b, c, d;
    ext(g, a, b);
    for (size_t q = k + 1; q < n && !need; q++) {
      if (!mainOrd_[q].g || !mainOrd_[q].g->desv) continue;
      ext(*mainOrd_[q].g, c, d);
      need = c < b && d > a;
    }
    if (!need) continue;
    desvTouch(g, s, on);
    if (g.desv) {
      Seg sg;
      if (desvSeg(g, s, on, acc, sg)) mainSegs.push_back(sg);
    }
    if (acc.empty()) acc = on;
    else for (size_t q = 0; q < acc.size(); q++) acc[q] |= on[q];
  }
  ms = msSince(t0);
  w16_.msDesv += ms;
}

// ---------- el registro ----------
// vértices y pedazos (polígonos) de los índices [a, b) de un post
static void countGeo(const PostGeo &g, uint32_t a, uint32_t b, double &v, double &p) {
  auto at = [&](uint32_t i) { return std::lower_bound(g.cum.begin(), g.cum.end(), i, [](const std::array<uint32_t, 3> &c, uint32_t x) { return c[0] < x; }); };
  const auto x = at(a), y = at(b);
  if (x == g.cum.end() || y == g.cum.end()) return;
  v += (*y)[1] - (*x)[1];
  p += (*y)[2] - (*x)[2];
}
void log16(Engine::FR &F) {
  Engine &E = Engine::get();
  const double scr = static_cast<double>(E.vw) * E.dpr * E.vh * E.dpr;
  F.verts = static_cast<float>(fc_.verts16); F.polys = static_cast<float>(fc_.polys16); F.idx = static_cast<float>(fc_.idx);
  F.cores = static_cast<int16_t>(w16_.cores); F.holes = static_cast<int16_t>(w16_.holes);
  F.cutScr = static_cast<float>(w16_.cutPx / scr); F.desvScr = static_cast<float>(w16_.desvPx / scr);
  F.desvPosts = static_cast<int16_t>(w16_.desvPosts); F.desvNo = static_cast<int16_t>(w16_.desvNo); F.over = static_cast<int16_t>(std::min(32000, w16_.over));
  F.msCore = static_cast<float>(w16_.msCore); F.msFondo = static_cast<float>(w16_.msFondo); F.msDesv = static_cast<float>(w16_.msDesv);
}
std::string extra16() const {
  char b[260];
  std::snprintf(b, sizeof b, ",\"p16\":{\"nucleos\":%d,\"fondo\":%.3f,\"desvPosts\":%d,\"desvNo\":%d,\"solapadas\":%d,\"verts\":%.0f,\"pedazos\":%.0f", w16_.cores,
                w16_.cutPx / (static_cast<double>(snapW) * snapH), w16_.desvPosts, w16_.desvNo, w16_.over, fc_.verts16, fc_.polys16);
  std::string o = b;
  o += ",\"solape\":[";
  for (size_t k = 0; k < desvOver_.size(); k++) o += (k ? ",[" : "[") + std::to_string(desvOver_[k].fLeft) + "," + std::to_string(desvOver_[k].fTop) + "]";
  o += "],\"posts\":[";
  for (size_t k = 0; k < desvPosts_.size(); k++) { std::snprintf(b, sizeof b, "%s[%.1f,%.1f,%.4f]", k ? "," : "", desvPosts_[k][0], desvPosts_[k][1], desvPosts_[k][2]); o += b; }
  return o + "]}";
}
