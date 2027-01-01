// (decimoséptima prueba, "El tiempo de más al deslizar y la transformación por pasos" en docs/tecnologia.md)
// Va adentro de VkR (SpikeVk.h).
//
// vpasos: una figura desenfocada que cambia de forma entre dos posts no se desenfoca en cada cuadro. Unos pasos de su
// transformación (N, de t = 0 a t = 1, sin que ningún punto se mueva más que un desvío entre dos pasos) se desenfocan antes
// de que empiece y quedan guardados; el shader mezcla los dos más cercanos (S_MIX). Se guarda solo la forma: el color, la
// posición y las animaciones se aplican al dibujar. La textura (2048 × 2048) se reparte en 4 franjas, una por par de posts;
// se arman los del par que se ve, el que sigue y el siguiente, de a una figura por cuadro como mucho y con un tope de celdas
// por cuadro. Una figura cuyos pasos no están se desenfoca en vivo, como siempre.
//
// vquieto: las máscaras desenfocadas en vivo quedan en su textura mientras el par de posts y el avance de la transformación
// no cambian; una forma que ya está ahí (se busca por su contenido) no se vuelve a desenfocar.

struct Target;  // (está más abajo, en SpikeVk.h)
static uint64_t hash17(const void *p, size_t n, uint64_t h) {
  const uint8_t *b = static_cast<const uint8_t *>(p);
  h ^= n * 0x9E3779B97F4A7C15ull;
  while (n) {
    uint64_t v = 0;
    const size_t k = std::min<size_t>(8, n);
    std::memcpy(&v, b, k);
    h = (h ^ v) * 0xff51afd7ed558ccdull;
    h ^= h >> 32;
    b += k;
    n -= k;
  }
  return h;
}

// ---------- vquieto ----------
std::unordered_map<uint64_t, std::pair<int, int>> liveC_;  // (la forma en su grilla -> dónde está su máscara)
bool liveLoad_ = false;  // (al empezar el cuadro había máscaras guardadas: la textura se carga)
bool liveOver_ = false;  // (una máscara no entró en la textura)
bool snapSame_ = false;  // (en la captura, lo que no cambió tampoco se rehace)
double liveK_[3] = {-1, -1, -1};
int opt17_ = -1;
std::string extra17_;
std::vector<SkIRect> figs17_, figsWarm_;  // (la verificación: dónde está cada figura que se transforma, en px)
void liveReset() {
  liveC_.clear();
  liveX = liveY = liveRowH = 0;
}
void keep17(const FondoAt &f) {
  Engine &E = Engine::get();
  const double k[3] = {static_cast<double>(f.i), static_cast<double>(f.j), f.t};
  if (!E.cfg.vquieto || std::memcmp(k, liveK_, sizeof k)) liveReset();
  std::memcpy(liveK_, k, sizeof k);
  liveLoad_ = !liveC_.empty();
}

// ---------- vpasos ----------
static constexpr int BANDS = 4, BAND_H = 2048 / BANDS;
static constexpr int STEP_CELLS = 20000;  // (cuántas celdas se arman por cuadro como mucho; al menos un paso)
struct StepF {
  std::vector<StepE::S> s;  // (con su lugar en la textura)
  std::vector<uint8_t> put;
  int N = 0, made = 0;
  bool ready = false, no = false;  // (no: no tiene pasos: una punta nítida, muy grande o no entra en su franja)
};
struct Band {
  int i = -1, j = -1;
  uint64_t gi = 0, gj = 0, use = 0;
  int x = 0, y = 0, rowH = 0;
  bool done = false;
  std::unordered_map<uint64_t, StepF> m;
};
Band bands_[BANDS];
std::vector<std::pair<int, uint64_t>> stepsNow_;  // (las figuras con pasos en este cuadro)
bool stepsNew_ = false;  // (una figura quedó lista: lo del Fondo se rehace)
int planDir_ = 1, stepsNo_ = 0;
double planY_ = -1;

