// (decimoctava prueba, X_TAPA) Lo que después tapa una figura opaca, sin pintar. Va adentro de VkR (la incluye SpikeVk18.h).
//
// Con un post enfocado del todo, del 30 al 36 % de lo que pinta la pasada principal en Toda extrema queda debajo de figuras
// opacas que vienen después. Acá se recorre la pasada de adelante hacia atrás con una grilla de celdas de 17 × 16 px de la
// pantalla (cada fila, un número de 64 bits): cada figura opaca anota las celdas que cubre enteras, y cada operación se corta en
// los rectángulos de celdas donde se ve algo. Los cortes caen siempre entre dos píxeles: ninguno queda sin pintar ni se pinta
// dos veces. (vnucleo buscaba lo mismo con una imagen de profundidad, que costaba más de lo que ahorraba.)
static constexpr int TCW = 17, TCH = 16, TRW = 176;
struct Op18T { const OpI *o; PostGeo *g; int i0, i1; uint32_t r0 = 0, rn = 0; int st = 0; };  // (st: 0 entera, 1 cortada, 2 no se ve)
struct Rt18 { double x0, y0, x1, y1; };
struct Vt18 { double X, Y; float x, y, w, c = 0; };  // (px de la pantalla, y lo que trae el vértice; c: la cobertura de la tarjeta, X_CARDV)
static constexpr double PART_[3] = {3, 24, 0};
double parT_[3] = {3, 24, 0};  // (cuántas celdas vale un rectángulo más; cuántas hay que ahorrar para cortar una operación)
std::vector<Op18T> ot18_;
std::vector<Rt18> rt18_;
std::vector<Vt18> vp18_, cA18_;
std::vector<uint32_t> pl18_, tI18_;
std::vector<vkc::SV> tV18_;
uint64_t cov18_[TRW], um18_[TRW], ub18_[TRW], ui18_[TRW], cd18_[TRW];
int covA_ = TRW, covB_ = -1, filasT_ = 0;
uint64_t colsT_ = 0;  // (las columnas que caen en la pantalla)
const PostGeo *cdG_ = nullptr;
uint64_t vezT_ = 0;
bool tapaOn_ = false;

