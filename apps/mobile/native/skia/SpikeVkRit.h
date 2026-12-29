// Decimoquinta prueba (docs/tecnologia.md, "Los posts a su propio ritmo"): cada post renueva sus animaciones a 120, 90, 80
// o 60 (vritmo). Este archivo se incluye adentro de la clase VkR (SpikeVk.h), antes de buildFrame.
//
// Un post a 120 se dibuja como siempre. Uno a menos va a una textura: cada renovación se pinta de a partes parejas en los
// cuadros que tiene (a 60, la mitad en cada uno), con las matrices de un solo momento (el del cuadro en que se va a ver), y
// en cada cuadro se copia la última que está entera, corrida un número entero de píxeles y con el desvanecido corregido.
// Dos juegos de páginas: mientras se ve lo de uno, se pinta en el otro.
//
// El trabajo se cuenta en doceavos de una renovación: a 60 se pintan 6 por cuadro, a 80, 8 y a 90, 9 (lo que sobra de una
// empieza la siguiente). Así cada renovación se termina como mucho en el cuadro que sigue al que la empezó, y se ve uno
// o dos cuadros.
static constexpr int RP_W = 2176, RP_H = 3072, RP_COL = 1088, RP_PG = 2;
struct RInst {
  PostGeo g;              // (la geometría del post, con sus propios nodos y su propio lugar en Posts)
  std::vector<float> ne;  // sus matrices, quietas
  bool valid = false;
  int pg = -1, x = 0, y = 0, painted = 0;
  SkIRect reg = SkIRect::MakeEmpty(), box = SkIRect::MakeEmpty();  // px (de su escala): lo pintado, y todo lo suyo sin recortar
  double top = 0, foc = 1, cost = 0;
  std::vector<std::pair<double, uint32_t>> cuts;  // (lo que cuesta hasta acá, el índice donde se puede cortar)
  // (la copia de este cuadro)
  int sh = 0;
  float al = 1;
  uint64_t doneF = 0, hash = 0;
};
struct RPost {
  int i = 0, rate = 0, gen = -1, ver = -1;
  RInst in[2];
  int cur = 0, shown = -1, pos = 0;
  uint64_t seen = 0, cF = 0;
  double chgMs = -1e9, C = 0, dist = 0, area = 0;
  bool on = false, tex = false;
};
struct MainE { PostGeo *g; RInst *r; };
struct RPaint {
  RInst *r = nullptr;
  bool first = false;
  std::vector<Seg> segs;
  std::vector<Item> items;
};
std::vector<MainE> mainOrd_;
std::deque<RPaint> ritPaints_;
std::unordered_map<int, RPost> rps_;
vkc::Img postImg_[2][RP_PG];
VkFramebuffer fbPost_[2][RP_PG] = {};
VkDescriptorPool ritPool_ = VK_NULL_HANDLE;
VkDescriptorSetLayout ritSL_ = VK_NULL_HANDLE;
VkPipelineLayout ritPL_ = VK_NULL_HANDLE;
VkPipeline ritP_[2] = {};
VkSampler sampN_ = VK_NULL_HANDLE;
VkDescriptorSet ritSet_[2][RP_PG][2] = {};
bool ritOn_ = false, ritFast_ = false;
VkRenderPass ritRpD_[4] = {};  // (diagnóstico: cargar sin guardar, ninguna de las dos, guardar sin cargar, limpiar sin guardar)
bool ritStill_ = false;   // (verificación) sin predecir: el tiempo y el scroll están quietos
int ritForce_ = 0;        // (verificación) 1 a 4: los ritmos rotan entre los posts
uint64_t ritF_ = 0;
double ritY_ = -1, ritV_ = 0, ritWork_ = 0, ritW_[2] = {0, 0}, ritT_ = 0;
double ritVa_ = 0, ritVm_ = 0;  // (promediado y lo más rápido de hace poco, dp por cuadro)
// el control: lo que tardó la GPU en los últimos cuadros, el costo del trabajo (ms por pantalla pintada de peso 1) y cuánto
// se aparta lo medido de esa cuenta (RK_*: medidos en el celular, sin nada más corriendo)
static constexpr double RK_F = 1.9, RK_D = 0.36, RK_W = 0.51, RK_C = 1.0;
// lo que cuesta por cuadro un post de costo C a un ritmo: directo a la pantalla, o por su textura (pintar su parte y copiarla)
static double ritMsOf(double C, double area, int rate) { return rate >= 120 ? RK_D * C : RK_W * C * rate / 120.0 + RK_C * area; }
double ritG_[4] = {0, 0, 0, 0}, ritS_ = 1;
int ritGN_ = 0, ritUpN_ = 0;
uint64_t ritChgF_ = 0;

