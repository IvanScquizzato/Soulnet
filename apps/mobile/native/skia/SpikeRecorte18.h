// (decimoctava prueba) Lo que está dentro de un elemento del Fondo, recortado en la CPU con la forma de su contenedor. Antes
// lo hacía el stencil, y un cuadro con uno de esos Fondos no se podía armar con los vértices ya calculados. La regla es la
// misma del stencil: par-impar. Una forma convexa es un solo pedazo. Una que no lo es (una estrella, un corazón, una a mitad
// de la transformación, que hasta se puede cruzar a sí misma) se parte en pedazos convexos que se tocan solo en líneas
// horizontales, con la misma y exacta de los dos lados: ni se pisan ni dejan huecos.
// No depende de nada del renderer: tools/t18/recorte_test.cpp la prueba en la PC.
#pragma once
#include <algorithm>
#include <cmath>
#include <utility>
#include <vector>

namespace rec18 {
struct P2 { double x, y; };
// un pedazo convexo, con lo de adentro del lado positivo de cada lado; y su caja
struct Pieza { std::vector<P2> p; double x0 = 0, y0 = 0, x1 = 0, y1 = 0; };
struct Zona { std::vector<Pieza> z; };

inline double area(const std::vector<P2> &p) {
  double a = 0;
  for (size_t i = 0, j = p.size() - 1; i < p.size(); j = i++) a += p[j].x * p[i].y - p[i].x * p[j].y;
  return a / 2;
}
inline void pone(std::vector<P2> &p, Zona &Z) {
  if (p.size() < 3) return;
  const double a = area(p);
  if (std::fabs(a) < 1e-9) return;
  if (a < 0) std::reverse(p.begin(), p.end());
  Pieza q;
  q.x0 = q.y0 = 1e30; q.x1 = q.y1 = -1e30;
  for (const P2 &v : p) { q.x0 = std::min(q.x0, v.x); q.x1 = std::max(q.x1, v.x); q.y0 = std::min(q.y0, v.y); q.y1 = std::max(q.y1, v.y); }
  q.p.swap(p);
  Z.z.push_back(std::move(q));
}
// sin puntos repetidos ni alineados (los que se corren menos de 5e-5 dp de la recta: un trigésimo del paso del rasterizador)
inline void limpia(const std::vector<P2> &p, std::vector<P2> &q) {
  q.clear();
  const size_t n = p.size();
  for (size_t i = 0; i < n; i++) {
    const P2 a = q.empty() ? p[n - 1] : q.back(), b = p[i], c = p[(i + 1) % n];
    const double ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
    if (ux * ux + uy * uy < 1e-12) continue;
    if (std::fabs(ux * vy - uy * vx) <= 5e-5 * std::hypot(c.x - a.x, c.y - a.y) && ux * vx + uy * vy > 0) continue;
    q.push_back(b);
  }
}
// ¿convexo? Todos los giros para el mismo lado y una sola vuelta (el sentido en x y en y cambia 2 veces como mucho)
inline bool convexo(const std::vector<P2> &p) {
  const size_t n = p.size();
  double s = 0;
  int cx = 0, cy = 0;
  double sx = 0, sy = 0;
  for (size_t i = 0; i < n; i++) {
    const P2 &c = p[(i + n - 1) % n];
    if (p[i].x != c.x) sx = p[i].x - c.x;
    if (p[i].y != c.y) sy = p[i].y - c.y;
  }
  for (size_t i = 0; i < n; i++) {
    const P2 &a = p[i], &b = p[(i + 1) % n], &c = p[(i + 2) % n];
    const double ux = b.x - a.x, uy = b.y - a.y, k = ux * (c.y - b.y) - uy * (c.x - b.x);
    if (k != 0) { if (s == 0) s = k; else if (s * k < 0) return false; }
    if (ux != 0) { if (ux * sx < 0) cx++; sx = ux; }
    if (uy != 0) { if (uy * sy < 0) cy++; sy = uy; }
  }
  return s != 0 && cx <= 2 && cy <= 2;
}
// partido en bandas horizontales, entre los puntos y los cruces de sus lados; las que siguen a otra sin dejar de ser convexas
// se juntan
inline void bandas(const std::vector<P2> &p, Zona &Z) {
  const int n = static_cast<int>(p.size());
  std::vector<double> Y, R;
  for (const P2 &q : p) Y.push_back(q.y);
  for (int i = 0; i < n; i++) {
    const P2 &a = p[i], &b = p[(i + 1) % n];
    const double ax0 = std::min(a.x, b.x), ax1 = std::max(a.x, b.x), ay0 = std::min(a.y, b.y), ay1 = std::max(a.y, b.y);
    for (int j = i + 2; j < n; j++) {
      if (i == 0 && j == n - 1) continue;
      const P2 &c = p[j], &d = p[(j + 1) % n];
      if (std::max(c.x, d.x) < ax0 || std::min(c.x, d.x) > ax1 || std::max(c.y, d.y) < ay0 || std::min(c.y, d.y) > ay1) continue;
      const double rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y, den = rx * sy - ry * sx;
      if (den == 0) continue;
      const double t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den, u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
      if (t > 0 && t < 1 && u > 0 && u < 1) Y.push_back(a.y + ry * t);
    }
  }
  std::sort(Y.begin(), Y.end());
  for (double y : Y) if (R.empty() || y - R.back() > 1e-5) R.push_back(y);
  // (cada punto, en su línea: así a cada banda la cruza siempre una cantidad par de lados)
  std::vector<int> ri(static_cast<size_t>(n));
  for (int i = 0; i < n; i++) ri[static_cast<size_t>(i)] = static_cast<int>(std::upper_bound(R.begin(), R.end(), p[i].y) - R.begin()) - 1;
  auto xen = [&](int e, int k) {
    int i = e, j = (e + 1) % n;
    if (ri[i] == k) return p[i].x;
    if (ri[j] == k) return p[j].x;
    if (p[i].y > p[j].y) std::swap(i, j);
    return p[i].x + (p[j].x - p[i].x) * ((R[k] - p[i].y) / (p[j].y - p[i].y));
  };
  struct Ab { std::vector<P2> l, r; double xl, xr, sl, sr; int el, er; bool sigue; };
  std::vector<Ab> ab, nu;
  std::vector<std::pair<double, int>> C;
  std::vector<P2> q;
  auto cierra = [&](Ab &o, double y) {
    q.clear();
    auto mete = [&](const P2 &v) { if (q.empty() || std::fabs(q.back().x - v.x) > 1e-9 || q.back().y != v.y) q.push_back(v); };
    for (const P2 &v : o.l) mete(v);
    mete({o.xl, y});
    mete({o.xr, y});
    for (size_t i = o.r.size(); i-- > 0;) mete(o.r[i]);
    while (q.size() > 1 && std::fabs(q.back().x - q[0].x) <= 1e-9 && q.back().y == q[0].y) q.pop_back();
    pone(q, Z);
  };
  for (int k = 0; k + 1 < static_cast<int>(R.size()); k++) {
    C.clear();
    for (int e = 0; e < n; e++) {
      const int a = ri[e], b = ri[(e + 1) % n];
      if (std::min(a, b) <= k && std::max(a, b) > k) C.push_back({xen(e, k) + xen(e, k + 1), e});
    }
    std::sort(C.begin(), C.end());
    nu.clear();
    for (size_t c = 0; c + 1 < C.size(); c += 2) {
      const int el = C[c].second, er = C[c + 1].second;
      double xl0 = xen(el, k), xr0 = xen(er, k), xl1 = xen(el, k + 1), xr1 = xen(er, k + 1);
      // (dos lados que se cruzan justo ahí, por el redondeo: en un punto, nunca al revés)
      if (xr0 < xl0) xl0 = xr0 = (xl0 + xr0) / 2;
      if (xr1 < xl1) xl1 = xr1 = (xl1 + xr1) / 2;
      const double h = R[k + 1] - R[k], sl = (xl1 - xl0) / h, sr = (xr1 - xr0) / h;
      Ab *m = nullptr;
      for (Ab &o : ab)
        if (!o.sigue && std::fabs(o.xl - xl0) < 1e-6 && std::fabs(o.xr - xr0) < 1e-6 && xr0 - xl0 > 1e-6 && (o.el == el || sl >= o.sl) && (o.er == er || sr <= o.sr)) { m = &o; break; }
      if (m) {
        m->sigue = true;
        Ab o = std::move(*m);
        if (o.el != el) o.l.push_back({xl0, R[k]});
        if (o.er != er) o.r.push_back({xr0, R[k]});
        o.xl = xl1; o.xr = xr1; o.sl = sl; o.sr = sr; o.el = el; o.er = er; o.sigue = false;
        nu.push_back(std::move(o));
      } else {
        nu.push_back({{{xl0, R[k]}}, {{xr0, R[k]}}, xl1, xr1, sl, sr, el, er, false});
      }
    }
    for (Ab &o : ab) if (!o.sigue) cierra(o, R[k]);
    ab.swap(nu);
  }
  for (Ab &o : ab) cierra(o, R.back());
}
// el recorte de un polígono cualquiera
inline void arma(const std::vector<P2> &p, Zona &Z) {
  Z.z.clear();
  std::vector<P2> q;
  limpia(p, q);
  if (q.size() < 3) return;
  if (convexo(q)) pone(q, Z); else bandas(q, Z);
}
// un polígono convexo (de vértices V, con x e y), cortado por un pedazo. mezcla(P, Q, t): el vértice entre P y Q. Deja el
// resultado en 'in' (vacío si no queda nada); 'aux' es de trabajo
template <class V, class M>
inline void corta(std::vector<V> &in, std::vector<V> &aux, std::vector<double> &d, const Pieza &Z, M &&mezcla) {
  const size_t m = Z.p.size();
  for (size_t e = 0; e < m && !in.empty(); e++) {
    const P2 &a = Z.p[e], &b = Z.p[(e + 1) % m];
    const size_t n = in.size();
    const bool hor = a.y == b.y;
    const double ex = b.x - a.x, ey = b.y - a.y;
    d.resize(n);
    bool fuera = false, dentro = false;
    for (size_t i = 0; i < n; i++) {
      d[i] = hor ? (ex > 0 ? in[i].y - a.y : a.y - in[i].y) : ex * (in[i].y - a.y) - ey * (in[i].x - a.x);
      if (d[i] < 0) fuera = true;
      if (d[i] > 0) dentro = true;
    }
    if (!fuera) continue;
    if (!dentro) { in.clear(); return; }
    aux.clear();
    for (size_t i = 0; i < n; i++) {
      const size_t j = i + 1 < n ? i + 1 : 0;
      if (d[i] >= 0) aux.push_back(in[i]);
      if ((d[i] < 0 && d[j] > 0) || (d[i] > 0 && d[j] < 0)) {
        // (siempre desde el de afuera: dos triángulos vecinos calculan el mismo punto)
        const size_t f = d[i] < 0 ? i : j, g = d[i] < 0 ? j : i;
        V v = mezcla(in[f], in[g], d[f] / (d[f] - d[g]));
        if (hor) v.y = a.y;
        aux.push_back(v);
      }
    }
    in.swap(aux);
    if (in.size() < 3) { in.clear(); return; }
  }
}
}  // namespace rec18
