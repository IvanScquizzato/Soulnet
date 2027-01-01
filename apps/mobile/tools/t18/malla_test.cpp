// Decimoctava prueba: las mallas finas (native/skia/SpikeMalla18.h) en la PC, con las cajas y los dibujos reales de los 8
// lugares de una feed (tools/t18/cajas.mjs).
//   g++ -std=c++17 -O2 -o tmp/malla tools/t18/malla_test.cpp && tmp/malla C:/sn/tmp/t18/cajas/extrema [ver=<caja>]
#include <algorithm>
#include <cmath>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <map>
#include <random>
#include <set>
#include <sstream>
#include <string>
#include <vector>
namespace snmesh {
#include "../../native/skia/SpikeSplit.h"
#include "../../native/skia/SpikeMalla18.h"
}
using namespace std;
struct Caja { int w = 0, h = 0, a8 = 0, np = 0; double lw = 0, lh = 0, q = 1; vector<double> mesh, pcs, fina; vector<uint8_t> a; double ms = 0; size_t vv = 0, vf = 0, pv = 0, pf = 0; double hay = 0; };
static map<int, Caja> CJ;
static bool lee(const string &dir, int id) {
  if (CJ.count(id)) return CJ[id].w > 0;
  Caja &c = CJ[id];
  ifstream f(dir + "/" + to_string(id / 4096 + 8388608) + "-" + to_string(id % 4096) + ".bin", ios::binary);  // (la parte, con el número entero)
  if (!f) f.open(dir + "/" + to_string(id / 4096) + "-" + to_string(id % 4096) + ".bin", ios::binary);
  if (!f) return false;
  float H[8];
  f.read((char *)H, 32);
  c.w = (int)H[0]; c.h = (int)H[1]; c.a8 = (int)H[2]; c.lw = H[3]; c.lh = H[4]; c.q = H[5]; c.np = (int)H[7];
  c.mesh.resize((size_t)H[6]); f.read((char *)c.mesh.data(), (long)c.mesh.size() * 8);
  c.pcs.resize((size_t)c.np * 7); f.read((char *)c.pcs.data(), (long)c.pcs.size() * 8);
  c.a.resize((size_t)c.w * c.h); f.read((char *)c.a.data(), (long)c.a.size());
  static snmesh::Fina18 G;
  if (getenv("NSV")) G.NS_V = atof(getenv("NSV"));
  if (getenv("PROF")) G.PROF = atoi(getenv("PROF"));
  const auto t0 = chrono::steady_clock::now();
  if (!G.arma(c.a.data(), c.w, c.h, 1, c.lw * c.q, c.lh * c.q, c.fina)) c.fina = c.mesh;
  c.ms = chrono::duration<double, milli>(chrono::steady_clock::now() - t0).count();
  for (int b = 0; b < G.H; b++) for (int z = 0; z < G.NW; z++) c.hay += __builtin_popcountll(G.F[(size_t)b * G.NW + z]);
  // (los vértices, ya partidos por los mosaicos)
  auto cuenta = [&](const vector<double> &m, size_t &v, size_t &p) {
    if (c.np > 1) { for (auto &q : snmesh::cutMesh(m, c.w, c.h, c.pcs)) for (auto &x : q) { v += x.p.size() / 2; p++; } }
    else for (auto &x : snmesh::meshPolys(m, c.w, c.h)) { v += x.p.size() / 2; p++; }
  };
  cuenta(c.mesh, c.vv, c.pv); cuenta(c.fina, c.vf, c.pf);
  return true;
}
typedef vector<pair<double, double>> Pl;
static double recorta(const Pl &p0, double l, double t, double r, double b) {
  Pl p = p0, o;
  const double n[4][3] = {{-1, 0, -l}, {1, 0, r}, {0, -1, -t}, {0, 1, b}};
  for (auto &k : n) {
    o.clear();
    for (size_t i = 0; i < p.size(); i++) {
      auto &u = p[i], &v = p[(i + 1) % p.size()];
      const double a = k[0] * u.first + k[1] * u.second - k[2], c = k[0] * v.first + k[1] * v.second - k[2];
      if (a <= 0) o.push_back(u);
      if ((a < 0 && c > 0) || (a > 0 && c < 0)) { const double s = a / (a - c); o.push_back({u.first + (v.first - u.first) * s, u.second + (v.second - u.second) * s}); }
    }
    p.swap(o);
    if (p.size() < 3) return 0;
  }
  double a = 0;
  for (size_t i = 0; i < p.size(); i++) { auto &u = p[i], &v = p[(i + 1) % p.size()]; a += u.first * v.second - v.first * u.second; }
  return fabs(a) / 2;
}
static double pinta(const vector<double> &m, const Caja &c, const double *M, const double *R) {
  double s = 0;
  for (auto &x : snmesh::meshPolys(m, c.w, c.h)) {
    Pl p;
    for (size_t k = 0; k < x.p.size(); k += 2) { const double u = x.p[k] / c.w, v = x.p[k + 1] / c.h; p.push_back({M[0] * u + M[2] * v + M[4], M[1] * u + M[3] * v + M[5]}); }
    s += recorta(p, R[0], R[1], R[2], R[3]);
  }
  return s;
}
static bool dentro(const snmesh::SPoly &q, double x, double y, double e) {
  const size_t n = q.p.size() / 2; double s = 0;
  for (size_t i = 0; i < n; i++) { const size_t j = (i + 1) % n; s += q.p[2 * i] * q.p[2 * j + 1] - q.p[2 * j] * q.p[2 * i + 1]; }
  const double g = s < 0 ? -1 : 1;
  for (size_t i = 0; i < n; i++) {
    const size_t j = (i + 1) % n; const double ex = q.p[2 * j] - q.p[2 * i], ey = q.p[2 * j + 1] - q.p[2 * i + 1], l = sqrt(ex * ex + ey * ey);
    if (l < 1e-9) continue;
    if (g * (ex * (y - q.p[2 * i + 1]) - ey * (x - q.p[2 * i])) / l < e) return false;
  }
  return true;
}
static void ver(const Caja &c, const string &f) {
  const int z = 1; ofstream o(f, ios::binary); o << "P6\n" << c.w * z << " " << c.h * z << "\n255\n";
  auto A = snmesh::meshPolys(c.fina, c.w, c.h), B = snmesh::meshPolys(c.mesh, c.w, c.h);
  for (int y = 0; y < c.h; y++) for (int x = 0; x < c.w; x++) {
    int n = 0, k0 = 0, v = 0; for (size_t k = 0; k < A.size(); k++) if (dentro(A[k], x + .5, y + .5, 0)) { n++; k0 = (int)k; }
    for (auto &q : B) if (dentro(q, x + .5, y + .5, 0)) v = 1;
    const int a = c.a[(size_t)y * c.w + x]; unsigned char p[3];
    if (n) { static const int C[6][3] = {{255, 120, 120}, {120, 220, 120}, {130, 150, 255}, {240, 210, 100}, {220, 130, 230}, {110, 220, 220}}; for (int q = 0; q < 3; q++) p[q] = (unsigned char)(C[k0 % 6][q] * (1 - a / 255.0 * 0.85)); }
    else { p[0] = p[1] = p[2] = v ? 200 : 255; if (a > 1) { p[0] = 255; p[1] = p[2] = 0; } }
    o.write((char *)p, 3);
  }
}
int main(int argc, char **argv) {
  const string dir = argv[1]; const int cual = argc > 2 ? atoi(argv[2]) : -1;
  ifstream f(dir + "/lugares.txt");
  string l; map<string, vector<double>> T; map<int, vector<double>> PC; set<int> *u = nullptr; (void)u;
  double tot[8] = {}; int lug = 0; string at0;
  while (getline(f, l)) {
    stringstream s(l); string at; int pas, kind, id, pt, cnt; unsigned feat; double M[6], R[4];
    s >> at >> pas >> kind >> id >> feat >> pt >> cnt; for (double &x : M) s >> x; for (double &x : R) s >> x;
    if (at != at0) { lug++; at0 = at; }
    if (id < 0 || pt) { tot[6] += 1; continue; }
    if (!lee(dir, id)) { tot[7] += 1; continue; }
    Caja &c = CJ[id];
    const double a = pinta(c.mesh, c, M, R), b = pinta(c.fina, c, M, R), det = fabs(M[0] * M[3] - M[1] * M[2]);
    const bool col = !c.a8, tono = feat & 2048 ? true : false;
    const int fu = feat & 0xFFFF; (void)fu;
    const double ns = pas == 3 ? 0.48 : col ? (tono ? 0.57 : 0.38) : 0.19;
    const double hay = c.hay / ((double)c.w * c.h) * det * (a > 0 ? min(1.0, a / max(1e-9, pinta(c.mesh, c, M, (const double[4]){-1e9, -1e9, 1e9, 1e9}))) : 0);
    const double d = (a - b) * ns * 1e-6 - ((double)c.vf - c.vv) * 24e-6;
    tot[0] += a; tot[1] += b; tot[2] += hay; tot[3] += (double)c.vv; tot[4] += (double)c.vf; tot[5] += d;
    auto &p = PC[id]; p.resize(6); p[0] += a; p[1] += b; p[2] += hay; p[3] += d; p[4] += 1;
  }
  printf("%s: %d lugares; por cuadro: hoy %.2f Mpx, finas %.2f, con algo %.2f; vértices %.0f -> %.0f; ahorro estimado %.3f ms; sin caja %.0f, sin archivo %.0f\n", dir.c_str(), lug, tot[0] / lug / 1e6, tot[1] / lug / 1e6, tot[2] / lug / 1e6, tot[3] / lug, tot[4] / lug, tot[5] / lug, tot[6] / lug, tot[7] / lug);
  double ms = 0, mx = 0; for (auto &x : CJ) { ms += x.second.ms; mx = max(mx, x.second.ms); }
  printf("armar: %zu cajas, %.2f ms en total en la PC, la peor %.2f\n", CJ.size(), ms, mx);
  // comprobar: ninguna celda con algo queda afuera y ninguna se pinta dos veces
  mt19937 rg(3); long fuera = 0, dos = 0, n = 0;
  for (auto &x : CJ) {
    const Caja &c = x.second; if (!c.w) continue; auto A = snmesh::meshPolys(c.fina, c.w, c.h);
    for (int k = 0; k < 4000; k++) {
      const double X = uniform_real_distribution<double>(0, c.w)(rg), Y = uniform_real_distribution<double>(0, c.h)(rg);
      const int i = (int)floor(X - 0.5), j = (int)floor(Y - 0.5); bool hay = false;
      for (int q = 0; q < 4; q++) { const int a = i + (q & 1), b = j + (q >> 1); if (a >= 0 && b >= 0 && a < c.w && b < c.h && c.a[(size_t)b * c.w + a] > 1) hay = true; }
      if (!hay) continue;
      int d = 0, e = 0; for (auto &q : A) { if (dentro(q, X, Y, -1e-6)) d++; if (dentro(q, X, Y, 1e-6)) e++; }
      n++; if (!d) { fuera++; if (getenv("FUERA")) printf("  afuera: caja %d (%d x %d) en %.4f, %.4f\n", x.first, c.w, c.h, X, Y); } if (e > 1) dos++;
    }
  }
  printf("comprobación: %ld puntos con algo; afuera %ld, dos veces %ld\n", n, fuera, dos);
  vector<pair<double, int>> S; for (auto &x : PC) S.push_back({-x.second[3], x.first}); sort(S.begin(), S.end());
  printf("  caja        tamaño (texels)   dp           veces  hoy kpx  finas kpx  con algo kpx  polígonos  vértices   ahorro us (por cuadro)\n");
  for (size_t k = 0; k < S.size() && k < 22; k++) { const int id = S[k].second; const Caja &c = CJ[id]; auto &p = PC[id]; printf("  %-10d %4d x %-4d %s  %5.0f x %-5.0f  %4.1f  %7.0f  %7.0f  %7.0f     %2zu -> %-3zu %3zu -> %-4zu %7.1f   %.2f ms\n", id, c.w, c.h, c.a8 ? "a8" : "co", c.lw, c.lh, p[4] / lug, p[0] / lug / 1e3, p[1] / lug / 1e3, p[2] / lug / 1e3, c.pv, c.pf, c.vv, c.vf, p[3] / lug * 1e3, c.ms); }
  vector<pair<double, int>> V; for (auto &x : PC) V.push_back({-(x.second[1] - x.second[2]), x.first}); sort(V.begin(), V.end());
  printf("  lo que más vacío deja:\n");
  for (size_t k = 0; k < V.size() && k < 8; k++) { const int id = V[k].second; const Caja &c = CJ[id]; auto &p = PC[id]; printf("  %-10d %4d x %-4d %s  %5.0f x %-5.0f  %4.1f  %7.0f  %7.0f  %7.0f     %2zu -> %-3zu %3zu -> %-4zu\n", id, c.w, c.h, c.a8 ? "a8" : "co", c.lw, c.lh, p[4] / lug, p[0] / lug / 1e3, p[1] / lug / 1e3, p[2] / lug / 1e3, c.pv, c.pf, c.vv, c.vf); }
  if (cual >= 0 && CJ.count(cual)) ver(CJ[cual], dir + "/ver.ppm");
  else if (argc > 2) { for (size_t k = 0; k < S.size() && k < 8; k++) ver(CJ[S[k].second], dir + "/ver" + to_string(k) + ".ppm"); }
}
