// (decimoctava prueba, X_SUAVE) las máscaras desenfocadas del Fondo que se arman en este cuadro (las de los pasos y las que se
// desenfocan en vivo): las hace la CPU (SpikeSuave18.h) y la GPU solo las copia a su textura. Va adentro de VkR (la incluye
// SpikeVk18.h).
vkc::Buf bSu_[2];
static constexpr size_t SU18 = 512 * 1024;  // (un cuadro arma unos 20.000 puntos; con la primera vez de un par, hasta 60.000)
snsuave::Memo suM_;
std::vector<uint8_t> suT_;
std::vector<float> suP_;
// Las de lives. false: no entran en el buffer, y el cuadro las hace con las pasadas de siempre
bool suave18(VkCommandBuffer c, int s) {
  if (!x18(X_SUAVE)) return false;
  auto ancho = [](const LiveItem &li) { return (static_cast<size_t>(li.GW) + 2 + 63) & ~static_cast<size_t>(63); };  // (filas de a 64 bytes)
  size_t todo = 0;
  for (const auto &li : lives) todo += ancho(li) * static_cast<size_t>(li.GH + 2);
  if (todo > SU18) return false;
  if (!bSu_[0].b) for (auto &b : bSu_) b = D.buffer(SU18, VK_BUFFER_USAGE_TRANSFER_SRC_BIT);
  traceBegin("sn.suave");
  suT_.assign(todo, 0);
  std::vector<VkBufferImageCopy> R[2];  // (a la de las que se desenfocan en vivo; a la de los pasos)
  size_t at = 0;
  for (const auto &li : lives) {
    const int TW = li.steps ? 2048 : LIVE_W, TH = li.steps ? 2048 : LIVE_H;
    const size_t p = ancho(li);
    // (con un punto en cero alrededor, donde haya lugar: es lo que lee el filtro en el borde)
    const int ox = li.dx > 0 ? 1 : 0, oy = li.dy > 0 ? 1 : 0;
    suP_.clear();
    for (const SkPoint &q : li.poly) { suP_.push_back(q.fX - static_cast<float>(li.tx)); suP_.push_back(q.fY - static_cast<float>(li.ty)); }
    if (!li.poly.empty())
      snsuave::mascara(reinterpret_cast<const float (*)[2]>(suP_.data()), static_cast<int>(li.poly.size()), li.GW, li.GH, suT_.data() + at + static_cast<size_t>(oy) * p + static_cast<size_t>(ox), p, suM_);
    VkBufferImageCopy bc{};
    bc.bufferOffset = at;
    bc.bufferRowLength = static_cast<uint32_t>(p);
    bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
    bc.imageOffset = {li.dx - ox, li.dy - oy, 0};
    bc.imageExtent = {static_cast<uint32_t>(std::min(TW, li.dx + li.GW + 1) - (li.dx - ox)), static_cast<uint32_t>(std::min(TH, li.dy + li.GH + 1) - (li.dy - oy)), 1};
    R[li.steps ? 1 : 0].push_back(bc);
    at += p * static_cast<size_t>(li.GH + 2);
  }
  std::memcpy(bSu_[s].p, suT_.data(), todo);
  const VkImageLayout SR = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, TD = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
  vkc::Img *im[2] = {&liveTex, &stepsTex};
  for (int k = 0; k < 2; k++)
    if (!R[k].empty())
      vkc::barrier(c, im[k]->i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, SR, TD, VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_WRITE_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
  for (int k = 0; k < 2; k++)
    if (!R[k].empty()) vkCmdCopyBufferToImage(c, bSu_[s].b, im[k]->i, TD, static_cast<uint32_t>(R[k].size()), R[k].data());
  for (int k = 0; k < 2; k++)
    if (!R[k].empty())
      vkc::barrier(c, im[k]->i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, TD, SR, VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
  traceEnd();
  return true;
}
