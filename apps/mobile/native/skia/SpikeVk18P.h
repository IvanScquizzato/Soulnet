// (decimoctava prueba) El camino de un cuadro hasta la pantalla. A 120 Hz un cuadro llega tarde cuando la CPU hasta enviarlo y
// la GPU suman más de unos 9,5 ms (tools/t18/plazo.py). Acá, lo que se puede encimar o sacar de ese camino, sin cambiar lo que
// se dibuja. Va adentro de VkR (la incluye SpikeVk18.h).
//   X_PARTE: el cuadro va en dos envíos. El primero lleva lo desenfocado a baja resolución y las capas, apenas están sus
//   vértices; mientras la GPU los pinta, la CPU arma la pasada principal, que va en el segundo.
//   X_LUEGO: lo que llegó para los próximos cuadros (programas y cajas) se procesa después de presentar y queda copiado en la
//   memoria de subida; la copia al atlas la graba el cuadro que sigue, al empezar. También se leen ahí los tiempos de la GPU.
//   (Al principio esa copia iba en un envío propio, X_LAPARTE: a veces el cuadro siguiente leía el atlas antes de que
//   estuviera, y una caja recién publicada se veía un cuadro con pedazos de otros posts.)
//   X_DEMORA: cuando los cuadros quedan un período más tarde, la demora pedida sube un período y se queda. Lo de siempre
//   (saltear un cuadro para volver a la más corta) es un tirón más; se vuelve con la feed quieta.
VkCommandBuffer cbAntes_ = VK_NULL_HANDLE;  // (X_JUNTO: el primero, sin mandar)
VkCommandBuffer cmd2_[2] = {}, cmdU_[2] = {}, cbFin_ = VK_NULL_HANDLE;  // (cbFin_: el que hay que terminar y enviar después de record)
VkQueryPool qpU_ = VK_NULL_HANDLE;
bool partir18_ = false, parte18_ = false, tsParte_[2] = {false, false};
double msResto_ = 0, msEnvA_ = 0;
void initP18() {
  VkCommandBufferAllocateInfo ca{VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO};
  ca.commandPool = D.pool;
  ca.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
  ca.commandBufferCount = 2;
  VKC(vkAllocateCommandBuffers(D.d, &ca, cmd2_));
  VKC(vkAllocateCommandBuffers(D.d, &ca, cmdU_));
  VkQueryPoolCreateInfo qi{VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO};
  qi.queryType = VK_QUERY_TYPE_TIMESTAMP;
  qi.queryCount = 4;
  VKC(vkCreateQueryPool(D.d, &qi, nullptr, &qpU_));
}
void abre18(VkCommandBuffer c) {
  vkResetCommandBuffer(c, 0);
  VkCommandBufferBeginInfo bi{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO};
  bi.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
  vkBeginCommandBuffer(c, &bi);
}
// (sin semáforos ni fence: el fence del próximo envío de la misma cola también cubre a este)
void manda18(VkCommandBuffer c) {
  vkEndCommandBuffer(c);
  VkSubmitInfo si{VK_STRUCTURE_TYPE_SUBMIT_INFO};
  si.commandBufferCount = 1;
  si.pCommandBuffers = &c;
  VKC(vkQueueSubmit(D.q, 1, &si, VK_NULL_HANDLE));
}

