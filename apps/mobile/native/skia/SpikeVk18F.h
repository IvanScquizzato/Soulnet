// (decimoctava prueba, ficha "fondo") el Fondo de la pantalla, la pasada a baja resolución y el armado de los pasos. Va
// adentro de VkR (la incluye SpikeVk18.h, antes de SpikeVk18V.h).
//
// X_FBANDAS: lo del Fondo a baja resolución, de a bandas de filas. Son unas 8 capas del tamaño de la pantalla, una encima de
//   otra, en una pasada que pinta directo a la memoria: cada capa vuelve a traer y a guardar lo mismo. Con una banda que
//   entra en la memoria rápida de color (64 KB), las capas de la banda se mezclan ahí. Los mismos dibujos en el mismo orden,
//   con otro recorte.
// X_FTAPADO: lo que queda debajo de la figura opaca que cubre la tarjeta (la de vfondoc) no se pinta en la baja resolución.
// X_FLISO: un rectángulo opaco que tapa la pantalla entera no se pinta: es el color con el que se limpia la pantalla.
// X_FMARGEN: la mezcla de dos pasos, sin los bordes donde la máscara vale 0 (8 lados en lugar de 4).
// X_FOPACO: con ese rectángulo, la copia del Fondo a la pantalla (y él mismo en la baja resolución) va sin mezclar. No
//   sirve junto con X_FLISO.
// X_FJUNTA: los pasos de varias figuras por cuadro, hasta 60.000 celdas (para el desenfoque de 9 lecturas).
// (del bit 24 para arriba: los de abajo los van usando los demás cambios)
enum : uint32_t { X_FTAPADO = 1u << 24, X_FLISO = 1u << 25, X_FMARGEN = 1u << 26, X_FBANDAS = 1u << 27, X_FOPACO = 1u << 28, X_FJUNTA = 1u << 29 };

