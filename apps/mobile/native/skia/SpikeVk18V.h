// (decimoctava prueba, X_VERT) los vértices de cada cuadro, terminados en el hilo de render. Va adentro de VkR (la incluye
// SpikeVk18.h).
//
// static.vert hacía la misma cuenta una vez para repartir los triángulos y otra en cada mosaico que tocan, leyendo unos 90
// números de los buffers por vértice. Todo lo que sale de ahí (el lugar en la pantalla, en el atlas, en cada máscara y en la
// tarjeta) es una cuenta lineal de los dos números que trae el vértice: x' = a x + b y + c. Acá se arman a, b y c una vez por
// operación y se aplican a sus vértices; el shader (fv.vert) solo los copia.
//
// Un vértice: 28 bytes (lugar en el destino y en la textura, 4 floats; color en 16 bits por canal; capa de la textura) y,
// según el programa: el tono (3 columnas), la tarjeta (punto, radios y mitades), la primera máscara (punto y distancias a sus
// bordes), la segunda y la tercera, y la mezcla de dos pasos del Fondo. Los de un mismo programa, seguidos, con índices de 16
// bits: un solo dibujo.
typedef float V4 __attribute__((vector_size(16)));
struct C3 { V4 a, b, c; };
struct Af { double a = 1, b = 0, c = 0, d = 1, e = 0, f = 0; };  // x' = a x + c y + e;  y' = b x + d y + f
static Af mul18(const Af &p, const Af &q) {                      // (primero q, después p)
  return {p.a * q.a + p.c * q.b, p.b * q.a + p.d * q.b, p.a * q.c + p.c * q.d, p.b * q.c + p.d * q.d, p.a * q.e + p.c * q.f + p.e, p.b * q.e + p.d * q.f + p.f};
}
static Af inv18(const Af &m) {
  double t = m.a * m.d - m.b * m.c;
  if (t == 0) t = 1e-9;
  const double a = m.d / t, b = -m.b / t, c = -m.c / t, d = m.a / t;
  return {a, b, c, d, -(a * m.e + c * m.f), -(b * m.e + d * m.f)};
}
static Af af18(const float *m) { return {m[0], m[1], m[2], m[3], m[4], m[5]}; }
static C3 junta18(const Af &p, const Af &q) {
  return {{static_cast<float>(p.a), static_cast<float>(p.b), static_cast<float>(q.a), static_cast<float>(q.b)},
          {static_cast<float>(p.c), static_cast<float>(p.d), static_cast<float>(q.c), static_cast<float>(q.d)},
          {static_cast<float>(p.e), static_cast<float>(p.f), static_cast<float>(q.e), static_cast<float>(q.f)}};
}
// (las distancias a los cuatro bordes de una caja: x - l, y - t, r - x, b - y)
static C3 bordes18(const Af &p, double l, double t, double r, double b) {
  return {{static_cast<float>(p.a), static_cast<float>(p.b), static_cast<float>(-p.a), static_cast<float>(-p.b)},
          {static_cast<float>(p.c), static_cast<float>(p.d), static_cast<float>(-p.c), static_cast<float>(-p.d)},
          {static_cast<float>(p.e - l), static_cast<float>(p.f - t), static_cast<float>(r - p.e), static_cast<float>(b - p.f)}};
}

