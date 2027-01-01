// (decimoctava prueba, "Instrucción por instrucción: el código que corre la GPU" en docs/tecnologia.md)
// Va adentro de VkR (SpikeVk.h).
//
// El banco (solo para medir): la misma escena quieta (hora, scroll y atlas fijos) con varias variantes en bloques de cuadros
// intercalados (A B B A), mandados uno atrás del otro a una imagen como la de la pantalla, sin esperarla. Devuelve los tiempos
// de cada bloque; las cuentas las hace tools/t18/banco.mjs.
//   que=banco;t=;y=;n=40;saca=8;rondas=3;v=base,j:uv3,x:1+j:uv3
//   que=mapa   cada dibujo de un cuadro: píxeles, vértices y programa
//   que=imagen cuántos píxeles difieren de la base (SpikeVk18Img.h)
//   que=codigo lo que compiló el driver para cada programa creado hasta ahora (files/cod)
// Una variante son partes unidas con +: j:<juego>[@<programa>_<programa>] shaders leídos de files/spv/<juego> (nada: sin
// píxeles), para todos o solo para esos programas; x:<bits> los cambios de la prueba (Cfg::x18); dbg:<bits>; half:0|1.

// ---------- los cambios de la prueba, un bit cada uno (Cfg::x18) ----------
// X_RG: las páginas de un canal del atlas, de a dos en una textura de dos canales (R8G8: el driver la guarda comprimida; la de
// un canal, no), en arreglo. X_2D: las mismas y las de color, cada clase en una sola textura 2D y en px (la lectura se hace antes
// del shader de píxeles). X_TILE_L y X_TILE_LOW: 48 dibujos vacíos en las pasadas de las capas y de baja resolución (con pocos
// dibujos, el driver pinta directo a la memoria en lugar de por mosaicos). X_LOW_AREA: la de baja resolución, solo la parte que
// se usa. X_LCLEAR: las vueltas de las capas limpian su rectángulo al empezar en lugar de cargarlo (vlclear, que se había
// descartado pintando directo a la memoria: ahí no hay nada que cargar)
// X_R8: como X_2D, con las de un canal como están hoy (sin juntar)
enum : uint64_t { X_RG = 1, X_2D = 2, X_TILE_L = 4, X_TILE_LOW = 8, X_LOW_AREA = 16, X_LCLEAR = 32, X_R8 = 64,
  // X_SWITCH (para medir): un cambio de programa de más y un dibujo vacío antes de cada cambio de programa de la pasada
  // principal. X_DIR: los dibujos, directos en lugar de indirectos. X_PLANO: el atlas de verdad en una textura 2D por clase
  // (desde que se arma: no se puede cambiar con la feed armada); va con los shaders T2D
  // X_VERT: los vértices terminados en el hilo de render (SpikeVk18V.h); va con los shaders T2D y fv_*
  // X_LPRIM: la primera operación de cada capa, sin mezclar, y la celda no se limpia antes. X_SUELTO, X_SUB y X_NB (para
  // medir): los mismos triángulos sin compartir vértices; cada triángulo partido en 4; la pasada principal sin mezclar
  X_SWITCH = 128, X_DIR = 256, X_VERT = 512, X_PLANO = 2048, X_SUB = 4096, X_SUELTO = 8192, X_LPRIM = 16384, X_NB = 32768,
  // X_CUBRE y X_CUBREB: las capas que se copian y lo desenfocado a baja resolución, solo donde tienen algo (SpikeVk18C.h).
  // X_LCERO: las celdas de las capas que X_LPRIM no puede, pintadas en cero en lugar de limpiarlas
  X_CUBRE = 1u << 16, X_CUBREB = 1u << 17, X_LCERO = 1u << 18,
  // X_FINA: las cajas se dibujan con sus mallas finas (SpikeMalla18.h), salvo lo que va a baja resolución (pinta 16 veces
  // menos) y la primera operación de cada capa (X_LPRIM la pide convexa). X_ARMAF: se arman (junto con las de siempre)
  X_FINA = 1u << 19, X_ARMAF = 1u << 20,
  // X_HALF90 (plan B): vlhalf también a 90 Hz
  X_HALF90 = 1u << 21,
  // X_CORTA: lo que va con máscara, recortado a donde la máscara puede pintar algo (SpikeVk18Masc.h); va con X_VERT
  X_CORTA = 1u << 30,
  // X_GRANDE: el hilo de render, en los núcleos grandes y con más prioridad. X_CEDE: los de armado, con menos (SpikeHilos18.h)
  X_GRANDE = 1u << 22, X_CEDE = 1u << 23,
  // X_LNEAR: las capas se copian con el filtro NEAREST
  X_LNEAR = 1ull << 36,
  // X_SUAVE: las máscaras desenfocadas del Fondo, hechas en la CPU (SpikeVk18S.h)
  X_SUAVE = 1ull << 37,
  // X_PARTE, X_LUEGO y X_DEMORA: el camino hasta la pantalla (SpikeVk18P.h)
  X_PARTE = 1ull << 39, X_LUEGO = 1ull << 40, X_DEMORA = 1ull << 41,
  // X_TAPA: lo que después tapa una figura opaca, recortado en la CPU (SpikeVk18Tapa.h)
  X_TAPA = 1ull << 42,
  // X_JUNTO (para medir, en el banco): X_PARTE con los dos búferes en el mismo envío
  X_JUNTO = 1ull << 43,
  // X_SOLAPE: las capas, solo donde se superponen sus partes; el resto de la primera figura, directo (SpikeVk18O.h)
  X_SOLAPE = 1ull << 44,
  // el buffer de vértices, ligado una sola vez por pasada: cada tramo dice desde qué vértice empieza
  X_LIGA = 1ull << 45,
  // el recorte contra la tarjeta, con un camino corto para lo que cruza un solo borde recto
  X_BORDE = 1ull << 46,
  // (solo para comprobar el parpadeo de la decimoctava prueba) X_LAPARTE: X_LUEGO como era, con la copia en un envío propio;
  // X_LBARRERA: con la anterior, la barrera de esa copia otra vez al empezar el cuadro que la usa
  X_LAPARTE = 1ull << 47, X_LBARRERA = 1ull << 48,
  // X_COLA: publicar una caja va por la misma cola que sus píxeles, en orden (SpikeVk18D.h). X_INC: los nodos quietos no se
  // calculan de nuevo en cada cuadro. Las dos se habían apagado sin querer en la decimocuarta prueba (setLayout, en App.js)
  X_COLA = 1ull << 49, X_INC = 1ull << 50,
  // X_BORRADOR: el borrador de un post se arma con las mallas de siempre y sin ceder el paso (con X_ARMAF y X_CEDE llegaba más
  // tarde a los lanzamientos). Las versiones completas, como dicen esas dos
  X_BORRADOR = 1ull << 51,
  // X_CARDV y X_CARDQ: la tarjeta en los vértices (SpikeVk18T.h). Van con X_VERT; X_CARDQ, con X_CARDV
  X_CARDV = 1ull << 32, X_CARDQ = 1ull << 33,
  // X_PAREJO: los dos turnos de las capas, parejos por lo que cuesta pintarlas (planLays)
  X_PAREJO = 1ull << 34,
  // X_MOSAICO: la pasada principal, siempre con 64 dibujos o más (vacíos los que falten): con menos de unos 45, el driver la
  // pinta directo a la memoria en lugar de por mosaicos, y lo mismo cuesta 2,2 ms más
  X_MOSAICO = 1ull << 35 };
