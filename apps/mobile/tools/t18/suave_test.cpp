// Prueba de SpikeSuave18.h en la PC: la máscara de la CPU contra las cuentas de la GPU hechas a mano (un abanico de triángulos
// desde el centro, los puntos cuyo centro cae adentro; 17 lecturas a lo ancho, 8 bits; 17 a lo alto, 8 bits).
//   g++ -std=c++17 -O2 -Wall -o suave tools/t18/suave_test.cpp && ./suave
#include "../../native/skia/SpikeSuave18.h"
#include <chrono>
#include <cstdio>
#include <random>
using namespace std;
struct P { float x, y; };
static double q(double v) { return floor(v * 256 + 0.5) / 256; }
static void deLaGPU(const vector<P> &p, int W, int H, vector<uint8_t> &o) {
  const int n = (int)p.size();
  double cx = 0, cy = 0;
  for (auto &a : p) { cx += a.x; cy += a.y; }
  cx = q(cx / n); cy = q(cy / n);
  vector<double> m(W * H, 0), h(W * H, 0);
  for (int k = 0; k < n; k++) {
    const double x[3] = {cx, q(p[k].x), q(p[(k + 1) % n].x)}, y[3] = {cy, q(p[k].y), q(p[(k + 1) % n].y)};
    const double A = (x[1] - x[0]) * (y[2] - y[0]) - (y[1] - y[0]) * (x[2] - x[0]);
    if (fabs(A) < 1e-12) continue;
    const double s = A > 0 ? 1 : -1;
    const int x0 = max(0, (int)floor(min({x[0], x[1], x[2]})) - 1), x1 = min(W, (int)ceil(max({x[0], x[1], x[2]})) + 1);
    const int y0 = max(0, (int)floor(min({y[0], y[1], y[2]})) - 1), y1 = min(H, (int)ceil(max({y[0], y[1], y[2]})) + 1);
    for (int j = y0; j < y1; j++)
      for (int i = x0; i < x1; i++) {
        bool in = true;
        for (int e = 0; e < 3 && in; e++) {
          const int a = s > 0 ? e : (3 - e) % 3, b = s > 0 ? (e + 1) % 3 : (5 - e) % 3;
          const double dx = x[b] - x[a], dy = y[b] - y[a], w = dx * (j + 0.5 - y[a]) - dy * (i + 0.5 - x[a]);
          // (la regla de arriba a la izquierda)
          in = w > 0 || (w == 0 && (dy < 0 || (dy == 0 && dx > 0)));
        }
        if (in) m[j * W + i] = 1;
      }
  }
  double g[9], ws = 0;
  for (int i = 0; i <= 8; i++) { g[i] = exp(-0.5 * i * i / 6.25); ws += i ? 2 * g[i] : g[i]; }
  for (int j = 0; j < H; j++) for (int i = 0; i < W; i++) {
    double a = 0;
    for (int k = -8; k <= 8; k++) if (i + k >= 0 && i + k < W) a += g[abs(k)] * m[j * W + i + k];
    h[j * W + i] = floor(a / ws * 255 + 0.5) / 255;
  }
  o.assign(W * H, 0);
  for (int j = 0; j < H; j++) for (int i = 0; i < W; i++) {
    double a = 0;
    for (int k = -8; k <= 8; k++) if (j + k >= 0 && j + k < H) a += g[abs(k)] * h[(j + k) * W + i];
    o[j * W + i] = (uint8_t)floor(a / ws * 255 + 0.5);
  }
}
int main() {
  mt19937 r(18);
  auto u = [&](double a, double b) { return a + (b - a) * uniform_real_distribution<double>()(r); };
  long tot = 0, uno = 0, mas = 0; int peor = 0;
  double us = 0; long celdas = 0;
  snsuave::Memo M;
  const int N = 3000;
  for (int c = 0; c < N; c++) {
    const int n = c % 7 == 0 ? 3 + r() % 6 : 64;
    const double w = u(3, 150), h = u(3, 150), mx = u(9.5, 12), my = u(9.5, 12), gi = u(0, 6.28);
    const int W = (int)ceil(w + 2 * mx), H = (int)ceil(h + 2 * my), tipo = c % 6, puntas = 3 + r() % 6;
    const double in = u(0.15, 0.9);
    vector<P> p;
    for (int k = 0; k < n; k++) {
      const double a = gi + 6.283185307 * k / n;
      double R = 0.5;
      if (tipo == 1) R = 0.5 * (in + (1 - in) * fabs(1 - fmod(a * puntas / 3.14159265, 2.0)));  // (estrella)
      if (tipo == 2) R = 0.5 / max(fabs(cos(a)), fabs(sin(a))) * 0.999;                          // (rectángulo)
      if (tipo == 3) R = 0.5 * u(in, 1);                                                          // (cualquiera)
      double x = 0.5 + R * cos(a), y = 0.5 + R * sin(a);
      if (tipo == 4) { x = u(0, 1); y = u(0, 1); }                                                 // (se cruza)
      if (tipo == 5) { const double t = a; x = 0.5 + 0.5 * pow(sin(t), 3); y = 0.5 - (13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t)) / 34; }  // (corazón)
      x = min(1.0, max(0.0, x)); y = min(1.0, max(0.0, y));
      p.push_back({(float)(mx + x * w), (float)(my + y * h)});
    }
    vector<uint8_t> A(W * H, 77), B;
    const auto t0 = chrono::steady_clock::now();
    snsuave::mascara(reinterpret_cast<const float(*)[2]>(p.data()), n, W, H, A.data(), W, M);
    us += chrono::duration<double, micro>(chrono::steady_clock::now() - t0).count();
    celdas += W * H;
    deLaGPU(p, W, H, B);
    int mx1 = 0; long d1 = 0;
    for (int k = 0; k < W * H; k++) { const int d = abs(A[k] - B[k]); mx1 = max(mx1, d); if (d) d1++; if (d > 1) mas++; }
    tot += W * H; uno += d1;
    if (mx1 > 1) printf("caso %d (tipo %d, %d puntos, %d x %d): máximo %d, distintos %ld\n", c, tipo, n, W, H, mx1, d1);
    peor = max(peor, mx1);
  }
  printf("%d máscaras, %ld puntos: distintos %.4f %%, con más de 1 nivel %ld, máximo %d. %.1f us cada 20.000 puntos en esta PC\n", N, tot, 100.0 * uno / tot, mas, peor, us / celdas * 20000);
  return peor > 1;
}
