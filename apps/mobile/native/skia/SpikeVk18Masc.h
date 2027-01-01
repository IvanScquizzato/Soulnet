// (decimoctava prueba, X_CORTA) Lo que va con máscara, recortado en el hilo de render a donde la máscara puede pintar algo.
// Va adentro de VkR (la incluye SpikeVk18V.h) y solo vale con X_VERT.
//
// Un pedazo que cruza el borde de su contenedor se dibujaba entero: lo de afuera lee dos texturas y pinta 0. Acá cada polígono
// se corta contra el contorno convexo de la malla de la máscara (P.MS, que rodea los píxeles con alfa mayor que 1/255 y todo lo
// que toca su filtrado) y contra la caja de la máscara agrandada medio píxel (donde el borde ya da 0). Lo que se saca pinta
// 1/255 como mucho. Con un contorno solo, el corte nunca parte un polígono en dos: no hay uniones nuevas.
// - Las rectas de cada máscara, en px de su caja, no dependen del cuadro: se calculan una vez y se guardan con el post.
// - En cada cuadro, de cada operación, solo se usan las que le sacan CORTA_PX18 o más: casi siempre son pocas.
// - Lo que mide menos de CORTA18 px va entero: lo que se le sacaría no paga el corte.
struct Rc18 { float a, b, c, m; };  // el lado de adentro de una recta: a x + b y + c >= 0, en los números del vértice; m: su valor en el centro de la operación
// un vértice; c: la cobertura de la tarjeta que X_CARDV guarda en ref, de 0 a 65535 (es lineal: un punto nuevo la saca de sus dos
// extremos)
struct Pt18 { float x, y, w, c; };
static constexpr double CORTA18 = 12000, CORTA_PX18 = 1;
static constexpr int PTS18 = 64;           // (vértices de un polígono, con los que agregan los cortes)
static constexpr uint32_t RV18 = 8192;     // (vértices de una operación recortada; si no entran, va entera)
std::vector<Rc18> rR_;
std::vector<vkc::SV> rV_;
std::vector<uint32_t> rI_;
uint32_t rNv_ = 0, rNi_ = 0;
float rLim_ = 0;