static constexpr uint64_t X_TEX = X_RG | X_2D | X_R8;
bool x18(uint64_t b) const { return (Engine::get().cfg.x18 & b) != 0; }
// (dbg:536870912, para medir: sin las marcas de tiempo del medio del cuadro. En turnip, una marca que no es TOP_OF_PIPE
// espera a que la GPU quede quieta)
bool sinMarcas18() const { return (Engine::get().cfg.vkDbg & 536870912) != 0; }
void marcaT18(VkCommandBuffer c, bool ts, int s, uint32_t k) {
  if (ts && !sinMarcas18()) vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qpool, static_cast<uint32_t>(s) * 8 + k);
}
void vacios18(VkCommandBuffer c) { for (int k = 0; k < 48; k++) vkCmdDraw(c, 1, 1, 0, 0); }

// las texturas (por ahora, un espejo del atlas de siempre, armado una vez: alcanza para medir con el atlas quieto)
vkc::Img rg18_, rg2_, col2_, r82_;
VkDescriptorPool dp18_ = VK_NULL_HANDLE;
VkDescriptorSet set18_[3][2] = {};  // [arreglo de a dos canales, 2D de a dos, 2D de un canal][mitad del doble búfer]
VkSampler sampPx_ = VK_NULL_HANDLE;
VkRenderPass rpRG_ = VK_NULL_HANDLE;
VkPipeline up8_[2] = {};
VkPipelineLayout up8L_ = VK_NULL_HANDLE;
VkDescriptorSetLayout up8S_ = VK_NULL_HANDLE;
VkDescriptorSet up8Set_ = VK_NULL_HANDLE;
std::vector<VkFramebuffer> fbRG_;
struct PC8 { int32_t r[4]; uint32_t off; float lado; };
void init18() {
  if (dp18_) return;
  VkDescriptorPoolSize ps[2] = {{VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 80}, {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 80}};
  VkDescriptorPoolCreateInfo pi{VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO};
  pi.maxSets = 8;
  pi.poolSizeCount = 2;
  pi.pPoolSizes = ps;
  VKC(vkCreateDescriptorPool(D.d, &pi, nullptr, &dp18_));
  VkDescriptorSetLayout l[6] = {P_.set0, P_.set0, P_.set0, P_.set0, P_.set0, P_.set0};
  VkDescriptorSetAllocateInfo ai{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO};
  ai.descriptorPool = dp18_;
  ai.descriptorSetCount = 6;
  ai.pSetLayouts = l;
  VKC(vkAllocateDescriptorSets(D.d, &ai, &set18_[0][0]));
  VkSamplerCreateInfo sc{VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO};
  sc.magFilter = sc.minFilter = VK_FILTER_LINEAR;
  sc.mipmapMode = VK_SAMPLER_MIPMAP_MODE_NEAREST;
  sc.addressModeU = sc.addressModeV = sc.addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
  sc.unnormalizedCoordinates = VK_TRUE;
  VKC(vkCreateSampler(D.d, &sc, nullptr, &sampPx_));
  // la subida a un canal: lee un buffer y escribe solo ese canal
  VkDescriptorSetLayoutBinding b{0, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1, VK_SHADER_STAGE_FRAGMENT_BIT, nullptr};
  VkDescriptorSetLayoutCreateInfo lc{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO};
  lc.bindingCount = 1;
  lc.pBindings = &b;
  VKC(vkCreateDescriptorSetLayout(D.d, &lc, nullptr, &up8S_));
  ai.descriptorSetCount = 1;
  ai.pSetLayouts = &up8S_;
  VKC(vkAllocateDescriptorSets(D.d, &ai, &up8Set_));
  VkPushConstantRange pr{VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, sizeof(PC8)};
  VkPipelineLayoutCreateInfo pl{VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO};
  pl.setLayoutCount = 1;
  pl.pSetLayouts = &up8S_;
  pl.pushConstantRangeCount = 1;
  pl.pPushConstantRanges = &pr;
  VKC(vkCreatePipelineLayout(D.d, &pl, nullptr, &up8L_));
  vkc::RPDesc r;
  r.cf[0] = VK_FORMAT_R8G8_UNORM;
  r.clear = false;
  r.init = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
  rpRG_ = vkc::makeRP(D, r);
  VkPipelineShaderStageCreateInfo st[2]{};
  st[0].sType = st[1].sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
  st[0].stage = VK_SHADER_STAGE_VERTEX_BIT; st[0].module = D.shader(snvk::SPV_up8_vert, sizeof snvk::SPV_up8_vert); st[0].pName = "main";
  st[1].stage = VK_SHADER_STAGE_FRAGMENT_BIT; st[1].module = D.shader(snvk::SPV_up8_frag, sizeof snvk::SPV_up8_frag); st[1].pName = "main";
  VkPipelineVertexInputStateCreateInfo vi{VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO};
  VkPipelineInputAssemblyStateCreateInfo ia{VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO};
  ia.topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP;
  VkPipelineViewportStateCreateInfo vp{VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO};
  vp.viewportCount = 1; vp.scissorCount = 1;
  VkPipelineRasterizationStateCreateInfo rs{VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO};
  rs.polygonMode = VK_POLYGON_MODE_FILL; rs.cullMode = VK_CULL_MODE_NONE; rs.lineWidth = 1;
  VkPipelineMultisampleStateCreateInfo ms{VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO};
  ms.rasterizationSamples = VK_SAMPLE_COUNT_1_BIT;
  VkDynamicState dyn[2] = {VK_DYNAMIC_STATE_VIEWPORT, VK_DYNAMIC_STATE_SCISSOR};
  VkPipelineDynamicStateCreateInfo dy{VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO};
  dy.dynamicStateCount = 2; dy.pDynamicStates = dyn;
  for (int ch = 0; ch < 2; ch++) {
    VkPipelineColorBlendAttachmentState cb{};
    cb.colorWriteMask = ch ? VK_COLOR_COMPONENT_G_BIT : VK_COLOR_COMPONENT_R_BIT;
    VkPipelineColorBlendStateCreateInfo bl{VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO};
    bl.attachmentCount = 1; bl.pAttachments = &cb;
    VkGraphicsPipelineCreateInfo gp{VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO};
    gp.stageCount = 2; gp.pStages = st; gp.pVertexInputState = &vi; gp.pInputAssemblyState = &ia; gp.pViewportState = &vp;
    gp.pRasterizationState = &rs; gp.pMultisampleState = &ms; gp.pColorBlendState = &bl; gp.pDynamicState = &dy;
    gp.layout = up8L_; gp.renderPass = rpRG_;
    VKC(vkCreateGraphicsPipelines(D.d, VK_NULL_HANDLE, 1, &gp, nullptr, &up8_[ch]));
  }
}
void writeSet18(int s) {
  if (!rg18_.i) return;
  const VkImageLayout SR = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
  for (int m = 0; m < 3; m++) {
    VkCopyDescriptorSet cp[18];
    for (uint32_t b = 0; b < 18; b++) {
      cp[b] = {VK_STRUCTURE_TYPE_COPY_DESCRIPTOR_SET};
      cp[b].srcSet = set0[s]; cp[b].dstSet = set18_[m][s];
      cp[b].srcBinding = cp[b].dstBinding = b;
      cp[b].descriptorCount = 1;
    }
    vkUpdateDescriptorSets(D.d, 0, nullptr, 18, cp);
    VkDescriptorImageInfo ii[2] = {{m == 1 ? sampPx_ : samp, m == 2 ? r82_.v : m ? rg2_.v : rg18_.v, SR}, {m == 1 ? sampPx_ : samp, m ? col2_.v : arr[1].img.v, SR}};
    VkWriteDescriptorSet w[2];
    for (uint32_t b = 0; b < 2; b++) {
      w[b] = {VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
      w[b].dstSet = set18_[m][s]; w[b].dstBinding = 6 + b; w[b].descriptorCount = 1;
      w[b].descriptorType = VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER; w[b].pImageInfo = &ii[b];
    }
    vkUpdateDescriptorSets(D.d, 2, w, 0, nullptr);
  }
}
VkDescriptorSet setOf18(int s) { return arr[0].plano ? set0[s] : !rg18_.i ? set0[s] : x18(X_R8) ? set18_[2][s] : x18(X_2D) ? set18_[1][s] : x18(X_RG) ? set18_[0][s] : set0[s]; }
// el espejo: cada página de un canal, dibujada en su canal; las 2D, copiadas de las de arreglo
void espejo18() {
  if (!x18(X_TEX) || arr[0].plano || !arr[0].img.i || !arr[1].img.i) return;
  init18();
  vkDeviceWaitIdle(D.d);
  const VkImageLayout SR = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, TD = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, TS = VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
  const int n0 = arr[0].cap, n1 = arr[1].cap, np = (n0 + 1) / 2;
  if (!rg18_.i) {
    rg18_ = D.image(VK_FORMAT_R8G8_UNORM, PAGE, PAGE, np, RT_, VK_IMAGE_ASPECT_COLOR_BIT, false, true);
    rg2_ = D.image(VK_FORMAT_R8G8_UNORM, PAGE * 4, PAGE * ((np + 3) / 4), 1, RT_, VK_IMAGE_ASPECT_COLOR_BIT);
    col2_ = D.image(VK_FORMAT_R8G8B8A8_UNORM, PAGE * 3, PAGE * ((n1 + 2) / 3), 1, VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT, VK_IMAGE_ASPECT_COLOR_BIT);
    r82_ = D.image(VK_FORMAT_R8_UNORM, PAGE * 4, PAGE * ((n0 + 3) / 4), 1, VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT, VK_IMAGE_ASPECT_COLOR_BIT);
    if (!rg18_.i || !rg2_.i || !col2_.i || !r82_.i) { err18_ += "sin memoria para el espejo; "; return; }
    fresh(rg18_); fresh(rg2_); fresh(col2_); fresh(r82_);
    for (int k = 0; k < np; k++) fbRG_.push_back(vkc::makeFB(D, rpRG_, {rg18_.lv[k]}, PAGE, PAGE));
  }
  vkc::Buf b = D.buffer(static_cast<VkDeviceSize>(PAGE) * PAGE, VK_BUFFER_USAGE_TRANSFER_DST_BIT | VK_BUFFER_USAGE_STORAGE_BUFFER_BIT);
  VkDescriptorBufferInfo bi{b.b, 0, VK_WHOLE_SIZE};
  VkWriteDescriptorSet w{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
  w.dstSet = up8Set_; w.descriptorCount = 1; w.descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER; w.pBufferInfo = &bi;
  vkUpdateDescriptorSets(D.d, 1, &w, 0, nullptr);
  for (int k = 0; k < n0; k++) {
    oneShot([&](VkCommandBuffer c) {
      vkc::barrier(c, arr[0].img.i, VK_IMAGE_ASPECT_COLOR_BIT, static_cast<uint32_t>(k), 1, SR, TS, VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
      VkBufferImageCopy bc{};
      bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, static_cast<uint32_t>(k), 1};
      bc.imageExtent = {static_cast<uint32_t>(PAGE), static_cast<uint32_t>(PAGE), 1};
      vkCmdCopyImageToBuffer(c, arr[0].img.i, TS, b.b, 1, &bc);
      vkc::barrier(c, arr[0].img.i, VK_IMAGE_ASPECT_COLOR_BIT, static_cast<uint32_t>(k), 1, TS, SR, VK_ACCESS_TRANSFER_READ_BIT, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
      VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER, nullptr, VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT};
      vkCmdPipelineBarrier(c, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, 0, 1, &mb, 0, nullptr, 0, nullptr);
      beginRP(c, rpRG_, fbRG_[k >> 1], PAGE, PAGE, 1, false, false);
      vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, up8_[k & 1]);
      vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, up8L_, 0, 1, &up8Set_, 0, nullptr);
      const PC8 pc{{0, 0, PAGE, PAGE}, 0, static_cast<float>(PAGE)};
      vkCmdPushConstants(c, up8L_, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, sizeof pc, &pc);
      vkCmdDraw(c, 4, 1, 0, 0);
      vkCmdEndRenderPass(c);
    });
  }
  oneShot([&](VkCommandBuffer c) {
    auto pasa = [&](vkc::Img &I, VkImageLayout a, VkImageLayout b2) { vkc::barrier(c, I.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, static_cast<uint32_t>(I.layers), a, b2, VK_ACCESS_MEMORY_WRITE_BIT | VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_MEMORY_READ_BIT | VK_ACCESS_MEMORY_WRITE_BIT, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT); };
    pasa(rg18_, SR, TS); pasa(arr[0].img, SR, TS); pasa(arr[1].img, SR, TS); pasa(rg2_, SR, TD); pasa(col2_, SR, TD); pasa(r82_, SR, TD);
    auto copia = [&](vkc::Img &A, vkc::Img &B, int n, int cols) {
      for (int k = 0; k < n; k++) {
        VkImageCopy ic{};
        ic.srcSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, static_cast<uint32_t>(k), 1};
        ic.dstSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
        ic.dstOffset = {PAGE * (k % cols), PAGE * (k / cols), 0};
        ic.extent = {static_cast<uint32_t>(PAGE), static_cast<uint32_t>(PAGE), 1};
        vkCmdCopyImage(c, A.i, TS, B.i, TD, 1, &ic);
      }
    };
    copia(rg18_, rg2_, np, 4);
    copia(arr[1].img, col2_, n1, 3);
    copia(arr[0].img, r82_, n0, 4);
    pasa(arr[0].img, TS, SR); pasa(r82_, TD, SR);
    pasa(rg18_, TS, SR); pasa(arr[1].img, TS, SR); pasa(rg2_, TD, SR); pasa(col2_, TD, SR);
  });
  D.free(b);
  writeSet(0); writeSet(1);
}

