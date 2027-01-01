// Decimoctava prueba: un programa suelto para el celular (adb shell, /data/local/tmp/sn18), sin la app. Hace dos cosas:
//   sonda compilar <lista> <salida>   crea cada pipeline con una caché nueva y vacía y guarda lo que compiló el driver
//   sonda medir <lista> [k=v ...]     mide cuánto tarda la GPU con cada pipeline en la misma escena, intercalados
// La lista tiene una línea por pipeline:  nombre|vs.spv|fs.spv|vértices (sv, dv, pv o no)|mezcla (1 o 0)|constantes fs|constantes vs
// (constantes: id=valor separadas por comas). Los enlaces (bindings) son los de la app, más 18 a 21: el atlas en texturas
// 2D comunes (un canal, color, capas y ASTC).
#include <vulkan/vulkan.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <functional>
#include <map>
#include <random>
#include <sstream>
#include <string>
#include <vector>

#define CK(x) do { VkResult r_ = (x); if (r_ != VK_SUCCESS) { std::printf("ERROR %s -> %d (línea %d)\n", #x, (int)r_, __LINE__); std::fflush(stdout); } } while (0)

static VkInstance inst; static VkPhysicalDevice pd; static VkDevice dev; static VkQueue q; static uint32_t qf = 0;
static VkPhysicalDeviceMemoryProperties mp; static VkPhysicalDeviceProperties props; static VkCommandPool pool; static VkSampler samp, sampN;
static std::map<std::string, double> A;  // parámetros k=v
static double arg(const char *k, double d) { auto it = A.find(k); return it == A.end() ? d : it->second; }

