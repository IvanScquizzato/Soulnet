// Decimoctava prueba, las mallas finas: varios polígonos convexos por caja en lugar de uno por renglón, para no pintar lo
// vacío que hay entre las letras, en los huecos de un marco o entre las puntas de una estrella. Se incluye dentro de namespace
// snmesh (SpikeFeed.h) y también en la prueba de la PC (tools/t18/malla_test.cpp).
//
// Un vértice y su triángulo cuestan unos 24 ns y pintar un píxel, unos 0,19 (medidos en el banco): conviene agregar un
// polígono si saca más de unos 126 px por vértice.
//
// Lo que hay que cubrir, exacto: la lectura con filtro de un texel llega a medio texel más allá de sus vecinos, así que el
// texel (i, j) pinta en [i - 0,5; i + 1,5] × [j - 0,5; j + 1,5]. En la grilla corrida medio texel, eso son 4 celdas enteras:
// la celda (a, b), de a - 0,5 a a + 0,5, pinta algo si alguno de sus 4 texels tiene alfa. Todos los cortes van por los bordes
// de esas celdas.
//
// 1. Se parte en dos por la línea (vertical u horizontal) que deja menos área entre las dos envolventes convexas, y cada
//    parte, de nuevo. Las áreas de todos los cortes salen de una sola pasada por filas y otra por columnas.
// 2. De abajo para arriba: si las dos partes cuestan más que la envolvente entera, queda la entera.
// 3. Cada envolvente se simplifica hacia afuera (nunca sale de su rectángulo: dos polígonos no se pisan).
// 4. En un corte que pasa por algo pintado, los dos lados llevan los mismos vértices (sin eso, al girar la caja, quedarían
//    píxeles sin pintar o pintados dos veces en la unión).
struct Fina18 {
  // (ns por píxel y por vértice con su triángulo. El vértice cuesta 24, pero con 60 se ahorra casi lo mismo con un tercio
  // menos de vértices, y esos los escribe la CPU en cada cuadro)
  double NS_PX = 0.19, NS_V = 60;
  int PROF = 6;  // cuántos cortes seguidos, como mucho
  struct Pt { double x, y; };
  typedef std::vector<Pt> Pol;
  int W = 0, H = 0, NW = 0, NH = 0;  // (celdas y palabras por fila y por columna)
  double kx = 1, ky = 1, esc = 1;    // px de la pantalla por texel
  std::vector<uint64_t> F, C;        // las celdas con algo, por filas y por columnas
  // (los cortes se buscan en una grilla 4 veces más gruesa, FG y CG, y caen en sus líneas; las envolventes son exactas)
  int GW = 0, GH = 0, GNW = 0, GNH = 0;
  std::vector<uint64_t> FG, CG;
  struct Nodo { int a0, a1, b0, b1; int h0 = -1, h1 = -1; double costo = 0; Pol p; };
  std::vector<Nodo> N;
  std::vector<double> P_, Q_;

