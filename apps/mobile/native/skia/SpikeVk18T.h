// (decimoctava prueba, X_CARDV y X_CARDQ) la tarjeta en los vértices. Va adentro de VkR (la incluye SpikeVk18V.h) y solo vale con
// X_VERT.
//
// Con vcardc, una caja que cruza el borde de la tarjeta sale en hasta 11 pedazos, y 8 llevan la distancia a la tarjeta en el shader
// de píxeles: las franjas de 1 px de los 4 bordes rectos y las 4 esquinas. Acá:
//  X_CARDV: las franjas van con el programa de siempre, en el mismo dibujo que el interior, con su cobertura (que en la franja es
//           lineal) multiplicada en el color de los vértices. El shader con tarjeta queda solo para las esquinas, cada una en un
//           pentágono.
//  X_CARDQ: cada esquina, en 1 a 4 sectores según su radio: el shader con tarjeta toca poco más que el arco.
// Dos cosas siguen con la tarjeta en el shader también en las franjas: los bordes que se desvanecen de un abanico y lo que lleva tono.
struct T18 {
#include "SpikeVk18Corte.h"
};
T18::CardZ cz18_;
float czk18_[9] = {0, 0, 0, 0, 0, 0, 0, 0, 0};
int czn18_ = -1;
T18::Corte corte18_;
std::vector<T18::Cp> cq18_;
bool conT18() const { return vertOn_ && x18(X_CARDV); }
// las zonas de la tarjeta de un post (en sus coordenadas: no dependen del giro ni del scroll)
const T18::CardZ &zonas18(const PostGeo &g) {
  float k[9];
  std::memcpy(k, g.card, 32);
  k[8] = static_cast<float>(g.dpr);
  const int n = x18(X_CARDQ) ? 0 : 1;
  if (n != czn18_ || std::memcmp(k, czk18_, sizeof k) != 0) {
    T18::zonas(cz18_, k[0], k[1], k[2], k[3], k + 4, g.dpr, n);
    std::memcpy(czk18_, k, sizeof k);
    czn18_ = n;
  }
  return cz18_;
}
// un punto del post, para cortar
static T18::Cp punto18(const CardF &C, double x, double y, float w) {
  return {C.ia * x + C.ic * y + C.ie, C.ib * x + C.id * y + C.iff, static_cast<float>(x), static_cast<float>(y), w, 1.f, false};
}
// un polígono (los puntos de cq18_) contra la tarjeta, a corte18_
void corta1T18(const T18::CardZ &Z, const CardF &C, const T18::Cp *p, size_t n, bool tono) {
  const double M[6] = {C.a, C.b, C.c, C.d, C.e, C.f};
  T18::cortaTarjeta(Z, M, p, static_cast<int>(n), tono, corte18_, x18(X_BORDE));
}
bool llevaTono18(PostGeo &g, const OpI &o, uint32_t mode) { return (keyOf(g, o, mode, 0) & FT_HUE) != 0; }
// lo que quedó en corte18_, a la parte del cuadro: un tramo por parte. El interior y las franjas, sin la tarjeta (vk 8: su
// cobertura, en los 16 bits de abajo de ref, que con X_VERT nadie más lee); lo demás, con ella (vk 7).
// false: no entra, y no se escribió nada
bool emite18(PostGeo &g, const OpI &o, uint32_t mode, std::vector<Item> &out) {
  size_t nv = 0, ni = 0;
  for (const auto &p : corte18_.p) { nv += p.v.size(); ni += p.i.size(); }
  if (fvN + nv > FRV || fiN + ni > FRI) return false;
  const float top = static_cast<float>(g.top);
  const bool vscr = Engine::get().cfg.vscr;
  for (int k = T18::PARTES - 1; k >= 0; k--) {
    const auto &p = corte18_.p[k];
    if (p.i.empty()) continue;
    Item it;
    it.r = SkRect::MakeLTRB(p.x0 - 1, p.y0 + top - 1, p.x1 + 1, p.y1 + top + 1);
    if (vscr && offWin(g, it.r)) continue;  // (la esquina o el borde de un post que sigue fuera de la pantalla)
    const uint32_t vb = FRV0 + frS * FRV + fvN;
    it.first = FRI0 + frS * FRI + fiN;
    it.count = static_cast<uint32_t>(p.i.size());
    it.feat = keyOf(g, o, mode, k ? 1 : 0);
    vkc::SV *V = sv_.get() + vb;
    for (const auto &v : p.v) *V++ = {v.x, v.y, k ? o.oi | (7u << 28) : static_cast<uint32_t>(v.c * 65535.f + 0.5f) | (8u << 28), v.w};
    uint32_t *I = si_.get() + it.first;
    for (uint32_t i : p.i) *I++ = vb + i;
    fvN += static_cast<uint32_t>(p.v.size());
    fiN += it.count;
    fvAt_.push_back({it.first, static_cast<uint32_t>(p.v.size()), p.np});
    fc_.clipPieces += static_cast<int>(p.np);
    out.push_back(it);
  }
  return true;
}
// una operación entera (los polígonos de pts_ y pst_) contra la tarjeta. r: su rect en la pantalla; fija: tiene índices de
// siempre. false: la tarjeta es tan chica que no tiene zonas, o no entra: va como siempre
bool caja18(PostGeo &g, const OpI &o, uint32_t mode, const CardF &C, const SkRect &r, bool fija, std::vector<Item> &out) {
  const T18::CardZ &Z = zonas18(g);
  if (!Z.ok) return false;
  double cj[4] = {1e18, 1e18, -1e18, -1e18};
  cq18_.clear();
  for (const PV &p : pts_) {
    const T18::Cp q = punto18(C, p.x, p.y, p.w);
    cj[0] = std::min(cj[0], q.x); cj[1] = std::min(cj[1], q.y); cj[2] = std::max(cj[2], q.x); cj[3] = std::max(cj[3], q.y);
    cq18_.push_back(q);
  }
  if (cj[2] <= Z.x0 || cj[0] >= Z.x1 || cj[3] <= Z.y0 || cj[1] >= Z.y1) { fc_.clipOut++; return true; }
  if (fija && T18::adentro(Z.in, cq18_.data(), static_cast<int>(cq18_.size()), cj)) {
    fc_.clipIn++;
    Item it;
    it.first = o.i0; it.count = o.i1 - o.i0; it.feat = keyOf(g, o, mode, 0); it.r = r;
    out.push_back(it);
    return true;
  }
  const bool tono = llevaTono18(g, o, mode);
  corte18_.limpia();
  for (size_t k = 0; k < pst_.size(); k++) {
    const size_t e = k + 1 < pst_.size() ? pst_[k + 1] : cq18_.size();
    corta1T18(Z, C, cq18_.data() + pst_[k], e - pst_[k], tono);
  }
  if (!emite18(g, o, mode, out)) return false;
  fc_.clipBoxes++;
  return true;
}
// (al final de devuelve18: algo no entró, y el cuadro va como siempre) static.vert no sabe leer la cobertura de la tarjeta: los
// tramos se arman de nuevo sin ella, detrás de lo que ya hay en el buffer
void sinTarjeta18(int s) {
  if (!x18(X_CARDV)) return;
  vertOn_ = false;
  segItems(mainSegs, s, mainItems);
  for (size_t r = 0; r < preRounds.size(); r++) segItems(preRounds[r], s, preItems[r]);
}