struct Buf { VkBuffer b; VkDeviceMemory m; uint8_t *p; VkDeviceSize n; };
struct Img { VkImage i; VkDeviceMemory m; VkImageView v; VkFormat f; int w, h, l; };
static uint32_t memType(uint32_t bits, VkMemoryPropertyFlags want, VkMemoryPropertyFlags avoid = 0) {
  for (uint32_t k = 0; k < mp.memoryTypeCount; k++) if ((bits & (1u << k)) && (mp.memoryTypes[k].propertyFlags & want) == want && !(mp.memoryTypes[k].propertyFlags & avoid)) return k;
  for (uint32_t k = 0; k < mp.memoryTypeCount; k++) if ((bits & (1u << k)) && (mp.memoryTypes[k].propertyFlags & want) == want) return k;
  return 0;
}
static Buf buffer(VkDeviceSize n, VkBufferUsageFlags u) {
  Buf B{}; B.n = n;
  VkBufferCreateInfo c{VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO}; c.size = n; c.usage = u;
  CK(vkCreateBuffer(dev, &c, nullptr, &B.b));
  VkMemoryRequirements r; vkGetBufferMemoryRequirements(dev, B.b, &r);
  VkMemoryAllocateInfo a{VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO}; a.allocationSize = r.size;
  a.memoryTypeIndex = memType(r.memoryTypeBits, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT | VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
  CK(vkAllocateMemory(dev, &a, nullptr, &B.m)); CK(vkBindBufferMemory(dev, B.b, B.m, 0));
  void *p; CK(vkMapMemory(dev, B.m, 0, VK_WHOLE_SIZE, 0, &p)); B.p = (uint8_t *)p; return B;
}
static Img image(VkFormat f, int w, int h, int l, VkImageUsageFlags u, bool arr) {
  Img I{}; I.f = f; I.w = w; I.h = h; I.l = l;
  VkImageCreateInfo c{VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO}; c.imageType = VK_IMAGE_TYPE_2D; c.format = f; c.extent = {(uint32_t)w, (uint32_t)h, 1};
  c.mipLevels = 1; c.arrayLayers = l; c.samples = VK_SAMPLE_COUNT_1_BIT; c.tiling = VK_IMAGE_TILING_OPTIMAL; c.usage = u;
  CK(vkCreateImage(dev, &c, nullptr, &I.i));
  VkMemoryRequirements r; vkGetImageMemoryRequirements(dev, I.i, &r);
  VkMemoryAllocateInfo a{VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO}; a.allocationSize = r.size; a.memoryTypeIndex = memType(r.memoryTypeBits, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT, VK_MEMORY_PROPERTY_LAZILY_ALLOCATED_BIT);
  CK(vkAllocateMemory(dev, &a, nullptr, &I.m)); CK(vkBindImageMemory(dev, I.i, I.m, 0));
  VkImageViewCreateInfo v{VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO}; v.image = I.i; v.viewType = arr ? VK_IMAGE_VIEW_TYPE_2D_ARRAY : VK_IMAGE_VIEW_TYPE_2D; v.format = f;
  v.subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, (uint32_t)l};
  CK(vkCreateImageView(dev, &v, nullptr, &I.v)); return I;
}
static void once(const std::function<void(VkCommandBuffer)> &fn) {
  VkCommandBufferAllocateInfo a{VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO}; a.commandPool = pool; a.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY; a.commandBufferCount = 1;
  VkCommandBuffer c; CK(vkAllocateCommandBuffers(dev, &a, &c));
  VkCommandBufferBeginInfo b{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO}; CK(vkBeginCommandBuffer(c, &b)); fn(c); CK(vkEndCommandBuffer(c));
  VkSubmitInfo s{VK_STRUCTURE_TYPE_SUBMIT_INFO}; s.commandBufferCount = 1; s.pCommandBuffers = &c; CK(vkQueueSubmit(q, 1, &s, VK_NULL_HANDLE)); CK(vkQueueWaitIdle(q));
  vkFreeCommandBuffers(dev, pool, 1, &c);
}
static void bar(VkCommandBuffer c, const Img &I, VkImageLayout a, VkImageLayout b, VkAccessFlags sa, VkAccessFlags da, VkPipelineStageFlags ss, VkPipelineStageFlags ds) {
  VkImageMemoryBarrier m{VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER}; m.oldLayout = a; m.newLayout = b; m.srcAccessMask = sa; m.dstAccessMask = da; m.image = I.i;
  m.srcQueueFamilyIndex = m.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED; m.subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, (uint32_t)I.l};
  vkCmdPipelineBarrier(c, ss, ds, 0, 0, nullptr, 0, nullptr, 1, &m);
}
static bool init() {
  VkApplicationInfo ai{VK_STRUCTURE_TYPE_APPLICATION_INFO}; ai.pApplicationName = "soulnet-spike"; ai.apiVersion = VK_API_VERSION_1_1;
  VkInstanceCreateInfo ic{VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO}; ic.pApplicationInfo = &ai;
  if (vkCreateInstance(&ic, nullptr, &inst) != VK_SUCCESS) { std::printf("sin instancia\n"); return false; }
  uint32_t n = 0; vkEnumeratePhysicalDevices(inst, &n, nullptr); if (!n) { std::printf("sin GPU\n"); return false; }
  std::vector<VkPhysicalDevice> v(n); vkEnumeratePhysicalDevices(inst, &n, v.data()); pd = v[0];
  vkGetPhysicalDeviceMemoryProperties(pd, &mp); vkGetPhysicalDeviceProperties(pd, &props);
  VkPhysicalDeviceFeatures have{}, f{}; vkGetPhysicalDeviceFeatures(pd, &have);
  f.vertexPipelineStoresAndAtomics = have.vertexPipelineStoresAndAtomics; f.independentBlend = have.independentBlend; f.textureCompressionASTC_LDR = have.textureCompressionASTC_LDR;
  f.multiDrawIndirect = have.multiDrawIndirect; f.occlusionQueryPrecise = have.occlusionQueryPrecise; f.fragmentStoresAndAtomics = have.fragmentStoresAndAtomics; f.pipelineStatisticsQuery = have.pipelineStatisticsQuery;
  VkPhysicalDeviceShaderFloat16Int8Features f16{VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SHADER_FLOAT16_INT8_FEATURES}; VkPhysicalDevice16BitStorageFeatures s16{VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_16BIT_STORAGE_FEATURES};
  VkPhysicalDeviceFeatures2 f2{VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2}; f2.pNext = &f16; f16.pNext = &s16; vkGetPhysicalDeviceFeatures2(pd, &f2);
  f16.shaderInt8 = VK_FALSE; s16.storageBuffer16BitAccess = s16.uniformAndStorageBuffer16BitAccess = s16.storagePushConstant16 = VK_FALSE;
  float pr = 1; VkDeviceQueueCreateInfo qc{VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO}; qc.queueFamilyIndex = 0; qc.queueCount = 1; qc.pQueuePriorities = &pr;
  std::vector<const char *> ex; if (f16.shaderFloat16) ex.push_back(VK_KHR_SHADER_FLOAT16_INT8_EXTENSION_NAME);
  VkDeviceCreateInfo dc{VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO}; dc.pNext = &f16; dc.queueCreateInfoCount = 1; dc.pQueueCreateInfos = &qc; dc.pEnabledFeatures = &f; dc.enabledExtensionCount = (uint32_t)ex.size(); dc.ppEnabledExtensionNames = ex.data();
  if (vkCreateDevice(pd, &dc, nullptr, &dev) != VK_SUCCESS) { std::printf("sin dispositivo\n"); return false; }
  vkGetDeviceQueue(dev, 0, 0, &q);
  VkCommandPoolCreateInfo pc{VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO}; pc.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT; CK(vkCreateCommandPool(dev, &pc, nullptr, &pool));
  VkSamplerCreateInfo sc{VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO}; sc.magFilter = sc.minFilter = VK_FILTER_LINEAR; sc.mipmapMode = VK_SAMPLER_MIPMAP_MODE_NEAREST;
  sc.addressModeU = sc.addressModeV = sc.addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE; CK(vkCreateSampler(dev, &sc, nullptr, &samp));
  sc.magFilter = sc.minFilter = VK_FILTER_NEAREST; CK(vkCreateSampler(dev, &sc, nullptr, &sampN));
  return true;
}
static VkRenderPass renderPass(VkFormat f, bool load) {
  VkAttachmentDescription a{}; a.format = f; a.samples = VK_SAMPLE_COUNT_1_BIT; a.loadOp = load ? VK_ATTACHMENT_LOAD_OP_LOAD : VK_ATTACHMENT_LOAD_OP_CLEAR; a.storeOp = VK_ATTACHMENT_STORE_OP_STORE;
  a.stencilLoadOp = VK_ATTACHMENT_LOAD_OP_DONT_CARE; a.stencilStoreOp = VK_ATTACHMENT_STORE_OP_DONT_CARE;
  a.initialLayout = load ? VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL : VK_IMAGE_LAYOUT_UNDEFINED; a.finalLayout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
  VkAttachmentReference r{0, VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL}; VkSubpassDescription s{}; s.pipelineBindPoint = VK_PIPELINE_BIND_POINT_GRAPHICS; s.colorAttachmentCount = 1; s.pColorAttachments = &r;
  VkSubpassDependency d[2]{};
  d[0].srcSubpass = VK_SUBPASS_EXTERNAL; d[0].dstSubpass = 0; d[0].srcStageMask = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT | VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT; d[0].dstStageMask = d[0].srcStageMask;
  d[0].srcAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT; d[0].dstAccessMask = VK_ACCESS_COLOR_ATTACHMENT_READ_BIT | VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT | VK_ACCESS_SHADER_READ_BIT;
  d[1].srcSubpass = 0; d[1].dstSubpass = VK_SUBPASS_EXTERNAL; d[1].srcStageMask = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT; d[1].dstStageMask = VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT; d[1].srcAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT; d[1].dstAccessMask = VK_ACCESS_SHADER_READ_BIT;
  VkRenderPassCreateInfo c{VK_STRUCTURE_TYPE_RENDER_PASS_CREATE_INFO}; c.attachmentCount = 1; c.pAttachments = &a; c.subpassCount = 1; c.pSubpasses = &s; c.dependencyCount = 2; c.pDependencies = d;
  VkRenderPass p; CK(vkCreateRenderPass(dev, &c, nullptr, &p)); return p;
}
static std::vector<char> leer(const std::string &p) { std::ifstream f(p, std::ios::binary); return std::vector<char>((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>()); }
struct V { std::string n, vs, fs, vi; bool blend; std::vector<std::pair<uint32_t, uint32_t>> cf, cv; VkPipeline p = VK_NULL_HANDLE; };
static std::vector<std::string> split(const std::string &s, char c) { std::vector<std::string> o; std::string t; std::stringstream ss(s); while (std::getline(ss, t, c)) o.push_back(t); return o; }
static uint32_t num(const std::string &s) { if (s.find('.') != std::string::npos) { float f = std::strtof(s.c_str(), nullptr); uint32_t u; std::memcpy(&u, &f, 4); return u; } return (uint32_t)std::strtoul(s.c_str(), nullptr, 0); }
static std::vector<V> lista(const std::string &p) {
  std::vector<V> o; std::ifstream f(p); std::string l;
  while (std::getline(f, l)) {
    while (!l.empty() && (l.back() == '\r' || l.back() == ' ')) l.pop_back();
    if (l.empty() || l[0] == '#') continue;
    auto t = split(l, '|'); while (t.size() < 7) t.push_back("");
    V v; v.n = t[0]; v.vs = t[1]; v.fs = t[2]; v.vi = t[3]; v.blend = t[4] != "0";
    for (int k = 0; k < 2; k++) for (auto &c : split(t[5 + k], ',')) { auto e = c.find('='); if (e == std::string::npos) continue; (k ? v.cv : v.cf).push_back({(uint32_t)std::atoi(c.substr(0, e).c_str()), num(c.substr(e + 1))}); }
    o.push_back(v);
  }
  return o;
}
static VkDescriptorSetLayout dsl; static VkPipelineLayout lay; static VkDescriptorSet ds;
static void layout() {
  std::vector<VkDescriptorSetLayoutBinding> b;
  auto add = [&](uint32_t i, VkDescriptorType t) { b.push_back({i, t, 1, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, nullptr}); };
  for (uint32_t i = 0; i <= 5; i++) add(i, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER);
  for (uint32_t i = 6; i <= 12; i++) add(i, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER);
  add(13, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER); add(14, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER); add(15, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER);
  add(16, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER); add(17, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER);
  for (uint32_t i = 18; i <= 21; i++) add(i, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER);
  VkDescriptorSetLayoutCreateInfo c{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO}; c.bindingCount = (uint32_t)b.size(); c.pBindings = b.data(); CK(vkCreateDescriptorSetLayout(dev, &c, nullptr, &dsl));
  VkPushConstantRange pr{VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, 48};
  VkPipelineLayoutCreateInfo p{VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO}; p.setLayoutCount = 1; p.pSetLayouts = &dsl; p.pushConstantRangeCount = 1; p.pPushConstantRanges = &pr; CK(vkCreatePipelineLayout(dev, &p, nullptr, &lay));
}
static bool pipeline(V &v, const std::string &dir, VkRenderPass rp, VkPipelineCache pc) {
  auto a = leer(dir + "/" + v.vs), b = leer(dir + "/" + v.fs);
  if (a.empty() || b.empty()) { std::printf("FALTA %s: %s o %s\n", v.n.c_str(), v.vs.c_str(), v.fs.c_str()); return false; }
  VkShaderModule m[2]; VkShaderModuleCreateInfo sc{VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO};
  sc.codeSize = a.size(); sc.pCode = (const uint32_t *)a.data(); CK(vkCreateShaderModule(dev, &sc, nullptr, &m[0])); sc.codeSize = b.size(); sc.pCode = (const uint32_t *)b.data(); CK(vkCreateShaderModule(dev, &sc, nullptr, &m[1]));
  VkSpecializationInfo si[2]{}; std::vector<VkSpecializationMapEntry> me[2]; std::vector<uint32_t> dt[2];
  for (int k = 0; k < 2; k++) { auto &c = k ? v.cf : v.cv; for (auto &e : c) { me[k].push_back({e.first, (uint32_t)dt[k].size() * 4, 4}); dt[k].push_back(e.second); } si[k] = {(uint32_t)me[k].size(), me[k].data(), dt[k].size() * 4, dt[k].data()}; }
  VkPipelineShaderStageCreateInfo st[2]{};
  for (int k = 0; k < 2; k++) { st[k].sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO; st[k].stage = k ? VK_SHADER_STAGE_FRAGMENT_BIT : VK_SHADER_STAGE_VERTEX_BIT; st[k].module = m[k]; st[k].pName = "main"; st[k].pSpecializationInfo = me[k].empty() ? nullptr : &si[k]; }
  VkVertexInputBindingDescription vb{0, 0, VK_VERTEX_INPUT_RATE_VERTEX}; std::vector<VkVertexInputAttributeDescription> va;
  if (v.vi == "sv") { vb.stride = 16; va = {{0, 0, VK_FORMAT_R32G32_SFLOAT, 0}, {1, 0, VK_FORMAT_R32_UINT, 8}, {2, 0, VK_FORMAT_R32_SFLOAT, 12}}; }
  else if (v.vi == "dv") { vb.stride = 84; va = {{0, 0, VK_FORMAT_R32G32_SFLOAT, 0}, {1, 0, VK_FORMAT_R32G32_SFLOAT, 8}, {2, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 16}, {3, 0, VK_FORMAT_R32G32B32A32_UINT, 32}, {4, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 48}, {5, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 64}, {6, 0, VK_FORMAT_R32_SFLOAT, 80}}; }
  else if (v.vi == "pv") { vb.stride = 64; va = {{0, 0, VK_FORMAT_R32G32_SFLOAT, 0}, {1, 0, VK_FORMAT_R32G32_SFLOAT, 8}, {2, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 16}, {3, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 32}, {4, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 48}}; }
  VkPipelineVertexInputStateCreateInfo vi{VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO}; if (!va.empty()) { vi.vertexBindingDescriptionCount = 1; vi.pVertexBindingDescriptions = &vb; vi.vertexAttributeDescriptionCount = (uint32_t)va.size(); vi.pVertexAttributeDescriptions = va.data(); }
  VkPipelineInputAssemblyStateCreateInfo ia{VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO}; ia.topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
  VkPipelineViewportStateCreateInfo vp{VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO}; vp.viewportCount = vp.scissorCount = 1;
  VkPipelineRasterizationStateCreateInfo rs{VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO}; rs.polygonMode = VK_POLYGON_MODE_FILL; rs.cullMode = VK_CULL_MODE_NONE; rs.lineWidth = 1;
  VkPipelineMultisampleStateCreateInfo ms{VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO}; ms.rasterizationSamples = VK_SAMPLE_COUNT_1_BIT;
  VkPipelineColorBlendAttachmentState cb{}; cb.blendEnable = v.blend; cb.srcColorBlendFactor = cb.srcAlphaBlendFactor = VK_BLEND_FACTOR_ONE; cb.dstColorBlendFactor = cb.dstAlphaBlendFactor = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA; cb.colorWriteMask = 0xF;
  VkPipelineColorBlendStateCreateInfo bl{VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO}; bl.attachmentCount = 1; bl.pAttachments = &cb;
  VkDynamicState dy[2] = {VK_DYNAMIC_STATE_VIEWPORT, VK_DYNAMIC_STATE_SCISSOR}; VkPipelineDynamicStateCreateInfo di{VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO}; di.dynamicStateCount = 2; di.pDynamicStates = dy;
  VkGraphicsPipelineCreateInfo g{VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO}; g.stageCount = 2; g.pStages = st; g.pVertexInputState = &vi; g.pInputAssemblyState = &ia; g.pViewportState = &vp; g.pRasterizationState = &rs; g.pMultisampleState = &ms; g.pColorBlendState = &bl; g.pDynamicState = &di; g.layout = lay; g.renderPass = rp;
  VkResult r = vkCreateGraphicsPipelines(dev, pc, 1, &g, nullptr, &v.p);
  vkDestroyShaderModule(dev, m[0], nullptr); vkDestroyShaderModule(dev, m[1], nullptr);
  if (r != VK_SUCCESS) { std::printf("ERROR pipeline %s: %d\n", v.n.c_str(), (int)r); return false; }
  return true;
}
static int compilar(const std::string &lst, const std::string &out) {
  const std::string dir = lst.substr(0, lst.rfind('/')); layout(); VkRenderPass rp = renderPass(VK_FORMAT_R8G8B8A8_UNORM, false), rp1 = renderPass(VK_FORMAT_R8_UNORM, false); int ok = 0;
  for (V &v : lista(lst)) {
    VkPipelineCacheCreateInfo ci{VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO}; VkPipelineCache pc; CK(vkCreatePipelineCache(dev, &ci, nullptr, &pc));
    if (pipeline(v, dir, v.n.rfind("r8_", 0) == 0 ? rp1 : rp, pc)) {
      size_t n = 0; vkGetPipelineCacheData(dev, pc, &n, nullptr); std::vector<char> b(n); vkGetPipelineCacheData(dev, pc, &n, b.data());
      std::ofstream(out + "/" + v.n + ".cache", std::ios::binary).write(b.data(), (std::streamsize)n); vkDestroyPipeline(dev, v.p, nullptr); ok++;
    }
    vkDestroyPipelineCache(dev, pc, nullptr);
  }
  std::printf("LISTO %d\n", ok); return 0;
}
struct PV { float x, y, u, v; float col[4]; float a[4]; float b[4]; };
static_assert(sizeof(PV) == 64, "PV");
static int medir(const std::string &lst) {
  const std::string dir = lst.substr(0, lst.rfind('/')); layout();
  const int W = (int)arg("w", 1080), H = (int)arg("h", 2400), S = (int)arg("caja", 155), R = (int)arg("rep", 40); const double K = arg("pantallas", 7.5);
  const int P8 = 8, PC = 4, PG = 2048, C8 = 4, CC = 2;  // páginas de un canal y de color, y cuántas por fila en las 2D
  // uso=1: además TRANSFER_SRC (como la app); 2: además COLOR_ATTACHMENT; 4: además STORAGE
  const int uso = (int)arg("uso", 0), CON = (int)arg("contenido", 0);
  const VkImageUsageFlags SU = VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT | (uso & 1 ? VK_IMAGE_USAGE_TRANSFER_SRC_BIT : 0) | (uso & 2 ? VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT : 0) | (uso & 4 ? VK_IMAGE_USAGE_STORAGE_BIT : 0);
  Img a8 = image(VK_FORMAT_R8_UNORM, PG, PG, P8, SU, true), a8b = image(VK_FORMAT_R8_UNORM, PG * C8, PG * (P8 / C8), 1, SU, false);
  Img rg = image(VK_FORMAT_R8G8B8A8_UNORM, PG, PG, PC, SU, true), rgb = image(VK_FORMAT_R8G8B8A8_UNORM, PG * CC, PG * (PC / CC), 1, SU, false);
  Buf st = buffer((VkDeviceSize)PG * PG * 4, VK_BUFFER_USAGE_TRANSFER_SRC_BIT);
  for (const Img *I : {&a8, &a8b, &rg, &rgb}) { VkMemoryRequirements r; vkGetImageMemoryRequirements(dev, I->i, &r); const double lin = (double)I->w * I->h * I->l * (I->f == VK_FORMAT_R8_UNORM ? 1 : 4); std::printf("IMAGEN %s %dx%dx%d memoria %.0f, píxeles %.0f, de más %.3f %%\n", I->f == VK_FORMAT_R8_UNORM ? "R8" : "RGBA8", I->w, I->h, I->l, (double)r.size, lin, ((double)r.size / lin - 1) * 100); }
  uint32_t ruido = 12345;
  std::vector<uint8_t> real;  // (contenido=9: las páginas reales, crudas: real-a8.bin y real-rgba.bin junto a la lista)
  auto llenar = [&](const Img &ar, const Img &d2, int pages, int cols, int bpp) {
    if (CON == 9) { auto f = leer(dir + (bpp == 1 ? "/real-a8.bin" : "/real-rgba.bin")); real.assign(f.begin(), f.end()); std::printf("REAL %d canales: %zu páginas\n", bpp, real.size() / ((size_t)PG * PG * bpp)); }
    for (int p = 0; p < pages; p++) {
      const size_t pb = (size_t)PG * PG * bpp, np = real.size() / pb;
      if (CON == 9 && np) std::memcpy(st.p, real.data() + (p % np) * pb, pb);
      else if (CON == 1) std::memset(st.p, 255, pb);                                                                    // liso
      else if (CON == 2) for (size_t k = 0; k < pb; k++) { ruido = ruido * 1664525u + 1013904223u; st.p[k] = (uint8_t)(ruido >> 24); }  // ruido
      else for (int y = 0; y < PG; y++) for (int x = 0; x < PG; x++) {
        const int c = ((x / 16) ^ (y / 16)) & 1; const uint8_t v = (uint8_t)(c ? 255 - ((x + p * 37) & 63) : (y + p * 11) & 63);
        uint8_t *o = st.p + ((size_t)y * PG + x) * bpp; if (bpp == 1) o[0] = v; else { o[0] = v / 2; o[1] = v / 3; o[2] = v / 4; o[3] = v; }
      }
      once([&](VkCommandBuffer cb) {
        for (int k = 0; k < 2; k++) {
          const Img &I = k ? d2 : ar;
          bar(cb, I, p ? VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL : VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0, VK_ACCESS_TRANSFER_WRITE_BIT, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
          VkBufferImageCopy c{}; c.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, k ? 0u : (uint32_t)p, 1}; c.imageExtent = {(uint32_t)PG, (uint32_t)PG, 1}; if (k) c.imageOffset = {(p % cols) * PG, (p / cols) * PG, 0};
          vkCmdCopyBufferToImage(cb, st.b, I.i, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &c);
          bar(cb, I, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT);
        }
      });
    }
  };
  llenar(a8, a8b, P8, C8, 1); llenar(rg, rgb, PC, CC, 4);
  Img tgt = image(VK_FORMAT_R8G8B8A8_UNORM, W, H, 1, VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_SAMPLED_BIT, false); VkRenderPass rp = renderPass(VK_FORMAT_R8G8B8A8_UNORM, false);
  VkFramebufferCreateInfo fc{VK_STRUCTURE_TYPE_FRAMEBUFFER_CREATE_INFO}; fc.renderPass = rp; fc.attachmentCount = 1; fc.pAttachments = &tgt.v; fc.width = W; fc.height = H; fc.layers = 1; VkFramebuffer fb; CK(vkCreateFramebuffer(dev, &fc, nullptr, &fb));
  // la escena: cajas de S px en lugares al azar (siempre los mismos), cada una con su parte de una página, casi 1:1
  std::mt19937 rng((uint32_t)arg("semilla", 7)); auto U = [&](double a, double b) { return a + (b - a) * (rng() / 4294967296.0); };
  const int N = (int)std::lround(K * W * H / ((double)S * S)); Buf vb = buffer((VkDeviceSize)N * 6 * sizeof(PV), VK_BUFFER_USAGE_VERTEX_BUFFER_BIT); PV *o = (PV *)vb.p; double px = 0; const double esc = arg("escala", 1.07);
  for (int k = 0; k < N; k++) {
    const double x = U(0, W - S), y = U(0, H - S); const int pg = (int)U(0, P8), pc = (int)U(0, PC); const double u0 = U(0, PG - S - 8), v0 = U(0, PG - S - 8), su = S / esc; px += (double)S * S;
    const float al = (float)U(0.3, 1), cr = (float)U(0, 1) * al, cg = (float)U(0, 1) * al, cb = (float)U(0, 1) * al; const double cx[6] = {0, 1, 1, 0, 1, 0}, cy[6] = {0, 0, 1, 0, 1, 1};
    for (int j = 0; j < 6; j++) {
      PV v{}; v.x = (float)((x + cx[j] * S) / W * 2 - 1); v.y = (float)((y + cy[j] * S) / H * 2 - 1); const double u = u0 + cx[j] * su, w = v0 + cy[j] * su; v.u = (float)(u / PG); v.v = (float)(w / PG);
      v.col[0] = cr; v.col[1] = cg; v.col[2] = cb; v.col[3] = al; v.a[0] = (float)pg; v.a[1] = (float)pc; v.a[2] = 1; v.a[3] = 0;
      // (en las 2D: el lugar de la página, ya normalizado; un canal en b.xy y color en b.zw)
      v.b[0] = (float)(((pg % C8) * PG + u) / (PG * C8)); v.b[1] = (float)(((pg / C8) * PG + w) / (PG * (P8 / C8))); v.b[2] = (float)(((pc % CC) * PG + u) / (PG * CC)); v.b[3] = (float)(((pc / CC) * PG + w) / (PG * (PC / CC)));
      *o++ = v;
    }
  }
  Buf dummy = buffer(1 << 20, VK_BUFFER_USAGE_STORAGE_BUFFER_BIT); std::memset(dummy.p, 0, 1 << 20);
  VkDescriptorPoolSize ps[2] = {{VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 16}, {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 32}}; VkDescriptorPoolCreateInfo dp{VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO}; dp.maxSets = 1; dp.poolSizeCount = 2; dp.pPoolSizes = ps; VkDescriptorPool dpl; CK(vkCreateDescriptorPool(dev, &dp, nullptr, &dpl));
  VkDescriptorSetAllocateInfo da{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO}; da.descriptorPool = dpl; da.descriptorSetCount = 1; da.pSetLayouts = &dsl; CK(vkAllocateDescriptorSets(dev, &da, &ds));
  VkDescriptorBufferInfo bi{dummy.b, 0, VK_WHOLE_SIZE}; std::vector<VkWriteDescriptorSet> wr; std::vector<VkDescriptorImageInfo> ii(32); auto W1 = [&](uint32_t b, VkDescriptorType t, const VkDescriptorImageInfo *im) { VkWriteDescriptorSet w{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET}; w.dstSet = ds; w.dstBinding = b; w.descriptorCount = 1; w.descriptorType = t; w.pBufferInfo = im ? nullptr : &bi; w.pImageInfo = im; wr.push_back(w); };
  for (uint32_t b : {0u, 1u, 2u, 3u, 4u, 5u, 13u, 16u, 17u}) W1(b, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, nullptr);
  auto IM = [&](uint32_t b, const Img &I, VkSampler s) { ii[b] = {s, I.v, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL}; W1(b, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &ii[b]); };
  IM(6, a8, samp); IM(7, rg, samp); IM(8, a8b, samp); IM(9, rgb, samp); for (uint32_t b : {10u, 11u, 12u, 14u, 15u}) IM(b, rgb, samp); IM(18, a8b, samp); IM(19, rgb, samp); IM(20, rgb, sampN); IM(21, rgb, samp);
  vkUpdateDescriptorSets(dev, (uint32_t)wr.size(), wr.data(), 0, nullptr);
  auto L = lista(lst); std::vector<V> vs; for (auto &v : L) if (pipeline(v, dir, rp, VK_NULL_HANDLE)) vs.push_back(v); const int n = (int)vs.size(); if (!n) return 1;
  // (dos juegos de comandos: siempre hay uno en vuelo mientras se espera el otro, para que la GPU no pare ni baje de frecuencia)
  VkQueryPoolCreateInfo qi{VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO}; qi.queryType = VK_QUERY_TYPE_TIMESTAMP; qi.queryCount = 4 * n; VkQueryPool qp; CK(vkCreateQueryPool(dev, &qi, nullptr, &qp));
  std::vector<VkCommandBuffer> cb(2 * n); VkCommandBufferAllocateInfo ca{VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO}; ca.commandPool = pool; ca.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY; ca.commandBufferCount = 2 * n; CK(vkAllocateCommandBuffers(dev, &ca, cb.data()));
  const VkRenderPass rpL = renderPass(VK_FORMAT_R8G8B8A8_UNORM, true); const bool cargar = arg("cargar", 0) != 0;
  if (cargar) once([&](VkCommandBuffer c) { bar(c, tgt, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, 0, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT); });
  for (int k = 0; k < 2 * n; k++) {
    VkCommandBufferBeginInfo b{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO}; CK(vkBeginCommandBuffer(cb[k], &b)); vkCmdResetQueryPool(cb[k], qp, 2 * k, 2); vkCmdWriteTimestamp(cb[k], VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, qp, 2 * k);
    VkClearValue cv{}; VkRenderPassBeginInfo r{VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO}; r.renderPass = cargar ? rpL : rp; r.framebuffer = fb; r.renderArea = {{0, 0}, {(uint32_t)W, (uint32_t)H}}; r.clearValueCount = 1; r.pClearValues = &cv; vkCmdBeginRenderPass(cb[k], &r, VK_SUBPASS_CONTENTS_INLINE);
    VkViewport vp{0, 0, (float)W, (float)H, 0, 1}; vkCmdSetViewport(cb[k], 0, 1, &vp); vkCmdSetScissor(cb[k], 0, 1, &r.renderArea); vkCmdBindPipeline(cb[k], VK_PIPELINE_BIND_POINT_GRAPHICS, vs[k % n].p); vkCmdBindDescriptorSets(cb[k], VK_PIPELINE_BIND_POINT_GRAPHICS, lay, 0, 1, &ds, 0, nullptr);
    const float pcv[12] = {1, 1, 0.9999f, 0.0001f, 1, 1, 0, 0, 0, 0, 0, 0}; vkCmdPushConstants(cb[k], lay, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, 48, pcv); VkDeviceSize z = 0; vkCmdBindVertexBuffers(cb[k], 0, 1, &vb.b, &z);
    const int dib = std::max(1, (int)arg("dibujos", 150)); for (int d = 0; d < dib; d++) { const int a = N * d / dib, e = N * (d + 1) / dib; vkCmdDraw(cb[k], (uint32_t)(6 * (e - a)), 1, (uint32_t)(6 * a), 0); }
    // (vacios: dibujos de 3 vértices en el mismo punto, para ver si cuentan cuando el driver elige cómo pintar la pasada)
    for (int d = 0; d < (int)arg("vacios", 0); d++) vkCmdDraw(cb[k], 1, 1, 0, 0);
    vkCmdEndRenderPass(cb[k]); vkCmdWriteTimestamp(cb[k], VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qp, 2 * k + 1); CK(vkEndCommandBuffer(cb[k]));
  }
  std::vector<std::vector<double>> t(n); VkFenceCreateInfo fi{VK_STRUCTURE_TYPE_FENCE_CREATE_INFO}; VkFence fe[2]; for (auto &f : fe) CK(vkCreateFence(dev, &fi, nullptr, &f)); std::vector<int> ord(n); for (int k = 0; k < n; k++) ord[k] = k;
  auto mandar = [&](int g) { std::vector<VkCommandBuffer> s; std::shuffle(ord.begin(), ord.end(), rng); for (int k : ord) s.push_back(cb[g * n + k]); VkSubmitInfo si{VK_STRUCTURE_TYPE_SUBMIT_INFO}; si.commandBufferCount = (uint32_t)s.size(); si.pCommandBuffers = s.data(); CK(vkQueueSubmit(q, 1, &si, fe[g])); };
  auto juntar = [&](int g, bool vale) {
    CK(vkWaitForFences(dev, 1, &fe[g], VK_TRUE, ~0ull)); vkResetFences(dev, 1, &fe[g]); std::vector<uint64_t> r(2 * n); CK(vkGetQueryPoolResults(dev, qp, (uint32_t)(2 * g * n), (uint32_t)r.size(), r.size() * 8, r.data(), 8, VK_QUERY_RESULT_64_BIT | VK_QUERY_RESULT_WAIT_BIT));
    if (vale) for (int k = 0; k < n; k++) t[k].push_back((r[2 * k + 1] - r[2 * k]) * (double)props.limits.timestampPeriod / 1e6);
  };
  const auto ini = std::chrono::steady_clock::now(); auto seg = [&] { return std::chrono::duration<double>(std::chrono::steady_clock::now() - ini).count(); };
  const double cal = arg("calentar", 1.2); mandar(0); mandar(1); for (int g = 0, hechas = 0; hechas < R; g ^= 1) { const bool vale = seg() > cal; juntar(g, vale); hechas += vale; mandar(g); } juntar(0, false); juntar(1, false);
  std::printf("ESCENA cajas %d de %d px, %.2f Mfrag, %d repeticiones\n", N, S, px / 1e6, R);
  std::map<std::string, double> mm;
  for (int k = 0; k < n; k++) {
    std::vector<double> d; for (size_t j = 0; j < t[k].size(); j++) d.push_back(t[k][j] - t[0][j]); auto med = [](std::vector<double> x) { std::sort(x.begin(), x.end()); return x[x.size() / 2]; }; const double m = med(t[k]), dm = med(d); std::vector<double> dv; for (double x : d) dv.push_back(std::fabs(x - dm)); const double se = 1.4826 * med(dv) * 1.2533 / std::sqrt((double)d.size());
    std::printf("MEDIDA %-34s %8.3f ms  %7.4f ms/Mfrag  dif %+7.3f ± %.3f\n", vs[k].n.c_str(), m, m / (px / 1e6), dm, 1.96 * se); mm[vs[k].n] = m;
  }
  if (mm.count("reloj32") && mm.count("reloj64")) std::printf("RELOJ %.0f MHz (128 ciclos de más por píxel, 256 píxeles por ciclo)\n", px * 128 / 256 / ((mm["reloj64"] - mm["reloj32"]) * 1e-3) / 1e6);
  return 0;
}
int main(int c, char **v) {
  if (c < 3) { std::printf("uso: sonda compilar <lista> <salida> | sonda medir <lista> [k=v ...]\n"); return 1; }
  for (int k = 3; k < c; k++) { const char *e = std::strchr(v[k], '='); if (e) A[std::string(v[k], e - v[k])] = std::atof(e + 1); }
  if (!init()) return 1; std::printf("GPU %s, driver %x\n", props.deviceName, props.driverVersion);
  return !std::strcmp(v[1], "compilar") ? compilar(v[2], v[3]) : medir(v[2]);
}
