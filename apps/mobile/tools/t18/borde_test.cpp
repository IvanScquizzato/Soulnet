// X_BORDE contra el recorte de siempre, con tarjetas y polígonos al azar: en cada parte, la misma área, el mismo borde (área por
// cobertura) y los mismos vértices. borde_test <SpikeVk18Corte.h ya incluido>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <random>
#include <vector>
struct T18 {
#include "SpikeVk18Corte.h"
};
static double area(const T18::CPart &p, bool cob) {
  double s = 0;
  for (size_t k = 0; k + 2 < p.i.size(); k += 3) {
    const auto &a = p.v[p.i[k]], &b = p.v[p.i[k + 1]], &c = p.v[p.i[k + 2]];
    const double t = std::fabs((double(b.x) - a.x) * (double(c.y) - a.y) - (double(c.x) - a.x) * (double(b.y) - a.y)) / 2;
    s += cob ? t * (double(a.c) + b.c + c.c) / 3 : t;
  }
  return s;
}
static double lejos(const T18::CPart &A, const T18::CPart &B) {  // (de cada vértice de A, el más cercano de B)
  double m = 0;
  for (const auto &a : A.v) { double d = 1e9; for (const auto &b : B.v) d = std::min(d, std::max({std::fabs(double(a.x) - b.x), std::fabs(double(a.y) - b.y), std::fabs(double(a.c) - b.c), std::fabs(double(a.w) - b.w)})); m = std::max(m, d); }
  return m;
}
int main() {
  std::mt19937 R(7);
  auto u = [&](double a, double b) { return a + (b - a) * std::uniform_real_distribution<double>(0, 1)(R); };
  static T18::CardZ Z; static T18::Corte X, Y;
  long n1 = 0, corto = 0, malA = 0, malC = 0, malV = 0, vx = 0, vy = 0, tx = 0, ty = 0;
  double pa = 0, pc = 0, pv = 0;
  std::vector<std::vector<T18::Cp>> G;
  for (int q = 0; q < 60000; q++) {
    if (q % 50 == 0) {
      const float r[4] = {float(u(0, 40)), float(u(0, 40)), float(u(0, 40)), float(u(0, 40))};
      const double L = u(-5, 20), T = u(-5, 20);
      T18::zonas(Z, L, T, L + u(150, 380), T + u(60, 500), r, 2.75, R() % 2);
    }
    // un polígono convexo: puntos sobre una elipse girada, en una grilla de vez en cuando (vértices justo sobre las rectas)
    const int n = 3 + int(R() % 9);
    const double cx = u(Z.x0 - 30, Z.x1 + 30), cy = u(Z.y0 - 30, Z.y1 + 30), rx = std::exp(u(0, 5)), ry = std::exp(u(0, 5)), g = u(0, 6.3);
    std::vector<double> an(n); for (auto &a : an) a = u(0, 6.2831853);
    std::sort(an.begin(), an.end());
    const double ga = u(0, 6.3), e = u(.5, 2);
    const double M[6] = {e * std::cos(ga), e * std::sin(ga), -e * std::sin(ga), e * std::cos(ga), u(-50, 50), u(-50, 50)};
    std::vector<T18::Cp> p;
    const bool w2 = R() % 8 == 0;
    for (double a : an) {
      double x = cx + rx * std::cos(a) * std::cos(g) - ry * std::sin(a) * std::sin(g), y = cy + rx * std::cos(a) * std::sin(g) + ry * std::sin(a) * std::cos(g);
      p.push_back({x, y, float(M[0] * x + M[2] * y + M[4]), float(M[1] * x + M[3] * y + M[5]), w2 ? float(R() % 2) : 5.f, 1.f, false});
    }
    if (R() % 6 == 0) { const int k = R() % n; const double at[4] = {Z.li, Z.de, Z.x0, Z.x1}; p[k].x = at[R() % 4]; bool ok = true; for (int i = 0; i < n; i++) { auto &a = p[i], &b = p[(i + 1) % n], &c = p[(i + 2) % n]; if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < 0) ok = false; } if (!ok) continue; p[k].px = float(M[0] * p[k].x + M[2] * p[k].y + M[4]); p[k].py = float(M[1] * p[k].x + M[3] * p[k].y + M[5]); }
    const bool sep = R() % 8 == 0;
    X.limpia(); Y.limpia();
    T18::cortaTarjeta(Z, M, p.data(), n, sep, X, false);
    T18::cortaTarjeta(Z, M, p.data(), n, sep, Y, true);
    n1++;
    double x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (auto &a : p) { x0 = std::min(x0, a.x); x1 = std::max(x1, a.x); y0 = std::min(y0, a.y); y1 = std::max(y1, a.y); }
    if ((x0 >= Z.ex0 && x1 <= Z.ex1) || (y0 >= Z.ey0 && y1 <= Z.ey1)) corto++;
    for (int k = 0; k < T18::PARTES; k++) {
      const double da = std::fabs(area(X.p[k], false) - area(Y.p[k], false)), dc = std::fabs(area(X.p[k], true) - area(Y.p[k], true)), dv = std::max(lejos(X.p[k], Y.p[k]), lejos(Y.p[k], X.p[k]));
      pa = std::max(pa, da); pc = std::max(pc, dc); if (dv < 1e8) pv = std::max(pv, dv);
      malA += da > .02; malC += dc > .02; malV += dv > 1e-3;
      vx += X.p[k].v.size(); vy += Y.p[k].v.size(); tx += X.p[k].i.size() / 3; ty += Y.p[k].i.size() / 3;
    }
    if (G.size() < 4000) G.push_back(p);
  }
  std::printf("%ld polígonos, %ld lejos de las esquinas. Distintos: %ld por área (la peor, %.4f), %ld por cobertura (%.4f), %ld por vértices (%.6f). Vértices %ld y %ld, triángulos %ld y %ld\n", n1, corto, malA, pa, malC, pc, malV, pv, vx, vy, tx, ty);
  for (int w = 0; w < 2; w++) {
    const double M[6] = {1, 0, 0, 1, 0, 0};
    double mejor = 1e9;
    for (int r = 0; r < 60; r++) {
      const auto t0 = std::chrono::steady_clock::now();
      for (size_t q = 0; q < G.size(); q++) { if (q % 12 == 0) X.limpia(); T18::cortaTarjeta(Z, M, G[q].data(), int(G[q].size()), false, X, w); }
      mejor = std::min(mejor, std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count());
    }
    std::printf("%s: %.0f ns por polígono\n", w ? "corto" : "siempre", mejor * 1e9 / G.size());
  }
}