static uint64_t entre18(double a, double b) {  // (las columnas de la a a la b, inclusive)
  if (b < 0 || a >= 64 || a > b) return 0;
  const int i = a < 0 ? 0 : static_cast<int>(a), j = b >= 63 ? 63 : static_cast<int>(b);
  return (~0ull << i) & (~0ull >> (63 - j));
}
// Las filas de un polígono (en px): en ub18_, las celdas que toca algún lado; en ui18_, las que tienen el centro adentro. Las
// que toca el polígono son la suma de las dos; las que cubre enteras, las de ui18_ que no están en ub18_
template <class F> bool filas18(size_t n, F &&pt, int &ra, int &rb) {
  double y0 = 1e300, y1 = -1e300;
  for (size_t k = 0; k < n; k++) { double x, y; pt(k, x, y); y0 = std::min(y0, y); y1 = std::max(y1, y); }
  if (!(y1 > 0) || !(y0 < filasT_ * TCH)) return false;
  ra = std::max(0, static_cast<int>(std::floor(y0 / TCH)));
  rb = std::min(filasT_ - 1, static_cast<int>(std::floor(y1 / TCH)));
  for (int r = ra; r <= rb; r++) ub18_[r] = ui18_[r] = 0;
  double ax, ay, bx, by;
  pt(n - 1, ax, ay);
  for (size_t k = 0; k < n; k++, ax = bx, ay = by) {
    pt(k, bx, by);
    // (siempre de arriba hacia abajo: un lado compartido da lo mismo de los dos lados)
    const bool sw = ay > by;
    const double x0 = sw ? bx : ax, h0 = sw ? by : ay, x1 = sw ? ax : bx, h1 = sw ? ay : by;
    if (h1 < 0 || h0 >= filasT_ * TCH) continue;
    const int q0 = std::max(ra, static_cast<int>(std::floor(h0 / TCH))), q1 = std::min(rb, static_cast<int>(std::floor(h1 / TCH)));
    const double dx = h1 > h0 ? (x1 - x0) / (h1 - h0) : 0;
    for (int r = q0; r <= q1; r++) {
      const double t0 = r * TCH, t1 = t0 + TCH, c = t0 + TCH * 0.5;
      double u = h0 >= t0 ? x0 : x0 + (t0 - h0) * dx, v = h1 <= t1 ? x1 : x0 + (t1 - h0) * dx;
      if (u > v) std::swap(u, v);
      ub18_[r] |= entre18(std::floor(u / TCW), std::floor(v / TCW));
      if (h0 <= c && c < h1) ui18_[r] ^= entre18(std::floor((x0 + (c - h0) * dx) / TCW + 0.5), 63);
    }
  }
  return true;
}
// los polígonos de un pedazo: sus vértices en px y, en pl18_, cada uno (cuántos y cuáles). Los triángulos seguidos de un mismo
// abanico se juntan si dan un polígono convexo y con la misma cobertura
void polisT18(const Item &it, const It18 &X, const Dst18 &D) {
  const uint32_t *I = si_.get() + it.first;
  const OpI &o = *it.o;
  const double kx = D.W / 2, ky = D.H / 2;
  const Af m{X.pos.a * kx, X.pos.b * ky, X.pos.c * kx, X.pos.d * ky, (X.pos.e + 1) * kx, (X.pos.f + 1) * ky};
  vp18_.resize(X.v1 - X.v0 + 1);
  for (size_t k = 0; k < vp18_.size(); k++) {
    const vkc::SV &S = sv_[X.v0 + k];
    float x = S.a, y = S.b, w = S.w;
    if (X.fan) {
      const uint32_t v = S.ref >> 28;
      abanico18(o, v, X.fr, x, y);
      w = v == 3 ? 0.f : 1.f;
    }
    vp18_[k] = {m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f, x, y, w, static_cast<float>(S.ref & 0xFFFFu)};
  }
  pl18_.clear();
  size_t at = 0;
  double sg = 0;
  auto cr = [&](uint32_t a, uint32_t b, uint32_t c) {
    const Vt18 &A = vp18_[a], &B = vp18_[b], &C = vp18_[c];
    return (B.X - A.X) * (C.Y - A.Y) - (C.X - A.X) * (B.Y - A.Y);
  };
  for (uint32_t t = 0; t + 2 < it.count; t += 3) {
    const uint32_t a = I[t] - X.v0, b = I[t + 1] - X.v0, c = I[t + 2] - X.v0;
    const double z = cr(a, b, c);
    if (z == 0) continue;
    if (sg != 0 && z * sg > 0 && pl18_[at + 1] == a && pl18_.back() == b && vp18_[a].w == vp18_[c].w && vp18_[b].w == vp18_[c].w && (!X.tar || (vp18_[a].c == vp18_[c].c && vp18_[b].c == vp18_[c].c)) &&
        cr(pl18_[pl18_.size() - 2], b, c) * sg > 0 && cr(c, a, pl18_[at + 2]) * sg > 0) {
      pl18_.push_back(c);
      pl18_[at]++;
      continue;
    }
    at = pl18_.size();
    sg = z;
    pl18_.push_back(3); pl18_.push_back(a); pl18_.push_back(b); pl18_.push_back(c);
  }
}
// los tramos de columnas de una fila donde se ve algo: los que no están tapados (H) y tienen algo de la operación (M)
template <class F> static int tramosT18(uint64_t H, uint64_t M, F &&cada) {
  int n = 0;
  for (uint64_t v = ~H; v;) {
    const int s = __builtin_ctzll(v);
    const uint64_t u = ~(v >> s);
    const int k = u ? __builtin_ctzll(u) : 64, e = std::min(63, s + k - 1);
    const uint64_t t = (~0ull << s) & (~0ull >> (63 - e));
    if (t & M) { n++; cada(s, e); }
    v &= ~t;
  }
  return n;
}
static int pop18(uint64_t v) { return __builtin_popcountll(v); }
// (p6 = 2) en lugar de la grilla, un hueco solo por operación: lo que tapa de su rectángulo la figura que más tapa. Con eso
// alcanzan 4 rectángulos, y mirar son unas pocas cuentas por operación
std::vector<Rt18> nu18_;  // (el rectángulo opaco de cada figura que ya pasó, en px enteros)
// el rectángulo derecho más grande, con las proporciones de su caja, adentro de un polígono convexo
static bool dentro18(const std::vector<Vt18> &p, Rt18 &R) {
  double x0 = 1e300, x1 = -1e300, y0 = 1e300, y1 = -1e300, ar = 0;
  for (size_t i = 0; i < p.size(); i++) {
    const Vt18 &A = p[i], &B = p[i + 1 < p.size() ? i + 1 : 0];
    x0 = std::min(x0, A.X); x1 = std::max(x1, A.X); y0 = std::min(y0, A.Y); y1 = std::max(y1, A.Y);
    ar += A.X * B.Y - B.X * A.Y;
  }
  const double cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, sg = ar >= 0 ? 1 : -1;
  double s = 1;
  for (size_t i = 0; i < p.size(); i++) {
    const Vt18 &A = p[i], &B = p[i + 1 < p.size() ? i + 1 : 0];
    const double nx = -(B.Y - A.Y) * sg, ny = (B.X - A.X) * sg, d = nx * (cx - A.X) + ny * (cy - A.Y), al = std::fabs(nx) * hx + std::fabs(ny) * hy;
    if (al <= 0) continue;
    if (d <= 0) return false;
    s = std::min(s, d / al);
  }
  R = {std::ceil(cx - s * hx + 0.02), std::ceil(cy - s * hy + 0.02), std::floor(cx + s * hx - 0.02), std::floor(cy + s * hy - 0.02)};
  return R.x1 > R.x0 && R.y1 > R.y0;
}
void huecoT18(Op18T &T, const SkRect &b, const Dst18 &D) {
  const double x0 = std::max(0.0, std::floor(b.fLeft * D.k)), y0 = std::max(0.0, std::floor(b.fTop * D.k)), x1 = std::min(D.W, std::ceil(b.fRight * D.k)), y1 = std::min(D.H, std::ceil(b.fBottom * D.k));
  if (x1 <= x0 || y1 <= y0) return;
  double mejor = 0;
  const Rt18 *n = nullptr;
  for (const Rt18 &q : nu18_) {
    const double w = std::min(x1, q.x1) - std::max(x0, q.x0), h = std::min(y1, q.y1) - std::max(y0, q.y0);
    if (w > 0 && h > 0 && w * h > mejor) { mejor = w * h; n = &q; }
  }
  if (!n) return;
  if (mejor >= (x1 - x0) * (y1 - y0)) { T.st = 2; w16_.cutPx += mejor; return; }
  if (mejor < parT_[1] * TCW * TCH) return;
  constexpr double I = 1e9;
  T.st = 1;
  T.r0 = static_cast<uint32_t>(rt18_.size());
  if (n->y0 > y0) rt18_.push_back({-I, -I, I, n->y0});
  if (n->x0 > x0) rt18_.push_back({-I, n->y0, n->x0, n->y1});
  if (n->x1 < x1) rt18_.push_back({n->x1, n->y0, I, n->y1});
  if (n->y1 < y1) rt18_.push_back({-I, n->y1, I, I});
  T.rn = static_cast<uint32_t>(rt18_.size()) - T.r0;
  w16_.cutPx += mejor;
  w16_.holes++;
}
// un polígono convexo a la parte de adentro de otro (los dos en px)
std::vector<Vt18> cC18_;
void encierra18(std::vector<Vt18> &p, const double (*q)[2], int n) {
  double ar = 0;
  for (int i = 0; i < n; i++) { const double *a = q[i], *b = q[(i + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; }
  const double sg = ar >= 0 ? 1 : -1;
  for (int i = 0; i < n && p.size() >= 3; i++) {
    const double *a = q[i], *b = q[(i + 1) % n], nx = -(b[1] - a[1]) * sg, ny = (b[0] - a[0]) * sg;
    cC18_.clear();
    for (size_t j = 0; j < p.size(); j++) {
      const Vt18 &A = p[j], &B = p[j + 1 < p.size() ? j + 1 : 0];
      const double u = nx * (A.X - a[0]) + ny * (A.Y - a[1]), v = nx * (B.X - a[0]) + ny * (B.Y - a[1]);
      if (u >= 0) cC18_.push_back(A);
      if ((u < 0 && v > 0) || (u > 0 && v < 0)) { const double t = u / (u - v); cC18_.push_back({A.X + (B.X - A.X) * t, A.Y + (B.Y - A.Y) * t, 0, 0, 0}); }
    }
    p.swap(cC18_);
  }
}
// qué se ve de una operación, con lo que tapan las que vienen después
void veT18(Op18T &T, const Dst18 &D) {
  SkRect b = SkRect::MakeEmpty();
  for (int j = T.i0; j <= T.i1; j++) if (mainItems[j].o == T.o) une(b, mainItems[j].r);
  if (parT_[2] == 2) { huecoT18(T, b, D); return; }
  const double k = D.k;
  const int ra = std::max({covA_, 0, static_cast<int>(std::floor(std::max(-1e6, b.fTop * k) / TCH))});
  const int rb = std::min({covB_, filasT_ - 1, static_cast<int>(std::floor(std::min(1e6, b.fBottom * k) / TCH))});
  const uint64_t cols = entre18(std::floor(b.fLeft * k / TCW), std::floor(b.fRight * k / TCW));
  int h = 0;
  for (int r = ra; r <= rb; r++) h += pop18(cov18_[r] & cols);
  if (h < parT_[1]) return;
  // las celdas que toca: las de su rectángulo (alcanza, porque lo que se corta de más no deja ningún polígono). Con p6, las de
  // sus polígonos, que cuesta varias veces más
  int R0 = TRW, R1 = -1;
  if (parT_[2] == 0) {
    R0 = std::max(0, static_cast<int>(std::floor(std::max(-1e6, b.fTop * k) / TCH)));
    R1 = std::min(filasT_ - 1, static_cast<int>(std::floor(std::min(1e6, b.fBottom * k) / TCH)));
    const uint64_t cs = cols & colsT_;
    if (!cs || R1 < R0) return;
    if (h == (R1 - R0 + 1) * pop18(cs)) { T.st = 2; w16_.cutPx += static_cast<double>(h) * TCW * TCH; return; }
    for (int r = R0; r <= R1; r++) um18_[r] = cs;
  } else
  for (int j = T.i0; j <= T.i1; j++) {
    const Item &it = mainItems[j];
    if (it.o != T.o) continue;
    It18 X;
    if (!prepara18(it, D, X)) continue;
    polisT18(it, X, D);
    for (size_t p = 0; p < pl18_.size(); p += 1 + pl18_[p]) {
      const uint32_t *q = pl18_.data() + p + 1;
      int a, z;
      if (!filas18(pl18_[p], [&](size_t n, double &x, double &y) { x = vp18_[q[n]].X; y = vp18_[q[n]].Y; }, a, z)) continue;
      if (R1 < 0) { for (int r = a; r <= z; r++) um18_[r] = 0; R0 = a; R1 = z; }
      for (; R0 > a; ) um18_[--R0] = 0;
      for (; R1 < z; ) um18_[++R1] = 0;
      for (int r = a; r <= z; r++) um18_[r] |= ub18_[r] | ui18_[r];
    }
  }
  while (R0 <= R1 && !um18_[R0]) R0++;
  while (R1 >= R0 && !um18_[R1]) R1--;
  if (R1 < R0) return;
  int hid = 0, ve = 0;
  for (int r = R0; r <= R1; r++) { hid += pop18(um18_[r] & cov18_[r]); ve += pop18(um18_[r] & ~cov18_[r]); }
  if (!ve) { T.st = 2; w16_.cutPx += static_cast<double>(hid) * TCW * TCH; return; }
  if (hid < parT_[1]) return;
  // las filas, de a grupos con los mismos cortes: se juntan mientras lo que se pinta de más valga menos que cortar otra vez
  struct Gr { int a, b; uint64_t H, M; int e, n; };
  static thread_local std::vector<Gr> G;
  G.clear();
  auto nada = [](int, int) {};
  for (int r = R0; r <= R1; r++) {
    const uint64_t H = um18_[r] & cov18_[r], M = um18_[r];
    const int n = tramosT18(H, M, nada);
    if (!G.empty()) {
      Gr &g = G.back();
      const uint64_t H2 = g.H & H, M2 = g.M | M;
      const int e2 = g.e + (g.b - g.a + 1) * (pop18(g.H) - pop18(H2)) + pop18(H) - pop18(H2), n2 = tramosT18(H2, M2, nada);
      if (parT_[0] * n2 + e2 <= parT_[0] * (g.n + n) + g.e) { g = {g.a, r, H2, M2, e2, n2}; continue; }
    }
    G.push_back({r, r, H, M, 0, n});
  }
  int rects = 0, extra = 0;
  for (const Gr &g : G) { rects += g.n; extra += g.e; }
  if (hid - extra - parT_[0] * (rects - 1) < parT_[1]) return;
  T.st = 1;
  T.r0 = static_cast<uint32_t>(rt18_.size());
  // (los de una misma franja de filas van seguidos: itemT18 corta cada polígono a la franja una sola vez)
  for (size_t q = 0; q < G.size(); q++) {
    const Gr &g = G[q];
    const double y0 = q ? g.a * TCH : -1e9, y1 = q + 1 < G.size() ? (g.b + 1) * TCH : 1e9;
    tramosT18(g.H, g.M, [&](int s, int e) { rt18_.push_back({s ? s * static_cast<double>(TCW) : -1e9, y0, e < 63 ? (e + 1) * static_cast<double>(TCW) : 1e9, y1}); });
  }
  T.rn = static_cast<uint32_t>(rt18_.size()) - T.r0;
  w16_.cutPx += static_cast<double>(hid - extra) * TCW * TCH;
  w16_.holes++;
}
// lo que tapa entero una operación opaca, a la grilla
void nucleoT18(const Op18T &T, const Dst18 &D) {
  PostGeo &g = *T.g;
  const OpI &o = *T.o;
  if ((o.occ != 1 && o.occ != 2) || g.inst || o.node < -1 || !opaque16(g, o)) return;
  Prog &P = *g.P;
  const float *m = matOf(g, o);
  std::vector<Vt18> &p = cA18_;
  p.clear();
  auto pone = [&](double x, double y) { p.push_back({(m[0] * x + m[2] * y + m[4]) * D.k + D.ox, (m[1] * x + m[3] * y + m[5] + g.top) * D.k + D.oy, 0, 0, 0}); };
  if (o.occ == 1) {
    // (el borde de adentro del abanico)
    const double sd = std::sqrt(std::fabs(static_cast<double>(m[0]) * m[3] - static_cast<double>(m[1]) * m[2])), fr = 1 / (g.dpr * (sd != 0 ? sd : 1));
    for (const SkPoint &q : P.objs[o.spr].pts) { float x = q.fX, y = q.fY; abanico18(o, 2, fr, x, y); pone(x, y); }
  } else {
    if (!boxReady(P, o.spr)) return;
    const float *S = P.SPR.data() + o.spr * SS;
    for (size_t i = 2; i + 1 < o.occUV.size(); i += 2) pone(S[2] + o.occUV[i] * S[4], S[3] + o.occUV[i + 1] * S[5]);
  }
  if (p.size() < 3) return;
  double x0 = 1e300, x1 = -1e300, y0 = 1e300, y1 = -1e300;
  for (const Vt18 &v : p) { x0 = std::min(x0, v.X); x1 = std::max(x1, v.X); y0 = std::min(y0, v.Y); y1 = std::max(y1, v.Y); }
  if (x1 - x0 < TCW || y1 - y0 < TCH || x1 < 0 || x0 > D.W) return;
  if (parT_[2] == 2) {
    if ((x1 - x0) * (y1 - y0) < parT_[1] * TCW * TCH) return;
    if (o.fl & F_CARD) {
      const CardF C = cardOf(g);
      if (!C.ok) return;
      const double q[8][2] = {{C.X[1], C.Y[2]}, {C.X[2], C.Y[1]}, {C.X[3], C.Y[1]}, {C.X[4], C.Y[2]}, {C.X[4], C.Y[3]}, {C.X[3], C.Y[4]}, {C.X[2], C.Y[4]}, {C.X[1], C.Y[3]}};
      double z[8][2];
      for (int i = 0; i < 8; i++) {
        z[i][0] = (C.a * q[i][0] + C.c * q[i][1] + C.e) * D.k + D.ox;
        z[i][1] = (C.b * q[i][0] + C.d * q[i][1] + C.f + g.top) * D.k + D.oy;
      }
      encierra18(p, z, 8);
      if (p.size() < 3) return;
    }
    Rt18 R;
    if (dentro18(p, R) && (R.x1 - R.x0) * (R.y1 - R.y0) >= parT_[1] * TCW * TCH) { nu18_.push_back(R); w16_.cores++; }
    return;
  }
  int a, b;
  if ((o.fl & F_CARD) && cdG_ != &g) {
    // (lo de adentro de la tarjeta: sus esquinas, cortadas por la cuerda del arco)
    cdG_ = &g;
    std::memset(cd18_, 0, sizeof cd18_);
    const CardF C = cardOf(g);
    if (C.ok) {
      const double q[8][2] = {{C.X[1], C.Y[2]}, {C.X[2], C.Y[1]}, {C.X[3], C.Y[1]}, {C.X[4], C.Y[2]}, {C.X[4], C.Y[3]}, {C.X[3], C.Y[4]}, {C.X[2], C.Y[4]}, {C.X[1], C.Y[3]}};
      if (filas18(8, [&](size_t n, double &x, double &y) {
            x = (C.a * q[n][0] + C.c * q[n][1] + C.e) * D.k + D.ox;
            y = (C.b * q[n][0] + C.d * q[n][1] + C.f + g.top) * D.k + D.oy;
          }, a, b))
        for (int r = a; r <= b; r++) cd18_[r] = ui18_[r] & ~ub18_[r];
    }
  }
  if (!filas18(p.size(), [&](size_t n, double &x, double &y) { x = p[n].X; y = p[n].Y; }, a, b)) return;
  const bool card = (o.fl & F_CARD) != 0;
  int n = 0;
  for (int r = a; r <= b; r++) {
    const uint64_t c = ui18_[r] & ~ub18_[r] & (card ? cd18_[r] : ~0ull);
    if (!c) continue;
    n += pop18(c);
    cov18_[r] |= c;
    covA_ = std::min(covA_, r);
    covB_ = std::max(covB_, r);
  }
  if (n) w16_.cores++;
}
// la pasada principal, de adelante hacia atrás
void tapa18(const Dst18 &D) {
  tapaOn_ = false;
  if (!x18(X_TAPA) || D.W > 64 * TCW || D.H > TRW * TCH) return;
  bool algo = false;
  for (const PostGeo *g : vis) algo = algo || (!g->inst && g->focus >= 254.5 / 255);
  if (!algo) return;
  const auto t0 = Clock::now();
  filasT_ = std::min(TRW, static_cast<int>(std::ceil(D.H / TCH)));
  colsT_ = entre18(0, std::ceil(D.W / TCW) - 1);
  std::memset(cov18_, 0, sizeof cov18_);
  covA_ = TRW; covB_ = -1;
  cdG_ = nullptr;
  ot18_.clear(); rt18_.clear(); nu18_.clear();
  vezT_++;
  for (int i = 0; i < static_cast<int>(mainItems.size()); i++) {
    const Item &it = mainItems[i];
    if (!it.o) return;
    if (it.o->tv != vezT_) { it.o->tv = vezT_; it.o->ti = static_cast<int>(ot18_.size()); ot18_.push_back({it.o, it.g, i, i}); }
    else ot18_[it.o->ti].i1 = i;
  }
  for (int i = static_cast<int>(mainItems.size()) - 1; i >= 0; i--) {
    Op18T &T = ot18_[mainItems[i].o->ti];
    if (i == T.i1 && (covB_ >= covA_ || !nu18_.empty())) veT18(T, D);
    if (i == T.i0 && T.st != 2) nucleoT18(T, D);
  }
  tapaOn_ = true;
  w16_.msCore += msSince(t0);
}
// a un lado de una línea vertical (y: horizontal) que pasa entre dos píxeles; el punto nuevo sale siempre del extremo de afuera
// (dos polígonos vecinos dan el mismo). De p a q, que tiene lugar para n + 2; devuelve cuántos quedan
static int cortaT18(const Vt18 *p, int n, Vt18 *q, bool y, double c, double sg) {
  int m = 0;
  double a = sg * ((y ? p[0].Y : p[0].X) - c);
  const double a0 = a;
  for (int i = 0; i < n; i++) {
    const Vt18 &A = p[i], &B = p[i + 1 < n ? i + 1 : 0];
    const double b = i + 1 < n ? sg * ((y ? B.Y : B.X) - c) : a0;
    if (a >= 0) q[m++] = A;
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const Vt18 &O = a < 0 ? A : B, &N = a < 0 ? B : A;
      const double t = a < 0 ? a / (a - b) : b / (b - a);
      Vt18 &V = q[m++];
      V = {O.X + (N.X - O.X) * t, O.Y + (N.Y - O.Y) * t, static_cast<float>(O.x + (static_cast<double>(N.x) - O.x) * t),
           static_cast<float>(O.y + (static_cast<double>(N.y) - O.y) * t), static_cast<float>(O.w + (static_cast<double>(N.w) - O.w) * t), static_cast<float>(O.c + (static_cast<double>(N.c) - O.c) * t)};
      (y ? V.Y : V.X) = c;
    }
    a = b;
  }
  return m < 3 ? 0 : m;
}
void ponT18(const Vt18 *p, int n, uint32_t ref) {
  const uint32_t b = static_cast<uint32_t>(tV18_.size());
  const bool cob = (ref >> 28) == 8;
  tV18_.resize(b + static_cast<size_t>(n));
  vkc::SV *v = tV18_.data() + b;
  for (int i = 0; i < n; i++) v[i] = {p[i].x, p[i].y, cob ? (8u << 28) | static_cast<uint32_t>(p[i].c + 0.5f) : ref, p[i].w};
  const size_t k = tI18_.size();
  tI18_.resize(k + 3 * static_cast<size_t>(n - 2));
  uint32_t *I = tI18_.data() + k;
  for (int i = 2; i < n; i++) { *I++ = b; *I++ = b + static_cast<uint32_t>(i) - 1; *I++ = b + static_cast<uint32_t>(i); }
}
// un pedazo de una operación cortada
void itemT18(std::vector<Dr18> &L, const Item &it, const Dst18 &D, const Rt18 *R, uint32_t rn) {
  It18 X;
  if (!prepara18(it, D, X)) return;
  polisT18(it, X, D);
  tV18_.clear(); tI18_.clear();
  const uint32_t ref = sv_[X.v0].ref;
  constexpr int NP = 96;  // (lados, como mucho)
  Vt18 b0[NP + 8], b1[NP + 8], b2[NP + 8], b3[NP + 8], b4[NP + 8];
  for (size_t p = 0; p < pl18_.size(); p += 1 + pl18_[p]) {
    const uint32_t *q = pl18_.data() + p + 1;
    const int n = static_cast<int>(pl18_[p]);
    if (n > NP) { if (!it.gem) item18(L, it, D); return; }  // (no pasa: entera)
    double x0 = 1e300, x1 = -1e300, y0 = 1e300, y1 = -1e300;
    for (int k = 0; k < n; k++) { const Vt18 &v = vp18_[q[k]]; b0[k] = v; x0 = std::min(x0, v.X); x1 = std::max(x1, v.X); y0 = std::min(y0, v.Y); y1 = std::max(y1, v.Y); }
    if (x1 <= 0 || y1 <= 0 || x0 >= D.W || y0 >= D.H) continue;
    for (uint32_t k = 0; k < rn;) {
      // la franja [k, e) de filas
      const Rt18 &f = R[k];
      uint32_t e = k + 1;
      while (e < rn && R[e].y0 == f.y0) e++;
      if (y1 <= f.y0 || y0 >= f.y1) { k = e; continue; }
      const Vt18 *A = b0;
      int m = n;
      double fx0 = x0, fx1 = x1;
      if (y0 < f.y0) { m = cortaT18(A, m, b1, true, f.y0, 1); A = b1; }
      if (m && y1 > f.y1) { m = cortaT18(A, m, b2, true, f.y1, -1); A = b2; }
      if (m && A != b0) {
        fx0 = 1e300; fx1 = -1e300;
        for (int i = 0; i < m; i++) { fx0 = std::min(fx0, A[i].X); fx1 = std::max(fx1, A[i].X); }
      }
      for (; m && k < e; k++) {
        const Rt18 &r = R[k];
        if (fx1 <= r.x0 || fx0 >= r.x1) continue;
        const Vt18 *C = A;
        int c = m;
        if (fx0 < r.x0) { c = cortaT18(C, c, b3, false, r.x0, 1); C = b3; }
        if (c && fx1 > r.x1) { c = cortaT18(C, c, b4, false, r.x1, -1); C = b4; }
        if (c) ponT18(C, c, ref);
      }
      k = e;
    }
  }
  if (tI18_.empty()) return;
  const Corte18 K{tV18_.data(), tI18_.data(), static_cast<uint32_t>(tV18_.size()), static_cast<uint32_t>(tI18_.size())};
  saca18(L, it, X, it.feat, &K);
}
