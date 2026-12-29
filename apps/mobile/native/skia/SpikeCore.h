// Decimosexta prueba, "Pintar menos en los posts": las mallas con los lados justos (vmesh3) y la malla interior, de píxeles
// del todo opacos (vnucleo, vfondoc). Lo mismo que meshReduce y coreOf de src/render/mesh.js, con las mismas cuentas en el
// mismo orden (sin contraer: da exactamente lo mismo). Se incluye dentro de namespace snmesh (SpikeFeed.h) y también en la
// prueba de la PC (tools/t16/core_test.cpp).
inline double g_c128[128], g_s128[128];  // cos y sin de 2πj/128, calculados en JavaScript (como g_cs)
inline std::atomic<bool> g_d128{false};
inline std::atomic<double> g_meshTh{0}, g_boxDpr{1};  // vmesh3: el umbral (px de la pantalla; 0, apagada)
inline std::atomic<bool> g_core{false};               // vnucleo o vfondoc
constexpr double CORE_MIN = 1000;                     // una malla interior más chica que esto (px de la pantalla) no se guarda

inline void meshReduce(std::vector<double> &m, double sx, double sy, double th) {
  if (m.empty() || !(th > 0)) return;
  const int np = static_cast<int>(m[0]);
  const double K = sx * sy;
  std::vector<double> lo, hi;
  size_t o = 1;
  for (int b = 0; b < np; b++) {
    const int n = static_cast<int>(m[o]);
    double a = INFINITY, c = -INFINITY;
    for (int i = 0; i < n; i++) { const double v = m[o + 2 + 2 * i]; if (v < a) a = v; if (v > c) c = v; }
    lo.push_back(a);
    hi.push_back(c);
    o += 1 + 2 * static_cast<size_t>(n);
  }
  std::vector<double> out{static_cast<double>(np)}, X, Y;
  o = 1;
  for (int b = 0; b < np; b++) {
    int n = static_cast<int>(m[o]);
    X.clear(); Y.clear();
    for (int i = 0; i < n; i++) { X.push_back(m[o + 1 + 2 * i]); Y.push_back(m[o + 2 + 2 * i]); }
    o += 1 + 2 * static_cast<size_t>(n);
    const double y0 = b > 0 ? (hi[b - 1] + lo[b]) / 2 : 0;
    const double y1 = b + 1 < np ? (hi[b] + lo[b + 1]) / 2 : 1;
    while (n > 3) {
      double best = INFINITY, bx = 0, by = 0;
      int bi = -1;
      for (int i = 0; i < n; i++) {
        const int ia = (i + n - 1) % n, ic = (i + 1) % n, id = (i + 2) % n;
        const double rx = X[i] - X[ia], ry = Y[i] - Y[ia], qx = X[ic] - X[id], qy = Y[ic] - Y[id], ex = X[ic] - X[i], ey = Y[ic] - Y[i];
        const double d1 = rx * qy, d2 = ry * qx, det = d1 - d2;
        if (std::fabs(det) < 1e-12) continue;
        const double t1 = ex * qy, t2 = ey * qx, t = (t1 - t2) / det;
        const double s1 = ex * ry, s2 = ey * rx, s = (s1 - s2) / det;
        if (!(t >= 0) || !(s >= 0)) continue;
        const double tx = rx * t, ty = ry * t, px = X[i] + tx, py = Y[i] + ty;
        if (px < 0 || px > 1 || py < y0 || py > y1) continue;
        const double a1 = tx * ey, a2 = ty * ex;
        if (a1 - a2 < -1e-12) continue;
        const double ar = (std::fabs(a1 - a2) / 2) * K;
        if (ar < best) { best = ar; bi = i; bx = px; by = py; }
      }
      if (bi < 0 || !(best <= th)) break;
      const int ic = (bi + 1) % n;
      X[bi] = bx;
      Y[bi] = by;
      X.erase(X.begin() + ic);
      Y.erase(Y.begin() + ic);
      n--;
    }
    out.push_back(n);
    for (int i = 0; i < n; i++) { out.push_back(X[i]); out.push_back(Y[i]); }
  }
  m = std::move(out);
}