// ---------- (X_PLANO) el atlas de verdad, en una textura 2D por clase ----------
// 4 × 4 páginas las de un canal y 3 × 2 las de color: las que reserva el tope de 160 MB. Se crea una vez y no crece
static int colsOf(int a) { return a == 0 ? 4 : 3; }
static int rowsOf(int a) { return a == 0 ? 4 : 2; }
bool planoOn(int a, int res) const { return a < 2 && x18(X_PLANO) && res > 0 && res <= colsOf(a) * rowsOf(a) && D.props.limits.maxImageDimension2D >= static_cast<uint32_t>(PAGE * 4); }
int capas18(int a) const { return arr[a].plano ? 1 : arr[a].cap; }
// una página que se vuelve a usar, limpia: con copias de un buffer en cero (limpiar una textura la limpia entera)
void limpiaPag18(VkCommandBuffer cb, int a, int L) {
  Arr &A = arr[a];
  if (A.sucia || L < 0 || L >= static_cast<int>(A.usada.size())) return;
  const bool u = A.usada[L] != 0;
  A.usada[L] = 1;
  if (!u) return;
  const int f = a == 0 ? 1 : 4, h = PAGE / f;  // (bZero: 4 MB, una página de un canal o un cuarto de una de color)
  VkBufferImageCopy bc[4]{};
  for (int k = 0; k < f; k++) {
    bc[k].imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
    bc[k].imageOffset = {PAGE * (L % A.cols), PAGE * (L / A.cols) + h * k, 0};
    bc[k].imageExtent = {static_cast<uint32_t>(PAGE), static_cast<uint32_t>(h), 1};
  }
  vkCmdCopyBufferToImage(cb, bCero18(), A.img.i, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, static_cast<uint32_t>(f), bc);
}
vkc::Buf cero18_;
VkBuffer bCero18() {
  if (!cero18_.b) { cero18_ = D.buffer(4u << 20, VK_BUFFER_USAGE_TRANSFER_SRC_BIT); std::memset(cero18_.p, 0, 4u << 20); }
  return cero18_.b;
}

