// vlmov y demlanz (native/skia/SpikeDesliza.h), en la PC:
//   <clang++ del NDK o g++> -std=c++17 -I native/skia tools/t19/desliza_test.cpp -o desliza_test && ./desliza_test
#include <cstdio>
#include "SpikeDesliza.h"
using namespace sndesl;
static int mal = 0, n = 0;
#define OK(c) do { n++; if (!(c)) { mal++; std::printf("FALLA %d: %s\n", __LINE__, #c); } } while (0)
static const double P = 1e9 / 120;
struct Mano {  // una feed que se mueve a v dp/s, en píxeles enteros como el scroll (dpr 2,5)
  Desliza d; double ns = 5e12, y = 3000;
  void va(double v, double s) { for (int k = 0; k < std::lround(s * 120); k++) { ns += P; y += v / 120; d.paso(ns, std::round(y * 2.5) / 2.5); } }
};
int main() {
  { Mano m; m.va(0, 1); OK(!m.d.rapido); OK(m.d.quieto(m.ns));
    m.va(1400, 2); OK(!m.d.rapido); OK(!m.d.quieto(m.ns));      // por debajo de la velocidad, nunca
    m.va(1600, 0.1); OK(m.d.rapido);
    m.va(200, 3); OK(m.d.rapido);                                // al frenar sigue
    m.va(0, 0.45); OK(m.d.rapido); OK(!m.d.quieto(m.ns));
    m.va(0, 0.1); OK(!m.d.rapido); OK(m.d.quieto(m.ns));
    m.va(300, 1); OK(!m.d.rapido);
    m.va(-3000, 0.1); OK(m.d.rapido); }                          // también hacia arriba
  { Mano m; m.va(1000, 1);                                       // un cuadro salteado o uno repetido, a 1000 dp/s
    m.ns += P; m.y += 1000. / 120; m.va(1000, 0.2); OK(!m.d.rapido);
    m.ns += P; m.d.paso(m.ns, m.y); m.y += 1000. / 120; m.va(1000, 0.2); OK(!m.d.rapido); }
  { Mano m; m.va(0, 1); m.y += 9000; m.va(0, 0.1); OK(!m.d.rapido); OK(!m.d.quieto(m.ns)); }  // scrollTo
  { Mano m; m.va(2000, 0.5); const double v = m.d.v; m.d.paso(m.ns, 0); OK(m.d.v == v); }       // la misma hora otra vez
  {
    double latT = 20e6; int hi = 0, desde = 100, saltos = 0; bool corta = false; DemLanz D; Ritmo R{latT, hi, desde, saltos};
    auto paso = [&](bool dedo, bool quieto) { desde++; return D.paso(P, dedo, quieto, R, corta); };
    OK(!paso(false, false)); hi = 3; OK(!paso(false, false)); OK(latT == 20e6);
    hi = 4; OK(paso(true, false)); OK(D.n == 0 && saltos == 1 && latT == 20e6);     // con el dedo, como siempre: saltea
    desde = 0; hi = 5; OK(!paso(true, false)); OK(hi == 5);                          // (no dos seguidos)
    desde = 100; hi = 4; OK(!paso(false, false)); OK(D.n == 1 && latT == 20e6 + P);  // en un lanzamiento, el margen
    desde = 100; hi = 4; OK(paso(false, false)); OK(D.n == 1 && saltos == 2);        // como mucho un período
    OK(!paso(false, false)); OK(D.n == 1);
    OK(paso(true, false)); OK(corta && D.n == 0 && std::fabs(latT - 20e6) < 1);      // al tocar, enseguida
    OK(!paso(true, false)); OK(!corta);
    desde = 100; hi = 4; paso(false, false); OK(D.n == 1); OK(paso(false, true)); OK(corta && D.n == 0 && std::fabs(latT - 20e6) < 1);  // y al quedar quieta
    desde = 100; hi = 4; OK(paso(false, true)); OK(D.n == 0);                        // quieta no se pone el margen
    OK(D.sube == 2 && D.baja == 2);
  }
  std::printf("%d comprobaciones, %d fallas\n", n, mal);
  return mal != 0;
}