// ---------- las cuentas ----------
struct R18 { int x0 = 0, y0 = 0, x1 = 0, y1 = 0; };
static double area18(const R18 &r) { return r.x1 > r.x0 && r.y1 > r.y0 ? static_cast<double>(r.x1 - r.x0) * (r.y1 - r.y0) : 0; }
static R18 corta18(const R18 &a, const R18 &b) { return {std::max(a.x0, b.x0), std::max(a.y0, b.y0), std::min(a.x1, b.x1), std::min(a.y1, b.y1)}; }
// r sin t, en rectángulos que no se pisan
static void quita18(const R18 &r, const R18 &t, std::vector<R18> &out) {
  const R18 c = corta18(r, t);
  if (area18(c) <= 0) { out.push_back(r); return; }
  for (const R18 &q : {R18{r.x0, r.y0, r.x1, c.y0}, R18{r.x0, c.y0, c.x0, c.y1}, R18{c.x1, c.y0, r.x1, c.y1}, R18{r.x0, c.y1, r.x1, r.y1}})
    if (area18(q) > 0) out.push_back(q);
}
// r en filas de como mucho `celdas` px, cortadas en múltiplos de 8 px de la textura
static void filas18(const R18 &r, int celdas, std::vector<R18> &out) {
  const int h = std::max(8, (celdas / std::max(1, r.x1 - r.x0)) & ~7);
  for (int y = r.y0; y < r.y1;) {
    const int z = std::min(r.y1, (y + h) & ~7);
    out.push_back({r.x0, y, r.x1, z});
    y = z;
  }
}
// el rectángulo derecho más grande, con el mismo centro, que entra en el rectángulo r girado por m (como en cutFondo)
static bool recto18(const double *m, const double *r, double *o) {
  const double det = m[0] * m[3] - m[1] * m[2];
  if (std::fabs(det) < 1e-9) return false;
  const double ia = std::fabs(m[3] / det), ib = std::fabs(m[1] / det), ic = std::fabs(m[2] / det), id = std::fabs(m[0] / det);
  const double hx = (r[2] - r[0]) / 2, hy = (r[3] - r[1]) / 2, lx = (r[0] + r[2]) / 2, ly = (r[1] + r[3]) / 2;
  if (hx <= 0 || hy <= 0) return false;
  double A = 0, B = 0;  // (entra si ia A + ic B <= hx y si ib A + id B <= hy)
  auto prueba = [&](double a, double b) {
    if (a > 0 && b > 0 && ia * a + ic * b <= hx * (1 + 1e-9) && ib * a + id * b <= hy * (1 + 1e-9) && a * b > A * B) { A = a; B = b; }
  };
  const double k = ia * id - ic * ib;
  if (std::fabs(k) > 1e-12) prueba((hx * id - ic * hy) / k, (ia * hy - ib * hx) / k);
  if (ia > 0 && ic > 0) prueba(hx / (2 * ia), hx / (2 * ic));
  if (ib > 0 && id > 0) prueba(hy / (2 * ib), hy / (2 * id));
  if (!(A > 0)) return false;
  const double cx = m[0] * lx + m[2] * ly + m[4], cy = m[1] * lx + m[3] * ly + m[5];
  o[0] = cx - A; o[1] = cy - B; o[2] = cx + A; o[3] = cy + B;
  return true;
}
// las 8 direcciones de la malla de los pasos, en fracciones de la caja
static constexpr int DIR18[8][2] = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}, {1, 1}, {1, -1}, {-1, 1}, {-1, -1}};
// hasta dónde llega la máscara de un paso en cada dirección: la figura (P, puntos en celdas) y 8 celdas más en cada eje. El
// desenfoque son dos pasadas (a lo ancho y a lo alto) de 8 celdas; la última pesa 0,00095 (0,24 de un nivel; las dos puntas,
// 0,49), así que cada pasada se guarda en 0 desde la octava, y la lectura con filtro suma menos de una celda
template <typename PT> static void apoyo18(const std::vector<PT> &P, double nx, double ny, float *ap) {
  for (int k = 0; k < 8; k++) {
    double h = -1e9;
    for (const PT &p : P) h = std::max(h, p.x / nx * DIR18[k][0] + p.y / ny * DIR18[k][1]);
    ap[k] = static_cast<float>(h + 8 * (std::abs(DIR18[k][0]) / nx + std::abs(DIR18[k][1]) / ny) + 1e-6);
  }
}
// la caja (de 0 a 1) cortada por las 8 direcciones: un polígono convexo
template <typename PT> static void malla18(const float *a, const float *b, std::vector<PT> &P, std::vector<PT> &Q) {
  P.assign({PT{0, 0}, PT{1, 0}, PT{1, 1}, PT{0, 1}});
  for (int k = 0; k < 8 && P.size() >= 3; k++) {
    const double h = std::max(a[k], b[k]);
    Q.clear();
    for (size_t i = 0; i < P.size(); i++) {
      const PT &p = P[i], &q = P[(i + 1) % P.size()];
      const double dp = p.x * DIR18[k][0] + p.y * DIR18[k][1] - h, dq = q.x * DIR18[k][0] + q.y * DIR18[k][1] - h;
      if (dp <= 0) Q.push_back(p);
      if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const double t = dp / (dp - dq); Q.push_back({p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t}); }
    }
    P.swap(Q);
  }
}