struct Var18 {
  std::string id;
  int juego = 0;
  uint64_t x = 0;
  int dbg = -1, half = -1;
  int desA = 0, desB = 0;  // (des:a-b, solo en las fotos en movimiento: vlmov encendida del cuadro a al b)
  double dt = 0;  // (dt:, solo en las fotos: a otra hora, s; con un corrimiento de milésimas de píxel, cuántos píxeles cambia el redondeo solo)
  double p[8] = {-1, -1, -1, -1, -1, -1, -1, -1};  // (p0: a p3:, los números de SpikeVk18C.h; p4: a p6:, los de SpikeVk18Tapa.h; p7:, el de SpikeVk18O.h)
};
std::string err18_, juego18_;
uint64_t juegoVez_ = 0;
Var18 var18(const std::string &s) {
  Var18 v;
  v.id = s;
  size_t a = 0;
  while (a <= s.size()) {
    const size_t b = std::min(s.find('+', a), s.size());
    const std::string t = s.substr(a, b - a);
    const size_t c = t.find(':');
    if (c != std::string::npos) {
      const std::string k = t.substr(0, c), w = t.substr(c + 1);
      if (k == "j") { v.juego = P_.cargar(D, w); if (v.juego < 0) { err18_ += "falta el juego " + w + "; "; v.juego = 0; } }
      else if (k == "x") v.x = std::strtoull(w.c_str(), nullptr, 0);
      else if (k == "dbg") v.dbg = std::atoi(w.c_str());
      else if (k == "half") v.half = std::atoi(w.c_str());
      else if (k == "des") { if (std::sscanf(w.c_str(), "%d-%d", &v.desA, &v.desB) != 2) err18_ += "des: va con a-b; "; }
      else if (k == "dt") v.dt = std::atof(w.c_str());
      else if (k.size() == 2 && k[0] == 'p' && k[1] >= '0' && k[1] < '8') v.p[k[1] - '0'] = std::atof(w.c_str());
      else err18_ += "no existe " + k + "; ";
    } else if (!t.empty() && t != "base") {
      err18_ += "no existe " + t + "; ";
    }
    a = b + 1;
  }
  return v;
}
// lo de la corrida, para volver
struct Base18 { int juego = 0, dbg = 0; uint64_t x = 0; bool half = false, mov = false; };
void aplica18(const Var18 &v, const Base18 &b) {
  Engine &E = Engine::get();
  const bool plano = v.id == "base";
  P_.juego = plano ? b.juego : v.juego;
  E.cfg.x18 = plano ? b.x : v.x;
  E.cfg.vkDbg = v.dbg >= 0 ? v.dbg : b.dbg;
  E.cfg.vlhalf = v.half >= 0 ? v.half != 0 : b.half;
  E.cfg.vlmov = plano ? b.mov : v.desA > 0;
  movFuerza_ = v.desA > 0 ? 0 : -1;
  for (int k = 0; k < 4; k++) par18_[k] = v.p[k] >= 0 ? v.p[k] : PAR18_[k];
  for (int k = 0; k < 3; k++) parT_[k] = v.p[4 + k] >= 0 ? v.p[4 + k] : PART_[k];
  parS_ = v.p[7] >= 0 ? v.p[7] : PARS_;
  snhilos::grande(x18(X_GRANDE));  // (el banco no pasa por frame(): sin esto, el hilo iba a veces en un núcleo chico y la CPU daba el triple)
}

