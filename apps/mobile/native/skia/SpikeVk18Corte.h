// (decimoctava prueba, X_CARDV y X_CARDQ) el corte de una caja contra la tarjeta del post, con la cobertura del borde en los
// vértices. Solo cuentas, sin Skia ni Vulkan: lo incluyen VkR (SpikeVk18T.h) y sus pruebas en la PC. Va adentro de una clase o de
// un struct.
//
// La tarjeta es un rectángulo redondeado con un borde de 1 px: su cobertura vale 1 a más de medio píxel hacia adentro y 0 a más
// de medio píxel hacia afuera. Se parte en zonas convexas que no se superponen y que comparten sus vértices:
//  - el interior: cobertura 1;
//  - 4 franjas de 1 px, una por borde recto: la cobertura es lineal (1 en la línea de adentro, 0 en la de afuera) y va en los
//    vértices, multiplicada en el color. Van con el programa de siempre, en el mismo dibujo que el interior;
//  - la banda de cada esquina: lo único que sigue con la tarjeta en el shader de píxeles. Va en 1 a 4 sectores; cada uno es un
//    pentágono entre una cuerda del arco de adentro (radio menos medio píxel) y dos tangentes del de afuera (radio más medio).
//    Lo que queda del lado de adentro de la cuerda es del interior, y lo de afuera de las tangentes no se dibuja.
struct ZP { double x, y; };
struct Zona {
  int n = 0;
  int eje = -1;                           // (las franjas) con qué coordenada cambia la cobertura: 0 x, 1 y
  double c0 = 0, c1 = 1;                  // (las franjas) dónde vale 0 y dónde vale 1
  double x0 = 0, y0 = 0, x1 = 0, y1 = 0;  // su caja
  ZP p[24];                               // en el sentido de las agujas del reloj (con y hacia abajo)
  double r[24][3];                        // la recta de cada lado (r0 x + r1 y + r2, positivo adentro), para descartar con una caja
  void pon(double x, double y) {
    if (n && std::fabs(p[n - 1].x - x) < 1e-7 && std::fabs(p[n - 1].y - y) < 1e-7) return;
    p[n++] = {x, y};
  }
  void cierra(bool alReves = false) {
    while (n > 1 && std::fabs(p[n - 1].x - p[0].x) < 1e-7 && std::fabs(p[n - 1].y - p[0].y) < 1e-7) n--;
    if (n < 3) { n = 0; return; }
    if (alReves) std::reverse(p, p + n);
    x0 = x1 = p[0].x; y0 = y1 = p[0].y;
    for (int k = 1; k < n; k++) { x0 = std::min(x0, p[k].x); x1 = std::max(x1, p[k].x); y0 = std::min(y0, p[k].y); y1 = std::max(y1, p[k].y); }
    for (int k = 0; k < n; k++) {
      const ZP &a = p[k], &b = p[k + 1 < n ? k + 1 : 0];
      r[k][0] = a.y - b.y; r[k][1] = b.x - a.x; r[k][2] = -(r[k][0] * a.x + r[k][1] * a.y);
    }
  }
  // cuánto adentro del lado e está el punto más de afuera de una caja, y el más de adentro
  double menos(int e, const double *c) const { const double *q = r[e]; return q[0] * (q[0] > 0 ? c[0] : c[2]) + q[1] * (q[1] > 0 ? c[1] : c[3]) + q[2]; }
  double mas(int e, const double *c) const { const double *q = r[e]; return q[0] * (q[0] > 0 ? c[2] : c[0]) + q[1] * (q[1] > 0 ? c[3] : c[1]) + q[2]; }
};
// (una caja se descarta con este margen: más cerca, se prueba punto por punto. Así el resultado es el mismo que sin descartar)
static constexpr double LEJOS = 1e-6;
struct CardZ {
  bool ok = false;
  int nb[4] = {0, 0, 0, 0};
  Zona in, fr[4], ban[4][4];              // (las esquinas, en el orden de los radios: 0 arriba a la izquierda, 1 arriba a la
                                          //  derecha, 2 abajo a la derecha, 3 abajo a la izquierda; las franjas: 0 arriba,
                                          //  1 derecha, 2 abajo, 3 izquierda)
  double x0 = 0, y0 = 0, x1 = 0, y1 = 0;  // la tarjeta agrandada medio píxel: afuera no se pinta nada
  // (X_BORDE) entre qué x y entre qué y no hay ninguna esquina, y las rectas de adentro: izquierda, arriba, derecha, abajo
  double ex0 = 0, ex1 = 0, ey0 = 0, ey1 = 0, li = 0, ar = 0, de = 0, ab = 0;
};
// cuántos sectores lleva una esquina de r px de radio. Con N sectores, la banda pinta N (tan a - sen a cos a) r² + π r / 2 píxeles
// (a = 45° / N): 0,500 r², 0,121 r², 0,054 r² y 0,030 r² con 1, 2, 3 y 4. Cada uno suma 3 vértices y 3 triángulos por caja (unos
// 72 ns), y buena parte de esos píxeles no dejan de pintarse: pasan al programa común. Los límites salen de ponerle precio a las
// dos feeds con radios de 12 a 60 dp
static int sectores(double r) { return r < 34 ? 1 : r < 86 ? 2 : r < 145 ? 3 : 4; }
// las zonas de una tarjeta: su rect y sus 4 radios en dp, y los px por dp. nq: los sectores de cada esquina (0: según su radio)
static void zonas(CardZ &Z, double L, double T, double R, double B, const float *rad, double dpr, int nq) {
  Z = CardZ();
  const double h = 0.5 / dpr, W = R - L, H = B - T, lim = std::min(W, H) / 2;
  if (!(W > 4 * h) || !(H > 4 * h)) return;
  Z.ok = true;
  Z.x0 = L - h; Z.y0 = T - h; Z.x1 = R + h; Z.y1 = B + h;
  double ax[4], ay[4], xi[4], yi[4], xo[4], yo[4], sx[4], sy[4], rk[4];
  int ns[4];
  for (int k = 0; k < 4; k++) {
    sx[k] = k == 0 || k == 3 ? -1 : 1; sy[k] = k < 2 ? -1 : 1;
    rk[k] = std::max(0.0, std::min(static_cast<double>(rad[k]), lim));
    const double ra = std::max(rk[k], h);  // (hasta dónde llega la esquina: su radio, y medio píxel como mínimo)
    ax[k] = sx[k] < 0 ? L + ra : R - ra;
    ay[k] = sy[k] < 0 ? T + ra : B - ra;
    xi[k] = sx[k] < 0 ? L + h : R - h; xo[k] = sx[k] < 0 ? L - h : R + h;
    yi[k] = sy[k] < 0 ? T + h : B - h; yo[k] = sy[k] < 0 ? T - h : B + h;
    // (más de uno solo con el arco bien adentro de la esquina: con un radio de menos de medio píxel no hay arco de adentro)
    ns[k] = nq > 0 ? (rk[k] * dpr >= 8 ? std::min(nq, 4) : 1) : sectores(rk[k] * dpr);
  }
  // (radios de media tarjeta: las dos esquinas de un lado llegan al mismo punto)
  if (std::fabs(ax[0] - ax[1]) < 1e-7) ax[1] = ax[0];
  if (std::fabs(ax[3] - ax[2]) < 1e-7) ax[2] = ax[3];
  if (std::fabs(ay[1] - ay[2]) < 1e-7) ay[2] = ay[1];
  if (std::fabs(ay[0] - ay[3]) < 1e-7) ay[3] = ay[0];
  Z.ex0 = std::max(ax[0], ax[3]); Z.ex1 = std::min(ax[1], ax[2]); Z.ey0 = std::max(ay[0], ay[1]); Z.ey1 = std::min(ay[2], ay[3]);
  Z.li = L + h; Z.ar = T + h; Z.de = R - h; Z.ab = B - h;
  // las franjas, de una esquina a la otra
  auto franja = [&](int k, double a, double b, double fuera, double dentro) {
    Zona &z = Z.fr[k];
    if (b - a < 1e-7) return;
    z.eje = k == 0 || k == 2 ? 1 : 0;
    z.c0 = fuera; z.c1 = dentro;
    if (k == 0) { z.pon(a, fuera); z.pon(b, fuera); z.pon(b, dentro); z.pon(a, dentro); }
    if (k == 1) { z.pon(dentro, a); z.pon(fuera, a); z.pon(fuera, b); z.pon(dentro, b); }
    if (k == 2) { z.pon(a, dentro); z.pon(b, dentro); z.pon(b, fuera); z.pon(a, fuera); }
    if (k == 3) { z.pon(fuera, a); z.pon(dentro, a); z.pon(dentro, b); z.pon(fuera, b); }
    z.cierra();
  };
  franja(0, ax[0], ax[1], yo[0], yi[0]);
  franja(1, ay[1], ay[2], xo[1], xi[1]);
  franja(2, ax[3], ax[2], yo[2], yi[2]);
  franja(3, ay[0], ay[3], xo[0], xi[0]);
  // el interior: los 4 lados y, en cada esquina, las cuerdas del arco de adentro (desde el costado hasta arriba o abajo)
  double px[4][5], py[4][5];
  constexpr double Q = 1.5707963267948966;
  for (int k = 0; k < 4; k++) {
    const double ri = std::max(0.0, rk[k] - h), ro = rk[k] + h, cx = sx[k] < 0 ? L + rk[k] : R - rk[k], cy = sy[k] < 0 ? T + rk[k] : B - rk[k];
    const int N = ns[k];
    double ox[5], oy[5];
    px[k][0] = xi[k]; py[k][0] = ay[k]; px[k][N] = ax[k]; py[k][N] = yi[k];
    ox[0] = xo[k]; oy[0] = ay[k]; ox[N] = ax[k]; oy[N] = yo[k];
    for (int i = 1; i < N; i++) {
      const double c = std::cos(Q * i / N), s = std::sin(Q * i / N);
      px[k][i] = cx + sx[k] * ri * c; py[k][i] = cy + sy[k] * ri * s;
      ox[i] = cx + sx[k] * ro * c; oy[i] = cy + sy[k] * ro * s;
    }
    for (int i = 0; i < N; i++) {
      Zona &z = Z.ban[k][Z.nb[k]];
      z.pon(px[k][i], py[k][i]);
      z.pon(ox[i], oy[i]);
      if (N == 1) z.pon(xo[k], yo[k]);
      else { const double a = Q * (i + 0.5) / N, rv = ro / std::cos(Q / N / 2); z.pon(cx + sx[k] * rv * std::cos(a), cy + sy[k] * rv * std::sin(a)); }
      z.pon(ox[i + 1], oy[i + 1]);
      z.pon(px[k][i + 1], py[k][i + 1]);
      z.cierra(sx[k] * sy[k] < 0);
      if (z.n) Z.nb[k]++;
    }
  }
  Zona &z = Z.in;
  for (int i = 0; i <= ns[0]; i++) z.pon(px[0][i], py[0][i]);
  for (int i = ns[1]; i >= 0; i--) z.pon(px[1][i], py[1][i]);
  for (int i = 0; i <= ns[2]; i++) z.pon(px[2][i], py[2][i]);
  for (int i = ns[3]; i >= 0; i--) z.pon(px[3][i], py[3][i]);
  z.cierra();
}

