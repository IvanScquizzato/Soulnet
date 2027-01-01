#pragma once
// Spike Soulnet, séptima prueba ("Renderer propio para el cuadro", docs/tecnologia.md): lo básico de Vulkan para el
// renderer propio (SpikeVk.h): instancia, dispositivo, la cadena de imágenes de la SurfaceView, buffers, imágenes,
// pasadas y pipelines. Solo lo incluye SpikeFeedThread.cpp.
#include <vulkan/vulkan.h>
#include <vulkan/vulkan_android.h>

#include <android/native_window.h>

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <map>
#include <string>
#include <vector>

#include "SpikeFeed.h"
#include "SpikeVkShaders.h"

namespace snfeed {
namespace vkc {

inline void fail(const char *where, VkResult r) {
  char b[200];
  std::snprintf(b, sizeof b, "SNRUN {\"ev\":\"error\",\"where\":\"vk.%s\",\"msg\":\"VkResult %d\"}", where, static_cast<int>(r));
  logLine(b);
}
#define VKC(x)                                   \
  do {                                           \
    VkResult r_ = (x);                           \
    if (r_ != VK_SUCCESS) snfeed::vkc::fail(#x, r_); \
  } while (0)

struct Buf {
  VkBuffer b = VK_NULL_HANDLE;
  VkDeviceMemory m = VK_NULL_HANDLE;
  uint8_t *p = nullptr;
  VkDeviceSize size = 0;
};
struct Img {
  VkImage i = VK_NULL_HANDLE;
  VkDeviceMemory m = VK_NULL_HANDLE;
  VkImageView v = VK_NULL_HANDLE;          // toda la imagen (arreglo o 2D)
  std::vector<VkImageView> lv;             // (una por capa, para dibujar en ella)
  VkFormat f = VK_FORMAT_UNDEFINED;
  int w = 0, h = 0, layers = 1;
  VkDeviceSize bytes = 0;
};

// reparte un rango [0, cap) en tramos (el primero que entra), con los libres unidos
struct Alloc {
  uint32_t cap = 0;
  std::map<uint32_t, uint32_t> fr;  // inicio -> largo
  void init(uint32_t c) { cap = c; fr.clear(); fr[0] = c; }
  uint32_t get(uint32_t n) {
    if (!n) n = 1;
    for (auto it = fr.begin(); it != fr.end(); ++it) {
      if (it->second < n) continue;
      const uint32_t o = it->first, len = it->second;
      fr.erase(it);
      if (len > n) fr[o + n] = len - n;
      return o;
    }
    return UINT32_MAX;
  }
  void put(uint32_t o, uint32_t n) {
    if (o == UINT32_MAX || !n) return;
    auto it = fr.emplace(o, n).first;
    auto nx = std::next(it);
    if (nx != fr.end() && it->first + it->second == nx->first) { it->second += nx->second; fr.erase(nx); }
    if (it != fr.begin()) {
      auto pv = std::prev(it);
      if (pv->first + pv->second == it->first) { pv->second += it->second; fr.erase(it); }
    }
  }
  uint32_t freeCount() const {
    uint32_t s = 0;
    for (auto &kv : fr) s += kv.second;
    return s;
  }
};

// las clases de pasadas (las compatibles comparten pipelines): la pantalla (y su captura), la pantalla con las capas en
// el mosaico, una textura RGBA (capas armadas antes y baja resolución) y una de un canal (desenfoque en vivo y pasos)
// (los bits de FEAT que eligen la variante; los mismos que FT_* de SpikeVk.h y main.frag)
constexpr uint32_t FT_CARD_ = 4096, FT_M1_ = 8192, FT_M2_ = 16384, FT_M3_ = 32768;
// (octava prueba, vsmall) la clave dice exactamente lo que necesita cada caja (la constante EXACT de main.frag)
constexpr uint32_t FT_EXACT_ = 0x10000;
constexpr uint32_t FT_HUE_ = 2048;
constexpr uint32_t FT_GEM_ = 512;  // (decimoctava prueba, X_SOLAPE) la parte de una capa que va directo: solo en los programas mínimos
constexpr uint32_t FT_NB_ = 0x20000;  // (decimoctava prueba) sin mezclar con lo de abajo
// (novena prueba) bits de la clave que no van a FEAT: SOFT, lo que se dibuja es desenfocado (vrs: fragmentos grandes);
// KNOCK, las piezas de una capa reemplazada por la cobertura de lo de arriba (vknock; constante KNOCK de main.frag);
// CTR, el centro plano de una caja, que escribe su profundidad; STRICT, la caja que va después de su centro, con la
// prueba de profundidad estricta (vsplit)
constexpr uint32_t FT_SOFT_ = 0x20000, FT_KNOCK_ = 0x40000, FT_CTR_ = 0x80000, FT_STRICT_ = 0x100000;
enum RC { RC_MAIN = 0, RC_TILE, RC_OFF, RC_R8, RC_MAIN0, RC_N };  // (RC_MAIN0: la principal sin profundidad ni stencil)
// los pipelines: cajas de los posts, lo armado en la CPU (sin y con la prueba del stencil), el stencil de los recortes
// del Fondo, la oclusión (solo profundidad), el desenfoque y la mezcla de una capa del mosaico
enum PK { PK_STATIC = 0, PK_DYN, PK_DYN_ST, PK_STENCIL, PK_OCC, PK_BLUR, PK_COMP, PK_FV, PK_N };  // (PK_FV: decimoctava prueba, los vértices terminados)

struct Dev {
  VkInstance inst = VK_NULL_HANDLE;
  VkPhysicalDevice pd = VK_NULL_HANDLE;
  VkDevice d = VK_NULL_HANDLE;
  VkQueue q = VK_NULL_HANDLE;
  uint32_t qf = 0;
  VkPhysicalDeviceMemoryProperties mp{};
  VkPhysicalDeviceProperties props{};
  float tsPeriod = 1;
  bool astc = false, lazy = false;
  VkFormat dsFmt = VK_FORMAT_D24_UNORM_S8_UINT;
  bool occPrecise = false;
  bool fragAtomics = false, pipeStats = false;
  // (novena prueba, vrs) el sombreado variable: si el dispositivo tiene la extensión, si deja elegir la tasa por pipeline,
  // por triángulo y con una imagen; y las tasas que ofrece (para 1 muestra), como texto JSON
  bool vrsExt = false, vrsPipe = false, vrsPrim = false, vrsAtt = false;
  bool dispTiming = false;  // (décima prueba) VK_GOOGLE_display_timing
  std::string vrsRates = "[]";
  PFN_vkCmdSetFragmentShadingRateKHR setRate = nullptr;
  VkCommandPool pool = VK_NULL_HANDLE;

  bool float16 = false, io16 = false;  // (vf16: shaderFloat16 y storageInputOutput16)
  bool init() {
    if (d) return true;
    VkApplicationInfo ai{VK_STRUCTURE_TYPE_APPLICATION_INFO};
    ai.pApplicationName = "soulnet-spike";
    ai.apiVersion = VK_API_VERSION_1_1;
    const char *ext[] = {VK_KHR_SURFACE_EXTENSION_NAME, VK_KHR_ANDROID_SURFACE_EXTENSION_NAME};
    VkInstanceCreateInfo ic{VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO};
    ic.pApplicationInfo = &ai;
    ic.enabledExtensionCount = 2;
    ic.ppEnabledExtensionNames = ext;
    if (vkCreateInstance(&ic, nullptr, &inst) != VK_SUCCESS) { fail("instance", VK_ERROR_INITIALIZATION_FAILED); return false; }
    uint32_t n = 0;
    vkEnumeratePhysicalDevices(inst, &n, nullptr);
    if (!n) return false;
    std::vector<VkPhysicalDevice> pds(n);
    vkEnumeratePhysicalDevices(inst, &n, pds.data());
    pd = pds[0];
    vkGetPhysicalDeviceMemoryProperties(pd, &mp);
    vkGetPhysicalDeviceProperties(pd, &props);
    tsPeriod = props.limits.timestampPeriod;
    VkPhysicalDeviceFeatures have{};
    vkGetPhysicalDeviceFeatures(pd, &have);
    astc = have.textureCompressionASTC_LDR;
    for (uint32_t k = 0; k < mp.memoryTypeCount; k++)
      if (mp.memoryTypes[k].propertyFlags & VK_MEMORY_PROPERTY_LAZILY_ALLOCATED_BIT) lazy = true;
    uint32_t nq = 0;
    vkGetPhysicalDeviceQueueFamilyProperties(pd, &nq, nullptr);
    std::vector<VkQueueFamilyProperties> qs(nq);
    vkGetPhysicalDeviceQueueFamilyProperties(pd, &nq, qs.data());
    for (uint32_t k = 0; k < nq; k++)
      if (qs[k].queueFlags & VK_QUEUE_GRAPHICS_BIT) { qf = k; break; }
    float pri = 1;
    VkDeviceQueueCreateInfo qc{VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO};
    qc.queueFamilyIndex = qf;
    qc.queueCount = 1;
    qc.pQueuePriorities = &pri;
    VkPhysicalDeviceFeatures f{};
    f.vertexPipelineStoresAndAtomics = have.vertexPipelineStoresAndAtomics;
    f.independentBlend = have.independentBlend;
    f.textureCompressionASTC_LDR = have.textureCompressionASTC_LDR;
    f.multiDrawIndirect = have.multiDrawIndirect;
    f.occlusionQueryPrecise = have.occlusionQueryPrecise;
    occPrecise = have.occlusionQueryPrecise;
    // (prueba rápida de la GPU: el conteo de píxeles escribe desde el shader de píxeles, y las ejecuciones del shader de
    // píxeles de la pasada principal salen de una consulta de estadísticas)
    f.fragmentStoresAndAtomics = have.fragmentStoresAndAtomics;
    f.pipelineStatisticsQuery = have.pipelineStatisticsQuery;
    fragAtomics = have.fragmentStoresAndAtomics;
    pipeStats = have.pipelineStatisticsQuery;
    // (novena prueba) el sombreado variable (VK_KHR_fragment_shading_rate, que pide VK_KHR_create_renderpass2)
    std::vector<const char *> dext = {VK_KHR_SWAPCHAIN_EXTENSION_NAME};
    VkPhysicalDeviceFragmentShadingRateFeaturesKHR fsr{VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FRAGMENT_SHADING_RATE_FEATURES_KHR};
    {
      uint32_t ne = 0;
      vkEnumerateDeviceExtensionProperties(pd, nullptr, &ne, nullptr);
      std::vector<VkExtensionProperties> es(ne);
      vkEnumerateDeviceExtensionProperties(pd, nullptr, &ne, es.data());
      bool rp2 = false;
      for (auto &e : es) {
        if (!std::strcmp(e.extensionName, VK_KHR_FRAGMENT_SHADING_RATE_EXTENSION_NAME)) vrsExt = true;
        if (!std::strcmp(e.extensionName, VK_KHR_CREATE_RENDERPASS_2_EXTENSION_NAME)) rp2 = true;
        // (décima prueba) cuándo se mostró cada cuadro
        if (!std::strcmp(e.extensionName, VK_GOOGLE_DISPLAY_TIMING_EXTENSION_NAME)) dispTiming = true;
      }
      if (dispTiming) dext.push_back(VK_GOOGLE_DISPLAY_TIMING_EXTENSION_NAME);
      auto gf2 = reinterpret_cast<PFN_vkGetPhysicalDeviceFeatures2>(vkGetInstanceProcAddr(inst, "vkGetPhysicalDeviceFeatures2"));
      if (vrsExt && rp2 && gf2) {
        VkPhysicalDeviceFeatures2 f2{VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2};
        f2.pNext = &fsr;
        gf2(pd, &f2);
        vrsPipe = fsr.pipelineFragmentShadingRate;
        vrsPrim = fsr.primitiveFragmentShadingRate;
        vrsAtt = fsr.attachmentFragmentShadingRate;
        auto gr = reinterpret_cast<PFN_vkGetPhysicalDeviceFragmentShadingRatesKHR>(vkGetInstanceProcAddr(inst, "vkGetPhysicalDeviceFragmentShadingRatesKHR"));
        if (gr) {
          uint32_t nr = 0;
          gr(pd, &nr, nullptr);
          std::vector<VkPhysicalDeviceFragmentShadingRateKHR> rs(nr, {VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FRAGMENT_SHADING_RATE_KHR});
          gr(pd, &nr, rs.data());
          vrsRates = "[";
          for (uint32_t k = 0; k < nr; k++) {
            if (!(rs[k].sampleCounts & VK_SAMPLE_COUNT_1_BIT)) continue;
            vrsRates += (vrsRates.size() > 1 ? ",\"" : "\"") + std::to_string(rs[k].fragmentSize.width) + "x" + std::to_string(rs[k].fragmentSize.height) + "\"";
          }
          vrsRates += "]";
        }
        if (vrsPipe) {
          dext.push_back(VK_KHR_CREATE_RENDERPASS_2_EXTENSION_NAME);
          dext.push_back(VK_KHR_FRAGMENT_SHADING_RATE_EXTENSION_NAME);
          fsr.attachmentFragmentShadingRate = VK_FALSE;
        }
      }
    }
    // (decimotercera prueba, vf16) las cuentas en 16 bits en los shaders y los números que pasan de vértices a píxeles
    VkPhysicalDeviceShaderFloat16Int8Features f16{VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SHADER_FLOAT16_INT8_FEATURES};
    VkPhysicalDevice16BitStorageFeatures s16{VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_16BIT_STORAGE_FEATURES};
    {
      uint32_t ne = 0;
      vkEnumerateDeviceExtensionProperties(pd, nullptr, &ne, nullptr);
      std::vector<VkExtensionProperties> es(ne);
      vkEnumerateDeviceExtensionProperties(pd, nullptr, &ne, es.data());
      bool ext16 = false;
      for (auto &e : es)
        if (!std::strcmp(e.extensionName, VK_KHR_SHADER_FLOAT16_INT8_EXTENSION_NAME)) ext16 = true;
      auto gf2 = reinterpret_cast<PFN_vkGetPhysicalDeviceFeatures2>(vkGetInstanceProcAddr(inst, "vkGetPhysicalDeviceFeatures2"));
      if (ext16 && gf2) {
        VkPhysicalDeviceFeatures2 f2{VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2};
        f2.pNext = &f16;
        f16.pNext = &s16;
        gf2(pd, &f2);
        float16 = f16.shaderFloat16;
        io16 = float16 && s16.storageInputOutput16;
        // (se pide solo lo que se usa)
        f16.shaderInt8 = VK_FALSE;
        s16.storageBuffer16BitAccess = s16.uniformAndStorageBuffer16BitAccess = s16.storagePushConstant16 = VK_FALSE;
        f16.pNext = nullptr;
        s16.pNext = nullptr;
        if (float16) dext.push_back(VK_KHR_SHADER_FLOAT16_INT8_EXTENSION_NAME);
      }
    }
    VkDeviceCreateInfo dc{VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO};
    if (vrsPipe) dc.pNext = &fsr;
    if (float16) { f16.pNext = const_cast<void *>(dc.pNext); dc.pNext = &f16; }
    if (io16) { s16.pNext = const_cast<void *>(dc.pNext); dc.pNext = &s16; }
    dc.queueCreateInfoCount = 1;
    dc.pQueueCreateInfos = &qc;
    dc.enabledExtensionCount = static_cast<uint32_t>(dext.size());
    dc.ppEnabledExtensionNames = dext.data();
    dc.pEnabledFeatures = &f;
    if (vkCreateDevice(pd, &dc, nullptr, &d) != VK_SUCCESS) { fail("device", VK_ERROR_INITIALIZATION_FAILED); return false; }
    vkGetDeviceQueue(d, qf, 0, &q);
    if (vrsPipe) setRate = reinterpret_cast<PFN_vkCmdSetFragmentShadingRateKHR>(vkGetDeviceProcAddr(d, "vkCmdSetFragmentShadingRateKHR"));
    // (profundidad y stencil: el primero que se puede usar como adjunto)
    for (VkFormat cand : {VK_FORMAT_D24_UNORM_S8_UINT, VK_FORMAT_D32_SFLOAT_S8_UINT}) {
      VkFormatProperties fp;
      vkGetPhysicalDeviceFormatProperties(pd, cand, &fp);
      if (fp.optimalTilingFeatures & VK_FORMAT_FEATURE_DEPTH_STENCIL_ATTACHMENT_BIT) { dsFmt = cand; break; }
    }
    VkCommandPoolCreateInfo pc{VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO};
    pc.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    pc.queueFamilyIndex = qf;
    VKC(vkCreateCommandPool(d, &pc, nullptr, &pool));
    return true;
  }

  uint32_t memType(uint32_t bits, VkMemoryPropertyFlags want, VkMemoryPropertyFlags avoid = 0) const {
    for (uint32_t k = 0; k < mp.memoryTypeCount; k++)
      if ((bits & (1u << k)) && (mp.memoryTypes[k].propertyFlags & want) == want && !(mp.memoryTypes[k].propertyFlags & avoid)) return k;
    for (uint32_t k = 0; k < mp.memoryTypeCount; k++)
      if ((bits & (1u << k)) && (mp.memoryTypes[k].propertyFlags & want) == want) return k;
    return UINT32_MAX;
  }
  // un buffer visible desde la CPU (en el Moto g84 la memoria es la misma)
  Buf buffer(VkDeviceSize size, VkBufferUsageFlags usage) {
    Buf B;
    B.size = size;
    VkBufferCreateInfo bc{VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO};
    bc.size = size;
    bc.usage = usage;
    VKC(vkCreateBuffer(d, &bc, nullptr, &B.b));
    VkMemoryRequirements mr;
    vkGetBufferMemoryRequirements(d, B.b, &mr);
    VkMemoryAllocateInfo ma{VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO};
    ma.allocationSize = mr.size;
    ma.memoryTypeIndex = memType(mr.memoryTypeBits, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT | VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    if (ma.memoryTypeIndex == UINT32_MAX) ma.memoryTypeIndex = memType(mr.memoryTypeBits, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT);
    VKC(vkAllocateMemory(d, &ma, nullptr, &B.m));
    VKC(vkBindBufferMemory(d, B.b, B.m, 0));
    void *p = nullptr;
    VKC(vkMapMemory(d, B.m, 0, VK_WHOLE_SIZE, 0, &p));
    B.p = static_cast<uint8_t *>(p);
    return B;
  }
  void free(Buf &B) {
    if (B.b) vkDestroyBuffer(d, B.b, nullptr);
    if (B.m) vkFreeMemory(d, B.m, nullptr);
    B = Buf();
  }
  // una imagen (2D o arreglo); transient: un adjunto que vive en la memoria del mosaico (memoria perezosa)
  Img image(VkFormat fmt, int w, int h, int layers, VkImageUsageFlags usage, VkImageAspectFlags aspect, bool transient = false, bool perLayer = false) {
    Img I;
    I.f = fmt; I.w = w; I.h = h; I.layers = layers;
    VkImageCreateInfo ic{VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO};
    ic.imageType = VK_IMAGE_TYPE_2D;
    ic.format = fmt;
    ic.extent = {static_cast<uint32_t>(w), static_cast<uint32_t>(h), 1};
    ic.mipLevels = 1;
    ic.arrayLayers = static_cast<uint32_t>(layers);
    ic.samples = VK_SAMPLE_COUNT_1_BIT;
    ic.tiling = VK_IMAGE_TILING_OPTIMAL;
    ic.usage = usage | (transient && lazy ? VK_IMAGE_USAGE_TRANSIENT_ATTACHMENT_BIT : 0);
    ic.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    if (vkCreateImage(d, &ic, nullptr, &I.i) != VK_SUCCESS) { fail("image", VK_ERROR_OUT_OF_DEVICE_MEMORY); I.i = VK_NULL_HANDLE; return I; }
    VkMemoryRequirements mr;
    vkGetImageMemoryRequirements(d, I.i, &mr);
    VkMemoryAllocateInfo ma{VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO};
    ma.allocationSize = mr.size;
    ma.memoryTypeIndex = transient && lazy ? memType(mr.memoryTypeBits, VK_MEMORY_PROPERTY_LAZILY_ALLOCATED_BIT) : memType(mr.memoryTypeBits, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT, VK_MEMORY_PROPERTY_LAZILY_ALLOCATED_BIT);
    I.bytes = mr.size;
    if (vkAllocateMemory(d, &ma, nullptr, &I.m) != VK_SUCCESS) {
      fail("imageMem", VK_ERROR_OUT_OF_DEVICE_MEMORY);
      vkDestroyImage(d, I.i, nullptr);
      I.i = VK_NULL_HANDLE;
      return I;
    }
    VKC(vkBindImageMemory(d, I.i, I.m, 0));
    VkImageViewCreateInfo vc{VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO};
    vc.image = I.i;
    vc.viewType = layers > 1 || (usage & VK_IMAGE_USAGE_SAMPLED_BIT && perLayer) ? VK_IMAGE_VIEW_TYPE_2D_ARRAY : VK_IMAGE_VIEW_TYPE_2D;
    vc.format = fmt;
    vc.subresourceRange = {aspect, 0, 1, 0, static_cast<uint32_t>(layers)};
    VKC(vkCreateImageView(d, &vc, nullptr, &I.v));
    if (perLayer) {
      for (int k = 0; k < layers; k++) {
        VkImageView v;
        vc.viewType = VK_IMAGE_VIEW_TYPE_2D;
        vc.subresourceRange = {aspect, 0, 1, static_cast<uint32_t>(k), 1};
        VKC(vkCreateImageView(d, &vc, nullptr, &v));
        I.lv.push_back(v);
      }
    }
    return I;
  }
  void free(Img &I) {
    for (auto v : I.lv) vkDestroyImageView(d, v, nullptr);
    if (I.v) vkDestroyImageView(d, I.v, nullptr);
    if (I.i) vkDestroyImage(d, I.i, nullptr);
    if (I.m) vkFreeMemory(d, I.m, nullptr);
    I = Img();
  }
  VkShaderModule shader(const uint32_t *code, size_t bytes) {
    VkShaderModuleCreateInfo sc{VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO};
    sc.codeSize = bytes;
    sc.pCode = code;
    VkShaderModule m = VK_NULL_HANDLE;
    VKC(vkCreateShaderModule(d, &sc, nullptr, &m));
    return m;
  }
};

inline void barrier(VkCommandBuffer cb, VkImage img, VkImageAspectFlags aspect, uint32_t layer0, uint32_t nl, VkImageLayout from, VkImageLayout to,
                    VkAccessFlags sa, VkAccessFlags da, VkPipelineStageFlags ss, VkPipelineStageFlags ds) {
  VkImageMemoryBarrier b{VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER};
  b.oldLayout = from;
  b.newLayout = to;
  b.srcAccessMask = sa;
  b.dstAccessMask = da;
  b.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
  b.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
  b.image = img;
  b.subresourceRange = {aspect, 0, 1, layer0, nl};
  vkCmdPipelineBarrier(cb, ss, ds, 0, 0, nullptr, 0, nullptr, 1, &b);
}

// la cadena de imágenes de la SurfaceView
struct Swap {
  uint32_t quiere = 4;  // (cuántas imágenes; con la demora un período más larga, X_DEMORA, una más)
  VkSurfaceKHR surf = VK_NULL_HANDLE;
  VkSwapchainKHR sc = VK_NULL_HANDLE;
  VkFormat fmt = VK_FORMAT_R8G8B8A8_UNORM;
  VkExtent2D ext{0, 0};
  std::vector<VkImage> imgs;
  std::vector<VkImageView> views;
  std::vector<VkSemaphore> done;  // (una por imagen: terminó de dibujarse)

  bool create(Dev &D, ANativeWindow *w) {
    VkAndroidSurfaceCreateInfoKHR ac{VK_STRUCTURE_TYPE_ANDROID_SURFACE_CREATE_INFO_KHR};
    ac.window = w;
    if (vkCreateAndroidSurfaceKHR(D.inst, &ac, nullptr, &surf) != VK_SUCCESS) { fail("surface", VK_ERROR_SURFACE_LOST_KHR); return false; }
    VkBool32 ok = VK_FALSE;
    vkGetPhysicalDeviceSurfaceSupportKHR(D.pd, D.qf, surf, &ok);
    if (!ok) { fail("present", VK_ERROR_FEATURE_NOT_PRESENT); return false; }
    VkSurfaceCapabilitiesKHR caps;
    vkGetPhysicalDeviceSurfaceCapabilitiesKHR(D.pd, surf, &caps);
    uint32_t nf = 0;
    vkGetPhysicalDeviceSurfaceFormatsKHR(D.pd, surf, &nf, nullptr);
    std::vector<VkSurfaceFormatKHR> fs(nf);
    vkGetPhysicalDeviceSurfaceFormatsKHR(D.pd, surf, &nf, fs.data());
    fmt = fs.empty() ? VK_FORMAT_R8G8B8A8_UNORM : fs[0].format;
    VkColorSpaceKHR cs = fs.empty() ? VK_COLOR_SPACE_SRGB_NONLINEAR_KHR : fs[0].colorSpace;
    for (auto &f : fs)
      if (f.format == VK_FORMAT_R8G8B8A8_UNORM) { fmt = f.format; cs = f.colorSpace; }
    ext = caps.currentExtent;
    if (ext.width == UINT32_MAX) ext = {static_cast<uint32_t>(ANativeWindow_getWidth(w)), static_cast<uint32_t>(ANativeWindow_getHeight(w))};
    VkSwapchainCreateInfoKHR sci{VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR};
    sci.surface = surf;
    sci.minImageCount = std::max(quiere, caps.minImageCount);  // (scroll parejo: con 3, la demora constante hacía esperar un búfer)
    if (caps.maxImageCount) sci.minImageCount = std::min(sci.minImageCount, caps.maxImageCount);
    sci.imageFormat = fmt;
    sci.imageColorSpace = cs;
    sci.imageExtent = ext;
    sci.imageArrayLayers = 1;
    sci.imageUsage = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT;
    sci.imageSharingMode = VK_SHARING_MODE_EXCLUSIVE;
    sci.preTransform = (caps.supportedTransforms & VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR) ? VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR : caps.currentTransform;
    sci.compositeAlpha = (caps.supportedCompositeAlpha & VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR) ? VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR : VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR;
    sci.presentMode = VK_PRESENT_MODE_FIFO_KHR;
    sci.clipped = VK_TRUE;
    if (vkCreateSwapchainKHR(D.d, &sci, nullptr, &sc) != VK_SUCCESS) { fail("swapchain", VK_ERROR_INITIALIZATION_FAILED); return false; }
    uint32_t ni = 0;
    vkGetSwapchainImagesKHR(D.d, sc, &ni, nullptr);
    imgs.resize(ni);
    vkGetSwapchainImagesKHR(D.d, sc, &ni, imgs.data());
    for (VkImage im : imgs) {
      VkImageViewCreateInfo vc{VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO};
      vc.image = im;
      vc.viewType = VK_IMAGE_VIEW_TYPE_2D;
      vc.format = fmt;
      vc.subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
      VkImageView v;
      VKC(vkCreateImageView(D.d, &vc, nullptr, &v));
      views.push_back(v);
      VkSemaphoreCreateInfo si{VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO};
      VkSemaphore s;
      VKC(vkCreateSemaphore(D.d, &si, nullptr, &s));
      done.push_back(s);
    }
    return true;
  }
  void destroy(Dev &D) {
    for (auto v : views) vkDestroyImageView(D.d, v, nullptr);
    for (auto s : done) vkDestroySemaphore(D.d, s, nullptr);
    views.clear(); done.clear(); imgs.clear();
    if (sc) vkDestroySwapchainKHR(D.d, sc, nullptr);
    if (surf) vkDestroySurfaceKHR(D.inst, surf, nullptr);
    sc = VK_NULL_HANDLE;
    surf = VK_NULL_HANDLE;
  }
};

// una pasada: colores (formato, cargar o limpiar, capa al empezar y al terminar) y, si hay, profundidad y stencil
struct RPDesc {
  bool noLoad = false, noStore = false;  // (diagnóstico de la decimoquinta prueba: sin cargar o sin guardar)
  int nColor = 1;
  VkFormat cf[3] = {VK_FORMAT_UNDEFINED, VK_FORMAT_UNDEFINED, VK_FORMAT_UNDEFINED};
  bool clear = true;
  VkImageLayout init = VK_IMAGE_LAYOUT_UNDEFINED, fin = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
  bool ds = false;
  VkFormat dsf = VK_FORMAT_UNDEFINED;
  bool tile = false;  // (los colores 1 y 2 también son input attachments, con su dependencia dentro de la pasada)
};
inline VkRenderPass makeRP(Dev &D, const RPDesc &r) {
  VkAttachmentDescription at[4]{};
  VkAttachmentReference cref[3], dref{}, iref[2];
  for (int k = 0; k < r.nColor; k++) {
    at[k].format = r.cf[k];
    at[k].samples = VK_SAMPLE_COUNT_1_BIT;
    const bool aux = r.tile && k > 0;
    at[k].loadOp = aux || r.noLoad ? VK_ATTACHMENT_LOAD_OP_DONT_CARE : r.clear ? VK_ATTACHMENT_LOAD_OP_CLEAR : VK_ATTACHMENT_LOAD_OP_LOAD;
    at[k].storeOp = aux || r.noStore ? VK_ATTACHMENT_STORE_OP_DONT_CARE : VK_ATTACHMENT_STORE_OP_STORE;
    at[k].stencilLoadOp = VK_ATTACHMENT_LOAD_OP_DONT_CARE;
    at[k].stencilStoreOp = VK_ATTACHMENT_STORE_OP_DONT_CARE;
    at[k].initialLayout = aux ? VK_IMAGE_LAYOUT_UNDEFINED : r.init;
    at[k].finalLayout = aux ? VK_IMAGE_LAYOUT_GENERAL : r.fin;
    cref[k] = {static_cast<uint32_t>(k), aux ? VK_IMAGE_LAYOUT_GENERAL : VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL};
  }
  if (r.ds) {
    auto &a = at[r.nColor];
    a.format = r.dsf;
    a.samples = VK_SAMPLE_COUNT_1_BIT;
    a.loadOp = VK_ATTACHMENT_LOAD_OP_CLEAR;
    a.storeOp = VK_ATTACHMENT_STORE_OP_DONT_CARE;
    a.stencilLoadOp = VK_ATTACHMENT_LOAD_OP_CLEAR;
    a.stencilStoreOp = VK_ATTACHMENT_STORE_OP_DONT_CARE;
    a.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    a.finalLayout = VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL;
    dref = {static_cast<uint32_t>(r.nColor), VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL};
  }
  VkSubpassDescription sp{};
  sp.pipelineBindPoint = VK_PIPELINE_BIND_POINT_GRAPHICS;
  sp.colorAttachmentCount = static_cast<uint32_t>(r.nColor);
  sp.pColorAttachments = cref;
  sp.pDepthStencilAttachment = r.ds ? &dref : nullptr;
  if (r.tile) {
    iref[0] = {1, VK_IMAGE_LAYOUT_GENERAL};
    iref[1] = {2, VK_IMAGE_LAYOUT_GENERAL};
    sp.inputAttachmentCount = 2;
    sp.pInputAttachments = iref;
  }
  VkSubpassDependency dep[4]{};
  int nd = 0;
  // (lo de antes de la pasada: escrituras de color y lecturas en el shader)
  dep[nd].srcSubpass = VK_SUBPASS_EXTERNAL;
  dep[nd].dstSubpass = 0;
  dep[nd].srcStageMask = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT | VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT | VK_PIPELINE_STAGE_TRANSFER_BIT;
  dep[nd].dstStageMask = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT | VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT | VK_PIPELINE_STAGE_EARLY_FRAGMENT_TESTS_BIT;
  dep[nd].srcAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT | VK_ACCESS_TRANSFER_WRITE_BIT;
  dep[nd].dstAccessMask = VK_ACCESS_COLOR_ATTACHMENT_READ_BIT | VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT | VK_ACCESS_SHADER_READ_BIT | VK_ACCESS_DEPTH_STENCIL_ATTACHMENT_WRITE_BIT;
  nd++;
  dep[nd].srcSubpass = 0;
  dep[nd].dstSubpass = VK_SUBPASS_EXTERNAL;
  dep[nd].srcStageMask = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT;
  dep[nd].dstStageMask = VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT | VK_PIPELINE_STAGE_TRANSFER_BIT | VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT;
  dep[nd].srcAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT;
  dep[nd].dstAccessMask = VK_ACCESS_SHADER_READ_BIT | VK_ACCESS_TRANSFER_READ_BIT | VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT;
  nd++;
  if (r.tile) {
    // (dentro de la pasada: leer lo que se acaba de dibujar en la auxiliar, y volver a escribirla después de leerla)
    dep[nd].srcSubpass = 0;
    dep[nd].dstSubpass = 0;
    dep[nd].srcStageMask = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT;
    dep[nd].dstStageMask = VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT;
    dep[nd].srcAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT;
    dep[nd].dstAccessMask = VK_ACCESS_INPUT_ATTACHMENT_READ_BIT;
    dep[nd].dependencyFlags = VK_DEPENDENCY_BY_REGION_BIT;
    nd++;
    dep[nd].srcSubpass = 0;
    dep[nd].dstSubpass = 0;
    dep[nd].srcStageMask = VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT;
    dep[nd].dstStageMask = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT;
    dep[nd].srcAccessMask = VK_ACCESS_INPUT_ATTACHMENT_READ_BIT;
    dep[nd].dstAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT;
    dep[nd].dependencyFlags = VK_DEPENDENCY_BY_REGION_BIT;
    nd++;
  }
  VkRenderPassCreateInfo rc{VK_STRUCTURE_TYPE_RENDER_PASS_CREATE_INFO};
  rc.attachmentCount = static_cast<uint32_t>(r.nColor + (r.ds ? 1 : 0));
  rc.pAttachments = at;
  rc.subpassCount = 1;
  rc.pSubpasses = &sp;
  rc.dependencyCount = static_cast<uint32_t>(nd);
  rc.pDependencies = dep;
  VkRenderPass p = VK_NULL_HANDLE;
  VKC(vkCreateRenderPass(D.d, &rc, nullptr, &p));
  return p;
}
inline VkFramebuffer makeFB(Dev &D, VkRenderPass rp, const std::vector<VkImageView> &v, int w, int h) {
  VkFramebufferCreateInfo fc{VK_STRUCTURE_TYPE_FRAMEBUFFER_CREATE_INFO};
  fc.renderPass = rp;
  fc.attachmentCount = static_cast<uint32_t>(v.size());
  fc.pAttachments = v.data();
  fc.width = static_cast<uint32_t>(w);
  fc.height = static_cast<uint32_t>(h);
  fc.layers = 1;
  VkFramebuffer f = VK_NULL_HANDLE;
  VKC(vkCreateFramebuffer(D.d, &fc, nullptr, &f));
  return f;
}

// las constantes de cada dibujo (común.glsl, PC)
struct PC {
  float k[2] = {1, 1};
  float off[2] = {0, 0};
  float size[2] = {1, 1};
  float dpr = 1;
  uint32_t mode = 0;
  float extra[4] = {0, 0, 0, 0};
};

// un vértice armado en la CPU (dyn.vert)
struct DV {
  float pos[2], uv[2], col[4];
  uint32_t info[4];
  float x[4], p[4];
  float hue;
};
static_assert(sizeof(DV) == 84, "DV");
// un vértice estático (static.vert): a, b y la operación (con su tipo en los 4 bits de arriba); w, la cobertura de los
// pedazos armados en el hilo de render (octava prueba)
struct SV {
  float a, b;
  uint32_t ref;
  float w;
};
static_assert(sizeof(SV) == 16, "SV");
// un SPIR-V por su nombre (la tabla de SpikeVkShaders.h)
inline const snvk::SpvE *spvOf(const char *n) {
  for (const auto &e : snvk::SPV_TABLE)
    if (std::strcmp(e.n, n) == 0) return &e;
  return nullptr;
}

struct Pipes {
  VkDescriptorSetLayout set0 = VK_NULL_HANDLE, set1 = VK_NULL_HANDLE;
  VkPipelineLayout lay = VK_NULL_HANDLE, layTile = VK_NULL_HANDLE;
  // (decimoctava prueba, X_VERT) con los vértices terminados solo hacen falta las texturas: 6, sin buffers ni constantes
  VkDescriptorSetLayout setFV = VK_NULL_HANDLE;
  VkPipelineLayout layFV = VK_NULL_HANDLE;
  bool minimos(int j) const { return j > 0 && juegos[static_cast<size_t>(j)].m.count("fpv_2") != 0; }
  // (las variantes de los posts, por [tarjeta][sin, una o tres máscaras]: ver shaders/varyings.glsl)
  VkShaderModule sStat[2][3] = {}, sStatDbg[2][3] = {}, fStat[2][3] = {}, fStat3[2][3] = {};
  VkShaderModule sDyn = VK_NULL_HANDLE, fDyn = VK_NULL_HANDLE, fDyn3 = VK_NULL_HANDLE, fFlat = VK_NULL_HANDLE, fComp3 = VK_NULL_HANDLE, fBlur = VK_NULL_HANDLE;
  // (prueba rápida de la GPU) vhue: [forma 1 o 2][tarjeta][máscaras]; el Fondo, con la forma 1 en las dos. El conteo de
  // píxeles (CNT): los posts y el Fondo, sin vhue.
  VkShaderModule sStatH[2][2][3] = {}, sStatDbgH[2][2][3] = {}, fStatH[2][2][3] = {}, fStatC[2][3] = {};
  VkShaderModule sDynH = VK_NULL_HANDLE, fDynH = VK_NULL_HANDLE, fDynC = VK_NULL_HANDLE;
  // (octava prueba) vfast: [tarjeta][máscaras] del de vértices con VFE y de píxeles con VFP (y con VFE); el plano con los
  // números interpolados de cada variante (FLATV); lo armado en la CPU con VFP y plano
  VkShaderModule sStatHE[2][3] = {}, sStatDbgHE[2][3] = {}, fStatHF[2][3] = {}, fStatHFE[2][3] = {}, fFlatV[2][3] = {};
  VkShaderModule fDynHF = VK_NULL_HANDLE, fFlatVD = VK_NULL_HANDLE;
  // (decimotercera prueba) vf16 (fast 3), con la primera forma de vhue: el de píxeles en 16 bits y, si el dispositivo deja
  // pasar números de 16 bits entre los dos shaders, también el de vértices
  VkShaderModule sStatH16[2][3] = {}, sStatDbgH16[2][3] = {}, fStatH16[2][3] = {}, sDynH16 = VK_NULL_HANDLE, fDynH16 = VK_NULL_HANDLE;
  // (novena prueba) vknock, con la primera forma de vhue: [tarjeta][máscaras]
  VkShaderModule sStatHK[2][3] = {}, sStatDbgHK[2][3] = {}, fStatHK[2][3] = {};
  // lo que usan los pipelines que se crean (entra en la clave): hue 0 sin vhue, 1 o 2 su forma; cnt, con el conteo
  int hue = 0;
  bool cnt = false;
  // (octava prueba) occ: en la pasada principal, la prueba de profundidad (igual o más cerca, sin escribirla; los centros
  // opacos la escriben); fast: 1 vfast, 2 vfaste (solo con la primera forma de vhue); flatKey: la variante (como la del
  // conteo: clase | tipo << 4 | FEAT << 8) que va con el shader plano que lee sus números interpolados
  bool occ = false;
  int fast = 0;
  uint64_t flatKey = ~0ull;
  // el número de cada variante en el buffer del conteo (pasada, tipo y FEAT -> 0-63; la 63 junta las que no entran)
  std::map<uint32_t, int> slots;
  std::vector<uint32_t> slotKey;
  int slotOf(RC c, PK k, uint32_t feat) {
    const uint32_t key = static_cast<uint32_t>(c) | (static_cast<uint32_t>(k) << 4) | (feat << 8);
    auto it = slots.find(key);
    if (it != slots.end()) return it->second;
    const int s = slotKey.size() < 63 ? static_cast<int>(slotKey.size()) : 63;
    if (s < 63) slotKey.push_back(key);
    slots[key] = s;
    return s;
  }
  VkRenderPass rc[RC_N] = {};
  std::map<uint64_t, VkPipeline> cache;
  // (novena prueba, arreglo 2) los programas creados (cuántos y cuánto tardaron, desde el principio) y lo que hace falta
  // para volver a crearlos al empezar (vwarm), con la caché de pipelines; vrs: la tasa de cada pipeline según lo que dibuja
  int created = 0;
  double createdMs = 0;
  VkPipelineCache pcache = VK_NULL_HANDLE;
  bool vrs = false;
  struct Req {
    int c = 0, k = 0, target = 0;
    bool depth = false, dbg = false, flat = false;
    uint32_t feat = 0;
    int hue = 0;
    bool cnt = false, occ = false, vrs = false;
    int fast = 0;
    uint64_t flatKey = ~0ull;
    int juego = 0;
  };
  std::map<uint64_t, Req> made;
  // (decimoctava prueba) los juegos de shaders del banco: SPIR-V leído de files/spv/<id>, en lugar de los de siempre, para
  // todos los programas o solo para algunos (<id>@<programa>_<programa>, con el número de programOf); nada: sin píxeles
  struct Juego {
    std::string id;
    bool nada = false;
    std::vector<uint64_t> solo;
    // (<id>!<programa>_<programa>: ese juego, con esos programas sin píxeles; <id>!0, todos)
    std::vector<uint64_t> sin;
    std::string dir;
    std::map<std::string, VkShaderModule> m;
    bool apagado(uint64_t p) const { return nada || (!sin.empty() && (sin[0] == 0 || std::find(sin.begin(), sin.end(), p) != sin.end())); }
  };
  std::vector<Juego> juegos = std::vector<Juego>(1);
  int juego = 0;
  uint64_t last = 0;  // (el último programa pedido)
  static uint64_t programOf(int c, int k, uint32_t feat) { return static_cast<uint64_t>(c) | (static_cast<uint64_t>(k) << 4) | (static_cast<uint64_t>(feat) << 8); }
  int cargar(Dev &D, const std::string &id) {
    for (size_t k = 1; k < juegos.size(); k++)
      if (juegos[k].id == id) return static_cast<int>(k);
    if (juegos.size() > 200) return -1;
    Juego J;
    J.id = id;
    const size_t at = id.find_first_of("@!");
    const std::string dir = id.substr(0, at);
    J.dir = dir;
    for (size_t a = at; a != std::string::npos && a < id.size();) {
      const size_t b = std::min(id.find('_', a + 1), id.size());
      (id[at] == '!' ? J.sin : J.solo).push_back(std::strtoull(id.substr(a + 1, b - a - 1).c_str(), nullptr, 0));
      a = b < id.size() ? b : std::string::npos;
    }
    for (size_t k = 1; k < juegos.size() && J.m.empty(); k++) if (juegos[k].dir == dir) J.m = juegos[k].m;
    if (dir == "nada") {
      J.nada = true;
    } else if (dir == "fp" && J.m.empty()) {
      // (los programas mínimos van en la app: recién abierta, a veces no podía leer la carpeta)
      for (const auto &e : snvk::SPV_TABLE)
        if (std::strncmp(e.n, "fpv_", 4) == 0 || std::strncmp(e.n, "fpf_", 4) == 0) J.m[e.n] = D.shader(e.p, e.sz);
    } else if (J.m.empty()) {
      std::error_code ec;
      for (const auto &e : std::filesystem::directory_iterator("/sdcard/Android/data/com.soulnet.spike3/files/spv/" + dir, ec)) {
        if (e.path().extension() != ".spv") continue;
        FILE *f = std::fopen(e.path().c_str(), "rb");
        if (!f) continue;
        std::vector<uint32_t> b(static_cast<size_t>(std::filesystem::file_size(e.path(), ec)) / 4);
        if (!b.empty() && std::fread(b.data(), 4, b.size(), f) == b.size()) J.m[e.path().stem().string()] = D.shader(b.data(), b.size() * 4);
        std::fclose(f);
      }
      if (J.m.empty()) return -1;
    }
    juegos.push_back(J);
    return static_cast<int>(juegos.size()) - 1;
  }
  // (vrs) 0: 1 × 1; 1: 2 × 2; 2: 4 × 4. Los colores sólidos y lo desenfocado, sin tarjeta ni máscaras (la cobertura de
  // la tarjeta y de las máscaras se calcula en el shader de píxeles, y con fragmentos grandes los bordes saldrían en bloques)
  static int rateOf(PK k, uint32_t feat) {
    if (k != PK_STATIC && k != PK_DYN && k != PK_DYN_ST) return 0;
    if (feat == 0xFFFFu || (feat & (FT_CARD_ | FT_M1_ | FT_M2_ | FT_M3_ | FT_KNOCK_))) return 0;
    const uint32_t src = feat & 0x7FFu;
    if (src == 1u) return 2;                                                   // (solo color sólido)
    const uint32_t soft = (1u << 4) | (1u << 5) | (1u << 8) | (1u << 9) | (1u << 10);  // baja resolución, en vivo, pasos, fórmulas
    if (!(src & ~soft) || ((feat & FT_SOFT_) && !(src & ~((1u << 1) | 1u)))) return 1;
    return 0;
  }

  void init(Dev &D) {
    if (lay) return;
    std::vector<VkDescriptorSetLayoutBinding> b;
    auto add = [&](uint32_t i, VkDescriptorType t) {
      VkDescriptorSetLayoutBinding x{};
      x.binding = i;
      x.descriptorType = t;
      x.descriptorCount = 1;
      x.stageFlags = VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT;
      b.push_back(x);
    };
    for (uint32_t i = 0; i <= 5; i++) add(i, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER);
    for (uint32_t i = 6; i <= 12; i++) add(i, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER);
    add(13, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER);
    add(14, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER);
    add(15, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER);
    add(16, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER);  // (vhue, segunda forma: las matrices de tono)
    add(17, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER);  // (el conteo de píxeles)
    VkDescriptorSetLayoutCreateInfo lc{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO};
    lc.bindingCount = static_cast<uint32_t>(b.size());
    lc.pBindings = b.data();
    VKC(vkCreateDescriptorSetLayout(D.d, &lc, nullptr, &set0));
    VkDescriptorSetLayoutBinding ib[2]{};
    for (uint32_t i = 0; i < 2; i++) {
      ib[i].binding = i;
      ib[i].descriptorType = VK_DESCRIPTOR_TYPE_INPUT_ATTACHMENT;
      ib[i].descriptorCount = 1;
      ib[i].stageFlags = VK_SHADER_STAGE_FRAGMENT_BIT;
    }
    lc.bindingCount = 2;
    lc.pBindings = ib;
    VKC(vkCreateDescriptorSetLayout(D.d, &lc, nullptr, &set1));
    VkPushConstantRange pr{VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, sizeof(PC)};
    VkPipelineLayoutCreateInfo pc{VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO};
    pc.setLayoutCount = 1;
    pc.pSetLayouts = &set0;
    pc.pushConstantRangeCount = 1;
    pc.pPushConstantRanges = &pr;
    VKC(vkCreatePipelineLayout(D.d, &pc, nullptr, &lay));
    {
      VkDescriptorSetLayoutBinding tb[6]{};
      for (uint32_t i = 0; i < 6; i++) tb[i] = {i, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1, VK_SHADER_STAGE_FRAGMENT_BIT, nullptr};
      lc.bindingCount = 6;
      lc.pBindings = tb;
      VKC(vkCreateDescriptorSetLayout(D.d, &lc, nullptr, &setFV));
      VkPipelineLayoutCreateInfo pf{VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO};
      pf.setLayoutCount = 1;
      pf.pSetLayouts = &setFV;
      VKC(vkCreatePipelineLayout(D.d, &pf, nullptr, &layFV));
    }
    VkDescriptorSetLayout both[2] = {set0, set1};
    pc.setLayoutCount = 2;
    pc.pSetLayouts = both;
    VKC(vkCreatePipelineLayout(D.d, &pc, nullptr, &layTile));
#define SN_V(c, n)                                                                                                     \
  sStat[c][n == 3 ? 2 : n] = D.shader(snvk::SPV_static_c##c##m##n##_vert, sizeof(snvk::SPV_static_c##c##m##n##_vert));       \
  sStatDbg[c][n == 3 ? 2 : n] = D.shader(snvk::SPV_staticdbg_c##c##m##n##_vert, sizeof(snvk::SPV_staticdbg_c##c##m##n##_vert)); \
  fStat[c][n == 3 ? 2 : n] = D.shader(snvk::SPV_main_c##c##m##n##_frag, sizeof(snvk::SPV_main_c##c##m##n##_frag));          \
  fStat3[c][n == 3 ? 2 : n] = D.shader(snvk::SPV_main3_c##c##m##n##_frag, sizeof(snvk::SPV_main3_c##c##m##n##_frag));
    SN_V(0, 0) SN_V(0, 1) SN_V(0, 3) SN_V(1, 0) SN_V(1, 1) SN_V(1, 3)
#undef SN_V
#define SN_H(h, c, n)                                                                                                                  \
  sStatH[h - 1][c][n == 3 ? 2 : n] = D.shader(snvk::SPV_static_h##h##_c##c##m##n##_vert, sizeof(snvk::SPV_static_h##h##_c##c##m##n##_vert)); \
  sStatDbgH[h - 1][c][n == 3 ? 2 : n] = D.shader(snvk::SPV_staticdbg_h##h##_c##c##m##n##_vert, sizeof(snvk::SPV_staticdbg_h##h##_c##c##m##n##_vert)); \
  fStatH[h - 1][c][n == 3 ? 2 : n] = D.shader(snvk::SPV_main_h##h##_c##c##m##n##_frag, sizeof(snvk::SPV_main_h##h##_c##c##m##n##_frag));
#define SN_C(c, n) fStatC[c][n == 3 ? 2 : n] = D.shader(snvk::SPV_mainc_c##c##m##n##_frag, sizeof(snvk::SPV_mainc_c##c##m##n##_frag));
    SN_H(1, 0, 0) SN_H(1, 0, 1) SN_H(1, 0, 3) SN_H(1, 1, 0) SN_H(1, 1, 1) SN_H(1, 1, 3)
    SN_H(2, 0, 0) SN_H(2, 0, 1) SN_H(2, 0, 3) SN_H(2, 1, 0) SN_H(2, 1, 1) SN_H(2, 1, 3)
    SN_C(0, 0) SN_C(0, 1) SN_C(0, 3) SN_C(1, 0) SN_C(1, 1) SN_C(1, 3)
#undef SN_H
#undef SN_C
    {
      auto ld = [&](const std::string &n) {
        const snvk::SpvE *e = spvOf(n.c_str());
        return e ? D.shader(e->p, e->sz) : VK_NULL_HANDLE;
      };
      const int ms[3] = {0, 1, 3};
      for (int c = 0; c < 2; c++)
        for (int m = 0; m < 3; m++) {
          const std::string cm = "c" + std::to_string(c) + "m" + std::to_string(ms[m]);
          sStatHE[c][m] = ld("static_h1e_" + cm + "_vert");
          sStatDbgHE[c][m] = ld("staticdbg_h1e_" + cm + "_vert");
          fStatHF[c][m] = ld("main_h1f_" + cm + "_frag");
          fStatHFE[c][m] = ld("main_h1fe_" + cm + "_frag");
          fFlatV[c][m] = ld("flatv_h1_" + cm + "_frag");
          sStatHK[c][m] = ld("static_h1k_" + cm + "_vert");
          sStatDbgHK[c][m] = ld("staticdbg_h1k_" + cm + "_vert");
          fStatHK[c][m] = ld("main_h1k_" + cm + "_frag");
          if (D.float16) {
            fStatH16[c][m] = ld((D.io16 ? "main_h1i_" : "main_h1h_") + cm + "_frag");
            sStatH16[c][m] = ld((D.io16 ? "static_h1i_" : "static_h1_") + cm + "_vert");
            sStatDbgH16[c][m] = ld((D.io16 ? "staticdbg_h1i_" : "staticdbg_h1_") + cm + "_vert");
          }
        }
      fDynHF = ld("maind_h1f_frag");
      if (D.float16) {
        fDynH16 = ld(D.io16 ? "maind_h1i_frag" : "maind_h1h_frag");
        sDynH16 = ld(D.io16 ? "dyn_h1i_vert" : "dyn_h1_vert");
      }
      fFlatVD = ld("flatvd_h1_frag");
    }
    sDynH = D.shader(snvk::SPV_dyn_h1_vert, sizeof(snvk::SPV_dyn_h1_vert));
    fDynH = D.shader(snvk::SPV_maind_h1_frag, sizeof(snvk::SPV_maind_h1_frag));
    fDynC = D.shader(snvk::SPV_maindc_frag, sizeof(snvk::SPV_maindc_frag));
    sDyn = D.shader(snvk::SPV_dyn_vert, sizeof(snvk::SPV_dyn_vert));
    fDyn = D.shader(snvk::SPV_maind_frag, sizeof(snvk::SPV_maind_frag));
    fDyn3 = D.shader(snvk::SPV_main3d_frag, sizeof(snvk::SPV_main3d_frag));
    fFlat = D.shader(snvk::SPV_flat_frag, sizeof(snvk::SPV_flat_frag));
    fComp3 = D.shader(snvk::SPV_comp3_frag, sizeof(snvk::SPV_comp3_frag));
    fBlur = D.shader(snvk::SPV_blur_frag, sizeof(snvk::SPV_blur_frag));
  }

  // pipeline (clase de pasada, tipo, adjunto de destino en el mosaico, con prueba de profundidad; dbg: la variante de la
  // verificación, que escribe dónde quedó cada vértice)
  // feat: lo que puede aparecer en lo que se dibuja (la constante de especialización FEAT de main.frag)
  VkPipeline get(Dev &D, RC c, PK k, int target, bool depth, bool dbg = false, bool flat = false, uint32_t feat = 0xFFFFu) {
    if (k == PK_BLUR || k == PK_STENCIL || k == PK_OCC) feat = 0xFFFFu;
    // (vhue y el conteo, solo en lo que dibuja con main.frag en la pasada principal, las capas armadas antes y la baja
    // resolución: no en el mosaico, ni en el stencil, ni con el shader plano. El vértice y el píxel usan la misma forma)
    const bool drawK = k == PK_STATIC || k == PK_DYN || k == PK_DYN_ST || k == PK_FV;
    const int hv = drawK && c != RC_TILE && !(flat && c != RC_TILE) ? hue : 0;
    const bool cv = drawK && c != RC_TILE && !(flat && c != RC_TILE) && cnt && hv == 0;
    // (octava prueba) la profundidad de vocc, vfast y el plano de una variante
    const bool oc = occ && c == RC_MAIN;
    const bool fv = drawK && hv == 1 && !cv && c != RC_TILE && !flat &&
                    flatKey == (static_cast<uint64_t>(c) | (static_cast<uint64_t>(k) << 4) | (static_cast<uint64_t>(feat & 0xFFFFu) << 8));
    const int fs = drawK && hv == 1 && !cv && !fv && c != RC_TILE ? fast : 0;
    const int rate = vrs && c != RC_TILE && !flat ? rateOf(k, feat) : 0;
    last = programOf(c, k, feat);
    int jg = juego;
    if (jg && !juegos[jg].solo.empty() && std::find(juegos[jg].solo.begin(), juegos[jg].solo.end(), last) == juegos[jg].solo.end()) jg = 0;
    const uint64_t key = (static_cast<uint64_t>(feat) << 32) | static_cast<uint32_t>(c) | (static_cast<uint32_t>(k) << 4) | (static_cast<uint32_t>(target) << 8) | (depth ? 1u << 12 : 0) | (dbg ? 1u << 13 : 0) | (flat ? 1u << 14 : 0) |
                         (static_cast<uint32_t>(hv) << 15) | (cv ? 1u << 17 : 0) | (oc ? 1u << 18 : 0) | (static_cast<uint32_t>(fs) << 19) | (fv ? 1u << 21 : 0) | (static_cast<uint32_t>(rate) << 22) | (static_cast<uint32_t>(jg) << 24);
    auto it = cache.find(key);
    if (it != cache.end()) return it->second;
    {
      Req r;
      r.c = c; r.k = k; r.target = target; r.depth = depth; r.dbg = dbg; r.flat = flat; r.feat = feat;
      r.hue = hue; r.cnt = cnt; r.occ = occ; r.vrs = vrs; r.fast = fast; r.flatKey = flatKey; r.juego = jg;
      made[key] = r;
    }
    const auto tc0 = std::chrono::steady_clock::now();
    const bool stat = k == PK_STATIC || k == PK_COMP;
    // (la variante de los posts: la tarjeta y las máscaras que puede tener lo que se dibuja; la mezcla de una capa del
    // mosaico, con todo)
    const int vc = k == PK_COMP || (feat & FT_CARD_) ? 1 : 0;
    const int vm = k == PK_COMP || (feat & (FT_M2_ | FT_M3_)) ? 2 : (feat & FT_M1_) ? 1 : 0;
    VkPipelineShaderStageCreateInfo st[2]{};
    st[0].sType = st[1].sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
    st[0].stage = VK_SHADER_STAGE_VERTEX_BIT;
    const bool kn = (feat & FT_KNOCK_) && feat != 0xFFFFu;
    // (vknock: solo con la primera forma de vhue, sin vfast, ni el conteo, ni el plano)
    const bool knk = kn && k == PK_STATIC && hv == 1 && !cv && !fv && fs == 0 && !flat && c != RC_TILE && sStatHK[vc][vm] && fStatHK[vc][vm];
    st[0].module = knk ? (dbg ? sStatDbgHK[vc][vm] : sStatHK[vc][vm])
                 : fs == 3 ? (stat ? (dbg ? sStatDbgH16[vc][vm] : sStatH16[vc][vm]) : sDynH16)
                 : stat ? (fs == 2 && k == PK_STATIC ? (dbg ? sStatDbgHE[vc][vm] : sStatHE[vc][vm])
                           : hv ? (dbg ? sStatDbgH[hv - 1][vc][vm] : sStatH[hv - 1][vc][vm]) : (dbg ? sStatDbg[vc][vm] : sStat[vc][vm]))
                        : (hv ? sDynH : sDyn);
    st[0].pName = "main";
    st[1].stage = VK_SHADER_STAGE_FRAGMENT_BIT;
    // (lo armado en la CPU, el Fondo, usa la variante con el desenfoque con fórmula y los pasos; la de los posts no lo
    // tiene: con eso adentro el shader necesita más registros y el Adreno corre menos hilos a la vez)
    st[1].module = knk ? fStatHK[vc][vm] : k == PK_BLUR ? fBlur : k == PK_COMP ? fComp3 : (flat && c != RC_TILE) || k == PK_OCC ? fFlat
                 : fv ? (stat ? fFlatV[vc][vm] : fFlatVD)
                 : fs == 3 ? (stat ? fStatH16[vc][vm] : fDynH16)
                 : stat ? (c == RC_TILE ? fStat3[vc][vm] : cv ? fStatC[vc][vm] : fs == 2 ? fStatHFE[vc][vm] : fs == 1 ? fStatHF[vc][vm] : hv ? fStatH[hv - 1][vc][vm] : fStat[vc][vm])
                        : (c == RC_TILE ? fDyn3 : cv ? fDynC : fs ? fDynHF : hv ? fDynH : fDyn);
    st[1].pName = "main";
    if (jg && !juegos[jg].nada) {
      const auto &m = juegos[jg].m;
      char fx[16];
      std::snprintf(fx, sizeof fx, "%x", feat);
      const std::string cm = "c" + std::to_string(vc) + "m" + std::to_string(vm == 2 ? 3 : vm);
      auto pick = [&](std::initializer_list<std::string> n, VkShaderModule &o) { for (auto &x : n) { auto q = m.find(x); if (q != m.end()) { o = q->second; return; } } };
      if (k == PK_BLUR) { pick({"dyn"}, st[0].module); pick({"blur"}, st[1].module); }
      else if (k == PK_FV && minimos(jg)) {
        std::snprintf(fx, sizeof fx, "%x", feat & 0xFFFFu);
        pick({std::string("fpv_") + fx}, st[0].module);
        // (un juego puede traer otro programa de píxeles solo para la pasada principal, con una m: para contar)
        if (c == RC_OFF) pick({std::string("fpf_") + fx}, st[1].module);
        else pick({std::string("fpf_") + fx + "m", std::string("fpf_") + fx}, st[1].module);
      }
      else if (k == PK_FV) {
        const bool mix = (feat & (1u << 8)) != 0;
        pick({std::string("fv_") + fx, mix ? std::string("fv_mix") : std::string("fv_h") + (feat & FT_HUE_ ? "1" : "0") + cm + (feat & (1u << 3) ? "l" : "")}, st[0].module);
        pick({std::string("main_") + fx, mix ? std::string("maind") : "main_" + cm}, st[1].module);
      }
      else if (k == PK_STATIC) { pick({std::string("static_") + fx, "static_" + cm}, st[0].module); pick({std::string("main_") + fx, "main_" + cm}, st[1].module); }
      else if (k == PK_DYN || k == PK_DYN_ST) { pick({std::string("dyn_") + fx, "dyn"}, st[0].module); pick({std::string("maind_") + fx, "maind"}, st[1].module); }
    }
    // (FEAT sin el bit de EXACT, que va aparte: constante 2, un bool de 4 bytes)
    // (novena prueba) KNOCK: constante 3, en los dos shaders
    const uint32_t spec[4] = {feat & 0xFFFFu, cv ? static_cast<uint32_t>(slotOf(c, k, feat)) : 0u, k == PK_BLUR ? (target ? 1u : 0u) : (feat & FT_EXACT_) && feat != 0xFFFFu ? 1u : 0u, kn ? 1u : 0u};
    VkSpecializationMapEntry sme[4] = {{0, 0, 4}, {1, 4, 4}, {2, 8, 4}, {3, 12, 4}};
    VkSpecializationInfo si{4, sme, 16, spec};
    const uint32_t spec0[2] = {feat & 0xFFFFu, kn ? 1u : 0u};
    VkSpecializationMapEntry sme0[2] = {{0, 0, 4}, {3, 4, 4}};
    VkSpecializationInfo si0{2, sme0, 8, spec0};
    st[1].pSpecializationInfo = &si;
    if (stat) st[0].pSpecializationInfo = &si0;
    if (k == PK_FV && minimos(jg)) st[1].pSpecializationInfo = nullptr;
    VkVertexInputBindingDescription vb{0, stat ? static_cast<uint32_t>(sizeof(SV)) : static_cast<uint32_t>(sizeof(DV)), VK_VERTEX_INPUT_RATE_VERTEX};
    VkVertexInputAttributeDescription va[16];
    uint32_t na = 0;
    if (k == PK_FV) {
      // (los de item18, en SpikeVk18V.h)
      uint32_t at = 0;
      auto pon = [&](uint32_t l, VkFormat f, uint32_t n) { va[na++] = {l, 0, f, at}; at += n; };
      const VkFormat F2 = VK_FORMAT_R32G32_SFLOAT, F3 = VK_FORMAT_R32G32B32_SFLOAT, F4 = VK_FORMAT_R32G32B32A32_SFLOAT;
      pon(0, F4, 16); pon(1, VK_FORMAT_R16G16B16A16_UNORM, 8); pon(2, feat & FT_GEM_ ? VK_FORMAT_R32_SFLOAT : VK_FORMAT_R32_UINT, 4);
      if (feat & FT_HUE_) { pon(3, F3, 12); pon(4, F3, 12); pon(5, F3, 12); }
      if (feat & FT_CARD_) { pon(6, F2, 8); pon(7, F4, 16); pon(8, F2, 8); }
      if (feat & (FT_M1_ | FT_M2_ | FT_M3_)) { pon(9, F2, 8); pon(10, F4, 16); }
      if (feat & (FT_M2_ | FT_M3_)) { pon(11, F4, 16); pon(12, F4, 16); pon(13, F4, 16); }
      if (feat & (1u << 8)) { pon(14, F2, 8); pon(15, VK_FORMAT_R32_SFLOAT, 4); }
      vb.stride = at;
    } else if (stat) {
      va[na++] = {0, 0, VK_FORMAT_R32G32_SFLOAT, 0};
      va[na++] = {1, 0, VK_FORMAT_R32_UINT, 8};
      va[na++] = {2, 0, VK_FORMAT_R32_SFLOAT, 12};
    } else {
      va[na++] = {0, 0, VK_FORMAT_R32G32_SFLOAT, 0};
      va[na++] = {1, 0, VK_FORMAT_R32G32_SFLOAT, 8};
      va[na++] = {2, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 16};
      va[na++] = {3, 0, VK_FORMAT_R32G32B32A32_UINT, 32};
      va[na++] = {4, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 48};
      va[na++] = {5, 0, VK_FORMAT_R32G32B32A32_SFLOAT, 64};
      va[na++] = {6, 0, VK_FORMAT_R32_SFLOAT, 80};
    }
    VkPipelineVertexInputStateCreateInfo vi{VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO};
    vi.vertexBindingDescriptionCount = 1;
    vi.pVertexBindingDescriptions = &vb;
    vi.vertexAttributeDescriptionCount = na;
    vi.pVertexAttributeDescriptions = va;
    VkPipelineInputAssemblyStateCreateInfo ia{VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO};
    ia.topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
    VkPipelineViewportStateCreateInfo vp{VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO};
    vp.viewportCount = 1;
    vp.scissorCount = 1;
    VkPipelineRasterizationStateCreateInfo rs{VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO};
    rs.polygonMode = VK_POLYGON_MODE_FILL;
    rs.cullMode = VK_CULL_MODE_NONE;
    rs.lineWidth = 1;
    if (jg && juegos[jg].apagado(last)) rs.rasterizerDiscardEnable = VK_TRUE;
    VkPipelineMultisampleStateCreateInfo ms{VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO};
    ms.rasterizationSamples = VK_SAMPLE_COUNT_1_BIT;
    const bool hasDS = c == RC_MAIN || c == RC_TILE;
    VkPipelineDepthStencilStateCreateInfo ds{VK_STRUCTURE_TYPE_PIPELINE_DEPTH_STENCIL_STATE_CREATE_INFO};
    if (hasDS) {
      ds.depthTestEnable = depth || k == PK_OCC || oc;
      ds.depthWriteEnable = k == PK_OCC;
      // (vocc: igual o más cerca, que cada elemento pase contra su propio centro)
      ds.depthCompareOp = oc ? VK_COMPARE_OP_LESS_OR_EQUAL : VK_COMPARE_OP_LESS;
      // (vsplit) el centro plano escribe su profundidad (y pasa contra lo de antes); la caja después, estricta: no se
      // pinta donde ya se pintó su centro
      if (feat != 0xFFFFu && (feat & FT_CTR_)) { ds.depthTestEnable = VK_TRUE; ds.depthWriteEnable = VK_TRUE; ds.depthCompareOp = VK_COMPARE_OP_LESS_OR_EQUAL; }
      if (feat != 0xFFFFu && (feat & FT_STRICT_)) { ds.depthTestEnable = VK_TRUE; ds.depthCompareOp = VK_COMPARE_OP_LESS; }
      VkStencilOpState so{};
      if (k == PK_DYN_ST) {
        ds.stencilTestEnable = VK_TRUE;
        so.compareOp = VK_COMPARE_OP_EQUAL;
        so.passOp = so.failOp = so.depthFailOp = VK_STENCIL_OP_KEEP;
      } else if (k == PK_STENCIL) {
        ds.stencilTestEnable = VK_TRUE;
        so.compareOp = VK_COMPARE_OP_ALWAYS;
        so.passOp = VK_STENCIL_OP_INVERT;
        so.failOp = so.depthFailOp = VK_STENCIL_OP_KEEP;
        ds.depthTestEnable = VK_FALSE;
      }
      ds.front = ds.back = so;
    }
    const int nc = c == RC_TILE ? 3 : 1;
    VkPipelineColorBlendAttachmentState cb[3]{};
    for (int a = 0; a < nc; a++) {
      cb[a].blendEnable = VK_TRUE;
      cb[a].srcColorBlendFactor = VK_BLEND_FACTOR_ONE;
      cb[a].dstColorBlendFactor = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA;
      cb[a].colorBlendOp = VK_BLEND_OP_ADD;
      cb[a].srcAlphaBlendFactor = VK_BLEND_FACTOR_ONE;
      cb[a].dstAlphaBlendFactor = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA;
      cb[a].alphaBlendOp = VK_BLEND_OP_ADD;
      bool on = k != PK_STENCIL && k != PK_OCC;
      if (c == RC_TILE) on = on && a == target;
      if (k == PK_BLUR || (k == PK_FV && (feat & FT_NB_))) cb[a].blendEnable = VK_FALSE;
      cb[a].colorWriteMask = on ? 0xF : 0;
    }
    VkPipelineColorBlendStateCreateInfo bl{VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO};
    bl.attachmentCount = static_cast<uint32_t>(nc);
    bl.pAttachments = cb;
    VkDynamicState dyn[5] = {VK_DYNAMIC_STATE_VIEWPORT, VK_DYNAMIC_STATE_SCISSOR, VK_DYNAMIC_STATE_STENCIL_COMPARE_MASK, VK_DYNAMIC_STATE_STENCIL_WRITE_MASK, VK_DYNAMIC_STATE_STENCIL_REFERENCE};
    VkPipelineDynamicStateCreateInfo dy{VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO};
    dy.dynamicStateCount = hasDS ? 5 : 2;
    dy.pDynamicStates = dyn;
    VkGraphicsPipelineCreateInfo gp{VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO};
    gp.stageCount = 2;
    gp.pStages = st;
    gp.pVertexInputState = &vi;
    gp.pInputAssemblyState = &ia;
    gp.pViewportState = &vp;
    gp.pRasterizationState = &rs;
    gp.pMultisampleState = &ms;
    gp.pDepthStencilState = hasDS ? &ds : nullptr;
    gp.pColorBlendState = &bl;
    gp.pDynamicState = &dy;
    gp.layout = k == PK_COMP ? layTile : k == PK_FV && minimos(jg) ? layFV : lay;
    gp.renderPass = rc[c];
    // (vrs) la tasa de este pipeline (la cobertura sigue por píxel)
    VkPipelineFragmentShadingRateStateCreateInfoKHR fr{VK_STRUCTURE_TYPE_PIPELINE_FRAGMENT_SHADING_RATE_STATE_CREATE_INFO_KHR};
    if (D.vrsPipe && vrs) {
      const uint32_t z = rate == 2 ? 4u : rate == 1 ? 2u : 1u;
      fr.fragmentSize = {z, z};
      fr.combinerOps[0] = fr.combinerOps[1] = VK_FRAGMENT_SHADING_RATE_COMBINER_OP_KEEP_KHR;
      gp.pNext = &fr;
    }
    VkPipeline p = VK_NULL_HANDLE;
    VKC(vkCreateGraphicsPipelines(D.d, pcache, 1, &gp, nullptr, &p));
    cache[key] = p;
    created++;
    createdMs += std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - tc0).count();
    return p;
  }
};

}  // namespace vkc
}  // namespace snfeed