// ---------- lo que cuesta un post ----------
// Cada operación: el área de su caja en la pantalla (recortada por la ventana, la tarjeta y sus contenedores) por el peso de
// su variante. Devuelve el total (en pantallas), todo lo que ocupa (box, dp) y dónde se puede cortar el orden de pintado:
// solo entre elementos de afuera, nunca adentro de una capa ni de un tramo a baja resolución
double ritCost(PostGeo &g, SkRect *boxO, std::vector<std::pair<double, uint32_t>> *cuts) {
  Engine &E = Engine::get();
  Prog &P = *g.P;
  const float top = static_cast<float>(g.top);
  const SkRect win = SkRect::MakeLTRB(0, static_cast<float>(g.wT), E.vw, static_cast<float>(g.wB));
  const double scr = static_cast<double>(E.vw) * E.vh;
  auto bounds = [&](const Quad4 &q) {
    double a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9;
    for (int k = 0; k < 4; k++) { a0 = std::min(a0, q.x[k]); a1 = std::max(a1, q.x[k]); b0 = std::min(b0, q.y[k]); b1 = std::max(b1, q.y[k]); }
    return SkRect::MakeLTRB(static_cast<float>(a0 - 1), static_cast<float>(b0 - 1) + top, static_cast<float>(a1 + 1), static_cast<float>(b1 + 1) + top);
  };
  SkRect card = SkRect::MakeEmpty();
  if (g.card[2] > g.card[0] && g.card[3] > g.card[1]) card = bounds(quadOf(P.post0, g.card[0], g.card[1], g.card[2], g.card[3]));
  struct Open { uint32_t e; size_t q; SkRect u; bool low; };
  std::vector<Open> st;
  std::vector<double> c(g.ops.size(), 0);
  SkRect box = SkRect::MakeEmpty();
  auto areaOf = [&](SkRect r) { return r.intersect(win) ? static_cast<double>(r.width()) * r.height() / scr : 0.0; };
  auto close = [&](uint32_t at) {
    while (!st.empty() && at >= st.back().e) {
      const Open o = st.back();
      st.pop_back();
      c[o.q] = areaOf(o.u) * (o.low ? 1.0 : 1.6);  // (la capa: además de copiarla, limpiar y guardar su lugar en la página)
      if (!st.empty()) st.back().u.join(o.u);
    }
  };
  Quad4 cq[3];
  for (size_t q = 0; q < g.ops.size(); q++) {
    const OpI &o = g.ops[q];
    close(o.i0);
    if (o.i1 <= o.i0) continue;
    if (o.kind == K_LAY || o.kind == K_LOW) {
      st.push_back({o.kind == K_LAY ? g.lays[o.sub].in1 : g.lows[o.sub].in1, q, SkRect::MakeEmpty(), o.kind == K_LOW});
      continue;
    }
    SkRect r;
    if (!opBounds(g, o.k * OPS, r, true)) continue;
    if ((o.fl & F_CARD) && !card.isEmpty() && !r.intersect(card)) continue;
    const int nq = contQ(g, o, cq);
    bool out = false;
    for (int k = 0; k < nq && !out; k++) out = !r.intersect(bounds(cq[k]));
    if (out) continue;
    box.join(r);
    double w = o.kind == K_FAN ? 0.8 : (o.fl & F_A8) ? 1.0 : 1.15;
    if (o.kind <= K_K && !(o.fl & F_A8) && o.node >= 0 && g.ne[o.node * ST + ((o.fl & F_IN) ? 16 : 15)] != 0) w += 0.35;
    w += 0.35 * nq;
    bool low = false;
    for (const Open &x : st) low = low || x.low;
    c[q] = areaOf(r) * w * (low ? 1.0 / 16 : 1.0);
    if (!st.empty()) st.back().u.join(r);
  }
  close(NONE);
  double sum = 0;
  uint32_t end = 0;
  if (cuts) cuts->clear();
  for (size_t q = 0; q < g.ops.size(); q++) {
    const OpI &o = g.ops[q];
    if (cuts && o.i0 >= end) cuts->push_back({sum, o.i0});
    if (o.kind == K_LAY) end = std::max(end, g.lays[o.sub].in1);
    if (o.kind == K_LOW) end = std::max(end, g.lows[o.sub].in1);
    sum += c[q];
  }
  if (boxO) *boxO = box;
  return sum;
}

