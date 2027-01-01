// Decimoctava prueba: el recorte en la CPU de lo que está dentro de un elemento del Fondo (SpikeRecorte18.h), contra el
// stencil: la misma regla par-impar, píxel por píxel, con un rasterizador como el de la GPU (posiciones a 1/256 de píxel y
// la regla de arriba y la izquierda). Ningún píxel se pinta dos veces ni queda sin pintar, salvo en el borde del recorte.
//   g++ -std=gnu++20 -O2 -w -I C:/sn/tmp/t18/nuevo/native/skia -o recorte.exe tools/t18/recorte_test.cpp && ./recorte.exe
#include "SpikeRecorte18.h"
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <random>
using namespace rec18;
struct V { double x, y; double u, w; };
static const int S = 360;  // píxeles de lado
struct Img { std::vector<uint8_t> c = std::vector<uint8_t>(S * S, 0); };
// suma 1 (o invierte) en cada píxel cuyo centro cae adentro
static void tri(Img &I, const P2 &A, const P2 &B, const P2 &C, bool inv) {
  auto q = [](double v) { return static_cast<int64_t>(std::lround(static_cast<double>(static_cast<float>(v)) * 256)); };
  int64_t x[3] = {q(A.x), q(B.x), q(C.x)}, y[3] = {q(A.y), q(B.y), q(C.y)};
  int64_t ar = (x[1] - x[0]) * (y[2] - y[0]) - (y[1] - y[0]) * (x[2] - x[0]);
  if (ar == 0) return;
  if (ar < 0) { std::swap(x[1], x[2]); std::swap(y[1], y[2]); }
  const int x0 = std::max<int64_t>(0, std::min({x[0], x[1], x[2]}) / 256 - 1), x1 = std::min<int64_t>(S - 1, std::max({x[0], x[1], x[2]}) / 256 + 1);
  const int y0 = std::max<int64_t>(0, std::min({y[0], y[1], y[2]}) / 256 - 1), y1 = std::min<int64_t>(S - 1, std::max({y[0], y[1], y[2]}) / 256 + 1);
  for (int py = y0; py <= y1; py++)
    for (int px = x0; px <= x1; px++) {
      const int64_t cx = px * 256 + 128, cy = py * 256 + 128;
      bool in = true;
      for (int k = 0; k < 3 && in; k++) {
        const int j = (k + 1) % 3;
        const int64_t ex = x[j] - x[k], ey = y[j] - y[k], w = ex * (cy - y[k]) - ey * (cx - x[k]);
        const bool tl = (ey == 0 && ex > 0) || ey < 0;
        in = w > 0 || (w == 0 && tl);
      }
      if (in) { uint8_t &c = I.c[py * S + px]; if (inv) c ^= 1; else c++; }
    }
}
int main(int argc, char **argv) {
  std::mt19937 R(7);
  auto U = [&](double a, double b) { return a + (b - a) * (R() / 4294967296.0); };
  auto forma = [&](int k, int n) {  // n puntos en la caja 0–1
    std::vector<P2> v, o;
    const double pi = 3.14159265358979;
    if (k == 0) v = {{.5, 0}, {1, 0}, {1, 1}, {0, 1}, {0, 0}};
    if (k == 1) for (int i = 0; i < 48; i++) v.push_back({.5 + std::cos(-pi / 2 + i * pi / 24) / 2, .5 + std::sin(-pi / 2 + i * pi / 24) / 2});
    if (k == 2) v = {{.5, 0}, {1, 1}, {0, 1}};
    if (k == 3) v = {{.5, 0}, {1, .5}, {.5, 1}, {0, .5}};
    if (k == 4) for (int i = 0; i < 5; i++) v.push_back({.5 + std::cos(-pi / 2 + i * pi * 2 / 5) / 2, .5 + std::sin(-pi / 2 + i * pi * 2 / 5) / 2});
    if (k == 5) v = {{.5, 0}, {1, .25}, {1, .75}, {.5, 1}, {0, .75}, {0, .25}};
    if (k == 6) for (int i = 0; i < 10; i++) { const double r = i % 2 ? .225 : .5; v.push_back({.5 + std::cos(-pi / 2 + i * pi / 5) * r, .5 + std::sin(-pi / 2 + i * pi / 5) * r}); }
    if (k == 7) for (int i = 0; i < 44; i++) { const double t = i * pi * 2 / 44; v.push_back({.5 + std::pow(std::sin(t), 3) / 2, .45 - (13 * std::cos(t) - 5 * std::cos(2 * t) - 2 * std::cos(3 * t) - std::cos(4 * t)) / 30}); }
    if (k == 8) for (int i = 0; i < 12; i++) v.push_back({U(0, 1), U(0, 1)});  // cualquiera: se cruza a sí misma
    double tot = 0;
    for (size_t i = 0; i < v.size(); i++) tot += std::hypot(v[(i + 1) % v.size()].x - v[i].x, v[(i + 1) % v.size()].y - v[i].y);
    double acc = 0;
    size_t i = 0;
    for (int q = 0; q < n; q++) {
      const double d = q * tot / n;
      double s;
      while (acc + (s = std::hypot(v[(i + 1) % v.size()].x - v[i].x, v[(i + 1) % v.size()].y - v[i].y)) < d) { acc += s; i++; }
      const double t = (d - acc) / s;
      const P2 &a = v[i % v.size()], &b = v[(i + 1) % v.size()];
      o.push_back({a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t});
    }
    return o;
  };
  long casos = 0, dist = 0, peor = 0, dobles = 0, lejos = 0, lados = 0, piezas = 0, conv = 0, tris = 0, malU = 0;
  double ns = 0, nsA = 0;
  const int N = argc > 1 ? atoi(argv[1]) : 3000;
  if (argc == 3) R.seed(static_cast<unsigned>(atoi(argv[2])));  // (otra semilla)
  for (int it = 0; it < N; it++) {
    // el contenedor: una forma, o a mitad entre dos, girada, inclinada y corrida
    const int f0 = static_cast<int>(R() % 9), f1 = static_cast<int>(R() % 9);
    auto A = forma(f0, 64), B = forma(f1, 64);
    const double t = it % 3 == 0 ? 0 : U(0, 1), an = it % 4 == 0 ? 0 : U(0, 6.28), w = U(20, 420), h = U(20, 420), cx = U(0, S), cy = U(0, S), sk = U(-.3, .3);
    std::vector<P2> C;
    for (int i = 0; i < 64; i++) {
      const double x = (A[i].x + (B[i].x - A[i].x) * t - .5) * w, y = (A[i].y + (B[i].y - A[i].y) * t - .5) * h;
      C.push_back({static_cast<float>(cx + std::cos(an) * x - std::sin(an) * y + sk * y), static_cast<float>(cy + std::sin(an) * x + std::cos(an) * y)});
    }
    // lo de adentro: una grilla girada de cuadrados partidos en triángulos (con el lado que comparten)
    const double bn = U(0, 6.28), g = U(15, 200), ox = U(0, S), oy = U(0, S);
    std::vector<V> K;
    const int m = 3;
    auto P = [&](int i, int j) { const double x = (i - m / 2.) * g, y = (j - m / 2.) * g; V v; v.x = static_cast<float>(ox + std::cos(bn) * x - std::sin(bn) * y); v.y = static_cast<float>(oy + std::sin(bn) * x + std::cos(bn) * y); v.u = v.x * .3 + v.y * .7; v.w = 1; return v; };
    for (int i = 0; i < m; i++) for (int j = 0; j < m; j++) { K.push_back(P(i, j)); K.push_back(P(i + 1, j)); K.push_back(P(i + 1, j + 1)); K.push_back(P(i, j)); K.push_back(P(i + 1, j + 1)); K.push_back(P(i, j + 1)); }
    // como el stencil
    Img st, ki, nu;
    for (int q = 1; q + 1 < 64; q++) tri(st, C[0], C[q], C[q + 1], true);
    for (size_t q = 0; q < K.size(); q += 3) tri(ki, {K[q].x, K[q].y}, {K[q + 1].x, K[q + 1].y}, {K[q + 2].x, K[q + 2].y}, false);
    // el recorte
    Zona Z;
    auto c0 = std::chrono::steady_clock::now();
    arma(C, Z);
    auto c1 = std::chrono::steady_clock::now();
    std::vector<V> in, aux, out;
    std::vector<double> d;
    for (size_t q = 0; q < K.size(); q += 3) {
      const double x0 = std::min({K[q].x, K[q + 1].x, K[q + 2].x}), x1 = std::max({K[q].x, K[q + 1].x, K[q + 2].x}), y0 = std::min({K[q].y, K[q + 1].y, K[q + 2].y}), y1 = std::max({K[q].y, K[q + 1].y, K[q + 2].y});
      for (const Pieza &z : Z.z) {
        if (z.x1 <= x0 || z.x0 >= x1 || z.y1 <= y0 || z.y0 >= y1) continue;
        in.assign(K.begin() + q, K.begin() + q + 3);
        corta(in, aux, d, z, [](const V &P, const V &Q, double t) { V v; v.x = P.x + (Q.x - P.x) * t; v.y = P.y + (Q.y - P.y) * t; v.u = P.u + (Q.u - P.u) * t; v.w = P.w + (Q.w - P.w) * t; return v; });
        for (size_t i = 1; i + 1 < in.size(); i++) { out.push_back(in[0]); out.push_back(in[i]); out.push_back(in[i + 1]); }
      }
    }
    ns += std::chrono::duration<double, std::nano>(std::chrono::steady_clock::now() - c1).count();
    nsA += std::chrono::duration<double, std::nano>(c1 - c0).count();
    for (size_t q = 0; q < out.size(); q += 3) tri(nu, {out[q].x, out[q].y}, {out[q + 1].x, out[q + 1].y}, {out[q + 2].x, out[q + 2].y}, false);
    for (const V &v : out) if (std::fabs(v.x * .3 + v.y * .7 - v.u) > 1e-3 || std::fabs(v.w - 1) > 1e-9) malU++;
    long dif = 0;
    double per = 0;
    for (int i = 0; i < 64; i++) per += std::hypot(C[(i + 1) % 64].x - C[i].x, C[(i + 1) % 64].y - C[i].y);
    for (int y = 0; y < S; y++)
      for (int x = 0; x < S; x++) {
        const int a = st.c[y * S + x] ? ki.c[y * S + x] : 0, b = nu.c[y * S + x];
        if (b > 1) dobles++;  // (la grilla no se pisa)
        if (a == b) continue;
        dif++;
        // (lejos del borde del recorte no puede haber ninguno)
        double md = 1e9;
        for (int i = 0; i < 64; i++) {
          const P2 &p = C[i], &q = C[(i + 1) % 64];
          const double ex = q.x - p.x, ey = q.y - p.y, l2 = ex * ex + ey * ey, tt = l2 > 0 ? std::min(1., std::max(0., ((x + .5 - p.x) * ex + (y + .5 - p.y) * ey) / l2)) : 0;
          md = std::min(md, std::hypot(x + .5 - p.x - ex * tt, y + .5 - p.y - ey * tt));
        }
        // (ni lejos del borde de lo de adentro: al cortarlo, su vértice nuevo se redondea y el borde se corre menos de 1/256 px)
        const V G4[4] = {P(0, 0), P(m, 0), P(m, m), P(0, m)};
        for (int i = 0; i < 4; i++) {
          const V &p = G4[i], &q = G4[(i + 1) % 4];
          const double ex = q.x - p.x, ey = q.y - p.y, l2 = ex * ex + ey * ey, tt = std::min(1., std::max(0., ((x + .5 - p.x) * ex + (y + .5 - p.y) * ey) / l2));
          md = std::min(md, std::hypot(x + .5 - p.x - ex * tt, y + .5 - p.y - ey * tt));
        }
        if (md > 0.02 && argc > 3 && it == atoi(argv[2])) {
          auto lado = [&](const char *q, P2 A, P2 B, P2 C) {
            auto e = [&](P2 a, P2 b) { return ((b.x - a.x) * (y + .5 - a.y) - (b.y - a.y) * (x + .5 - a.x)) / std::hypot(b.x - a.x, b.y - a.y); };
            double s = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) > 0 ? 1 : -1, m = std::min({s * e(A, B), s * e(B, C), s * e(C, A)});
            if (m > -0.05) std::printf("  %s (%.5f %.5f) (%.5f %.5f) (%.5f %.5f): a %.6f\n", q, A.x, A.y, B.x, B.y, C.x, C.y, m);
          };
          for (size_t q = 0; q < K.size(); q += 3) lado("orig", {K[q].x, K[q].y}, {K[q + 1].x, K[q + 1].y}, {K[q + 2].x, K[q + 2].y});
          for (size_t q = 0; q < out.size(); q += 3) lado("sale", {out[q].x, out[q].y}, {out[q + 1].x, out[q + 1].y}, {out[q + 2].x, out[q + 2].y});
        }
        if (md > 0.02) { if (lejos < 5) std::printf("lejos: caso %d (%d->%d t %.3f) px %d,%d a %.4f del borde: %d en vez de %d, %zu piezas\n", it, f0, f1, t, x, y, md, b, a, Z.z.size()); lejos++; }
      }
    casos++; dist += dif; peor = std::max(peor, dif); lados += static_cast<long>(per); piezas += static_cast<long>(Z.z.size()); conv += Z.z.size() == 1; tris += static_cast<long>(out.size() / 3);
  }
  std::printf("%ld recortes: %.1f piezas de media (%ld de una sola), %.0f triángulos; %.1f µs armar la zona, %.1f µs cortar 18 triángulos\n", casos, 1.0 * piezas / casos, conv, 1.0 * tris / casos, nsA / casos / 1000, ns / casos / 1000);
  std::printf("píxeles distintos del stencil: %ld (%.3f por cada 1000 px de borde; el peor caso, %ld); pintados dos veces: %ld; lejos del borde: %ld; atributos mal: %ld\n", dist, 1000.0 * dist / lados, peor, dobles, lejos, malU);
  return lejos || dobles || malU ? 1 : 0;
}