// ---------- la imagen del banco: como la de la pantalla, de a tres ----------
vkc::Img img18_[3];
VkFramebuffer fb18_[3] = {}, fb18_0_[3] = {};
VkRenderPass rp18_ = VK_NULL_HANDLE, rp18_0_ = VK_NULL_HANDLE;
int w18_ = 0, h18_ = 0;
Target target18(int k) {
  const int W = static_cast<int>(sw.ext.width), H = static_cast<int>(sw.ext.height);
  if (!rp18_) {
    vkc::RPDesc r;
    r.cf[0] = swFmt;
    r.ds = true;
    r.dsf = D.dsFmt;
    r.fin = VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL;
    rp18_ = vkc::makeRP(D, r);
    r.ds = false;
    rp18_0_ = vkc::makeRP(D, r);
  }
  if (w18_ != W || h18_ != H) {
    vkDeviceWaitIdle(D.d);
    for (int q = 0; q < 3; q++) {
      if (fb18_[q]) vkDestroyFramebuffer(D.d, fb18_[q], nullptr);
      if (fb18_0_[q]) vkDestroyFramebuffer(D.d, fb18_0_[q], nullptr);
      if (img18_[q].i) D.free(img18_[q]);
      img18_[q] = D.image(swFmt, W, H, 1, VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT, VK_IMAGE_ASPECT_COLOR_BIT);
      fb18_[q] = vkc::makeFB(D, rp18_, {img18_[q].v, att[0].ds.v}, W, H);
      fb18_0_[q] = vkc::makeFB(D, rp18_0_, {img18_[q].v}, W, H);
    }
    w18_ = W; h18_ = H;
  }
  Target T;
  T.fb = fb18_[k]; T.fb0 = fb18_0_[k]; T.rp = rp18_; T.rp0 = rp18_0_;
  T.w = W; T.h = H;
  T.at = &att[0];
  return T;
}

// ---------- un cuadro del banco ----------
struct F18 { double q[7] = {}; double cpu = 0; int calls = 0, passes = 0; };
std::vector<F18> f18_;
int f18Rec_[2] = {-1, -1};
uint64_t t018_ = 0;
void lee18(int s) {
  if (f18Rec_[s] < 0) return;
  uint64_t q[8] = {};
  F18 &F = f18_[f18Rec_[s]];
  f18Rec_[s] = -1;
  if (tiempos18(s, q, VK_QUERY_RESULT_64_BIT | VK_QUERY_RESULT_WAIT_BIT) != VK_SUCCESS) return;
  if (!t018_) t018_ = q[0];
  for (int k = 0; k < 7; k++) F.q[k] = static_cast<double>(q[k] - t018_) * D.tsPeriod / 1e6;
}
int viejosB_ = 0, viejoB_ = 0;  // (el banco y las fotos: los cuadros con X_VERT que igual fueron por el camino viejo, y por qué el último)
void anotaViejos18() {
  if (viejosB_) err18_ += std::to_string(viejosB_) + " cuadros por el camino viejo (razón " + std::to_string(viejoB_) + "); ";
  viejosB_ = 0;
}
void cuadro18(double t, double y, bool vivo, bool foto = false) {
  const int s = static_cast<int>(fno & 1);
  vkWaitForFences(D.d, 1, &fence[s], VK_TRUE, UINT64_MAX);
  lee18(s);
  runDeferred();
  const auto t0 = Clock::now();
  vkResetFences(D.d, 1, &fence[s]);
  VkCommandBuffer cb = cmd[s];
  vkResetCommandBuffer(cb, 0);
  VkCommandBufferBeginInfo bi{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO};
  bi.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
  vkBeginCommandBuffer(cb, &bi);
  vkCmdResetQueryPool(cb, qpool, s * 8, 8);
  if (mapOn_) { vkCmdResetQueryPool(cb, mpool_, 0, MAP18); if (mocc_) vkCmdResetQueryPool(cb, mocc_, 0, MAP18); }
  vkCmdWriteTimestamp(cb, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, qpool, s * 8 + 0);
  stageUsed[s] = 0;
  ups.clear();
  curSlot = s;
  vkCmdWriteTimestamp(cb, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qpool, s * 8 + 1);
  // (vivo: los pasos de la transformación del Fondo se arman de nuevo en cada cuadro, para medir el desenfoque)
  if (vivo) reset17();
  partir18_ = !mapOn_;
  buildFrame(t, y, s, false);
  partir18_ = false;
  Target T = foto ? targetL18() : target18(static_cast<int>(fno % 3));
  record(cb, T, s, true);
  cb = cbFin_;
  if (foto) copiaL18(cb);
  vkEndCommandBuffer(cb);
  VkSubmitInfo si{VK_STRUCTURE_TYPE_SUBMIT_INFO};
  const VkCommandBuffer dos[2] = {cbAntes_, cb};
  si.commandBufferCount = cbAntes_ ? 2 : 1;
  si.pCommandBuffers = cbAntes_ ? dos : &cb;
  VKC(vkQueueSubmit(D.q, 1, &si, fence[s]));
  cbAntes_ = VK_NULL_HANDLE;
  F18 F;
  F.cpu = msSince(t0);
  F.calls = fc_.calls; F.passes = fc_.passes;
  if (x18(X_VERT) && !cpuv_) { viejosB_++; viejoB_ = viejo18_; }
  f18_.push_back(F);
  f18Rec_[s] = static_cast<int>(f18_.size()) - 1;
  cValid[s] = sValid[s] = oValid[s] = tsValid[s] = false;
  fno++;
}
void fin18() {
  for (int k = 0; k < 2; k++) {
    vkWaitForFences(D.d, 1, &fence[k], VK_TRUE, UINT64_MAX);
    lee18(k);
  }
}

