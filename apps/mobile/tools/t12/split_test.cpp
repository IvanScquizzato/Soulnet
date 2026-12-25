// La malla partida (native/skia/SpikeSplit.h), en la PC: g++ -std=c++17 -O2 tools/t12/split_test.cpp -o tmp/split && tmp/split
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <map>
#include <random>
#include <vector>
namespace snmesh {
#include "../../native/skia/SpikeSplit.h"
}
struct BoxG {
  bool split = false;
  struct Pc { int page = 0; float ox = 0, oy = 0; float u0 = 0, v0 = 0, u1 = 0, v1 = 0; uint32_t p0 = 0, p1 = 0; };
  struct Poly { uint32_t v0 = 0, n = 0; };
  std::vector<Pc> pcs; std::vector<Poly> polys; std::vector<float> uv;
};
int main() {
  std::mt19937 R(5);
  auto rd = [&](double a, double b) { return std::uniform_real_distribution<double>(a, b)(R); };
  double worstC = 0, worstO = 0; long bad = 0, edges = 0, lonely = 0;
  for (int it = 0; it < 3000; it++) {
    const int w = 1 + static_cast<int>(rd(0, 1900)), h = 1 + static_cast<int>(rd(0, 1900));
    std::vector<double> mesh, pcs;
    const int bands = static_cast<int>(rd(0, 5));
    if (bands) {
      mesh.push_back(bands);
      for (int b = 0; b < bands; b++) {  // elipses de 16 puntos, una por franja; a veces hasta el borde o justo en la grilla
        const double rad = rd(0.3, 0.7), y0 = double(b) / bands, y1 = double(b + 0.95) / bands;
        mesh.push_back(16);
        for (int i = 0; i < 16; i++) {
          const double a = 2 * M_PI * i / 16;
          double x = std::min(1.0, std::max(0.0, 0.5 + rad * std::cos(a))), y = (y0 + y1) / 2 + (y1 - y0) / 2 * std::sin(a);
          if (it % 7 == 0) { x = std::round(x * w / 254) * 254 / w; x = std::min(1.0, x); }
          mesh.push_back(x); mesh.push_back(y);
        }
      }
    }
    for (int y = 0; y < h; y += 254) for (int x = 0; x < w; x += 254) for (double v : {1.0, 1.0, 1.0, double(x), double(y), double(std::min(254, w - x)), double(std::min(254, h - y))}) pcs.push_back(v);
    std::vector<uint8_t> gone(pcs.size() / 7, 0);
    double c, o;
    snmesh::splitCheck(mesh, w, h, pcs, gone, c, o);
    worstC = std::max(worstC, c); worstO = std::max(worstO, o);
    BoxG B;
    snmesh::splitMesh(mesh, w, h, pcs, gone, B);
    // las uniones: cada tramo interior sobre una línea de la grilla aparece dos veces, con los mismos vértices exactos
    std::map<std::vector<float>, int> E;
    for (auto &P : B.polys) for (uint32_t i = 0; i < P.n; i++) {
      const float *a = &B.uv[2 * (P.v0 + i)], *b = &B.uv[2 * (P.v0 + (i + 1) % P.n)];
      for (int ax = 0; ax < 2; ax++) {
        const double L = double(a[ax]) * (ax ? h : w);
        if (a[ax] != b[ax] || a[1 - ax] == b[1 - ax] || std::fabs(L / 254 - std::round(L / 254)) > 1e-4 || L < 1 || L > (ax ? h : w) - 1e-3) continue;
        std::vector<float> k{float(ax), a[ax], std::min(a[1 - ax], b[1 - ax]), std::max(a[1 - ax], b[1 - ax])};
        if (k[3] - k[2] > 1e-6f) E[k]++;
      }
    }
    for (auto &e : E) { edges++; if (e.second != 2) { lonely++; if (it % 7) { bad++; std::printf("it %d w %d h %d eje %g en %.9g: %.9g a %.9g, veces %d\n", it, w, h, e.first[0], e.first[1], e.first[2], e.first[3], e.second); } } }
  }
  std::printf("area %.2e, se sale %.2e px, uniones %ld, sin pareja %ld (fuera de los casos con la malla sobre la grilla: %ld)\n", worstC, worstO, edges, lonely, bad);
  return worstC > 1e-6 || worstO > 1e-9 || bad;
}
