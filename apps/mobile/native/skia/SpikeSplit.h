// Duodécima prueba, "El atlas en mosaicos": partir la malla de una caja en sus pedazos. Se incluye dentro de namespace
// snmesh (SpikeFeed.h) y también en la prueba de la PC (tools/t12/split_test.cpp), que define su propio BoxG.
//
// La malla (nPolígonos, n, u, v, …, en fracciones de la caja) se corta en px, primero en las líneas verticales y después en
// las horizontales de la grilla de pedazos (los comienzos de cada uno). Los dos lados de un corte usan los mismos vértices:
// el punto se calcula una sola vez y la coordenada de la línea se fija exacta. Los bordes de la caja no se cortan.
struct SPoly { std::vector<double> p; };  // x, y, …
inline void cutAt(const SPoly &in, int ax, double at, SPoly &lo, SPoly &hi) {
  lo.p.clear(); hi.p.clear();
  const size_t n = in.p.size() / 2;
  for (size_t i = 0; i < n; i++) {
    const double *a = &in.p[2 * i], *b = &in.p[2 * ((i + 1) % n)];
    if (a[ax] <= at) { lo.p.push_back(a[0]); lo.p.push_back(a[1]); }
    if (a[ax] >= at) { hi.p.push_back(a[0]); hi.p.push_back(a[1]); }
    if ((a[ax] < at && b[ax] > at) || (a[ax] > at && b[ax] < at)) {
      double q[2];
      q[ax] = at;
      q[1 - ax] = a[1 - ax] + (b[1 - ax] - a[1 - ax]) * ((at - a[ax]) / (b[ax] - a[ax]));
      for (SPoly *o : {&lo, &hi}) { o->p.push_back(q[0]); o->p.push_back(q[1]); }
    }
  }
}
inline double sArea(const SPoly &P) {
  double a = 0;
  const size_t n = P.p.size() / 2;
  for (size_t i = 0; i < n; i++) { const size_t j = (i + 1) % n; a += P.p[2 * i] * P.p[2 * j + 1] - P.p[2 * j] * P.p[2 * i + 1]; }
  return std::fabs(a) / 2;
}
// los polígonos de la malla (sin malla, la caja entera), en px
inline std::vector<SPoly> meshPolys(const std::vector<double> &mesh, int w, int h) {
  std::vector<SPoly> out;
  if (mesh.empty()) { out.push_back({{0, 0, double(w), 0, double(w), double(h), 0, double(h)}}); return out; }
  size_t o = 1;
  for (int q = 0; q < static_cast<int>(mesh[0]); q++) {
    const int n = static_cast<int>(mesh[o++]);
    SPoly P;
    for (int i = 0; i < n; i++) { P.p.push_back(mesh[o + 2 * i] * w); P.p.push_back(mesh[o + 2 * i + 1] * h); }
    o += 2 * static_cast<size_t>(n);
    out.push_back(std::move(P));
  }
  return out;
}
// los polígonos de la malla dentro de cada pedazo
inline std::vector<std::vector<SPoly>> cutMesh(const std::vector<double> &mesh, int w, int h, const std::vector<double> &pcs) {
  const size_t np = pcs.size() / 7;
  std::vector<double> xs, ys;
  for (size_t q = 0; q < np; q++) { xs.push_back(pcs[7 * q + 3]); ys.push_back(pcs[7 * q + 4]); }
  for (auto *v : {&xs, &ys}) { std::sort(v->begin(), v->end()); v->erase(std::unique(v->begin(), v->end()), v->end()); }
  std::vector<int> at(xs.size() * ys.size(), -1);
  auto idx = [](const std::vector<double> &v, double x) { return static_cast<size_t>(std::lower_bound(v.begin(), v.end(), x) - v.begin()); };
  for (size_t q = 0; q < np; q++) at[idx(ys, pcs[7 * q + 4]) * xs.size() + idx(xs, pcs[7 * q + 3])] = static_cast<int>(q);
  std::vector<std::vector<SPoly>> out(np);
  for (SPoly &P0 : meshPolys(mesh, w, h)) {
    SPoly rest = std::move(P0), col, more;
    for (size_t cx = 0; cx < xs.size() && !rest.p.empty(); cx++) {
      if (cx + 1 < xs.size()) { cutAt(rest, 0, xs[cx + 1], col, more); rest = more; } else { col = rest; rest.p.clear(); }
      SPoly down = col, cell, m2;
      for (size_t cy = 0; cy < ys.size() && !down.p.empty(); cy++) {
        if (cy + 1 < ys.size()) { cutAt(down, 1, ys[cy + 1], cell, m2); down = m2; } else { cell = down; down.p.clear(); }
        const int q = at[cy * xs.size() + cx];
        if (q >= 0 && cell.p.size() >= 6 && sArea(cell) > 1e-9) out[q].push_back(cell);
      }
    }
  }
  return out;
}
template <class Box>
inline void splitMesh(const std::vector<double> &mesh, int w, int h, const std::vector<double> &pcs, const std::vector<uint8_t> &gone, Box &B) {
  auto cut = cutMesh(mesh, w, h, pcs);
  B.split = true;
  for (size_t q = 0; q < cut.size(); q++) {
    if (gone[q] || cut[q].empty()) continue;
    typename Box::Pc P;
    P.page = static_cast<int>(pcs[7 * q]);
    P.ox = static_cast<float>(pcs[7 * q + 1] - pcs[7 * q + 3]);
    P.oy = static_cast<float>(pcs[7 * q + 2] - pcs[7 * q + 4]);
    P.u0 = P.v0 = 1e9f; P.u1 = P.v1 = -1e9f;
    P.p0 = static_cast<uint32_t>(B.polys.size());
    for (const SPoly &C : cut[q]) {
      const uint32_t n = static_cast<uint32_t>(C.p.size() / 2);
      B.polys.push_back({static_cast<uint32_t>(B.uv.size() / 2), n});
      for (uint32_t i = 0; i < n; i++) {
        const float u = static_cast<float>(C.p[2 * i] / w), v = static_cast<float>(C.p[2 * i + 1] / h);
        B.uv.push_back(u); B.uv.push_back(v);
        P.u0 = std::min(P.u0, u); P.u1 = std::max(P.u1, u); P.v0 = std::min(P.v0, v); P.v1 = std::max(P.v1, v);
      }
    }
    P.p1 = static_cast<uint32_t>(B.polys.size());
    B.pcs.push_back(P);
  }
}
// la verificación: cuánto difiere el área partida de la entera (los pedazos transparentes, también; fracción de la caja) y
// cuánto se sale un polígono de su pedazo (px): si no se salen, no se superponen
inline void splitCheck(const std::vector<double> &mesh, int w, int h, const std::vector<double> &pcs, const std::vector<uint8_t> &gone, double &cover, double &overlap) {
  (void)gone;
  double a = 0, b = 0;
  overlap = 0;
  for (const SPoly &P : meshPolys(mesh, w, h)) a += sArea(P);
  auto cut = cutMesh(mesh, w, h, pcs);
  for (size_t q = 0; q < cut.size(); q++)
    for (const SPoly &C : cut[q]) {
      b += sArea(C);
      for (size_t i = 0; i < C.p.size(); i += 2) {
        overlap = std::max({overlap, pcs[7 * q + 3] - C.p[i], C.p[i] - pcs[7 * q + 3] - pcs[7 * q + 5]});
        overlap = std::max({overlap, pcs[7 * q + 4] - C.p[i + 1], C.p[i + 1] - pcs[7 * q + 4] - pcs[7 * q + 6]});
      }
    }
  cover = std::fabs(a - b) / (static_cast<double>(w) * h);
}
