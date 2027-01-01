// Decimoctava prueba (X_SUAVE): las máscaras desenfocadas del Fondo, en la CPU. Son muy chicas (unos 20.000 puntos por cuadro),
// pero en la GPU cada punto pedía 34 lecturas de textura (17 a lo ancho y 17 a lo alto) y tres pasadas: de 0,5 a 0,8 ms en los
// cuadros que las arman. Acá salen los mismos números: la figura sin suavizar (los puntos cuyo centro cae adentro), el
// gaussiano de 2,5 puntos de desvío a lo ancho guardado en 8 bits, y a lo alto, en 8 bits otra vez.
//
// A lo ancho no hace falta sumar 17 puntos: en una fila la figura son uno o dos tramos llenos, y un tramo desenfocado es la
// diferencia de dos rampas de 16 puntos ya calculadas. A lo alto se suman las 17 filas, de a 16 puntos por vez.
//
// Sin nada de Vulkan ni de Skia: se prueba en la PC (tools/t18/suave_test.cpp).
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>
#if defined(__ARM_NEON)
#include <arm_neon.h>
#endif

namespace snsuave {
static constexpr int R = 8;  // (hasta dónde llega, en puntos: como blur.frag)
struct Pesos {
  uint32_t w[R + 1];      // (en 1/65536; w[0] + 2 (w[1] + … + w[8]) = 65536)
  uint32_t c[2 * R + 1];  // (la rampa: la suma de los primeros k + 1 pesos, de -8 a k - 8)
  uint8_t r[2 * R], b[2 * R];  // (en 8 bits: la que sube, al empezar un tramo, y la que baja, al terminar)
};
inline const Pesos &pesos() {
  static const Pesos P = [] {
    Pesos p{};
    double g[R + 1], s = 0;
    for (int i = 0; i <= R; i++) { g[i] = std::exp(-0.5 * i * i / (2.5 * 2.5)); s += i ? 2 * g[i] : g[i]; }
    uint32_t t = 0;
    for (int i = R; i > 0; i--) { p.w[i] = static_cast<uint32_t>(std::lround(g[i] / s * 65536)); t += 2 * p.w[i]; }
    p.w[0] = 65536 - t;
    uint32_t a = 0;
    for (int k = 0; k <= 2 * R; k++) { a += p.w[std::abs(k - R)]; p.c[k] = a; }
    for (int k = 0; k < 2 * R; k++) { p.r[k] = static_cast<uint8_t>((p.c[k] * 255u + 32768u) >> 16); p.b[k] = static_cast<uint8_t>(((65536u - p.c[k]) * 255u + 32768u) >> 16); }
    return p;
  }();
  return P;
}
struct Fila { int s0 = 0, s1 = 0, f0 = 0, f1 = 0; };
struct Memo {  // (lo que se vuelve a usar entre una máscara y otra)
  std::vector<uint32_t> acc;
  std::vector<uint8_t> h;
  std::vector<Fila> f;
};
// Los tramos llenos de cada fila. Si la figura se ve entera desde su centro (como las dibuja la GPU: un abanico desde ahí), son
// los cruces de sus lados con el centro de la fila, de a pares; si no, la unión de los de cada triángulo.
// pts: [x, y] en puntos de la grilla, con la esquina de la máscara en (0, 0)
template <typename F> inline void tramos(const float (*pts)[2], int n, int GH, F &&fila) {
  auto q = [](double v) { return std::floor(v * 256 + 0.5) / 256; };  // (la GPU guarda los vértices en 1/256)
  double cx = 0, cy = 0;
  for (int k = 0; k < n; k++) { cx += pts[k][0]; cy += pts[k][1]; }
  cx = q(cx / n); cy = q(cy / n);
  int mas = 0, menos = 0;
  for (int k = 0; k < n; k++) {
    const double ax = q(pts[k][0]), ay = q(pts[k][1]), bx = q(pts[(k + 1) % n][0]), by = q(pts[(k + 1) % n][1]);
    const double g = (ax - cx) * (by - cy) - (ay - cy) * (bx - cx);
    if (g > 1e-9) mas++; else if (g < -1e-9) menos++;
  }
  const bool sola = !mas || !menos;
  // (los lados que cruzan cada fila: primero cuántos, después dónde)
  struct L { double x0, y0, x1, y1; };
  static thread_local std::vector<L> ls;
  ls.clear();
  for (int k = 0; k < n; k++) {
    const double ax = q(pts[k][0]), ay = q(pts[k][1]), bx = q(pts[(k + 1) % n][0]), by = q(pts[(k + 1) % n][1]);
    if (sola) ls.push_back({ax, ay, bx, by});
    else { ls.push_back({cx, cy, ax, ay}); ls.push_back({ax, ay, bx, by}); ls.push_back({bx, by, cx, cy}); }
  }
  static thread_local std::vector<std::pair<double, double>> it;
  static thread_local std::vector<std::pair<double, int>> xs;  // (dónde cruza y para qué lado)
  const size_t paso = sola ? ls.size() : 3;
  // (por fila: con pocas filas y pocos lados, recorrerlos todos alcanza; se saltean los que no la cruzan)
  double y0 = 1e18, y1 = -1e18;
  for (const L &l : ls) { y0 = std::min({y0, l.y0, l.y1}); y1 = std::max({y1, l.y0, l.y1}); }
  const int f0 = std::max(0, static_cast<int>(std::ceil(y0 - 0.5))), f1 = std::min(GH, static_cast<int>(std::ceil(y1 - 0.5)));
  for (int f = f0; f < f1; f++) {
    const double yc = f + 0.5;
    it.clear();
    for (size_t g = 0; g < ls.size(); g += paso) {
      xs.clear();
      for (size_t k = g; k < g + paso; k++) {
        const L &l = ls[k];
        if ((l.y0 <= yc) == (l.y1 <= yc)) continue;
        xs.push_back({l.x0 + (yc - l.y0) * (l.x1 - l.x0) / (l.y1 - l.y0), l.y1 > l.y0 ? 1 : -1});
      }
      if (xs.size() == 2) { if (xs[0].first > xs[1].first) std::swap(xs[0], xs[1]); it.push_back({xs[0].first, xs[1].first}); continue; }
      // (adentro es donde la figura da al menos una vuelta)
      std::sort(xs.begin(), xs.end());
      int v = 0;
      double ini = 0;
      for (const auto &c : xs) { if (!v) ini = c.first; v += c.second; if (!v) it.push_back({ini, c.first}); }
    }
    if (it.empty()) continue;
    if (it.size() > 1) {
      std::sort(it.begin(), it.end());
      size_t w = 0;
      for (size_t k = 1; k < it.size(); k++) {
        if (it[k].first <= it[w].second) it[w].second = std::max(it[w].second, it[k].second);
        else it[++w] = it[k];
      }
      it.resize(w + 1);
    }
    for (const auto &t : it) {
      const int a = static_cast<int>(std::ceil(t.first - 0.5)), b = static_cast<int>(std::ceil(t.second - 0.5));
      if (b > a) fila(f, a, b);
    }
  }
}
// La máscara de GW × GH puntos, en out (de a pitch bytes por fila)
inline void mascara(const float (*pts)[2], int n, int GW, int GH, uint8_t *out, size_t pitch, Memo &M) {
  const Pesos &P = pesos();
  if (GW <= 0 || GH <= 0) return;
  // (las filas a lo ancho, con 8 vacías arriba y 8 abajo; y 16 bytes más por fila para sumar de a 16)
  const size_t W = (static_cast<size_t>(GW) + 31) & ~static_cast<size_t>(15);
  M.h.assign(W * static_cast<size_t>(GH + 2 * R), 0);
  M.acc.assign(W, 0);
  // (de cada fila: dónde hay algo, y dónde vale 255 seguro)
  M.f.assign(static_cast<size_t>(GH), Fila());
  uint32_t *acc = M.acc.data();
  int ult = -1, a1 = 0, b1 = 0, cuantos = 0;
  auto suma = [&](int a, int b) {
    // (la suma de los pesos que caen en el tramo [a, b): una rampa menos la otra)
    auto c = [&](int k) { return k < 0 ? 0u : k > 2 * R ? 65536u : P.c[k]; };
    const int x0 = std::max(0, a - R), x1 = std::min(GW, b + R);
    for (int x = x0; x < x1; x++) acc[x] += c(x - a + R) - c(x - b + R);
  };
  auto cierra = [&]() {
    if (ult < 0) return;
    Fila &F = M.f[static_cast<size_t>(ult)];
    uint8_t *h = M.h.data() + W * static_cast<size_t>(ult + R);
    if (cuantos == 1 && b1 - a1 > 2 * R && a1 >= R && b1 + R <= GW) {
      // (lo más común: un solo tramo, con sus dos rampas enteras)
      std::memcpy(h + a1 - R, P.r, 2 * R);
      std::memset(h + a1 + R, 255, static_cast<size_t>(b1 - a1 - 2 * R));
      for (int k = 0; k < 2 * R; k++) h[b1 - R + k] = P.b[k];
      F.f0 = a1 + R; F.f1 = b1 - R;
    } else {
      if (cuantos == 1) suma(a1, b1);
      for (int x = F.s0; x < F.s1; x++) { h[x] = static_cast<uint8_t>((acc[x] * 255u + 32768u) >> 16); acc[x] = 0; }
    }
  };
  tramos(pts, n, GH, [&](int f, int a, int b) {
    if (f != ult) { cierra(); ult = f; cuantos = 0; M.f[static_cast<size_t>(f)].s0 = GW; }
    Fila &F = M.f[static_cast<size_t>(f)];
    F.s0 = std::max(0, std::min(F.s0, a - R)); F.s1 = std::min(GW, std::max(F.s1, b + R));
    if (++cuantos == 1) { a1 = a; b1 = b; return; }
    if (cuantos == 2) suma(a1, b1);
    suma(a, b);
  });
  cierra();
  // a lo alto: solo donde hay algo, y sin lo que tiene las 17 filas llenas
#if !defined(__ARM_NEON)
  static thread_local std::vector<uint32_t> s;
#endif
  auto junta = [&](const uint8_t *c, uint8_t *o, int x0, int x1) {
#if defined(__ARM_NEON)
    const uint16_t w0 = static_cast<uint16_t>(P.w[0]);
    for (int x = x0; x < x1; x += 16) {
      const uint8x16_t v = vld1q_u8(c + x);
      const uint16x8_t a = vmovl_u8(vget_low_u8(v)), b = vmovl_u8(vget_high_u8(v));
      uint32x4_t s0 = vmull_n_u16(vget_low_u16(a), w0), s1 = vmull_n_u16(vget_high_u16(a), w0);
      uint32x4_t s2 = vmull_n_u16(vget_low_u16(b), w0), s3 = vmull_n_u16(vget_high_u16(b), w0);
      for (int i = 1; i <= R; i++) {
        const uint8x16_t u = vld1q_u8(c + x - W * static_cast<size_t>(i)), d = vld1q_u8(c + x + W * static_cast<size_t>(i));
        const uint16x8_t p = vaddl_u8(vget_low_u8(u), vget_low_u8(d)), q = vaddl_u8(vget_high_u8(u), vget_high_u8(d));
        const uint16_t w = static_cast<uint16_t>(P.w[i]);
        s0 = vmlal_n_u16(s0, vget_low_u16(p), w); s1 = vmlal_n_u16(s1, vget_high_u16(p), w);
        s2 = vmlal_n_u16(s2, vget_low_u16(q), w); s3 = vmlal_n_u16(s3, vget_high_u16(q), w);
      }
      // (redondeado: (s + 32768) >> 16)
      const uint8x16_t z = vcombine_u8(vmovn_u16(vcombine_u16(vrshrn_n_u32(s0, 16), vrshrn_n_u32(s1, 16))), vmovn_u16(vcombine_u16(vrshrn_n_u32(s2, 16), vrshrn_n_u32(s3, 16))));
      if (x + 16 <= GW) vst1q_u8(o + x, z);
      else { uint8_t t[16]; vst1q_u8(t, z); std::memcpy(o + x, t, static_cast<size_t>(GW - x)); }
    }
#else
    if (x1 <= x0) return;
    s.assign(static_cast<size_t>(x1 - x0), 32768);
    for (int x = x0; x < x1; x++) s[static_cast<size_t>(x - x0)] += c[x] * P.w[0];
    for (int i = 1; i <= R; i++) {
      const uint8_t *u = c - W * static_cast<size_t>(i), *d = c + W * static_cast<size_t>(i);
      for (int x = x0; x < x1; x++) s[static_cast<size_t>(x - x0)] += (static_cast<uint32_t>(u[x]) + d[x]) * P.w[i];
    }
    for (int x = x0; x < x1; x++) o[x] = static_cast<uint8_t>(s[static_cast<size_t>(x - x0)] >> 16);
#endif
  };
  for (int y = 0; y < GH; y++) {
    uint8_t *o = out + static_cast<size_t>(y) * pitch;
    int s0 = GW, s1 = 0, f0 = 0, f1 = y >= R && y + R < GH ? GW : 0;
    for (int k = std::max(0, y - R); k <= std::min(GH - 1, y + R); k++) {
      const Fila &F = M.f[static_cast<size_t>(k)];
      if (F.s1 > F.s0) { s0 = std::min(s0, F.s0); s1 = std::max(s1, F.s1); }
      f0 = std::max(f0, F.f0); f1 = std::min(f1, F.f1);
    }
    std::memset(o, 0, static_cast<size_t>(GW));
    if (s1 <= s0) continue;
    const uint8_t *c = M.h.data() + W * static_cast<size_t>(y + R);
    if (f1 - f0 < 32) { junta(c, o, s0, s1); continue; }
    junta(c, o, s0, f0);
    junta(c, o, f1, s1);
    std::memset(o + f0, 255, static_cast<size_t>(f1 - f0));
  }
}
}  // namespace snsuave