// ---------- X_PARTE ----------
// ¿vale la pena y se puede? (al empezar buildItems, con los tramos ya armados)
bool sirveP18() const {
  if (!partir18_ || !x18(X_PARTE) || x18(X_SUELTO | X_SUB) || Engine::get().cfg.vkDbg & (32 | 268435456)) return false;
  bool algo = !lowRuns.empty();
  for (const auto &r : preRounds) algo = algo || !r.empty();
  if (!algo) return false;
  for (const FC &f : fondoCmds) if (f.t != 0) return false;
  for (const Seg &sg : mainSegs) if (sg.t != 0) return false;
  return true;
}
// lo de la pasada principal, con lo demás ya en la GPU
void resto18(int s) {
  Engine &E = Engine::get();
  const auto t0 = Clock::now();
  segItems(mainSegs, s, mainItems);
  recMs += msSince(t0);
  if (E.cfg.vfondoc) cutFondo();
  drawPlates();
  E.cnt.nodes = fc_.nodes;
  if (dv.size() > CAP_DV / 2) dv.resize(CAP_DV / 2);
  dvN = static_cast<uint32_t>(dv.size());
  cpuv_ = false;
  arma18(s, 2);
  // (no se pudo: la pasada principal va como siempre, desde la tarjeta de la GPU)
  if (!cpuv_) { devuelve18(s); viejo18(s); }
  msResto_ = msSince(t0);
}
// (en record, antes de la pasada principal) manda lo grabado y sigue en otro
VkCommandBuffer sigue18(VkCommandBuffer c, int s) {
  const auto t0 = Clock::now();
  if (x18(X_JUNTO)) { vkEndCommandBuffer(c); cbAntes_ = c; } else manda18(c);
  msEnvA_ = msSince(t0);
  rg18r_.msA = msSince(rg18r_.t0);
  resto18(s);
  VkCommandBuffer b = cmd2_[s];
  abre18(b);
  vkCmdWriteTimestamp(b, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, qpool, static_cast<uint32_t>(s) * 8 + 7);
  tsParte_[s] = true;
  cbFin_ = b;
  return b;
}
// los tiempos de un cuadro (q[0] a q[6]), sin el hueco entre los dos envíos
VkResult tiempos18(int s, uint64_t *q, VkQueryResultFlags f) {
  const bool p = tsParte_[s];
  const VkResult r = vkGetQueryPoolResults(D.d, qpool, static_cast<uint32_t>(s) * 8, p ? 8 : 7, 8 * sizeof(uint64_t), q, 8, f);
  if (r == VK_SUCCESS && p && q[7] > q[5]) q[6] -= q[7] - q[5];
  return r;
}

// ---------- X_LUEGO ----------
bool hechoL_[2] = {false, false}, uNueva_[2] = {false, false}, uVieja_[2] = {false, false};
double upL_[2] = {0, 0}, gU_[2] = {0, 0}, msLuego_ = 0;
// (la subida de cada mitad: la que ya fue con un cuadro cuyos tiempos faltan leer, y la que va con el próximo)
void leeU18(int o) {
  if (!uVieja_[o]) return;
  uint64_t q[2] = {};
  uVieja_[o] = false;
  if (vkGetQueryPoolResults(D.d, qpU_, static_cast<uint32_t>(o) * 2, 2, sizeof q, q, 8, VK_QUERY_RESULT_64_BIT) == VK_SUCCESS && q[1] > q[0]) gU_[o] = static_cast<double>(q[1] - q[0]) * D.tsPeriod / 1e6;
}
// (al empezar el cuadro, con los tiempos de su mitad ya leídos)
void pasaU18(int s) {
  uVieja_[s] = uNueva_[s];
  uNueva_[s] = false;
  gU_[s] = 0;
}
// (al final de frame(), con fno ya en el próximo cuadro)
void luego18() {
  msLuego_ = 0;
  if (!x18(X_LUEGO) || !sw.sc) return;
  const auto t0 = Clock::now();
  const int o = static_cast<int>(fno & 1);
  if (D.dispTiming) readPresents();
  if (hechoL_[o] || vkGetFenceStatus(D.d, fence[o]) != VK_SUCCESS) return;
  readTimestamps(o);
  Engine &E = Engine::get();
  {
    std::lock_guard<std::mutex> q(E.qmu);
    std::lock_guard<std::mutex> j(jmu);
    if (E.queue.empty() && jobs.empty()) {
      ups.clear();
      curSlot = o;
      upL_[o] = 0;
      hechoL_[o] = true;
      return;
    }
  }
  traceBegin("sn.luego");
  std::lock_guard<std::mutex> g(E.mu);
  leeU18(o);
  stageUsed[o] = 0;
  ups.clear();
  curSlot = o;
  upL_[o] = E.processQueue(E.cfg.ubMs);
  takeJobs(o);
  hechoL_[o] = true;
  if (x18(X_LAPARTE) && (!ups.empty() || !newLayers.empty() || !grown.empty())) {
    VkCommandBuffer c = cmdU_[o];
    abre18(c);
    vkCmdResetQueryPool(c, qpU_, static_cast<uint32_t>(o) * 2, 2);
    vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, qpU_, static_cast<uint32_t>(o) * 2);
    recordUploads(c);
    vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qpU_, static_cast<uint32_t>(o) * 2 + 1);
    manda18(c);
    uNueva_[o] = true;
  }
  traceEnd();
  msLuego_ = msSince(t0);
}