void reset17() {
  for (auto &b : bands_) b = Band();
  liveReset();
  liveLoad_ = false;
  stepsNow_.clear();
  stepsNew_ = false;
}
void begin17() {
  Engine &E = Engine::get();
  const int o = (E.cfg.vpasos ? 1 : 0) | (E.cfg.vquieto ? 2 : 0);
  if (o != opt17_) { opt17_ = o; reset17(); chunks.clear(); }
  if (!E.cfg.vquieto) { liveX = liveY = liveRowH = 0; liveLoad_ = false; }
  stepsNow_.clear();
  figs17_.clear();
}
static uint64_t stepKey(const FEl &a, const FEl &b, double RW, double RH) {
  const double g[8] = {a.w, a.h, a.soft, b.w, b.h, b.soft, RW, RH};
  uint64_t h = hash17(g, sizeof g, 0x9d17);
  h = hash17(a.pts.data(), a.pts.size() * sizeof(SkPoint), h);
  return a.shape == b.shape ? h : hash17(b.pts.data(), b.pts.size() * sizeof(SkPoint), h);
}
const StepF *stepsFor(const MEl &f, double RW, double RH) {
  for (auto &b : bands_) {
    if (b.i != f.pa->i || b.j != f.pb->i) continue;
    auto it = b.m.find(stepKey(*f.a, *f.b, RW, RH));
    return it != b.m.end() && it->second.ready ? &it->second : nullptr;
  }
  return nullptr;
}
// los pasos de una figura que se transforma de a en b: cuántos, sus medidas y su lugar en la franja
void stepsOf(Band &B, int bi, StepF &F, const FEl &a, const FEl &b, double RW, double RH) {
  F.no = true;
  if (a.pts.empty() || a.pts.size() != b.pts.size() || a.soft <= 0.001 || b.soft <= 0.001) return;
  const std::vector<SkPoint> &pb = a.shape == b.shape ? a.pts : b.pts;
  double mv = 0;
  const double sg = std::min(a.soft, b.soft) * (RW + RH) / 8;
  for (size_t k = 0; k < a.pts.size(); k++) {
    const double dx = ((pb[k].fX - 0.5) * (b.w + b.soft) - (a.pts[k].fX - 0.5) * (a.w + a.soft)) * RW;
    const double dy = ((pb[k].fY - 0.5) * (b.h + b.soft) - (a.pts[k].fY - 0.5) * (a.h + a.soft)) * RH;
    mv = std::max(mv, std::sqrt(dx * dx + dy * dy));
  }
  F.N = std::max(2, std::min(24, static_cast<int>(std::ceil(mv / std::max(1.0, sg))) + 1));
  const int X = B.x, Y = B.y, R = B.rowH;
  for (int k = 0; k < F.N; k++) {
    const double tt = static_cast<double>(k) / (F.N - 1);
    const double w = lerp(a.w, b.w, tt), h = lerp(a.h, b.h, tt), soft = lerp(a.soft, b.soft, tt);
    const double blur = soft * (RW + RH) / 8;
    StepE::S st;
    st.bw = (w + soft) * RW; st.bh = (h + soft) * RH; st.r = 4 * blur; st.q = blur / 2.5;
    st.GW = static_cast<int>(std::ceil((st.bw + 2 * st.r) / st.q));
    st.GH = static_cast<int>(std::ceil((st.bh + 2 * st.r) / st.q));
    int x = 0, y = 0;
    if (st.GW * st.GH > 60000 || st.GW > 2048 || !place(B.x, B.y, B.rowH, st.GW, st.GH, 2048, BAND_H - 2, x, y)) {
      B.x = X; B.y = Y; B.rowH = R;
      F.s.clear();
      return;
    }
    st.x = x; st.y = y + bi * BAND_H;
    {
      // (X_FMARGEN) hasta dónde llega la máscara, para la malla de softEl
      std::vector<PF18> p;
      for (size_t z = 0; z < a.pts.size(); z++) p.push_back({(lerp(a.pts[z].fX, pb[z].fX, tt) * st.bw + st.r) / st.q, (lerp(a.pts[z].fY, pb[z].fY, tt) * st.bh + st.r) / st.q});
      apoyo18(p, (st.bw + 2 * st.r) / st.q, (st.bh + 2 * st.r) / st.q, st.ap);
    }
    F.s.push_back(st);
  }
  F.no = false;
}
// los pasos que le faltan a F, hasta el tope de celdas del cuadro
void stepsPut(int bi, uint64_t key, StepF &F, const FEl &a, const FEl &b, int &celdas) {
  const std::vector<SkPoint> &pb = a.shape == b.shape ? a.pts : b.pts;
  const int tope = x18(X_FJUNTA) ? 60000 : STEP_CELLS;
  int cells = x18(X_FJUNTA) ? celdas : 0;
  while (F.made < F.N) {
    const StepE::S &st = F.s[F.made];
    if (cells && cells + st.GW * st.GH > tope) break;
    int tx, ty;
    if (!place(tmpX, tmpY, tmpRowH, st.GW, st.GH, LIVE_W, LIVE_H, tx, ty)) break;
    cells += st.GW * st.GH;
    const double tt = static_cast<double>(F.made) / (F.N - 1);
    LiveItem li;
    li.tx = tx; li.ty = ty; li.GW = st.GW; li.GH = st.GH; li.dx = st.x; li.dy = st.y; li.steps = true;
    for (size_t q = 0; q < a.pts.size(); q++)
      li.poly.push_back({static_cast<float>(tx + (lerp(a.pts[q].fX, pb[q].fX, tt) * st.bw + st.r) / st.q), static_cast<float>(ty + (lerp(a.pts[q].fY, pb[q].fY, tt) * st.bh + st.r) / st.q)});
    lives.push_back(std::move(li));
    F.made++;
  }
  celdas = cells;
  stepsNow_.push_back({bi, key});
}
bool planLeft_ = false;  // (al par que se ve le faltan pasos)
void stepsPlan(const FondoAt &f, double y) {
  Engine &E = Engine::get();
  const auto t0 = Clock::now();
  const int n = static_cast<int>(E.rs.size() / 2);
  if (planY_ >= 0 && y != planY_) planDir_ = y > planY_ ? 1 : -1;
  planY_ = y;
  // el par que se ve (si se está transformando) y los dos que siguen en el sentido del scroll; si no, el de atrás
  int c[4], nc = 0;
  auto add = [&](int i) {
    if (i < 0 || i + 1 >= n || nc >= 3) return;
    for (int k = 0; k < nc; k++) if (c[k] == i) return;
    c[nc++] = i;
  };
  if (f.j >= 0) {
    add(f.i);
    add(f.i + planDir_); add(f.i + 2 * planDir_); add(f.i - planDir_);
  } else {
    const int a = planDir_ > 0 ? f.i : f.i - 1;
    add(a); add(a + planDir_); add(a - planDir_);
  }
  planLeft_ = false;
  bool worked = false;
  int celdas = 0;
  for (int q = 0; q < nc && !worked; q++) {
    Prog *A = E.find(c[q]), *B = E.find(c[q] + 1);
    int bi = -1;
    for (int k = 0; k < BANDS; k++) if (bands_[k].i == c[q]) bi = k;
    if (!A || !B) { if (bi >= 0) bands_[bi].use = fno; if (q == 0) planLeft_ = true; continue; }
    if (bi < 0) {
      // (la franja usada hace más tiempo, que no sea de un par de los que hacen falta)
      for (int k = 0; k < BANDS; k++) {
        bool need = false;
        for (int z = 0; z < nc; z++) if (bands_[k].i >= 0 && bands_[k].i == c[z]) need = true;
        if (!need && (bi < 0 || bands_[k].use < bands_[bi].use)) bi = k;
      }
      if (bi < 0) continue;
      bands_[bi] = Band();
      bands_[bi].i = c[q]; bands_[bi].j = c[q] + 1;
    }
    Band &S = bands_[bi];
    S.use = fno;
    const uint64_t gi = static_cast<uint64_t>(A->gen), gj = static_cast<uint64_t>(B->gen);
    if (S.done && (S.gi != gi || S.gj != gj)) S.done = false;
    if (S.done) continue;
    S.gi = gi; S.gj = gj;
    const size_t m = std::min(A->fondo.size(), B->fondo.size());
    bool hizo = false;
    for (size_t k = 0; k < m && !worked; k++) {
      const FEl &a = A->fondo[k], &b = B->fondo[k];
      if (a.k != K_FIG || !Engine::compatible(a, b)) continue;
      if (a.w == b.w && a.h == b.h && a.soft == b.soft && a.shape == b.shape) continue;  // (no cambia de forma: su caja)
      const uint64_t key = stepKey(a, b, E.vw, E.vh);
      auto it = S.m.find(key);
      if (it == S.m.end()) {
        it = S.m.emplace(key, StepF()).first;
        stepsOf(S, bi, it->second, a, b, E.vw, E.vh);
        if (it->second.no) stepsNo_++;
      }
      StepF &F = it->second;
      if (F.no || F.made == F.N) continue;
      stepsPut(bi, key, F, a, b, celdas);
      hizo = true;
      worked = !x18(X_FJUNTA) || F.made < F.N || celdas >= 60000;
    }
    if (!hizo) S.done = true;
    else if (q == 0) planLeft_ = true;
  }
  fc_.msStep = msSince(t0);
}
// (record: ya se grabaron)
void ready17() {
  for (const auto &k : stepsNow_) {
    auto it = bands_[k.first].m.find(k.second);
    if (it != bands_[k.first].m.end() && it->second.made == it->second.N && !it->second.ready) { it->second.ready = true; stepsNew_ = true; }
  }
  stepsNow_.clear();
}
// (dentro de una pasada que carga: el lugar de las máscaras nuevas, con 1 px de margen, en cero)
void clear17(VkCommandBuffer c, bool steps, const SkIRect &area) {
  VkClearAttachment a{};
  a.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
  a.colorAttachment = 0;
  std::vector<VkClearRect> rs;
  for (const auto &li : lives) {
    if (li.steps != steps) continue;
    SkIRect r = SkIRect::MakeXYWH(li.dx - 1, li.dy - 1, li.GW + 2, li.GH + 2);
    if (!r.intersect(area) || !r.intersect(steps ? SkIRect::MakeWH(2048, 2048) : SkIRect::MakeWH(LIVE_W, LIVE_H))) continue;
    VkClearRect x{};
    x.rect = {{r.fLeft, r.fTop}, {static_cast<uint32_t>(r.width()), static_cast<uint32_t>(r.height())}};
    x.layerCount = 1;
    rs.push_back(x);
  }
  if (!rs.empty()) vkCmdClearAttachments(c, 1, &a, static_cast<uint32_t>(rs.size()), rs.data());
}
// ---------- la verificación ----------
// Antes de la captura: con vpasos, los cuadros que hagan falta para que el par que se ve tenga todos sus pasos; con vquieto,
// uno a la hora anterior en el mismo lugar, para que la captura use las máscaras que ya están. Devuelve las zonas
// desenfocadas (lo que no se rehace en la captura no las vuelve a anotar)
std::vector<SkIRect> warm17(Target &T, int s) {
  Engine &E = Engine::get();
  figsWarm_.clear();
  if (!E.cfg.vpasos && !E.cfg.vquieto) return {};
  const bool d = dbgVs;
  dbgVs = false;
  int k = 0;
  if (E.cfg.vpasos) {
    do {
      buildFrame(E.snapT, E.snapY, s, true);
      oneShot([&](VkCommandBuffer cb) { record(cb, T, s, false); });
    } while (planLeft_ && ++k < 120);
  }
  buildFrame(E.snapT - 1.0 / 120, E.snapY, s, true);
  oneShot([&](VkCommandBuffer cb) { record(cb, T, s, false); });
  resetHalf();
  dbgVs = d;
  figsWarm_ = figs17_;
  return snapBlur;
}
std::string extra17() const {
  if (!Engine::get().cfg.vpasos && !Engine::get().cfg.vquieto) return "";
  char b[200];
  std::snprintf(b, sizeof b, ",\"p17\":{\"vivas\":%d,\"desenf\":%d,\"pasos\":%d,\"hechos\":%d,\"sinPasos\":%d,\"figs\":[", fc_.fLive, fc_.fBlur, fc_.fStep, fc_.sMade, stepsNo_);
  std::string o = b;
  const SkIRect scr = SkIRect::MakeWH(snapW, snapH);
  int n = 0;
  for (SkIRect r : figs17_) {
    if (!r.intersect(scr)) continue;
    std::snprintf(b, sizeof b, "%s[%d,%d,%d,%d]", n++ ? "," : "", r.fLeft, r.fTop, r.fRight, r.fBottom);
    o += b;
  }
  return o + "]}";
}