inline bool solidTri(const uint8_t *px, int w, int h, int bpp, int off, const double *X, const double *Y) {
  const double v0 = std::min({Y[0], Y[1], Y[2]}), v1 = std::max({Y[0], Y[1], Y[2]});
  const double r0 = std::floor(v0 - 0.5), r1 = std::ceil(v1 + 0.5);
  if (r0 < 0 || r1 > h) return false;
  for (int y = static_cast<int>(r0); y < r1; y++) {
    const double yy2[2] = {y - 0.5, y + 1.5};
    double xa = INFINITY, xb = -INFINITY;
    for (int i = 0; i < 3; i++) {
      const int j = (i + 1) % 3;
      if (Y[i] >= yy2[0] && Y[i] <= yy2[1]) { if (X[i] < xa) xa = X[i]; if (X[i] > xb) xb = X[i]; }
      for (double yy : yy2) {
        const double q1 = Y[i] - yy, q2 = Y[j] - yy;
        if (q1 * q2 < 0) {
          const double num = (X[j] - X[i]) * (yy - Y[i]);
          const double x = X[i] + num / (Y[j] - Y[i]);
          if (x < xa) xa = x;
          if (x > xb) xb = x;
        }
      }
    }
    if (xa > xb) continue;
    const double c0 = std::floor(xa - 0.5), c1 = std::ceil(xb + 0.5);
    if (c0 < 0 || c1 > w) return false;
    const uint8_t *p = px + (static_cast<size_t>(y) * w + static_cast<size_t>(c0)) * bpp + off;
    for (int x = static_cast<int>(c0); x < c1; x++, p += bpp) if (*p < 254) return false;
  }
  return true;
}
inline bool solidRect(const uint8_t *px, int w, int h, int bpp, int off, double x0, double y0, double x1, double y1) {
  const double c0 = std::floor(x0 - 0.5), c1 = std::ceil(x1 + 0.5), r0 = std::floor(y0 - 0.5), r1 = std::ceil(y1 + 0.5);
  if (c0 < 0 || r0 < 0 || c1 > w || r1 > h) return false;
  auto at = [&](int x, int y) { return px[(static_cast<size_t>(y) * w + x) * bpp + off]; };
  for (int x = static_cast<int>(c0); x < c1; x++) if (at(x, static_cast<int>(r0)) < 254 || at(x, static_cast<int>(r1) - 1) < 254) return false;
  for (int y = static_cast<int>(r0); y < r1; y++) for (int x = static_cast<int>(c0); x < c1; x++) if (at(x, y) < 254) return false;
  return true;
}
// agrega al final de `out` [-2, 16, cu, cv, u, v, …] y [-3, u0, v0, u1, v1], si los hay. Devuelve si la comprobación
// rechazó la malla interior entera (la caja tenía un centro opaco y ni achicada quedó toda sobre píxeles opacos)
inline bool coreOf(const uint8_t *px, int w, int h, int bpp, double sx, double sy, double minA, std::vector<double> &out) {
  constexpr int CD = 128, CV = 16;
  const int off = bpp == 4 ? 3 : 0;
  auto at = [&](int x, int y) { return px[(static_cast<size_t>(y) * w + x) * bpp + off]; };
  double n = 0, mx = 0, my = 0;
  for (int y = 0; y < h; y += 2) for (int x = 0; x < w; x += 2) if (at(x, y) >= 254) { n++; mx += x; my += y; }
  if (!n || !g_d128.load(std::memory_order_acquire)) return false;
  const double cx = std::floor(mx / n) + 0.5, cy = std::floor(my / n) + 0.5;
  if (at(static_cast<int>(cx - 0.5), static_cast<int>(cy - 0.5)) < 254) return false;
  double r[CD];
  for (int j = 0; j < CD; j++) {
    double t = 0;
    for (;;) {
      const double fx = g_c128[j] * t, fy = g_s128[j] * t;
      const double X = std::floor(cx + fx), Y = std::floor(cy + fy);
      if (X < 0 || Y < 0 || X >= w || Y >= h || at(static_cast<int>(X), static_cast<int>(Y)) < 254) break;
      t += 0.5;
    }
    r[j] = std::max(0.0, t - 1);
  }
  const double kx = sx / w, ky = sy / h;
  double VX[CV], VY[CV];
  for (int k = 0; k < CV; k++) {
    double m = INFINITY;
    for (int q = -4; q <= 4; q++) { const double v = r[(8 * k + q + CD) % CD]; if (v < m) m = v; }
    VX[k] = g_c128[8 * k] * m;
    VY[k] = g_s128[8 * k] * m;
  }
  bool bad = false;
  for (int q = 0; q < 4; q++) {
    double a = 0;
    for (int k = 0; k < CV; k++) { const int j = (k + 1) % CV; const double p1 = VX[k] * VY[j], p2 = VX[j] * VY[k]; a += p1 - p2; }
    if (!((std::fabs(a) / 2) * kx * ky >= minA)) break;
    bool ok = true;
    for (int k = 0; ok && k < CV; k++) {
      const int j = (k + 1) % CV;
      const double X[3] = {cx, cx + VX[k], cx + VX[j]}, Y[3] = {cy, cy + VY[k], cy + VY[j]};
      ok = solidTri(px, w, h, bpp, off, X, Y);
    }
    bad = !ok;
    if (ok) {
      out.insert(out.end(), {-2, static_cast<double>(CV), cx / w, cy / h});
      for (int k = 0; k < CV; k++) { const double X = cx + VX[k], Y = cy + VY[k]; out.push_back(X / w); out.push_back(Y / h); }
      break;
    }
    for (int k = 0; k < CV; k++) { VX[k] *= 0.9; VY[k] *= 0.9; }
  }
  for (int q = 0; q < 26; q++) {
    const double g = q * 0.02, f = 1 - g;
    const double a = r[64] * f, b = r[0] * f, c = r[96] * f, d = r[32] * f;
    const double x0 = cx - a, x1 = cx + b, y0 = cy - c, y1 = cy + d;
    if (!((x1 - x0) * (y1 - y0) * kx * ky >= minA)) break;
    if (!solidRect(px, w, h, bpp, off, x0, y0, x1, y1)) continue;
    out.insert(out.end(), {-3, x0 / w, y0 / h, x1 / w, y1 / h});
    break;
  }
  return bad;
}