// ---------- el banco ----------
static double med18(std::vector<double> x) {
  if (x.empty()) return 0;
  std::sort(x.begin(), x.end());
  const size_t n = x.size();
  return n & 1 ? x[n / 2] : (x[n / 2 - 1] + x[n / 2]) / 2;
}
std::string banco18(std::map<std::string, std::string> &A) {
  Engine &E = Engine::get();
  auto num = [&](const char *k, double d) { auto it = A.find(k); return it == A.end() ? d : std::atof(it->second.c_str()); };
  const double t = num("t", 7.3), y = num("y", E.scrollY.load());
  const int n = static_cast<int>(num("n", 40)), saca = static_cast<int>(num("saca", 8)), rondas = static_cast<int>(num("rondas", 3));
  const bool vivo = num("vivo", 0) != 0;
  err18_.clear();
  const Base18 b0{P_.juego, E.cfg.vkDbg, E.cfg.x18, E.cfg.vlhalf, E.cfg.vlmov};
  std::vector<Var18> V;
  {
    const std::string &l = A["v"];
    size_t a = 0;
    while (a <= l.size()) { const size_t b = std::min(l.find(',', a), l.size()); V.push_back(var18(l.substr(a, b - a))); a = b + 1; }
  }
  // (las texturas del espejo, si alguna variante las usa: con el atlas de ahora)
  for (auto &v : V)
    if (v.x & X_TEX) { E.cfg.x18 = v.x; espejo18(); E.cfg.x18 = b0.x; break; }
  vkDeviceWaitIdle(D.d);
  f18_.clear();
  f18_.reserve(static_cast<size_t>((n + 12) * (rondas * 3 * static_cast<int>(V.size()) + 4)));
  t018_ = 0;
  struct Bl { int v; size_t a, b; };
  std::vector<Bl> B;
  auto bloque = [&](int v, int k, bool cuenta) {
    aplica18(V[v], b0);
    const size_t a = f18_.size();
    for (int q = 0; q < k; q++) cuadro18(t, y, vivo);
    if (cuenta) B.push_back({v, a, f18_.size()});
    // (entre bloques se suelta el candado del motor un momento: el hilo de la interfaz no queda esperando toda la medición)
    E.mu.unlock();
    usleep(300);
    E.mu.lock();
  };
  // (cada variante una vez sin contar: crea sus programas y la GPU llega a su frecuencia)
  for (size_t v = 0; v < V.size(); v++) bloque(static_cast<int>(v), 12, false);
  bloque(0, n, false);
  for (int r = 0; r < rondas; r++) {
    bloque(0, n, true);
    for (size_t q = 1; q < V.size(); q++) {
      const int v = static_cast<int>(r & 1 ? V.size() - q : q);
      bloque(v, n, true);
      bloque(v, n, true);
      bloque(0, n, true);
    }
  }
  fin18();
  anotaViejos18();
  aplica18(var18("base"), b0);
  resetHalf();
  forceSync = 2;
  // (la mediana de los pares de cuadros seguidos: con vlhalf, uno pinta la mitad de las capas y el otro, la otra mitad)
  std::string j = "{\"ok\":" + std::string(err18_.empty() ? "true" : "false") + ",\"err\":\"" + err18_ + "\",\"t\":" + std::to_string(t) + ",\"y\":" + std::to_string(y) + ",\"n\":" + std::to_string(n) + ",\"saca\":" + std::to_string(saca) +
                  ",\"w\":" + std::to_string(w18_) + ",\"h\":" + std::to_string(h18_) + ",\"vars\":[";
  for (size_t v = 0; v < V.size(); v++) j += (v ? ",\"" : "\"") + V[v].id + "\"";
  // de cada bloque: variante, total, suave, baja, capas, principal, período entre finales, CPU, llamadas, pasadas
  j += "],\"col\":[\"v\",\"gpu\",\"suave\",\"baja\",\"capas\",\"principal\",\"periodo\",\"cpu\",\"llamadas\",\"pasadas\"],\"bloques\":[";
  for (size_t k = 0; k < B.size(); k++) {
    std::vector<double> x[7];
    for (size_t q = B[k].a + static_cast<size_t>(saca); q + 1 < B[k].b; q += 2) {
      auto par = [&](auto g) { return (g(q) + g(q + 1)) / 2; };
      x[0].push_back(par([&](size_t i) { return f18_[i].q[6] - f18_[i].q[0]; }));
      x[1].push_back(par([&](size_t i) { return f18_[i].q[2] - f18_[i].q[1]; }));
      x[2].push_back(par([&](size_t i) { return f18_[i].q[3] - f18_[i].q[2]; }));
      x[3].push_back(par([&](size_t i) { return f18_[i].q[4] - f18_[i].q[3]; }));
      x[4].push_back(par([&](size_t i) { return f18_[i].q[6] - f18_[i].q[5]; }));
      x[5].push_back(par([&](size_t i) { return f18_[i].q[6] - f18_[i - 1].q[6]; }));
      x[6].push_back(par([&](size_t i) { return f18_[i].cpu; }));
    }
    char b[300];
    const F18 &F = f18_[B[k].b - 1];
    std::snprintf(b, sizeof b, "%s[%d,%.4f,%.4f,%.4f,%.4f,%.4f,%.4f,%.3f,%d,%d]", k ? "," : "", B[k].v, med18(x[0]), med18(x[1]), med18(x[2]), med18(x[3]), med18(x[4]), med18(x[5]), med18(x[6]), F.calls, F.passes);
    j += b;
  }
  return j + "]}";
}