// lo que quedó preparado para el próximo cuadro, ahora mismo y en un envío propio: antes de una foto o del banco, que empiezan
// de nuevo la memoria de subida
void suelta18() {
  const int s = static_cast<int>(fno & 1);
  if (!hechoL_[s]) return;
  hechoL_[s] = false;
  if (ups.empty() && newLayers.empty() && grown.empty()) return;
  VkCommandBuffer c = cmdU_[s];
  abre18(c);
  recordUploads(c);
  manda18(c);
  vkQueueWaitIdle(D.q);
}

// ---------- X_DEMORA ----------
int demN_ = 0, quieto_ = 0, demSube_ = 0, demBaja_ = 0;
sndesl::Desliza des_;
sndesl::DemLanz demL_;
uint32_t latDesde_ = 0;
double yQuieto_ = -1e18;
// ¿se saltea este cuadro? (al empezar frame(), con el scroll parejo)
bool demora18() {
  Engine &E = Engine::get();
  const double per = E.paceNs.load();
  if (E.cfg.demlanz && !x18(X_DEMORA)) {
    // (la quietud, por la hora del último cuadro)
    const double ya = static_cast<double>(lastNs) + per;
    bool corta = false;
    const bool salta = demL_.paso(per, E.dedo.load(), des_.quieto(ya), {latT, latHi, sinceSkip, paceSkips}, corta);
    if (corta) latDesde_ = presId;
    return salta;
  }
  if (demL_.n) { if (latT > 0) latT -= per; demL_.n = 0; }
  if (!x18(X_DEMORA)) {
    if (demN_ && latT > 0) latT -= demN_ * per;
    demN_ = 0;
    if (latHi >= 4 && sinceSkip > 20) { latHi = 0; sinceSkip = 0; paceSkips++; return true; }
    return false;
  }
  if (latHi >= 4 && latT > 0) {
    latHi = 0;
    if (demN_ == 0) { latT += per; demN_ = 1; demSube_++; sinceSkip = 0; return false; }
    if (sinceSkip > 20) { sinceSkip = 0; paceSkips++; return true; }
    return false;
  }
  // (medio segundo sin moverse: se vuelve a la demora corta, y el cuadro que se saltea no se nota)
  if (demN_ && quieto_ > 0.5e9 / per && sinceSkip > 20) { latT -= per; demN_ = 0; latHi = 0; sinceSkip = 0; demBaja_++; return true; }
  return false;
}
void mueve18(double y) {
  quieto_ = std::fabs(y - yQuieto_) < 0.01 ? quieto_ + 1 : 0;
  yQuieto_ = y;
}

// ---------- los contadores del registro por cuadro ----------
// cuánto esperó este hilo por un núcleo (ms, acumulado): /proc/thread-self/schedstat
static double esperaCpu18() {
  static thread_local int fd = -2;
  if (fd == -2) fd = ::open("/proc/thread-self/schedstat", O_RDONLY | O_CLOEXEC);
  if (fd < 0) return 0;
  char b[96];
  const ssize_t n = ::pread(fd, b, sizeof b - 1, 0);
  if (n <= 0) return 0;
  b[n] = 0;
  unsigned long long a = 0, w = 0;
  return std::sscanf(b, "%llu %llu", &a, &w) == 2 ? static_cast<double>(w) / 1e6 : 0;
}
struct Reg18 {
  Clock::time_point t0;
  double ini = 0, w[4] = {}, msGeo = 0, msA = 0;
  long vol = 0, inv = 0;
  int geos = 0;
  bool on = false;
} rg18r_;
