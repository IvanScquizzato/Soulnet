// Las mallas de la decimosexta prueba (native/skia/SpikeCore.h) en la PC: lee los casos que arma core.test.mjs y devuelve lo que calcula C++
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <vector>
namespace snmesh {
#include "../../native/skia/SpikeCore.h"
#include "../../native/skia/SpikeCoreChk.h"
}
int main(int, char **a) {
  FILE *f = std::fopen(a[1], "rb"), *g = std::fopen(a[2], "wb");
  if (!f || !g) return 2;
  auto rd = [&](double *p, size_t n) { return std::fread(p, 8, n, f) == n; };
  auto wr = [&](const std::vector<double> &v) { const double n = static_cast<double>(v.size()); std::fwrite(&n, 8, 1, g); std::fwrite(v.data(), 8, v.size(), g); };
  if (!rd(snmesh::g_c128, 128) || !rd(snmesh::g_s128, 128)) return 3;
  snmesh::g_d128 = true;
  double H[6];
  while (rd(H, 6)) {  // w, h, bpp, sx, sy, largo de la malla
    const int w = static_cast<int>(H[0]), h = static_cast<int>(H[1]), bpp = static_cast<int>(H[2]);
    std::vector<double> m(static_cast<size_t>(H[5])), c;
    std::vector<uint8_t> px(static_cast<size_t>(w) * h * bpp);
    if (!rd(m.data(), m.size()) || std::fread(px.data(), 1, px.size(), f) != px.size()) return 4;
    for (double th : {250.0, 1000.0, 4000.0}) { auto r = m; snmesh::meshReduce(r, H[3], H[4], th); wr(r); }
    snmesh::coreOf(px.data(), w, h, bpp, H[3], H[4], snmesh::CORE_MIN, c);
    wr(c);
    wr({static_cast<double>(snmesh::coreHoles(px.data(), w, h, bpp, c))});
  }
  std::fclose(g);
  return 0;
}
