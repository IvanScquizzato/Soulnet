// Decimoctava prueba: en qué núcleos corre cada hilo. Un celular tiene núcleos grandes y chicos, y el reparto lo hace Android.
// Mientras se arman posts, los hilos de armado ocupan los grandes y el de render, que solo trabaja 2 o 3 ms por cuadro, termina
// en uno chico, donde el mismo trabajo tarda más del triple. Entonces se pierde el cuadro aunque la GPU haya llegado a tiempo.
//
// grande(): el hilo que la llama corre solo en los núcleos grandes y con más prioridad que los demás de la app (la misma que
// Android le da al hilo principal). cede(): el hilo que la llama deja pasar al de render. Se pueden sacar (false).
#pragma once
#include <sched.h>
#include <sys/resource.h>
#include <unistd.h>
#include <algorithm>
#include <cstdint>
#include <cstdio>

namespace snhilos {
// los núcleos grandes, un bit cada uno: los que tienen al menos el 60 % de la capacidad del más grande. 0: son todos iguales, o
// el celular no lo dice
inline uint32_t grandes() {
  static const uint32_t m = [] {
    const int n = std::min(32, static_cast<int>(sysconf(_SC_NPROCESSORS_CONF)));
    for (const char *que : {"cpu_capacity", "cpufreq/cpuinfo_max_freq"}) {
      long v[32] = {}, mx = 0;
      bool ok = n > 0;
      for (int c = 0; c < n && ok; c++) {
        char p[96];
        std::snprintf(p, sizeof p, "/sys/devices/system/cpu/cpu%d/%s", c, que);
        FILE *f = std::fopen(p, "r");
        if (!f) { ok = false; break; }
        if (std::fscanf(f, "%ld", &v[c]) != 1) ok = false;
        std::fclose(f);
        mx = std::max(mx, v[c]);
      }
      if (!ok || mx <= 0) continue;
      uint32_t r = 0;
      const double corte = que[3] == '_' ? 0.6 : 0.95;  // (la frecuencia sola no alcanza para comparar: solo los de la más alta)
      for (int c = 0; c < n; c++) if (v[c] >= corte * mx) r |= 1u << c;
      if (r && r != (n >= 32 ? ~0u : (1u << n) - 1)) return r;
    }
    return 0u;
  }();
  return m;
}
struct Hilo { int st = 0, nice0 = 0; cpu_set_t set0; bool leido = false; };  // (st: 0 como estaba; 1 grande; 2 cede)
inline Hilo &este() { static thread_local Hilo h; return h; }
inline void pone(int st) {
  Hilo &h = este();
  if (h.st == st) return;
  if (!h.leido) {
    h.leido = true;
    h.nice0 = getpriority(PRIO_PROCESS, 0);
    CPU_ZERO(&h.set0);
    if (sched_getaffinity(0, sizeof h.set0, &h.set0) != 0) for (int c = 0; c < 32; c++) CPU_SET(c, &h.set0);
  }
  h.st = st;
  cpu_set_t s = h.set0;
  const uint32_t g = grandes();
  if (st == 1 && g) {
    CPU_ZERO(&s);
    for (int c = 0; c < 32; c++) if ((g >> c) & 1u) CPU_SET(c, &s);
  }
  // (si el sistema no deja, queda como estaba)
  sched_setaffinity(0, sizeof s, &s);
  setpriority(PRIO_PROCESS, 0, st == 1 ? -10 : st == 2 ? 4 : h.nice0);
}
inline void grande(bool si) { pone(si ? 1 : 0); }
inline void cede(bool si) { pone(si ? 2 : 0); }
}  // namespace snhilos
