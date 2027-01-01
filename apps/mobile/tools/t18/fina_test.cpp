// Las mallas finas (native/skia/SpikeMalla18.h) en la PC: lee los casos que arma fina.test.mjs y devuelve lo que calcula C++
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <vector>
namespace snmesh {
#include "../../native/skia/SpikeMalla18.h"
}
int main(int, char **a) {
  FILE *f = std::fopen(a[1], "rb"), *g = std::fopen(a[2], "wb");
  if (!f || !g) return 2;
  auto rd = [&](double *p, size_t n) { return std::fread(p, 8, n, f) == n; };
  auto wr = [&](const std::vector<double> &v) { const double n = static_cast<double>(v.size()); std::fwrite(&n, 8, 1, g); std::fwrite(v.data(), 8, v.size(), g); };
  snmesh::Fina18 G;  // (una sola para todos, como en la app: nada de un caso puede quedar para el siguiente)
  double H[6];
  while (rd(H, 6)) {  // w, h, bpp, sx, sy, largo de la malla de siempre
    const int w = static_cast<int>(H[0]), h = static_cast<int>(H[1]), bpp = static_cast<int>(H[2]);
    std::vector<double> m(static_cast<size_t>(H[5])), o;
    std::vector<uint8_t> px(static_cast<size_t>(w) * h * bpp);
    if (!rd(m.data(), m.size()) || std::fread(px.data(), 1, px.size(), f) != px.size()) return 4;
    if (!G.arma(px.data(), w, h, bpp, H[3], H[4], o)) o.clear();
    wr(o);
    wr({o.empty() ? 0 : G.costoDe(o, H[3] * H[4]), m.empty() ? 0 : G.costoDe(m, H[3] * H[4])});
  }
  std::fclose(g);
  return 0;
}