// ---------- las texturas ----------
bool ritImg(int set, int pg) {
  if (postImg_[set][pg].i) return true;
  vkc::Img I = D.image(VK_FORMAT_R8G8B8A8_UNORM, RP_W, RP_H, 1, RT_, VK_IMAGE_ASPECT_COLOR_BIT);
  if (!I.i) return false;
  fresh(I);
  postImg_[set][pg] = I;
  fbPost_[set][pg] = vkc::makeFB(D, rpOffLoad, {I.v}, RP_W, RP_H);
  ritPipes();
  for (int k = 0; k < 2; k++) {
    VkDescriptorSetAllocateInfo da{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO};
    da.descriptorPool = ritPool_;
    da.descriptorSetCount = 1;
    da.pSetLayouts = &ritSL_;
    VKC(vkAllocateDescriptorSets(D.d, &da, &ritSet_[set][pg][k]));
    VkDescriptorImageInfo ii{k ? samp : sampN_, I.v, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkWriteDescriptorSet w{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
    w.dstSet = ritSet_[set][pg][k];
    w.descriptorCount = 1;
    w.descriptorType = VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER;
    w.pImageInfo = &ii;
    vkUpdateDescriptorSets(D.d, 1, &w, 0, nullptr);
  }
  return true;
}
double ritMB() const {
  double b = 0;
  for (auto &a : postImg_) for (auto &I : a) b += I.bytes / 1048576.0;
  return b;
}
// (cambió el formato de la pantalla: los pipelines de la copia se arman de nuevo)
void ritPasses() { ritP_[0] = ritP_[1] = VK_NULL_HANDLE; }
void ritPipes() {
  if (!ritSL_) {
    VkDescriptorSetLayoutBinding b{0, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1, VK_SHADER_STAGE_FRAGMENT_BIT, nullptr};
    VkDescriptorSetLayoutCreateInfo lc{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO};
    lc.bindingCount = 1;
    lc.pBindings = &b;
    VKC(vkCreateDescriptorSetLayout(D.d, &lc, nullptr, &ritSL_));
    VkPushConstantRange pr{VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, 64};
    VkPipelineLayoutCreateInfo pl{VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO};
    pl.setLayoutCount = 1;
    pl.pSetLayouts = &ritSL_;
    pl.pushConstantRangeCount = 1;
    pl.pPushConstantRanges = &pr;
    VKC(vkCreatePipelineLayout(D.d, &pl, nullptr, &ritPL_));
    VkDescriptorPoolSize ps{VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 16};
    VkDescriptorPoolCreateInfo pc{VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO};
    pc.maxSets = 16;
    pc.poolSizeCount = 1;
    pc.pPoolSizes = &ps;
    VKC(vkCreateDescriptorPool(D.d, &pc, nullptr, &ritPool_));
    VkSamplerCreateInfo sc{VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO};
    sc.magFilter = sc.minFilter = VK_FILTER_NEAREST;
    sc.mipmapMode = VK_SAMPLER_MIPMAP_MODE_NEAREST;
    sc.addressModeU = sc.addressModeV = sc.addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    VKC(vkCreateSampler(D.d, &sc, nullptr, &sampN_));
  }
  if (ritP_[0]) return;
  ritP_[0] = ritPipe(rpMain0);
  ritP_[1] = ritPipe(rpMain);
}
VkPipeline ritPipe(VkRenderPass rp) {
  const snvk::SpvE *ev = vkc::spvOf("copy_vert"), *ef = vkc::spvOf("copy_frag");
  VkShaderModule mv = D.shader(ev->p, ev->sz), mf = D.shader(ef->p, ef->sz);
  VkPipelineShaderStageCreateInfo st[2]{};
  st[0].sType = st[1].sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
  st[0].stage = VK_SHADER_STAGE_VERTEX_BIT; st[0].module = mv; st[0].pName = "main";
  st[1].stage = VK_SHADER_STAGE_FRAGMENT_BIT; st[1].module = mf; st[1].pName = "main";
  VkPipelineVertexInputStateCreateInfo vi{VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO};
  VkPipelineInputAssemblyStateCreateInfo ia{VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO};
  ia.topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
  VkPipelineViewportStateCreateInfo vp{VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO};
  vp.viewportCount = 1;
  vp.scissorCount = 1;
  VkPipelineRasterizationStateCreateInfo rs{VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO};
  rs.polygonMode = VK_POLYGON_MODE_FILL;
  rs.cullMode = VK_CULL_MODE_NONE;
  rs.lineWidth = 1;
  VkPipelineMultisampleStateCreateInfo ms{VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO};
  ms.rasterizationSamples = VK_SAMPLE_COUNT_1_BIT;
  VkPipelineColorBlendAttachmentState cb{};
  cb.blendEnable = VK_TRUE;
  cb.srcColorBlendFactor = cb.srcAlphaBlendFactor = VK_BLEND_FACTOR_ONE;
  cb.dstColorBlendFactor = cb.dstAlphaBlendFactor = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA;
  cb.colorBlendOp = cb.alphaBlendOp = VK_BLEND_OP_ADD;
  cb.colorWriteMask = 0xF;
  VkPipelineColorBlendStateCreateInfo bl{VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO};
  bl.attachmentCount = 1;
  bl.pAttachments = &cb;
  VkPipelineDepthStencilStateCreateInfo ds{VK_STRUCTURE_TYPE_PIPELINE_DEPTH_STENCIL_STATE_CREATE_INFO};
  VkDynamicState dyn[2] = {VK_DYNAMIC_STATE_VIEWPORT, VK_DYNAMIC_STATE_SCISSOR};
  VkPipelineDynamicStateCreateInfo dy{VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO};
  dy.dynamicStateCount = 2;
  dy.pDynamicStates = dyn;
  VkGraphicsPipelineCreateInfo gp{VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO};
  gp.stageCount = 2;
  gp.pStages = st;
  gp.pVertexInputState = &vi;
  gp.pInputAssemblyState = &ia;
  gp.pViewportState = &vp;
  gp.pRasterizationState = &rs;
  gp.pMultisampleState = &ms;
  gp.pDepthStencilState = &ds;
  gp.pColorBlendState = &bl;
  gp.pDynamicState = &dy;
  gp.layout = ritPL_;
  gp.renderPass = rp;
  VkPipeline out = VK_NULL_HANDLE;
  VKC(vkCreateGraphicsPipelines(D.d, VK_NULL_HANDLE, 1, &gp, nullptr, &out));
  vkDestroyShaderModule(D.d, mv, nullptr);
  vkDestroyShaderModule(D.d, mf, nullptr);
  return out;
}
// un lugar de h px de alto en las páginas del juego b: el más arriba de la primera columna que tenga lugar
// (134217728) lo que se pinta en un cuadro, en una sola pasada: las dos texturas de cada post van en las mismas páginas
static bool ritJoin() { return (Engine::get().cfg.vkDbg & 134217728) != 0; }
int ritSetOf(const RInst &X) { return ritJoin() || &X == &rps_[X.g.P->i].in[0] ? 0 : 1; }
bool ritPlace(int b, RInst &X, int h) {
  if (h > RP_H) return false;
  std::vector<const RInst *> occ;
  for (auto &kv : rps_)
    for (int q = 0; q < 2; q++)
      if ((q == b || ritJoin()) && kv.second.in[q].valid && kv.second.in[q].pg >= 0 && &kv.second.in[q] != &X) occ.push_back(&kv.second.in[q]);
  for (int pg = 0; pg < RP_PG; pg++)
    for (int c = 0; c < 2; c++) {
      const int x = c * RP_COL;
      int y = 0;
      for (bool moved = true; moved && y + h <= RP_H;) {
        moved = false;
        for (const RInst *o : occ)
          if (o->pg == pg && o->x == x && y < o->y + o->reg.height() + 2 && o->y < y + h + 2) { y = o->y + o->reg.height() + 2; moved = true; }
      }
      if (y + h > RP_H) continue;
      if (!ritImg(ritJoin() ? 0 : b, pg)) return false;
      X.pg = pg; X.x = x; X.y = y;
      return true;
    }
  return false;
}

// ---------- soltar ----------
void ritFree(RInst &X) {
  X.valid = false;
  X.pg = -1;
  if (!X.g.inst) return;
  const uint32_t n = X.g.nOff, nn = X.g.nN;
  const int sl = X.g.slot;
  defer([this, n, nn, sl] {
    if (n != NONE) aN.put(n, nn);
    if (sl >= 0) aP.put(static_cast<uint32_t>(sl), 1);
  });
  X.g = PostGeo();
}
void ritFree(RPost &R) {
  for (auto &X : R.in) ritFree(X);
  R.shown = -1;
  R.pos = 0;
  R.gen = R.ver = -1;
}
void ritDrop(int i) {
  auto it = rps_.find(i);
  if (it == rps_.end()) return;
  ritFree(it->second);
  rps_.erase(it);
}
void ritReset() {
  for (auto &kv : rps_) ritFree(kv.second);
  rps_.clear();
  ritY_ = -1;
  ritV_ = ritVa_ = ritVm_ = 0;
  ritGN_ = ritUpN_ = 0;
  ritS_ = 1;
  ritFast_ = false;
}

// ---------- una renovación ----------
// Empieza una en la textura b: las matrices del cuadro en que se va a ver (d cuadros más adelante), con el scroll que va a
// tener a la velocidad de ahora, y su lugar en la página
bool ritStart(RPost &R, int b, Prog &pr, const PostGeo &base, double y, double tIn, int d) {
  Engine &E = Engine::get();
  RInst &X = R.in[b];
  PostGeo &g = X.g;
  if (!g.inst || g.P != &pr || g.gen != pr.gen || g.ver != pr.geomVer || g.vOff != base.vOff) {
    ritFree(X);
    const uint32_t n = aN.get(base.nN), sl = aP.get(1);
    if (n == NONE || sl == NONE) {
      if (n != NONE) aN.put(n, base.nN);
      if (sl != NONE) aP.put(sl, 1);
      return false;
    }
    g = base;
    g.inst = true;
    g.nBase = base.nOff; g.slotBase = base.slot;
    g.nOff = n; g.slot = static_cast<int>(sl);
  }
  X.valid = false;
  X.pg = -1;
  X.painted = 0;
  X.doneF = 0;
  const int i = R.i, n = static_cast<int>(E.rs.size() / 2);
  const double vh = E.vh, H = E.rs[2 * i + 1] - E.rs[2 * i];
  const double yp = ritStill_ ? y : std::max(0.0, std::round((y + ritVa_ * d) * E.dpr) / E.dpr);
  const double t = E.cfg.frozen ? 0 : ritStill_ ? tIn : tIn + d / std::max(1.0, E.cfg.hz);
  const FondoAt f = fondoAt(E.rs.data(), n, yp + vh / 2, vh);
  const double p = slotP(yp, vh, E.rs[2 * i], H);
  g.top = X.top = E.rs[2 * i] - yp;
  g.focus = X.foc = E.cfg.vdesvRef ? 1 : focusOf(std::fabs(p));
  g.aw = f.i == i ? (f.j < 0 ? 1 : 1 - f.t) : f.j == i ? f.t : 0;
  const int nn = pr.nodes();
  X.ne.resize(static_cast<size_t>(nn) * ST);
  for (int k = 0; k < nn; k++) evalNode(k, pr.N.data(), pr.A.data(), t, p, pr.post0, X.ne.data());
  E.cnt.nodes += nn;
  g.ne = X.ne.data();
  g.dpr = E.cfg.vrapido && ritFast_ ? E.dpr * 0.8 : E.dpr;
  // (la franja: lo que se desliza en el cuadro de más en que se ve, y media vez más por si se acelera)
  const double e = ritVm_ * 1.5 + 8;
  // (quieto, 32 dp arriba: así lo desenfocado a baja resolución cae en los mismos texels que en la pantalla)
  g.wT = ritVa_ < 0 ? -e : ritVa_ == 0 ? -32 : -8;
  g.wB = vh + (ritVa_ > 0 ? e : 8);
  SkRect bx;
  X.cost = ritCost(g, &bx, &X.cuts);
  R.C = X.cost;
  R.cF = ritF_;
  const double q = g.dpr;
  auto I = [](double v) { return static_cast<int>(std::max(-1e8, std::min(1e8, v))); };
  X.box = SkIRect::MakeLTRB(I(std::floor(bx.fLeft * q)), I(std::floor(bx.fTop * q)), I(std::ceil(bx.fRight * q)), I(std::ceil(bx.fBottom * q)));
  X.reg = X.box;
  if (X.reg.isEmpty() || !X.reg.intersect(SkIRect::MakeLTRB(0, I(std::floor(g.wT * q)), I(std::ceil(E.vw * q)), I(std::ceil(g.wB * q))))) X.reg = SkIRect::MakeEmpty();
  // (si no entra, se recorta la franja, que está del lado hacia donde se mueve: nunca lo que se ve)
  if (X.reg.height() > RP_H) { if (ritVa_ < 0) X.reg.fTop = X.reg.fBottom - RP_H; else X.reg.fBottom = X.reg.fTop + RP_H; }
  if (!X.reg.isEmpty() && !ritPlace(b, X, X.reg.height())) return false;
  X.valid = true;
  return true;
}
uint32_t ritAt(const RInst &X, int f12) const {
  // (diagnóstico: el corte de cada post, de rit.cfg: "post índice" por línea)
  if ((Engine::get().cfg.vkDbg & 1048576) && f12 > 0 && f12 < 12) {
    if (FILE *f = std::fopen("/sdcard/Android/data/com.soulnet.spike3/files/rit.cfg", "r")) {
      int po = 0, ix = 0, got = -1;
      while (std::fscanf(f, "%d %d", &po, &ix) == 2) if (po == X.g.P->i) got = ix;
      std::fclose(f);
      if (got >= 0) {
        uint32_t best = X.g.iOff;
        for (const auto &c : X.cuts) if (std::llabs(static_cast<long long>(c.second) - X.g.iOff - got) < std::llabs(static_cast<long long>(best) - X.g.iOff - got)) best = c.second;
        return best;
      }
    }
  }
  if (f12 <= 0) return X.g.iOff;
  if (f12 >= 12 || X.cuts.empty()) return X.g.iOff + X.g.iN;
  const double w = X.cost * f12 / 12;
  size_t best = 0;
  for (size_t k = 1; k < X.cuts.size(); k++)
    if (std::fabs(X.cuts[k].first - w) < std::fabs(X.cuts[best].first - w)) best = k;
  return X.cuts[best].second;
}
// pinta los doceavos [a, b) de una renovación en este cuadro
void ritPaint(RInst &X, int a, int b, int s) {
  PostGeo &g = X.g;
  Prog &P = *g.P;
  if (X.painted != a) fc_.n9[N15_INCOMP] += 1;
  X.painted = b;
  if (b == 12) X.doneF = ritF_;
  g.rA = ritAt(X, a);
  g.rB = ritAt(X, b);
  if (X.reg.isEmpty() || (a > 0 && g.rB <= g.rA)) return;
  ritPaints_.push_back(RPaint());
  ritPaints_.back().r = &X;
  ritPaints_.back().first = a == 0;
  ritWork_ += X.cost * (b - a) / 12;
  fc_.n9[N15_PAINTS] += 1;
  const int nn = P.nodes();
  for (int k = 0; k < nn; k++) writeNode(s, g.nOff + k, X.ne.data() + k * ST, 1);
  float post0[ST];
  std::memset(post0, 0, sizeof post0);
  std::memcpy(post0, P.post0, 6 * 4);
  std::memcpy(post0 + 6, P.post0, 6 * 4);
  post0[12] = post0[13] = post0[14] = 1;
  writeNode(s, g.nOff + nn, post0, 1);
  fc_.nodes += nn + 1;
  vis.push_back(&g);
}
int ritShift(const RInst &X, double top) const { return static_cast<int>(std::lround((top - X.top) * Engine::get().dpr)); }
// si lo pintado, corrido, cubre todo lo del post que cae en la pantalla
bool ritCovers(const RInst &X, double top) const {
  Engine &E = Engine::get();
  const double k = E.dpr / X.g.dpr;
  const int sh = ritShift(X, top);
  // (en px de la pantalla; con la escala chica, medio píxel de margen)
  SkIRect need = SkIRect::MakeLTRB(static_cast<int>(std::floor(X.box.fLeft * k)), static_cast<int>(std::floor(X.box.fTop * k)) + sh, static_cast<int>(std::ceil(X.box.fRight * k)), static_cast<int>(std::ceil(X.box.fBottom * k)) + sh);
  if (X.box.isEmpty() || !need.intersect(SkIRect::MakeWH(static_cast<int>(std::ceil(E.vw * E.dpr)), static_cast<int>(std::ceil(E.vh * E.dpr))))) return true;
  if (X.reg.isEmpty()) return false;
  const int m = k > 1.001 ? 1 : 0;
  const SkIRect have = SkIRect::MakeLTRB(static_cast<int>(std::floor(X.reg.fLeft * k)) - m, static_cast<int>(std::floor(X.reg.fTop * k)) + sh - m, static_cast<int>(std::ceil(X.reg.fRight * k)) + m, static_cast<int>(std::ceil(X.reg.fBottom * k)) + sh + m);
  return have.contains(need);
}
bool ritShows(const RInst &X, double top, double foc) const {
  return X.valid && X.foc >= 0.05 && foc / X.foc <= 1.5 && ritCovers(X, top);
}

// ---------- el ritmo de cada post ----------
static int ritDown(int r) { return r >= 120 ? 90 : r == 90 ? 80 : 60; }
static int ritUp(int r) { return r <= 60 ? 80 : r == 80 ? 90 : 120; }
void ritGpu(double ms, double w) {
  if (!ritOn_ || snapping || w <= 0) return;
  ritG_[ritGN_++ & 3] = ms;
  const double r = ms / (RK_F + RK_W * w);
  ritS_ += 0.04 * (std::max(0.4, std::min(2.5, r)) - ritS_);
}
double ritMean() const {
  const int n = std::min(ritGN_, 4);
  double t = 0;
  for (int k = 0; k < n; k++) t += ritG_[k];
  return n ? t / n : RK_F;
}
void ritSet(RPost &R, int rate, double now) {
  if (R.rate == rate) return;
  R.rate = rate;
  R.chgMs = now;
  ritChgF_ = ritF_;
  ritUpN_ = 0;
  fc_.n9[N15_CHG] += 1;
}
void ritCtl() {
  if (Engine::get().cfg.vritmo != 1 || ritGN_ < 4) return;
  const double now = Engine::nowMs(), mean = ritMean();
  std::vector<RPost *> v;
  for (auto &kv : rps_) if (kv.second.seen == ritF_ - 1) v.push_back(&kv.second);
  // bajar, enseguida (lo medido llega dos cuadros después: se espera a ver el efecto del cambio anterior)
  if (mean > 7.5) {
    ritUpN_ = 0;
    if (ritF_ - ritChgF_ < 7) return;
    RPost *b = nullptr;
    for (RPost *R : v)
      if (R->rate > 60 && now - R->chgMs >= 250 && (!b || R->C > b->C)) b = R;
    if (b) ritSet(*b, ritDown(b->rate), now);
    return;
  }
  // subir, despacio, el del centro primero
  RPost *u = nullptr;
  for (RPost *R : v)
    if (R->rate < 120 && (!u || R->dist < u->dist)) u = R;
  if (!u) { ritUpN_ = 0; return; }
  const int r = ritUp(u->rate);
  const double pred = mean + ritS_ * (ritMsOf(u->C, u->area, r) - ritMsOf(u->C, u->area, u->rate));
  ritUpN_ = pred < 6.5 ? ritUpN_ + 1 : 0;
  if (ritUpN_ >= 30 && now - u->chgMs >= 250) ritSet(*u, r, now);
}
// el ritmo con el que entra un post: por lo que va a costar entero en la pantalla
int ritEnter(Prog &pr, PostGeo &g, double y, double t, int i) {
  Engine &E = Engine::get();
  const double H = E.rs[2 * i + 1] - E.rs[2 * i];
  E.evalPost(pr, t, slotP(y, E.vh, E.rs[2 * i], H));
  g.ne = pr.ne.data();
  g.dpr = E.dpr;
  g.top = H < E.vh ? (E.vh - H) / 2 : 0;
  g.wT = 0;
  g.wB = E.vh;
  const double C = ritCost(g, nullptr, nullptr), mean = ritMean();
  for (int r : {120, 90, 80})
    if (mean + ritS_ * ritMsOf(C, 1, r) <= 7) return r;
  return 60;
}

// ---------- el cuadro ----------
void ritBegin(double y, double tIn, bool snap) {
  Engine &E = Engine::get();
  const bool on = (E.cfg.vritmo != 0 || (E.cfg.vdesvRef && !E.cfg.vdesv && snap)) && itemPath() && (E.cfg.hz >= 110 || snap);
  if (!on) {
    if (ritOn_) ritReset();
    ritOn_ = false;
    ritWork_ = 0;
    return;
  }
  ritOn_ = true;
  ritF_++;
  (void)tIn;
  ritV_ = ritStill_ || ritY_ < 0 || std::fabs(y - ritY_) > 400 ? 0 : y - ritY_;
  ritY_ = y;
  // (un cuadro perdido deja uno quieto y el siguiente con el doble: el avance, promediado, y la franja, con lo más rápido
  // de hace poco. Con lo de un solo cuadro no alcanzaba, y el post se pintaba entero otra vez)
  if (ritV_ == 0 && ritVm_ < 0.5) { ritVa_ = 0; ritVm_ = 0; }
  else { ritVa_ += 0.4 * (ritV_ - ritVa_); ritVm_ = std::max(std::fabs(ritV_), ritVm_ * 0.92); }
  if (ritStill_) { ritVa_ = 0; ritVm_ = 0; }
  const double sp = std::fabs(ritVa_) * E.cfg.hz;
  if (sp > 1500) ritFast_ = true;
  else if (sp < 800) ritFast_ = false;
  ritWork_ = 0;
  ritT_ = 0;
  // (la primera de cada juego, antes de que haga falta)
  if (!postImg_[0][0].i) { ritImg(0, 0); ritImg(1, 0); }
  if (!snap) ritCtl();
}
// true: el post i va por su textura en este cuadro; false: se dibuja directo (a 120, o porque no entra)
bool ritPost(int i, Prog &pr, double y, double tIn, int s, bool on) {
  Engine &E = Engine::get();
  const auto t0 = Clock::now();
  RPost &R = rps_[i];
  R.i = i;
  R.seen = ritF_;
  R.on = on;
  if (E.cfg.vdesvRef) desvPosts_.push_back({(E.rs[2 * i] - y) * E.dpr, (E.rs[2 * i + 1] - y) * E.dpr, focusOf(std::fabs(slotP(y, E.vh, E.rs[2 * i], E.rs[2 * i + 1] - E.rs[2 * i])))});
  R.tex = false;
  PostGeo *base = geo(pr);
  if (!base) return true;
  const double H = E.rs[2 * i + 1] - E.rs[2 * i], top = E.rs[2 * i] - y;
  const double foc = focusOf(std::fabs(slotP(y, E.vh, E.rs[2 * i], H)));
  R.dist = std::fabs(top + H / 2 - E.vh / 2);
  static constexpr int RT4[4] = {120, 90, 80, 60};
  // (decimosexta prueba, vdesvRef) los desvanecidos, enteros en su textura y copiados con su opacidad
  if (E.cfg.vdesvRef) R.rate = foc < 0.999 ? 60 : 120;
  else if (E.cfg.vritmo != 1) R.rate = E.cfg.vritmo;
  else if (snapping) R.rate = RT4[(i + ritForce_) & 3];
  else if (!R.rate) R.rate = ritEnter(pr, *base, y, E.cfg.frozen ? 0 : tIn, i);
  if (snapping && ritForce_ && E.cfg.vritmo != 1) R.rate = RT4[(i + ritForce_) & 3];
  // (de vuelta a 120: cuando termina la renovación en curso)
  if (R.rate >= 120 && (R.pos == 0 || R.shown < 0)) {
    if (R.shown >= 0) ritFree(R);
    ritT_ += msSince(t0);
    return false;
  }
  // (67108864, diagnóstico: a 60, cada post entero cuadro por medio, los vecinos alternados, en lugar de medio post por cuadro)
  const int w = E.cfg.vkDbg & 524288 ? 12 : (E.cfg.vkDbg & 67108864) && R.rate == 60 ? ((ritF_ + static_cast<uint64_t>(i)) & 1 ? 12 : 0) : std::min(R.rate, 90) / 10;  // (524288, diagnóstico: sin partir)
  const bool changed = R.gen != pr.gen || R.ver != pr.geomVer;
  bool all = changed || R.shown < 0;
  if (!all && !ritShows(R.pos + w >= 12 ? R.in[R.cur] : R.in[R.shown], top, foc)) { all = true; fc_.n9[N15_FULLCOV] += 1; }
  if (all) {
    // entera, en este cuadro: recién aparece, cambió lo armado o lo pintado no alcanza
    fc_.n9[N15_FULL] += 1;
    R.pos = 0;
    if (!ritStart(R, R.cur, pr, *base, y, tIn, 0)) {
      fc_.n9[N15_NOFIT] += 1;
      ritFree(R);
      ritT_ += msSince(t0);
      return false;
    }
    R.gen = pr.gen;
    R.ver = pr.geomVer;
    ritPaint(R.in[R.cur], 0, 12, s);
    R.shown = R.cur;
    R.cur ^= 1;
  } else {
    int b = w;
    while (b > 0) {
      if (R.pos == 0) {
        if (R.rate >= 120) break;
        if (!ritStart(R, R.cur, pr, *base, y, tIn, b >= 12 ? 0 : 1)) { fc_.n9[N15_NOFIT] += 1; break; }
      }
      const int take = std::min(b, 12 - R.pos);
      ritPaint(R.in[R.cur], R.pos, R.pos + take, s);
      R.pos += take;
      b -= take;
      if (R.pos == 12) { R.shown = R.cur; R.cur ^= 1; R.pos = 0; }
    }
  }
  RInst &S = R.in[R.shown];
  if (S.painted != 12) fc_.n9[N15_INCOMP] += 1;
  if (!ritCovers(S, top)) fc_.n9[N15_BAD] += 1;
  S.sh = ritShift(S, top);
  S.al = static_cast<float>(foc / S.foc);
  R.tex = true;
  const double scr = static_cast<double>(E.vw) * E.dpr * E.vh * E.dpr, k = E.dpr / S.g.dpr;
  R.area = static_cast<double>(S.reg.width()) * S.reg.height() * k * k / scr;
  ritWork_ += R.area * RK_C / RK_W;
  fc_.n9[N15_COPIES] += 1;
  fc_.n9[N15_CPX] += R.area;
  mainOrd_.push_back({nullptr, &S});
  ritT_ += msSince(t0);
  return true;
}
void ritEnd(double y) {
  if (!ritOn_) return;
  (void)y;
  Engine &E = Engine::get();
  for (auto it = rps_.begin(); it != rps_.end();) {
    if (it->second.seen != ritF_) { ritFree(it->second); it = rps_.erase(it); }
    else ++it;
  }
  // (lo que cuestan los que van directo: cada 6 cuadros)
  const auto t0 = Clock::now();
  for (const MainE &M : mainOrd_) {
    if (!M.g) continue;
    auto it = rps_.find(M.g->P->i);
    if (it == rps_.end()) continue;
    RPost &R = it->second;
    if (!R.cF || ritF_ - R.cF >= 6) {
      M.g->wT = 0; M.g->wB = E.vh;
      SkRect bx;
      R.C = ritCost(*M.g, &bx, nullptr);
      R.area = bx.intersect(SkRect::MakeWH(E.vw, E.vh)) ? static_cast<double>(bx.width()) * bx.height() / (E.vw * E.vh) : 0;
      R.cF = ritF_;
    }
    ritWork_ += R.C * RK_D / RK_W;
  }
  fc_.n9[N15_MS] += ritT_ + msSince(t0);
}
void ritLog(Engine::FR &F) {
  F.rWork = static_cast<float>(ritWork_);
  if (!ritOn_) return;
  F.rMs = static_cast<float>(fc_.n9[N15_MS]);
  F.rFull = static_cast<int16_t>(fc_.n9[N15_FULL]);
  F.rNoFit = static_cast<int16_t>(fc_.n9[N15_NOFIT]);
  F.rChg = static_cast<int16_t>(fc_.n9[N15_CHG]);
  F.rBad = static_cast<int16_t>(fc_.n9[N15_BAD] + fc_.n9[N15_INCOMP]);
  F.rTex = 0;
  int n = 0;
  for (auto &kv : rps_) {
    const RPost &R = kv.second;
    for (auto &X : R.in) if (X.valid && X.pg >= 0) F.rTex++;
    if (!R.on || n >= 6) continue;
    F.rp[n][0] = static_cast<int16_t>(R.i);
    // (lo que de verdad hizo en este cuadro: a 120 si fue directo)
    F.rp[n][1] = static_cast<int16_t>(R.tex ? std::min(R.rate, 90) : 120);
    n++;
  }
  F.rpN = static_cast<int16_t>(n);
}

// ---------- grabar ----------
// lo que toca una parte, en su página
bool ritArea(const RPaint &R, SkIRect &out) const {
  const RInst &X = *R.r;
  const SkIRect all = SkIRect::MakeXYWH(X.x, X.y, X.reg.width(), X.reg.height());
  SkIRect area = all;
  if (!R.first && !(Engine::get().cfg.vkDbg & 262144)) {  // (262144, diagnóstico: el lugar entero)
    // (solo lo que tocan los elementos de esta parte: lo demás no se carga ni se guarda)
    SkRect u = SkRect::MakeEmpty();
    for (const Item &it : R.items) if (it.mark < 0) u.join(it.r);
    if (u.isEmpty()) return false;
    const double q = X.g.dpr;
    auto I = [](double v) { return static_cast<int>(std::max(-1e6, std::min(1e6, v))); };
    area = SkIRect::MakeLTRB(I(std::floor(u.fLeft * q)) - 2, I(std::floor(u.fTop * q)) - 2, I(std::ceil(u.fRight * q)) + 2, I(std::ceil(u.fBottom * q)) + 2);
    area.offset(X.x - X.reg.fLeft, X.y - X.reg.fTop);
    if (!area.intersect(all)) return false;
  }
  out = area;
  return true;
}
// (ritJoin) la pasada de una página, con todo lo que se pinta en ella; lo que empieza se limpia adentro
bool ritJoinBegin(VkCommandBuffer c, size_t k0, int pg) {
  SkIRect u = SkIRect::MakeEmpty(), a;
  for (size_t k = k0; k < ritPaints_.size(); k++) if (ritPaints_[k].r->pg == pg && ritArea(ritPaints_[k], a)) u.join(a);
  if (u.isEmpty()) return false;
  vkc::barrier(c, postImg_[0][pg].i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
               VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT | VK_ACCESS_COLOR_ATTACHMENT_READ_BIT,
               VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT);
  beginRP(c, rpOffLoad, fbPost_[0][pg], RP_W, RP_H, 1, false, false, &u);
  return true;
}
bool ritJoinPart(VkCommandBuffer c, const RPaint &R) {
  SkIRect a;
  if (!ritArea(R, a)) return false;
  const VkRect2D sc{{a.fLeft, a.fTop}, {static_cast<uint32_t>(a.width()), static_cast<uint32_t>(a.height())}};
  vkCmdSetScissor(c, 0, 1, &sc);
  if (R.first) {
    VkClearAttachment ca{VK_IMAGE_ASPECT_COLOR_BIT, 0, {}};
    VkClearRect cr{sc, 0, 1};
    vkCmdClearAttachments(c, 1, &ca, 1, &cr);
  }
  fc_.n9[N15_PPX] += static_cast<double>(a.width()) * a.height() / (static_cast<double>(Engine::get().vw) * Engine::get().dpr * Engine::get().vh * Engine::get().dpr);
  return true;
}
bool ritPaintBegin(VkCommandBuffer c, RPaint &R) {
  const RInst &X = *R.r;
  if (Engine::get().cfg.vkDbg & 1048576) {
    // (diagnóstico: qué dibuja cada parte)
    if (FILE *f = std::fopen("/sdcard/Android/data/com.soulnet.spike3/files/rit.txt", "a")) {
      PostGeo g2 = X.g;
      std::fprintf(f, "PARTE cuadro %llu post %d juego %d de %u a %u (iOff %u iN %u) costo %.2f\n", static_cast<unsigned long long>(ritF_), X.g.P->i, &X == &rps_[X.g.P->i].in[0] ? 0 : 1, X.g.rA - X.g.iOff, X.g.rB - X.g.iOff, X.g.iOff, X.g.iN, X.cost);
      for (const OpI &p : X.g.ops) {
        SkRect r = SkRect::MakeEmpty();
        if (p.kind <= K_FAN) opBounds(g2, p.k * OPS, r, true);
        std::fprintf(f, " op k%u %u-%u f%x n%d s%d res%d low%d (%.0f %.0f %.0f %.0f)\n", p.kind, p.i0 - X.g.iOff, p.i1 - X.g.iOff, p.fl, p.node, p.sub, p.kind == K_LAY ? X.g.res[p.sub] : -1, p.kind == K_LOW ? X.g.lowOn[p.sub] : -1, r.fLeft, r.fTop, r.fRight, r.fBottom);
      }
      unsigned h = 2166136261u;
      for (size_t k = 0; k < X.ne.size() * 4; k++) h = (h ^ reinterpret_cast<const uint8_t *>(X.ne.data())[k]) * 16777619u;
      std::fprintf(f, " top %.3f foc %.4f aw %.4f ne %08x slot %d dyn %d nOff %u wT %.1f wB %.1f reg %d %d %d %d en %d %d cuts", X.g.top, X.g.focus, X.g.aw, h, static_cast<int>(X.g.slot), X.g.dynBase, X.g.nOff, X.g.wT, X.g.wB, X.reg.fLeft, X.reg.fTop, X.reg.fRight, X.reg.fBottom, X.x, X.y);
      for (const auto &q : X.cuts) std::fprintf(f, " %d", static_cast<int>(q.second - X.g.iOff));
      std::fprintf(f, "\n");
      for (size_t k = 0; k < X.g.lays.size() + X.g.lows.size(); k++) {
        const float *d = dynRec(frS, X.g.dynBase + static_cast<int>(k));
        std::fprintf(f, " dyn%d", static_cast<int>(k));
        for (int q = 0; q < 12; q++) std::fprintf(f, " %.2f", d[q]);
        std::fprintf(f, "\n");
      }
      for (const Seg &q : R.segs) std::fprintf(f, " seg t%d %d +%u\n", q.t, static_cast<int>(q.first - X.g.iOff), q.count);
      for (const Item &q : R.items) std::fprintf(f, " item %d +%u %x (%.0f %.0f %.0f %.0f)\n", static_cast<int>(q.first - X.g.iOff), q.count, q.feat, q.r.fLeft, q.r.fTop, q.r.fRight, q.r.fBottom);
      std::fclose(f);
    }
  }
  SkIRect area;
  if (!ritArea(R, area)) return false;
  const int b = ritSetOf(X);
  vkc::barrier(c, postImg_[b][X.pg].i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
               VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT | VK_ACCESS_COLOR_ATTACHMENT_READ_BIT,
               VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT);
  // (16777216, diagnóstico: sin guardar; 33554432: sin cargar. La imagen sale mal: es para medir cuánto cuesta cada cosa)
  const int dg = Engine::get().cfg.vkDbg;
  const bool ns = (dg & 16777216) != 0, nl = (dg & 33554432) != 0;
  const VkRenderPass rp = R.first ? (ns ? ritRpD_[3] : rpOffLClear) : ns ? ritRpD_[nl ? 1 : 0] : nl ? ritRpD_[2] : rpOffLoad;
  beginRP(c, rp, fbPost_[b][X.pg], RP_W, RP_H, 1, false, false, &area);
  fc_.n9[N15_PPX] += static_cast<double>(area.width()) * area.height() / (static_cast<double>(Engine::get().vw) * Engine::get().dpr * Engine::get().vh * Engine::get().dpr);
  return true;
}
void ritCopy(VkCommandBuffer c, RInst &X, int W, int H, double rX, double rY, bool ds) {
  if (X.reg.isEmpty() || X.pg < 0) return;
  if (Engine::get().cfg.vkDbg & 4194304) return;  // (diagnóstico: sin copiar)
  const double k = Engine::get().dpr / X.g.dpr;
  const bool exact = k < 1.001 && rX > 0.999 && rY > 0.999;
  const int b = ritSetOf(X);
  vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, ritP_[ds ? 1 : 0]);
  vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, ritPL_, 0, 1, &ritSet_[b][X.pg][exact ? 0 : 1], 0, nullptr);
  const float w = static_cast<float>(X.reg.width()), h = static_cast<float>(X.reg.height());
  const float u[16] = {
      static_cast<float>(X.reg.fLeft * k * rX), static_cast<float>((X.reg.fTop * k + X.sh) * rY), static_cast<float>(X.reg.fRight * k * rX), static_cast<float>((X.reg.fBottom * k + X.sh) * rY),
      static_cast<float>(X.x) / RP_W, static_cast<float>(X.y) / RP_H, (X.x + w) / RP_W, (X.y + h) / RP_H,
      (X.x + 0.5f) / RP_W, (X.y + 0.5f) / RP_H, (X.x + w - 0.5f) / RP_W, (X.y + h - 0.5f) / RP_H,
      static_cast<float>(W), static_cast<float>(H), X.al, 0};
  vkCmdPushConstants(c, ritPL_, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, sizeof u, u);
  vkCmdDraw(c, 6, 1, 0, 0);
  fc_.calls++;
}

