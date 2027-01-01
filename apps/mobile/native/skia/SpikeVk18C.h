// (decimoctava prueba, X_CUBRE y X_CUBREB) copiar de una capa, y de lo desenfocado a baja resolución, solo lo que tiene algo. Va
// adentro de VkR (la incluye SpikeVk18.h).
//
// Una capa se copiaba por celdas de 32 px y un tramo desenfocado, con su rectángulo entero: cerca de un tercio de esos píxeles no
// pintaba nada. Acá, lo que ocupan los polígonos de adentro se cubre con trapecios: franjas horizontales que empiezan y terminan
// en px enteros de la pantalla, con los lados inclinados. No se superponen (se pintaría dos veces) y contienen todo lo que hay.
//
// En una franja, el lado izquierdo de un polígono convexo se acota con la recta de la arista que cruza el medio: queda siempre
// afuera. Entre varios polígonos, el mínimo de sus rectas en cada extremo de la franja. Las franjas seguidas se juntan mientras
// lo que se agrega de más sea menos que lo que cuesta un trapecio.
std::vector<P18> cp18_, cw18_;  // (los polígonos de adentro, en px de la pantalla)
std::vector<uint32_t> cs18_;
double par18_[4] = {16, 200, 8, 1.5};  // (alto de una franja, px de más por trapecio, hueco que se junta, margen al pintar en cero)
static constexpr double PAR18_[4] = {16, 200, 8, 1.5};
// un polígono convexo, agrandado m px para cada lado (con un cuadrado)
// (paso de CPU) agrandar con un cuadrado es sumarle a cada vértice la esquina que mira para donde miran sus lados: entre el lado
// que llega y el que sale, las esquinas que haya en el medio. false: no es convexo (por el redondeo o de verdad)
static int esq18(double dx, double dy) {
  // (con el polígono en sentido positivo, la normal de afuera de un lado (dx, dy) es (dy, -dx); las esquinas, en orden)
  return dy > 0 || (dy == 0 && dx > 0) ? (dx > 0 || (dx == 0 && dy > 0) ? 0 : 1) : (dx < 0 || (dx == 0 && dy < 0) ? 2 : 3);
}
static bool suma18(const std::vector<P18> &p, double m, std::vector<P18> &o) {
  const size_t n = p.size();
  double A = 0;
  for (size_t k = 0; k < n; k++) { const P18 &u = p[k], &v = p[k + 1 < n ? k + 1 : 0]; A += u.x * v.y - v.x * u.y; }
  if (A == 0) return false;
  const bool rev = A < 0;
  auto at = [&](size_t k) -> const P18 & { return p[rev ? n - 1 - k : k]; };
  static constexpr double EX[4] = {1, 1, -1, -1}, EY[4] = {-1, 1, 1, -1};
  // el último lado que no es un punto
  double dx0 = 0, dy0 = 0;
  for (size_t k = n; k-- > 0 && dx0 == 0 && dy0 == 0;) { const P18 &u = at(k), &v = at(k + 1 < n ? k + 1 : 0); dx0 = v.x - u.x; dy0 = v.y - u.y; }
  int q0 = esq18(dx0, dy0), pasos = 0;
  o.clear();
  for (size_t k = 0; k < n; k++) {
    const P18 &u = at(k), &v = at(k + 1 < n ? k + 1 : 0);
    const double dx = v.x - u.x, dy = v.y - u.y;
    if (dx == 0 && dy == 0) continue;
    if (dx0 * dy - dy0 * dx < -1e-3) return false;  // (un punto en medio de un lado puede caer una pizca del otro lado)
    const int q = esq18(dx, dy);
    o.push_back({u.x + EX[q0] * m, u.y + EY[q0] * m});
    while (q0 != q) { q0 = (q0 + 1) & 3; if (++pasos > 4) return false; o.push_back({u.x + EX[q0] * m, u.y + EY[q0] * m}); }
    dx0 = dx; dy0 = dy;
  }
  return pasos == 4 && o.size() >= 3;
}
std::vector<P18> cz18s_, co18_;
void agranda18(size_t a, double m) {
  const size_t n = cp18_.size() - a;
  if (n >= 3) {
    cz18s_.assign(cp18_.begin() + static_cast<long>(a), cp18_.end());
    if (suma18(cz18s_, m, co18_)) { cp18_.resize(a); cp18_.insert(cp18_.end(), co18_.begin(), co18_.end()); return; }
  }
  cw18_.clear();
  for (size_t k = 0; k < n; k++)
    for (int q = 0; q < 4; q++) cw18_.push_back({cp18_[a + k].x + ((q & 1) ? m : -m), cp18_[a + k].y + ((q & 2) ? m : -m)});
  std::sort(cw18_.begin(), cw18_.end(), [](const P18 &p, const P18 &q) { return p.x < q.x || (p.x == q.x && p.y < q.y); });
  cp18_.resize(a);
  auto gira = [](const P18 &o, const P18 &p, const P18 &q) { return (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x); };
  for (int v = 0; v < 2; v++) {
    const size_t base = cp18_.size();
    for (size_t k = 0; k < cw18_.size(); k++) {
      const P18 &p = cw18_[v ? cw18_.size() - 1 - k : k];
      while (cp18_.size() >= base + 2 && gira(cp18_[cp18_.size() - 2], cp18_.back(), p) <= 0) cp18_.pop_back();
      cp18_.push_back(p);
    }
    cp18_.pop_back();
  }
}
// los polígonos (convexos) de lo que dibujan las operaciones de [in0, in1), en px de la pantalla; lo desenfocado, con lo que se
// corre al agrandarlo (un punto de baja resolución, 4 px)
std::vector<PV> op18_, ma18_, mb18_, uno18_, sale18_;
std::vector<std::pair<int, int>> hechas18_;
std::vector<uint32_t> os18_, ms18_;
void polis18(PostGeo &g, uint32_t in0, uint32_t in1, int s) {
  cp18_.clear();
  cs18_.clear();
  Prog &P = *g.P;
  auto [a, b] = opsIn(g, in0, in1 - in0);
  std::vector<std::pair<int, int>> &hechas = hechas18_;  // (nodo y caja de lo que ya está, entero: lo recortado con esa misma forma queda adentro)
  hechas.clear();
  // (una máscara pinta hasta medio texel más allá de su caja: static.vert, me. Con una centésima más por el redondeo)
  constexpr double BORDE = 0.51;
  uint32_t lowFin = 0;
  auto mete = [&](const std::vector<PV> &pts, size_t i0, size_t i1, double m) {
    if (i1 < i0 + 3) return;
    cs18_.push_back(static_cast<uint32_t>(cp18_.size()));
    const size_t at = cp18_.size();
    for (size_t i = i0; i < i1; i++) cp18_.push_back({pts[i].x * g.dpr, (static_cast<double>(pts[i].y) + static_cast<float>(g.top)) * g.dpr});
    if (m > 0) agranda18(at, m);
  };
  for (size_t q = a; q < b; q++) {
    const OpI &c = g.ops[q];
    if (c.i1 <= c.i0) continue;
    if (c.kind == K_LAY) {
      if (g.res[c.sub] == R_SKIP) { while (q + 1 < b && g.ops[q + 1].i0 < g.lays[c.sub].in1) q++; }
      continue;
    }
    if (c.kind == K_LOW) { if (g.lowOn[c.sub]) lowFin = std::max(lowFin, g.lows[c.sub].in1); continue; }
    const double m = c.i0 < lowFin ? 4.05 : 0;
    const bool inn = (c.fl & F_IN) != 0;
    const float *nd = c.node >= 0 ? g.ne + c.node * ST : nullptr;
    if (nd && !(nd[c.kind == K_FAN ? 12 : inn ? 13 : 12] > 0)) continue;  // (no se ve)
    const int ncl = static_cast<int>((c.fl >> 6) & 3u);
    bool ya = false;
    for (int k = 0; k < ncl && !ya; k++)
      for (auto &h : hechas) if (h.first == c.cl[2 * k] && h.second == c.cl[2 * k + 1]) { ya = true; break; }
    if (ya) continue;
    if (c.kind == K_FAN) {
      // (el contorno de afuera; si no es convexo, un triángulo por lado)
      const Obj &ob = P.objs[c.spr];
      Prim pr;
      Engine::get().buildFan(pr, c.node >= 0 ? g.ne + c.node * ST : P.post0, ob.pts, ob.bw, ob.bh);
      const int n = static_cast<int>(ob.pts.size());
      if (n < 3) continue;
      const SkPoint *f = pr.pos.data() + 1 + n;
      int mas = 0, menos = 0;
      for (int i = 0; i < n; i++) {
        const SkPoint &u = f[i], &v = f[(i + 1) % n], &w = f[(i + 2) % n];
        const double z = static_cast<double>(v.fX - u.fX) * (w.fY - v.fY) - static_cast<double>(v.fY - u.fY) * (w.fX - v.fX);
        if (z > 1e-4) mas++; else if (z < -1e-4) menos++;
      }
      op18_.clear();
      if (!mas || !menos) {
        for (int i = 0; i < n; i++) op18_.push_back({f[i].fX, f[i].fY, 1});
        mete(op18_, 0, op18_.size(), m);
      } else {
        for (int i = 0; i < n; i++) {
          const SkPoint &u = f[i], &v = f[(i + 1) % n];
          op18_ = {{pr.pos[0].fX, pr.pos[0].fY, 1}, {u.fX, u.fY, 1}, {v.fX, v.fY, 1}};
          mete(op18_, 0, 3, m);
        }
      }
      continue;
    }
    cubre18_ = true;
    const bool hay = opPrims(g, c, s, op18_, os18_);
    cubre18_ = false;
    if (!hay) continue;
    // (con máscaras: recortado por la envolvente de la más chica)
    std::vector<PV> *corte = nullptr;
    if (ncl) {
      double mejor = 1e30;
      for (int k = 0; k < ncl; k++) {
        const int cn = c.cl[2 * k], cs = c.cl[2 * k + 1];
        if (cs < 0 || cs >= static_cast<int>(P.MS.size())) continue;
        const float *S = P.SPR.data() + cs * SS, *mt = cn >= 0 ? g.ne + cn * ST : P.post0;
        double u0 = 0, v0 = 0, u1 = 1, v1 = 1;
        const std::vector<float> &M = P.MS[cs];
        ma18_.clear();
        if (!M.empty() && M[0] == 1 && M.size() >= 2 + 2 * static_cast<size_t>(M[1])) {
          for (int i = 0; i < static_cast<int>(M[1]); i++) ma18_.push_back({M[2 + 2 * i], M[3 + 2 * i], 1});
        } else {
          if (!M.empty() && M[0] > 1) {
            u0 = v0 = 1; u1 = v1 = 0;
            size_t o = 1;
            for (int z = 0; z < static_cast<int>(M[0]) && o < M.size(); z++) {
              const int n = static_cast<int>(M[o++]);
              for (int i = 0; i < n; i++, o += 2) { u0 = std::min<double>(u0, M[o]); u1 = std::max<double>(u1, M[o]); v0 = std::min<double>(v0, M[o + 1]); v1 = std::max<double>(v1, M[o + 1]); }
            }
          }
          const float U0 = static_cast<float>(u0), U1 = static_cast<float>(u1), W0 = static_cast<float>(v0), W1 = static_cast<float>(v1);
          ma18_ = {{U0, W0, 1}, {U1, W0, 1}, {U1, W1, 1}, {U0, W1, 1}};
        }
        {
          // (agrandada, en texels de su caja)
          const Af E = esquinas18(S);
          const double tw = std::max(1e-6, std::hypot(E.a, E.b)), th = std::max(1e-6, std::hypot(E.c, E.d));
          const size_t at = cp18_.size();
          for (const PV &p : ma18_) cp18_.push_back({p.x * tw, p.y * th});
          agranda18(at, BORDE);
          ma18_.clear();
          for (size_t i = at; i < cp18_.size(); i++) ma18_.push_back({static_cast<float>(cp18_[i].x / tw), static_cast<float>(cp18_[i].y / th), 1});
          cp18_.resize(at);
        }
        for (PV &p : ma18_) {
          const double lx = S[2] + p.x * S[4], ly = S[3] + p.y * S[5];
          p.x = static_cast<float>(mt[0] * lx + mt[2] * ly + mt[4]); p.y = static_cast<float>(mt[1] * lx + mt[3] * ly + mt[5]);
        }
        const double ar = polyArea(ma18_.data(), ma18_.size());
        if (ar < mejor) { mejor = ar; mb18_.swap(ma18_); corte = &mb18_; }
      }
    }
    // (lo recortado con esta misma forma puede salirse de ella ese medio texel, si la forma llega al borde de su caja)
    double mb = m;
    const bool base = !ncl && !m && c.kind == K_M;
    if (base) {
      const float *S = P.SPR.data() + c.spr * SS, *mt = c.node >= 0 ? g.ne + c.node * ST : P.post0;
      const Af E = esquinas18(S);
      const double tw = std::max(1e-6, std::hypot(E.a, E.b)), th = std::max(1e-6, std::hypot(E.c, E.d));
      const std::vector<float> *M = c.spr < static_cast<int>(P.MS.size()) && !P.MS[c.spr].empty() ? &P.MS[c.spr] : nullptr;
      bool toca = !M;
      if (M) {
        size_t o = 1;
        for (int z = 0; z < static_cast<int>((*M)[0]) && o < M->size() && !toca; z++) {
          const int n = static_cast<int>((*M)[o++]);
          for (int i = 0; i < n; i++, o += 2) {
            const double u = (*M)[o], v = (*M)[o + 1];
            if (u * tw < 0.02 || (1 - u) * tw < 0.02 || v * th < 0.02 || (1 - v) * th < 0.02) toca = true;
          }
        }
      }
      if (toca) mb = BORDE * g.dpr * std::max(std::hypot(mt[0], mt[1]) * std::fabs(S[4]) / tw, std::hypot(mt[2], mt[3]) * std::fabs(S[5]) / th);
    }
    for (size_t k = 0; k < os18_.size(); k++) {
      const size_t e = k + 1 < os18_.size() ? os18_[k + 1] : op18_.size();
      if (!corte) { mete(op18_, os18_[k], e, mb); continue; }
      std::vector<PV> &uno = uno18_, &sale = sale18_;
      uno.assign(op18_.begin() + static_cast<long>(os18_[k]), op18_.begin() + static_cast<long>(e));
      clipConvex(uno, *corte, sale);
      mete(sale, 0, sale.size(), m);
    }
    if (base) hechas.push_back({c.node, c.spr});
  }
}
// una franja, y sus trapecios (izquierda y derecha en cada línea de px, de arriba a abajo)
struct Tz18 { double l0, l1, r0, r1; };
struct Fj18 { double y0, y1; uint32_t a, n; };
std::vector<Tz18> tz18_;
std::vector<Fj18> fj18_;
struct Fm18 { double Y0, Y1, m, xl, xr, sl, sr; };  // (una franja, para el polígono que se está cubriendo)
std::vector<Fm18> fm18_;
std::vector<std::vector<Tz18>> fbr18_;
std::vector<Fj18> fF18_;
std::vector<Tz18> fZ18_, fQ18_, fT18_;
struct Yx18 { double y, x; };
struct Ha18 { std::vector<Yx18> h; Yx18 u; };  // (el contorno de un lado, con todos sus puntos menos el último, y el último)
std::vector<Ha18> ha18_;
// la recta que pasa por debajo de todos los puntos (y, x) y es la más alta en el medio; sg -1: por encima, la más baja
// (paso de CPU: los puntos llegan de a uno. El último todavía puede cambiar cuando se suma la franja que sigue, así que queda
// afuera del contorno y se prueba sin sacar nada)
static size_t cabe18(const std::vector<Yx18> &h, const Yx18 &p, double sg) {
  size_t n = h.size();
  while (n >= 2) {
    const Yx18 &i = h[n - 2], &j = h[n - 1];
    if (((j.y - i.y) * (p.x - i.x) - (j.x - i.x) * (p.y - i.y)) * sg <= 0) n--; else break;
  }
  return n;
}
static void recta18(const Ha18 &H, double sg, double &x0, double &x1) {
  const std::vector<Yx18> &h = H.h;
  const size_t n = cabe18(h, H.u, sg);  // (el contorno: los primeros n y el último)
  auto at = [&](size_t k) -> const Yx18 & { return k < n ? h[k] : H.u; };
  const double y0 = h.front().y, m = (y0 + H.u.y) / 2;
  size_t e = 0;
  while (e + 1 < n && at(e + 1).y < m) e++;
  const Yx18 &i = at(e), &j = at(e + 1);
  const double p = (j.x - i.x) / (j.y - i.y);
  x0 = i.x + p * (y0 - i.y);
  x1 = i.x + p * (H.u.y - i.y);
}
// cubre los polígonos de cp18_ dentro de lim: deja las franjas en fj18_ y tz18_
void franjas18(const SkIRect &lim) {
  const double H = par18_[0], T = par18_[1], G = par18_[2];
  fj18_.clear();
  tz18_.clear();
  if (lim.isEmpty() || cs18_.empty()) return;
  const int k0 = static_cast<int>(std::floor(lim.fTop / H)), k1 = static_cast<int>(std::ceil(lim.fBottom / H));
  const int nb = k1 - k0;
  auto Y = [&](int k) { return std::min<double>(lim.fBottom, std::max<double>(lim.fTop, (k0 + k) * H)); };
  std::vector<std::vector<Tz18>> &B = fbr18_;
  if (static_cast<int>(B.size()) < nb) B.resize(static_cast<size_t>(nb));
  if (static_cast<int>(fm18_.size()) < nb) fm18_.resize(static_cast<size_t>(nb));
  for (int k = 0; k < nb; k++) B[k].clear();
  for (size_t q = 0; q < cs18_.size(); q++) {
    const size_t i0 = cs18_[q], n = (q + 1 < cs18_.size() ? cs18_[q + 1] : cp18_.size()) - i0;
    const P18 *p = cp18_.data() + i0;
    double ya = 1e18, yb = -1e18, xa = 1e18, xb = -1e18;
    for (size_t i = 0; i < n; i++) { ya = std::min(ya, p[i].y); yb = std::max(yb, p[i].y); xa = std::min(xa, p[i].x); xb = std::max(xb, p[i].x); }
    if (!(yb > ya) || xb <= lim.fLeft || xa >= lim.fRight || yb <= lim.fTop || ya >= lim.fBottom) continue;
    const int b0 = std::max(0, static_cast<int>(std::floor(ya / H)) - k0), b1 = std::min(nb - 1, static_cast<int>(std::floor(yb / H)) - k0);
    for (int k = b0; k <= b1; k++) {
      Fm18 &z = fm18_[k];
      z.Y0 = Y(k); z.Y1 = Y(k + 1);
      const double u = std::max(z.Y0, ya), v = std::min(z.Y1, yb);
      z.m = v > u ? (u + v) / 2 : 1e30;
      z.xl = 1e18; z.xr = -1e18; z.sl = z.sr = 0;
    }
    for (size_t i = 0; i < n; i++) {
      const P18 &c = p[i], &d = p[i + 1 < n ? i + 1 : 0];
      if (c.y == d.y) continue;
      const double w = (d.x - c.x) / (d.y - c.y), h0 = std::min(c.y, d.y), h1 = std::max(c.y, d.y);
      const int q0 = std::max(b0, static_cast<int>(std::floor(h0 / H)) - k0 - 1), q1 = std::min(b1, static_cast<int>(std::floor(h1 / H)) - k0 + 1);
      for (int k = q0; k <= q1; k++) {
        Fm18 &z = fm18_[k];
        if ((c.y <= z.m) == (d.y <= z.m)) continue;
        const double x = c.x + (z.m - c.y) * w;
        if (x < z.xl) { z.xl = x; z.sl = w; }
        if (x > z.xr) { z.xr = x; z.sr = w; }
      }
    }
    for (int k = b0; k <= b1; k++) {
      const double Y0 = fm18_[k].Y0, Y1 = fm18_[k].Y1, m = fm18_[k].m, xl = fm18_[k].xl, xr = fm18_[k].xr, sl = fm18_[k].sl, sr = fm18_[k].sr;
      if (xl > xr) continue;
      Tz18 t{xl + sl * (Y0 - m) - 0.02, xl + sl * (Y1 - m) - 0.02, xr + sr * (Y0 - m) + 0.02, xr + sr * (Y1 - m) + 0.02};
      if (t.l0 > t.r0) t.l0 = t.r0 = (t.l0 + t.r0) / 2;
      if (t.l1 > t.r1) t.l1 = t.r1 = (t.l1 + t.r1) / 2;
      B[k].push_back(t);
    }
  }
  auto lo = [](const Tz18 &t) { return std::min(t.l0, t.l1); };
  auto hi = [](const Tz18 &t) { return std::max(t.r0, t.r1); };
  for (int k = 0; k < nb; k++) {
    auto &L = B[k];
    if (L.empty()) continue;
    std::sort(L.begin(), L.end(), [&](const Tz18 &x, const Tz18 &y) { return lo(x) < lo(y); });
    const uint32_t a = static_cast<uint32_t>(tz18_.size());
    for (const Tz18 &t : L) {
      if (hi(t) <= lim.fLeft || lo(t) >= lim.fRight) continue;
      if (tz18_.size() > a && lo(t) <= hi(tz18_.back()) + G) {
        Tz18 &z = tz18_.back();
        z.l0 = std::min(z.l0, t.l0); z.l1 = std::min(z.l1, t.l1); z.r0 = std::max(z.r0, t.r0); z.r1 = std::max(z.r1, t.r1);
      } else tz18_.push_back(t);
    }
    if (tz18_.size() > a) fj18_.push_back({Y(k), Y(k + 1), a, static_cast<uint32_t>(tz18_.size()) - a});
  }
  // juntar las seguidas
  std::vector<Fj18> &F = fF18_;
  std::vector<Tz18> &Z = fZ18_, &Q = fQ18_, &best = fT18_;
  F.clear(); Z.clear();
  auto area = [](const Tz18 &t, double h) { return (t.r0 - t.l0 + t.r1 - t.l1) / 2 * h; };
  for (size_t i = 0; i < fj18_.size();) {
    const uint32_t n = fj18_[i].n;
    size_t e = i + 1;
    double suma = 0;
    for (uint32_t c = 0; c < n; c++) suma += area(tz18_[fj18_[i].a + c], fj18_[i].y1 - fj18_[i].y0);
    best.assign(tz18_.begin() + fj18_[i].a, tz18_.begin() + fj18_[i].a + n);
    if (ha18_.size() < 2 * static_cast<size_t>(n)) ha18_.resize(2 * static_cast<size_t>(n));
    for (uint32_t c = 0; c < n; c++) {
      const Tz18 &z = best[c];
      for (int lado = 0; lado < 2; lado++) {
        Ha18 &h = ha18_[2 * c + lado];
        h.h.clear();
        h.h.push_back({fj18_[i].y0, lado ? z.r0 : z.l0});
        h.u = {fj18_[i].y1, lado ? z.r1 : z.l1};
      }
    }
    while (e < fj18_.size() && fj18_[e].n == n && fj18_[e].y0 == fj18_[e - 1].y1) {
      bool ok = true;
      double nueva = 0, mas = suma;
      Q.clear();
      const double h = fj18_[e].y1 - fj18_[i].y0;
      for (uint32_t c = 0; c < n && ok; c++) {
        const Tz18 &u = tz18_[fj18_[e - 1].a + c], &v = tz18_[fj18_[e].a + c];
        if (hi(u) < lo(v) || hi(v) < lo(u)) { ok = false; break; }
        Tz18 t;
        for (int lado = 0; lado < 2; lado++) {
          Ha18 &H2 = ha18_[2 * c + lado];
          const double p0 = lado ? v.r0 : v.l0, p1 = lado ? v.r1 : v.l1, sg = lado ? -1 : 1;
          H2.u.x = lado ? std::max(H2.u.x, p0) : std::min(H2.u.x, p0);
          H2.h.resize(cabe18(H2.h, H2.u, sg));
          H2.h.push_back(H2.u);
          H2.u = {fj18_[e].y1, p1};
          if (lado) recta18(H2, -1, t.r0, t.r1); else recta18(H2, 1, t.l0, t.l1);
        }
        if (t.l0 > t.r0) t.l0 = t.r0 = (t.l0 + t.r0) / 2;
        if (t.l1 > t.r1) t.l1 = t.r1 = (t.l1 + t.r1) / 2;
        if (!Q.empty() && (Q.back().r0 > t.l0 || Q.back().r1 > t.l1)) { ok = false; break; }
        nueva += area(t, h);
        mas += area(v, fj18_[e].y1 - fj18_[e].y0);
        Q.push_back(t);
      }
      if (!ok || nueva - mas > T * n) break;
      suma = mas;
      best.assign(Q.begin(), Q.end());
      e++;
    }
    F.push_back({fj18_[i].y0, fj18_[e - 1].y1, static_cast<uint32_t>(Z.size()), n});
    Z.insert(Z.end(), best.begin(), best.end());
    i = e;
  }
  fj18_.swap(F);
  tz18_.swap(Z);
}
// las franjas, como polígonos recortados a lim (en px, desde la esquina ox, oy)
void aPoligonos18(const SkIRect &lim, double ox, double oy, std::vector<PV> &pts, std::vector<uint32_t> &st) {
  pts.clear();
  st.clear();
  std::vector<PV> &in = uno18_, &out = sale18_;
  for (const Fj18 &f : fj18_)
    for (uint32_t c = 0; c < f.n; c++) {
      const Tz18 &t = tz18_[f.a + c];
      const float y0 = static_cast<float>(f.y0 - oy), y1 = static_cast<float>(f.y1 - oy);
      in.clear();
      in.push_back({static_cast<float>(t.l0 - ox), y0, 1});
      if (t.r0 - t.l0 > 1e-3) in.push_back({static_cast<float>(t.r0 - ox), y0, 1});
      in.push_back({static_cast<float>(t.r1 - ox), y1, 1});
      if (t.r1 - t.l1 > 1e-3) in.push_back({static_cast<float>(t.l1 - ox), y1, 1});
      if (in.size() < 3) continue;
      const double a = lim.fLeft - ox, b = lim.fRight - ox;
      if (std::min(t.l0, t.l1) < lim.fLeft || std::max(t.r0, t.r1) > lim.fRight) clipRect(in, a, -1e9, b, 1e9, out);
      else out = in;
      if (out.size() < 3) continue;
      st.push_back(static_cast<uint32_t>(pts.size()));
      pts.insert(pts.end(), out.begin(), out.end());
    }
}
// lo que copia la operación de una capa armada antes (o de un tramo a baja resolución), en las coordenadas del post. false: como
// siempre
uint32_t cub18_[4] = {0, 0, 0, 0};  // (en el último cuadro: capas y sus polígonos; tramos y sus polígonos)
double msCub_ = 0;
bool cubreOp18(PostGeo &g, const OpI &o, int s, std::vector<PV> &pts, std::vector<uint32_t> &st) {
  if (g.inst) return false;
  const auto t0 = Clock::now();
  const double dpr = g.dpr;
  auto aPost = [&](double ox, double oy) {
    for (PV &p : pts) { p.x = static_cast<float>((p.x + ox) / dpr); p.y = static_cast<float>((p.y + oy) / dpr - g.top); }
  };
  if (o.kind == K_LAY) {
    if (!x18(X_CUBRE)) return false;
    const LayerI &L = g.lays[o.sub];
    const SkIRect dv = g.dev[o.sub];
    HL &h = g.hl[o.sub];
    if (dv.isEmpty()) return false;
    if (halfOn_ && g.kept[o.sub]) {
      if (!h.hasPol) return false;
      pts = h.pol; st = h.pst;
    } else {
      polis18(g, L.in0, L.in1, s);
      franjas18(dv);
      aPoligonos18(dv, dv.fLeft, dv.fTop, pts, st);
      h.pol = pts; h.pst = st; h.hasPol = true; h.polF = fno;
    }
    aPost(dv.fLeft, dv.fTop);
    cub18_[0]++; cub18_[1] += static_cast<uint32_t>(st.size());
  } else {
    if (!x18(X_CUBREB) || !g.lowOn[o.sub]) return false;
    const LowI &L = g.lows[o.sub];
    const float *d = dynRec(s, g.dynBase + L.dyn);
    if (d[9] == 0) return false;
    // (los px de la pantalla cuyo centro cae en el rectángulo de siempre)
    const SkIRect r = SkIRect::MakeLTRB(static_cast<int>(std::ceil(d[0] * dpr - 0.5)), static_cast<int>(std::ceil(d[1] * dpr - 0.5)),
                                        static_cast<int>(std::ceil(d[2] * dpr - 0.5)), static_cast<int>(std::ceil(d[3] * dpr - 0.5)));
    if (r.isEmpty()) return false;
    polis18(g, L.comp0, L.in1, s);
    franjas18(r);
    aPoligonos18(r, 0, 0, pts, st);
    aPost(0, 0);
    cub18_[2]++; cub18_[3] += static_cast<uint32_t>(st.size());
  }
  msCub_ += msSince(t0);
  return true;
}