  // M, de h filas por w columnas (nw palabras por fila), por columnas
  static void traspone(const std::vector<uint64_t> &M, int w, int h, int nw, int nh, std::vector<uint64_t> &O) {
    O.assign(static_cast<size_t>(nh) * w, 0);
    for (int b = 0; b < h; b += 64)
      for (int z = 0; z < nw; z++) {
        uint64_t m[64], any = 0;
        for (int q = 0; q < 64; q++) any |= m[q] = b + q < h ? M[static_cast<size_t>(b + q) * nw + z] : 0;
        if (!any) continue;
        uint64_t k = 0x00000000FFFFFFFFull;
        for (int j = 32; j; j >>= 1, k ^= k << j)
          for (int q = 0; q < 64; q = ((q | j) + 1) & ~j) { const uint64_t t = ((m[q] >> j) ^ m[q | j]) & k; m[q | j] ^= t; m[q] ^= t << j; }
        for (int q = 0; q < 64 && z * 64 + q < w; q++) O[static_cast<size_t>(z * 64 + q) * nh + (b >> 6)] = m[q];
      }
  }
  static uint64_t junta4(uint64_t x) {  // (cada 4 bits, uno: 16 bits)
    x |= x >> 1; x |= x >> 2; x &= 0x1111111111111111ull;
    x = (x | (x >> 3)) & 0x0303030303030303ull;
    x = (x | (x >> 6)) & 0x000F000F000F000Full;
    x = (x | (x >> 12)) & 0x000000FF000000FFull;
    return (x | (x >> 24)) & 0xFFFFull;
  }
  static int primero(const uint64_t *r, int a, int b) {  // (el primer bit prendido en [a, b), o -1)
    int w = a >> 6;
    uint64_t v = r[w] & (~0ull << (a & 63));
    const int e = (b - 1) >> 6;
    for (;;) {
      if (v) { const int k = (w << 6) + __builtin_ctzll(v); return k < b ? k : -1; }
      if (++w > e) return -1;
      v = r[w];
    }
  }
  static int ultimo(const uint64_t *r, int a, int b) {
    int w = (b - 1) >> 6;
    uint64_t v = r[w] & (~0ull >> (63 - ((b - 1) & 63)));
    const int e = a >> 6;
    for (;;) {
      if (v) { const int k = (w << 6) + 63 - __builtin_clzll(v); return k >= a ? k : -1; }
      if (--w < e) return -1;
      v = r[w];
    }
  }
  // media envolvente (los puntos llegan ordenados por el eje t): s = 1, el lado de los mayores; -1, el de los menores
  struct Ca { double t, v, A; };  // (A: el área acumulada debajo)
  struct Cad {
    double s;
    std::vector<Ca> c;
    size_t n = 0;
    void limpia(size_t cuantos) { if (c.size() < cuantos + 4) c.resize(cuantos + 4); n = 0; }
    void pon(double T, double V) {
      Ca *q = c.data();
      while (n && q[n - 1].t == T) { if (s * (V - q[n - 1].v) <= 0) return; n--; }
      while (n >= 2 && s * ((q[n - 1].v - q[n - 2].v) * (T - q[n - 2].t) - (V - q[n - 2].v) * (q[n - 1].t - q[n - 2].t)) <= 0) n--;
      const double A = n ? q[n - 1].A + (T - q[n - 1].t) * (V + q[n - 1].v) / 2 : 0;
      q[n++] = {T, V, A};
    }
  };
  Cad ca{1, {}, 0}, cb{-1, {}, 0};
  // el área de la envolvente de las líneas [u0, k) para cada k, en O; de atrás para adelante con inv (las líneas [k, u1))
  void acumula(const std::vector<uint64_t> &M, int nw, int u0, int u1, int v0, int v1, bool inv, std::vector<double> &O) {
    O.assign(static_cast<size_t>(u1 - u0 + 1), 0);
    ca.limpia(2 * static_cast<size_t>(u1 - u0)); cb.limpia(2 * static_cast<size_t>(u1 - u0));
    double ar = 0;
    for (int z = 0; z < u1 - u0; z++) {
      const int u = inv ? u1 - 1 - z : u0 + z;
      const uint64_t *r = &M[static_cast<size_t>(u) * nw];
      const int l = primero(r, v0, v1);
      if (l >= 0) {
        const int m = ultimo(r, v0, v1) + 1;
        const double t0 = inv ? -(u + 1) : u, t1 = t0 + 1;
        ca.pon(t0, m); ca.pon(t1, m);
        cb.pon(t0, l); cb.pon(t1, l);
        ar = ca.c[ca.n - 1].A - cb.c[cb.n - 1].A;
      }
      O[static_cast<size_t>(inv ? u - u0 : u - u0 + 1)] = ar;
    }
  }
  // el borde de una celda, en texels (las de los bordes de la caja, por la mitad)
  double tx(int a) const { return a <= 0 ? 0 : a >= W ? W - 1 : a - 0.5; }
  double ty(int b) const { return b <= 0 ? 0 : b >= H ? H - 1 : b - 0.5; }
  // la envolvente de lo que hay en el nodo, en texels; devuelve cuántas celdas tienen algo
  double envolvente(const Nodo &n, Pol &o) {
    ca.limpia(2 * static_cast<size_t>(n.b1 - n.b0)); cb.limpia(2 * static_cast<size_t>(n.b1 - n.b0));
    long hay = 0;
    const int w0 = n.a0 >> 6, w1 = (n.a1 - 1) >> 6;
    const uint64_t m0 = ~0ull << (n.a0 & 63), m1 = ~0ull >> (63 - ((n.a1 - 1) & 63));
    for (int b = n.b0; b < n.b1; b++) {
      const uint64_t *r = &F[static_cast<size_t>(b) * NW];
      const int l = primero(r, n.a0, n.a1);
      if (l < 0) continue;
      const int m = ultimo(r, n.a0, n.a1) + 1;
      ca.pon(ty(b), tx(m)); ca.pon(ty(b + 1), tx(m));
      cb.pon(ty(b), tx(l)); cb.pon(ty(b + 1), tx(l));
      for (int z = w0; z <= w1; z++) hay += __builtin_popcountll(r[z] & (z == w0 ? m0 : ~0ull) & (z == w1 ? m1 : ~0ull));
    }
    o.clear();
    for (size_t k = 0; k < ca.n; k++) o.push_back({ca.c[k].v, ca.c[k].t});
    for (size_t k = cb.n; k-- > 0;) o.push_back({cb.c[k].v, cb.c[k].t});
    return static_cast<double>(hay);
  }
  static double area(const Pol &p) {
    double a = 0;
    for (size_t k = 0; k < p.size(); k++) { const Pt &u = p[k], &v = p[(k + 1) % p.size()]; a += u.x * v.y - v.x * u.y; }
    return std::fabs(a) / 2;
  }
  // menos lados, siempre hacia afuera: un lado se saca alargando sus dos vecinos hasta que se cruzan, dentro del rectángulo
  void simplifica(const Nodo &n, Pol &p) const {
    const double X0 = tx(n.a0), X1 = tx(n.a1), Y0 = ty(n.b0), Y1 = ty(n.b1);
    const double th = NS_V / NS_PX / esc;  // (en texels²)
    // (los puntos repetidos y los que están en medio de un lado, primero)
    for (size_t k = 0; k < p.size() && p.size() > 3;) {
      const size_t m = p.size();
      const Pt &a = p[(k + m - 1) % m], &b = p[k], &c = p[(k + 1) % m];
      if (std::fabs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) < 1e-9) p.erase(p.begin() + static_cast<long>(k)); else k++;
    }
    auto saca = [&](size_t i, Pt &q) -> double {
      const size_t m = p.size();
      const Pt &a = p[(i + m - 1) % m], &b = p[i], &c = p[(i + 1) % m], &d = p[(i + 2) % m];
      const double rx = b.x - a.x, ry = b.y - a.y, qx = c.x - d.x, qy = c.y - d.y, ex = c.x - b.x, ey = c.y - b.y, det = rx * qy - ry * qx;
      if (std::fabs(det) < 1e-12) return INFINITY;
      const double t = (ex * qy - ey * qx) / det, s = (ex * ry - ey * rx) / det;
      if (!(t >= 0) || !(s >= 0)) return INFINITY;
      q = {b.x + rx * t, b.y + ry * t};
      if (q.x < X0 - 1e-9 || q.x > X1 + 1e-9 || q.y < Y0 - 1e-9 || q.y > Y1 + 1e-9) return INFINITY;
      q.x = std::min(std::max(q.x, X0), X1); q.y = std::min(std::max(q.y, Y0), Y1);
      return std::fabs(rx * t * ey - ry * t * ex) / 2;
    };
    // (una pasada por los casi derechos: la envolvente de una curva trae un vértice por escalón)
    for (double lim : {th / 60, th / 20, th / 6}) {
      for (size_t i = 0; i < p.size() && p.size() > 8;) {
        Pt q;
        if (saca(i, q) <= lim) { const size_t c = (i + 1) % p.size(); p[i] = q; p.erase(p.begin() + static_cast<long>(c)); if (c < i) i--; }
        i++;
      }
    }
    while (p.size() > 3) {
      double best = th;
      size_t bi = p.size();
      Pt bq{0, 0};
      for (size_t i = 0; i < p.size(); i++) { Pt q; const double a = saca(i, q); if (a <= best) { best = a; bi = i; bq = q; } }
      if (bi == p.size()) break;
      const size_t c = (bi + 1) % p.size();
      p[bi] = bq;
      p.erase(p.begin() + static_cast<long>(c));
    }
  }
  double costo(const Pol &p) const { return p.size() < 3 ? 0 : area(p) * esc * NS_PX + p.size() * NS_V; }
  // achica el rectángulo a lo que tiene adentro; false si está vacío
  bool ajusta(Nodo &n) const {
    while (n.b0 < n.b1 && primero(&F[static_cast<size_t>(n.b0) * NW], n.a0, n.a1) < 0) n.b0++;
    while (n.b1 > n.b0 && primero(&F[static_cast<size_t>(n.b1 - 1) * NW], n.a0, n.a1) < 0) n.b1--;
    if (n.b0 >= n.b1) return false;
    while (primero(&C[static_cast<size_t>(n.a0) * NH], n.b0, n.b1) < 0) n.a0++;
    while (primero(&C[static_cast<size_t>(n.a1 - 1) * NH], n.b0, n.b1) < 0) n.a1--;
    return true;
  }
  int parte(int a0, int a1, int b0, int b1, int prof) {
    Nodo n{a0, a1, b0, b1};
    if (!ajusta(n)) return -1;
    const double hay = envolvente(n, n.p);
    simplifica(n, n.p);
    n.costo = costo(n.p);
    const int id = static_cast<int>(N.size());
    N.push_back(n);
    if (prof >= PROF) return id;
    // el corte que deja menos área; lo vacío que se puede sacar tiene que valer más que otro polígono (4 vértices)
    if ((area(n.p) - hay) * esc * NS_PX < 4 * NS_V) return id;
    double best = INFINITY;
    int corte = -1;
    bool vert = false;
    for (int e = 0; e < 2; e++) {
      const int u0 = e ? n.a0 : n.b0, u1 = e ? n.a1 : n.b1, v0 = e ? n.b0 : n.a0, v1 = e ? n.b1 : n.a1;
      const int g0 = u0 >> 2, g1 = (u1 + 3) >> 2;
      acumula(e ? CG : FG, e ? GNH : GNW, g0, g1, v0 >> 2, (v1 + 3) >> 2, false, P_);
      acumula(e ? CG : FG, e ? GNH : GNW, g0, g1, v0 >> 2, (v1 + 3) >> 2, true, Q_);
      for (int k = 1; k < g1 - g0; k++) { const double s = P_[static_cast<size_t>(k)] + Q_[static_cast<size_t>(k)]; if (s < best) { best = s; corte = (g0 + k) << 2; vert = e == 1; } }
    }
    if (corte < 0) return id;
    // (sin ganar área no se sigue, salvo que quede mucho vacío adentro: un marco necesita varios cortes)
    const int h0 = vert ? parte(n.a0, corte, n.b0, n.b1, prof + 1) : parte(n.a0, n.a1, n.b0, corte, prof + 1);
    const int h1 = vert ? parte(corte, n.a1, n.b0, n.b1, prof + 1) : parte(n.a0, n.a1, corte, n.b1, prof + 1);
    const double c = (h0 >= 0 ? N[static_cast<size_t>(h0)].costo : 0) + (h1 >= 0 ? N[static_cast<size_t>(h1)].costo : 0);
    if (c < N[static_cast<size_t>(id)].costo) { N[static_cast<size_t>(id)].h0 = h0; N[static_cast<size_t>(id)].h1 = h1; N[static_cast<size_t>(id)].costo = c; }
    return id;
  }
  void hojas(int k, std::vector<Pol> &o) {
    if (k < 0) return;
    const Nodo &n = N[static_cast<size_t>(k)];
    if (n.h0 < 0 && n.h1 < 0) { if (n.p.size() >= 3) o.push_back(n.p); return; }
    hojas(n.h0, o); hojas(n.h1, o);
  }
  bool hay(int a, int b) const { return a >= 0 && b >= 0 && a < W && b < H && (F[static_cast<size_t>(b) * NW + (a >> 6)] >> (a & 63) & 1); }
  // los vértices de los vecinos que caen en medio de un lado, si ahí hay algo pintado
  void cose(std::vector<Pol> &L) const {
    std::vector<Pol> R(L.size());
    for (size_t q = 0; q < L.size(); q++) {
      const Pol &p = L[q];
      for (size_t i = 0; i < p.size(); i++) {
        const Pt &a = p[i], &b = p[(i + 1) % p.size()];
        R[q].push_back(a);
        const bool vx = a.x == b.x, hy = a.y == b.y;
        if (vx == hy) continue;
        std::vector<double> m;
        for (size_t z = 0; z < L.size(); z++) {
          if (z == q) continue;
          for (const Pt &c : L[z]) {
            if (vx ? c.x != a.x : c.y != a.y) continue;
            const double t = vx ? c.y : c.x, t0 = vx ? std::min(a.y, b.y) : std::min(a.x, b.x), t1 = vx ? std::max(a.y, b.y) : std::max(a.x, b.x);
            if (t > t0 + 1e-6 && t < t1 - 1e-6) m.push_back(t);
          }
        }
        if (m.empty()) continue;
        std::sort(m.begin(), m.end());
        m.erase(std::unique(m.begin(), m.end()), m.end());
        const bool sube = vx ? b.y > a.y : b.x > a.x;
        if (!sube) std::reverse(m.begin(), m.end());
        for (double t : m) R[q].push_back(vx ? Pt{a.x, t} : Pt{t, a.y});
      }
    }
    L.swap(R);
  }
  // Los triángulos salen en abanico del primer vértice: si estuviera en un lado con otros vértices en el medio, quedarían
  // triángulos sin área que, al redondear los vértices, pintan algún píxel dos veces. (xy: x, y de cada uno)
  template <typename T> static void arranca(std::vector<T> &xy) {
    const size_t n = xy.size() / 2;
    if (n < 4) return;
    auto cr = [&](size_t i, size_t j, size_t k) {
      return std::fabs((xy[2 * j] - xy[2 * i]) * (xy[2 * k + 1] - xy[2 * i + 1]) - (xy[2 * k] - xy[2 * i]) * (xy[2 * j + 1] - xy[2 * i + 1]));
    };
    double mejor = -1;
    size_t s = 0;
    for (size_t i = 0; i < n; i++) {
      const double v = std::min(cr(i, (i + 1) % n, (i + 2) % n), cr(i, (i + n - 1) % n, (i + n - 2) % n));
      if (v > mejor * 1.0001 + 1e-9) { mejor = v; s = i; }
    }
    if (s) std::rotate(xy.begin(), xy.begin() + 2 * static_cast<long>(s), xy.end());
  }
  // cuánto cuesta dibujar una malla (ns), con S px de la pantalla en toda la caja
  double costoDe(const std::vector<double> &m, double S) const {
    double c = 0;
    size_t o = 1;
    for (int q = 0; q < static_cast<int>(m[0]); q++) {
      const size_t n = static_cast<size_t>(m[o++]);
      double a = 0;
      for (size_t i = 0; i < n; i++) { const size_t j = (i + 1) % n; a += m[o + 2 * i] * m[o + 2 * j + 1] - m[o + 2 * j] * m[o + 2 * i + 1]; }
      c += std::fabs(a) / 2 * S * NS_PX + static_cast<double>(n) * NS_V;
      o += 2 * n;
    }
    return c;
  }
  // la malla, como la de meshOf (nPolígonos, n, u, v, …); false si está vacía
  bool arma(const uint8_t *px, int w, int h, int bpp, double sx, double sy, std::vector<double> &out) {
    W = w + 1; H = h + 1; NW = (W + 63) >> 6; NH = (H + 63) >> 6;
    kx = sx / w; ky = sy / h; esc = kx * ky;
    F.assign(static_cast<size_t>(NW) * H, 0);
    std::vector<uint64_t> R(static_cast<size_t>(NW));
    std::vector<uint8_t> fila(static_cast<size_t>(w) + 8, 0);
    for (int y = 0; y < h; y++) {
      const uint8_t *r = px + static_cast<size_t>(y) * w * bpp;
      if (bpp == 4) { for (int x = 0; x < w; x++) fila[static_cast<size_t>(x)] = r[4 * static_cast<size_t>(x) + 3]; } else std::memcpy(fila.data(), r, static_cast<size_t>(w));
      std::fill(R.begin(), R.end(), 0);
      for (int x = 0; x < w; x += 8) {
        uint64_t v;  // (los que pasan de 1, de a 8)
        std::memcpy(&v, fila.data() + x, 8);
        v &= 0xFEFEFEFEFEFEFEFEull;
        v = (((v & 0x7F7F7F7F7F7F7F7Full) + 0x7F7F7F7F7F7F7F7Full) | v) & 0x8080808080808080ull;
        R[static_cast<size_t>(x >> 6)] |= (((v >> 7) * 0x0102040810204080ull) >> 56) << (x & 63);
      }
      uint64_t *f0 = &F[static_cast<size_t>(y) * NW], *f1 = f0 + NW, lleva = 0;
      for (int z = 0; z < NW; z++) {
        const uint64_t v = R[static_cast<size_t>(z)], d = v | (v << 1) | lleva;
        lleva = v >> 63;
        f0[z] |= d; f1[z] |= d;
      }
    }
    traspone(F, W, H, NW, NH, C);
    GW = (W + 3) >> 2; GH = (H + 3) >> 2; GNW = (GW + 63) >> 6; GNH = (GH + 63) >> 6;
    FG.assign(static_cast<size_t>(GNW) * GH, 0);
    for (int g = 0; g < GH; g++)
      for (int z = 0; z < NW; z++) {
        uint64_t v = 0;
        for (int q = 4 * g; q < std::min(H, 4 * g + 4); q++) v |= F[static_cast<size_t>(q) * NW + z];
        if (v) FG[static_cast<size_t>(g) * GNW + (z >> 2)] |= junta4(v) << (16 * (z & 3));
      }
    traspone(FG, GW, GH, GNW, GNH, CG);
    N.clear();
    const int r = parte(0, W, 0, H, 0);
    if (r < 0) return false;
    std::vector<Pol> L;
    hojas(r, L);
    cose(L);
    out.assign(1, static_cast<double>(L.size()));
    for (const Pol &p : L) {
      out.push_back(static_cast<double>(p.size()));
      std::vector<double> xy;
      for (const Pt &q : p) { xy.push_back(q.x); xy.push_back(q.y); }
      arranca(xy);
      for (size_t i = 0; i < p.size(); i++) { out.push_back(xy[2 * i] / w); out.push_back(xy[2 * i + 1] / h); }
    }
    return true;
  }
};