// ---------- la verificación (paso 0) ----------
// Antes de la captura: 8 cuadros con el tiempo y el scroll quietos, para que lo que se ve venga de renovaciones pintadas
// de a partes (las primeras se pintan enteras)
void ritWarm(Target &T, int s) {
  Engine &E = Engine::get();
  if (E.cfg.vdesvRef) ritStill_ = true;
  if (!E.cfg.vritmo || !itemPath()) return;
  ritStill_ = true;
  for (int k = 0; k < 8; k++) {
    buildFrame(E.snapT, E.snapY, s, true);
    oneShot([&](VkCommandBuffer cb) { record(cb, T, s, false); });
  }
}
// Después: 12 cuadros quietos cambiando el ritmo de cada post cada 3 (la imagen tiene que quedar igual), y 12 deslizando a
// 120 Hz (despacio, un número no entero de px, un lanzamiento, frenando y hacia atrás): lo que se copia tiene que ser lo
// que se terminó de pintar, entero, y cubrir todo lo que se ve. Devuelve el resumen (JSON)
std::string ritCheck(Target &T, int s, const std::vector<uint8_t> &first) {
  Engine &E = Engine::get();
  const int W = snapW, H = snapH;
  long n1 = 0, n3 = 0, mx = 0;
  for (int k = 0; k < 12; k++) {
    ritForce_ = 1 + k / 3;
    buildFrame(E.snapT, E.snapY, s, true);
    oneShot([&](VkCommandBuffer cb) {
      record(cb, T, s, false);
      VkBufferImageCopy bc{};
      bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
      bc.imageExtent = {static_cast<uint32_t>(W), static_cast<uint32_t>(H), 1};
      vkCmdCopyImageToBuffer(cb, snapImg.i, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, bRead.b, 1, &bc);
    });
    std::vector<uint8_t> now(bRead.p, bRead.p + first.size());
    long a = 0, b = 0;
    for (size_t q = 0; q < now.size(); q += 4) {
      int d = 0;
      for (int c = 0; c < 3; c++) d = std::max(d, std::abs(static_cast<int>(now[q + c]) - static_cast<int>(first[q + c])));
      if (d > 1) a++;
      if (d > 3) b++;
      mx = std::max<long>(mx, d);
    }
    n1 = std::max(n1, a);
    n3 = std::max(n3, b);
  }
  ritForce_ = 0;
  ritStill_ = false;
  vkc::Buf rb = D.buffer(static_cast<VkDeviceSize>(RP_W) * RP_H * 4, VK_BUFFER_USAGE_TRANSFER_DST_BIT);
  long painted = 0, copied = 0, full = 0, diff = 0, bad = 0, inc = 0, nofit = 0, steps = 0, held = 0;
  const double dy[12] = {7, 12.4, 14, 151.3, 210, 180, 131.6, 60, 3, -24.7, -19.2, -140};
  // (lo terminado antes de empezar no tiene suma: se toma en el primer paso en que se copia, y se cuenta aparte)
  long base = 0;
  std::string where;
  for (auto &kv : rps_) for (RInst &X : kv.second.in) X.hash = 0;
  double y = E.snapY;
  ritY_ = y;
  for (int q = 0; q < 12; q++) {
    y = std::max(0.0, std::round(y * E.dpr + dy[q]) / E.dpr);
    buildFrame(E.snapT + (q + 1) / 120.0, y, s, true);
    oneShot([&](VkCommandBuffer cb) { record(cb, T, s, false); });
    steps++;
    painted += std::lround(fc_.n9[N15_PAINTS]); copied += std::lround(fc_.n9[N15_COPIES]); full += std::lround(fc_.n9[N15_FULL]);
    bad += std::lround(fc_.n9[N15_BAD]); inc += std::lround(fc_.n9[N15_INCOMP]); nofit += std::lround(fc_.n9[N15_NOFIT]);
    // los píxeles de cada copia, contra los de cuando se terminó de pintar
    for (int b = 0; b < 2; b++)
      for (int pg = 0; pg < RP_PG; pg++) {
        std::vector<RInst *> L;
        for (const MainE &M : mainOrd_)
          if (M.r && !M.r->reg.isEmpty() && M.r->pg == pg && M.r == &rps_[M.r->g.P->i].in[b]) L.push_back(M.r);
        if (L.empty()) continue;
        oneShot([&](VkCommandBuffer cb) {
          vkc::barrier(cb, postImg_[b][pg].i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                       VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
          VkBufferImageCopy bc{};
          bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
          bc.imageExtent = {static_cast<uint32_t>(RP_W), static_cast<uint32_t>(RP_H), 1};
          vkCmdCopyImageToBuffer(cb, postImg_[b][pg].i, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, rb.b, 1, &bc);
          vkc::barrier(cb, postImg_[b][pg].i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
                       VK_ACCESS_TRANSFER_READ_BIT, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
        });
        const uint32_t *px = reinterpret_cast<const uint32_t *>(rb.p);
        for (RInst *X : L) {
          uint64_t h = 1469598103934665603ull;
          for (int v = 0; v < X->reg.height(); v++)
            for (int u = 0; u < X->reg.width(); u++) h = (h ^ px[static_cast<size_t>(X->y + v) * RP_W + X->x + u]) * 1099511628211ull;
          if (X->doneF == ritF_) X->hash = h;
          else if (!X->hash) { base++; X->hash = h; }
          else {
            held++;
            if (X->hash != h) {
              diff++;
              if (where.size() < 90) where += (where.empty() ? "" : " ") + std::to_string(q) + ":" + std::to_string(X->g.P->i);
            }
          }
        }
      }
  }
  D.free(rb);
  char o[560];
  std::snprintf(o, sizeof o, "{\"pasos\":%ld,\"pintadas\":%ld,\"copiadas\":%ld,\"sostenidas\":%ld,\"enteras\":%ld,\"distintas\":%ld,\"donde\":\"%s\",\"sinSuma\":%ld,\"sinCubrir\":%ld,\"incompletas\":%ld,\"noEntran\":%ld,\"cambio\":{\"masDe1\":%.5f,\"masDe3\":%ld,\"max\":%ld}}",
                steps, painted, copied, held, full, diff, where.c_str(), base, bad, inc, nofit, 100.0 * n1 / (static_cast<double>(W) * H), n3, mx);
  return o;
}
