// ("Los cuadros que quedan al deslizar rápido" en docs/tecnologia.md) Las dos decisiones que dependen de cómo se desliza, sin
// nada del renderer, para probarlas en la PC (tools/t19/desliza_test.cpp):
//   vlmov: las capas cada dos cuadros (vlhalf) solo al deslizar rápido. Se enciende al pasar de V_RAPIDO y se apaga cuando la
//   feed lleva QUIETO sin moverse (al frenar sigue encendida: cambiarla en movimiento se notaría más).
//   demlanz: un período más de margen, solo en los lanzamientos (sin el dedo en la pantalla).
#pragma once
#include <cmath>
#include <cstdint>

namespace sndesl {

struct Desliza {
  static constexpr double V_RAPIDO = 1500;  // dp/s
  static constexpr double QUIETO = 0.5e9;   // ns
  static constexpr double VENTANA = 30e6;   // ns: con un cuadro solo, uno repetido o salteado cambia la velocidad al doble
  static constexpr double SALTO = 1500;     // dp en un cuadro: scrollTo, no un deslizamiento
  static constexpr int N = 16;
  double ns_[N] = {}, y_[N] = {};
  int n = 0;
  double v = 0, nsMueve = 0;
  bool rapido = false, hay = false;

  // en cada cuadro, con su hora y la posición con la que se dibuja
  void paso(double ns, double y) {
    if (!hay) { hay = true; nsMueve = ns; }
    else {
      const int u = (n - 1) % N;
      if (ns <= ns_[u]) return;
      const double d = std::fabs(y - y_[u]);
      if (d >= 0.01) nsMueve = ns;
      if (d > SALTO) n = 0;
    }
    ns_[n % N] = ns; y_[n % N] = y;
    n++;
    v = 0;
    for (int k = 2; k <= n && k <= N; k++) {
      const int a = (n - k) % N;
      if (ns - ns_[a] < VENTANA) continue;
      v = std::fabs(y - y_[a]) / (ns - ns_[a]) * 1e9;
      break;
    }
    if (v > V_RAPIDO) rapido = true;
    else if (quieto(ns)) rapido = false;
  }
  bool quieto(double ns) const { return !hay || ns - nsMueve >= QUIETO; }
};

// el ritmo del scroll: latT, la demora pedida; latHi, cuántos cuadros seguidos se mostraron un período tarde
struct Ritmo { double &latT; int &latHi, &desde, &saltos; };
struct DemLanz {
  int n = 0, sube = 0, baja = 0;  // (n: 1, con el período de más)
  // ¿se saltea este cuadro? (al empezarlo). corta: volvió a la demora corta (lo que ya se había entregado no cuenta como tarde)
  bool paso(double per, bool dedo, bool quieto, Ritmo R, bool &corta) {
    corta = false;
    if (n && (dedo || quieto)) {
      R.latT -= per;
      n = 0; baja++;
      R.latHi = 0; R.desde = 0;
      corta = true;
      return true;
    }
    if (R.latHi < 4) return false;
    if (!n && !dedo && !quieto && R.latT > 0) {
      R.latT += per;
      n = 1; sube++;
      R.latHi = 0; R.desde = 0;
      return false;
    }
    // (con el dedo o con el margen ya puesto, como siempre: se saltea uno para volver)
    if (R.desde > 20) { R.latHi = 0; R.desde = 0; R.saltos++; return true; }
    return false;
  }
};

}  // namespace sndesl
