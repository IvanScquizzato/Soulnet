// (verificación de la decimosexta prueba, con otra cuenta que coreOf) puntos de la malla interior y del rectángulo, cada medio
// píxel, donde el filtrado (los 4 píxeles de alrededor) toca uno con alfa menor que 254. En namespace snmesh, después de SpikeCore.h
inline int coreHoles(const uint8_t *px, int w, int h, int bpp, const std::vector<double> &c) {
  const int off = bpp == 4 ? 3 : 0;
  int bad = 0;
  auto test = [&](double x, double y) {
    // (un píxel con menos de una millonésima de peso no cuenta: es el redondeo de pasar a fracciones y volver)
    const int x0 = static_cast<int>(std::floor(x - 0.5 + 1e-6)), y0 = static_cast<int>(std::floor(y - 0.5 + 1e-6));
    const int nx = x - 0.5 - x0 > 1e-6 ? 2 : 1, ny = y - 0.5 - y0 > 1e-6 ? 2 : 1;
    for (int j = 0; j < ny; j++) for (int i = 0; i < nx; i++) {
      const int X = x0 + i, Y = y0 + j;
      if (X < 0 || Y < 0 || X >= w || Y >= h || px[(static_cast<size_t>(Y) * w + X) * bpp + off] < 254) { bad++; return; }
    }
  };
  size_t o = 0;
  while (o < c.size()) {
    if (c[o] == -2) {
      const int n = static_cast<int>(c[o + 1]);
      const double cx = c[o + 2] * w, cy = c[o + 3] * h;
      for (int k = 0; k < n; k++) {
        const int j = (k + 1) % n;
        const double ax = c[o + 4 + 2 * k] * w - cx, ay = c[o + 5 + 2 * k] * h - cy, bx = c[o + 4 + 2 * j] * w - cx, by = c[o + 5 + 2 * j] * h - cy;
        const int N = std::max(1, static_cast<int>(std::ceil(2 * std::max(std::hypot(ax, ay), std::hypot(bx, by)))));
        for (int q = 0; q <= N; q++) for (int z = 0; z <= q; z++) { const double s = static_cast<double>(q - z) / N, t = static_cast<double>(z) / N; test(cx + ax * s + bx * t, cy + ay * s + by * t); }
      }
      o += 4 + 2 * static_cast<size_t>(n);
    } else if (c[o] == -3) {
      const double x0 = c[o + 1] * w, y0 = c[o + 2] * h, x1 = c[o + 3] * w, y1 = c[o + 4] * h;
      const int nx = std::max(1, static_cast<int>(std::ceil(2 * (x1 - x0)))), ny = std::max(1, static_cast<int>(std::ceil(2 * (y1 - y0))));
      for (int b = 0; b <= ny; b++) for (int a = 0; a <= nx; a++) test(x0 + (x1 - x0) * a / nx, y0 + (y1 - y0) * b / ny);
      o += 5;
    } else return bad + 1000000;
  }
  return bad;
}
