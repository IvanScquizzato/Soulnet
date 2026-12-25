#pragma once
// Spike Soulnet, cuarta prueba ("Menos trabajo en el hilo de UI", docs/tecnologia.md): la cuenta de cada cuadro en C++.
// Es una COPIA de la de JS y se prueba contra ella (src/render/check4.js, `soulnetspike3://check`):
// - animOut(): src/render/anim.js (la de la web, que en la app va a estar en packages/model);
// - evalNode(): las matrices, el alfa y el tono de cada nodo de un post;
// - fondoAt(), slotP(), focusOf(): src/render/anim.js.
// Si cambia la cuenta allá, cambia acá. No depende de Skia (se puede compilar y probar sola).
#include <cmath>
#include <cstdint>

namespace snfeed {

constexpr int NS = 10;  // largo de cada nodo: par, cx, cy, w, h, RW, RH, animOff, animN, flags
constexpr int ST = 17;  // por nodo: M (6), K (6), alfa del cuerpo, alfa de adentro, alfa de la capa, tono cuerpo, tono adentro
constexpr int AS = 5;   // largo de cada animación: fx, by, amt, per, cyc
constexpr double PI = 3.14159265358979323846;
constexpr double TAU = 2 * PI;
// efectos (atlas.js, FX) y modos (BY)
enum { FX_FLOAT = 0, FX_SWAY, FX_ORBIT, FX_PULSE, FX_STRETCH, FX_ROCK, FX_SPIN, FX_BLINK, FX_RAINBOW };
enum { BY_TIME = 0, BY_SCROLL = 1, BY_BOTH = 2 };
enum { NF_GROUP = 1, NF_LAYER = 2 };

// el resultado de animOut (corrimiento en fracciones de la caja, giro en grados, escala, opacidad y tono en grados)
struct AnimOut {
  double dx = 0, dy = 0, rot = 0, sx = 1, sy = 1, op = 1, hue = 0;
};

// Un conjunto de animaciones con su avance y su peso (al transformar el Fondo se mezclan dos).
struct AnimSet {
  const double *list = nullptr;  // AS números por animación (en double: con t grande, una duración en float corre la fase)
  int n = 0;
  double p = 0;
  double w = 1;
};

// fase de una animación (en ciclos): con tiempo, t / duración; con scroll, p × ciclos / 2; con los dos, la suma
inline double phase(const double *a, double t, double p) {
  const int by = static_cast<int>(a[1]);
  return (by == BY_SCROLL ? 0.0 : t / a[3]) + (by == BY_TIME ? 0.0 : (p * a[4]) / 2);
}

// anim.js, animOut: spin y rainbow se mezclan como direcciones (con su peso)
inline AnimOut animOut(const AnimSet *sets, int nsets, double t) {
  AnimOut o;
  double rx = 0, ry = 0, hx = 0, hy = 0;
  for (int s = 0; s < nsets; s++) {
    const AnimSet &S = sets[s];
    double turns = 0, hueTurns = 0;
    for (int i = 0; S.list && i < S.n; i++) {
      const double *a = S.list + i * AS;
      const double v = phase(a, t, S.p);
      const double Sn = std::sin(TAU * v);
      const double Cs = std::cos(TAU * v);
      const double m = a[2] * S.w;
      switch (static_cast<int>(a[0])) {
        case FX_FLOAT: o.dy -= Sn * m * 0.15; break;
        case FX_SWAY: o.dx += Sn * m * 0.15; break;
        case FX_ORBIT: o.dx += Sn * m * 0.12; o.dy -= (1 - Cs) * m * 0.12; break;
        case FX_PULSE: { const double k = 1 + Sn * m * 0.3; o.sx *= k; o.sy *= k; break; }
        case FX_STRETCH: o.sx *= 1 + Sn * m * 0.3; o.sy *= 1 - Sn * m * 0.3; break;
        case FX_ROCK: o.rot += Sn * m * 30; break;
        case FX_SPIN: turns += v; break;
        case FX_BLINK: o.op *= 1 - (m * (1 - Cs)) / 2; break;
        case FX_RAINBOW: hueTurns += v; break;
        default: break;
      }
    }
    rx += S.w * std::cos(TAU * turns);
    ry += S.w * std::sin(TAU * turns);
    hx += S.w * std::cos(TAU * hueTurns);
    hy += S.w * std::sin(TAU * hueTurns);
  }
  if (ry != 0 || rx < 0) o.rot += (std::atan2(ry, rx) * 180) / PI;
  if (hy != 0 || hx < 0) o.hue += std::fmod((std::atan2(hy, hx) * 180) / PI + 360, 360);
  return o;
}

// JS: a % b (con el signo de a)
inline double jsmod(double a, double b) { return std::fmod(a, b); }

// un nodo: su matriz (M), la de su caja desde la esquina (K), alfa y tono. post: la matriz
// del post (a, b, c, d, e, f). Los nodos van en orden (el contenedor antes que lo de adentro).
inline void evalNode(int i, const float *N, const double *A, double t, double p, const float *post, float *ne) {
  const float *nd = N + i * NS;
  const int par = static_cast<int>(nd[0]);
  const float *src;
  double pa = 1, ph = 0;
  if (par < 0) {
    src = post;
  } else {
    src = ne + par * ST + 6;
    pa = ne[par * ST + 13];
    ph = ne[par * ST + 16];
  }
  double dx = 0, dy = 0, rot = 0, sx = 1, sy = 1, op = 1, hue = 0;
  const int ao = static_cast<int>(nd[7]) * AS;
  const int ae = ao + static_cast<int>(nd[8]) * AS;
  for (int k = ao; k < ae; k += AS) {
    const int fx = static_cast<int>(A[k]);
    const int by = static_cast<int>(A[k + 1]);
    const double m = A[k + 2];
    const double v = (by == BY_SCROLL ? 0.0 : t / A[k + 3]) + (by == BY_TIME ? 0.0 : (p * A[k + 4]) / 2);
    if (fx == FX_SPIN) { rot += 360 * v; continue; }
    if (fx == FX_RAINBOW) { hue += 360 * v; continue; }
    const double S = std::sin(TAU * v);
    if (fx == FX_FLOAT) dy -= S * m * 0.15;
    else if (fx == FX_SWAY) dx += S * m * 0.15;
    else if (fx == FX_ORBIT) { dx += S * m * 0.12; dy -= (1 - std::cos(TAU * v)) * m * 0.12; }
    else if (fx == FX_PULSE) { const double q = 1 + S * m * 0.3; sx *= q; sy *= q; }
    else if (fx == FX_STRETCH) { sx *= 1 + S * m * 0.3; sy *= 1 - S * m * 0.3; }
    else if (fx == FX_ROCK) rot += S * m * 30;
    else if (fx == FX_BLINK) op *= 1 - (m * (1 - std::cos(TAU * v))) / 2;
  }
  const double tx = nd[1] + dx * nd[5];
  const double ty = nd[2] + dy * nd[6];
  const double a0 = src[0], b0 = src[1], c0 = src[2], d0 = src[3];
  const double e = a0 * tx + c0 * ty + src[4];
  const double f = b0 * tx + d0 * ty + src[5];
  double aa = a0, bb = b0, cc = c0, dd = d0;
  if (rot != 0) {
    const double r = (jsmod(rot, 360) * PI) / 180;
    const double cs = std::cos(r);
    const double sn = std::sin(r);
    aa = a0 * cs + c0 * sn;
    bb = b0 * cs + d0 * sn;
    cc = -a0 * sn + c0 * cs;
    dd = -b0 * sn + d0 * cs;
  }
  aa *= sx; bb *= sx; cc *= sy; dd *= sy;
  float *o = ne + i * ST;
  o[0] = static_cast<float>(aa); o[1] = static_cast<float>(bb); o[2] = static_cast<float>(cc);
  o[3] = static_cast<float>(dd); o[4] = static_cast<float>(e); o[5] = static_cast<float>(f);
  const double hw = nd[3] / 2;
  const double hh = nd[4] / 2;
  o[6] = o[0]; o[7] = o[1]; o[8] = o[2]; o[9] = o[3];
  o[10] = static_cast<float>(e - aa * hw - cc * hh);
  o[11] = static_cast<float>(f - bb * hw - dd * hh);
  const int flags = static_cast<int>(nd[9]);
  const bool layer = flags & NF_LAYER;
  const bool group = flags & NF_GROUP;
  o[12] = static_cast<float>(layer ? pa : pa * op);
  o[13] = static_cast<float>(layer ? pa : pa * op);
  o[14] = static_cast<float>(op);
  // (el tono se guarda módulo 360: solo se usa así, y en float con muchos segundos perdería precisión)
  o[15] = static_cast<float>(std::fmod(group ? ph : ph + hue, 360.0));
  o[16] = static_cast<float>(std::fmod(group ? ph + hue : ph, 360.0));
}

// ---------- la feed (anim.js) ----------
inline double slotP(double scrollY, double vh, double top, double h) {
  const double v = (scrollY + vh / 2 - (top + h / 2)) / (vh / 2 + h / 2);
  return v < -1 ? -1 : v > 1 ? 1 : v;
}
inline double smooth(double t) { return t * t * (3 - 2 * t); }
inline double focusOf(double d) {
  const double k = (d - 0.15) / 0.45;
  return 1 - 0.75 * smooth(k < 0 ? 0 : k > 1 ? 1 : k);
}
struct FondoAt {
  int i = 0, j = -1;
  double t = 0;
};
// rs: [t0, b0, t1, b1, …] de cada post en el contenido; c: el centro de la pantalla
inline FondoAt fondoAt(const float *rs, int n, double c, double vh) {
  FondoAt r;
  for (int i = 0; i < n - 1; i++) {
    const double mi = std::fmin(0.12 * vh, (rs[2 * i + 1] - rs[2 * i]) * 0.25);
    const double mj = std::fmin(0.12 * vh, (rs[2 * i + 3] - rs[2 * i + 2]) * 0.25);
    const double a = rs[2 * i + 1] - mi;
    const double b = rs[2 * i + 2] + mj;
    if (c <= a) { r.i = i; return r; }
    if (c < b) { r.i = i; r.j = i + 1; r.t = smooth((c - a) / (b - a)); return r; }
  }
  r.i = n - 1;
  return r;
}

// la matriz de hue-rotate de CSS (anim.js, hueMatrix): solo las 3 filas de color
inline void hueMatrix(double deg, double m[9]) {
  const double a = (deg * PI) / 180;
  const double c = std::cos(a);
  const double s = std::sin(a);
  m[0] = 0.213 + c * 0.787 - s * 0.213; m[1] = 0.715 - c * 0.715 - s * 0.715; m[2] = 0.072 - c * 0.072 + s * 0.928;
  m[3] = 0.213 - c * 0.213 + s * 0.143; m[4] = 0.715 + c * 0.285 + s * 0.14; m[5] = 0.072 - c * 0.072 - s * 0.283;
  m[6] = 0.213 - c * 0.213 - s * 0.787; m[7] = 0.715 - c * 0.715 + s * 0.715; m[8] = 0.072 + c * 0.928 + s * 0.072;
}
// el color ARGB con tono y alfa
inline uint32_t argb(double r, double g, double b, double hue, double a) {
  if (hue != 0) {
    const double h = jsmod(hue, 360);
    if (h != 0) {
      double m[9];
      hueMatrix(h, m);
      const double r2 = m[0] * r + m[1] * g + m[2] * b;
      const double g2 = m[3] * r + m[4] * g + m[5] * b;
      const double b2 = m[6] * r + m[7] * g + m[8] * b;
      r = r2 < 0 ? 0 : r2 > 255 ? 255 : r2;
      g = g2 < 0 ? 0 : g2 > 255 ? 255 : g2;
      b = b2 < 0 ? 0 : b2 > 255 ? 255 : b2;
    }
  }
  const uint32_t A = a <= 0 ? 0 : a >= 1 ? 255 : static_cast<uint32_t>(a * 255 + 0.5);
  return (A << 24) | (static_cast<uint32_t>(r) << 16) | (static_cast<uint32_t>(g) << 8) | static_cast<uint32_t>(b);
}

} // namespace snfeed
