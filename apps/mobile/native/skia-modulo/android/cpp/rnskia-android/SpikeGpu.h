#pragma once
// Spike Soulnet (tercera prueba): cuánto tarda la GPU en cada cuadro y marcas en la traza.
// - Tiempo de GPU: consultas GL_TIME_ELAPSED_EXT (EXT_disjoint_timer_query). El slot 0 envuelve el dibujo del lienzo
//   de Skia (renderToCanvas: grabar el SkPicture en la superficie, flush y swap); los demás los abre y cierra JS
//   (por ejemplo, las superficies de baja resolución). Los resultados llegan unos cuadros después: se leen sin esperar.
// - CPU del hilo de UI en renderToCanvas (reproducir el cuadro y mandarlo a la GPU).
// - ATrace (android/trace.h): secciones con nombre, visibles en Perfetto.
#include <EGL/egl.h>
#include <GLES2/gl2.h>
#include <GLES2/gl2ext.h>
#include <android/trace.h>

#include <algorithm>
#include <cstring>
#include <chrono>
#include <mutex>
#include <vector>

namespace RNSkia {
namespace spike {

constexpr int SLOTS = 4;     // 0: lienzo, 1: superficies de baja resolución, 2: subidas al atlas, 3: libre
constexpr int POOL = 16;     // consultas en vuelo por slot
constexpr size_t KEEP = 30000;

struct Pending {
  GLuint q;
  bool used;
};

// las consultas son de cada contexto de GL (el del lienzo y el de las superficies pueden ser distintos)
struct CtxQ {
  EGLContext ctx = EGL_NO_CONTEXT;
  bool ok = false;
  Pending pool[SLOTS][POOL];
};

struct State {
  bool procs = false;
  bool hasExt = false;
  PFNGLGENQUERIESEXTPROC gen = nullptr;
  PFNGLBEGINQUERYEXTPROC begin = nullptr;
  PFNGLENDQUERYEXTPROC end = nullptr;
  PFNGLGETQUERYOBJECTIVEXTPROC getiv = nullptr;
  PFNGLGETQUERYOBJECTUI64VEXTPROC getui64 = nullptr;
  CtxQ cq[4];
  int ncq = 0;
  bool ok = false;               // alguna vez se pudo medir
  int active = -1;               // slot con una consulta abierta (no se pueden anidar)
  GLuint activeQ = 0;
  CtxQ *activeC = nullptr;
  std::mutex m;
  std::vector<float> ms[SLOTS];  // tiempos ya leídos (ms)
  std::vector<float> cpu;        // CPU de renderToCanvas (ms)
  float last[SLOTS] = {0, 0, 0, 0};
  int disjoint = 0;
  int dropped = 0;               // consultas que no se pudieron abrir (pool lleno o sin contexto)
};

inline State &st() {
  static State s;
  return s;
}

inline CtxQ *ensure() {
  auto &s = st();
  EGLContext c = eglGetCurrentContext();
  if (c == EGL_NO_CONTEXT) return nullptr;
  for (int i = 0; i < s.ncq; i++)
    if (s.cq[i].ctx == c) return s.cq[i].ok ? &s.cq[i] : nullptr;
  if (!s.procs) {
    s.procs = true;
    const char *ext = reinterpret_cast<const char *>(glGetString(GL_EXTENSIONS));
    if (ext && strstr(ext, "GL_EXT_disjoint_timer_query")) {
      s.gen = (PFNGLGENQUERIESEXTPROC)eglGetProcAddress("glGenQueriesEXT");
      s.begin = (PFNGLBEGINQUERYEXTPROC)eglGetProcAddress("glBeginQueryEXT");
      s.end = (PFNGLENDQUERYEXTPROC)eglGetProcAddress("glEndQueryEXT");
      s.getiv = (PFNGLGETQUERYOBJECTIVEXTPROC)eglGetProcAddress("glGetQueryObjectivEXT");
      s.getui64 = (PFNGLGETQUERYOBJECTUI64VEXTPROC)eglGetProcAddress("glGetQueryObjectui64vEXT");
      s.hasExt = s.gen && s.begin && s.end && s.getiv && s.getui64;
    }
  }
  if (s.ncq >= 4) return nullptr;
  CtxQ &q = s.cq[s.ncq++];
  q.ctx = c;
  q.ok = false;
  if (!s.hasExt) return nullptr;
  for (int k = 0; k < SLOTS; k++) {
    GLuint ids[POOL];
    s.gen(POOL, ids);
    for (int i = 0; i < POOL; i++) q.pool[k][i] = {ids[i], false};
  }
  q.ok = true;
  s.ok = true;
  return &q;
}

// lee las consultas de este contexto que ya terminaron (sin esperar)
inline void collect(CtxQ *q) {
  auto &s = st();
  if (!q) return;
  GLint dj = 0;
  glGetIntegerv(GL_GPU_DISJOINT_EXT, &dj);
  for (int k = 0; k < SLOTS; k++) {
    for (int i = 0; i < POOL; i++) {
      auto &p = q->pool[k][i];
      if (!p.used || (s.activeC == q && s.activeQ == p.q)) continue;
      GLint avail = 0;
      s.getiv(p.q, GL_QUERY_RESULT_AVAILABLE_EXT, &avail);
      if (!avail) continue;
      GLuint64 ns = 0;
      s.getui64(p.q, GL_QUERY_RESULT_EXT, &ns);
      p.used = false;
      if (dj) { s.disjoint++; continue; }
      // (una consulta que terminó en otro contexto o mal cerrada da un valor imposible: se descarta)
      if (ns > 10000000000ULL) { s.dropped++; continue; }
      float v = static_cast<float>(ns / 1.0e6);
      std::lock_guard<std::mutex> g(s.m);
      s.last[k] = v;
      if (s.ms[k].size() < KEEP) s.ms[k].push_back(v);
    }
  }
}

inline bool beginQ(int slot) {
  auto &s = st();
  CtxQ *q = ensure();
  if (!q || slot < 0 || slot >= SLOTS || s.active >= 0) { if (!q) s.dropped++; return false; }
  collect(q);
  for (int i = 0; i < POOL; i++) {
    auto &p = q->pool[slot][i];
    if (p.used) continue;
    p.used = true;
    s.begin(GL_TIME_ELAPSED_EXT, p.q);
    s.active = slot;
    s.activeQ = p.q;
    s.activeC = q;
    return true;
  }
  s.dropped++;
  return false;
}
inline void endQ() {
  auto &s = st();
  if (s.active < 0) return;
  // (solo en el contexto donde se abrió)
  if (eglGetCurrentContext() != s.activeC->ctx) return;
  s.end(GL_TIME_ELAPSED_EXT);
  s.active = -1;
  s.activeQ = 0;
  s.activeC = nullptr;
}
inline void addCpu(float v) {
  auto &s = st();
  std::lock_guard<std::mutex> g(s.m);
  if (s.cpu.size() < KEEP) s.cpu.push_back(v);
}
inline float lastMs(int slot) {
  auto &s = st();
  std::lock_guard<std::mutex> g(s.m);
  return slot >= 0 && slot < SLOTS ? s.last[slot] : 0;
}

struct Sum {
  int n = 0;
  float med = 0, p95 = 0, max = 0, mean = 0;
};
inline Sum summarize(std::vector<float> v) {
  Sum r;
  r.n = static_cast<int>(v.size());
  if (!r.n) return r;
  std::sort(v.begin(), v.end());
  double t = 0;
  for (float x : v) t += x;
  r.mean = static_cast<float>(t / r.n);
  r.med = v[r.n / 2];
  r.p95 = v[std::min(r.n - 1, static_cast<int>(0.95 * r.n))];
  r.max = v[r.n - 1];
  return r;
}
// (para JS) los resúmenes de cada slot y de la CPU; reset: empezar de cero
inline void stats(Sum out[SLOTS + 1], int &disjoint, int &dropped, bool &ok, bool reset) {
  auto &s = st();
  std::lock_guard<std::mutex> g(s.m);
  for (int k = 0; k < SLOTS; k++) out[k] = summarize(s.ms[k]);
  out[SLOTS] = summarize(s.cpu);
  disjoint = s.disjoint;
  dropped = s.dropped;
  ok = s.ok;
  if (reset) {
    for (int k = 0; k < SLOTS; k++) s.ms[k].clear();
    s.cpu.clear();
    s.disjoint = 0;
    s.dropped = 0;
  }
}

inline void traceBegin(const char *name) { ATrace_beginSection(name); }
inline void traceEnd() { ATrace_endSection(); }

} // namespace spike
} // namespace RNSkia