// un punto de un polígono: en la tarjeta (x, y) y, si es un vértice de la caja, tal como vino en el post (px, py); w: su
// cobertura propia (los abanicos) o el registro de su pedazo; c: la de la tarjeta
struct Cp { double x, y; float px, py, w, c; bool nuevo; };
// de qué lado de la recta a-b cae un punto (positivo, adentro). Siempre con los extremos en el mismo orden: para las dos zonas que
// comparten un lado, el resultado es exactamente el opuesto
static double lado(const ZP &a, const ZP &b, double x, double y) {
  const bool sw = b.x < a.x || (b.x == a.x && b.y < a.y);
  const ZP &p = sw ? b : a, &q = sw ? a : b;
  const double v = (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
  return sw ? -v : v;
}
// el cruce de un borde del polígono con esa recta: el mismo punto, se recorra el borde en el sentido que sea
static Cp cruce(const Cp &A, const Cp &B, double va, double vb, const ZP &a, const ZP &b) {
  const bool sw = B.x < A.x || (B.x == A.x && B.y < A.y);
  const Cp &P = sw ? B : A, &Q = sw ? A : B;
  const double vp = sw ? vb : va, vq = sw ? va : vb, t = vp / (vp - vq);
  Cp r;
  r.x = a.x == b.x ? a.x : P.x + (Q.x - P.x) * t;
  r.y = a.y == b.y ? a.y : P.y + (Q.y - P.y) * t;
  r.px = r.py = 0;
  r.w = P.w == Q.w ? P.w : static_cast<float>(P.w + (static_cast<double>(Q.w) - P.w) * t);
  r.c = 1;
  r.nuevo = true;
  return r;
}
// (los arreglos son de CPM. Un polígono entra con CPE vértices como mucho, y cada uno de los hasta 20 lados de una zona le suma
// uno, así que nunca se pasa; los más grandes se parten antes, en cortaTarjeta)
static constexpr int CPM = 64, CPE = 40;
// un polígono convexo contra una zona; cj: su caja (x0, y0, x1, y1). Devuelve cuántos vértices quedan (0: no se tocan)
static int cortaZ(const Cp *in, int n, const Zona &z, const double *cj, Cp *out) {
  Cp t[2][CPM];
  double v[CPM];
  int w = 0;
  const Cp *A = in;
  bool cortado = false;
  for (int e = 0; e < z.n; e++) {
    if (z.menos(e, cj) > LEJOS) continue;
    if (z.mas(e, cj) < -LEJOS) return 0;
    const ZP &a = z.p[e], &b = z.p[e + 1 < z.n ? e + 1 : 0];
    bool todo = true, nada = true;
    for (int i = 0; i < n; i++) { v[i] = lado(a, b, A[i].x, A[i].y); if (v[i] < 0) todo = false; if (v[i] > 0) nada = false; }
    if (todo) continue;
    if (nada) return 0;
    Cp *O = t[w];
    int m = 0;
    for (int i = 0; i < n && m < CPM - 1; i++) {
      const int j = i + 1 < n ? i + 1 : 0;
      if (v[i] >= 0) O[m++] = A[i];
      if ((v[i] < 0 && v[j] > 0) || (v[i] > 0 && v[j] < 0)) O[m++] = cruce(A[i], A[j], v[i], v[j], a, b);
    }
    if (m < 3) return 0;
    A = O; n = m; w ^= 1;
    cortado = true;
  }
  int m = 0;
  for (int i = 0; i < n; i++) {
    Cp p = A[i];
    // (un vértice de la zona: exactamente el suyo, para que sea el mismo en la de al lado)
    if (p.nuevo)
      for (int k = 0; k < z.n; k++)
        if (std::fabs(p.x - z.p[k].x) < 1e-8 && std::fabs(p.y - z.p[k].y) < 1e-8) { p.x = z.p[k].x; p.y = z.p[k].y; break; }
    if (z.eje >= 0) p.c = static_cast<float>(std::min(1.0, std::max(0.0, ((z.eje ? p.y : p.x) - z.c0) / (z.c1 - z.c0))));
    else p.c = 1;
    if (m && std::fabs(out[m - 1].x - p.x) < 1e-8 && std::fabs(out[m - 1].y - p.y) < 1e-8) continue;
    out[m++] = p;
  }
  while (m > 1 && std::fabs(out[m - 1].x - out[0].x) < 1e-8 && std::fabs(out[m - 1].y - out[0].y) < 1e-8) m--;
  if (m < 3) return 0;
  if (cortado) {
    // (lo que quedó sin área no pinta nada)
    double s = 0;
    for (int i = 1; i + 1 < m; i++) s += (out[i].x - out[0].x) * (out[i + 1].y - out[0].y) - (out[i + 1].x - out[0].x) * (out[i].y - out[0].y);
    if (std::fabs(s) < 1e-9) return 0;
  }
  return m;
}
// lo que sale de una caja: vértices en las coordenadas del post, con su cobertura propia (o su registro) y la de la tarjeta, y
// los triángulos
struct PVc { float x, y, w, c; };
struct CPart {
  std::vector<PVc> v;
  std::vector<uint32_t> i;
  uint32_t np = 0;                                          // (cuántos polígonos)
  float x0 = 1e9f, y0 = 1e9f, x1 = -1e9f, y1 = -1e9f;
  uint32_t tab[256] = {};                                   // (X_BORDE) dónde puede haber un vértice igual
  void limpia() { v.clear(); i.clear(); np = 0; x0 = y0 = 1e9f; x1 = y1 = -1e9f; }
};
// las partes: 0, lo que va con el programa de siempre; 1 a 4, la banda de cada esquina, con la tarjeta en el shader; 5 a 8, las
// franjas que también van con la tarjeta en el shader: las de los bordes que se desvanecen de un abanico (el producto de dos
// coberturas que cambian no es lineal) y las de lo que lleva tono (su matriz es una sola para toda la operación)
static constexpr int PARTES = 9;
struct Corte { CPart p[PARTES]; void limpia() { for (auto &q : p) q.limpia(); } };
// agrega un polígono convexo: sin repetir los vértices que ya están, y partido en triángulos por las diagonales más cortas (cada
// diagonal repite los cuadrados de 2 × 2 píxeles que cruza)
static void agrega(CPart &o, const double *M, const Cp *p, int n) {
  uint32_t id[CPM];
  const size_t desde = o.v.size() > 40 ? o.v.size() - 40 : 0;
  for (int k = 0; k < n; k++) {
    PVc q;
    if (p[k].nuevo) { q.x = static_cast<float>(M[0] * p[k].x + M[2] * p[k].y + M[4]); q.y = static_cast<float>(M[1] * p[k].x + M[3] * p[k].y + M[5]); }
    else { q.x = p[k].px; q.y = p[k].py; }
    q.w = p[k].w; q.c = p[k].c;
    size_t j = o.v.size();
    for (size_t s = o.v.size(); s-- > desde;)
      if (o.v[s].x == q.x && o.v[s].y == q.y && o.v[s].w == q.w && o.v[s].c == q.c) { j = s; break; }
    if (j == o.v.size()) {
      o.v.push_back(q);
      o.x0 = std::min(o.x0, q.x); o.x1 = std::max(o.x1, q.x); o.y0 = std::min(o.y0, q.y); o.y1 = std::max(o.y1, q.y);
    }
    id[k] = static_cast<uint32_t>(j);
  }
  int a[CPM], m = n;
  for (int k = 0; k < n; k++) a[k] = k;
  // (el doble del área de un triángulo, y de lo que falta partir)
  auto dos = [&](int u, int v, int w) { return std::fabs((p[v].x - p[u].x) * (p[w].y - p[u].y) - (p[w].x - p[u].x) * (p[v].y - p[u].y)); };
  double resto = 0;
  if (n > 4) for (int k = 1; k + 1 < n; k++) resto += dos(0, k, k + 1);
  while (m > 3) {
    int b = 0;
    double d = 1e300;
    // (las mallas finas traen vértices en medio de un lado recto, los del polígono vecino: si se sacara uno con la diagonal entre
    // los de al lado, el borde ya no pasaría por él y al redondear podría quedar un píxel sin pintar o pintado dos veces. En la
    // primera vuelta no se usa ninguna diagonal que esté sobre un lado; la segunda, por si no queda otra)
    for (int v = n > 4 ? 0 : 1; v < 2 && d > 1e299; v++)
      for (int k = 0; k < m; k++) {
        const int u = a[k ? k - 1 : m - 1], w = a[k + 1 < m ? k + 1 : 0];
        const double e = (p[u].x - p[w].x) * (p[u].x - p[w].x) + (p[u].y - p[w].y) * (p[u].y - p[w].y);
        if (!(e < d - 1e-9)) continue;
        if (!v) { const double s = dos(u, a[k], w), r = std::min(s, resto - s); if (r < 0 || r * r < 1e-6 * e) continue; }
        d = e; b = k;
      }
    const int u = a[b ? b - 1 : m - 1], w = a[b + 1 < m ? b + 1 : 0];
    if (n > 4) resto -= dos(u, a[b], w);
    o.i.push_back(id[u]); o.i.push_back(id[a[b]]); o.i.push_back(id[w]);
    for (int k = b; k + 1 < m; k++) a[k] = a[k + 1];
    m--;
  }
  o.i.push_back(id[a[0]]); o.i.push_back(id[a[1]]); o.i.push_back(id[a[2]]);
  o.np++;
}
// (X_BORDE) un vértice, sin repetirlo si ya está. En lugar de recorrer los últimos 40, una tabla chica dice dónde puede haber uno
// igual; no hace falta vaciarla, porque se comprueba contra el vértice. Si dos caen en el mismo lugar, uno se repite y nada más
static uint32_t pon18(CPart &o, float x, float y, float w, float c) {
  uint32_t a, b;
  std::memcpy(&a, &x, 4); std::memcpy(&b, &y, 4);
  uint32_t &h = o.tab[((a * 0x9E3779B1u) ^ (b * 0x85EBCA77u)) >> 24];
  const uint32_t n = static_cast<uint32_t>(o.v.size());
  if (h < n) { const PVc &q = o.v[h]; if (q.x == x && q.y == y && q.w == w && q.c == c) return h; }
  o.v.push_back({x, y, w, c});
  o.x0 = std::min(o.x0, x); o.x1 = std::max(o.x1, x); o.y0 = std::min(o.y0, y); o.y1 = std::max(o.y1, y);
  return h = n;
}
// los triángulos de un polígono, por las diagonales más cortas (como en agrega)
static void triang18(CPart &o, const Cp *p, const uint32_t *id, int n) {
  auto tri = [&](int a, int b, int c) { const uint32_t t[3] = {id[a], id[b], id[c]}; o.i.insert(o.i.end(), t, t + 3); };
  if (n == 3) { tri(0, 1, 2); return; }
  auto largo = [&](int u, int w) { return (p[u].x - p[w].x) * (p[u].x - p[w].x) + (p[u].y - p[w].y) * (p[u].y - p[w].y); };
  if (n == 4) {
    if (largo(0, 2) < largo(3, 1) - 1e-9) { tri(0, 1, 2); tri(0, 2, 3); } else { tri(3, 0, 1); tri(1, 2, 3); }
    return;
  }
  int a[CPM], m = n;
  for (int k = 0; k < n; k++) a[k] = k;
  auto dos = [&](int u, int v, int w) { return std::fabs((p[v].x - p[u].x) * (p[w].y - p[u].y) - (p[w].x - p[u].x) * (p[v].y - p[u].y)); };
  double resto = 0;
  for (int k = 1; k + 1 < n; k++) resto += dos(0, k, k + 1);
  while (m > 3) {
    int b = 0;
    double d = 1e300;
    for (int v = 0; v < 2 && d > 1e299; v++)
      for (int k = 0; k < m; k++) {
        const int u = a[k ? k - 1 : m - 1], w = a[k + 1 < m ? k + 1 : 0];
        const double e = largo(u, w);
        if (!(e < d - 1e-9)) continue;
        if (!v) { const double s = dos(u, a[k], w), r = std::min(s, resto - s); if (r < 0 || r * r < 1e-6 * e) continue; }
        d = e; b = k;
      }
    const int u = a[b ? b - 1 : m - 1], w = a[b + 1 < m ? b + 1 : 0];
    resto -= dos(u, a[b], w);
    tri(u, a[b], w);
    for (int k = b; k + 1 < m; k++) a[k] = a[k + 1];
    m--;
  }
  tri(a[0], a[1], a[2]);
}
static void entero18(CPart &o, const Cp *p, int n) {
  uint32_t id[CPM];
  for (int k = 0; k < n; k++) id[k] = pon18(o, p[k].px, p[k].py, p[k].w, 1.f);
  triang18(o, p, id, n);
  o.np++;
}
static void agrega18(CPart &o, const double *M, const Cp *p, int n) {
  uint32_t id[CPM];
  for (int k = 0; k < n; k++)
    id[k] = p[k].nuevo ? pon18(o, static_cast<float>(M[0] * p[k].x + M[2] * p[k].y + M[4]), static_cast<float>(M[1] * p[k].x + M[3] * p[k].y + M[5]), p[k].w, p[k].c)
                       : pon18(o, p[k].px, p[k].py, p[k].w, p[k].c);
  triang18(o, p, id, n);
  o.np++;
}
// (X_BORDE) el caso más común: un polígono que cruza uno solo de los bordes rectos, lejos de las esquinas. Son dos cortes en la
// misma dirección, y el interior y la franja comparten los cruces de la recta de adentro. fr: la franja; A: el interior; B: donde
// va la franja (la misma parte, o la suya si lleva la tarjeta en el shader)
static void unBorde18(const Zona &fr, const double *M, const Cp *p, int n, CPart &A, CPart &B, bool sep) {
  const bool ey = fr.eje == 1;
  const double s = fr.c1 > fr.c0 ? 1 : -1, inv = 1 / (fr.c1 - fr.c0);
  double da[CPM], db[CPM];
  for (int i = 0; i < n; i++) { const double q = ey ? p[i].y : p[i].x; da[i] = s * (q - fr.c1); db[i] = s * (q - fr.c0); }
  // el cruce de un lado con la recta en c: el mismo punto, se recorra el lado en el sentido que sea
  auto cru = [&](int i, int j, const double *d, double c) {
    const bool sw = p[j].x < p[i].x || (p[j].x == p[i].x && p[j].y < p[i].y);
    const Cp &P = sw ? p[j] : p[i], &Q = sw ? p[i] : p[j];
    const double vp = sw ? d[j] : d[i], vq = sw ? d[i] : d[j], t = vp / (vp - vq);
    Cp r;
    r.x = ey ? P.x + (Q.x - P.x) * t : c;
    r.y = ey ? c : P.y + (Q.y - P.y) * t;
    r.px = static_cast<float>(M[0] * r.x + M[2] * r.y + M[4]); r.py = static_cast<float>(M[1] * r.x + M[3] * r.y + M[5]);
    r.w = P.w == Q.w ? P.w : static_cast<float>(P.w + (static_cast<double>(Q.w) - P.w) * t);
    r.c = 1; r.nuevo = true;
    return r;
  };
  Cp a[CPM], b[CPM];
  int na = 0, nb = 0;
  auto mete = [](Cp *o, int &m, const Cp &q) { if (m && std::fabs(o[m - 1].x - q.x) < 1e-8 && std::fabs(o[m - 1].y - q.y) < 1e-8) return; o[m++] = q; };
  for (int i = 0; i < n && na < CPM - 2 && nb < CPM - 3; i++) {
    const int j = i + 1 < n ? i + 1 : 0;
    if (da[i] >= 0) { Cp q = p[i]; q.c = 1; mete(a, na, q); }
    if (da[i] <= 0 && db[i] >= 0) { Cp q = p[i]; q.c = sep ? 1.f : static_cast<float>(std::min(1.0, std::max(0.0, ((ey ? q.y : q.x) - fr.c0) * inv))); mete(b, nb, q); }
    const bool ca = (da[i] < 0 && da[j] > 0) || (da[i] > 0 && da[j] < 0), cb = (db[i] < 0 && db[j] > 0) || (db[i] > 0 && db[j] < 0);
    if (!ca && !cb) continue;
    Cp qa, qb;
    if (ca) { qa = cru(i, j, da, fr.c1); mete(a, na, qa); }
    if (cb) { qb = cru(i, j, db, fr.c0); if (!sep) qb.c = 0; }
    // (de afuera hacia adentro se cruza primero la recta de afuera)
    if (cb && da[i] < da[j]) mete(b, nb, qb);
    if (ca) mete(b, nb, qa);
    if (cb && da[i] >= da[j]) mete(b, nb, qb);
  }
  auto cierra = [&](Cp *o, int m, CPart &Pt) {
    while (m > 1 && std::fabs(o[m - 1].x - o[0].x) < 1e-8 && std::fabs(o[m - 1].y - o[0].y) < 1e-8) m--;
    if (m < 3) return;
    double ar = 0;
    for (int i = 1; i + 1 < m; i++) ar += (o[i].x - o[0].x) * (o[i + 1].y - o[0].y) - (o[i + 1].x - o[0].x) * (o[i].y - o[0].y);
    if (std::fabs(ar) < 1e-9) return;
    uint32_t id[CPM];
    for (int k = 0; k < m; k++) id[k] = pon18(Pt, o[k].px, o[k].py, o[k].w, o[k].c);
    triang18(Pt, o, id, m);
    Pt.np++;
  };
  cierra(a, na, A);
  cierra(b, nb, B);
}
static bool toca(const Zona &z, double x0, double y0, double x1, double y1) { return z.n && x0 < z.x1 && x1 > z.x0 && y0 < z.y1 && y1 > z.y0; }
static bool adentro(const Zona &z, const Cp *p, int n, const double *cj) {
  for (int e = 0; e < z.n; e++) {
    if (z.menos(e, cj) > LEJOS) continue;
    for (int i = 0; i < n; i++)
      if (lado(z.p[e], z.p[e + 1 < z.n ? e + 1 : 0], p[i].x, p[i].y) < 0) return false;
  }
  return z.n > 0;
}
// un polígono convexo de una caja contra la tarjeta entera. M: de la tarjeta al post (a, b, c, d, e, f); sep: las franjas, con la
// tarjeta en el shader
static void cortaTarjeta(const CardZ &Z, const double *M, const Cp *p, int n, bool sep, Corte &out, bool corto = false) {
  if (n > CPE) {
    // (partido en dos por una diagonal)
    const int h = n / 2;
    std::vector<Cp> b(p + h, p + n);
    b.push_back(p[0]);
    cortaTarjeta(Z, M, p, h + 1, sep, out, corto);
    cortaTarjeta(Z, M, b.data(), static_cast<int>(b.size()), sep, out, corto);
    return;
  }
  double x0 = 1e300, y0 = 1e300, x1 = -1e300, y1 = -1e300;
  for (int k = 0; k < n; k++) {
    x0 = std::min(x0, p[k].x); x1 = std::max(x1, p[k].x); y0 = std::min(y0, p[k].y); y1 = std::max(y1, p[k].y);
    if (p[k].w != p[0].w) sep = true;
  }
  if (n < 3 || x1 <= Z.x0 || x0 >= Z.x1 || y1 <= Z.y0 || y0 >= Z.y1) return;
  const double cj[4] = {x0, y0, x1, y1};
  if (corto) {
    // lejos de las esquinas, en una de las dos direcciones: adentro, o cruzando uno solo de los bordes
    const bool enX = x0 >= Z.ex0 && x1 <= Z.ex1, enY = y0 >= Z.ey0 && y1 <= Z.ey1;
    if (enX || enY) {
      const double lo = enX ? y0 - Z.ar : x0 - Z.li, hi = enX ? Z.ab - y1 : Z.de - x1;
      if (lo >= 0 && hi >= 0) { entero18(out.p[0], p, n); return; }
      if (lo >= 0 || hi >= 0) {
        const int k = enX ? (lo < 0 ? 0 : 2) : (lo < 0 ? 3 : 1);
        if (Z.fr[k].n) { unBorde18(Z.fr[k], M, p, n, out.p[0], out.p[sep ? 5 + k : 0], sep); return; }
      }
    }
  }
  auto mete = [corto](CPart &o, const double *Mt, const Cp *pt, int m) { if (corto) agrega18(o, Mt, pt, m); else agrega(o, Mt, pt, m); };
  Cp q[CPM];
  if (adentro(Z.in, p, n, cj)) { mete(out.p[0], M, p, n); return; }
  if (toca(Z.in, x0, y0, x1, y1)) {
    const int m = cortaZ(p, n, Z.in, cj, q);
    if (m) mete(out.p[0], M, q, m);
  }
  for (int k = 0; k < 4; k++) {
    if (toca(Z.fr[k], x0, y0, x1, y1)) {
      const int m = cortaZ(p, n, Z.fr[k], cj, q);
      if (m) {
        if (sep) for (int i = 0; i < m; i++) q[i].c = 1;
        mete(out.p[sep ? 5 + k : 0], M, q, m);
      }
    }
    for (int j = 0; j < Z.nb[k]; j++) {
      if (!toca(Z.ban[k][j], x0, y0, x1, y1)) continue;
      const int m = cortaZ(p, n, Z.ban[k][j], cj, q);
      if (m) mete(out.p[1 + k], M, q, m);
    }
  }
}