// ---------- lo que usa el renderer ----------
struct PF18 { double x, y; };
bool margen18_ = false;    // (cómo estaba X_FMARGEN en el cuadro anterior)
bool liso18_ = false;      // (X_FLISO) la pantalla se limpia con lisoC_
float lisoC_[3] = {0, 0, 0};
std::vector<VkRect2D> bandas_;  // (los recortes de este cuadro: una marca de drLow_ con vb = 1 dice cuál)
// (52 KB de la textura de baja resolución; y cuántos dibujos como mucho: desde 40 a 50, el driver pinta por mosaicos)
static constexpr int CELDAS18 = 13312;
static constexpr size_t DIBUJOS18 = 36;
// ¿un rectángulo opaco tapa toda la pantalla con la cobertura llena? (desenfocado, llega a 255 a 3,6 desvíos del borde; y la
// copia de la baja resolución lee hasta 1,5 px de allá afuera de la pantalla)
bool lleno18(const MEl &f, const float *M, double RW, double RH) const {
  const Engine &E = Engine::get();
  const double s = f.soft * (RW + RH) / 8, hx = (f.w + f.soft) * RW / 2, hy = (f.h + f.soft) * RH / 2;
  const double det = static_cast<double>(M[0]) * M[3] - static_cast<double>(M[1]) * M[2];
  if (std::fabs(det) < 1e-9) return false;
  const double o = f.soft > 0.001 ? 2.5 : 0, m = f.soft > 0.001 ? 3.6 * s + 1 : -1e-4;
  for (int k = 0; k < 4; k++) {
    const double dx = (k == 1 || k == 2 ? E.vw + o : -o) - M[4], dy = (k > 1 ? E.vh + o : -o) - M[5];
    if (std::fabs((M[3] * dx - M[2] * dy) / det) > hx - m || std::fabs((-M[1] * dx + M[0] * dy) / det) > hy - m) return false;
  }
  return true;
}
// los dibujos de un tramo del Fondo (desde d0), repetidos con cada recorte: sin lo que tapan las tarjetas (X_FTAPADO) y de a
// bandas (X_FBANDAS)
void bandas18(size_t d0, const LowRun &R) {
  const std::vector<Dr18> D0(drLow_.begin() + static_cast<long>(d0), drLow_.end());
  if (D0.empty()) return;
  const R18 S{std::max(0, R.rx), std::max(0, R.ry), std::max(0, R.rx) + R.w, std::max(0, R.ry) + R.h};
  std::vector<R18> L{S}, N;
  if (x18(X_FTAPADO) && !Engine::get().cfg.vdesv) {
    std::vector<R18> T;
    const double bx = R.rx + 1 - R.x0 * R.den, by = R.ry + 1 - R.y0 * R.den;
    for (PostGeo *g : vis) {
      Hole16 H;
      double o[4];
      if (g->inst || !holeOf(*g, H) || !recto18(H.m, H.r, o)) continue;
      // (achicado 2 px: la copia lee el px de al lado)
      const R18 t = corta18(S, {static_cast<int>(std::ceil(std::max(-1e6, o[0] * R.den + bx))) + 2, static_cast<int>(std::ceil(std::max(-1e6, o[1] * R.den + by))) + 2,
                                static_cast<int>(std::floor(std::min(1e6, o[2] * R.den + bx))) - 2, static_cast<int>(std::floor(std::min(1e6, o[3] * R.den + by))) - 2});
      if (area18(t) >= 0.03 * area18(S)) T.push_back(t);
    }
    std::sort(T.begin(), T.end(), [](const R18 &a, const R18 &b) { return area18(a) > area18(b); });
    for (const R18 &t : T) {
      N.clear();
      for (const R18 &r : L) quita18(r, t, N);
      if (d0 + N.size() * D0.size() > DIBUJOS18) break;
      L.swap(N);
    }
  }
  if (x18(X_FBANDAS)) {
    std::sort(L.begin(), L.end(), [](const R18 &a, const R18 &b) { return a.y0 != b.y0 ? a.y0 < b.y0 : a.x0 < b.x0; });
    N.clear();
    for (const R18 &r : L) filas18(r, CELDAS18, N);
    if (d0 + N.size() * D0.size() <= DIBUJOS18) L.swap(N);
  }
  if (L.size() == 1 && area18(L[0]) == area18(S)) return;
  drLow_.resize(d0);
  for (const R18 &r : L) {
    drLow_.push_back({NONE, 1, static_cast<uint32_t>(bandas_.size()), 0});
    bandas_.push_back({{r.x0, r.y0}, {static_cast<uint32_t>(r.x1 - r.x0), static_cast<uint32_t>(r.y1 - r.y0)}});
    drLow_.insert(drLow_.end(), D0.begin(), D0.end());
  }
}

