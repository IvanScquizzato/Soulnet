// (decimoctava prueba, X_SOLAPE) La capa, solo donde se superponen sus partes. Va adentro de VkR (la incluye SpikeVk18.h).
//
// Una capa hace falta porque la opacidad vale para todo lo de adentro junto. Donde de lo de adentro solo está la primera figura (la
// de abajo), pintarla en la capa y después copiarla da lo mismo que pintarla directo con la opacidad de la capa: c·α sobre el
// fondo. Acá la capa se achica al rectángulo de todo lo demás, y el resto de la primera figura va directo a la pasada principal
// (su gemela), cortada en los px enteros donde termina la capa: ningún píxel queda sin pintar ni se pinta dos veces. Si en la
// pantalla no se ve nada de todo lo demás, la capa no se arma y la primera figura va entera.
//
// Con vlhalf, la capa que se copia es la de hace un cuadro: la gemela usa el nodo de ese momento, corrido los mismos px enteros.
//
// La capa guarda sus píxeles en 8 bits. La gemela redondea en el mismo punto (FT_GEM, en fp.frag): da el mismo número.
public:  // (la nombra Item, que es pública)
// (al: la opacidad de la capa; cl: lo que se aclara al copiarla; foc y aw: los del post cuando se pintó; tar: la tarjeta recorta a
// la capa, no a la figura)
struct Gem18 { float nd[ST]; float al = 1, cl = 1, foc = 1, aw = 1; bool tar = false; Rt18 r[4]; uint32_t rn = 0; };
private:
std::deque<Gem18> gem18_;  // (las de este cuadro; las direcciones no cambian)
size_t gemN_ = 0;
bool solOn_ = false;       // (en este cuadro se puede: va con X_VERT)
uint64_t solNo18_ = 0;     // (hasta este cuadro no: el camino de siempre no sabe de gemelas)
static constexpr double PARS_ = 12000;  // (los px de la primera figura que tienen que quedar afuera de la capa)
double parS_ = PARS_;
// lo que deja layContent, en px de la pantalla: la primera operación (su caja y su área) y la caja de todo lo demás
double solB_[4] = {}, solA_ = 0, solR_[4] = {}, lcB_ = 0;

// ¿conviene? r: el rect de lo que queda en la capa
bool solapa18(const PostGeo &g, int k, const SkIRect &win, SkIRect &r) {
  if (!solOn_ || !(solR_[2] > solR_[0]) || !(solR_[3] > solR_[1]) || !(solA_ > parS_)) return false;
  const LayerI &L = g.lays[k];
  auto [a, b] = opsIn(g, L.in0, L.in1 - L.in0);
  if (b <= a || !a) return false;
  const OpI &c = g.ops[a], &o = g.ops[a - 1];
  if (o.kind != K_LAY || o.sub != k || c.kind > K_FAN || c.node < 0 || c.spr < 0) return false;
  // (sus recortes, los mismos que los de la capa: los de más irían con las cajas de hace un cuadro)
  if (static_cast<int>((c.fl >> 6) & 3u) != L.nClipOut || (L.cardOut && !(c.fl & F_CARD))) return false;
  auto I = [](double v) { return static_cast<int>(std::max(-1e8, std::min(1e8, v))); };
  r = SkIRect::MakeLTRB(I(std::floor(solR_[0])) - 1, I(std::floor(solR_[1])) - 1, I(std::ceil(solR_[2])) + 1, I(std::ceil(solR_[3])) + 1);
  auto cruce = [](double a0, double a1, double b0, double b1) { return std::max(0.0, std::min(a1, b1) - std::max(a0, b0)); };
  const double w = solB_[2] - solB_[0], h = solB_[3] - solB_[1];
  if (!(w > 0) || !(h > 0)) return false;
  const double ve = cruce(solB_[0], solB_[2], win.fLeft, win.fRight) * cruce(solB_[1], solB_[3], win.fTop, win.fBottom) * std::min(1.0, solA_ / (w * h));
  SkIRect v = r;
  if (!v.intersect(win)) return ve > 0;
  const double en = cruce(solB_[0], solB_[2], v.fLeft, v.fRight) * cruce(solB_[1], solB_[3], v.fTop, v.fBottom) * std::min(1.0, solA_ / (w * h));
  return ve - en > parS_;
}
// el nodo de la primera figura, al pintar la capa
void anota18(PostGeo &g, int k, HL &h) {
  h.sol = g.sol[k];
  if (!h.sol) return;
  const size_t a = opsIn(g, g.lays[k].in0, g.lays[k].in1 - g.lays[k].in0).first;
  std::memcpy(h.nd, g.ne + g.ops[a].node * ST, sizeof h.nd);
  h.foc = static_cast<float>(g.focus); h.aw = static_cast<float>(g.aw);
}
// los tramos de la primera figura de la capa que copia o, en la pasada principal
void gemela18(PostGeo &g, const OpI &o, uint32_t mode, int s, std::vector<Item> &out) {
  const LayerI &L = g.lays[o.sub];
  const OpI &c = g.ops[opsIn(g, L.in0, L.in1 - L.in0).first];
  const HL &h = g.hl[o.sub];
  const SkIRect dv = g.dev[o.sub];
  if (gemN_ >= gem18_.size()) gem18_.emplace_back();
  Gem18 &G = gem18_[gemN_++];
  float *nd = const_cast<float *>(g.ne) + c.node * ST;
  float ahora[ST];
  std::memcpy(ahora, nd, sizeof ahora);
  const bool copia = g.kept[o.sub] || g.sol[o.sub] == 3;
  std::memcpy(G.nd, copia ? h.nd : nd, sizeof G.nd);
  if (copia) {
    const double b = static_cast<double>(g.top) - h.top;
    const float dy = static_cast<float>(static_cast<double>(std::lround(b * Engine::get().dpr)) / g.dpr - b);
    G.nd[5] += dy; G.nd[11] += dy;
  }
  G.al = L.node >= 0 ? g.ne[L.node * ST + 14] : 1.f;
  G.cl = copia ? static_cast<float>(layFade(g, o.sub) / h.fa) : 1.f;
  G.foc = copia ? h.foc : static_cast<float>(g.focus); G.aw = copia ? h.aw : static_cast<float>(g.aw);
  G.tar = L.cardOut;
  constexpr double I = 1e9;
  G.r[0] = {-I, -I, I, static_cast<double>(dv.fTop)};
  G.r[1] = {-I, static_cast<double>(dv.fTop), static_cast<double>(dv.fLeft), static_cast<double>(dv.fBottom)};
  G.r[2] = {static_cast<double>(dv.fRight), static_cast<double>(dv.fTop), I, static_cast<double>(dv.fBottom)};
  G.r[3] = {-I, static_cast<double>(dv.fBottom), I, I};
  G.rn = g.sol[o.sub] >= 2 ? 0 : 4;
  // (lo que arma sus tramos lee el nodo del post: por un momento, el de cuando se pintó)
  std::memcpy(nd, G.nd, sizeof ahora);
  const size_t w0 = out.size();
  opItems(g, c, mode, s, out);
  std::memcpy(nd, ahora, sizeof ahora);
  for (size_t w = w0; w < out.size(); w++) { out[w].g = &g; out[w].o = &c; out[w].mode = mode; out[w].gem = &G; out[w].feat |= vkc::FT_GEM_; }
}