// ---------- el mapa: cada dibujo de un cuadro ----------
static constexpr int MAP18 = 1200;
VkQueryPool mpool_ = VK_NULL_HANDLE, mocc_ = VK_NULL_HANDLE;  // (mocc_: los píxeles que no se descartan, con un juego que descarta los vacíos)
bool mapOn_ = false;
int pas18_ = 0;  // (1 desenfoque, 2 baja resolución, 3 capas, 4 principal)
struct M18 { int pas; uint64_t key; uint32_t n; };
std::vector<M18> map18_;
void mB18(VkCommandBuffer c, uint32_t n) {
  if (!mapOn_ || map18_.size() >= MAP18) return;
  vkCmdBeginQuery(c, mpool_, static_cast<uint32_t>(map18_.size()), 0);
  if (mocc_) vkCmdBeginQuery(c, mocc_, static_cast<uint32_t>(map18_.size()), D.occPrecise ? VK_QUERY_CONTROL_PRECISE_BIT : 0);
  map18_.push_back({pas18_, P_.last, n});
}
void mE18(VkCommandBuffer c) {
  if (!mapOn_ || map18_.empty() || map18_.size() > MAP18) return;
  if (mocc_) vkCmdEndQuery(c, mocc_, static_cast<uint32_t>(map18_.size()) - 1);
  vkCmdEndQuery(c, mpool_, static_cast<uint32_t>(map18_.size()) - 1);
}
std::string mapa18(std::map<std::string, std::string> &A) {
  Engine &E = Engine::get();
  auto num = [&](const char *k, double d) { auto it = A.find(k); return it == A.end() ? d : std::atof(it->second.c_str()); };
  const double t = num("t", 7.3), y = num("y", E.scrollY.load());
  const bool vivo = num("vivo", 0) != 0;
  if (!D.pipeStats) return "{\"ok\":false,\"err\":\"sin estadísticas\"}";
  err18_.clear();
  const Base18 b0{P_.juego, E.cfg.vkDbg, E.cfg.x18, E.cfg.vlhalf, E.cfg.vlmov};
  if (A.count("v")) {
    const Var18 v = var18(A["v"]);
    aplica18(v, b0);
    espejo18();
  }
  if (!mpool_) {
    VkQueryPoolCreateInfo qi{VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO};
    qi.queryType = VK_QUERY_TYPE_PIPELINE_STATISTICS;
    qi.queryCount = MAP18;
    qi.pipelineStatistics = VK_QUERY_PIPELINE_STATISTIC_INPUT_ASSEMBLY_VERTICES_BIT | VK_QUERY_PIPELINE_STATISTIC_VERTEX_SHADER_INVOCATIONS_BIT |
                            VK_QUERY_PIPELINE_STATISTIC_CLIPPING_PRIMITIVES_BIT | VK_QUERY_PIPELINE_STATISTIC_FRAGMENT_SHADER_INVOCATIONS_BIT;
    VKC(vkCreateQueryPool(D.d, &qi, nullptr, &mpool_));
    qi.queryType = VK_QUERY_TYPE_OCCLUSION;
    qi.pipelineStatistics = 0;
    VKC(vkCreateQueryPool(D.d, &qi, nullptr, &mocc_));
  }
  vkDeviceWaitIdle(D.d);
  f18_.clear();
  t018_ = 0;
  for (int k = 0; k < 12; k++) cuadro18(t, y, vivo);
  fin18();
  // (dos cuadros: con vlhalf, cada uno pinta la mitad de las capas)
  std::map<std::pair<int, uint64_t>, std::array<double, 7>> S;
  for (int k = 0; k < 2; k++) {
    map18_.clear();
    mapOn_ = true;
    cuadro18(t, y, vivo);
    mapOn_ = false;
    fin18();
    vkDeviceWaitIdle(D.d);
    std::vector<uint64_t> r(map18_.size() * 4 + 4);
    if (!map18_.empty()) vkGetQueryPoolResults(D.d, mpool_, 0, static_cast<uint32_t>(map18_.size()), r.size() * 8, r.data(), 32, VK_QUERY_RESULT_64_BIT);
    for (size_t q = 0; q < map18_.size(); q++) {
      auto &z = S[{map18_[q].pas, map18_[q].key}];
      z[0] += 0.5;
      z[1] += map18_[q].n / 2.0;
      for (int u = 0; u < 4; u++) z[2 + u] += static_cast<double>(r[q * 4 + u]) / 2;
    }
    if (mocc_ && !map18_.empty()) {
      std::vector<uint64_t> w(map18_.size());
      vkGetQueryPoolResults(D.d, mocc_, 0, static_cast<uint32_t>(w.size()), w.size() * 8, w.data(), 8, VK_QUERY_RESULT_64_BIT);
      for (size_t q = 0; q < w.size(); q++) S[{map18_[q].pas, map18_[q].key}][6] += static_cast<double>(w[q]) / 2;
    }
  }
  aplica18(var18("base"), b0);
  resetHalf();
  forceSync = 2;
  std::string j = "{\"ok\":true,\"t\":" + std::to_string(t) + ",\"y\":" + std::to_string(y) + ",\"dibujos\":" + std::to_string(map18_.size()) + ",\"col\":[\"pasada\",\"clave\",\"dibujos\",\"indices\",\"ia\",\"vs\",\"prims\",\"fs\",\"pintan\"],\"capas\":[" + std::to_string(prims18_[0]) + "," + std::to_string(prims18_[1]) + "],\"cubre\":[" + std::to_string(cub18_[0]) + "," + std::to_string(cub18_[1]) + "," + std::to_string(cub18_[2]) + "," + std::to_string(cub18_[3]) + "," + std::to_string(msCub_) + "," + std::to_string(msVert_) + "],\"filas\":[";
  bool first = true;
  for (auto &kv : S) {
    char b[300];
    std::snprintf(b, sizeof b, "%s[%d,%llu,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f]", first ? "" : ",", kv.first.first, static_cast<unsigned long long>(kv.first.second), kv.second[0], kv.second[1], kv.second[2], kv.second[3], kv.second[4], kv.second[5], kv.second[6]);
    j += b;
    first = false;
  }
  return j + "]}";
}