// Dónde puede pintar una máscara de w x h px, según su malla: las rectas de su contorno convexo, de a 3 números (a, b, c;
// adentro: a x + b y + c >= 0, en px desde la esquina de la caja). Vacío: no deja pasar nada
static void contorno18(const std::vector<float> *M, double w, double h, std::vector<float> &Z) {
  auto recta = [&](double a, double b, double c) { Z.push_back(static_cast<float>(a)); Z.push_back(static_cast<float>(b)); Z.push_back(static_cast<float>(c)); };
  Z.clear();
  std::vector<std::pair<double, double>> p, c;
  if (M && !M->empty()) {
    size_t o = 1;
    for (int f = 0; f < static_cast<int>((*M)[0]) && o < M->size(); f++) {
      const size_t n = static_cast<size_t>((*M)[o++]);
      for (size_t i = 0; i < n && o + 1 < M->size(); i++, o += 2) p.push_back({(*M)[o] * w, (*M)[o + 1] * h});
    }
    if (p.size() < 3) return;
  }
  recta(1, 0, 0.5); recta(0, 1, 0.5); recta(-1, 0, w + 0.5); recta(0, -1, h + 0.5);  // (la caja, con medio píxel de más)
  if (p.empty()) return;
  std::sort(p.begin(), p.end());
  for (int v = 0; v < 2; v++) {
    const size_t b = c.size();
    for (const auto &q : p) {
      while (c.size() >= b + 2) {
        const auto &u = c[c.size() - 2], &z = c.back();
        if ((z.first - u.first) * (q.second - u.second) - (z.second - u.second) * (q.first - u.first) > 1e-6) break;
        c.pop_back();
      }
      c.push_back(q);
    }
    c.pop_back();
    std::reverse(p.begin(), p.end());
  }
  for (size_t i = 0; i < c.size(); i++) {
    const auto &a = c[i], &b = c[i + 1 < c.size() ? i + 1 : 0];
    const double dx = b.first - a.first, dy = b.second - a.second, l = std::sqrt(dx * dx + dy * dy);
    if (l < 1e-3) continue;
    const double nx = -dy / l, ny = dx / l;
    // (0,15 px de margen. La malla se recortó a la caja: un lado que la toca puede haber perdido hasta medio píxel de lo que filtra)
    auto toca = [](double x, double lado) { return x < 0.02 || lado - x < 0.02; };
    const double mg = 0.15 + (toca(a.first, w) || toca(b.first, w) ? 0.5 * std::fabs(nx) : 0) + (toca(a.second, h) || toca(b.second, h) ? 0.5 * std::fabs(ny) : 0);
    recta(nx, ny, mg - nx * a.first - ny * a.second);
  }
}
// un polígono convexo de n puntos, a la parte de adentro de una recta. Devuelve cuántos quedan en q (0, ninguno; uno más que n
// como mucho), o -1 si no le saca nada. El punto nuevo se calcula siempre desde el mismo extremo del lado: dos polígonos
// vecinos quedan con el mismo vértice en su unión
static int lado18(const Pt18 *p, int n, const Rc18 &r, Pt18 *q) {
  float d[PTS18], mn = 1e30f, mx = -1e30f;
  for (int i = 0; i < n; i++) { const float v = r.a * p[i].x + r.b * p[i].y + r.c; d[i] = v; mn = std::min(mn, v); mx = std::max(mx, v); }
  if (!(mn < 0)) return -1;
  if (!(mx >= 0)) return 0;
  // (lo de adentro es un solo tramo: desde el primero que sigue a uno de afuera)
  int i = 0, m = 0;
  while (i < n && !(d[i ? i - 1 : n - 1] < 0 && d[i] >= 0)) i++;
  if (i == n) return -1;  // (solo si alguna cuenta no dio un número)
  auto punto = [&](int u, int v) {
    if (d[u] == 0 || d[v] == 0) return;
    const bool z = p[u].x < p[v].x || (p[u].x == p[v].x && p[u].y < p[v].y);
    const Pt18 &A = p[z ? u : v], &B = p[z ? v : u];
    const float da = d[z ? u : v], db = d[z ? v : u], s = da / (da - db);
    q[m++] = {A.x + (B.x - A.x) * s, A.y + (B.y - A.y) * s, A.w, A.c + (B.c - A.c) * s};
  };
  punto(i ? i - 1 : n - 1, i);
  int j = i;
  do { q[m++] = p[j]; j = j + 1 < n ? j + 1 : 0; } while (d[j] >= 0);
  punto(j ? j - 1 : n - 1, j);
  return m;
}
// un polígono, en abanico. false: no entra
bool pone18(const Pt18 *A, int n, uint32_t ref, bool cortado) {
  const uint32_t b = rNv_;
  if (b + static_cast<uint32_t>(n) > RV18) return false;
  int s0 = 0;
  if (cortado && n > 3) {
    // (el abanico no arranca en un lado con vértices en el medio: quedarían triángulos sin área que, al redondear los
    // vértices, pintan algún píxel dos veces. Lo mismo que Fina18::arranca)
    auto cr = [&](int i, int j, int k) { return std::fabs((A[j].x - A[i].x) * (A[k].y - A[i].y) - (A[k].x - A[i].x) * (A[j].y - A[i].y)); };
    float mejor = -1;
    for (int i = 0; i < n; i++) {
      const int u = i + 1 < n ? i + 1 : 0, v = u + 1 < n ? u + 1 : 0, y = i ? i - 1 : n - 1, z = y ? y - 1 : n - 1;
      const float a = std::min(cr(i, u, v), cr(i, y, z));
      if (a > mejor) { mejor = a; s0 = i; if (a > rLim_) break; }
    }
  }
  const bool cob = (ref >> 28) == 8;
  vkc::SV *V = rV_.data() + b;
  uint32_t *G = rI_.data() + rNi_;
  for (int i = 0; i < n; i++) {
    const Pt18 &p = A[s0 + i < n ? s0 + i : s0 + i - n];
    V[i] = {p.x, p.y, cob ? (ref & ~0xFFFFu) | static_cast<uint32_t>(std::min(65535.f, std::max(0.f, p.c)) + 0.5f) : ref, p.w};
    if (i >= 2) { G[0] = b; G[1] = b + static_cast<uint32_t>(i) - 1; G[2] = b + static_cast<uint32_t>(i); G += 3; }
  }
  rNv_ += static_cast<uint32_t>(n);
  rNi_ += 3 * static_cast<uint32_t>(n - 2);
  return true;
}
// Los polígonos de una operación (triángulos en abanico, como los arma buildGeo), recortados a sus máscaras: los rNv_ primeros
// vértices de rV_ y los rNi_ primeros índices de rI_. Devuelve 0 si no queda nada, 1 si se recortó y -1 si va entera. Lo que se
// dibuja sin mezclar (la primera operación de una capa, X_LPRIM) no pasa por acá: lo que se le saca también tiene que quedar en 0
int mascara18(const Item &it, const It18 &X) {
  if (it.o->kind == K_FAN) return -1;  // (los puntos de un abanico no están en su lugar hasta saca18)
  const vkc::SV *sv = sv_.get();
  const uint32_t *I = si_.get() + it.first;
  float x0 = 1e30f, y0 = 1e30f, x1 = -1e30f, y1 = -1e30f;
  for (uint32_t q = X.v0; q <= X.v1; q++) { x0 = std::min(x0, sv[q].a); x1 = std::max(x1, sv[q].a); y0 = std::min(y0, sv[q].b); y1 = std::max(y1, sv[q].b); }
  const double cx = (static_cast<double>(x0) + x1) / 2, cy = (static_cast<double>(y0) + y1) / 2, hx = (static_cast<double>(x1) - x0) / 2, hy = (static_cast<double>(y1) - y0) / 2;
  if (!(4 * hx * hy * X.esc > CORTA18)) return -1;
  // de todas las máscaras, las rectas que cruzan ese rectángulo
  PostGeo &g = *it.g;
  if (g.con18.empty()) g.con18.resize(g.P->SPR.size() / SS);
  rR_.clear();
  for (int k = 0; k < X.nm; k++) {
    const float *S = X.mS[k];
    // (solo cajas derechas, como las deja arm3)
    const double w = static_cast<double>(S[8]) - S[6], h = static_cast<double>(S[13]) - S[7];
    if (!(w > 0) || !(h > 0) || S[9] != S[7] || S[12] != S[6]) return -1;
    auto &Z = g.con18[static_cast<size_t>((S - g.P->SPR.data()) / SS)];
    if (!Z.first) { contorno18(X.mM[k], w, h, Z.second); Z.first = true; }
    if (Z.second.empty()) return 0;
    const Af &t = X.mT[k];
    const double te = t.e - S[6], tf = t.f - S[7];
    for (const float *p = Z.second.data(), *f = p + Z.second.size(); p < f; p += 3) {
      const double a = p[0] * t.a + p[1] * t.b, b = p[0] * t.c + p[1] * t.d, c = p[0] * te + p[1] * tf + p[2];
      const double m = a * cx + b * cy + c, e = std::fabs(a) * hx + std::fabs(b) * hy;
      if (m + e < 0) return 0;
      if (m - e < -CORTA_PX18) rR_.push_back({static_cast<float>(a), static_cast<float>(b), static_cast<float>(c), static_cast<float>(m)});
    }
  }
  const size_t nr = rR_.size();
  if (!nr) return -1;
  // (primero la que más saca: con lo que queda, las otras muchas veces ya no cortan nada)
  for (size_t i = 1; i < nr; i++) for (size_t j = i; j > 0 && rR_[j].m < rR_[j - 1].m; j--) std::swap(rR_[j], rR_[j - 1]);
  if (rV_.empty()) { rV_.resize(RV18); rI_.resize(3 * RV18); }
  rNv_ = rNi_ = 0;
  rLim_ = static_cast<float>(4e-3 * hx * hy);
  for (uint32_t k = 0; k + 2 < it.count;) {
    uint32_t e = k + 3;
    while (e + 2 < it.count && I[e] == I[k] && I[e + 1] == I[e - 1]) e += 3;
    int n = 2 + static_cast<int>((e - k) / 3), t = 0;
    if (n + nr > static_cast<size_t>(PTS18)) return -1;
    Pt18 A[2][PTS18];
    auto pon = [&](int i, uint32_t v) { A[0][i] = {sv[v].a, sv[v].b, sv[v].w, (sv[v].ref >> 28) == 8 ? static_cast<float>(sv[v].ref & 0xFFFFu) : 0.f}; };
    pon(0, I[k]); pon(1, I[k + 1]);
    for (int i = 2; i < n; i++) pon(i, I[k + 3 * static_cast<uint32_t>(i) - 4]);
    bool cortado = false;
    for (size_t r = 0; r < nr && n >= 3; r++) {
      const int m = lado18(A[t], n, rR_[r], A[t ^ 1]);
      if (m < 0) continue;
      n = m; t ^= 1; cortado = true;
    }
    if (n >= 3 && !pone18(A[t], n, sv[I[k]].ref, cortado)) return -1;
    k = e;
  }
  return rNi_ ? 1 : 0;
}