// ---------- lo de adentro de un elemento, recortado en la CPU ----------
// Con X_VERT el cuadro no usa el stencil: los triángulos de lo de adentro se cortan con la forma de cada contenedor abierto
// (zonas18_, uno por nivel; SpikeRecorte18.h). Queda en lo guardado del elemento: si está quieto, se hace una sola vez.
bool rec18On_ = false;
std::vector<rec18::Zona> zonas18_;
size_t nz18_ = 0;
std::vector<rec18::P2> zp18_;
std::vector<vkc::DV> rT18_;
std::vector<FV> rP18_, rX18_[8], rY18_;
std::vector<double> rD18_;
void abre18R(const std::vector<SkPoint> &pp, const float *K) {
  zp18_.clear();
  for (const SkPoint &p : pp) {
    // (los mismos números que iban al stencil)
    const float x = K[0] * p.fX + K[2] * p.fY + K[4], y = K[1] * p.fX + K[3] * p.fY + K[5];
    zp18_.push_back({x, y});
  }
  if (zonas18_.size() <= nz18_) zonas18_.resize(nz18_ + 1);
  rec18::arma(zp18_, zonas18_[nz18_++]);
}
static FV medioR18(const FV &P, const FV &Q, double t) {
  FV r = P;
  r.x = P.x + (Q.x - P.x) * t; r.y = P.y + (Q.y - P.y) * t;
  auto L = [&](float a, float b) { return static_cast<float>(a + (static_cast<double>(b) - a) * t); };
  for (int k = 0; k < 2; k++) r.v.uv[k] = L(P.v.uv[k], Q.v.uv[k]);
  for (int k = 0; k < 4; k++) { r.v.col[k] = L(P.v.col[k], Q.v.col[k]); r.v.x[k] = L(P.v.x[k], Q.v.x[k]); }
  return r;
}
void nivel18(Chunk &C, std::vector<FV> &p, size_t z) {
  if (p.size() < 3) return;
  if (z == nz18_) {
    for (FV &f : p) { f.v.pos[0] = static_cast<float>(f.x); f.v.pos[1] = static_cast<float>(f.y); }
    fanF(p, false, 0, C.v);
    return;
  }
  double x0 = 1e30, y0 = 1e30, x1 = -1e30, y1 = -1e30;
  for (const FV &f : p) { x0 = std::min(x0, f.x); x1 = std::max(x1, f.x); y0 = std::min(y0, f.y); y1 = std::max(y1, f.y); }
  for (const rec18::Pieza &q : zonas18_[z].z) {
    if (q.x1 <= x0 || q.x0 >= x1 || q.y1 <= y0 || q.y0 >= y1) continue;
    std::vector<FV> &t = rX18_[z];
    t = p;
    rec18::corta(t, rY18_, rD18_, q, medioR18);
    nivel18(C, t, z + 1);
  }
}
void dentro18(Chunk &C, size_t a) {
  rT18_.assign(C.v.begin() + static_cast<long>(a), C.v.end());
  C.v.resize(a);
  auto put = [](const vkc::DV &v) { FV f; f.v = v; f.x = v.pos[0]; f.y = v.pos[1]; return f; };
  std::vector<FV> &poly = rP18_;
  poly.clear();
  for (size_t i = 0; i + 3 <= rT18_.size(); i += 3) {
    const vkc::DV *T = rT18_.data() + i;
    // (los triángulos seguidos de un mismo abanico, juntos, como en cutFondo; en los pasos de una transformación, la segunda
    // textura es del mismo cuadrado que la primera)
    if (!poly.empty() && sameV(T[0], poly[0].v) && sameV(T[1], poly.back().v) && flatV(poly[0].v, T[2]) && flatV(poly[0].v, poly[1].v) && flatV(poly[0].v, poly[2].v) && joins(poly, T[2])) {
      poly.push_back(put(T[2]));
      continue;
    }
    nivel18(C, poly, 0);
    poly.clear();
    for (int q = 0; q < 3; q++) poly.push_back(put(T[q]));
  }
  nivel18(C, poly, 0);
}