// ---------- el código que compiló el driver ----------
std::string codigo18(std::map<std::string, std::string> &A) {
  const std::string dir = "/sdcard/Android/data/com.soulnet.spike3/files/cod";
  std::error_code ec;
  std::filesystem::remove_all(dir, ec);
  std::filesystem::create_directories(dir, ec);
  vkDeviceWaitIdle(D.d);
  const auto made = P_.made;
  std::map<uint64_t, VkPipeline> keep;
  keep.swap(P_.cache);
  const VkPipelineCache pc = P_.pcache;
  const int cr = P_.created, jg = P_.juego;
  const double cm = P_.createdMs;
  int n = 0;
  for (const auto &kv : made) {
    const auto &r = kv.second;
    if (r.dbg || r.hue != P_.hue) continue;
    if (A.count("j") && r.juego != std::atoi(A["j"].c_str())) continue;
    VkPipelineCacheCreateInfo ci{VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO};
    VkPipelineCache c = VK_NULL_HANDLE;
    if (vkCreatePipelineCache(D.d, &ci, nullptr, &c) != VK_SUCCESS) continue;
    P_.pcache = c;
    P_.juego = r.juego;
    VkPipeline p = P_.get(D, static_cast<vkc::RC>(r.c), static_cast<vkc::PK>(r.k), r.target, r.depth, false, r.flat, r.feat);
    size_t z = 0;
    vkGetPipelineCacheData(D.d, c, &z, nullptr);
    std::vector<char> b(z);
    if (z && vkGetPipelineCacheData(D.d, c, &z, b.data()) == VK_SUCCESS) {
      const unsigned long long key = vkc::Pipes::programOf(r.c, r.k, r.feat);
      FILE *f = std::fopen((dir + "/" + std::to_string(key) + "_" + std::to_string(r.juego) + ".cache").c_str(), "wb");
      if (f) { std::fwrite(b.data(), 1, z, f); std::fclose(f); n++; }
    }
    vkDestroyPipeline(D.d, p, nullptr);
    P_.cache.clear();
    vkDestroyPipelineCache(D.d, c, nullptr);
  }
  P_.cache.swap(keep);
  P_.pcache = pc;
  P_.made = made;
  P_.created = cr; P_.createdMs = cm; P_.juego = jg;
  return "{\"ok\":true,\"programas\":" + std::to_string(n) + "}";
}

#include "SpikeVk18D.h"
#include "SpikeVk18F.h"
#include "SpikeVk18S.h"
#include "SpikeVk18V.h"
#include "SpikeVk18Tapa.h"
#include "SpikeVk18O.h"
#include "SpikeVk18P.h"
#include "SpikeVk18C.h"
#include "SpikeVk18Img.h"

// ---------- (para mirar las mallas en la PC) cada caja que se dibuja en un cuadro: pasada, caja, programa y su matriz ----------
std::string cajas18(std::map<std::string, std::string> &A) {
  Engine &E = Engine::get();
  auto num = [&](const char *k, double d) { auto it = A.find(k); return it == A.end() ? d : std::atof(it->second.c_str()); };
  const double t = num("t", 7.3), y = num("y", E.scrollY.load());
  const Base18 b0{P_.juego, E.cfg.vkDbg, E.cfg.x18, E.cfg.vlhalf, E.cfg.vlmov};
  aplica18(var18(A.count("v") ? A["v"] : "x:576+j:fp"), b0);
  espejo18();
  vkDeviceWaitIdle(D.d);
  f18_.clear();
  t018_ = 0;
  for (int k = 0; k < 6; k++) cuadro18(t, y, false);
  fin18();
  std::string j = "{\"ok\":true,\"y\":" + std::to_string(y) + ",\"W\":" + std::to_string(sw.ext.width) + ",\"H\":" + std::to_string(sw.ext.height) + ",\"d\":[";
  bool first = true;
  auto uno = [&](int pas, const Item &it, const Dst18 &Q, const SkIRect *R) {
    It18 X;
    const OpI &o = *it.o;
    if (it.mark >= 0 || !prepara18(it, Q, X)) return;
    int id = -1;
    if (o.kind <= K_K) { const Prog &P = *it.g->P; if (o.spr >= 0 && o.spr < static_cast<int>(P.BX.size()) && P.BX[o.spr]) id = P.BX[o.spr]->id18; }
    const uint32_t vk = sv_[X.v0].ref >> 28;
    char b[400];
    std::snprintf(b, sizeof b, "%s[%d,%d,%d,%u,%d,%u,%.4f,%.4f,%.4f,%.4f,%.3f,%.3f,%d,%d,%d,%d]", first ? "" : ",", pas, o.kind, id, it.feat, vk >= 6 ? 1 : 0, it.count, X.pos.a * Q.W / 2, X.pos.b * Q.H / 2, X.pos.c * Q.W / 2, X.pos.d * Q.H / 2,
                  (X.pos.e + 1) * Q.W / 2, (X.pos.f + 1) * Q.H / 2, R ? R->fLeft : 0, R ? R->fTop : 0, R ? R->fRight : static_cast<int>(Q.W), R ? R->fBottom : static_cast<int>(Q.H));
    j += b;
    first = false;
  };
  {
    Dst18 Q;
    Q.k = E.dpr; Q.W = sw.ext.width; Q.H = sw.ext.height;
    for (const Item &it : mainItems) uno(4, it, Q, nullptr);
  }
  for (size_t r = 0; r < preRounds.size() && r < preItems.size(); r++) {
    Dst18 Q;
    Q.W = VLP_W; Q.H = VLP_H;
    const SkIRect *R = nullptr;
    for (const Item &it : preItems[r]) {
      if (it.mark >= 0) { const Seg &sg = preRounds[r][it.mark]; Q.k = sg.g->dpr; Q.ox = -static_cast<double>(static_cast<int>(sg.first)); Q.oy = -static_cast<double>(static_cast<int>(sg.count)); R = &sg.rect; continue; }
      uno(3, it, Q, R);
    }
  }
  aplica18(var18("base"), b0);
  resetHalf();
  forceSync = 2;
  return j + "]}";
}

std::string pedido18(const std::string &req) {
  std::map<std::string, std::string> A;
  size_t a = 0;
  while (a < req.size()) {
    const size_t b = std::min(req.find(';', a), req.size());
    const std::string t = req.substr(a, b - a);
    const size_t e = t.find('=');
    if (e != std::string::npos) A[t.substr(0, e)] = t.substr(e + 1);
    a = b + 1;
  }
  const std::string q = A["que"];
  suelta18();
  std::string r = q == "banco" ? banco18(A) : q == "mapa" ? mapa18(A) : q == "codigo" ? codigo18(A) : q == "imagen" ? imagen18(A) : q == "cajas" ? cajas18(A) : "{\"ok\":false,\"err\":\"pedido\"}";
  tsValid[0] = tsValid[1] = false;
  return r;
}