// (lo que entra en un cuadro; si algo no entra, crece y el cuadro se arma de nuevo)
static constexpr uint32_t FV_BYTES0 = 6u << 20, FV_IDX0 = 1u << 19;
uint32_t FV_BYTES = FV_BYTES0, FV_IDX = FV_IDX0;
int viejo18_ = 0, crece18_ = 0;  // (por qué este cuadro no va con los vértices de la CPU: 1 opciones, 2 stencil en el Fondo, 3 tramos, 4 fuentes, 5 no entró)
struct Dr18 { uint32_t feat = 0, vb = 0, i0 = 0, n = 0; };  // (feat NONE: una marca; i0, cuál)
// dónde se dibuja: px = dp × k + o, en un destino de W × H
struct Dst18 { double k = 1, ox = 0, oy = 0, W = 1, H = 1; };
std::vector<Dr18> drMain_, drLow_;
std::vector<std::vector<Dr18>> drPre_;
vkc::Buf bF_[2], bG_[2];
uint8_t *fP_ = nullptr;
uint16_t *gP_ = nullptr;
size_t fB_ = 0;
uint32_t gN_ = 0, grN_ = 0;  // (bytes e índices usados, y vértices del dibujo abierto)
bool cpuv_ = false, lleno18_ = false, vertOn_ = false, min18_ = false;  // (min18_: con los programas mínimos, fp)
// los descriptores de los programas mínimos: las 6 texturas, uno por página de las capas
VkDescriptorPool dpFV_ = VK_NULL_HANDLE;
VkDescriptorSet setFVn_[2][NPAGE] = {};  // (X_LNEAR: los mismos, con la página de las capas sin filtrar)
VkSampler samC18_ = VK_NULL_HANDLE;
VkDescriptorSet setFV_[2][NPAGE] = {};
void writeSetFV(int s) {
  if (!dpFV_) {
    VkDescriptorPoolSize ps{VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 4 * NPAGE * 6};
    VkDescriptorPoolCreateInfo pi{VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO};
    pi.maxSets = 4 * NPAGE;
    pi.poolSizeCount = 1;
    pi.pPoolSizes = &ps;
    VKC(vkCreateDescriptorPool(D.d, &pi, nullptr, &dpFV_));
    std::vector<VkDescriptorSetLayout> l(2 * NPAGE, P_.setFV);
    VkDescriptorSetAllocateInfo ai{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO};
    ai.descriptorPool = dpFV_;
    ai.descriptorSetCount = 2 * NPAGE;
    ai.pSetLayouts = l.data();
    VKC(vkAllocateDescriptorSets(D.d, &ai, &setFV_[0][0]));
    VKC(vkAllocateDescriptorSets(D.d, &ai, &setFVn_[0][0]));
    VkSamplerCreateInfo sc{VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO};
    sc.magFilter = sc.minFilter = VK_FILTER_NEAREST;
    sc.mipmapMode = VK_SAMPLER_MIPMAP_MODE_NEAREST;
    sc.addressModeU = sc.addressModeV = sc.addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    sc.maxLod = 0;
    VKC(vkCreateSampler(D.d, &sc, nullptr, &samC18_));
  }
  const VkImageLayout SR = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
  const VkImageView cu = liveTex.v;  // (lo que todavía no existe: cualquier 2D sirve)
  const VkImageView a = arr[0].plano ? arr[0].img.v : r82_.i ? r82_.v : cu, b = arr[1].plano ? arr[1].img.v : col2_.i ? col2_.v : cu;
  for (int p = 0; p < NPAGE; p++) {
    const VkImageView v[6] = {a, b, p < layCap ? layerArr.lv[static_cast<size_t>(p)] : cu, lowTex.v ? lowTex.v : cu, liveTex.v, stepsTex.v};
    VkDescriptorImageInfo ii[6];
    VkWriteDescriptorSet w[6];
    for (uint32_t k = 0; k < 6; k++) {
      ii[k] = {samp, v[k], SR};
      w[k] = {VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
      w[k].dstSet = setFV_[s][p]; w[k].dstBinding = k; w[k].descriptorCount = 1;
      w[k].descriptorType = VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER; w[k].pImageInfo = &ii[k];
    }
    vkUpdateDescriptorSets(D.d, 6, w, 0, nullptr);
    ii[2].sampler = samC18_;
    for (uint32_t k = 0; k < 6; k++) w[k].dstSet = setFVn_[s][p];
    vkUpdateDescriptorSets(D.d, 6, w, 0, nullptr);
  }
}

static constexpr uint32_t SRC_MIX = 8;
double msVert_ = 0;
uint32_t pgFV_ = 0;
static uint32_t paso18(uint32_t f) {
  uint32_t n = 28;
  if (f & FT_HUE) n += 36;
  if (f & FT_CARD) n += 32;
  if (f & (FT_M1 | FT_M2 | FT_M3)) n += 24;
  if (f & (FT_M2 | FT_M3)) n += 48;
  if (f & (1u << SRC_MIX)) n += 12;
  return n;
}
// lugar para nv vértices y ni índices de un programa: en el dibujo abierto, si es el mismo
bool abre18(std::vector<Dr18> &L, uint32_t feat, uint32_t nv, uint32_t ni) {
  const uint32_t st = paso18(feat);
  if (fB_ + static_cast<size_t>(nv + 1) * st > FV_BYTES || gN_ + ni > FV_IDX) { lleno18_ = true; return false; }
  if (L.empty() || L.back().feat != feat || grN_ + nv > 65535u) {
    // (en un múltiplo de su paso: el buffer se liga una sola vez por pasada, y cada tramo dice desde qué vértice)
    fB_ = (fB_ + st - 1) / st * st;
    L.push_back({feat, static_cast<uint32_t>(fB_), gN_, 0});
    grN_ = 0;
  }
  return true;
}
static void color18(const float *c, uint16_t *o) {
  for (int k = 0; k < 4; k++) o[k] = static_cast<uint16_t>(std::min(1.f, std::max(0.f, c[k])) * 65535.f + 0.5f);
}
// argbPremul de common.glsl: el color con tono (recortado y truncado) y el alfa a 8 bits, premultiplicado
static void tono18(float h, float *M) {
  const float hm = h - 360.f * std::floor(h / 360.f), ar = hm * 0.017453292519943295f, c = std::cos(ar), s = std::sin(ar);
  const float m[9] = {0.213f + c * 0.787f - s * 0.213f, 0.213f - c * 0.213f + s * 0.143f, 0.213f - c * 0.213f - s * 0.787f,
                      0.715f - c * 0.715f - s * 0.715f, 0.715f + c * 0.285f + s * 0.14f, 0.715f - c * 0.715f + s * 0.715f,
                      0.072f - c * 0.072f + s * 0.928f, 0.072f - c * 0.072f - s * 0.283f, 0.072f + c * 0.928f + s * 0.072f};
  std::memcpy(M, m, sizeof m);
}
static bool conTono18(float h) { return h != 0 && h - 360.f * std::floor(h / 360.f) != 0; }
static void argb18(uint32_t rgb, float hue, float a, float *o) {
  float c[3] = {static_cast<float>((rgb >> 16) & 255u), static_cast<float>((rgb >> 8) & 255u), static_cast<float>(rgb & 255u)};
  if (conTono18(hue)) {
    float M[9], r[3];
    tono18(hue, M);
    for (int k = 0; k < 3; k++) r[k] = std::floor(std::min(255.f, std::max(0.f, M[k] * c[0] + M[3 + k] * c[1] + M[6 + k] * c[2])));
    std::memcpy(c, r, sizeof c);
  }
  const float A = a <= 0 ? 0.f : a >= 1 ? 255.f : std::floor(a * 255.f + 0.5f);
  for (int k = 0; k < 3; k++) o[k] = c[k] / 255.f * (A / 255.f);
  o[3] = A / 255.f;
}
static constexpr double IA8 = 1.0 / 8192, IRX = 1.0 / 6144, IRY = 1.0 / 4096;
// de px de una página a la textura 2D de su clase
static Af pagina18(bool a8, uint32_t L, double ox, double oy) {
  return a8 ? Af{IA8, 0, 0, IA8, (ox + 2048.0 * (L & 3u)) * IA8, (oy + 2048.0 * (L >> 2)) * IA8}
            : Af{IRX, 0, 0, IRY, (ox + 2048.0 * (L % 3u)) * IRX, (oy + 2048.0 * (L / 3u)) * IRY};
}
// una caja del atlas: de fracciones de la caja a px de su página
static Af esquinas18(const float *S) { return {S[8] - S[6], S[9] - S[7], S[12] - S[6], S[13] - S[7], S[6], S[7]}; }

// lo de una operación, listo para aplicar a sus vértices
struct It18 {
  Af pos, texPag;
  C3 pu, mP[3], mE[3], cd;
  float col[4], cR[4], cH[2], H[9];
  double fr = 0;
  uint32_t v0 = 0, v1 = 0, lay = 0;
  int nm = 0;
  bool piezas = false, cob = false, fan = false, a8 = false;
  bool tar = false;  // (X_CARDV: los vértices traen la cobertura de la tarjeta)
  float sal = 1;     // (X_SOLAPE: lo que multiplica a lo ya redondeado)
  const BoxG *B = nullptr;
  // (X_CORTA) cada máscara: su caja, su malla y de los números del vértice a px de su página
  const float *mS[3] = {};
  const std::vector<float> *mM[3] = {};
  Af mT[3];
  double esc = 1;  // (px del destino por unidad de área de los números del vértice)
};
bool prepara18(const Item &it, const Dst18 &D, It18 &X) {
  PostGeo &g = *it.g;
  const OpI &o = *it.o;
  Prog &P = *g.P;
  if (!it.count) return false;
  const uint32_t *I = si_.get() + it.first;
  uint32_t v0 = NONE, v1 = 0;
  for (uint32_t k = 0; k < it.count; k++) { v0 = std::min(v0, I[k]); v1 = std::max(v1, I[k]); }
  const uint32_t vk = sv_[v0].ref >> 28;
  const bool pt = vk >= 6, fan = o.kind == K_FAN && !pt;
  const float *nd = it.gem ? it.gem->nd : o.node >= 0 ? g.ne + o.node * ST : nullptr;
  const bool inn = (o.fl & F_IN) != 0;
  float amul = 1.f;
  if (it.gem) {
    // (X_SOLAPE: la opacidad de la capa va aparte, como al copiarla)
    float z[4];
    if (it.gem->al < 0.002f) return false;
    argb18(0xFFFFFFu, 0, it.gem->al, z);
    X.sal = z[3] * it.gem->cl;
  }
  for (int k = 0; k < 3; k++) {
    if (o.ly[k] < 0) continue;
    const LayerI &Y = g.lays[o.ly[k]];
    if (g.res[o.ly[k]] == R_VERT && Y.node >= 0) amul *= g.ne[Y.node * ST + 14];
  }
  const float base = (it.gem ? it.gem->foc : static_cast<float>(g.focus)) * amul * ((o.fl & F_AW) ? (it.gem ? it.gem->aw : static_cast<float>(g.aw)) : 1.f);
  const Af M = af18(nd ? nd + (o.kind == K_K ? 6 : 0) : P.post0);
  const double top = static_cast<float>(g.top);
  float *col = X.col, *H = X.H;
  uint32_t lay = 0;
  Af post, tex;  // (de lo que trae el vértice a las coordenadas del post y a la textura)
  bool a8 = false, piezas = false;
  const BoxG *B = nullptr;
  for (int k = 0; k < 9; k++) H[k] = k % 4 == 0 ? 1.f : 0.f;
  Af &texPag = X.texPag;  // (con pedazos: a px de la página, sin el lugar del pedazo)
  if (o.kind <= K_K) {
    const float *S = P.SPR.data() + o.spr * SS;
    a8 = S[1] != 0;
    const float alpha = base * (nd ? nd[inn ? 13 : 12] : 1.f), h = nd ? nd[inn ? 16 : 15] : 0.f;
    if (alpha < 0.002f) return false;
    if (a8) argb18(o.rgb, h, alpha, col);
    else {
      argb18(0xFFFFFFu, 0, alpha, col);
      if (conTono18(h)) tono18(h, H);
      if (min18_) for (int k = 0; k < 9; k++) H[k] *= col[3];  // (los mínimos: la matriz ya trae la opacidad)
    }
    const Af caja{S[4], 0, 0, S[5], S[2], S[3]}, ab = mul18(M, caja);
    post = pt ? Af() : ab;
    texPag = pt ? mul18(esquinas18(S), inv18(ab)) : esquinas18(S);
    piezas = sv_[v0].w > 1.5f;
    if (piezas) {
      B = splitOf(P, o.spr);
      if (!B) return false;
    } else {
      const uint32_t q = bpm()[static_cast<uint32_t>(S[0]) & 0xFFFF];
      if (q == NONE || (q & 0x80000000u)) return false;
      tex = mul18(pagina18(a8, q, 0, 0), texPag);
    }
  } else if (o.kind == K_FAN) {
    const float alpha = base * (nd ? nd[12] : 1.f);
    if (alpha < 0.002f) return false;
    argb18(o.rgb, nd ? nd[15] : 0.f, alpha, col);
    post = pt ? Af() : M;
    tex = {0, 0, 0, 0, 0, 0};
  } else {
    const float *d = dynRec(frS, g.dynBase + (o.kind == K_LAY ? g.lays[o.sub].dyn : g.lows[o.sub].dyn));
    if (d[9] == 0) return false;
    const float alpha = o.kind == K_LAY ? (nd ? nd[14] : 1.f) * amul : 1.f;
    if (alpha < 0.002f) return false;
    argb18(0xFFFFFFu, 0, alpha, col);
    // (con vlhalf, un post que se enfoca aclara lo que se pintó hace un cuadro: puede dar más de 1, que en el vértice no entra.
    // Va la mitad y fp.vert la duplica)
    if (o.kind == K_LAY) for (int k = 0; k < 4; k++) col[k] *= min18_ ? d[9] * 0.5f : d[9];
    const Af rect{static_cast<double>(d[2]) - d[0], 0, 0, static_cast<double>(d[3]) - d[1], d[0], d[1] - top};
    const Af t{(static_cast<double>(d[6]) - d[4]) / d[10], 0, 0, (static_cast<double>(d[7]) - d[5]) / d[11], d[4] / static_cast<double>(d[10]), d[5] / static_cast<double>(d[11])};
    post = pt ? Af() : rect;
    tex = pt ? mul18(t, inv18(rect)) : t;
    if (d[8] >= 16) lay = static_cast<uint32_t>(d[8]) - 16;
  }
  const Af clip{2 * D.k / D.W, 0, 0, 2 * D.k / D.H, 2 * D.ox / D.W - 1, 2 * (top * D.k + D.oy) / D.H - 1};
  X.pos = mul18(clip, post);
  X.pu = junta18(X.pos, tex);
  X.esc = std::fabs(X.pos.a * X.pos.d - X.pos.b * X.pos.c) * D.W * D.H / 4;
  // las máscaras y la tarjeta
  const uint32_t f = it.feat;
  const int nm = (f & FT_M3) ? 3 : (f & FT_M2) ? 2 : (f & FT_M1) ? 1 : 0;
  if (nm) {
    const int ncl = static_cast<int>((o.fl >> 6) & 3u), sk = static_cast<int>(it.mode & 3u);
    for (int k = 0; k < nm; k++) {
      const int q = sk + k;
      if (q >= ncl) return false;
      const int cn = o.cl[2 * q], cs = o.cl[2 * q + 1];
      const float *S = P.SPR.data() + cs * SS;
      const uint32_t pg = bpm()[static_cast<uint32_t>(S[0]) & 0xFFFF];
      if (pg == NONE) return false;  // (sin la máscara no se ve nada)
      const Af caja{S[4], 0, 0, S[5], S[2], S[3]};
      const Af t = mul18(mul18(esquinas18(S), inv18(mul18(af18(cn >= 0 ? g.ne + cn * ST : P.post0), caja))), post);
      double l = S[6], tt = S[7], r = S[6], b = S[7];
      for (int u = 1; u < 4; u++) { l = std::min<double>(l, S[6 + 2 * u]); r = std::max<double>(r, S[6 + 2 * u]); tt = std::min<double>(tt, S[7 + 2 * u]); b = std::max<double>(b, S[7 + 2 * u]); }
      X.mP[k] = junta18(mul18(pagina18(true, pg, 0, 0), t), Af{0, 0, 0, 0, 0, 0});
      X.mE[k] = bordes18(t, l - 0.5, tt - 0.5, r + 0.5, b + 0.5);
      X.mS[k] = S; X.mM[k] = cs < static_cast<int>(P.MS.size()) ? &P.MS[cs] : nullptr; X.mT[k] = t;
    }
  }
  if (f & FT_CARD) {
    const double ik = g.dpr;
    const double cx = (static_cast<double>(g.card[0]) + g.card[2]) / 2 * ik, cy = (static_cast<double>(g.card[1]) + g.card[3]) / 2 * ik;
    const Af u = mul18(Af{ik, 0, 0, ik, -cx, -cy}, mul18(inv18(af18(P.post0)), post));
    X.cd = junta18(u, Af{0, 0, 0, 0, 0, 0});
    for (int k = 0; k < 4; k++) X.cR[k] = static_cast<float>(g.card[4 + k] * ik);
    X.cH[0] = static_cast<float>((g.card[2] - g.card[0]) / 2 * ik); X.cH[1] = static_cast<float>((g.card[3] - g.card[1]) / 2 * ik);
  }
  // los abanicos: el borde que se desvanece, 1 px (buildFan)
  if (fan) {
    const double sd = std::sqrt(std::fabs(M.a * M.d - M.b * M.c));
    X.fr = 1 / (g.dpr * (sd != 0 ? sd : 1));
  }
  X.v0 = v0; X.v1 = v1; X.lay = lay; X.nm = nm; X.piezas = piezas; X.fan = fan; X.a8 = a8; X.B = B;
  X.tar = vk == 8;
  X.cob = o.kind == K_FAN || X.tar;  // (la cobertura de cada vértice)
  return true;
}
// el punto de un abanico: el borde que se desvanece, medio píxel para cada lado
static void abanico18(const OpI &o, uint32_t v, double fr, float &x, float &y) {
  double lx = 0, ly = 0;
  if (v != 1) {
    lx = (x - 0.5) * o.bw; ly = (y - 0.5) * o.bh;
    double len = std::sqrt(lx * lx + ly * ly);
    if (len == 0) len = 1;
    const double e = (v == 2 ? -fr : fr) / 2 / len;
    lx += lx * e; ly += ly * e;
  }
  x = static_cast<float>(lx); y = static_cast<float>(ly);
}
// (K: los vértices y los triángulos ya recortados, con los puntos de los abanicos en su lugar y su cobertura en w: X_TAPA)
struct Corte18 { const vkc::SV *v; const uint32_t *i; uint32_t nv, ni; };
void saca18(std::vector<Dr18> &L, const Item &it, const It18 &X, uint32_t f, const Corte18 *K = nullptr) {
  const PostGeo &g = *it.g;
  const OpI &o = *it.o;
  const uint32_t *I = K ? K->i : si_.get() + it.first, v0 = K ? 0 : X.v0, v1 = K ? K->nv - 1 : X.v1, lay = X.lay, ni = K ? K->ni : it.count;
  const vkc::SV *SVS = K ? K->v : sv_.get();
  const int nm = X.nm;
  const bool piezas = X.piezas, cob = X.cob, fan = X.fan;
  const float *col = X.col;
  const bool gem = it.gem != nullptr, tarA = gem && it.gem->tar;
  C3 pu = X.pu;
  const uint32_t nv = v1 - v0 + 1;
  if (!abre18(L, f, nv, ni)) return;
  uint16_t cu[4], cv[4];
  color18(col, cu);
  uint8_t *p = fP_ + fB_;
  float lw = -1;
  for (uint32_t q = v0; q <= v1; q++) {
    const vkc::SV &S = SVS[q];
    float x = S.a, y = S.b;
    if (piezas && S.w != lw) {
      lw = S.w;
      const auto &pc = X.B->pcs[static_cast<size_t>(static_cast<uint32_t>(S.w + 0.5f) - g.pcRef[o.spr])];
      const uint32_t pg = bpm()[static_cast<uint32_t>(pc.page) & 0xFFFF];
      if (pg == NONE || (pg & 0x80000000u)) { pu = junta18(Af{0, 0, 0, 0, 2, 2}, Af{0, 0, 0, 0, 0, 0}); }
      else pu = junta18(X.pos, mul18(pagina18(X.a8, pg, pc.ox, pc.oy), X.texPag));
    }
    const uint16_t *c = cu;
    float sal = X.sal;
    if (cob) {
      float w = o.kind == K_FAN ? S.w : 1.f;  // (en una caja, w es el número del pedazo)
      if (fan && !K) {
        const uint32_t v = S.ref >> 28;
        abanico18(o, v, X.fr, x, y);
        w = v == 3 ? 0.f : 1.f;
      }
      if (X.tar) (tarA ? sal : w) *= static_cast<float>(S.ref & 0xFFFFu) * (1.f / 65535.f);
      if (w != 1.f) {
        const float cw[4] = {col[0] * w, col[1] * w, col[2] * w, col[3] * w};
        color18(cw, cv);
        c = cv;
      }
    }
    const V4 A = {x, x, x, x}, Y = {y, y, y, y};
    V4 r = pu.a * A + pu.b * Y + pu.c;
    std::memcpy(p, &r, 16);
    std::memcpy(p + 16, c, 8);
    if (gem) std::memcpy(p + 24, &sal, 4); else std::memcpy(p + 24, &lay, 4);
    p += 28;
    if (f & FT_HUE) { std::memcpy(p, X.H, 36); p += 36; }
    if (f & FT_CARD) {
      r = X.cd.a * A + X.cd.b * Y + X.cd.c;
      std::memcpy(p, &r, 8); std::memcpy(p + 8, X.cR, 16); std::memcpy(p + 24, X.cH, 8);
      p += 32;
    }
    if (nm) {
      r = X.mP[0].a * A + X.mP[0].b * Y + X.mP[0].c;
      std::memcpy(p, &r, 8);
      r = X.mE[0].a * A + X.mE[0].b * Y + X.mE[0].c;
      std::memcpy(p + 8, &r, 16);
      p += 24;
      if (nm > 1) {
        r = X.mP[1].a * A + X.mP[1].b * Y + X.mP[1].c;
        std::memcpy(p, &r, 8);
        r = nm > 2 ? X.mP[2].a * A + X.mP[2].b * Y + X.mP[2].c : V4{0, 0, 0, 0};
        std::memcpy(p + 8, &r, 8);
        r = X.mE[1].a * A + X.mE[1].b * Y + X.mE[1].c;
        std::memcpy(p + 16, &r, 16);
        r = nm > 2 ? X.mE[2].a * A + X.mE[2].b * Y + X.mE[2].c : V4{0, 0, 0, 0};
        std::memcpy(p + 32, &r, 16);
        p += 48;
      }
    }
  }
  uint16_t *G = gP_ + gN_;
  const uint32_t b = grN_ - v0;
  for (uint32_t k = 0; k < ni; k++) G[k] = static_cast<uint16_t>(I[k] + b);
  fB_ += static_cast<size_t>(nv) * paso18(f);
  gN_ += ni;
  grN_ += nv;
  L.back().n += ni;
}
#include "SpikeVk18Masc.h"
void item18(std::vector<Dr18> &L, const Item &it, const Dst18 &D) {
  It18 X;
  if (!prepara18(it, D, X)) return;
  const int c = X.nm && x18(X_CORTA) ? mascara18(it, X) : -1;
  if (c == 0) return;
  const Corte18 K{rV_.data(), rI_.data(), rNv_, rNi_};
  saca18(L, it, X, it.feat, c > 0 ? &K : nullptr);
}
// (X_LPRIM) la primera operación de una capa, sin mezclar: el resultado es el mismo que sobre una celda limpia, y la celda no
// se limpia antes. Lo de la celda que esa operación no cubre se pinta en cero en el mismo dibujo, con el mismo programa (el
// color en 0). Vale si sus polígonos, juntos, forman uno convexo; si no, la celda se limpia como siempre.
struct P18 { double x, y; };
std::vector<P18> pt18_, ca18_, qa18_, qb18_;
struct Ld18 { double nx, ny, d; };
std::vector<Ld18> ld18_;  // (los lados de la envolvente: afuera, nx x + ny y > d)
uint32_t prims18_[2] = {0, 0};  // (capas sin limpiar y limpiadas en el último cuadro)
static double area18(const std::vector<P18> &p) {
  double a = 0;
  for (size_t k = 0; k < p.size(); k++) { const P18 &u = p[k], &v = p[(k + 1) % p.size()]; a += u.x * v.y - v.x * u.y; }
  return a / 2;
}
// lo de p del lado n·x <= d (convexo)
static void corta18(const std::vector<P18> &p, double nx, double ny, double d, std::vector<P18> &o) {
  o.clear();
  const size_t n = p.size();
  for (size_t k = 0; k < n; k++) {
    const P18 &u = p[k], &v = p[(k + 1) % n];
    const double a = nx * u.x + ny * u.y - d, b = nx * v.x + ny * v.y - d;
    if (a <= 0) o.push_back(u);
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) { const double t = a / (a - b); o.push_back({u.x + (v.x - u.x) * t, u.y + (v.y - u.y) * t}); }
  }
}
// un polígono en cero, sin mezclar, con el programa f (en px del destino)
bool cero18(std::vector<Dr18> &L, const std::vector<P18> &z, uint32_t f, const Dst18 &D) {
  const uint32_t nv = static_cast<uint32_t>(z.size()), ni = 3 * (nv - 2), st = paso18(f);
  if (!abre18(L, f, nv, ni)) return false;
  uint8_t *w = fP_ + fB_;
  std::memset(w, 0, static_cast<size_t>(nv) * st);
  uint16_t *G = gP_ + gN_;
  for (uint32_t u = 0; u < nv; u++) {
    const float c[2] = {static_cast<float>(z[u].x * 2 / D.W - 1), static_cast<float>(z[u].y * 2 / D.H - 1)};
    std::memcpy(w + static_cast<size_t>(u) * st, c, 8);
  }
  for (uint32_t u = 0; u + 2 < nv; u++) { *G++ = static_cast<uint16_t>(grN_); *G++ = static_cast<uint16_t>(grN_ + u + 1); *G++ = static_cast<uint16_t>(grN_ + u + 2); }
  fB_ += static_cast<size_t>(nv) * st;
  gN_ += ni;
  grN_ += nv;
  L.back().n += ni;
  return true;
}
// lo de la celda de una capa que se va a leer: lo que se copia, con par18_[3] px de más; si no se sabe, la celda entera
std::vector<std::vector<P18>> zona18_;
std::vector<It18> itx18_;
std::vector<P18> pz18_;
size_t zonaN_ = 0;
void zona18(const Seg &sg) {
  zonaN_ = 0;
  auto otra = [&]() -> std::vector<P18> & { if (zona18_.size() <= zonaN_) zona18_.emplace_back(); auto &v = zona18_[zonaN_++]; v.clear(); return v; };
  const SkIRect &R = sg.rect;
  const HL *h = sg.g && sg.comp0 < sg.g->hl.size() ? &sg.g->hl[sg.comp0] : nullptr;
  if (!x18(X_CUBRE) || !h || !h->hasPol || h->polF != fno) {
    otra() = {{R.fLeft - 2.0, R.fTop - 2.0}, {R.fRight + 2.0, R.fTop - 2.0}, {R.fRight + 2.0, R.fBottom + 2.0}, {R.fLeft - 2.0, R.fBottom + 2.0}};
    return;
  }
  for (size_t k = 0; k < h->pst.size(); k++) {
    const size_t e = k + 1 < h->pst.size() ? h->pst[k + 1] : h->pol.size();
    cp18_.clear();
    for (size_t i = h->pst[k]; i < e; i++) cp18_.push_back({h->pol[i].x + R.fLeft, h->pol[i].y + R.fTop});
    if (cp18_.size() < 3) continue;
    agranda18(0, par18_[3]);
    if (cp18_.size() >= 3) otra() = cp18_;
  }
}
bool prim18(std::vector<Dr18> &L, const std::vector<Item> &IT, size_t a, size_t b, const Dst18 &D) {
  std::vector<It18> &X = itx18_;
  X.assign(b - a, It18());
  pt18_.clear();
  double suma = 0;
  for (size_t q = a; q < b; q++) {
    const Item &it = IT[q];
    It18 &Z = X[q - a];
    if (!prepara18(it, D, Z)) return false;
    // (lo que se recorta en este cuadro, contra la tarjeta o en trapecios, no comparte los vértices de sus uniones: entre dos
    // pedazos puede quedar un píxel sin pintar)
    if ((sv_[Z.v0].ref >> 28) >= 6) return false;
    if (Z.piezas)
      for (const auto &pc : Z.B->pcs) { const uint32_t pg = bpm()[static_cast<uint32_t>(pc.page) & 0xFFFF]; if (pg == NONE || (pg & 0x80000000u)) return false; }
    const size_t at = pt18_.size();
    for (uint32_t k = Z.v0; k <= Z.v1; k++) {
      float x = sv_[k].a, y = sv_[k].b;
      if (Z.fan) abanico18(*it.o, sv_[k].ref >> 28, Z.fr, x, y);
      pt18_.push_back({(Z.pos.a * x + Z.pos.c * y + Z.pos.e + 1) * D.W / 2, (Z.pos.b * x + Z.pos.d * y + Z.pos.f + 1) * D.H / 2});
    }
    const uint32_t *I = si_.get() + it.first;
    for (uint32_t k = 0; k + 2 < it.count; k += 3) {
      const P18 &p = pt18_[at + I[k] - Z.v0], &u = pt18_[at + I[k + 1] - Z.v0], &v = pt18_[at + I[k + 2] - Z.v0];
      suma += std::fabs((u.x - p.x) * (v.y - p.y) - (v.x - p.x) * (u.y - p.y)) / 2;
    }
  }
  // la envolvente de todos los puntos: si su área es la de los triángulos, juntos son ese polígono
  std::sort(pt18_.begin(), pt18_.end(), [](const P18 &p, const P18 &q) { return p.x < q.x || (p.x == q.x && p.y < q.y); });
  ca18_.clear();
  auto gira = [](const P18 &o, const P18 &p, const P18 &q) { return (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x); };
  for (int v = 0; v < 2; v++) {
    const size_t base = ca18_.size();
    for (size_t k = 0; k < pt18_.size(); k++) {
      const P18 &p = pt18_[v ? pt18_.size() - 1 - k : k];
      while (ca18_.size() >= base + 2 && gira(ca18_[ca18_.size() - 2], ca18_.back(), p) <= 1e-9) ca18_.pop_back();
      ca18_.push_back(p);
    }
    ca18_.pop_back();
  }
  if (ca18_.size() < 3) return false;
  const double ar = area18(ca18_);
  // (lo que falte de la envolvente queda sin pintar: como mucho 0,05 px², más el redondeo)
  if (!(ar > 64) || std::fabs(ar - suma) > 0.05 + ar * 1e-7) return false;
  // menos lados, siempre hacia adentro (lo que se pinta de más en cero queda debajo)
  while (ca18_.size() > 3) {
    const size_t n = ca18_.size();
    double best = 400;
    size_t bi = n;
    for (size_t k = 0; k < n; k++) {
      const double t = std::fabs(gira(ca18_[(k + n - 1) % n], ca18_[k], ca18_[(k + 1) % n])) / 2;
      if (t < best) { best = t; bi = k; }
    }
    if (bi == n) break;
    ca18_.erase(ca18_.begin() + static_cast<long>(bi));
  }
  // lo de afuera, lado por lado: lo que queda del otro lado de cada uno (con 1 px de más hacia adentro, para que no quede
  // ningún píxel sin pintar en las uniones). Casi todas las franjas quedan enteras adentro de casi todos los lados: a esas no
  // hay nada que cortarles
  const uint32_t f = IT[a].feat | vkc::FT_NB_;
  std::vector<P18> &pz = pz18_;
  ld18_.clear();
  for (size_t k = 0; k < ca18_.size(); k++) {
    const P18 &p = ca18_[k], &q = ca18_[(k + 1) % ca18_.size()];
    double nx = q.y - p.y, ny = p.x - q.x;
    const double l = std::sqrt(nx * nx + ny * ny);
    if (l < 1e-9) continue;
    nx /= l; ny /= l;
    ld18_.push_back({nx, ny, nx * p.x + ny * p.y});
  }
  for (size_t zn = 0; zn < zonaN_; zn++) {
    const std::vector<P18> *Z = &zona18_[zn];
    for (size_t k = 0; k < ld18_.size() && Z->size() >= 3; k++) {
      const Ld18 &l = ld18_[k];
      double m = -1e30;
      for (const P18 &u : *Z) m = std::max(m, l.nx * u.x + l.ny * u.y - l.d);
      if (m <= -1) continue;
      corta18(*Z, -l.nx, -l.ny, -(l.d - 1), pz);
      if (pz.size() >= 3 && std::fabs(area18(pz)) > 1e-3 && !cero18(L, pz, f, D)) return false;
      if (m <= 0) continue;
      corta18(*Z, l.nx, l.ny, l.d, qb18_);
      qa18_.swap(qb18_);
      Z = &qa18_;
    }
  }
  for (size_t q = a; q < b; q++) saca18(L, IT[q], X[q - a], IT[q].feat | vkc::FT_NB_);
  return !lleno18_;
}
// (para medir, X_SUELTO y X_SUB) los mismos triángulos, cada uno con sus 3 vértices; o cada uno partido en 4, con 6
void sondas18() {
  const bool sub = x18(X_SUB);
  auto uno = [&](Dr18 &d) {
    if (d.feat == NONE || !d.n) return;
    const uint32_t st = paso18(d.feat), nt = d.n / 3, nv = nt * (sub ? 6u : 3u), ni = nt * (sub ? 12u : 3u);
    if (nv > 65535u || fB_ + static_cast<size_t>(nv) * st > FV_BYTES || gN_ + ni > FV_IDX) { lleno18_ = true; return; }
    const uint8_t *src = fP_ + d.vb;
    const uint16_t *G = gP_ + d.i0;
    uint8_t *o = fP_ + fB_;
    uint16_t *H = gP_ + gN_;
    const uint32_t vb = static_cast<uint32_t>(fB_), i0 = gN_;
    uint8_t v[6][256];
    for (uint32_t t = 0; t < nt; t++) {
      for (int k = 0; k < 3; k++) std::memcpy(v[k], src + static_cast<size_t>(G[3 * t + k]) * st, st);
      const int nq = sub ? 6 : 3;
      if (sub)
        for (int k = 0; k < 3; k++) {
          const uint8_t *p = v[k], *q = v[(k + 1) % 3];
          uint8_t *w = v[3 + k];
          for (uint32_t z = 0; z < st; z += 4) {
            if (z == 16 || z == 20) {
              uint16_t x[2], y[2], m[2];
              std::memcpy(x, p + z, 4); std::memcpy(y, q + z, 4);
              for (int u = 0; u < 2; u++) m[u] = static_cast<uint16_t>((x[u] + y[u] + 1) / 2);
              std::memcpy(w + z, m, 4);
            } else if (z == 24) std::memcpy(w + z, p + z, 4);
            else { float x, y; std::memcpy(&x, p + z, 4); std::memcpy(&y, q + z, 4); x = (x + y) / 2; std::memcpy(w + z, &x, 4); }
          }
        }
      const uint16_t e = static_cast<uint16_t>(t * static_cast<uint32_t>(nq));
      for (int k = 0; k < nq; k++) { std::memcpy(o, v[k], st); o += st; }
      static const int s4[12] = {0, 3, 5, 3, 1, 4, 5, 4, 2, 3, 4, 5};
      for (int k = 0; k < (sub ? 12 : 3); k++) *H++ = static_cast<uint16_t>(e + (sub ? s4[k] : k));
    }
    fB_ += static_cast<size_t>(nv) * st;
    gN_ += ni;
    d.vb = vb; d.i0 = i0; d.n = ni;
  };
  for (Dr18 &d : drMain_) uno(d);
  for (Dr18 &d : drLow_) uno(d);
  for (auto &L : drPre_) for (Dr18 &d : L) uno(d);
}
// lo armado en la CPU (el Fondo y las placas): triángulos sueltos, ya con todo; cada fuente con su programa
void fondo18(std::vector<Dr18> &L, uint32_t first, uint32_t count, const Dst18 &D, uint32_t opacos = 0) {
  if (static_cast<size_t>(first) + count > dv.size()) return;
  const double sx = 2 * D.k / D.W, sy = 2 * D.k / D.H, tx = 2 * D.ox / D.W - 1, ty = 2 * D.oy / D.H - 1;
  for (uint32_t k = 0; k + 2 < count; k += 3) {
    const vkc::DV *v = dv.data() + first + k;
    const uint32_t src = v[0].info[0] & 15u;
    const bool hue = src == SRC_RGBA && conTono18(v[0].hue);
    const uint32_t f = (1u << src) | (hue ? FT_HUE : 0u) | FT_EXACT_ | (k < opacos ? vkc::FT_NB_ : 0u);
    // (dos triángulos de un rectángulo, 0 1 2 y 0 2 3: 4 vértices)
    const bool quad = k + 5 < count && std::memcmp(&v[3], &v[0], sizeof(vkc::DV)) == 0 && std::memcmp(&v[4], &v[2], sizeof(vkc::DV)) == 0;
    const int nv = quad ? 4 : 3, ni = quad ? 6 : 3;
    if (!abre18(L, f, static_cast<uint32_t>(nv), static_cast<uint32_t>(ni))) return;
    uint8_t *p = fP_ + fB_;
    float H[9];
    if (hue) { tono18(v[0].hue, H); if (min18_) for (float &x : H) x *= v[0].col[3]; }
    for (int q = 0; q < nv; q++) {
      const vkc::DV &w = v[q < 3 ? q : 5];
      float r[4] = {static_cast<float>(w.pos[0] * sx + tx), static_cast<float>(w.pos[1] * sy + ty), w.uv[0], w.uv[1]};
      const uint32_t Y = w.info[1];
      if (src == SRC_A8) { r[2] = static_cast<float>((w.uv[0] * 2048.0 + 2048.0 * (Y & 3u)) * IA8); r[3] = static_cast<float>((w.uv[1] * 2048.0 + 2048.0 * (Y >> 2)) * IA8); }
      if (src == SRC_RGBA) { r[2] = static_cast<float>((w.uv[0] * 2048.0 + 2048.0 * (Y % 3u)) * IRX); r[3] = static_cast<float>((w.uv[1] * 2048.0 + 2048.0 * (Y / 3u)) * IRY); }
      uint16_t c[4];
      color18(w.col, c);
      const uint32_t lay = 0;
      std::memcpy(p, r, 16); std::memcpy(p + 16, c, 8); std::memcpy(p + 24, &lay, 4);
      p += 28;
      if (hue) { std::memcpy(p, H, 36); p += 36; }
      if (src == SRC_MIX) { std::memcpy(p, w.x, 8); std::memcpy(p + 8, w.p, 4); p += 12; }
    }
    uint16_t *G = gP_ + gN_;
    const uint16_t b = static_cast<uint16_t>(grN_);
    const int ix[6] = {0, 1, 2, 0, 2, 3};
    for (int q = 0; q < ni; q++) G[q] = static_cast<uint16_t>(b + ix[q]);
    fB_ += static_cast<size_t>(nv) * paso18(f);
    gN_ += static_cast<uint32_t>(ni);
    grN_ += static_cast<uint32_t>(nv);
    L.back().n += static_cast<uint32_t>(ni);
    if (quad) k += 3;
  }
}
// ¿se puede con todo lo de este cuadro? (si no, el cuadro va como siempre)
bool puede18() const {
  const Cfg &C = Engine::get().cfg;
  if (!x18(X_VERT) || !itemPath() || dbgVs || P_.cnt || P_.juego <= 0 || !(P_.juegos[P_.juego].m.count("fv_h0c0m0") || P_.minimos(P_.juego))) return false;
  if (ritOn_ || C.vdesv || C.vsplit || C.vknock || C.vocc || C.vnucleo || C.vtile || C.vastc || C.vdepth || dynSc < 0.999 || fixCur < 1000 || !(arr[0].plano || x18(X_R8))) return false;
  return true;
}
bool sirve18() {
  viejo18_ = 1;
  if (!vertOn_) return false;
  viejo18_ = 2;
  for (const FC &f : fondoCmds) if (f.t != 0) return false;
  viejo18_ = 3;
  for (const Item &it : mainItems) if (it.mark >= 0) return false;
  viejo18_ = 4;
  return fuentes18();
}
bool fuentes18() const {
  for (const vkc::DV &v : dv) { const uint32_t s = v.info[0] & 15u; if (s != SRC_SOLID && s != SRC_A8 && s != SRC_RGBA && s != SRC_LOW && s != SRC_LIVE && s != SRC_MIX) return false; }
  return true;
}
// arma los de todo el cuadro (al final de buildFrame)
void avisa18() {
  // (una vez por razón, desde que se abre la app: no solo mientras se mide)
  static bool ya[8] = {};
  if (viejo18_ <= 0 || ya[viejo18_ & 7]) return;
  ya[viejo18_ & 7] = true;
  __android_log_print(ANDROID_LOG_WARN, "soulnet", "X_VERT: un cuadro por el camino viejo, razon %d (1 opciones, 2 stencil, 3 tramos, 4 fuentes, 5 no entra), cuadro %llu", viejo18_, static_cast<unsigned long long>(fno));
}
void vert18(int s) {
  cpuv_ = false;
  viejo18_ = x18(X_VERT) ? 1 : 0;
  if (!vertOn_) { avisa18(); return; }
  arma18(s);
  // (no entró: el doble de lugar, y de nuevo; hasta 96 MB)
  for (int k = 0; k < 4 && !cpuv_ && lleno18_; k++) {
    FV_BYTES *= 2; FV_IDX *= 2;
    crece18_++;
    __android_log_print(ANDROID_LOG_WARN, "soulnet", "X_VERT: el cuadro no entra; los buffers crecen a %u MB", FV_BYTES >> 20);
    arma18(s);
  }
  if (cpuv_) viejo18_ = 0;
  else { if (lleno18_) viejo18_ = 5; avisa18(); devuelve18(s); }
}
// (no se pudo: lo que armó emitPolys no se había mandado)
void devuelve18(int s) {
  std::memcpy(reinterpret_cast<vkc::SV *>(bV.p) + FRV0 + s * FRV, sv_.get() + FRV0 + s * FRV, fvN * sizeof(vkc::SV));
  std::memcpy(reinterpret_cast<uint32_t *>(bI.p) + FRI0 + s * FRI, si_.get() + FRI0 + s * FRI, fiN * 4);
  sinTarjeta18(s);
}
// que: 1, lo de baja resolución y las capas; 2, la pasada principal, con lo demás ya armado (X_PARTE); 3, todo
void arma18(int s, int que = 3) {
  if (que == 1 ? !fuentes18() : !sirve18()) return;
  const auto t0 = Clock::now();
  if (que & 1) { msVert_ = 0; if (!armaA18(s)) return; }
  if (que & 2) armaB18();
  if (que == 3 && x18(X_SUELTO | X_SUB)) sondas18();
  msVert_ += msSince(t0);
  cpuv_ = !lleno18_;
}
bool achica18_[2] = {false, false};
bool armaA18(int s) {
  min18_ = P_.minimos(P_.juego);
  // (diagnóstico, vkDbg 2^30: empiezan en 64 KB, para probar que crecen)
  if ((Engine::get().cfg.vkDbg & (1 << 30)) && !achica18_[s]) {
    achica18_[s] = true;
    if (!achica18_[1 - s]) { FV_BYTES = 1u << 16; FV_IDX = 1u << 13; }
    D.free(bF_[s]); D.free(bG_[s]);
  }
  if (!bF_[s].b || bF_[s].size < FV_BYTES) {
    // (la GPU ya terminó con el cuadro anterior de este turno)
    D.free(bF_[s]); D.free(bG_[s]);
    bF_[s] = D.buffer(FV_BYTES, VK_BUFFER_USAGE_VERTEX_BUFFER_BIT);
    bG_[s] = D.buffer(FV_IDX * 2, VK_BUFFER_USAGE_INDEX_BUFFER_BIT);
  }
  fP_ = bF_[s].p; gP_ = reinterpret_cast<uint16_t *>(bG_[s].p);
  fB_ = 0; gN_ = grN_ = 0;
  lleno18_ = false;
  drMain_.clear(); drLow_.clear(); bandas_.clear();
  drPre_.assign(preRounds.size(), {});
  prims18_[0] = prims18_[1] = 0;
  auto marca = [&](std::vector<Dr18> &L, uint32_t k) { L.push_back({NONE, 0, k, 0}); };
  // lo desenfocado a baja resolución
  for (size_t r = 0; r < lowRuns.size(); r++) {
    LowRun &R = lowRuns[r];
    marca(drLow_, static_cast<uint32_t>(r));
    Dst18 Q;
    Q.k = R.den; Q.ox = R.rx + 1 - R.x0 * R.den; Q.oy = R.ry + 1 - R.y0 * R.den; Q.W = lowW; Q.H = lowH;
    if (R.fondo) {
      const size_t d0 = drLow_.size();
      fondo18(drLow_, R.ranges[0], R.ranges[1], Q, R.opacos);
      if (x18(X_FBANDAS | X_FTAPADO)) bandas18(d0, R);
      continue;
    }
    if (!R.g) return false;
    PostGeo &g = *R.g;
    auto [a, b] = opsIn(g, R.ranges[0], R.ranges[1]);
    for (size_t q = a; q < b; q++) {
      Item it;
      it.first = g.ops[q].i0; it.count = g.ops[q].i1 - g.ops[q].i0; it.feat = exactKey(g, g.ops[q], R.mode, -1);
      it.g = &g; it.o = &g.ops[q]; it.mode = R.mode;
      item18(drLow_, it, Q);
    }
  }
  // las capas armadas antes
  for (size_t r = 0; r < preRounds.size() && r < preItems.size(); r++) {
    Dst18 Q;
    Q.W = VLP_W; Q.H = VLP_H;
    const std::vector<Item> &IT = preItems[r];
    for (size_t q = 0; q < IT.size(); q++) {
      const Item &it = IT[q];
      if (it.mark >= 0) {
        const Seg &sg = preRounds[r][it.mark];
        marca(drPre_[r], static_cast<uint32_t>(it.mark));
        Q.k = sg.g->dpr; Q.ox = -static_cast<double>(static_cast<int>(sg.first)); Q.oy = -static_cast<double>(static_cast<int>(sg.count));
        if (x18(X_LPRIM)) {
          size_t e = q + 1;
          while (e < IT.size() && IT[e].mark < 0 && IT[e].o == IT[q + 1].o) e++;
          const size_t m = drPre_[r].size() - 1;
          zona18(sg);
          const bool ok = e > q + 1 && prim18(drPre_[r], IT, q + 1, e, Q);
          prims18_[ok ? 0 : 1]++;
          if (ok) { drPre_[r][m].vb = 1; q = e - 1; }
          else {
            drPre_[r].resize(m + 1);
            if (x18(X_LCERO) && min18_ && !lleno18_) {
              const uint32_t f0 = (1u << SRC_SOLID) | FT_EXACT_ | vkc::FT_NB_;
              for (size_t z = 0; z < zonaN_; z++) if (!cero18(drPre_[r], zona18_[z], f0, Q)) break;
              drPre_[r][m].vb = 1;
            }
          }
        }
        continue;
      }
      item18(drPre_[r], it, Q);
    }
  }
  return true;
}
// la pasada principal: el Fondo y los posts
void armaB18() {
  Dst18 Q;
  Q.k = Engine::get().dpr; Q.W = sw.ext.width; Q.H = sw.ext.height;
  for (const FC &f : fondoCmds) fondo18(drMain_, f.first, f.count, Q, f.opaco ? f.count : 0);
  tapa18(Q);
  if (!tapaOn_) {
    for (const Item &it : mainItems) { if (it.gem && it.gem->rn) itemT18(drMain_, it, Q, it.gem->r, it.gem->rn); else item18(drMain_, it, Q); }
    return;
  }
  for (const Item &it : mainItems) {
    const Op18T &T = ot18_[it.o->ti];
    if (it.gem && it.gem->rn) { if (T.st != 2) itemT18(drMain_, it, Q, it.gem->r, it.gem->rn); }
    else if (it.gem) { if (T.st != 2) item18(drMain_, it, Q); }
    else if (T.st == 1) itemT18(drMain_, it, Q, rt18_.data() + T.r0, T.rn);
    else if (T.st == 0) item18(drMain_, it, Q);
  }
}
// (los programas de este cuadro, sin armar la clave ni buscarla en la tabla grande en cada cambio)
struct Pc18 { uint32_t f = NONE; int rc = -1; VkPipeline p = VK_NULL_HANDLE; uint64_t last = 0; };  // (last: el número del programa, para el mapa)
Pc18 pc18_[64];
uint64_t pcF18_ = ~0ull;
VkDeviceSize vbL18_ = ~0ull;  // (desde dónde está ligado el buffer de vértices en esta pasada)
void abrePas18(VkCommandBuffer c, int s) {
  vkCmdBindIndexBuffer(c, bG_[s].b, 0, VK_INDEX_TYPE_UINT16);
  vbL18_ = ~0ull;
  if (pcF18_ != fno) { for (Pc18 &e : pc18_) e = Pc18(); pcF18_ = fno; }
}
VkPipeline prog18(vkc::RC rc, uint32_t f) {
  Pc18 &e = pc18_[((f ^ (f >> 7) ^ (f >> 13)) + static_cast<uint32_t>(rc) * 21u) & 63u];
  if (e.f != f || e.rc != static_cast<int>(rc)) {
    const VkPipeline p = P_.get(D, rc, vkc::PK_FV, 0, false, false, false, f);
    e = {f, static_cast<int>(rc), p, P_.last};
  }
  P_.last = e.last;
  return e.p;
}
void dibuja18(VkCommandBuffer c, int s, vkc::RC rc, const Dr18 &d, uint32_t &cur) {
  if (!d.n) return;
  if (d.feat != cur) {
    const uint32_t pg = d.feat >> 24, f = (d.feat & 0xFFFFFFu) | (rc == vkc::RC_MAIN0 && x18(X_NB) ? vkc::FT_NB_ : 0u);
    if (min18_ && (cur == NONE || ((d.feat & (1u << SRC_LAYER)) && pg != pgFV_))) {
      pgFV_ = (d.feat & (1u << SRC_LAYER)) ? pg : 0;
      vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.layFV, 0, 1, &(x18(X_LNEAR) ? setFVn_ : setFV_)[s][pgFV_], 0, nullptr);
    }
    if (cur == NONE || ((cur ^ d.feat) & 0xFFFFFFu)) { vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, prog18(rc, f)); fc_.feats++; }
    cur = d.feat;
  }
  const uint32_t st = paso18(d.feat);
  const bool justo = x18(X_LIGA) && d.vb % st == 0;
  const VkDeviceSize off = justo ? 0 : d.vb;
  if (off != vbL18_) { vkCmdBindVertexBuffers(c, 0, 1, &bF_[s].b, &off); vbL18_ = off; }
  mB18(c, d.n);
  vkCmdDrawIndexed(c, d.n, 1, d.i0, justo ? static_cast<int32_t>(d.vb / st) : 0, 0);
  mE18(c);
  fc_.calls++;
  fc_.idx += static_cast<int>(d.n);
}
#include "SpikeVk18T.h"
