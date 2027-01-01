// Spike Soulnet, decimoctava prueba: de quién es cada lugar del atlas (se incluye adentro de VkR).
//
// Una caja solo se puede dibujar cuando sus píxeles ya están en el atlas. Desde la decimocuarta prueba la app no pasaba
// `thread` en setLayout, y publicar una caja se aplicaba en el acto, desde el hilo de JS, mientras sus píxeles esperaban en la
// cola: por un cuadro se veía con los de otra (el parpadeo que vio el usuario). X_COLA publica por la misma cola que los píxeles,
// en orden. Esto lo comprueba en cada cuadro de una corrida, sin depender de grabar la pantalla: qué se copió último en cada
// lugar (recordUploads) contra lo que dicen las cajas de los posts que se dibujan.
struct Due18 { int x = 0, y = 0, w = 0, h = 0, own = -1; uint64_t cuadro = 0; };
using DueP18 = std::array<std::vector<Due18>, 64>;       // por mosaico de 256: lo que hay ahora, sin superponerse
std::vector<std::unique_ptr<DueP18>> due18_;             // por página
int duenoMal_ = 0, duenoPisa_ = 0, duenoLog_ = 0;        // en este cuadro: pedazos ajenos; copias encima de otra del mismo cuadro

void sueltaDueno18(int page) {
  if (page >= 0 && page < static_cast<int>(due18_.size())) due18_[static_cast<size_t>(page)].reset();
}
// una copia que se graba en este cuadro; devuelve si pisa a otra del mismo cuadro
bool anotaDueno18(int page, int x, int y, int w, int h, int own) {
  if (page < 0 || page > 65535) return false;
  if (page >= static_cast<int>(due18_.size())) due18_.resize(static_cast<size_t>(page) + 1);
  auto &P = due18_[static_cast<size_t>(page)];
  if (!P) P = std::make_unique<DueP18>();
  bool pisa = false;
  for (int my = std::max(0, y >> 8); my <= std::min(7, (y + h - 1) >> 8); my++)
    for (int mx = std::max(0, x >> 8); mx <= std::min(7, (x + w - 1) >> 8); mx++) {
      auto &L = (*P)[static_cast<size_t>(my * 8 + mx)];
      size_t n = 0;
      for (size_t k = 0; k < L.size(); k++) {
        const Due18 &d = L[k];
        const bool toca = d.x < x + w && x < d.x + d.w && d.y < y + h && y < d.y + d.h;
        if (toca && d.cuadro == fno) pisa = true;
        if (!toca) L[n++] = d;
      }
      L.resize(n);
      L.push_back({x, y, w, h, own, fno});
    }
  if (pisa) duenoPisa_++;
  return pisa;
}
// los pedazos de las cajas de un post que se dibuja: cada uno tiene que ser lo último que se copió en su lugar
void miraDueno18(int i, const Prog &P) {
  Engine &E = Engine::get();
  for (size_t k = 0; k < P.BX.size(); k++) {
    const BoxG *B = P.BX[k].get();
    if (!B) continue;
    for (size_t j = 0; j < B->sub18.size(); j++) {
      const auto &u = B->sub18[j];
      const DueP18 *G = u.page >= 0 && u.page < static_cast<int>(due18_.size()) ? due18_[static_cast<size_t>(u.page)].get() : nullptr;
      bool ok = G != nullptr;
      int otro = -1;
      for (int my = u.y >> 8; ok && my <= (u.y + u.h - 1) >> 8; my++)
        for (int mx = u.x >> 8; ok && mx <= (u.x + u.w - 1) >> 8; mx++) {
          bool hay = false;
          for (const Due18 &d : (*G)[static_cast<size_t>((my & 7) * 8 + (mx & 7))]) {
            if (d.x == u.x && d.y == u.y && d.own == B->id18) { hay = true; break; }
            if (d.x < u.x + u.w && u.x < d.x + d.w && d.y < u.y + u.h && u.y < d.y + d.h) otro = d.own;
          }
          ok = hay;
        }
      if (ok) continue;
      duenoMal_++;
      if (duenoLog_ >= 12) continue;
      duenoLog_++;
      // (los primeros, con todo: si lo suyo todavía está en la cola, es el orden de la publicación)
      int cola = -1;
      size_t nq = 0;
      {
        std::lock_guard<std::mutex> q(E.qmu);
        nq = E.queue.size();
        for (size_t z = 0; z < nq; z++) {
          const Cmd &c = E.queue[z];
          if (c.t == C_UP && c.own18 == B->id18 && c.x == u.x && c.y == u.y && c.id == u.page) { cola = static_cast<int>(z); break; }
        }
      }
      char b[320];
      std::snprintf(b, sizeof b, "SNRUN {\"ev\":\"info\",\"what\":\"dueno\",\"cuadro\":%d,\"post\":%d,\"gen\":%d,\"caja\":%d,\"q\":%d,\"pedazo\":%d,\"de\":%d,\"parte\":%d,\"otro\":%d,\"otroParte\":%d,\"pag\":%d,\"x\":%d,\"y\":%d,\"enCola\":%d,\"cola\":%d}",
                    E.frameLogN, i, P.gen, static_cast<int>(k), k < P.q.size() ? P.q[k] : -1, static_cast<int>(j), static_cast<int>(B->sub18.size()), B->id18 >> 12, otro < 0 ? -1 : otro & 4095, otro < 0 ? -1 : otro >> 12,
                    u.page, u.x, u.y, cola, static_cast<int>(nq));
      logLine(b);
    }
  }
}
