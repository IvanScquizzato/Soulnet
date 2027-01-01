// (decimoctava prueba) la verificación de la imagen de cada cambio. Va adentro de VkR (la incluye SpikeVk18.h).
//   que=imagen;v=base,x:1,…;t=;y=;dt=0,1.3,2.9;ref=<nombre>;png=<nombre>
// En el mismo lugar, con el mismo atlas y a varias horas, la base y cada variante, y cuántos píxeles difieren. La base va
// también contra sí misma (la primera de la lista): tiene que dar 0.
// mov=<cuadros>,<dp por cuadro>,<s por cuadro>: en movimiento. Después de quedar quieta, la escena se desliza esos cuadros
// seguidos hasta el lugar, con el tiempo corriendo, y cada cuadro se compara con el mismo de la base (k = hora * 100 + cuadro):
// así entra también lo que se guarda de un cuadro al otro, que en una foto quieta no se ve.
// ref: si files/img18/<ref>-<k>.raw no está, guarda la base ahí; si está, compara la base con eso (para lo que no se puede
// cambiar con la feed armada). png: guarda la base, la variante y la diferencia de cada variante que no da igual.
vkc::Img imgL_;
VkFramebuffer fbL_ = VK_NULL_HANDLE, fbL0_ = VK_NULL_HANDLE;
VkBuffer bufL_ = VK_NULL_HANDLE;
VkDeviceMemory memL_ = VK_NULL_HANDLE;
const uint8_t *pL_ = nullptr;
int wL_ = 0, hL_ = 0;
Target targetL18() {
  Target T = target18(0);  // (crea las pasadas y anota el tamaño)
  if (wL_ != T.w || hL_ != T.h) {
    vkDeviceWaitIdle(D.d);
    if (fbL_) vkDestroyFramebuffer(D.d, fbL_, nullptr);
    if (fbL0_) vkDestroyFramebuffer(D.d, fbL0_, nullptr);
    if (imgL_.i) D.free(imgL_);
    if (bufL_) { vkDestroyBuffer(D.d, bufL_, nullptr); vkFreeMemory(D.d, memL_, nullptr); }
    imgL_ = D.image(swFmt, T.w, T.h, 1, VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT, VK_IMAGE_ASPECT_COLOR_BIT);
    fbL_ = vkc::makeFB(D, rp18_, {imgL_.v, att[0].ds.v}, T.w, T.h);
    fbL0_ = vkc::makeFB(D, rp18_0_, {imgL_.v}, T.w, T.h);
    // (en memoria con caché: se lee entera en la CPU)
    VkBufferCreateInfo bc{VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO};
    bc.size = static_cast<VkDeviceSize>(T.w) * T.h * 4;
    bc.usage = VK_BUFFER_USAGE_TRANSFER_DST_BIT;
    VKC(vkCreateBuffer(D.d, &bc, nullptr, &bufL_));
    VkMemoryRequirements mr;
    vkGetBufferMemoryRequirements(D.d, bufL_, &mr);
    VkMemoryAllocateInfo ma{VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO};
    ma.allocationSize = mr.size;
    ma.memoryTypeIndex = D.memType(mr.memoryTypeBits, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_CACHED_BIT);
    if (ma.memoryTypeIndex == UINT32_MAX) ma.memoryTypeIndex = D.memType(mr.memoryTypeBits, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT);
    VKC(vkAllocateMemory(D.d, &ma, nullptr, &memL_));
    VKC(vkBindBufferMemory(D.d, bufL_, memL_, 0));
    void *p = nullptr;
    VKC(vkMapMemory(D.d, memL_, 0, VK_WHOLE_SIZE, 0, &p));
    pL_ = static_cast<const uint8_t *>(p);
    wL_ = T.w; hL_ = T.h;
  }
  T.fb = fbL_; T.fb0 = fbL0_;
  return T;
}
void copiaL18(VkCommandBuffer cb) {
  vkc::barrier(cb, imgL_.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
               VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT, VK_ACCESS_TRANSFER_READ_BIT, VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
  VkBufferImageCopy bc{};
  bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
  bc.imageExtent = {static_cast<uint32_t>(wL_), static_cast<uint32_t>(hL_), 1};
  vkCmdCopyImageToBuffer(cb, imgL_.i, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, bufL_, 1, &bc);
  VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER, nullptr, VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_HOST_READ_BIT};
  vkCmdPipelineBarrier(cb, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_HOST_BIT, 0, 1, &mb, 0, nullptr, 0, nullptr);
}
// la imagen de una variante: lo que se guarda de un cuadro al otro (los pasos del Fondo, las capas de vlhalf), rehecho
void foto18(const Var18 &v, const Base18 &b, double t, double y, std::vector<uint32_t> &px) {
  Engine &E = Engine::get();
  t += v.dt;
  aplica18(v, b);
  vkDeviceWaitIdle(D.d);
  reset17();
  resetHalf();
  for (int k = 0; k < 5 || (planLeft_ && k < 120); k++) cuadro18(t, y, false);
  cuadro18(t, y, false, true);
  fin18();
  VkMappedMemoryRange mr{VK_STRUCTURE_TYPE_MAPPED_MEMORY_RANGE};
  mr.memory = memL_; mr.size = VK_WHOLE_SIZE;
  vkInvalidateMappedMemoryRanges(D.d, 1, &mr);
  px.resize(static_cast<size_t>(wL_) * hL_);
  std::memcpy(px.data(), pL_, px.size() * 4);
  E.mu.unlock();
  usleep(300);
  E.mu.lock();
}
void foto18(const Var18 &v, const Base18 &b, double t, double y, int n, double dy, double dt, const std::function<void(int, std::vector<uint32_t> &)> &cada) {
  Engine &E = Engine::get();
  t += v.dt;
  aplica18(v, b);
  vkDeviceWaitIdle(D.d);
  reset17();
  resetHalf();
  // (en píxeles enteros, como el scroll)
  auto en = [&](int k) { return std::round((y - (n - k) * dy) * E.dpr) / E.dpr; };
  for (int k = 0; k < 5 || (planLeft_ && k < 120); k++) cuadro18(t - n * dt, en(0), false);
  // (con vlhalf, las dos versiones desde el mismo turno: preparar puede llevarles distinta cantidad de cuadros)
  if (hno_ & 1) {
    if (halfOn_) cuadro18(t - n * dt, en(0), false);
    else hno_++;  // (des: todavía apagada, los cuadros no se cuentan)
  }
  std::vector<uint32_t> px;
  for (int k = 1; k <= n; k++) {
    if (v.desA > 0) movFuerza_ = k >= v.desA && k <= v.desB ? 1 : 0;
    cuadro18(t - (n - k) * dt, en(k), false, true);
    fin18();
    VkMappedMemoryRange mr{VK_STRUCTURE_TYPE_MAPPED_MEMORY_RANGE};
    mr.memory = memL_; mr.size = VK_WHOLE_SIZE;
    vkInvalidateMappedMemoryRanges(D.d, 1, &mr);
    px.resize(static_cast<size_t>(wL_) * hL_);
    std::memcpy(px.data(), pL_, px.size() * 4);
    cada(k, px);
  }
  E.mu.unlock();
  usleep(300);
  E.mu.lock();
}
struct Dif18 { long n1 = 0, n2 = 0, n4 = 0, n9 = 0; int max = 0, x0 = 1 << 20, y0 = 1 << 20, x1 = -1, y1 = -1; double suma = 0; };
Dif18 dif18(const std::vector<uint32_t> &A, const std::vector<uint32_t> &B, std::vector<uint32_t> *out) {
  Dif18 o;
  for (int y = 0; y < hL_; y++) {
    const uint32_t *a = A.data() + static_cast<size_t>(y) * wL_, *b = B.data() + static_cast<size_t>(y) * wL_;
    if (!out && std::memcmp(a, b, static_cast<size_t>(wL_) * 4) == 0) continue;
    for (int x = 0; x < wL_; x++) {
      int m = 0;
      if (a[x] != b[x]) {
        for (int sh = 0; sh < 24; sh += 8) m = std::max(m, std::abs(static_cast<int>((a[x] >> sh) & 255) - static_cast<int>((b[x] >> sh) & 255)));
      }
      if (m) {
        o.n1++; o.n2 += m > 1; o.n4 += m > 3; o.n9 += m > 8;
        o.max = std::max(o.max, m); o.suma += m;
        if (m > 1) { o.x0 = std::min(o.x0, x); o.y0 = std::min(o.y0, y); o.x1 = std::max(o.x1, x); o.y1 = std::max(o.y1, y); }
      }
      if (out) {
        const uint32_t l = (((a[x] & 255) + ((a[x] >> 8) & 255) * 2 + ((a[x] >> 16) & 255)) / 4) / 4;
        (*out)[static_cast<size_t>(y) * wL_ + x] = m > 8 ? 0xFF0000FFu : m > 3 ? 0xFF0080FFu : m > 1 ? 0xFF00FFFFu : m ? 0xFFFF8000u : 0xFF000000u | l | (l << 8) | (l << 16);
      }
    }
  }
  return o;
}
void png18(const std::string &path, std::vector<uint32_t> px) {
  for (auto &p : px) p |= 0xFF000000u;
  if (swFmt == VK_FORMAT_B8G8R8A8_UNORM)
    for (auto &p : px) p = (p & 0xFF00FF00u) | ((p >> 16) & 0xFFu) | ((p & 0xFFu) << 16);
  Engine::writePng(path, wL_, hL_, px.data(), false);
}
// (vlhalf) de cada capa que se ve en el cuadro que se acaba de dibujar, si se pintó (+) o es la copia del anterior (=)
std::map<int, char> capas18() {
  std::map<int, char> o;
  for (PostGeo *g : vis)
    for (size_t k = 0; k < g->lays.size() && k < g->hl.size(); k++)
      if (g->res[k] == R_PRE && g->hl[k].seen == hno_ && !g->dev[k].isEmpty()) o[g->P->i * 1000 + static_cast<int>(k)] = g->hl[k].paint == hno_ ? '+' : '=';
  return o;
}
std::string imagen18(std::map<std::string, std::string> &A) {
  Engine &E = Engine::get();
  auto num = [&](const char *k, double d) { auto it = A.find(k); return it == A.end() ? d : std::atof(it->second.c_str()); };
  const double t = num("t", 7.3), y = num("y", E.scrollY.load());
  err18_.clear();
  const Base18 b0{P_.juego, E.cfg.vkDbg, E.cfg.x18, E.cfg.vlhalf, E.cfg.vlmov};
  auto lista = [&](const std::string &l) {
    std::vector<std::string> o;
    size_t a = 0;
    while (a <= l.size()) { const size_t b = std::min(l.find(',', a), l.size()); if (b > a) o.push_back(l.substr(a, b - a)); a = b + 1; }
    return o;
  };
  std::vector<Var18> V;
  for (auto &x : lista(A["v"])) V.push_back(var18(x));
  for (auto &v : V)
    if (v.x & X_TEX) { E.cfg.x18 = v.x; espejo18(); E.cfg.x18 = b0.x; break; }
  std::vector<double> dt;
  for (auto &x : lista(A.count("dt") ? A["dt"] : "0,1.3,2.9")) dt.push_back(std::atof(x.c_str()));
  const std::string dir = "/sdcard/Android/data/com.soulnet.spike3/files/img18", ref = A.count("ref") ? A["ref"] : "", png = A.count("png") ? A["png"] : "";
  // (contra: con qué se compara, si no es la base; para revisar un cambio con los demás prendidos)
  const Var18 REF = var18(A.count("contra") ? A["contra"] : "base");
  std::error_code ec;
  std::filesystem::create_directories(dir, ec);
  f18_.clear();
  t018_ = 0;
  std::string j = ",\"col\":[\"v\",\"k\",\"n1\",\"n2\",\"n4\",\"n9\",\"max\",\"suma\",\"x0\",\"y0\",\"x1\",\"y1\",\"vivas\",\"pasos\",\"desenf\",\"hechos\",\"turnos\"],\"filas\":[";
  bool first = true;
  std::vector<uint32_t> a, b;
  std::string otras;  // (en movimiento) las capas que en una versión se pintaron en ese cuadro y en la otra se copiaron
  auto anota = [&](int v, size_t k, const Dif18 &d, int dis = 0) {
    char z[280];
    // (al final, las figuras del Fondo de ese cuadro: cuántas en vivo y cuántas con pasos; y las máscaras que desenfocó de cada clase)
    std::snprintf(z, sizeof z, "%s[%d,%zu,%ld,%ld,%ld,%ld,%d,%.0f,%d,%d,%d,%d,%d,%d,%d,%d,%d]", first ? "" : ",", v, k, d.n1, d.n2, d.n4, d.n9, d.max, d.suma, d.x1 < 0 ? 0 : d.x0, d.x1 < 0 ? 0 : d.y0, d.x1, d.y1, fc_.fLive, fc_.fStep, fc_.fBlur, fc_.sMade, dis);
    j += z;
    first = false;
  };
  auto dibuja = [&](const std::string &n, const std::vector<uint32_t> &p, const std::vector<uint32_t> &q) {
    std::vector<uint32_t> o(p.size());
    dif18(p, q, &o);
    png18(dir + "/" + png + "-" + n + "-a.png", p);
    png18(dir + "/" + png + "-" + n + "-b.png", q);
    const VkFormat keep = swFmt;
    swFmt = VK_FORMAT_R8G8B8A8_UNORM;  // (la diferencia ya va en RGBA)
    png18(dir + "/" + png + "-" + n + "-dif.png", o);
    swFmt = keep;
  };
  const auto mov = lista(A.count("mov") ? A["mov"] : "");
  const int nm = mov.size() == 3 ? std::max(0, std::min(16, std::atoi(mov[0].c_str()))) : 0;
  for (size_t k = 0; nm && k < dt.size(); k++) {
    const double my = std::atof(mov[1].c_str()), mt = std::atof(mov[2].c_str());
    std::vector<std::vector<uint32_t>> R(static_cast<size_t>(nm) + 1);
    std::vector<std::map<int, char>> C(static_cast<size_t>(nm) + 1);
    foto18(REF, b0, t + dt[k], y, nm, my, mt, [&](int q, std::vector<uint32_t> &p) { R[static_cast<size_t>(q)] = p; C[static_cast<size_t>(q)] = capas18(); });
    for (size_t v = 0; v < V.size(); v++)
      foto18(V[v], b0, t + dt[k], y, nm, my, mt, [&](int q, std::vector<uint32_t> &p) {
        const auto &r = R[static_cast<size_t>(q)];
        const Dif18 d = dif18(r, p, nullptr);
        std::map<int, char> c = capas18();
        std::string l;
        int dis = 0;
        for (const auto &x : C[static_cast<size_t>(q)]) {
          const auto it = c.find(x.first);
          const char o = it == c.end() ? '-' : it->second;
          if (o != x.second) { dis++; l += std::to_string(x.first) + x.second + o + ' '; }
          if (it != c.end()) c.erase(it);
        }
        for (const auto &x : c) { dis++; l += std::to_string(x.first) + '-' + x.second + ' '; }
        if (dis) otras += (otras.empty() ? "[" : ",[") + std::to_string(v) + "," + std::to_string(k * 100 + static_cast<size_t>(q)) + ",\"" + l + "\"]";
        anota(static_cast<int>(v), k * 100 + static_cast<size_t>(q), d, dis);
        if (!png.empty() && (d.n4 > 10 || d.n2 > static_cast<long>(p.size() / 1000))) dibuja(std::to_string(v) + "-" + std::to_string(k * 100 + static_cast<size_t>(q)), r, p);
      });
  }
  if (nm) dt.clear();
  for (size_t k = 0; k < dt.size(); k++) {
    foto18(REF, b0, t + dt[k], y, a);
    if (!ref.empty()) {
      const std::string f = dir + "/" + ref + "-" + std::to_string(k) + ".raw";
      FILE *h = std::fopen(f.c_str(), "rb");
      if (h) {
        b.resize(a.size());
        const bool ok = std::fread(b.data(), 4, b.size(), h) == b.size();
        std::fclose(h);
        if (ok) { const Dif18 d = dif18(b, a, nullptr); anota(-1, k, d); if (!png.empty() && d.n2) dibuja("ref-" + std::to_string(k), b, a); } else err18_ += "la referencia no sirve; ";
      } else if ((h = std::fopen(f.c_str(), "wb"))) {
        std::fwrite(a.data(), 4, a.size(), h);
        std::fclose(h);
      }
    }
    for (size_t v = 0; v < V.size(); v++) {
      foto18(V[v], b0, t + dt[k], y, b);
      const Dif18 d = dif18(a, b, nullptr);
      anota(static_cast<int>(v), k, d);
      if (!png.empty() && d.n2) dibuja(std::to_string(v) + "-" + std::to_string(k), a, b);
    }
  }
  anotaViejos18();
  aplica18(var18("base"), b0);
  reset17();
  resetHalf();
  forceSync = 2;
  std::string vs;
  for (size_t v = 0; v < V.size(); v++) vs += (v ? ",\"" : "\"") + V[v].id + "\"";
  return "{\"ok\":" + std::string(err18_.empty() ? "true" : "false") + ",\"err\":\"" + err18_ + "\",\"w\":" + std::to_string(wL_) + ",\"h\":" + std::to_string(hL_) + ",\"t\":" + std::to_string(t) + ",\"y\":" + std::to_string(y) + ",\"vars\":[" + vs + "]" + j + "],\"capas\":[" + otras + "]}";
}
