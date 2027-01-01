#pragma once
// Spike Soulnet, séptima prueba: el renderer propio para el cuadro de la feed, en Vulkan ("Renderer propio para el cuadro",
// docs/tecnologia.md). Usa el mismo programa de cada post (atlas.js) y el mismo motor (SpikeFeed.h: las cuentas de los
// nodos con inc, el Fondo y su transformación), y es el único que dibuja la feed (el cuadro con Skia se borró al adoptar este):
// - 1. Las páginas del atlas son capas de dos arreglos de texturas (de un canal y de color): todo en una sola tanda.
// - 2. Los vértices de cada caja (con su malla) se suben una vez, relativos a su caja y con el número de su operación; en
//      cada cuadro solo viajan los nodos que cambiaron (matrices, alfa, tono) y los datos de cada post. Las tandas de
//      todos los posts van en un solo dibujo indirecto.
// - 3. Los recortes con la máscara del contenedor (hasta 3 niveles) y la tarjeta, en el shader: no cortan la tanda.
// - 4. El tono de las cajas a color, en el shader.
// - 5. inc para el Fondo: cada elemento se recalcula solo si depende del tiempo o si cambió el scroll.
// Sin vtile, las capas que no van por vértice se arman antes de la pasada principal (como prelayer), en un arreglo de 2
// capas. Las partes de la GPU, cada una con su opción: vtile (6), vdepth (7), vlow (8), vsoft (9) y vastc (10).
#include "SpikeSuave18.h"
#include "SpikeRecorte18.h"
#include "SpikeDesliza.h"
#include <ctime>
#include <dlfcn.h>
#include <fcntl.h>
#include <sys/resource.h>
#include <unistd.h>
#include <filesystem>
#include <condition_variable>
#include <deque>
#include <functional>
#include <map>
#include <thread>

#include "SpikeAstc.h"
#include "SpikeVkCore.h"

namespace snfeed {

// (solo lo incluye SpikeFeedThread.cpp)
using namespace vkc;

class VkR {
public:
  // (novena prueba, vdyn 2) el tamaño pedido para la superficie, para SpikeFeedThread.cpp (en el mismo hilo que frame)
  int takeFixReq() { const int r = fixReq; fixReq = 0; return r; }
  static VkR &get() {
    static VkR r;
    return r;
  }

  // ---------- capacidad ----------
  static constexpr uint32_t CAP_V = 2u << 20, CAP_I = 6u << 20, CAP_O = 1u << 17, CAP_S = 1u << 17, CAP_N = 1u << 16;
  // (octava prueba) al final de los vértices y los índices estáticos, una parte por cuadro en vuelo para lo que se arma
  // en el hilo de render (los pedazos de vcardc y las celdas de vlaymesh)
  static constexpr uint32_t FRV = 1u << 18, FRI = 3u << 18;
  static constexpr uint32_t FRV0 = CAP_V - 2 * FRV, FRI0 = CAP_I - 2 * FRI;
  // (vocc) el orden de pintado de los posts empieza después del Fondo (un número por elemento del Fondo)
  static constexpr uint32_t SEQ0 = 4096;
  static constexpr uint32_t CAP_P = 1024, CAP_D = 8192, CAP_DV = 1u << 16, CAP_IND = 1u << 15;
  static constexpr size_t STAGE = 32u << 20;
  static constexpr int OPW = 20, SPW = 16, NDW = 20, PPW = 24, DYW = 12;
  static constexpr uint32_t NONE = 0xFFFFFFFFu;
  enum { K_M = 0, K_K = 1, K_FAN = 2, K_LAY = 3, K_LOW = 4 };
  enum { F_IN = 8, F_AW = 16, F_CARD = 32, F_A8 = 256 };
  // lo que puede aparecer en un tramo de dibujo (la constante FEAT de main.frag): bits 0-10 las fuentes (1 << S_*), y
  // el tono, la tarjeta y una, dos o tres máscaras
  enum : uint32_t { FT_HUE = 2048, FT_CARD = 4096, FT_M1 = 8192, FT_M2 = 16384, FT_M3 = 32768, FT_ALL = 0xFFFF };
  // (novena prueba: los bits de la clave que no van a FEAT, ver SpikeVkCore.h)
  enum : uint32_t { FT_SOFT = vkc::FT_SOFT_, FT_KNOCK = vkc::FT_KNOCK_, FT_CTR = vkc::FT_CTR_, FT_STRICT = vkc::FT_STRICT_ };
  enum : uint32_t { SRC_SOLID = 0, SRC_A8 = 1, SRC_RGBA = 2, SRC_LAYER = 3, SRC_LOW = 4, SRC_LIVE = 5, SRC_ASTC = 6, SRC_AUX = 7 };
  // los tramos de operaciones de los posts con la misma clave: índice absoluto donde empieza -> la clave (las fuentes y
  // el tono, FT_CARD si la recorta la tarjeta y, en los bits 16-17, cuántos recortes con máscara tiene)
  std::map<uint32_t, uint32_t> runs_;
  // la clave de un tramo dibujado con mode (bits 0-1: recortes de afuera que no se aplican; 2: sin la tarjeta)
  static uint32_t featOf(uint32_t raw, uint32_t mode) {
    if (raw == FT_ALL) return FT_ALL;
    uint32_t f = raw & 0x0FFFu;
    if ((raw & FT_CARD) && !(mode & 4u)) f |= FT_CARD;
    const int nm = static_cast<int>((raw >> 16) & 3u) - static_cast<int>(mode & 3u);
    if (nm >= 1) f |= FT_M1;
    if (nm >= 2) f |= FT_M2;
    if (nm >= 3) f |= FT_M3;
    return f;
  }
  // todo lo que puede aparecer en [first, first + count)
  uint32_t featRange(uint32_t first, uint32_t count, uint32_t mode) const {
    const uint32_t end = first + count;
    auto it = runs_.upper_bound(first);
    uint32_t f = it == runs_.begin() ? FT_ALL : featOf(std::prev(it)->second, mode);
    for (; it != runs_.end() && it->first < end; ++it) f |= featOf(it->second, mode);
    return f;
  }
  enum { R_VERT = 0, R_PRE, R_TILE, R_SKIP };
  // (la página de las capas armadas antes: más alta que la pantalla, 2400 px, para que entren las capas del alto de un post)
  // (páginas de 2176 × 2432: dos capas del ancho de la pantalla, 1080 px, una al lado de la otra y una del alto de la pantalla, 2400;
  //  las de una profundidad van en las páginas de su paridad, y cuando una no alcanza se abre otra)
  static constexpr int VLP_W = 2176, VLP_H = 3072, NPAGE = 6;  // (decimoquinta prueba: 2432 antes; más alta, para la franja de más de vritmo)

  struct LayerI {
    int o = 0, e = 0, node = 0, objP1 = 0, parent = -1, depth = 1, nClipOut = 0, dyn = 0;
    bool cardOut = false, group = false;
    uint32_t comp0 = 0, in0 = 0, in1 = 0;
  };
  struct LowI {
    int o = 0, e = 0, dyn = 0;
    uint32_t comp0 = 0, in0 = 0, in1 = 0;
  };
  // (octava prueba) una operación del post en los índices: para armar los tramos de cada cuadro de a una (vcardc,
  // vlaymesh, vsmall) y los centros opacos (vocc)
  struct OpI {
    uint32_t i0 = 0, i1 = 0, raw = 0, oi = 0;
    uint32_t kind = 0, fl = 0;
    int k = 0, node = -1, spr = -1, sub = -1;
    bool top = false;               // fuera de capas, recortes y tramos (a lo sumo, dentro de la tarjeta)
    int occ = 0;                    // (vocc) 0 sin centro opaco; 1 el de su abanico; 2 el polígono de su caja (occUV)
    std::vector<float> occUV;       // (en fracciones de la caja: el centro y los vértices de alrededor)
    bool hasRect = false;           // (decimosexta prueba) el rectángulo opaco de la caja (vfondoc)
    float rect[4] = {0, 0, 0, 0};
    int knock = -1;                 // (novena prueba, vknock) la capa de la que es una pieza de abajo
    int ctrOf = -1;                 // (vsplit) con una máscara: la operación de su contenedor, si tiene centro opaco
    int lay = -1;                   // (vsplit) la capa (directa) que la contiene, si hay
    int pc0 = -1;                   // (arm3) una caja partida: el tramo de índices de cada pedazo, en PostGeo::pcI desde acá
    const BoxG *fina = nullptr;     // (decimoctava prueba, X_FINA) la caja, si se dibuja con su malla fina
    // (decimoctava prueba, X_VERT) lo que static.vert lee de Ops: el color, el tamaño del abanico, las capas que la contienen
    // (en PostGeo::lays) y sus recortes (nodo, caja), relativos al post
    uint32_t rgb = 0;
    float bw = 0, bh = 0;
    int ly[3] = {-1, -1, -1}, cl[6] = {-1, -1, -1, -1, -1, -1};
    mutable uint64_t tv = 0;        // (X_TAPA) su lugar en ot18_, y en qué vuelta se anotó
    mutable int ti = 0;
  };
  struct PostGeo;
  struct Gem18;
  // un tramo de dibujo de un cuadro: índices, la clave y su rect en la pantalla (dp)
  struct Item {
    uint32_t first = 0, count = 0, feat = 0;
    SkRect r = SkRect::MakeEmpty();
    int mark = -1;  // (en las vueltas de las capas armadas antes: el tramo que empieza una capa)
    PostGeo *g = nullptr;  // (decimoctava prueba, X_VERT) de qué post y de qué operación es, y el modo de su tramo
    const OpI *o = nullptr;
    uint32_t mode = 0;
    const Gem18 *gem = nullptr;  // (X_SOLAPE) la parte de la primera figura de una capa que va directo
  };
  // un punto de un pedazo armado en el hilo de render (en las coordenadas del post, sin el corrimiento) y su cobertura
  struct PV { float x, y, w; };
  // (decimotercera prueba, vlhalf) lo último que se pintó de una capa: en qué cuadro (hno_), su rect (px de la pantalla de ese
  // momento), la caja de lo de adentro sin recortar a la pantalla, su lugar en las páginas, dónde estaba el post, el
  // desvanecido con que se pintó, las cajas del atlas que usó y sus celdas (vlaymesh, desde la esquina del rect)
  struct HL {
    int turn = 0;  // (vlhalf) la paridad de los cuadros en los que le toca pintarse
    uint64_t paint = 0, seen = 0, hash = 0;
    int ver = -1, px = 0, py = 0, pg = 0;
    SkIRect dev = SkIRect::MakeEmpty(), box = SkIRect::MakeEmpty();
    double top = 0, fa = 1;
    double costo = 0;  // (X_PAREJO) lo que costó pintarla la última vez, en µs, a ojo
    uint8_t sol = 0;  // (X_SOLAPE) se pintó solo donde se superponen sus partes (2: ni eso), y el nodo de la primera en ese momento
    float nd[ST] = {}, foc = 1, aw = 1;
    bool hasCells = false;
    std::vector<SkIRect> cells;
    // (decimoctava prueba, X_CUBRE) lo que tiene algo, en trapecios (SpikeVk18C.h), en px desde la esquina del rect, y en qué
    // cuadro se calculó
    bool hasPol = false;
    std::vector<PV> pol;
    std::vector<uint32_t> pst;
    uint64_t polF = 0;
  };
  struct PostGeo {
    Prog *P = nullptr;
    int gen = -1, ver = -1, slot = -1;
    bool fina18 = false;  // (X_FINA) con qué mallas se armó
    uint32_t vOff = NONE, vN = 0, iOff = NONE, iN = 0, oOff = NONE, oN = 0, sOff = NONE, sN = 0, nOff = NONE, nN = 0;
    std::vector<LayerI> lays;
    std::vector<LowI> lows;
    std::vector<uint32_t> opIdx;  // por operación del programa: su número en Ops (o NONE)
    std::vector<std::pair<uint32_t, uint32_t>> pcI;  // (arm3) ver OpI::pc0
    std::vector<uint32_t> pcRef;  // (arm3) por caja: el número de su primer pedazo en Sprs (de a 4 floats), o NONE
    std::vector<OpI> ops;         // (octava prueba) en el orden de los índices
    std::vector<std::pair<bool, std::vector<float>>> con18;  // (X_CORTA) por caja, si se usó de máscara: su contorno (SpikeVk18Masc.h)
    uint32_t seqBase = 0;         // (vocc, por cuadro) el orden de pintado de su operación 0
    float card[8] = {0, 0, 0, 0, 0, 0, 0, 0};
    int occSeq = -1;
    bool occOk = false;
    int sync[2] = {-9, -9};
    std::vector<uint8_t> prevCh;
    // (por cuadro)
    std::vector<int> res, lvl, px, py, pg;
    std::vector<SkIRect> dev;
    std::vector<uint8_t> lowOn;
    std::vector<SkIRect> lowDev;
    std::vector<int> lowX, lowY;
    int dynBase = 0;
    double top = 0, focus = 1, aw = 1;
    // (decimosexta prueba, vdesv) el desvanecido del post (focus queda en 1 si el Fondo se repinta encima) y si va así; y los
    // vértices y polígonos acumulados hasta cada índice (el registro)
    double fade = 1;
    bool desv = false;
    std::vector<std::array<uint32_t, 3>> cum;
    // (novena prueba) las piezas de cada capa (lo que dibuja adentro, a cualquier profundidad); si se puede reemplazar
    // por la cobertura de lo de arriba (vknock: 2 o 3 piezas sueltas, las de arriba cajas del atlas) y si va así en este
    // cuadro
    std::vector<int> layPieces;
    std::vector<uint8_t> knockOK, knockOn;
    // (decimotercera prueba) vlhalf: el estado de cada capa y si en este cuadro se copia lo pintado en el anterior (o está
    // dentro de una que se copia); vlfit: la caja de lo de adentro de cada una, en este cuadro
    std::vector<HL> hl;
    std::vector<uint8_t> kept;
    std::vector<SkIRect> fbox;
    std::vector<double> costo;  // (X_PAREJO) lo que cuesta pintar cada capa en este cuadro
    std::vector<uint8_t> sol;   // (X_SOLAPE) cada capa, solo donde se superponen sus partes (2: no se arma; 3: tampoco, y toca copiarla)
    // (decimoquinta prueba, vritmo: SpikeVkRit.h) con qué matrices se arma en este cuadro (las del programa o, en una
    // renovación, las suyas, quietas), el pedazo de la pantalla que hace falta (dp), los px por dp, y, en una renovación
    // (inst), los índices que se pintan en este cuadro y de qué nodos y de qué lugar salieron sus operaciones
    const float *ne = nullptr;
    double wT = 0, wB = 0, dpr = 1;
    bool inst = false;
    uint32_t rA = 0, rB = 0, nBase = NONE;
    int slotBase = -1;
    float nodeD() const { return inst ? static_cast<float>(static_cast<int64_t>(nOff) - static_cast<int64_t>(nBase)) : 0.f; }
    float postD() const { return inst ? static_cast<float>(slot - slotBase) : 0.f; }
    bool inRange(uint32_t i) const { return !inst || (i >= rA && i < rB); }
  };
  struct Arr {
    vkc::Img img;
    int cap = 0;
    std::vector<int> freeL;
    bool astc = false;
    VkFormat fmt = VK_FORMAT_UNDEFINED;
    VkDeviceSize layerBytes = 0;
    // (decimoctava prueba) todas las páginas en una textura 2D, de a cols; sucia: hay que limpiarla entera; usada: qué
    // páginas tuvieron algo desde que se limpió
    bool plano = false, sucia = false;
    int cols = 1;
    std::vector<char> usada;
  };
  struct PageI {
    int arr = 0;  // 0 a8, 1 rgba, 2 astc
    int layer = 0;
    std::shared_ptr<std::vector<uint8_t>> shadow;  // (astc: la página sin comprimir, para volver a comprimir los bloques)
  };
  struct Up {
    int arr, layer, x, y, w, h;
    VkDeviceSize off;
    int page = -1, own = -1;  // (SpikeVk18D.h)
  };
  struct Job {
    int page = 0, layer = 0, bx0 = 0, by0 = 0, bx1 = 0, by1 = 0;
    std::shared_ptr<std::vector<uint8_t>> shadow;
    std::vector<uint8_t> out;
    double ms = 0;
    bool done = false;
  };
  // un dibujo de lo armado en la CPU: 0 normal, 1 con la prueba del stencil (bits), 2 invertir el stencil (bit)
  struct FC {
    int t = 0;
    uint32_t first = 0, count = 0;
    uint8_t bits = 0;
    bool opaco = false;  // (X_FOPACO) cubre lo que toca: sin mezclar
  };
  struct Chunk {
    std::vector<vkc::DV> v;
    std::vector<FC> c;
    std::vector<SkPoint> occ;  // (vocc) el centro opaco del elemento, en triángulos (dp de la pantalla)
    bool valid = false, live = false, blurBox = false;
    SkRect box = SkRect::MakeEmpty();
    int ana = 0, steps = 0, lives = 0;
    // (novena prueba, el Fondo desglosado) el área de lo que pinta, por tipo (dp²): N9_F_BLUR .. N9_F_IMG
    double area[5] = {};
    // (décima prueba) el área desenfocada que se transforma; las figuras (sin los grupos), las que quedan enteras fuera
    // de la pantalla y las que se transforman; y el menor desvío de lo desenfocado (dp, para la resolución del tramo)
    double areaMorph = 0, minBlur = 1e9;
    int figs = 0, figsOff = 0, morphN = 0;
    bool lleno = false;  // (X_FLISO, X_FOPACO) un rectángulo opaco que tapa toda la pantalla, y su color
    float lisoC[3] = {0, 0, 0};
  };
  struct LiveItem {
    int tx = 0, ty = 0, GW = 0, GH = 0;  // en las auxiliares (grilla)
    int dx = 0, dy = 0;                  // en el destino
    bool steps = false;
    std::vector<SkPoint> poly;           // (px de la grilla, ya corridos a tx, ty)
  };
  struct StepE {
    const Prog *pa = nullptr, *pb = nullptr;
    int N = 0;
    bool ready = false;
    struct S {
      int x = 0, y = 0, GW = 0, GH = 0;
      double q = 1, r = 0, bw = 0, bh = 0;
      float ap[8] = {2, 2, 2, 2, 2, 2, 2, 2};  // (X_FMARGEN) hasta dónde llega la máscara en 8 direcciones
    };
    std::vector<S> s;
  };
  struct Seg {
    PostGeo *g = nullptr;
    int t = 0;  // 0 tramo, 1 empieza una capa del mosaico, 2 termina
    uint32_t first = 0, count = 0;
    int level = 0;
    uint32_t mode = 0;
    SkIRect rect;
    uint32_t comp0 = 0;
  };
  struct Att {
    int w = 0, h = 0;
    vkc::Img ds, aux1, aux2;
    VkDescriptorSet set1 = VK_NULL_HANDLE;
  };

  // (decimoquinta prueba, vadpf) PerformanceHintManager (Android 13 o más): el hilo de render le dice al sistema cuánto
  // tarda y cuánto tendría que tardar. Se busca al andar, porque el SDK mínimo es más viejo
  void *hintS_ = nullptr;
  int hintSt_ = 0;  // 0 sin probar, 1 anda, -1 el celular no lo tiene
  int (*hintRep_)(void *, int64_t) = nullptr;
  void hint(double workMs) {
    if (hintSt_ < 0) return;
    if (!hintSt_) {
      hintSt_ = -1;
      void *lib = dlopen("libandroid.so", RTLD_NOW);
      if (!lib) return;
      auto getM = reinterpret_cast<void *(*)()>(dlsym(lib, "APerformanceHint_getManager"));
      auto mk = reinterpret_cast<void *(*)(void *, const int32_t *, size_t, int64_t)>(dlsym(lib, "APerformanceHint_createSession"));
      hintRep_ = reinterpret_cast<int (*)(void *, int64_t)>(dlsym(lib, "APerformanceHint_reportActualWorkDuration"));
      void *m = getM ? getM() : nullptr;
      if (!m || !mk || !hintRep_) return;
      const int32_t tid = static_cast<int32_t>(gettid());
      // (la mitad del período: la otra mitad es de la GPU)
      hintS_ = mk(m, &tid, 1, static_cast<int64_t>(0.5e9 / std::max(1.0, Engine::get().cfg.hz)));
      if (hintS_) hintSt_ = 1;
    }
    if (hintS_ && workMs > 0) hintRep_(hintS_, static_cast<int64_t>(workMs * 1e6));
  }

  // ---------- desde el hilo de render (SpikeFeedThread.cpp) ----------
  void surface(ANativeWindow *w) {
    if (!D.init()) return;
    initOnce();
    if (D.dispTiming && !vkGetPastPT) vkGetPastPT = reinterpret_cast<PFN_vkGetPastPresentationTimingGOOGLE>(vkGetDeviceProcAddr(D.d, "vkGetPastPresentationTimingGOOGLE"));
    destroySwap();
    if (!w) return;
    sw.quiere = x18(X_DEMORA) || Engine::get().cfg.demlanz ? 5 : 4;
    if (!sw.create(D, w)) { sw.destroy(D); return; }
    // (vdyn, setFixedSize) el tamaño entero de la pantalla, y si la superficie quedó achicada
    if (fixPending) {
      fixCur = fullSwW > 0 && static_cast<int>(sw.ext.width) < fullSwW * 0.97 ? 900 : 1000;
      fixPending = false;
      fixDone = true;
    } else if (fixCur == 1000 || fullSwW == 0) {
      fullSwW = static_cast<int>(sw.ext.width);
      fullSwH = static_cast<int>(sw.ext.height);
    }
    if (!P_.rc[RC_MAIN] || swFmt != sw.fmt) {
      swFmt = sw.fmt;
      makePasses();
    }
    att[0] = makeAtt(static_cast<int>(sw.ext.width), static_cast<int>(sw.ext.height), att[0]);
    for (size_t k = 0; k < sw.views.size(); k++) {
      fbMain.push_back(vkc::makeFB(D, rpMain, {sw.views[k], att[0].ds.v}, att[0].w, att[0].h));
      fbMain0.push_back(vkc::makeFB(D, rpMain0, {sw.views[k]}, att[0].w, att[0].h));
      fbTile.push_back(vkc::makeFB(D, rpTile, {sw.views[k], att[0].aux1.v, att[0].aux2.v, att[0].ds.v}, att[0].w, att[0].h));
    }
    lastNs = 0;
  }
  void release(bool end) {
    if (!D.d) return;
    vkDeviceWaitIdle(D.d);
    destroySwap();
    if (end) clearAll();
  }
  bool active() const { return sw.sc != VK_NULL_HANDLE; }

  // (scroll parejo) la demora entre el cuadro y la pantalla, constante. La fase de la pantalla se aprende de lo mostrado
  // (VK_GOOGLE_display_timing) y a cada cuadro se le pide su hora
  double latT = 0, phC = 0, phS = 0, presAt[256] = {0};
  int phN = 0, latHi = 0, latBad = 0, sinceSkip = 0, paceSkips = 0;
  double latMin = 1e18;
  void notePresent(uint32_t id, double pres) {
    const double per = Engine::get().paceNs.load(), at = presAt[id % 256];
    if (per <= 0 || at <= 0 || pres <= 0) return;
    const double lat = pres - at;
    if (lat <= 0 || lat > 200e6) return;
    if (static_cast<int32_t>(id - latDesde_) <= 0) return;  // (demlanz: entregado antes de volver a la demora corta)
    if (latT <= 0) {
      const double a = 2 * M_PI * std::fmod(lat, per) / per;
      phC += std::cos(a); phS += std::sin(a);
      if (++phN < 40) return;
      double ph = std::atan2(phS, phC) / (2 * M_PI) * per;
      if (ph < 0) ph += per;
      const double lo = Engine::get().cfg.pace2 ? (per > 12e6 ? 25e6 : 16e6) : (per > 12e6 ? 41.7e6 : 25e6);
      latT = ph;
      while (latT < lo) latT += per;
      return;
    }
    // un cuadro tarde corre a todos los que siguen: si la demora queda un período arriba, se saltea uno para volver
    latHi = lat > latT + 0.75 * per ? latHi + 1 : 0;
    // y si la hora pedida no coincide con ningún refresco, se corre a la que sí
    if (lat > latT + 3e6 && lat < latT + 0.75 * per) { latMin = std::min(latMin, lat); if (++latBad >= 60) { latT = latMin; latBad = 0; latMin = 1e18; } }
    else { latBad = 0; latMin = 1e18; }
  }
  void frame(int64_t ns) {
    Engine &E = Engine::get();
    if (!sw.sc) return;
    const bool paced = E.cfg.pace && D.dispTiming && E.paceNs.load() > 0;
    sinceSkip++;
    if (paced && demora18()) return;  // (el ritmo: SpikeVk18P.h)
    snhilos::grande(x18(X_GRANDE));
    const int nuc0 = sched_getcpu();
    const auto t0 = Clock::now();
    timespec c0{};
    clock_gettime(CLOCK_THREAD_CPUTIME_ID, &c0);
    rusage ru0{};
    rg18r_ = Reg18();
    rg18r_.on = !E.frameLog.empty();
    duenoMal_ = duenoPisa_ = 0;
    if (E.frameLogN == 0) duenoLog_ = 0;
    rg18r_.t0 = t0;
    if (rg18r_.on) {
      rg18r_.ini = (static_cast<double>(std::chrono::duration_cast<std::chrono::nanoseconds>(t0.time_since_epoch()).count()) - static_cast<double>(ns)) / 1e6;
      rg18r_.w[0] = esperaCpu18();
      getrusage(RUSAGE_THREAD, &ru0);
    }
    traceBegin("sn.cuadro");
    const int s = static_cast<int>(fno & 1);
    const auto tW = Clock::now();
    vkWaitForFences(D.d, 1, &fence[s], VK_TRUE, UINT64_MAX);
    const double waitGpuMs = msSince(tW);
    readTimestamps(s);
    pasaU18(s);
    if (D.dispTiming && !x18(X_LUEGO)) readPresents();
    // (prueba rápida de la GPU) vhue y el conteo eligen las variantes de los shaders; si cambia la forma de vhue, se
    // vuelven a escribir todos los nodos (la segunda forma arma ahí las matrices de tono)
    {
      const int hue = E.cfg.vhue;
      if (hue != P_.hue) forceSync = 2;
      P_.hue = hue;
      P_.cnt = (E.cfg.vkDbg & 8192) != 0 && D.fragAtomics;
      // (octava prueba) vocc, vfast y el plano de una variante
      P_.occ = E.cfg.vocc || E.cfg.vnucleo;
      // (decimotercera prueba) vf16: 3, si el dispositivo tiene shaderFloat16; si no, los de 32 bits
      P_.fast = E.cfg.vf16 && D.float16 ? 3 : E.cfg.vfast;
      P_.flatKey = E.cfg.vflat >= 0 ? static_cast<uint64_t>(E.cfg.vflat) : ~0ull;
      // (novena prueba) vrs, si el dispositivo lo tiene; vwarm, los programas de antes al empezar
      P_.vrs = E.cfg.vrs && D.vrsPipe;
      if (E.cfg.vwarm && !warmDone && P_.rc[RC_MAIN]) warmPipes();
    }
    const int progC0 = P_.created;
    const double progMs0 = P_.createdMs;
    // (octava prueba) el modelo de costo, una vez, con el atlas ya armado (a los 4 s)
    if (E.cfg.vcost && !costDone && fno > 240) costModel();
    if (E.cfg.atlasDump && !atlasDone && fno > 360) dumpAtlas();
    runDeferred();
    double up = 0, y = 0, waitBufAll = 0;
    {
      std::lock_guard<std::mutex> g(E.mu);
      E.vkHook = [this](Cmd &c) { return upHook(c); };
      if (E.juego18 != juego18_ && fno >= juegoVez_) {
        // (recién abierta la app, a veces la carpeta todavía no se puede leer: se prueba de nuevo)
        const int q = E.juego18.empty() ? 0 : P_.cargar(D, E.juego18);
        if (q >= 0) { juego18_ = E.juego18; P_.juego = q; }
        else { P_.juego = 0; juegoVez_ = fno + 20; __android_log_print(ANDROID_LOG_WARN, "soulnet", "no se pudo leer el juego de shaders %s", E.juego18.c_str()); }
      }
      // (verificación) una captura con el tiempo y el scroll pedidos, antes de este cuadro
      {
        const int sl = E.wantSnap.exchange(-1);
        if (sl >= 0) { suelta18(); snapshot(sl, s); }
      }
      // (decimoctava prueba) el banco, el mapa y el código compilado
      if (E.ben18.load() == 1) {
        const std::string r = pedido18(E.ben18Req);
        E.ben18Res = r;
        E.ben18.store(2);
        traceEnd();
        return;
      }
      uint32_t img = 0;
      const auto tA = Clock::now();
      VkResult ar = vkAcquireNextImageKHR(D.d, sw.sc, UINT64_MAX, acq[s], VK_NULL_HANDLE, &img);
      const double waitBufMs = msSince(tA);
      waitBufAll = waitBufMs;
      if (ar != VK_SUCCESS && ar != VK_SUBOPTIMAL_KHR) {
        traceEnd();
        return;
      }
      vkResetFences(D.d, 1, &fence[s]);
      VkCommandBuffer cb = cmd[s];
      vkResetCommandBuffer(cb, 0);
      VkCommandBufferBeginInfo bi{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO};
      bi.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
      vkBeginCommandBuffer(cb, &bi);
      vkCmdResetQueryPool(cb, qpool, s * 8, 8);
      vkCmdWriteTimestamp(cb, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, qpool, s * 8 + 0);
      // la subida (la cola del motor, con el presupuesto de subida)
      const bool ya18 = hechoL_[s];  // (X_LUEGO: la cola se procesó al terminar el cuadro anterior)
      hechoL_[s] = false;
      if (ya18) up = upL_[s];
      else {
        stageUsed[s] = 0;
        ups.clear();
        curSlot = s;
        up = E.processQueue(E.cfg.ubMs);
        takeJobs(s);
      }
      if (ya18 && x18(X_LBARRERA)) {
        VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER};
        mb.srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
        mb.dstAccessMask = VK_ACCESS_SHADER_READ_BIT;
        vkCmdPipelineBarrier(cb, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_VERTEX_SHADER_BIT | VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, 0, 1, &mb, 0, nullptr, 0, nullptr);
      }
      recordUploads(cb);  // (con X_LUEGO, lo que se dejó preparado al terminar el cuadro anterior)
      vkCmdWriteTimestamp(cb, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qpool, s * 8 + 1);
      y = E.cfg.pace ? E.smoothY(static_cast<double>(ns), E.scrollY.load()) : E.scrollY.load();
      mueve18(y);
      des_.paso(static_cast<double>(ns), y);
      if (rg18r_.on) rg18r_.w[1] = esperaCpu18();
      const auto tN = Clock::now();
      traceBegin("sn.vk.nodos");
      {
        const double to = E.clockTo.exchange(-1);
        if (to >= 0) { E.clockOff = to - static_cast<double>(ns) / 1e9; E.clockSet = true; }
        if (to == -2) { E.clockOff = 0; E.clockSet = false; }
      }
      partir18_ = true;
      buildFrame(static_cast<double>(ns) / 1e9 + E.clockOff, y, s, false);
      partir18_ = false;
      dynStep();  // (vdyn; después de buildFrame, que limpia las cuentas del cuadro)
      traceEnd();
      double nodosMs = msSince(tN);
      if (rg18r_.on) rg18r_.w[2] = esperaCpu18();
      const auto tR = Clock::now();
      traceBegin("sn.vk.grabar");
      Target T = swapTarget(img);
      record(cb, T, s, true);
      cb = cbFin_;
      vkEndCommandBuffer(cb);
      traceEnd();
      // (X_PARTE: lo que se armó y se mandó en el medio de la grabación, en su cuenta)
      const double grabarMs = msSince(tR) - msResto_ - msEnvA_;
      nodosMs += msResto_;
      const auto tS = Clock::now();
      traceBegin("sn.vk.enviar");
      VkPipelineStageFlags ws = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT;
      VkSubmitInfo si{VK_STRUCTURE_TYPE_SUBMIT_INFO};
      si.waitSemaphoreCount = 1;
      si.pWaitSemaphores = &acq[s];
      si.pWaitDstStageMask = &ws;
      si.commandBufferCount = 1;
      si.pCommandBuffers = &cb;
      si.signalSemaphoreCount = 1;
      si.pSignalSemaphores = &sw.done[img];
      VKC(vkQueueSubmit(D.q, 1, &si, fence[s]));
      tsValid[s] = true;
      traceEnd();
      const double enviarMs = msSince(tS) + msEnvA_;
      if (rg18r_.on) rg18r_.w[3] = esperaCpu18();
      const auto tP = Clock::now();
      traceBegin("sn.swap");
      VkPresentInfoKHR pi{VK_STRUCTURE_TYPE_PRESENT_INFO_KHR};
      pi.waitSemaphoreCount = 1;
      pi.pWaitSemaphores = &sw.done[img];
      pi.swapchainCount = 1;
      pi.pSwapchains = &sw.sc;
      pi.pImageIndices = &img;
      // (décima prueba) con VK_GOOGLE_display_timing, cada presentación con su id, para saber cuándo se mostró
      VkPresentTimeGOOGLE ptime{++presId, 0};
      presAt[presId % 256] = static_cast<double>(ns);
      if (paced && latT > 0) ptime.desiredPresentTime = static_cast<uint64_t>(static_cast<double>(ns) + latT - 3e6);
      VkPresentTimesInfoGOOGLE ptimes{VK_STRUCTURE_TYPE_PRESENT_TIMES_INFO_GOOGLE};
      ptimes.swapchainCount = 1;
      ptimes.pTimes = &ptime;
      if (D.dispTiming) pi.pNext = &ptimes;
      vkQueuePresentKHR(D.q, &pi);
      traceEnd();
      const double presMs = msSince(tP);
      E.noteSwap(presMs);
      E.noteCounts(nodosMs, grabarMs);
      {
        std::lock_guard<std::mutex> g2(E.smu);
        auto &S = E.stats;
        if (S.rec) {
          S.vRecs++;
          S.vCalls += fc_.calls; S.vInd += fc_.ind; S.vPasses += fc_.passes; S.vNodes += fc_.nodes;
          S.vLVert += fc_.lVert; S.vLPre += fc_.lPre; S.vLTile += fc_.lTile; S.vLow += fc_.low;
          S.vLive += fc_.live; S.vSteps += fc_.steps; S.vAna += fc_.ana; S.vOccl += fc_.occl; S.vFondoRe += fc_.fondoRe;
          S.vCpu[0].push_back(static_cast<float>(nodosMs)); S.vCpu[1].push_back(static_cast<float>(grabarMs));
          S.vCpu[2].push_back(static_cast<float>(enviarMs)); S.vCpu[3].push_back(static_cast<float>(presMs));
          S.vCpu[4].push_back(static_cast<float>(recMs));
          S.vClipBoxes += fc_.clipBoxes; S.vClipPieces += fc_.clipPieces; S.vClipOut += fc_.clipOut; S.vClipIn += fc_.clipIn;
          S.vOccN += fc_.occN; S.vItems += fc_.items; S.vFeats += fc_.feats; S.vLayCells += fc_.layCells; S.vLayCellsAll += fc_.layCellsAll;
          fc_.n9[N9_PROG] = P_.created - progC0;
          fc_.n9[N9_PROGMS] = P_.createdMs - progMs0;
          for (int k = 0; k < N9_N; k++) S.n9[k] += fc_.n9[k];
          if (viejo18_ > 0) { S.v18[0]++; S.v18[viejo18_]++; }
          S.v18[7] += crece18_;
          S.v18[8] += duenoMal_; S.v18[9] += duenoMal_ > 0; S.v18[10] += duenoPisa_;
          crece18_ = 0;
          if (dynMsLast > 0) { S.vDynMs.push_back(static_cast<float>(dynMsLast)); dynMsLast = 0; }
          // (décima prueba) el registro por cuadro: lo de este cuadro (la GPU llega después, readTimestamps; el reloj, la
          // CPU del hilo y los cuadros perdidos, al final de frame())
          if (E.frameLogN < static_cast<int>(E.frameLog.size())) {
            const int ri = E.frameLogN++;
            auto &R = E.frameLog[ri];
            R = Engine::FR();
            R.tMs = Engine::nowMs() - E.frameLogT0;
            R.y = y;
            R.vsyncNs = static_cast<double>(ns);
            R.nodos = static_cast<float>(nodosMs); R.grabar = static_cast<float>(grabarMs); R.enviar = static_cast<float>(enviarMs);
            R.presentar = static_cast<float>(presMs);
            R.waitGpu = static_cast<float>(waitGpuMs); R.waitBuf = static_cast<float>(waitBufMs);
            R.morph = static_cast<int16_t>(E.cnt.morph ? 1 : 0);
            R.mFigs = static_cast<int16_t>(mFigs_);
            R.upKB = static_cast<float>(up / 1024);
            R.busy = static_cast<int16_t>(E.buildBusy.load());
            R.pump = static_cast<int16_t>(E.buildPump.load());
            R.posts = static_cast<int16_t>(postsOn_);
            R.lives = static_cast<int16_t>(fc_.live);
            R.lows = static_cast<int16_t>(fc_.low);
            {
              std::lock_guard<std::mutex> q(E.qmu);
              R.queue = static_cast<int16_t>(std::min<size_t>(32000, E.queue.size()));
            }
            ritLog(R);
            log16(R);
            R.fLive = static_cast<int16_t>(fc_.fLive); R.fBlur = static_cast<int16_t>(fc_.fBlur); R.fStep = static_cast<int16_t>(fc_.fStep);
            R.sMade = static_cast<int16_t>(fc_.sMade); R.msStep = static_cast<float>(fc_.msStep);
            R.ini = static_cast<float>(rg18r_.ini);
            R.rdIni = static_cast<float>(rg18r_.w[1] - rg18r_.w[0]); R.rdNodos = static_cast<float>(rg18r_.w[2] - rg18r_.w[1]); R.rdEnv = static_cast<float>(rg18r_.w[3] - rg18r_.w[2]);
            R.msA = static_cast<float>(rg18r_.msA); R.msGeo = static_cast<float>(rg18r_.msGeo); R.geos = static_cast<int16_t>(rg18r_.geos);
            R.via = static_cast<int16_t>((cpuv_ ? 1 : 0) | (tsParte_[s] ? 2 : 0) | (ya18 ? 4 : 0) | (demN_ || demL_.n ? 8 : 0) | (halfOn_ ? 16 : 0) | (E.dedo.load() ? 32 : 0));
            R.dueno = static_cast<int16_t>(std::min(32000, duenoMal_));
            tsRec[s] = ri;
            presRec[presId % PRES_N] = ri;
            logThis = ri;
          } else {
            tsRec[s] = -1;
            presRec[presId % PRES_N] = -1;
          }
        } else {
          tsRec[s] = -1;
          presRec[presId % PRES_N] = -1;
        }
      }
      progThis = P_.created - progC0;
      // (vwarm) lo creado se guarda fuera de las mediciones
      if (!E.stats.rec && (fno % 120) == 0 && P_.made.size() != savedReqs) savePipes();
      if ((fno % 30) == 0) publishInfo();
    }
    fno++;
    traceEnd();
    const double frameMs = msSince(t0);
    luego18();
    if (E.cfg.vadpf) hint(frameMs - waitGpuMs - waitBufAll);
    // (vdyn) lo que tardó un cambio de escala: con la pasada propia, el cuadro en que cambió; con setFixedSize, desde el
    // pedido hasta el final del primer cuadro con la superficie nueva
    if (dynSwitched) { dynMsLast = frameMs; dynSwitched = false; }
    if (fixDone) { dynMsLast = msSince(fixT0); fixDone = false; }
    const double dt = lastNs ? static_cast<double>(ns - lastNs) / 1e6 : 0;
    lastNs = ns;
    if (logThis >= 0) {
      timespec c1{};
      clock_gettime(CLOCK_THREAD_CPUTIME_ID, &c1);
      std::lock_guard<std::mutex> g2(E.smu);
      if (logThis < E.frameLogN) {
        auto &R = E.frameLog[logThis];
        R.wall = static_cast<float>(frameMs);
        R.msLuego = static_cast<float>(msLuego_);
        if (rg18r_.on) {
          rusage ru1{};
          getrusage(RUSAGE_THREAD, &ru1);
          R.cVol = static_cast<int16_t>(ru1.ru_nvcsw - ru0.ru_nvcsw); R.cInv = static_cast<int16_t>(ru1.ru_nivcsw - ru0.ru_nivcsw);
        }
        R.nuc0 = static_cast<int8_t>(nuc0); R.nuc1 = static_cast<int8_t>(sched_getcpu());
        R.cpu = static_cast<float>((c1.tv_sec - c0.tv_sec) * 1e3 + (c1.tv_nsec - c0.tv_nsec) / 1e6);
        R.dtMs = dt;
        const double per = 1000 / E.cfg.hz;
        R.lost = static_cast<int16_t>(dt > 0 ? std::max<long>(0, std::lround(dt / per) - 1) : 0);
      }
      logThis = -1;
    }
    E.progPrev = progPrev;
    progPrev = progThis;
    progThis = 0;
    E.noteFrame(dt, upPrev, y, frameMs);
    upPrev = up;
    E.noteY(false, static_cast<double>(ns) / 1e6, static_cast<float>(y));
    traceCounter("sn.y.render", static_cast<int64_t>(y));
  }

private:
  vkc::Dev D;
  vkc::Swap sw;
  vkc::Pipes P_;
  VkFormat swFmt = VK_FORMAT_UNDEFINED;
  // (rpMain0, rpSnap0: sin profundidad ni stencil, para los cuadros que no los usan: en el Adreno, con 4 bytes menos por
  // píxel en la memoria del mosaico los mosaicos son el doble de grandes y se repite la mitad de veces lo que se dibuja)
  VkRenderPass rpMain0 = VK_NULL_HANDLE, rpSnap0 = VK_NULL_HANDLE;
  VkRenderPass rpMain = VK_NULL_HANDLE, rpSnap = VK_NULL_HANDLE, rpTile = VK_NULL_HANDLE, rpTileSnap = VK_NULL_HANDLE;
  VkRenderPass rpOffLoad = VK_NULL_HANDLE, rpOffClear = VK_NULL_HANDLE, rpR8Clear = VK_NULL_HANDLE, rpR8Load = VK_NULL_HANDLE;
  std::vector<VkFramebuffer> fbMain, fbMain0, fbTile;
  Att att[2];  // (0: la pantalla, 1: la captura)
  VkCommandBuffer cmd[2] = {}, cmdX = VK_NULL_HANDLE;
  VkFence fence[2] = {}, fenceX = VK_NULL_HANDLE;
  VkSemaphore acq[2] = {};
  VkQueryPool qpool = VK_NULL_HANDLE;
  VkQueryPool opool = VK_NULL_HANDLE;  // (diagnóstico, vkDbg 32: cuántas muestras pinta la pasada principal)
  bool oValid[2] = {false, false};
  // (prueba rápida de la GPU) el conteo de píxeles por variante (vkDbg 8192: los shaders de píxeles con CNT y las
  // ejecuciones del shader de píxeles de la pasada principal, por la consulta de estadísticas)
  // (novena prueba: 11 bits de clase, ver main.frag; 8 bins)
  static constexpr uint32_t CNT_SLOTS = 64, CNT_CLS = 2048, CNT_BINS = 8;
  static constexpr VkDeviceSize CNT_BYTES = static_cast<VkDeviceSize>(CNT_SLOTS) * CNT_CLS * CNT_BINS * 4;
  vkc::Buf bCnt[2], bHue[2];
  VkQueryPool spool = VK_NULL_HANDLE;
  bool cValid[2] = {false, false}, sValid[2] = {false, false};
  double fragMain_ = 0, fragRit_ = 0;  // (268435456, diagnóstico: millones de fragmentos del cuadro; van en g_suave y g_sub)
  std::vector<double> cntAcc = std::vector<double>(CNT_SLOTS * CNT_CLS, 0.0);
  double cntFrames = 0, fragInv = 0, fragInvN = 0;
  bool cntRec = false;
  double occPx = 0;
  int occN = 0;
  bool tsValid[2] = {false, false};
  VkDescriptorPool dpool = VK_NULL_HANDLE;
  VkDescriptorSet set0[2] = {};
  bool setDirty[2] = {true, true};
  VkSampler samp = VK_NULL_HANDLE;
  // estáticos
  vkc::Buf bV, bI, bO, bS, bPM, bZero, bDbg;  // (bZero: bloques ASTC transparentes, para limpiar una capa comprimida)
  vkc::Alloc aV, aI, aO, aS, aN, aP;
  // por cuadro
  vkc::Buf bN[2], bP[2], bD[2], bDV[2], bInd[2], bStage[2], bRead;
  size_t stageUsed[2] = {0, 0};
  int curSlot = 0;
  // texturas
  Arr arr[3];  // 0 a8, 1 rgba, 2 astc
  vkc::Img layerArr, lowTex, tmpA, tmpB, liveTex, stepsTex, dummyArr, snapImg;
  VkRenderPass rpOffLClear = VK_NULL_HANDLE;  // (novena prueba, vlclear)
  VkFramebuffer fbLayer[NPAGE] = {}, fbLow = VK_NULL_HANDLE, fbTmpA = VK_NULL_HANDLE, fbTmpB = VK_NULL_HANDLE, fbLive = VK_NULL_HANDLE, fbSteps = VK_NULL_HANDLE;
  VkFramebuffer fbSnap = VK_NULL_HANDLE, fbSnap0 = VK_NULL_HANDLE, fbSnapTile = VK_NULL_HANDLE;
  int snapW = 0, snapH = 0;
  std::unordered_map<int, PageI> pageI;
  std::vector<Up> ups;
  std::vector<std::pair<int, int>> newLayers;  // (arreglo, capa) para limpiar
  std::vector<std::pair<int, vkc::Img>> grown;  // (arreglo, imagen vieja) para copiar en este cuadro
  // posts
  std::unordered_map<int, PostGeo> geos;
  std::vector<PostGeo *> vis;
  int forceSync = 0;
  // el cuadro
  uint64_t fno = 0;
  int64_t lastNs = 0;
  double upPrev = 0;
  std::vector<vkc::DV> dv;
  // las fuentes que aparecen en dv[first, first + count) (la clave de un dibujo de lo armado en la CPU)
  uint32_t featDV(uint32_t first, uint32_t count) const {
    if (!count || first + count > dv.size()) return FT_ALL;
    uint32_t f = 0;
    for (uint32_t k = first; k < first + count; k++) {
      const uint32_t src = dv[k].info[0] & 15u;
      f |= 1u << src;
      if (src == SRC_RGBA || src == SRC_ASTC) f |= FT_HUE;
    }
    return f;
  }
  uint32_t dvN = 0;
  std::vector<FC> fondoCmds;
  struct LowRun {
    std::vector<uint32_t> ranges;  // (pares primero, cantidad) de índices (posts) o de dv (Fondo)
    bool fondo = false;
    double x0 = 0, y0 = 0, den = 1;
    uint32_t opacos = 0;  // (X_FOPACO) cuántos de sus primeros vértices van sin mezclar
    int rx = 0, ry = 0, w = 0, h = 0;  // (w × h: su lugar en la textura, con el borde de 1)
    uint32_t mode = 0;
    float nodeD = 0, postD = 0;  // (vritmo) ver PostGeo::nodeD
    PostGeo *g = nullptr;
  };
  std::vector<LowRun> lowRuns;
  std::vector<std::vector<Seg>> preRounds;  // por profundidad (la más honda primero): tramos de cada capa
  std::vector<int> preRoundTex;  // (la página de cada vuelta)
  std::vector<int> preRoundDepth;  // (novena prueba, vlclear: la profundidad de cada vuelta)
  std::vector<int> roundIx;      // (profundidad × NPAGE + página -> vuelta)
  std::vector<Seg> mainSegs;
  std::vector<LiveItem> lives;
  int occFirst = -1;  // (los 6 vértices de la oclusión en dv)
  int liveX = 0, liveY = 0, liveRowH = 0, tmpX = 0, tmpY = 0, tmpRowH = 0, stepX = 0, stepY = 0, stepRowH = 0;
  std::vector<Chunk> chunks;
  double fKey[7] = {-1, -1, -1, -1, -1, -1, -1};
  std::map<std::pair<const FEl *, const FEl *>, StepE> stepsCache;
#include "SpikeVk17.h"
  struct FrameCnt {
    int idx = 0, feats = 0, calls = 0, ind = 0, passes = 0, nodes = 0, lVert = 0, lPre = 0, lTile = 0, lNoFit = 0, pages = 0, low = 0, live = 0, steps = 0, ana = 0, occl = 0, fondoRe = 0;
    // (octava prueba)
    int clipBoxes = 0, clipPieces = 0, clipOut = 0, clipIn = 0, occN = 0, items = 0, layCells = 0, layCellsAll = 0;
    // (novena prueba: SpikeFeed.h, N9)
    double n9[N9_N] = {};
    double verts16 = 0, polys16 = 0;  // (decimosexta prueba)
    // (decimoséptima prueba) figuras dibujadas con su desenfoque en vivo, las que se desenfocaron en este cuadro, las que
    // van con pasos, los pasos armados y la CPU de armarlos (ms)
    int fLive = 0, fBlur = 0, fStep = 0, sMade = 0;
    double msStep = 0;
  } fc_;
  // deferred
  std::deque<std::pair<uint64_t, std::function<void()>>> later;
  // compresión
  std::thread worker;
  std::mutex jmu;
  std::condition_variable jcv;
  std::deque<std::shared_ptr<Job>> jobs;  // (en orden; el hilo los hace y el cuadro sube los que están listos)
  bool quit = false;
  double astcMs = 0, astcMB = 0;
  int astcJobs = 0;
  bool dbgVs = false;
  std::string vsResult;
  int progPrev = 0, progThis = 0;  // (novena prueba, arreglo 2) los programas creados en el cuadro anterior y en este
  // (décima prueba, el registro por cuadro) los posts en pantalla y las figuras del Fondo que se transforman en este
  // cuadro; para cada mitad del doble búfer, el cuadro del registro al que van sus tiempos de la GPU; y, con
  // VK_GOOGLE_display_timing, el cuadro de cada presentación (por su id)
  int postsOn_ = 0, mFigs_ = 0;
  int tsRec[2] = {-1, -1};
  static constexpr int PRES_N = 256;
  std::vector<int> presRec = std::vector<int>(PRES_N, -1);
  uint32_t presId = 0;
  double dynMsLast = 0;            // (vdyn) lo que tardó el último cambio de escala

  // ---------- inicio ----------
  void initOnce() {
    if (cmd[0]) return;
    P_.init(D);
    VkCommandBufferAllocateInfo ca{VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO};
    ca.commandPool = D.pool;
    ca.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    ca.commandBufferCount = 2;
    VKC(vkAllocateCommandBuffers(D.d, &ca, cmd));
    ca.commandBufferCount = 1;
    VKC(vkAllocateCommandBuffers(D.d, &ca, &cmdX));
    VkFenceCreateInfo fi{VK_STRUCTURE_TYPE_FENCE_CREATE_INFO};
    fi.flags = VK_FENCE_CREATE_SIGNALED_BIT;
    for (int k = 0; k < 2; k++) VKC(vkCreateFence(D.d, &fi, nullptr, &fence[k]));
    fi.flags = 0;
    VKC(vkCreateFence(D.d, &fi, nullptr, &fenceX));
    VkSemaphoreCreateInfo si{VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO};
    for (int k = 0; k < 2; k++) VKC(vkCreateSemaphore(D.d, &si, nullptr, &acq[k]));
    VkQueryPoolCreateInfo qi{VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO};
    qi.queryType = VK_QUERY_TYPE_TIMESTAMP;
    qi.queryCount = 16;
    VKC(vkCreateQueryPool(D.d, &qi, nullptr, &qpool));
    initP18();
    qi.queryType = VK_QUERY_TYPE_OCCLUSION;
    qi.queryCount = 2;
    VKC(vkCreateQueryPool(D.d, &qi, nullptr, &opool));
    if (D.pipeStats) {
      qi.queryType = VK_QUERY_TYPE_PIPELINE_STATISTICS;
      qi.queryCount = 4;  // (2 y 3: los fragmentos de pintar los posts, con vkd268435456)
      qi.pipelineStatistics = VK_QUERY_PIPELINE_STATISTIC_FRAGMENT_SHADER_INVOCATIONS_BIT;
      VKC(vkCreateQueryPool(D.d, &qi, nullptr, &spool));
      qi.pipelineStatistics = 0;
    }
    VkSamplerCreateInfo sc{VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO};
    sc.magFilter = sc.minFilter = VK_FILTER_LINEAR;
    sc.mipmapMode = VK_SAMPLER_MIPMAP_MODE_NEAREST;
    sc.addressModeU = sc.addressModeV = sc.addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    sc.maxLod = 0;
    VKC(vkCreateSampler(D.d, &sc, nullptr, &samp));
    VkDescriptorPoolSize ps[3] = {{VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 32}, {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 48}, {VK_DESCRIPTOR_TYPE_INPUT_ATTACHMENT, 16}};
    VkDescriptorPoolCreateInfo pc{VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO};
    pc.flags = VK_DESCRIPTOR_POOL_CREATE_FREE_DESCRIPTOR_SET_BIT;
    pc.maxSets = 8;
    pc.poolSizeCount = 3;
    pc.pPoolSizes = ps;
    VKC(vkCreateDescriptorPool(D.d, &pc, nullptr, &dpool));
    VkDescriptorSetAllocateInfo da{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO};
    da.descriptorPool = dpool;
    da.descriptorSetCount = 1;
    da.pSetLayouts = &P_.set0;
    for (int k = 0; k < 2; k++) VKC(vkAllocateDescriptorSets(D.d, &da, &set0[k]));
    const VkBufferUsageFlags SB = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    bV = D.buffer(CAP_V * sizeof(vkc::SV), VK_BUFFER_USAGE_VERTEX_BUFFER_BIT);
    bI = D.buffer(CAP_I * 4, VK_BUFFER_USAGE_INDEX_BUFFER_BIT);
    bO = D.buffer(CAP_O * OPW * 4, SB);
    bS = D.buffer(CAP_S * SPW * 4, SB);
    bPM = D.buffer(65536 * 4, SB);
    std::memset(bPM.p, 0xFF, 65536 * 4);
    std::fill(pm_.begin(), pm_.end(), NONE);
    bZero = D.buffer(4u << 20, VK_BUFFER_USAGE_TRANSFER_SRC_BIT);
    {
      // (un bloque "void extent" LDR de color (0, 0, 0, 0): bits 0-8 = 0x1FC, 10-63 en uno, el color en cero)
      const uint64_t blk[2] = {0xFFFFFFFFFFFFFDFCull, 0};
      for (size_t o = 0; o < (4u << 20); o += 16) std::memcpy(bZero.p + o, blk, 16);
    }
    bDbg = D.buffer(16, SB);
    for (int k = 0; k < 2; k++) {
      bN[k] = D.buffer(CAP_N * NDW * 4, SB);
      // (vhue, segunda forma: 3 filas de 4 números por nodo, del cuerpo y de adentro)
      bHue[k] = D.buffer(static_cast<VkDeviceSize>(CAP_N) * 2 * 12 * 4, SB);
      bCnt[k] = D.buffer(CNT_BYTES, SB | VK_BUFFER_USAGE_TRANSFER_DST_BIT);
      std::memset(bCnt[k].p, 0, CNT_BYTES);
      bP[k] = D.buffer(CAP_P * PPW * 4, SB);
      bD[k] = D.buffer(CAP_D * DYW * 4, SB);
      bDV[k] = D.buffer(CAP_DV * sizeof(vkc::DV), VK_BUFFER_USAGE_VERTEX_BUFFER_BIT);
      bInd[k] = D.buffer(CAP_IND * sizeof(VkDrawIndexedIndirectCommand), VK_BUFFER_USAGE_INDIRECT_BUFFER_BIT);
      bStage[k] = D.buffer(STAGE, VK_BUFFER_USAGE_TRANSFER_SRC_BIT);
    }
    aV.init(FRV0); aI.init(FRI0); aO.init(CAP_O); aS.init(CAP_S); aN.init(CAP_N); aP.init(CAP_P);
    const VkImageUsageFlags RT = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT;
    // (novena prueba, arreglo 3) las páginas de las capas y la textura de baja resolución se reservan cuando hacen falta
    // (ensureLayers, ensureLow)
    tmpA = D.image(VK_FORMAT_R8_UNORM, LIVE_W, LIVE_H, 1, RT, VK_IMAGE_ASPECT_COLOR_BIT);
    tmpB = D.image(VK_FORMAT_R8_UNORM, LIVE_W, LIVE_H, 1, RT, VK_IMAGE_ASPECT_COLOR_BIT);
    liveTex = D.image(VK_FORMAT_R8_UNORM, LIVE_W, LIVE_H, 1, RT, VK_IMAGE_ASPECT_COLOR_BIT);
    stepsTex = D.image(VK_FORMAT_R8_UNORM, 2048, 2048, 1, RT, VK_IMAGE_ASPECT_COLOR_BIT);
    dummyArr = D.image(VK_FORMAT_R8G8B8A8_UNORM, 4, 4, 1, VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT, VK_IMAGE_ASPECT_COLOR_BIT, false, true);
    arr[0].fmt = VK_FORMAT_R8_UNORM;
    arr[1].fmt = VK_FORMAT_R8G8B8A8_UNORM;
    arr[2].fmt = VK_FORMAT_ASTC_4x4_UNORM_BLOCK;
    arr[2].astc = true;
    for (int k = 0; k < 3; k++) arr[k].layerBytes = static_cast<VkDeviceSize>(PAGE) * PAGE * (k == 0 ? 1 : k == 1 ? 4 : 1);
    // (todas las texturas en SHADER_READ desde el principio, limpias)
    oneShot([&](VkCommandBuffer cb) {
      for (vkc::Img *I : {&tmpA, &tmpB, &liveTex, &stepsTex, &dummyArr}) {
        vkc::barrier(cb, I->i, VK_IMAGE_ASPECT_COLOR_BIT, 0, I->layers, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0,
                     VK_ACCESS_TRANSFER_WRITE_BIT, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
        VkClearColorValue z{};
        VkImageSubresourceRange r{VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, static_cast<uint32_t>(I->layers)};
        vkCmdClearColorImage(cb, I->i, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, &z, 1, &r);
        vkc::barrier(cb, I->i, VK_IMAGE_ASPECT_COLOR_BIT, 0, I->layers, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
                     VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
      }
    });
    worker = std::thread([this] { work(); });
    worker.detach();
    loadPipeCache();
  }
  // ---------- (novena prueba, arreglo 3) las superficies auxiliares, a medida ----------
  // La página de las capas: n páginas (crece hasta NPAGE; lo de las vueltas se dibuja de nuevo en cada cuadro, así que
  // no se copia nada). La de baja resolución: 1024 × 1024, después 1024 × 2048 y 2048 × 2048, cuando algo no entró.
  int layCap = 0, lowW = 0, lowH = 0;
  bool lowMiss = false;
  void fresh(vkc::Img &I) {
    oneShot([&](VkCommandBuffer cb) {
      vkc::barrier(cb, I.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, I.layers, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0,
                   VK_ACCESS_TRANSFER_WRITE_BIT, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
      VkClearColorValue z{};
      VkImageSubresourceRange r{VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, static_cast<uint32_t>(I.layers)};
      vkCmdClearColorImage(cb, I.i, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, &z, 1, &r);
      vkc::barrier(cb, I.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, I.layers, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
                   VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
    });
  }
  static constexpr VkImageUsageFlags RT_ = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT;
  void ensureLayers(int n) {
    n = std::min(n, static_cast<int>(NPAGE));
    if (n <= layCap) return;
    vkc::Img ni = D.image(VK_FORMAT_R8G8B8A8_UNORM, VLP_W, VLP_H, n, RT_, VK_IMAGE_ASPECT_COLOR_BIT, false, true);
    if (!ni.i) return;
    fresh(ni);
    vkc::Img old = layerArr;
    std::vector<VkFramebuffer> ofb;
    for (int k = 0; k < layCap; k++) ofb.push_back(fbLayer[k]);
    defer([this, old, ofb]() mutable {
      for (auto f : ofb) vkDestroyFramebuffer(D.d, f, nullptr);
      if (old.i) D.free(old);
    });
    layerArr = ni;
    layCap = n;
    if (rpOffLoad)
      for (int k = 0; k < layCap; k++) fbLayer[k] = vkc::makeFB(D, rpOffLoad, {layerArr.lv[k]}, VLP_W, VLP_H);
    setDirty[0] = setDirty[1] = true;
  }
  void ensureLow(int w, int h) {
    if (w <= lowW && h <= lowH) return;
    w = std::max(w, lowW); h = std::max(h, lowH);
    vkc::Img ni = D.image(VK_FORMAT_R8G8B8A8_UNORM, w, h, 1, RT_, VK_IMAGE_ASPECT_COLOR_BIT);
    if (!ni.i) return;
    fresh(ni);
    vkc::Img old = lowTex;
    VkFramebuffer ofb = fbLow;
    defer([this, old, ofb]() mutable {
      if (ofb) vkDestroyFramebuffer(D.d, ofb, nullptr);
      if (old.i) D.free(old);
    });
    lowTex = ni;
    lowW = w; lowH = h;
    fbLow = rpOffClear ? vkc::makeFB(D, rpOffClear, {lowTex.v}, lowW, lowH) : VK_NULL_HANDLE;
    setDirty[0] = setDirty[1] = true;
  }
  void growLow() {
    if (lowW == 0) ensureLow(1024, 1024);
    else if (lowH < LOW_H) ensureLow(lowW, LOW_H);
    else if (lowW < LOW_W) ensureLow(LOW_W, LOW_H);
  }
  // la memoria de las texturas de la GPU (MB): atlas, capas, baja resolución y las demás auxiliares (sin la pantalla)
  void memMB(double &atlas, double &lay, double &low, double &aux) const {
    atlas = 0;
    for (int a = 0; a < 3; a++) atlas += arr[a].img.bytes / 1048576.0;
    lay = layerArr.bytes / 1048576.0;
    low = lowTex.bytes / 1048576.0;
    aux = (tmpA.bytes + tmpB.bytes + liveTex.bytes + stepsTex.bytes + att[0].ds.bytes + att[0].aux1.bytes + att[0].aux2.bytes) / 1048576.0;
  }

  // ---------- (novena prueba, vdyn) resolución dinámica en el hilo propio ----------
  // Si la GPU se pasa del presupuesto 3 cuadros seguidos (95 %), el cuadro se pinta a 0,9 de la resolución; vuelve a 1
  // después de 30 cuadros seguidos por debajo del 70 % (lo medido a 0,9). vdyn 1: la pasada principal en una textura
  // (dynImg, usada en su parte de arriba a la izquierda) y una pasada propia al final que la agranda a la pantalla (up);
  // vdyn 2: la superficie achicada con SurfaceHolder.setFixedSize (la agranda el sistema; el pedido sale por nFrame).
  // vdynFix: siempre esa escala, con la pasada propia (la verificación)
  double dynSc = 1, lastGpuMs = 0;
  int dynOver = 0, dynUnder = 0;
  bool dynSwitched = false;
  int fixReq = 0, fixCur = 1000, fullSwW = 0, fullSwH = 0;
  bool fixPending = false, fixDone = false;
  Clock::time_point fixT0;
  vkc::Img dynImg, dynDs;
  int dynW = 0, dynH = 0;
  VkFramebuffer fbDyn = VK_NULL_HANDLE, fbDyn0 = VK_NULL_HANDLE;
  VkRenderPass rpDynOff = VK_NULL_HANDLE, rpDynOff0 = VK_NULL_HANDLE;
  VkDescriptorSetLayout upSL = VK_NULL_HANDLE;
  VkPipelineLayout upPL = VK_NULL_HANDLE;
  VkPipeline upPipe = VK_NULL_HANDLE;
  VkDescriptorSet upSet = VK_NULL_HANDLE;
  void dynStep() {
    Engine &E = Engine::get();
    const int mode = E.cfg.vdyn;
    const double was = dynSc;
    if (E.cfg.vdynFix > 0) {
      dynSc = std::min(1.0, E.cfg.vdynFix);
    } else if (!mode) {
      dynSc = 1;
    } else {
      const double bud = 1000.0 / std::max(1.0, E.cfg.hz);
      if (lastGpuMs > bud * 0.95) { dynOver++; dynUnder = 0; }
      else if (lastGpuMs < bud * 0.7) { dynUnder++; dynOver = 0; }
      else { dynOver = 0; dynUnder = 0; }
      const double cur = mode == 2 ? (fixCur < 1000 ? 0.9 : 1.0) : dynSc;
      double want = cur;
      if (cur >= 0.999 && dynOver >= 3) want = 0.9;
      else if (cur < 0.999 && dynUnder >= 30) want = 1;
      if (want != cur) { dynOver = dynUnder = 0; }
      if (mode == 2) {
        dynSc = 1;
        const int code = want < 0.999 ? 900 : 1000;
        if (code != fixCur && !fixPending) {
          fixReq = code;
          fixPending = true;
          fixT0 = Clock::now();
          fc_.n9[N9_DYNSW] += 1;
        }
      } else {
        dynSc = want;
      }
    }
    if (dynSc != was) { dynSwitched = true; fc_.n9[N9_DYNSW] += 1; }
    if (mode || E.cfg.vdynFix > 0) {
      fc_.n9[N9_DYNFR] += 1;
      if (dynSc < 0.999 || fixCur < 1000) fc_.n9[N9_DYN9] += 1;
    }
  }
  void ensureDyn(int W, int H) {
    if (dynW == W && dynH == H && dynImg.i) return;
    vkc::Img oi = dynImg, od = dynDs;
    VkFramebuffer f1 = fbDyn, f0 = fbDyn0;
    defer([this, oi, od, f1, f0]() mutable {
      if (f1) vkDestroyFramebuffer(D.d, f1, nullptr);
      if (f0) vkDestroyFramebuffer(D.d, f0, nullptr);
      if (oi.i) D.free(oi);
      if (od.i) D.free(od);
    });
    dynImg = D.image(swFmt, W, H, 1, VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_SAMPLED_BIT, VK_IMAGE_ASPECT_COLOR_BIT);
    dynDs = D.image(D.dsFmt, W, H, 1, VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT, VK_IMAGE_ASPECT_DEPTH_BIT | VK_IMAGE_ASPECT_STENCIL_BIT, true);
    fbDyn = vkc::makeFB(D, rpDynOff, {dynImg.v, dynDs.v}, W, H);
    fbDyn0 = vkc::makeFB(D, rpDynOff0, {dynImg.v}, W, H);
    dynW = W; dynH = H;
    ensureUp();
    VkDescriptorImageInfo ii{samp, dynImg.v, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkWriteDescriptorSet w{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
    w.dstSet = upSet;
    w.dstBinding = 0;
    w.descriptorCount = 1;
    w.descriptorType = VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER;
    w.pImageInfo = &ii;
    vkUpdateDescriptorSets(D.d, 1, &w, 0, nullptr);
  }
  void ensureUp() {
    if (upPipe) return;
    VkDescriptorSetLayoutBinding b{0, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1, VK_SHADER_STAGE_FRAGMENT_BIT, nullptr};
    VkDescriptorSetLayoutCreateInfo lc{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO};
    lc.bindingCount = 1;
    lc.pBindings = &b;
    VKC(vkCreateDescriptorSetLayout(D.d, &lc, nullptr, &upSL));
    VkPushConstantRange pr{VK_SHADER_STAGE_FRAGMENT_BIT, 0, 32};
    VkPipelineLayoutCreateInfo plc{VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO};
    plc.setLayoutCount = 1;
    plc.pSetLayouts = &upSL;
    plc.pushConstantRangeCount = 1;
    plc.pPushConstantRanges = &pr;
    VKC(vkCreatePipelineLayout(D.d, &plc, nullptr, &upPL));
    VkDescriptorSetAllocateInfo da{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO};
    da.descriptorPool = dpool;
    da.descriptorSetCount = 1;
    da.pSetLayouts = &upSL;
    VKC(vkAllocateDescriptorSets(D.d, &da, &upSet));
    const snvk::SpvE *ev = vkc::spvOf("up_vert"), *ef = vkc::spvOf("up_frag");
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
    cb.colorWriteMask = 0xF;
    VkPipelineColorBlendStateCreateInfo bl{VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO};
    bl.attachmentCount = 1;
    bl.pAttachments = &cb;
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
    gp.pColorBlendState = &bl;
    gp.pDynamicState = &dy;
    gp.layout = upPL;
    gp.renderPass = rpMain0;
    VKC(vkCreateGraphicsPipelines(D.d, VK_NULL_HANDLE, 1, &gp, nullptr, &upPipe));
  }

  // ---------- (novena prueba, arreglo 2) la caché de pipelines y los programas de antes (vwarm) ----------
  // Los programas que se crean se anotan (Pipes::made) y se guardan en files/vkpipe.reqs, con la caché de pipelines en
  // files/vkpipe.cache. Con vwarm, la caché se usa al crear y, en el primer cuadro, se crean todos los anotados.
  const std::string pipeDir = "/sdcard/Android/data/com.soulnet.spike3/files";
  std::vector<char> pcacheData;
  size_t savedReqs = 0;
  bool warmDone = false;
  void loadPipeCache() {
    FILE *f = std::fopen((pipeDir + "/vkpipe.cache").c_str(), "rb");
    if (!f) return;
    std::fseek(f, 0, SEEK_END);
    const long n = std::ftell(f);
    std::fseek(f, 0, SEEK_SET);
    if (n > 0 && n < (64 << 20)) {
      pcacheData.resize(static_cast<size_t>(n));
      if (std::fread(pcacheData.data(), 1, pcacheData.size(), f) != pcacheData.size()) pcacheData.clear();
    }
    std::fclose(f);
  }
  void warmPipes() {
    warmDone = true;
    if (P_.pcache == VK_NULL_HANDLE) {
      VkPipelineCacheCreateInfo ci{VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO};
      ci.initialDataSize = pcacheData.size();
      ci.pInitialData = pcacheData.empty() ? nullptr : pcacheData.data();
      if (vkCreatePipelineCache(D.d, &ci, nullptr, &P_.pcache) != VK_SUCCESS) {
        ci.initialDataSize = 0;
        ci.pInitialData = nullptr;
        vkCreatePipelineCache(D.d, &ci, nullptr, &P_.pcache);
      }
    }
    FILE *f = std::fopen((pipeDir + "/vkpipe.reqs").c_str(), "r");
    if (!f) return;
    const auto t0 = Clock::now();
    const int c0 = P_.created;
    vkc::Pipes::Req r;
    unsigned long long fk = 0;
    unsigned int feat = 0;
    int dp = 0, db = 0, fl = 0, cn = 0, oc = 0, vr = 0, jg = 0;
    char linea[256];
    while (std::fgets(linea, sizeof linea, f)) {
      jg = 0;
      if (std::sscanf(linea, "%d %d %d %d %d %d %u %d %d %d %d %d %llu %d", &r.c, &r.k, &r.target, &dp, &db, &fl, &feat, &r.hue, &cn, &oc, &vr, &r.fast, &fk, &jg) < 13) continue;
      // (decimoctava prueba: los programas mínimos, solo si se usan)
      const int jf = jg ? (x18(X_VERT) ? P_.cargar(D, "fp") : -1) : 0;
      if (jf < 0) continue;
      // (solo los que corresponden a lo de ahora: la misma forma de vhue, el conteo, vocc y vfast)
      if (r.hue != P_.hue || (cn != 0) != P_.cnt || (oc != 0) != P_.occ || (vr != 0) != P_.vrs || db) continue;
      // (vf16: también los que solo se crearon en 32 bits, que son los mismos con la otra precisión)
      if (r.fast != P_.fast && !(P_.fast == 3 && r.fast == 0)) continue;
      if (!P_.rc[r.c]) continue;
      const uint64_t keep = P_.flatKey;
      const int jk = P_.juego;
      P_.flatKey = fk;
      P_.juego = jf;
      P_.get(D, static_cast<vkc::RC>(r.c), static_cast<vkc::PK>(r.k), r.target, dp != 0, false, fl != 0, feat);
      P_.flatKey = keep;
      P_.juego = jk;
    }
    std::fclose(f);
    logLine("SNRUN {\"ev\":\"info\",\"what\":\"vwarm\",\"programas\":" + std::to_string(P_.created - c0) + ",\"ms\":" + std::to_string(static_cast<int>(msSince(t0))) +
            ",\"cacheKB\":" + std::to_string(static_cast<int>(pcacheData.size() / 1024)) + "}");
  }
  void savePipes() {
    if (P_.made.size() == savedReqs) return;
    // (se suman a los de antes: el archivo junta los de todas las corridas)
    std::map<std::string, int> all;
    {
      FILE *f = std::fopen((pipeDir + "/vkpipe.reqs").c_str(), "r");
      char line[256];
      while (f && std::fgets(line, sizeof line, f)) all[line] = 1;
      if (f) std::fclose(f);
    }
    for (auto &kv : P_.made) {
      const auto &r = kv.second;
      // (de los juegos del banco, solo los programas mínimos, que van en la app)
      if (r.dbg || (r.juego && P_.juegos[static_cast<size_t>(r.juego)].id != "fp")) continue;
      char line[256];
      std::snprintf(line, sizeof line, "%d %d %d %d %d %d %u %d %d %d %d %d %llu %d\n", r.c, r.k, r.target, r.depth ? 1 : 0, 0, r.flat ? 1 : 0, r.feat, r.hue, r.cnt ? 1 : 0,
                    r.occ ? 1 : 0, r.vrs ? 1 : 0, r.fast, static_cast<unsigned long long>(r.flatKey), r.juego ? 1 : 0);
      all[line] = 1;
    }
    std::filesystem::create_directories(pipeDir);
    FILE *f = std::fopen((pipeDir + "/vkpipe.reqs").c_str(), "w");
    if (f) {
      for (auto &kv : all) std::fputs(kv.first.c_str(), f);
      std::fclose(f);
    }
    if (P_.pcache) {
      size_t n = 0;
      vkGetPipelineCacheData(D.d, P_.pcache, &n, nullptr);
      std::vector<char> b(n);
      if (n && vkGetPipelineCacheData(D.d, P_.pcache, &n, b.data()) == VK_SUCCESS) {
        FILE *g = std::fopen((pipeDir + "/vkpipe.cache").c_str(), "wb");
        if (g) { std::fwrite(b.data(), 1, n, g); std::fclose(g); }
      }
    }
    savedReqs = P_.made.size();
  }
  void makePasses() {
    ritPasses();
    vkc::RPDesc r;
    r.cf[0] = swFmt;
    r.ds = true;
    r.dsf = D.dsFmt;
    r.clear = true;
    r.init = VK_IMAGE_LAYOUT_UNDEFINED;
    r.fin = VK_IMAGE_LAYOUT_PRESENT_SRC_KHR;
    rpMain = vkc::makeRP(D, r);
    r.fin = VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
    rpSnap = vkc::makeRP(D, r);
    {
      vkc::RPDesc r0 = r;
      r0.ds = false;
      r0.fin = VK_IMAGE_LAYOUT_PRESENT_SRC_KHR;
      rpMain0 = vkc::makeRP(D, r0);
      r0.fin = VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
      rpSnap0 = vkc::makeRP(D, r0);
    }
    vkc::RPDesc t = r;
    t.nColor = 3;
    t.cf[1] = t.cf[2] = VK_FORMAT_R8G8B8A8_UNORM;
    t.tile = true;
    t.fin = VK_IMAGE_LAYOUT_PRESENT_SRC_KHR;
    rpTile = vkc::makeRP(D, t);
    t.fin = VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
    rpTileSnap = vkc::makeRP(D, t);
    vkc::RPDesc o;
    o.cf[0] = VK_FORMAT_R8G8B8A8_UNORM;
    o.clear = false;
    o.init = VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL;
    o.fin = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    rpOffLoad = vkc::makeRP(D, o);
    // (diagnóstico de vritmo: [cargar o no][guardar o no], y limpiando sin guardar)
    {
      vkc::RPDesc z = o;
      z.noStore = true;
      ritRpD_[0] = vkc::makeRP(D, z);
      z.noLoad = true;
      ritRpD_[1] = vkc::makeRP(D, z);
      z.noStore = false;
      ritRpD_[2] = vkc::makeRP(D, z);
      z = o;
      z.clear = true;
      z.noStore = true;
      ritRpD_[3] = vkc::makeRP(D, z);
    }
    o.clear = true;
    o.init = VK_IMAGE_LAYOUT_UNDEFINED;
    rpOffClear = vkc::makeRP(D, o);
    vkc::RPDesc q;
    q.cf[0] = VK_FORMAT_R8_UNORM;
    q.clear = true;
    q.init = VK_IMAGE_LAYOUT_UNDEFINED;
    rpR8Clear = vkc::makeRP(D, q);
    q.clear = false;
    q.init = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    rpR8Load = vkc::makeRP(D, q);
    P_.rc[RC_MAIN] = rpMain;
    P_.rc[RC_TILE] = rpTile;
    P_.rc[RC_OFF] = rpOffLoad;
    P_.rc[RC_R8] = rpR8Clear;
    P_.rc[RC_MAIN0] = rpMain0;
    P_.cache.clear();
    for (int k = 0; k < layCap; k++) fbLayer[k] = vkc::makeFB(D, rpOffLoad, {layerArr.lv[k]}, VLP_W, VLP_H);
    if (lowTex.i) fbLow = vkc::makeFB(D, rpOffClear, {lowTex.v}, lowW, lowH);
    // (vlclear) la vuelta de las capas que empieza limpiando, con la página ya en COLOR_ATTACHMENT (compatible con fbLayer)
    {
      vkc::RPDesc o2;
      o2.cf[0] = VK_FORMAT_R8G8B8A8_UNORM;
      o2.clear = true;
      o2.init = VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL;
      o2.fin = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
      rpOffLClear = vkc::makeRP(D, o2);
    }
    // (vdyn) la pasada principal en una textura que después se lee (compatibles con rpMain y rpMain0)
    {
      vkc::RPDesc d1 = r;
      d1.fin = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
      rpDynOff = vkc::makeRP(D, d1);
      d1.ds = false;
      rpDynOff0 = vkc::makeRP(D, d1);
      dynW = dynH = 0;
    }
    fbTmpA = vkc::makeFB(D, rpR8Clear, {tmpA.v}, LIVE_W, LIVE_H);
    fbTmpB = vkc::makeFB(D, rpR8Clear, {tmpB.v}, LIVE_W, LIVE_H);
    fbLive = vkc::makeFB(D, rpR8Clear, {liveTex.v}, LIVE_W, LIVE_H);
    fbSteps = vkc::makeFB(D, rpR8Load, {stepsTex.v}, 2048, 2048);
  }
  Att makeAtt(int w, int h, Att &old) {
    if (old.w == w && old.h == h && old.ds.i) return old;
    if (old.ds.i) {
      D.free(old.ds); D.free(old.aux1); D.free(old.aux2);
      if (old.set1) vkFreeDescriptorSets(D.d, dpool, 1, &old.set1);
    }
    Att a;
    a.w = w; a.h = h;
    a.ds = D.image(D.dsFmt, w, h, 1, VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT, VK_IMAGE_ASPECT_DEPTH_BIT | VK_IMAGE_ASPECT_STENCIL_BIT, true);
    const VkImageUsageFlags AU = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_INPUT_ATTACHMENT_BIT;
    a.aux1 = D.image(VK_FORMAT_R8G8B8A8_UNORM, w, h, 1, AU, VK_IMAGE_ASPECT_COLOR_BIT, true);
    a.aux2 = D.image(VK_FORMAT_R8G8B8A8_UNORM, w, h, 1, AU, VK_IMAGE_ASPECT_COLOR_BIT, true);
    VkDescriptorSetAllocateInfo da{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO};
    da.descriptorPool = dpool;
    da.descriptorSetCount = 1;
    da.pSetLayouts = &P_.set1;
    VKC(vkAllocateDescriptorSets(D.d, &da, &a.set1));
    VkDescriptorImageInfo ii[2] = {{VK_NULL_HANDLE, a.aux1.v, VK_IMAGE_LAYOUT_GENERAL}, {VK_NULL_HANDLE, a.aux2.v, VK_IMAGE_LAYOUT_GENERAL}};
    VkWriteDescriptorSet w2[2]{};
    for (int k = 0; k < 2; k++) {
      w2[k].sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
      w2[k].dstSet = a.set1;
      w2[k].dstBinding = static_cast<uint32_t>(k);
      w2[k].descriptorCount = 1;
      w2[k].descriptorType = VK_DESCRIPTOR_TYPE_INPUT_ATTACHMENT;
      w2[k].pImageInfo = &ii[k];
    }
    vkUpdateDescriptorSets(D.d, 2, w2, 0, nullptr);
    return a;
  }
  void destroySwap() {
    if (!D.d) return;
    vkDeviceWaitIdle(D.d);
    for (auto f : fbMain) vkDestroyFramebuffer(D.d, f, nullptr);
    for (auto f : fbMain0) vkDestroyFramebuffer(D.d, f, nullptr);
    for (auto f : fbTile) vkDestroyFramebuffer(D.d, f, nullptr);
    fbMain.clear();
    fbMain0.clear();
    fbTile.clear();
    sw.destroy(D);
  }
  template <class F>
  void oneShot(F f) {
    vkResetCommandBuffer(cmdX, 0);
    VkCommandBufferBeginInfo bi{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO};
    bi.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    vkBeginCommandBuffer(cmdX, &bi);
    f(cmdX);
    vkEndCommandBuffer(cmdX);
    VkSubmitInfo si{VK_STRUCTURE_TYPE_SUBMIT_INFO};
    si.commandBufferCount = 1;
    si.pCommandBuffers = &cmdX;
    vkResetFences(D.d, 1, &fenceX);
    VKC(vkQueueSubmit(D.q, 1, &si, fenceX));
    vkWaitForFences(D.d, 1, &fenceX, VK_TRUE, UINT64_MAX);
  }
  void defer(std::function<void()> f) { later.emplace_back(fno, std::move(f)); }
  void runDeferred() {
    while (!later.empty() && later.front().first + 2 <= fno) {
      later.front().second();
      later.pop_front();
    }
  }
  void clearAll() {
    // (al soltar el hilo: los programas y las páginas son del motor; acá, lo armado para la GPU)
    ritReset();
    for (auto &kv : geos) freeGeo(kv.second);
    geos.clear();
    pageI.clear();
    due18_.clear();
    for (auto &a : arr) {
      a.freeL.clear();
      for (int k = 0; k < a.cap; k++) a.freeL.push_back(a.cap - 1 - k);
      a.sucia = a.plano;
    }
    std::memset(bPM.p, 0xFF, 65536 * 4);
    std::fill(pm_.begin(), pm_.end(), NONE);
    stepsCache.clear();
    reset17();
    chunks.clear();
    fKey[0] = -1;
    // (lo que se dejó preparado para subir es de páginas que ya no están)
    ups.clear();
    newLayers.clear();
    {
      std::lock_guard<std::mutex> g(jmu);
      jobs.clear();
    }
  }

  // ---------- la subida (desde processQueue, en el hilo de render) ----------
  bool upHook(Cmd &c) {
    if (c.t == C_RESET) {
      clearAll();
      return true;
    }
    if (c.t == C_DROP) {
      auto it = pageI.find(c.id);
      if (it != pageI.end()) {
        const PageI pi = it->second;
        pageI.erase(it);
        sueltaDueno18(c.id);
        ponPag(c.id, NONE);
        // (la capa vuelve a usarse dos cuadros después: los que están en vuelo pueden leerla)
        defer([this, pi] { arr[pi.arr].freeL.push_back(pi.layer); });
      }
      return true;
    }
    if (!c.data && c.t != C_RING) return true;
    Engine &E = Engine::get();
    const bool astc = !c.a8 && E.cfg.vastc && D.astc;
    auto it = pageI.find(c.id);
    if (it == pageI.end()) {
      PageI pi;
      pi.arr = c.a8 ? 0 : astc ? 2 : 1;
      const int L = takeLayer(pi.arr);
      // (sin lugar: se descarta; undécima prueba: y se cuenta)
      if (L < 0) { E.layerMiss.fetch_add(1); return true; }
      pi.layer = L;
      if (astc) pi.shadow = std::make_shared<std::vector<uint8_t>>(static_cast<size_t>(PAGE) * PAGE * 4, 0);
      it = pageI.emplace(c.id, pi).first;
      newLayers.push_back({pi.arr, L});
      fKey[0] = -1;
      ponPag(c.id, static_cast<uint32_t>(L) | (pi.arr == 2 ? 0x80000000u : 0u));
    }
    PageI &pi = it->second;
    const size_t bpp = c.a8 ? 1 : 4;
    if (c.t == C_RING) {
      // (undécima prueba) el anillo de un texel alrededor de la caja (x, y, w, h), a cero: 4 copias desde una zona de
      // ceros de la subida (las filas de arriba y abajo y las columnas de los costados, recortadas a la página)
      if (pi.arr == 2) return true;
      const int x0 = std::max(0, c.x - 1), x1 = std::min(PAGE, c.x + c.w + 1);
      const int y0 = std::max(0, c.y - 1), y1 = std::min(PAGE, c.y + c.h + 1);
      const size_t need = static_cast<size_t>(std::max(x1 - x0, y1 - y0)) * bpp;
      size_t &used = stageUsed[curSlot];
      const size_t off = (used + 15) & ~static_cast<size_t>(15);
      if (off + need > STAGE) return false;
      std::memset(bStage[curSlot].p + off, 0, need);
      used = off + need;
      if (c.y - 1 >= 0) ups.push_back({pi.arr, pi.layer, x0, c.y - 1, x1 - x0, 1, off});
      if (c.y + c.h < PAGE) ups.push_back({pi.arr, pi.layer, x0, c.y + c.h, x1 - x0, 1, off});
      if (c.x - 1 >= 0) ups.push_back({pi.arr, pi.layer, c.x - 1, c.y, 1, c.h, off});
      if (c.x + c.w < PAGE) ups.push_back({pi.arr, pi.layer, c.x + c.w, c.y, 1, c.h, off});
      return true;
    }
    const size_t rb = static_cast<size_t>(c.w) * bpp;
    if (c.data->size() < rb * c.h || c.x < 0 || c.y < 0 || c.x + c.w > PAGE || c.y + c.h > PAGE) return true;
    if (pi.arr == 2) {
      // a la copia sin comprimir, y los bloques que toca a comprimir en el hilo de la compresión
      auto &sh = *pi.shadow;
      const uint8_t *src = static_cast<const uint8_t *>(c.data->data());
      for (int r = 0; r < c.h; r++) std::memcpy(sh.data() + (static_cast<size_t>(c.y + r) * PAGE + c.x) * 4, src + r * rb, rb);
      auto j = std::make_shared<Job>();
      j->page = c.id; j->layer = pi.layer; j->shadow = pi.shadow;
      j->bx0 = c.x / 4; j->by0 = c.y / 4; j->bx1 = (c.x + c.w + 3) / 4; j->by1 = (c.y + c.h + 3) / 4;
      {
        std::lock_guard<std::mutex> g(jmu);
        jobs.push_back(j);
      }
      jcv.notify_one();
      return true;
    }
    const size_t need = rb * c.h;
    size_t &used = stageUsed[curSlot];
    const size_t off = (used + 15) & ~static_cast<size_t>(15);
    if (off + need > STAGE) return false;
    std::memcpy(bStage[curSlot].p + off, c.data->data(), need);
    used = off + need;
    ups.push_back({pi.arr, pi.layer, c.x, c.y, c.w, c.h, off, c.id, c.own18});
    return true;
  }
  // (decimoctava prueba: la CPU lee su copia; la de la GPU, que es lenta de leer, solo se escribe)
  std::vector<uint32_t> pm_ = std::vector<uint32_t>(65536, NONE);
  const uint32_t *bpm() const { return pm_.data(); }
  void ponPag(uint32_t id, uint32_t v) { pm_[id & 0xFFFF] = v; reinterpret_cast<uint32_t *>(bPM.p)[id & 0xFFFF] = v; }
  std::unique_ptr<vkc::SV[]> sv_{new vkc::SV[CAP_V]};
  std::unique_ptr<uint32_t[]> si_{new uint32_t[CAP_I]};
  int takeLayer(int a) {
    Arr &A = arr[a];
    // (decimoctava prueba) la app abre con sus opciones de siempre y recibe después las de la prueba: si el atlas ya se había
    // creado con la otra forma y está vacío, se hace de nuevo
    if (a < 2 && A.cap > 0 && static_cast<int>(A.freeL.size()) == A.cap && A.plano != planoOn(a, a == 0 ? Engine::get().cfg.resA8 : Engine::get().cfg.resRgba)) {
      vkc::Img old = A.img;
      defer([this, old]() mutable { D.free(old); });
      A.img = {};
      A.cap = 0;
      A.freeL.clear();
      A.plano = A.sucia = false;
      setDirty[0] = setDirty[1] = true;
    }
    if (A.freeL.empty()) {
      const int maxL = static_cast<int>(D.props.limits.maxImageArrayLayers);
      // (undécima prueba) con las capas reservadas por clase: el arreglo se crea una vez con esas capas y no crece
      const Cfg &C = Engine::get().cfg;
      const int res = a == 0 ? C.resA8 : a == 1 ? C.resRgba : 0;
      if (res > 0 && A.cap >= res) return -1;
      const int nc = std::min(maxL, res > 0 ? res : A.cap == 0 ? 8 : a == 1 ? A.cap + std::max(4, A.cap / 2) : A.cap * 2);
      if (nc <= A.cap) return -1;
      const bool pl = planoOn(a, res);
      vkc::Img ni = pl ? D.image(A.fmt, PAGE * colsOf(a), PAGE * rowsOf(a), 1, VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT, VK_IMAGE_ASPECT_COLOR_BIT)
                       : D.image(A.fmt, PAGE, PAGE, nc, VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT,
                            VK_IMAGE_ASPECT_COLOR_BIT, false, true);
      if (ni.i) { A.plano = A.sucia = pl; A.cols = pl ? colsOf(a) : 1; A.usada.assign(static_cast<size_t>(nc), 0); }
      if (!ni.i) return -1;
      bool again = false;
      for (auto &g : grown)
        if (g.first == a) again = true;
      if (again) {
        // (ya creció en este cuadro: la intermedia no tiene nada todavía; la nueva copia de la original)
        vkc::Img mid = A.img;
        defer([this, mid]() mutable { D.free(mid); });
      } else {
        grown.push_back({a, A.img});
      }
      for (int k = nc - 1; k >= A.cap; k--) A.freeL.push_back(k);
      A.img = ni;
      A.cap = nc;
      setDirty[0] = setDirty[1] = true;
    }
    const int L = A.freeL.back();
    A.freeL.pop_back();
    return L;
  }
  void work() {
    for (;;) {
      std::shared_ptr<Job> j;
      {
        std::unique_lock<std::mutex> g(jmu);
        jcv.wait(g, [&] {
          if (quit) return true;
          for (auto &x : jobs)
            if (!x->done) return true;
          return false;
        });
        if (quit) return;
        for (auto &x : jobs)
          if (!x->done) { j = x; break; }
      }
      const auto t0 = Clock::now();
      traceBegin("sn.astc");
      j->out.resize(static_cast<size_t>(j->bx1 - j->bx0) * (j->by1 - j->by0) * 16);
      snastc::encodeRegion(j->shadow->data(), PAGE, j->bx0, j->by0, j->bx1, j->by1, j->out.data());
      traceEnd();
      j->ms = msSince(t0);
      std::lock_guard<std::mutex> g(jmu);
      j->done = true;
    }
  }
  // los bloques comprimidos que están listos (en orden) van a la subida de este cuadro
  void takeJobs(int s) {
    std::lock_guard<std::mutex> g(jmu);
    while (!jobs.empty() && jobs.front()->done) {
      auto j = jobs.front();
      auto it = pageI.find(j->page);
      if (it != pageI.end() && it->second.layer == j->layer && it->second.arr == 2) {
        size_t &used = stageUsed[s];
        const size_t off = (used + 15) & ~static_cast<size_t>(15);
        if (off + j->out.size() > STAGE) break;
        std::memcpy(bStage[s].p + off, j->out.data(), j->out.size());
        used = off + j->out.size();
        ups.push_back({2, j->layer, j->bx0 * 4, j->by0 * 4, (j->bx1 - j->bx0) * 4, (j->by1 - j->by0) * 4, off});
        astcMs += j->ms;
        astcMB += j->out.size() * 4.0 / 1048576.0;  // (lo que se comprimió, sin comprimir)
        astcJobs++;
      }
      jobs.pop_front();
    }
  }
  void recordUploads(VkCommandBuffer cb) {
    const VkImageLayout SR = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, TD = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, TS = VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
    bool touched[3] = {false, false, false};
    for (auto &g : grown) touched[g.first] = true;
    for (auto &n : newLayers) touched[n.first] = true;
    for (auto &u : ups) touched[u.arr] = true;
    // los arreglos que crecieron: la imagen nueva recibe las capas de la vieja
    std::vector<int> fresh;
    for (auto &g : grown) {
      Arr &A = arr[g.first];
      vkc::barrier(cb, A.img.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, capas18(g.first), VK_IMAGE_LAYOUT_UNDEFINED, TD, 0, VK_ACCESS_TRANSFER_WRITE_BIT,
                   VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
      fresh.push_back(g.first);
      if (g.second.i) {
        vkc::barrier(cb, g.second.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, g.second.layers, SR, TS, VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT,
                     VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
        VkImageCopy ic{};
        ic.srcSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, static_cast<uint32_t>(g.second.layers)};
        ic.dstSubresource = ic.srcSubresource;
        ic.extent = {static_cast<uint32_t>(PAGE), static_cast<uint32_t>(PAGE), 1};
        vkCmdCopyImage(cb, g.second.i, TS, A.img.i, TD, 1, &ic);
        vkc::Img old = g.second;
        defer([this, old]() mutable { D.free(old); });
      }
    }
    for (int a = 0; a < 3; a++) {
      if (!touched[a] || std::find(fresh.begin(), fresh.end(), a) != fresh.end()) continue;
      vkc::barrier(cb, arr[a].img.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, capas18(a), SR, TD, VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_WRITE_BIT,
                   VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
    }
    // las capas nuevas, limpias (las comprimidas, con bloques en cero)
    // (X_PLANO: recién creada o vaciada, la textura entera de una vez)
    for (int a = 0; a < 2; a++) {
      if (!touched[a] || !arr[a].sucia) continue;
      VkClearColorValue z{};
      VkImageSubresourceRange r{VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
      vkCmdClearColorImage(cb, arr[a].img.i, TD, &z, 1, &r);
      std::fill(arr[a].usada.begin(), arr[a].usada.end(), 0);
      arr[a].sucia = false;
    }
    for (auto &n : newLayers) {
      Arr &A = arr[n.first];
      if (A.plano) {
        limpiaPag18(cb, n.first, n.second);
      } else if (A.astc) {
        VkBufferImageCopy bc{};
        bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, static_cast<uint32_t>(n.second), 1};
        bc.imageExtent = {static_cast<uint32_t>(PAGE), static_cast<uint32_t>(PAGE), 1};
        vkCmdCopyBufferToImage(cb, bZero.b, A.img.i, TD, 1, &bc);
      } else {
        VkClearColorValue z{};
        VkImageSubresourceRange r{VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, static_cast<uint32_t>(n.second), 1};
        vkCmdClearColorImage(cb, A.img.i, TD, &z, 1, &r);
      }
    }
    if (!newLayers.empty() && !ups.empty()) {
      VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER};
      mb.srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
      mb.dstAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
      vkCmdPipelineBarrier(cb, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, 0, 1, &mb, 0, nullptr, 0, nullptr);
    }
    for (auto &u : ups) {
      // (decimoctava prueba) dos copias al mismo lugar en el mismo cuadro: la segunda, después de la primera
      if (anotaDueno18(u.page, u.x, u.y, u.w, u.h, u.own)) {
        VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER};
        mb.srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
        mb.dstAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
        vkCmdPipelineBarrier(cb, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, 0, 1, &mb, 0, nullptr, 0, nullptr);
      }
      VkBufferImageCopy bc{};
      bc.bufferOffset = u.off;
      bc.bufferRowLength = static_cast<uint32_t>(u.w);
      const Arr &A = arr[u.arr];
      bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, A.plano ? 0u : static_cast<uint32_t>(u.layer), 1};
      bc.imageOffset = {u.x + (A.plano ? PAGE * (u.layer % A.cols) : 0), u.y + (A.plano ? PAGE * (u.layer / A.cols) : 0), 0};
      bc.imageExtent = {static_cast<uint32_t>(u.w), static_cast<uint32_t>(u.h), 1};
      vkCmdCopyBufferToImage(cb, bStage[curSlot].b, arr[u.arr].img.i, TD, 1, &bc);
    }
    for (int a = 0; a < 3; a++) {
      if (!touched[a]) continue;
      vkc::barrier(cb, arr[a].img.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, capas18(a), TD, SR, VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT,
                   VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_VERTEX_SHADER_BIT | VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
    }
    grown.clear();
    newLayers.clear();
    ups.clear();
  }

  // ---------- el programa de un post, en la GPU ----------
  void freeGeo(PostGeo &g) {
    const uint32_t v = g.vOff, vn = g.vN, i = g.iOff, in = g.iN, o = g.oOff, on = g.oN, s = g.sOff, sn = g.sN, n = g.nOff, nn = g.nN;
    const int sl = g.slot;
    defer([this, v, vn, i, in, o, on, s, sn, n, nn, sl] {
      aV.put(v, vn); aI.put(i, in); aO.put(o, on); aS.put(s, sn); aN.put(n, nn);
      if (sl >= 0) aP.put(static_cast<uint32_t>(sl), 1);
    });
    if (i != NONE) runs_.erase(runs_.lower_bound(i), runs_.lower_bound(i + in));
    g.vOff = g.iOff = g.oOff = g.sOff = g.nOff = NONE;
    g.slot = -1;
  }
  PostGeo *geo(Prog &P) {
    PostGeo &g = geos[P.i];
    if (g.P == &P && g.gen == P.gen && g.ver == P.geomVer && g.vOff != NONE && g.fina18 == x18(X_FINA)) return &g;
    // (vlhalf: lo pintado de cada capa sigue valiendo si el programa es el mismo; si cambió alguna de sus cajas lo dice el hash)
    std::vector<HL> hl;
    if (g.P == &P && g.gen == P.gen) hl.swap(g.hl);
    if (g.vOff != NONE || g.slot >= 0) freeGeo(g);
    g = PostGeo();
    const auto tg18 = Clock::now();
    const bool ok18 = buildGeo(g, P);
    rg18r_.msGeo += msSince(tg18);
    rg18r_.geos++;
    if (!ok18) {
      freeGeo(g);
      return nullptr;
    }
    if (hl.size() == g.lays.size()) g.hl.swap(hl);
    else g.hl.assign(g.lays.size(), HL());
    return &g;
  }
  // (arm3) la caja s de un programa, si va en más de un mosaico
  static const BoxG *splitOf(const Prog &P, int s) {
    return s >= 0 && s < static_cast<int>(P.BX.size()) && P.BX[s] && P.BX[s]->split ? P.BX[s].get() : nullptr;
  }
  // (X_FINA) la caja s, si tiene malla fina
  const BoxG *finaOf(const Prog &P, int s) const {
    return x18(X_FINA) && s >= 0 && s < static_cast<int>(P.BX.size()) && P.BX[s] && !P.BX[s]->meshF.empty() ? P.BX[s].get() : nullptr;
  }
  std::vector<uint32_t> opT18_;
  bool buildGeo(PostGeo &g, Prog &P) {
    Engine &E = Engine::get();
    const std::vector<float> &O = P.ops;
    const int nops = static_cast<int>(O.size() / OPS);
    const int nn = P.nodes();
    const int nspr = static_cast<int>(P.SPR.size() / SS);
    const bool lowOn = E.cfg.vlow;
    uint32_t cv = 0, ci = 0, co = 0, npc = 0;
    // (arm3) los pedazos de las cajas partidas, después de las cajas del post en Sprs: 4 floats cada uno
    g.pcRef.assign(nspr, NONE);
    for (int q = 0; q < nspr; q++)
      if (const BoxG *B = splitOf(P, q)) { g.pcRef[q] = npc; npc += static_cast<uint32_t>(B->pcs.size()); }
    for (int k = 0; k < nops; k++) {
      const int code = static_cast<int>(O[k * OPS]);
      if (code == QUAD || code == QUAD_BOX) {
        const int s = static_cast<int>(O[k * OPS + 1]);
        if (const BoxG *B = splitOf(P, s)) {
          uint32_t a = 0, b = 0, c = 0, d = 0;
          for (const auto &pl : B->polys) { a += pl.n; b += 3 * (pl.n - 2); }
          if (finaOf(P, s)) for (const auto &pl : B->polysF) { c += pl.n; d += 3 * (pl.n - 2); }
          cv += std::max(a, c); ci += std::max(b, d);
          co++;
          continue;
        }
        if (const BoxG *B = finaOf(P, s)) {
          // (lugar para las dos: cuál va depende de la operación)
          const float *M = B->meshF.data();
          int o = 1;
          for (int q = 0, np = static_cast<int>(M[0]); q < np; q++) { const int n = static_cast<int>(M[o]); cv += n; ci += 3 * std::max(0, n - 2); o += 1 + 2 * n; }
        }
        const std::vector<float> *mesh = s < static_cast<int>(P.MS.size()) && !P.MS[s].empty() ? &P.MS[s] : nullptr;
        if (mesh) {
          const float *M = mesh->data();
          int o = 1;
          for (int q = 0, np = static_cast<int>(M[0]); q < np; q++) {
            const int n = static_cast<int>(M[o]);
            cv += n;
            ci += 3 * std::max(0, n - 2);
            o += 1 + 2 * n;
          }
        } else {
          cv += 4; ci += 6;
        }
        co++;
      } else if (code == TRI) {
        const int n = static_cast<int>(P.objs[static_cast<int>(O[k * OPS + 1])].pts.size());
        cv += 1 + 2 * n; ci += 9 * n; co++;
      } else if (code == LAYER || (code == LOW_BEGIN && lowOn)) {
        cv += 4; ci += 6; co++;
      }
    }
    g.P = &P; g.gen = P.gen; g.ver = P.geomVer; g.fina18 = x18(X_FINA);
    g.vN = std::max(1u, cv); g.iN = std::max(1u, ci); g.oN = std::max(1u, co); g.sN = static_cast<uint32_t>(std::max(1, nspr)) + (npc + 3) / 4; g.nN = static_cast<uint32_t>(nn + 1);
    g.vOff = aV.get(g.vN); g.iOff = aI.get(g.iN); g.oOff = aO.get(g.oN); g.sOff = aS.get(g.sN); g.nOff = aN.get(g.nN);
    const uint32_t sl = aP.get(1);
    g.slot = sl == NONE ? -1 : static_cast<int>(sl);
    if (g.vOff == NONE || g.iOff == NONE || g.oOff == NONE || g.sOff == NONE || g.nOff == NONE || g.slot < 0) {
      logLine("SNRUN {\"ev\":\"error\",\"where\":\"vk.geo\",\"msg\":\"sin lugar en los buffers estaticos\"}");
      return false;
    }
    // las cajas
    float *SP = reinterpret_cast<float *>(bS.p) + static_cast<size_t>(g.sOff) * SPW;
    for (int s = 0; s < nspr; s++) {
      const float *S = P.SPR.data() + s * SS;
      float *d = SP + s * SPW;
      d[0] = S[2]; d[1] = S[3]; d[2] = S[4]; d[3] = S[5];
      for (int k = 0; k < 8; k++) d[4 + k] = S[6 + k];
      const uint32_t pg = static_cast<uint32_t>(S[0]);
      std::memcpy(&d[12], &pg, 4);
      d[13] = S[1];
      d[14] = d[15] = 0;
    }
    for (int q = 0; q < nspr; q++) {
      const BoxG *B = splitOf(P, q);
      if (!B) continue;
      const uint32_t rel = g.pcRef[q];
      for (size_t j = 0; j < B->pcs.size(); j++) {
        float *d = SP + static_cast<size_t>(nspr) * SPW + (rel + j) * 4;
        const uint32_t pg = static_cast<uint32_t>(B->pcs[j].page);
        std::memcpy(&d[0], &pg, 4);
        d[1] = B->pcs[j].ox; d[2] = B->pcs[j].oy; d[3] = 0;
      }
      // (absoluto, en unidades de 4 floats: siempre 4 o más, así no se confunde con una cobertura)
      g.pcRef[q] = (g.sOff + static_cast<uint32_t>(nspr)) * (SPW / 4) + rel;
    }
    vkc::SV *V = sv_.get() + g.vOff;
    uint32_t *I = si_.get() + g.iOff;
    if (opT18_.size() < static_cast<size_t>(nops) * OPW) opT18_.resize(static_cast<size_t>(nops) * OPW);
    uint32_t *OP = opT18_.data();
    uint32_t vn = 0, in = 0, on = 0;
    struct Fr {
      int t;  // 0 tarjeta, 1 máscara, 2 capa, 3 tramo, 4 otro
      uint32_t node, spr;
      int idx;
    };
    std::vector<Fr> st;
    g.opIdx.assign(nops, NONE);
    bool cardSeen = false;
    const uint32_t post0 = g.nOff + static_cast<uint32_t>(nn);
    auto nodeAbs = [&](int n) { return n >= 0 ? g.nOff + static_cast<uint32_t>(n) : post0; };
    uint32_t lastRaw = NONE;
    std::vector<std::pair<uint32_t, uint32_t>> pend;
    // (octava prueba) la operación abierta: sus índices terminan donde empieza la siguiente
    int openOp = -1;
    // (decimosexta prueba) lo acumulado hasta cada índice: vértices y polígonos
    uint32_t pn = 0;
    g.cum.assign(1, {g.iOff, 0, 0});
    auto poly1 = [&]() { pn++; if (g.iOff + in > g.cum.back()[0]) g.cum.push_back({g.iOff + in, vn, pn}); };
    auto closeOp = [&]() {
      if (openOp >= 0) {
        g.ops[openOp].i1 = g.iOff + in;
        if (in > (g.cum.back()[0] - g.iOff)) g.cum.push_back({g.iOff + in, vn, pn});
      }
      openOp = -1;
    };
    auto newOp = [&](int k, uint32_t kind, uint32_t node, uint32_t sprAbs, uint32_t extraFl) -> uint32_t * {
      uint32_t *r = OP + static_cast<size_t>(on) * OPW;
      std::memset(r, 0xFF, OPW * 4);
      r[0] = node;
      r[1] = sprAbs;
      uint32_t fl = kind | extraFl;
      int ncl = 0, nl = 0;
      bool card = false;
      uint32_t cl[6], ly[3];
      for (const Fr &f : st) {
        if (f.t == 0) card = true;
        else if (f.t == 1) {
          if (ncl == 3) { std::memmove(cl, cl + 2, 16); ncl = 2; }
          cl[2 * ncl] = f.node; cl[2 * ncl + 1] = f.spr; ncl++;
        } else if (f.t == 2) {
          if (nl == 3) { ly[0] = ly[1]; ly[1] = ly[2]; nl = 2; }
          ly[nl++] = f.node;
        }
      }
      if (card) fl |= F_CARD;
      fl |= static_cast<uint32_t>(ncl) << 6;
      int lyI[3] = {-1, -1, -1}, nlI = 0;
      for (const Fr &f : st)
        if (f.t == 2) { if (nlI == 3) { lyI[0] = lyI[1]; lyI[1] = lyI[2]; nlI = 2; } lyI[nlI++] = f.idx; }
      {
        // (la clave del tramo que empieza acá)
        uint32_t srcs;
        if (kind <= K_K) srcs = (extraFl & F_A8) ? 1u << SRC_A8 : (1u << SRC_RGBA) | (E.cfg.vastc ? 1u << SRC_ASTC : 0u) | FT_HUE;
        else if (kind == K_FAN) srcs = 1u << SRC_SOLID;
        else srcs = (1u << SRC_LAYER) | (1u << SRC_LOW) | (1u << SRC_AUX);
        const uint32_t raw = srcs | (card ? FT_CARD : 0u) | (static_cast<uint32_t>(ncl) << 16);
        if (raw != lastRaw) { pend.push_back({g.iOff + in, raw}); lastRaw = raw; }
        closeOp();
        OpI oi;
        oi.i0 = oi.i1 = g.iOff + in;
        oi.raw = raw;
        oi.oi = g.oOff + on;
        oi.kind = kind;
        oi.fl = fl;
        oi.k = k;
        oi.top = true;
        for (int q = 0; q < 3; q++) oi.ly[q] = lyI[q];
        for (int q = 0; q < ncl; q++) { oi.cl[2 * q] = cl[2 * q] == post0 ? -1 : static_cast<int>(cl[2 * q] - g.nOff); oi.cl[2 * q + 1] = static_cast<int>(cl[2 * q + 1] - g.sOff); }
        for (const Fr &f : st)
          if (f.t != 0) oi.top = false;
        g.ops.push_back(std::move(oi));
        openOp = static_cast<int>(g.ops.size()) - 1;
      }
      r[2] = fl;
      r[3] = static_cast<uint32_t>(g.slot);
      r[4] = 0; r[5] = 0; r[6] = 0;
      r[7] = static_cast<uint32_t>(k);
      r[8] = 0;
      for (int q = 0; q < nl; q++) r[9 + q] = ly[q];
      for (int q = 0; q < 2 * ncl; q++) r[12 + q] = cl[q];
      g.opIdx[k] = g.oOff + on;
      on++;
      return r;
    };
    auto rgbOf = [&](int o) {
      auto c8 = [&](float v) { return static_cast<uint32_t>(std::floor(std::min(255.f, std::max(0.f, v)))); };
      return (c8(O[o + 3]) << 16) | (c8(O[o + 4]) << 8) | c8(O[o + 5]);
    };
    auto comp = [&](uint32_t opAbs, uint32_t kind) {
      const uint32_t b = g.vOff + vn;
      const float cs[4][2] = {{0, 0}, {1, 0}, {1, 1}, {0, 1}};
      for (int q = 0; q < 4; q++) V[vn++] = {cs[q][0], cs[q][1], opAbs | (4u << 28), 1.f};
      const uint32_t ix[6] = {0, 1, 2, 0, 2, 3};
      for (int q = 0; q < 6; q++) I[in++] = b + ix[q];
      (void)kind;
    };
    int dynN = 0;
    // (vocc) un elemento suelto del post: su nodo no está dentro de otro
    auto loose = [&](int n) { return n >= 0 && n < nn && static_cast<int>(P.N[n * NS]) < 0; };
    bool primera = false;  // (X_FINA) la que viene es la primera de una capa
    for (int k = 0; k < nops; k++) {
      closeOp();
      const int o = k * OPS;
      const int code = static_cast<int>(O[o]);
      if (code == QUAD || code == QUAD_BOX) {
        const int s = static_cast<int>(O[o + 1]);
        const int n = static_cast<int>(O[o + 2]);
        if (s < 0 || s >= nspr) continue;
        const float *S = P.SPR.data() + s * SS;
        uint32_t fl = (O[o + 7] != 0 ? F_IN : 0) | (O[o + 6] != 0 ? F_AW : 0) | (S[1] != 0 ? F_A8 : 0);
        uint32_t *r = newOp(k, code == QUAD_BOX ? K_K : K_M, nodeAbs(n), g.sOff + static_cast<uint32_t>(s), fl);
        r[4] = rgbOf(o);
        {
          OpI &oi = g.ops.back();
          oi.node = n;
          oi.spr = s;
          oi.rgb = r[4];
          // (vocc) el centro opaco de la caja, si el armado lo encontró: va al final de su malla (raster.js, occOf)
          // (decimosexta prueba: o la malla interior, -2, y el rectángulo opaco, -3; ver SpikeCore.h)
          if (code == QUAD && oi.top && (loose(n) || n < 0) && s < static_cast<int>(P.MS.size()) && !P.MS[s].empty() && !(O[o + 7] != 0)) {
            const std::vector<float> &M = P.MS[s];
            size_t mo = 1;
            for (int q = 0, np = static_cast<int>(M[0]); q < np && mo < M.size(); q++) mo += 1 + 2 * static_cast<size_t>(M[mo]);
            while (mo + 1 < M.size()) {
              if (M[mo] == -3) {
                if (mo + 5 > M.size()) break;
                oi.hasRect = true;
                for (int q = 0; q < 4; q++) oi.rect[q] = M[mo + 1 + q];
                if (!oi.occ) oi.occ = 3;  // (solo el rectángulo)
                mo += 5;
                continue;
              }
              const bool ctr = M[mo] == -2;
              const size_t m = static_cast<size_t>(M[mo + 1]), at = mo + 2 + (ctr ? 2 : 0);
              if ((!ctr && M[mo] != -1) || m < 3 || at + 2 * m > M.size()) break;
              float cu = 0, cv2 = 0;
              if (ctr) { cu = M[mo + 2]; cv2 = M[mo + 3]; }
              else for (size_t q = 0; q < m; q++) { cu += M[at + 2 * q] / static_cast<float>(m); cv2 += M[at + 2 * q + 1] / static_cast<float>(m); }
              oi.occ = 2;
              oi.occUV = {cu, cv2};
              oi.occUV.insert(oi.occUV.end(), M.begin() + static_cast<long>(at), M.begin() + static_cast<long>(at + 2 * m));
              mo = at + 2 * m;
            }
          }
        }
        const uint32_t ref = g.opIdx[k];
        const BoxG *fi = primera ? nullptr : finaOf(P, s);
        primera = false;
        for (const Fr &f : st) if (f.t == 3) fi = nullptr;
        g.ops.back().fina = fi;
        const std::vector<float> *mesh = fi ? &fi->meshF : s < static_cast<int>(P.MS.size()) && !P.MS[s].empty() ? &P.MS[s] : nullptr;
        if (const BoxG *B = splitOf(P, s)) {
          // (arm3) la malla partida: cada vértice con su pedazo (en w)
          g.ops.back().pc0 = static_cast<int>(g.pcI.size());
          for (size_t j = 0; j < B->pcs.size(); j++) {
            const float w = static_cast<float>(g.pcRef[s] + j);
            const uint32_t a0 = g.iOff + in;
            const std::vector<float> &uv = fi ? B->uvF : B->uv;
            for (uint32_t q = fi ? B->finaP[j] : B->pcs[j].p0; q < (fi ? B->finaP[j + 1] : B->pcs[j].p1); q++) {
              const auto &pl = fi ? B->polysF[q] : B->polys[q];
              const uint32_t first = g.vOff + vn;
              for (uint32_t i = 0; i < pl.n; i++) {
                V[vn++] = {uv[2 * (pl.v0 + i)], uv[2 * (pl.v0 + i) + 1], ref, w};
                if (i >= 2) { I[in++] = first; I[in++] = first + i - 1; I[in++] = first + i; }
              }
              poly1();
            }
            g.pcI.push_back({a0, g.iOff + in});
          }
        } else if (mesh) {
          const float *M = mesh->data();
          int mo = 1;
          for (int q = 0, np = static_cast<int>(M[0]); q < np; q++) {
            const int cnt = static_cast<int>(M[mo]);
            mo++;
            const uint32_t first = g.vOff + vn;
            for (int i = 0; i < cnt; i++) {
              V[vn++] = {M[mo + 2 * i], M[mo + 2 * i + 1], ref, 1.f};
              if (i >= 2) {
                const uint32_t last = g.vOff + vn - 1;
                I[in++] = first; I[in++] = last - 1; I[in++] = last;
              }
            }
            mo += 2 * cnt;
            poly1();
          }
        } else {
          // (una caja sin malla: sus 4 esquinas, marcadas con 5 en los 4 bits de arriba, para que vcardg pueda recortarla)
          const uint32_t b = g.vOff + vn;
          const float cs[4][2] = {{0, 0}, {1, 0}, {1, 1}, {0, 1}};
          for (int q = 0; q < 4; q++) V[vn++] = {cs[q][0], cs[q][1], ref | (5u << 28), 1.f};
          const uint32_t ix[6] = {0, 1, 2, 0, 2, 3};
          for (int q = 0; q < 6; q++) I[in++] = b + ix[q];
        }
      } else if (code == TRI) {
        const Obj &ob = P.objs[static_cast<int>(O[o + 1])];
        const int n = static_cast<int>(O[o + 2]);
        primera = false;
        uint32_t *r = newOp(k, K_FAN, nodeAbs(n), 0, O[o + 6] != 0 ? F_AW : 0);
        r[4] = rgbOf(o);
        g.ops.back().node = n;
        g.ops.back().spr = static_cast<int>(O[o + 1]);  // (en los abanicos: su objeto)
        g.ops.back().rgb = r[4]; g.ops.back().bw = ob.bw; g.ops.back().bh = ob.bh;
        if (g.ops.back().top && (loose(n) || n < 0)) g.ops.back().occ = 1;
        std::memcpy(&r[5], &ob.bw, 4);
        std::memcpy(&r[6], &ob.bh, 4);
        const uint32_t ref = g.opIdx[k];
        const int np = static_cast<int>(ob.pts.size());
        const uint32_t b = g.vOff + vn;
        V[vn++] = {0.5f, 0.5f, ref | (1u << 28), 1.f};
        for (int i = 0; i < np; i++) V[vn++] = {ob.pts[i].fX, ob.pts[i].fY, ref | (2u << 28), 1.f};
        for (int i = 0; i < np; i++) V[vn++] = {ob.pts[i].fX, ob.pts[i].fY, ref | (3u << 28), 0.f};
        for (int i = 0; i < np; i++) {
          const int j = (i + 1) % np;
          const uint32_t ii = b + 1 + i, jj = b + 1 + j, io = b + 1 + np + i, jo = b + 1 + np + j;
          const uint32_t tri[9] = {b, ii, jj, ii, io, jo, ii, jo, jj};
          for (int q = 0; q < 9; q++) I[in++] = tri[q];
        }
        // (la figura opaca: la primera operación de su nodo, fuera de capas y recortes)
        if (P.oqNode >= 0 && n == P.oqNode && g.occSeq < 0) {
          bool plain = true;
          for (const Fr &f : st)
            if (f.t == 1 || f.t == 2 || f.t == 3) plain = false;
          g.occSeq = k;
          g.occOk = plain && P.cls[n] == 0;
        }
      } else if (code == CLIP_RRECT) {
        if (!cardSeen) {
          cardSeen = true;
          const Obj &ob = P.objs[static_cast<int>(O[o + 1])];
          SkRect r = ob.t == 2 ? ob.rr.rect() : ob.r;
          g.card[0] = r.fLeft; g.card[1] = r.fTop; g.card[2] = r.fRight; g.card[3] = r.fBottom;
          if (ob.t == 2) {
            g.card[4] = ob.rr.radii(SkRRect::kUpperLeft_Corner).fX;
            g.card[5] = ob.rr.radii(SkRRect::kUpperRight_Corner).fX;
            g.card[6] = ob.rr.radii(SkRRect::kLowerRight_Corner).fX;
            g.card[7] = ob.rr.radii(SkRRect::kLowerLeft_Corner).fX;
          }
        }
        st.push_back({0, 0, 0, -1});
      } else if (code == MCLIP_BEGIN) {
        const int s = static_cast<int>(O[o + 1]);
        st.push_back({1, nodeAbs(static_cast<int>(O[o + 2])), g.sOff + static_cast<uint32_t>(std::max(0, s)), -1});
      } else if (code == LAYER) {
        LayerI L;
        L.o = o;
        L.e = k < static_cast<int>(P.match.size()) ? P.match[k] : -1;
        L.node = static_cast<int>(O[o + 2]);
        L.objP1 = static_cast<int>(O[o + 1]);
        L.group = L.node >= 0 && (static_cast<int>(P.N[L.node * NS + 9]) & 1);
        int depth = 1, ncl = 0;
        bool card = false;
        for (const Fr &f : st) {
          if (f.t == 2) { depth++; L.parent = f.idx; }
          if (f.t == 1) ncl++;
          if (f.t == 0) card = true;
        }
        L.depth = depth;
        L.nClipOut = std::min(3, ncl);
        L.cardOut = card;
        L.dyn = dynN++;
        uint32_t *r = newOp(k, K_LAY, nodeAbs(L.node), 0, 0);
        r[8] = static_cast<uint32_t>(L.dyn);
        g.ops.back().node = L.node;
        g.ops.back().sub = static_cast<int>(g.lays.size());
        L.comp0 = g.iOff + in;
        comp(g.opIdx[k], K_LAY);
        L.in0 = g.iOff + in;
        st.push_back({2, nodeAbs(L.node), 0, static_cast<int>(g.lays.size())});
        g.lays.push_back(L);
        primera = true;
      } else if (code == LOW_BEGIN && lowOn) {
        LowI L;
        L.o = o;
        L.dyn = dynN++;
        uint32_t *r = newOp(k, K_LOW, post0, 0, 0);
        r[8] = static_cast<uint32_t>(L.dyn);
        g.ops.back().sub = static_cast<int>(g.lows.size());
        L.comp0 = g.iOff + in;
        comp(g.opIdx[k], K_LOW);
        L.in0 = g.iOff + in;
        st.push_back({3, 0, 0, static_cast<int>(g.lows.size())});
        g.lows.push_back(L);
      } else if (code == LOW_END && lowOn) {
        if (!st.empty() && st.back().t == 3) {
          LowI &L = g.lows[st.back().idx];
          L.in1 = g.iOff + in;
          L.e = o;
          st.pop_back();
        }
      } else if (code == CLIP_PATH || code == LAYER_PLAIN) {
        // (sin mclip no se usa el renderer propio: estas no deberían llegar)
        st.push_back({4, 0, 0, -1});
      } else if (code == POP || code == MCLIP_END) {
        if (st.empty()) continue;
        const Fr f = st.back();
        st.pop_back();
        if (f.t == 2) g.lays[f.idx].in1 = g.iOff + in;
      }
    }
    closeOp();
    std::memcpy(reinterpret_cast<vkc::SV *>(bV.p) + g.vOff, V, vn * sizeof(vkc::SV));
    std::memcpy(reinterpret_cast<uint32_t *>(bI.p) + g.iOff, I, in * 4);
    // (lo que quedó abierto se cierra al final)
    while (!st.empty()) {
      const Fr f = st.back();
      st.pop_back();
      if (f.t == 2) g.lays[f.idx].in1 = g.iOff + in;
      if (f.t == 3) g.lows[f.idx].in1 = g.iOff + in;
    }
    for (auto &L : g.lays)
      if (L.e < 0) L.e = static_cast<int>(O.size());
    // (novena prueba) las piezas de cada capa y vknock: las 2 o 3 piezas de una capa sin nada anidado (ni capas, ni
    // tramos, ni máscaras propias), con las de arriba cajas del atlas. La de abajo lleva las de arriba (op 18: la de más
    // arriba; 19: la del medio, con 3) y la del medio, la de arriba
    g.layPieces.assign(g.lays.size(), 0);
    g.knockOK.assign(g.lays.size(), 0);
    g.knockOn.assign(g.lays.size(), 0);
    for (size_t li = 0; li < g.lays.size(); li++) {
      const LayerI &L = g.lays[li];
      std::vector<int> pcs;
      bool plain = true;
      for (size_t q = 0; q < g.ops.size(); q++) {
        OpI &o = g.ops[q];
        if (o.i0 < L.in0 || o.i0 >= L.in1 || o.i1 <= o.i0) continue;
        if (o.kind == K_LAY || o.kind == K_LOW) { plain = false; continue; }
        pcs.push_back(static_cast<int>(q));
      }
      // (las directas: la capa más honda que la contiene)
      for (int q : pcs)
        if (g.ops[q].lay < 0 || g.lays[g.ops[q].lay].depth < L.depth) g.ops[q].lay = static_cast<int>(li);
      g.layPieces[li] = static_cast<int>(pcs.size());
      if (!plain || pcs.size() < 2 || pcs.size() > 3) continue;
      bool ok = true;
      for (size_t j = 1; j < pcs.size(); j++) {
        const OpI &u = g.ops[pcs[j]];
        if (u.kind > K_K || u.spr < 0) ok = false;
      }
      // los recortes: los de cada pieza de abajo los tiene también cada una de arriba (los de afuera de la capa son de
      // todas), y cada una de arriba tiene a lo sumo uno que la de abajo no (el contenedor del grupo, que recorta a lo de
      // adentro pero no al cuerpo): ese se lee en el shader como una máscara
      auto clipsOf = [&](const OpI &o, uint32_t *cl) {
        const uint32_t *r = OP + static_cast<size_t>(o.oi - g.oOff) * OPW;
        const int n = static_cast<int>((o.fl >> 6) & 3u);
        for (int i = 0; i < 2 * n; i++) cl[i] = r[12 + i];
        return n;
      };
      for (size_t i = 0; ok && i + 1 < pcs.size(); i++)
        for (size_t j = i + 1; ok && j < pcs.size(); j++) {
          uint32_t a[6], c[6];
          const int na = clipsOf(g.ops[pcs[i]], a), nc = clipsOf(g.ops[pcs[j]], c);
          auto has = [](const uint32_t *x, int n, uint32_t nd, uint32_t sp) {
            for (int m = 0; m < n; m++) if (x[2 * m] == nd && x[2 * m + 1] == sp) return true;
            return false;
          };
          for (int m = 0; m < na; m++) if (!has(c, nc, a[2 * m], a[2 * m + 1])) ok = false;
          int extra = 0;
          for (int m = 0; m < nc; m++) if (!has(a, na, c[2 * m], c[2 * m + 1])) extra++;
          if (extra > 1) ok = false;
        }
      if (!ok) continue;
      g.knockOK[li] = 1;
      const size_t n = pcs.size();
      for (size_t j = 0; j + 1 < n; j++) {
        OpI &o = g.ops[pcs[j]];
        o.knock = static_cast<int>(li);
        uint32_t *r = OP + static_cast<size_t>(o.oi - g.oOff) * OPW;
        r[18] = g.ops[pcs[n - 1]].oi;
        r[19] = (n == 3 && j == 0) ? g.ops[pcs[1]].oi : NONE;
      }
    }
    // (vsplit) lo que está dentro de un contenedor (una sola máscara) cuyo cuerpo tiene centro opaco (occUV)
    for (auto &o : g.ops) {
      if (((o.fl >> 6) & 3u) != 1u || o.kind > K_K) continue;
      const uint32_t *r = OP + static_cast<size_t>(o.oi - g.oOff) * OPW;
      const int cn = static_cast<int>(r[12] - g.nOff), cs = static_cast<int>(r[13] - g.sOff);
      for (size_t q = 0; q < g.ops.size(); q++)
        if (g.ops[q].occ == 2 && g.ops[q].node == cn && g.ops[q].spr == cs) { o.ctrOf = static_cast<int>(q); break; }
    }
    g.prevCh.assign(nn, 1);
    g.res.assign(g.lays.size(), R_VERT);
    g.lvl.assign(g.lays.size(), 0);
    g.px.assign(g.lays.size(), 0);
    g.py.assign(g.lays.size(), 0);
    g.pg.assign(g.lays.size(), 0);
    g.dev.assign(g.lays.size(), SkIRect::MakeEmpty());
    g.fbox.assign(g.lays.size(), SkIRect::MakeEmpty());
    g.costo.assign(g.lays.size(), 0);
    g.kept.assign(g.lays.size(), 0);
    g.sol.assign(g.lays.size(), 0);
    g.lowOn.assign(g.lows.size(), 0);
    g.lowDev.assign(g.lows.size(), SkIRect::MakeEmpty());
    g.lowX.assign(g.lows.size(), 0);
    g.lowY.assign(g.lows.size(), 0);
    (void)vn;
    std::memcpy(reinterpret_cast<uint32_t *>(bO.p) + static_cast<size_t>(g.oOff) * OPW, OP, static_cast<size_t>(on) * OPW * 4);
    // (los tramos que de verdad tienen índices; uno al final, sin índices, caería en el lugar del post siguiente)
    for (const auto &r : pend)
      if (r.first < g.iOff + in) runs_[r.first] = r.second;
    return true;
  }

  // ---------- el cuadro (CPU) ----------
  float *nodeRec(int s, uint32_t abs) { return reinterpret_cast<float *>(bN[s].p) + static_cast<size_t>(abs) * NDW; }
  float *postRec(int s, int slot) { return reinterpret_cast<float *>(bP[s].p) + static_cast<size_t>(slot) * PPW; }
  // (decimoctava prueba, paso de CPU) las cajas de las capas y de los tramos se escriben y se leen en memoria común: la de la
  // GPU no pasa por la caché y leerla cuesta caro. A la GPU van solo si el cuadro sale por el camino de siempre (viejo18)
  std::unique_ptr<float[]> dc18_;
  int dyn18_ = 0;
  bool sinNodos18_ = false;  // (este cuadro va con los vértices hechos en la CPU: los nodos no se mandaron)
  float *dynRec(int, int i) {
    if (!dc18_) dc18_.reset(new float[static_cast<size_t>(CAP_D) * DYW]());
    return dc18_.get() + static_cast<size_t>(i) * DYW;
  }
  void viejo18(int s) {
    if (sinNodos18_)
      for (PostGeo *g : vis) {
        if (g->inst) continue;
        const int nn = g->P->nodes();
        for (int k = 0; k < nn; k++) writeNode(s, g->nOff + k, g->ne + k * ST, 1);
        writePost0(s, *g);
      }
    if (dc18_ && dyn18_ > 0) std::memcpy(bD[s].p, dc18_.get(), static_cast<size_t>(std::min<int>(dyn18_, CAP_D)) * DYW * 4);
    std::memcpy(bDV[s].p, dv.data(), dv.size() * sizeof(vkc::DV));
  }
  void writePost0(int s, const PostGeo &g) {
    float post0[ST];
    std::memset(post0, 0, sizeof post0);
    std::memcpy(post0, g.P->post0, 6 * 4);
    std::memcpy(post0 + 6, g.P->post0, 6 * 4);
    post0[12] = post0[13] = post0[14] = 1;
    writeNode(s, g.nOff + static_cast<uint32_t>(g.P->nodes()), post0, 1);
  }
  void writeNode(int s, uint32_t abs, const float *ne, float vmul) {
    float *d = nodeRec(s, abs);
    std::memcpy(d, ne, ST * 4);
    d[17] = vmul;
    d[18] = d[19] = 0;
    // (vhue, segunda forma) la matriz de tono del cuerpo y de adentro, una vez por nodo y por cuadro en que cambia, con
    // la misma cuenta que hueMatCS de common.glsl (por filas)
    if (P_.hue == 2) {
      float *h = reinterpret_cast<float *>(bHue[s].p) + static_cast<size_t>(abs) * 24;
      for (int w = 0; w < 2; w++) {
        const float hh = ne[15 + w];
        const float hm = hh - 360.f * std::floor(hh / 360.f);
        if (hh == 0 || hm == 0) continue;
        const float ar = hm * 0.017453292519943295f;
        const float c = std::cos(ar), sn = std::sin(ar);
        const float m[9] = {0.213f + c * 0.787f - sn * 0.213f, 0.213f - c * 0.213f + sn * 0.143f, 0.213f - c * 0.213f - sn * 0.787f,
                            0.715f - c * 0.715f - sn * 0.715f, 0.715f + c * 0.285f + sn * 0.14f, 0.715f - c * 0.715f + sn * 0.715f,
                            0.072f - c * 0.072f + sn * 0.928f, 0.072f - c * 0.072f - sn * 0.283f, 0.072f + c * 0.928f + sn * 0.072f};
        // (mat3 de GLSL toma las columnas: la fila i es m[i], m[3 + i], m[6 + i])
        float *r = h + w * 12;
        for (int i = 0; i < 3; i++) { r[i * 4] = m[i]; r[i * 4 + 1] = m[3 + i]; r[i * 4 + 2] = m[6 + i]; r[i * 4 + 3] = 0; }
      }
    }
  }
  // el rect en pantalla (dp) de la caja de una operación, con el corrimiento del post (para la opacidad por vértice)
  // (split: también las cajas partidas en mosaicos, cuya página no está en SPR; las demás cuentas las dan por sin rect)
  bool opBounds(const PostGeo &g, int j, SkRect &r, bool split = false) {
    const Prog &P = *g.P;
    const double top = g.top;
    const std::vector<float> &O = P.ops;
    const int code = static_cast<int>(O[j]);
    const int n = static_cast<int>(O[j + 2]);
    const float *m = n >= 0 ? g.ne + n * ST : P.post0;
    double x0, y0, w, h;
    if (code == TRI) {
      const Obj &ob = P.objs[static_cast<int>(O[j + 1])];
      x0 = -ob.bw / 2; y0 = -ob.bh / 2; w = ob.bw; h = ob.bh;
    } else {
      const float *S = P.SPR.data() + static_cast<int>(O[j + 1]) * SS;
      if (!(split && splitOf(P, static_cast<int>(O[j + 1]))) && bpm()[static_cast<uint32_t>(S[0]) & 0xFFFF] == NONE) return false;
      if (code == QUAD_BOX) m += 6;
      x0 = S[2]; y0 = S[3]; w = S[4]; h = S[5];
    }
    double a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9;
    for (int c = 0; c < 4; c++) {
      const double x = x0 + (c == 1 || c == 2 ? w : 0), y = y0 + (c >= 2 ? h : 0);
      const double X = m[0] * x + m[2] * y + m[4], Y = m[1] * x + m[3] * y + m[5] + top;
      a0 = std::min(a0, X); a1 = std::max(a1, X); b0 = std::min(b0, Y); b1 = std::max(b1, Y);
    }
    r = SkRect::MakeLTRB(static_cast<float>(a0 - 1), static_cast<float>(b0 - 1), static_cast<float>(a1 + 1), static_cast<float>(b1 + 1));
    return true;
  }
  bool vertexOK(const PostGeo &g, const LayerI &L) {
    const Prog &P = *g.P;
    if (!L.group) return false;
    const std::vector<float> &O = P.ops;
    std::vector<SkRect> rs;
    for (int j = L.o + OPS; j < L.e; j += OPS) {
      const int code = static_cast<int>(O[j]);
      if (code == LAYER || code == LAYER_PLAIN || code == MASK || code == LOW_BEGIN) return false;
      if (code != QUAD && code != QUAD_BOX && code != TRI) continue;
      SkRect r;
      if (!opBounds(g, j, r)) continue;
      if (rs.size() >= 64) return false;
      for (const auto &q : rs)
        if (q.intersects(r)) return false;
      rs.push_back(r);
    }
    return true;
  }
  // (w0, w1: de dónde a dónde de la pantalla, en dp; con vlhalf, además la franja por la que entra lo que se desliza)
  SkIRect layerDev(const PostGeo &g, const LayerI &L) { return layerDev(g, L, 0, Engine::get().vh); }
  SkIRect layerDev(const PostGeo &g, const LayerI &L, double w0, double w1) {
    const Prog &P = *g.P;
    const double top = g.top;
    Engine &E = Engine::get();
    double x0 = 0, x1 = E.vw, y0 = std::max(w0, top - P.ovTop), y1 = std::min(w1, top + P.H + P.ovBottom);
    if (L.objP1 > 0 && L.node >= 0) {
      const Obj &ob = P.objs[L.objP1 - 1];
      const float *m = g.ne + L.node * ST;
      double a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9;
      const SkPoint q[4] = {{ob.r.fLeft, ob.r.fTop}, {ob.r.fRight, ob.r.fTop}, {ob.r.fRight, ob.r.fBottom}, {ob.r.fLeft, ob.r.fBottom}};
      for (auto &p : q) {
        const double X = m[0] * p.fX + m[2] * p.fY + m[4], Y = m[1] * p.fX + m[3] * p.fY + m[5] + top;
        a0 = std::min(a0, X); a1 = std::max(a1, X); b0 = std::min(b0, Y); b1 = std::max(b1, Y);
      }
      x0 = std::max(x0, std::floor(a0)); x1 = std::min(x1, std::ceil(a1));
      y0 = std::max(y0, std::floor(b0)); y1 = std::min(y1, std::ceil(b1));
    }
    const double d = g.dpr;
    SkIRect r = SkIRect::MakeLTRB(static_cast<int>(std::floor(x0 * d)), static_cast<int>(std::floor(y0 * d)), static_cast<int>(std::ceil(x1 * d)), static_cast<int>(std::ceil(y1 * d)));
    if (!r.intersect(SkIRect::MakeLTRB(0, static_cast<int>(std::floor(w0 * d)), static_cast<int>(std::ceil(E.vw * d)) + 1, static_cast<int>(std::ceil(w1 * d)) + 1))) return SkIRect::MakeEmpty();
    return r;
  }

  // ---------- (decimotercera prueba) capas más baratas: el rectángulo justo (vlfit) y cada dos cuadros (vlhalf) ----------
  struct PreL {
    PostGeo *g;
    int k, pd;
    int x = 0, y = 0, pg = -1;  // (el lugar que le toca: pack)
    int w = 0, h = 0;
  };
  struct Pg { int par, x, y, rowH, id; };
  // Cuando hay que pintar todo (el primer cuadro), las de los dos turnos van también a páginas distintas: las de un turno
  // se copian en el cuadro siguiente y las del otro se vuelven a pintar. mixed_: no entraron separadas, y el cuadro que
  // viene se pinta todo de nuevo.
  // vlhalf: hno_ cuenta los cuadros armados; lo que se pinta en uno va a las páginas de su paridad y así lo pintado en el anterior queda intacto mientras se pinta esto. El turno de una capa es el del
  // último cuadro en que se pintó: pintarla fuera de turno la pasa al otro
  bool halfOn_ = false, halfWas_ = false, mixed_ = false;
  int movFuerza_ = -1;  // (vlmov, en la verificación: 0 apagada, 1 encendida)
  uint64_t hno_ = 1;
  double yPrev_ = 0, winT_ = 0, winB_ = 0;
  int halfCap_ = 0;  // (las páginas que usarían las capas como hoy: el máximo hasta ahora; vlhalf no usa más)
  struct Tree { PostGeo *g; int root; bool keep; bool was; double area; int turn; };
  std::vector<Tree> trees_;
  void resetHalf() {
    for (auto &kv : geos)
      for (HL &h : kv.second.hl) h = HL();
    halfWas_ = false;
    mixed_ = false;
    hno_ += 4;
  }
  void startHalf(double y, bool snap) {
    Engine &E = Engine::get();
    // (vlmov: solo al deslizar rápido, SpikeDesliza.h; movFuerza_, en la verificación)
    const bool mov = E.cfg.vlmov && (movFuerza_ >= 0 ? movFuerza_ != 0 : des_.rapido);
    // (las páginas que va a usar encendida, desde antes: agrandar la textura en medio de un lanzamiento sería un tirón)
    if (E.cfg.vlmov && E.cfg.hz >= 110 && layCap > 0) ensureLayers(4);
    const bool on = (E.cfg.vlhalf || mov) && !E.cfg.vtile && itemPath() && (E.cfg.hz >= (x18(X_HALF90) ? 85 : 110) || snap);
    if (!on && halfWas_) resetHalf();
    halfOn_ = on;
    winT_ = 0;
    winB_ = E.vh;
    trees_.clear();
    const double yAntes = yPrev_;
    yPrev_ = y;
    if (!on) return;
    hno_++;
    // (la franja del lado por el que entra lo que se desliza: lo de un cuadro y media vez más)
    // (con vlmov se enciende en movimiento: el primer cuadro también la necesita. Un salto de más de una pantalla no cuenta)
    const double dy = halfWas_ || (E.cfg.vlmov && std::fabs(y - yAntes) < E.vh) ? (y - yAntes) * E.dpr : 0;
    const double ext = std::min(static_cast<double>(VLP_H), std::ceil(std::fabs(dy) * 1.5));
    if (dy > 0) winB_ = E.vh + ext / E.dpr;
    if (dy < 0) winT_ = -ext / E.dpr;
    halfWas_ = true;
  }
  // lo que atenúa el post a lo de adentro de una capa (el desvanecido y, en Alrededor, el avance del Fondo)
  double layFade(const PostGeo &g, int k) const {
    const LayerI &L = g.lays[k];
    auto lo = std::lower_bound(g.ops.begin(), g.ops.end(), L.in0, [](const OpI &o, uint32_t v) { return o.i0 < v; });
    const bool aw = lo != g.ops.end() && lo->i0 < L.in1 && (lo->fl & F_AW);
    return g.focus * (aw ? g.aw : 1.0);
  }
  // las cajas del atlas que usa una capa (lo de adentro y sus máscaras), para saber si cambió alguna
  uint64_t layHash(PostGeo &g, int k) {
    Prog &P = *g.P;
    const LayerI &L = g.lays[k];
    uint64_t h = 1469598103934665603ull;
    auto mix = [&](uint64_t v) { h = (h ^ v) * 1099511628211ull; };
    auto box = [&](int q) {
      if (q < 0 || (q + 1) * SS > static_cast<int>(P.SPR.size())) return;
      const float *S = P.SPR.data() + q * SS;
      for (int i = 0; i < SS; i++) { uint32_t u; std::memcpy(&u, S + i, 4); mix(u); }
      mix(bpm()[static_cast<uint32_t>(S[0]) & 0xFFFF]);
      if (q < static_cast<int>(P.BX.size())) mix(static_cast<uint64_t>(reinterpret_cast<uintptr_t>(P.BX[q].get())));
    };
    auto [a, b] = opsIn(g, L.in0, L.in1 - L.in0);
    for (size_t q = a; q < b; q++) {
      const OpI &o = g.ops[q];
      if (o.kind <= K_K) box(o.spr);
      for (int c = 0; c < static_cast<int>((o.fl >> 6) & 3u); c++) box(o.cl[2 * c + 1]);
    }
    return h;
  }
  // el rect (px de la pantalla, sin recortar) que rodea lo que se pinta en una capa: cada caja ya transformada, recortada por
  // las de sus contenedores, más 1 px por lado. Las capas de adentro ya tienen el suyo (g.fbox)
  double lc18_ = 0;  // (X_PAREJO) lo que cuesta pintar lo de adentro de la última que se miró, en µs, sin recortar a la pantalla
  SkIRect layContent(PostGeo &g, int k) {
    Prog &P = *g.P;
    const LayerI &L = g.lays[k];
    double x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    Quad4 cq[3];
    double ax[16], ay[16], bx[16], by[16];
    lc18_ = 0;
    double rx0 = 1e9, ry0 = 1e9, rx1 = -1e9, ry1 = -1e9;  // (X_SOLAPE: todo menos la primera)
    solA_ = lcB_ = 0;
    auto [a, b] = opsIn(g, L.in0, L.in1 - L.in0);
    for (size_t q = a; q < b; q++) {
      const OpI &o = g.ops[q];
      if (o.i1 <= o.i0) continue;
      Quad4 u;
      if (o.kind == K_LAY) {
        if (g.res[o.sub] == R_VERT) continue;
        const uint32_t e = g.lays[o.sub].in1;
        if (g.res[o.sub] == R_PRE && !g.fbox[o.sub].isEmpty()) {
          const SkIRect &f = g.fbox[o.sub];
          x0 = std::min<double>(x0, f.fLeft); y0 = std::min<double>(y0, f.fTop); x1 = std::max<double>(x1, f.fRight); y1 = std::max<double>(y1, f.fBottom);
          rx0 = std::min<double>(rx0, f.fLeft); ry0 = std::min<double>(ry0, f.fTop); rx1 = std::max<double>(rx1, f.fRight); ry1 = std::max<double>(ry1, f.fBottom);
        }
        while (q + 1 < b && g.ops[q + 1].i0 < e) q++;
        continue;
      }
      if (o.kind == K_LOW) {
        // (un tramo: el rect que rodea sus cajas, en dp enteros, como al armarlo)
        const LowI &W = g.lows[o.sub];
        double a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9;
        for (int j = W.o + OPS; j < W.e; j += OPS) {
          const int code = static_cast<int>(P.ops[j]);
          if (code != QUAD && code != QUAD_BOX && code != TRI) continue;
          SkRect r;
          if (!opBounds(g, j, r)) continue;
          a0 = std::min(a0, static_cast<double>(r.fLeft)); b0 = std::min(b0, static_cast<double>(r.fTop));
          a1 = std::max(a1, static_cast<double>(r.fRight)); b1 = std::max(b1, static_cast<double>(r.fBottom));
        }
        while (q + 1 < b && g.ops[q + 1].i0 < W.in1) q++;
        if (a1 <= a0) continue;
        a0 = std::floor(a0); b0 = std::floor(b0) - g.top; a1 = std::ceil(a1); b1 = std::ceil(b1) - g.top;
        const double X[4] = {a0, a1, a1, a0}, Y[4] = {b0, b0, b1, b1};
        for (int c = 0; c < 4; c++) { u.x[c] = X[c]; u.y[c] = Y[c]; }
      } else if (o.kind == K_FAN) {
        const Obj &ob = P.objs[o.spr];
        const float *m = o.node >= 0 ? g.ne + o.node * ST : P.post0;
        const double sdet = std::sqrt(std::fabs(static_cast<double>(m[0]) * m[3] - static_cast<double>(m[1]) * m[2]));
        const double f = 1 / (g.dpr * (sdet > 0 ? sdet : 1));
        u = quadOf(m, -ob.bw / 2 - f, -ob.bh / 2 - f, ob.bw / 2 + f, ob.bh / 2 + f);
      } else {
        if (o.spr < 0) continue;
        const float *S = P.SPR.data() + o.spr * SS;
        if (bpm()[static_cast<uint32_t>(S[0]) & 0xFFFF] == NONE) continue;
        const float *m = (o.node >= 0 ? g.ne + o.node * ST : P.post0) + (o.kind == K_K && o.node >= 0 ? 6 : 0);
        u = quadOf(m, S[2], S[3], S[2] + S[4], S[3] + S[5]);
      }
      // (recortado por cada contenedor: un polígono convexo contra otro)
      int n = 4;
      for (int c = 0; c < 4; c++) { ax[c] = u.x[c]; ay[c] = u.y[c]; }
      const int nq = contQ(g, o, cq);
      for (int c = 0; c < nq && n; c++) {
        const Quad4 &C = cq[c];
        double area = 0;
        for (int e = 0; e < 4; e++) area += C.x[e] * C.y[(e + 1) & 3] - C.x[(e + 1) & 3] * C.y[e];
        const double sg = area < 0 ? -1 : 1;
        for (int e = 0; e < 4 && n; e++) {
          const double ex = C.x[(e + 1) & 3] - C.x[e], ey = C.y[(e + 1) & 3] - C.y[e];
          int m = 0;
          for (int i = 0; i < n; i++) {
            const int j = (i + 1) % n;
            const double v0 = sg * (ex * (ay[i] - C.y[e]) - ey * (ax[i] - C.x[e])), v1 = sg * (ex * (ay[j] - C.y[e]) - ey * (ax[j] - C.x[e]));
            if (v0 >= 0 && m < 16) { bx[m] = ax[i]; by[m++] = ay[i]; }
            if ((v0 >= 0) != (v1 >= 0) && m < 16) { const double t = v0 / (v0 - v1); bx[m] = ax[i] + (ax[j] - ax[i]) * t; by[m++] = ay[i] + (ay[j] - ay[i]) * t; }
          }
          n = m;
          for (int i = 0; i < n; i++) { ax[i] = bx[i]; ay[i] = by[i]; }
        }
      }
      if (x18(X_PAREJO) && n >= 3) {
        // (los precios por Mpx, medidos en el banco: una cobertura 0,48 ms, un color 0,57 y una máscara, 0,14 más)
        double s2 = 0;
        for (int i = 0; i < n; i++) { const int j = i + 1 < n ? i + 1 : 0; s2 += ax[i] * ay[j] - ax[j] * ay[i]; }
        const bool cub = o.kind == K_FAN || (o.kind <= K_K && P.SPR[static_cast<size_t>(o.spr) * SS + 1] != 0);
        lc18_ += std::fabs(s2) / 2 * g.dpr * g.dpr * 1e-3 * (o.kind == K_LOW ? 0.21 : (cub ? 0.48 : 0.57) + 0.14 * static_cast<double>((o.fl >> 6) & 3u));
      }
      double qx0 = 1e9, qy0 = 1e9, qx1 = -1e9, qy1 = -1e9;
      for (int i = 0; i < n; i++) {
        const double X = ax[i] * g.dpr, Y = (ay[i] + g.top) * g.dpr;
        qx0 = std::min(qx0, X); qx1 = std::max(qx1, X); qy0 = std::min(qy0, Y); qy1 = std::max(qy1, Y);
      }
      x0 = std::min(x0, qx0); x1 = std::max(x1, qx1); y0 = std::min(y0, qy0); y1 = std::max(y1, qy1);
      if (q == a) {
        solB_[0] = qx0; solB_[1] = qy0; solB_[2] = qx1; solB_[3] = qy1;
        for (int i = 0; i < n; i++) { const int j = i + 1 < n ? i + 1 : 0; solA_ += ax[i] * ay[j] - ax[j] * ay[i]; }
        solA_ = std::fabs(solA_) / 2 * g.dpr * g.dpr;
        lcB_ = lc18_;
      } else {
        rx0 = std::min(rx0, qx0); rx1 = std::max(rx1, qx1); ry0 = std::min(ry0, qy0); ry1 = std::max(ry1, qy1);
      }
    }
    solR_[0] = rx0; solR_[1] = ry0; solR_[2] = rx1; solR_[3] = ry1;
    if (x1 <= x0 || y1 <= y0) return SkIRect::MakeEmpty();
    auto I = [](double v) { return static_cast<int>(std::max(-1e8, std::min(1e8, v))); };
    return SkIRect::MakeLTRB(I(std::floor(x0)) - 1, I(std::floor(y0)) - 1, I(std::ceil(x1)) + 1, I(std::ceil(y1)) + 1);
  }
  int rootOf(const PostGeo &g, int k) const {
    while (g.lays[k].parent >= 0 && g.res[g.lays[k].parent] == R_PRE) k = g.lays[k].parent;
    return k;
  }
  // el rect de cada capa de un árbol que se pinta en este cuadro (de la más honda a la de afuera); devuelve los px
  std::vector<int> ks18_;
  std::vector<PreL> now18_;
  std::vector<int> ids18_;
  std::vector<Pg> pp18_;
  double fitTree(PostGeo &g, int root) {
    Engine &E = Engine::get();
    std::vector<int> &ks = ks18_;
    ks.clear();
    for (size_t k = 0; k < g.lays.size(); k++)
      if (g.res[k] == R_PRE && rootOf(g, static_cast<int>(k)) == root) ks.push_back(static_cast<int>(k));
    std::sort(ks.begin(), ks.end(), [&](int a, int b) { return g.lays[a].depth > g.lays[b].depth; });
    const SkIRect win = SkIRect::MakeLTRB(0, static_cast<int>(std::floor(g.wT * g.dpr)), static_cast<int>(std::ceil(E.vw * g.dpr)) + 1, static_cast<int>(std::ceil(g.wB * g.dpr)) + 1);
    double px = 0;
    const bool par = x18(X_PAREJO) && E.cfg.vlfit;
    for (int k : ks) {
      SkIRect box = layerDev(g, g.lays[k], -1e5, 1e5);
      // (la ventana de la pantalla en dp, igual que hoy)
      const SkIRect w = layerDev(g, g.lays[k], g.wT, g.wB);
      SkIRect d = SkIRect::MakeEmpty();
      auto pone = [&](const SkIRect *c) {
        SkIRect x = box;
        if (c && (c->isEmpty() || !x.intersect(*c))) x = SkIRect::MakeEmpty();
        d = x;
        if (d.isEmpty() || !d.intersect(win)) d = SkIRect::MakeEmpty();
        if (d.isEmpty() || !d.intersect(w)) d = SkIRect::MakeEmpty();
        return x;
      };
      g.sol[k] = 0;
      if (E.cfg.vlfit) {
        const SkIRect c = layContent(g, k);
        SkIRect r;
        // (X_SOLAPE: solo las de afuera, que se copian a la pasada principal)
        if (k == root && solapa18(g, k, win, r)) {
          const SkIRect x = pone(&r);
          if (d.isEmpty()) {
            g.sol[k] = 2;
            box = x;
          } else {
            g.sol[k] = 1;
            const double en = std::max(0.0, std::min(solB_[2], solR_[2]) - std::max(solB_[0], solR_[0])) * std::max(0.0, std::min(solB_[3], solR_[3]) - std::max(solB_[1], solR_[1]));
            lc18_ += lcB_ * (std::min(1.0, en / ((solB_[2] - solB_[0]) * (solB_[3] - solB_[1]))) - 1);
            box = x;
          }
        }
        if (!g.sol[k]) box = pone(&c);
      } else {
        box = pone(nullptr);
      }
      g.fbox[k] = box;
      g.dev[k] = d;
      if (par) {
        // (de lo que cae afuera de la pantalla, en proporción; y 20 µs por la capa en sí)
        const double at = static_cast<double>(box.width()) * box.height();
        g.costo[k] = d.isEmpty() || at <= 0 ? 0 : lc18_ * (static_cast<double>(d.width()) * d.height() / at) + 20;
        px += g.costo[k];
        continue;
      }
      px += static_cast<double>(d.width()) * d.height();
    }
    return px;
  }
  // si una capa se puede copiar de lo pintado en el cuadro anterior
  bool canKeep(PostGeo &g, int k) {
    Engine &E = Engine::get();
    HL &h = g.hl[k];
    if (mixed_ || h.paint != hno_ - 1 || h.seen != hno_ - 1 || h.turn == static_cast<int>(hno_ & 1)) return false;
    const double f = layFade(g, k);
    if (h.fa < 0.05 || f / h.fa > 1.5) return false;
    const int sh = static_cast<int>(std::lround((g.top - h.top) * E.dpr));
    if (!coverOK(h, sh)) return false;
    if (h.ver != g.P->geomVer) {
      if (layHash(g, k) != h.hash) return false;
      h.ver = g.P->geomVer;
    }
    return true;
  }
  // si lo pintado, corrido sh px, cubre todo lo de adentro que cae en la pantalla
  bool coverOK(const HL &h, int sh) const {
    Engine &E = Engine::get();
    SkIRect need = h.box;
    if (need.isEmpty()) return true;
    need.offset(0, sh);
    if (!need.intersect(SkIRect::MakeWH(static_cast<int>(std::ceil(E.vw * E.dpr)), static_cast<int>(std::ceil(E.vh * E.dpr))))) return true;
    SkIRect have = h.dev;
    have.offset(0, sh);
    return !have.isEmpty() && have.contains(need);
  }
  // qué capas se pintan en este cuadro y con qué rect; las que se copian quedan con lo del cuadro anterior
  void planLays(std::vector<PreL> &pre) {
    trees_.clear();
    solOn_ = x18(X_SOLAPE) && sinNodos18_ && fno >= solNo18_ && P_.minimos(P_.juego);
    // (para la verificación en movimiento, vkDbg 2^27: el turno de cada capa sale de su número y no de su área, así dos versiones
    // pintan las mismas en cada cuadro)
    turnoFijo18_ = halfOn_ && (Engine::get().cfg.vkDbg & (1 << 27)) != 0;
    double aP = 0, aK = 0;
    for (PostGeo *gp : vis) {
      PostGeo &g = *gp;
      for (size_t k = 0; k < g.lays.size(); k++) {
        if (g.res[k] != R_PRE || rootOf(g, static_cast<int>(k)) != static_cast<int>(k)) continue;
        Tree T{&g, static_cast<int>(k), false, false, 0, static_cast<int>(hno_ & 1)};
        // (vritmo: lo de una renovación se pinta y se copia en el mismo cuadro: no se guarda y va con lo que el cuadro que
        // viene se pinta de nuevo)
        if (g.inst && halfOn_) T.turn = 1 - T.turn;
        else if (turnoFijo18_) T.turn = (T.root + g.P->i) & 1;
        if (halfOn_ && !g.inst) {
          T.keep = true;
          for (size_t q = 0; q < g.lays.size(); q++)
            if (g.res[q] == R_PRE && rootOf(g, static_cast<int>(q)) == T.root) {
              if (g.hl[q].paint == hno_ - 1 && g.hl[q].turn != static_cast<int>(hno_ & 1)) T.was = true;
              if (T.keep && !canKeep(g, static_cast<int>(q))) T.keep = false;
              T.area += x18(X_PAREJO) ? g.hl[q].costo : static_cast<double>(g.hl[q].dev.width()) * g.hl[q].dev.height();
            }
        }
        if (T.keep) aK += T.area;
        else { T.area = fitTree(g, T.root); if (!g.inst) aP += T.area; if (T.was) fc_.n9[N13_OOT] += 1; }
        trees_.push_back(T);
      }
    }
    // (los dos turnos parejos por área: las que hagan falta se pintan una vez fuera de turno y quedan en este)
    while (halfOn_ && !turnoFijo18_ && aK > 0 && aK - aP > 0.1 * (aK + aP)) {
      int best = -1;
      for (size_t i = 0; i < trees_.size(); i++) {
        const Tree &T = trees_[i];
        if (!T.keep || T.area <= 0 || T.area > 0.5 * (aK - aP)) continue;
        if (best < 0 || T.area > trees_[best].area) best = static_cast<int>(i);
      }
      if (best < 0) break;
      Tree &T = trees_[best];
      aK -= T.area;
      T.keep = false;
      T.area = fitTree(*T.g, T.root);
      aP += T.area;
      fc_.n9[N13_OOT] += 1;
      fc_.n9[N13_REBAL] += 1;
    }
    splitTurns(aP, aK);
    collect(pre);
  }
  // lo que se pinta en este cuadro queda en su turno; si es bastante más que lo que se copia, una parte pasa al otro (se
  // pinta también en el cuadro que viene, una sola vez)
  bool turnoFijo18_ = false;
  void splitTurns(double aP, double aK) {
    if (!halfOn_ || turnoFijo18_) return;
    const int me = static_cast<int>(hno_ & 1);
    for (;;) {
      if (aP - aK <= 0.1 * (aP + aK)) return;
      int best = -1;
      for (size_t i = 0; i < trees_.size(); i++) {
        const Tree &T = trees_[i];
        if (T.keep || T.g->inst || T.turn != me || T.area <= 0 || T.area > 0.5 * (aP - aK)) continue;
        if (best < 0 || T.area > trees_[best].area) best = static_cast<int>(i);
      }
      if (best < 0) return;
      trees_[best].turn = 1 - me;
      aP -= trees_[best].area;
      aK += trees_[best].area;
      fc_.n9[N13_REBAL] += 1;
    }
  }
  int turnOf(const PreL &L) const {
    const int root = rootOf(*L.g, L.k);
    for (const Tree &T : trees_) if (T.g == L.g && T.root == root) return T.turn;
    return static_cast<int>(hno_ & 1);
  }
  // las que se pintan, cada turno en sus páginas (primero las que se van a copiar en el cuadro que viene)
  // (las listas de cada cuadro, guardadas: no piden memoria de nuevo)
  std::vector<PreL> ptA18_, ptB18_, pre18_;
  std::vector<int> ptI18_, ksL18_, ordL18_, idL18_, idA18_;
  std::vector<Pg> pgs18_;
  bool packTurns(std::vector<PreL> &pre, const std::vector<int> &ids0, int maxPg, std::vector<Pg> &pages) {
    const int me = static_cast<int>(hno_ & 1);
    std::vector<PreL> &A = ptA18_, &B = ptB18_;
    std::vector<int> &ids = ptI18_;
    A.clear(); B.clear();
    ids.assign(ids0.begin(), ids0.end());
    for (const PreL &L : pre) (turnOf(L) == me ? A : B).push_back(L);
    bool ok = pack(A, ids, maxPg, pages, true);
    const int na = static_cast<int>(pages.size());
    ids.erase(ids.begin(), ids.begin() + std::min<size_t>(ids.size(), pages.size()));
    ok = pack(B, ids, std::max(0, maxPg - na), pages, true) && ok;
    pre.assign(A.begin(), A.end());
    pre.insert(pre.end(), B.begin(), B.end());
    return ok;
  }
  void collect(std::vector<PreL> &pre) {
    Engine &E = Engine::get();
    pre.clear();
    for (const Tree &T : trees_) {
      PostGeo &g = *T.g;
      std::vector<int> &ks = ksL18_;
      ks.clear();
      for (size_t k = 0; k < g.lays.size(); k++)
        if (g.res[k] == R_PRE && rootOf(g, static_cast<int>(k)) == T.root) ks.push_back(static_cast<int>(k));
      for (int k : ks) {
        g.kept[k] = T.keep ? 1 : 0;
        if (T.keep) {
          const HL &h = g.hl[k];
          SkIRect d = h.dev;
          if (!d.isEmpty()) d.offset(0, static_cast<int>(std::lround((g.top - h.top) * E.dpr)));
          g.dev[k] = d;
          g.fbox[k] = d;
          g.sol[k] = h.sol == 2 ? 3 : h.sol;
          g.px[k] = h.px; g.py[k] = h.py; g.pg[k] = h.pg;
        } else if (!g.dev[k].isEmpty()) {
          pre.push_back({&g, k, g.lays[k].depth});
        }
      }
    }
  }
  // un lugar para cada capa de la lista en páginas nuevas (con los números de ids), por filas, de la más alta a la más baja.
  // Devuelve si entraron todas (las que no, con pg -1)
  bool pack(std::vector<PreL> &pre, const std::vector<int> &ids, int maxPg, std::vector<Pg> &pages, bool real) {
    Engine &E = Engine::get();
    const int PW = (E.cfg.vkDbg & 4096) ? 2048 : VLP_W, PH = (E.cfg.vkDbg & 4096) ? 2048 : VLP_H;
    // (diagnóstico: 131072, todo corrido de lugar en la página: el control de vlfit, cuánto cambia solo por el redondeo)
    const int OX = (E.cfg.vkDbg & 131072) ? 37 : 0, OY = OX ? 53 : 0;
    if (real) for (PreL &L : pre) { L.w = L.g->dev[L.k].width(); L.h = L.g->dev[L.k].height(); }
    std::vector<int> &ord = ordL18_;
    ord.resize(pre.size());
    for (size_t k = 0; k < ord.size(); k++) ord[k] = static_cast<int>(k);
    std::sort(ord.begin(), ord.end(), [&](int a, int b) { return pre[a].h > pre[b].h; });
    const size_t p0 = pages.size();
    bool all = true;
    for (int q : ord) {
      PreL &L = pre[q];
      L.pg = -1;
      const int par = L.pd & 1, w = L.w, h = L.h;
      int at = -1;
      for (size_t i = p0; i < pages.size() && at < 0 && w <= PW && h <= PH; i++) {
        if (pages[i].par != par) continue;
        int x = pages[i].x, y = pages[i].y, rh = pages[i].rowH;
        if (x + w > PW) { x = OX; y += rh + 2; rh = 0; }
        if (x + w > PW) continue;
        if (y + h > PH) continue;
        at = static_cast<int>(i); L.x = x; L.y = y;
        pages[i].y = y; pages[i].rowH = rh;
      }
      if (at < 0 && w + OX <= PW && h + OY <= PH && static_cast<int>(pages.size() - p0) < std::min(maxPg, static_cast<int>(ids.size()))) {
        L.x = OX;
        L.y = OY;
        pages.push_back({par, OX, OY, 0, ids[pages.size() - p0]});
        at = static_cast<int>(pages.size()) - 1;
      }
      if (at < 0) { all = false; continue; }
      pages[at].x = L.x + w + 2;
      pages[at].rowH = std::max(pages[at].rowH, h);
      L.pg = pages[at].id;
    }
    return all;
  }
  // (vlhalf) el lugar de lo que se pinta en este cuadro: en páginas que no tengan nada del anterior que se copie, sin usar
  // más que las de hoy. Si no entra, se pinta todo (y el cuadro que viene, también)
  void placeHalf(std::vector<PreL> &pre, std::vector<Pg> &pages, int maxPg) {
    {
      // cuántas páginas serían como hoy: todas, con el rect de hoy
      std::vector<PreL> &now = now18_;
      now.clear();
      for (const Tree &T : trees_)
        for (size_t k = 0; k < T.g->lays.size(); k++)
          if (T.g->res[k] == R_PRE && rootOf(*T.g, static_cast<int>(k)) == T.root) {
            const SkIRect d = layerDev(*T.g, T.g->lays[k]);
            if (d.isEmpty()) continue;
            PreL L{T.g, static_cast<int>(k), T.g->lays[k].depth};
            L.w = d.width(); L.h = d.height();
            now.push_back(L);
          }
      std::vector<int> &ids = ids18_;
      ids.clear();
      for (int k = 0; k < maxPg; k++) ids.push_back(k);
      std::vector<Pg> &pp = pp18_;
      pp.clear();
      pack(now, ids, maxPg, pp, false);
      // (al menos 4, las que usa hoy Toda extrema: con 1 o 2 los dos turnos no entran separados en ninguna feed liviana)
      halfCap_ = std::max({halfCap_, 4, static_cast<int>(pp.size())});
      // (en la verificación, sin ese límite: si no, una versión puede tener que pintar todo en un cuadro en el que la otra no)
      if (turnoFijo18_) halfCap_ = maxPg;
    }
    bool used[NPAGE] = {};
    int nk = 0;
    for (const Tree &T : trees_) {
      if (!T.keep) continue;
      for (size_t k = 0; k < T.g->lays.size(); k++)
        if (T.g->kept[k] && !T.g->dev[k].isEmpty() && !used[T.g->pg[k]]) { used[T.g->pg[k]] = true; nk++; }
    }
    std::vector<int> &ids = idL18_, &all = idA18_;
    ids.clear(); all.clear();
    for (int k = 0; k < maxPg; k++) {
      all.push_back(k);
      if (!used[k]) ids.push_back(k);
    }
    const int cap = std::min(halfCap_, maxPg);
    mixed_ = false;
    bool ok = packTurns(pre, ids, std::max(0, cap - nk), pages);
    int top = 0;
    for (const Pg &p : pages) top = std::max(top, p.id + 1);
    // (agrandar la textura borra lo pintado)
    if (ok && (nk == 0 || top <= layCap)) return;
    fc_.n9[N13_HALFALL] += 1;
    if (nk) {
      double aP = 0;
      for (Tree &T : trees_) {
        if (T.keep) { T.keep = false; T.area = fitTree(*T.g, T.root); fc_.n9[N13_OOT] += 1; }
        if (T.g->inst) continue;
        T.turn = static_cast<int>(hno_ & 1);
        aP += T.area;
      }
      splitTurns(aP, 0);
      collect(pre);
      pages.clear();
      if (packTurns(pre, all, cap, pages)) return;
    }
    // no entran separadas: todas juntas, como hoy, y en el cuadro que viene se pinta todo de nuevo
    mixed_ = true;
    pages.clear();
    pack(pre, all, maxPg, pages, true);
  }
  // (vlhalf) lo que queda anotado de cada capa; las que no tienen nada adentro se saltan
  void commitHalf(const std::vector<PreL> &pre) {
    Engine &E = Engine::get();
    if (!trees_.empty()) {
      const double scr = std::ceil(E.vw * E.dpr) * std::ceil(E.vh * E.dpr);
      for (const Tree &T : trees_) {
        PostGeo &g = *T.g;
        std::vector<int> &ks = ksL18_;
        ks.clear();
        for (size_t k = 0; k < g.lays.size(); k++)
          if (rootOf(g, static_cast<int>(k)) == T.root && (g.res[k] == R_PRE)) ks.push_back(static_cast<int>(k));
        for (int k : ks) {
          if (halfOn_ && !g.inst) {
            HL &h = g.hl[k];
            h.seen = hno_;
            if (T.keep) {
              const double sh = (g.top - h.top) * E.dpr;
              if (!coverOK(h, static_cast<int>(std::lround(sh)))) fc_.n9[N13_HBAD] += 1;
              if (!g.dev[k].isEmpty()) {
                fc_.n9[N13_LKEEP] += 1;
                fc_.n9[N13_RESV] += static_cast<double>(g.dev[k].width()) * g.dev[k].height() / scr;
              }
            } else {
              h.paint = hno_;
              h.turn = T.turn;
              h.dev = g.dev[k];
              h.box = g.fbox[k];
              h.costo = g.costo[k];
              h.px = g.px[k]; h.py = g.py[k]; h.pg = g.pg[k];
              h.top = g.top;
              h.fa = layFade(g, k);
              anota18(g, k, h);
              if (h.ver != g.P->geomVer || !h.hash) { h.hash = layHash(g, k); h.ver = g.P->geomVer; }
              h.hasCells = false;
              h.cells.clear();
              h.hasPol = false;
            }
          }
        }
        for (int k : ks)
          if (g.dev[k].isEmpty()) { g.res[k] = R_SKIP; g.kept[k] = 0; }
      }
    }
    (void)pre;
  }
  void noteLays(const std::vector<Pg> &pages) {
    Engine &E = Engine::get();
    const double scr = std::ceil(E.vw * E.dpr) * std::ceil(E.vh * E.dpr);
    bool used[NPAGE] = {};
    for (const Pg &p : pages) used[p.id] = true;
    for (PostGeo *g : vis)
      for (size_t k = 0; k < g->lays.size(); k++) {
        if (g->res[k] != R_PRE) continue;
        used[g->pg[k]] = true;
        if (g->kept[k]) continue;
        const double a = static_cast<double>(g->dev[k].width()) * g->dev[k].height() / scr;
        fc_.n9[N13_LPAINT] += 1;
        fc_.n9[N13_PAINT] += a;
        fc_.n9[N13_RESV] += a;
      }
    for (bool u : used) if (u) fc_.n9[N13_USEDPG] += 1;
  }
  // (verificación de vlhalf, paso 0) después de la captura: 6 cuadros seguidos a 120 Hz con el scroll moviéndose, y en cada
  // uno lo que se copia tiene que ser exactamente lo que se pintó en el anterior (los mismos píxeles en su página), corrido
  // un número entero de píxeles y cubriendo todo lo que se ve. Devuelve el resumen (JSON)
  std::string halfCheck(Target &T, int s) {
    Engine &E = Engine::get();
    vkc::Buf rb = D.buffer(static_cast<VkDeviceSize>(VLP_W) * VLP_H * 4, VK_BUFFER_USAGE_TRANSFER_DST_BIT);
    std::map<std::pair<int, int>, uint64_t> was;
    long painted = 0, kept = 0, oot = 0, diff = 0, bad = 0, sub = 0, all = 0, steps = 0;
    auto sums = [&](bool check) {
      std::map<int, std::vector<std::pair<PostGeo *, int>>> by;
      for (PostGeo *g : vis)
        for (size_t k = 0; k < g->lays.size(); k++)
          if (g->res[k] == R_PRE && !g->dev[k].isEmpty()) by[g->pg[k]].push_back({g, static_cast<int>(k)});
      std::map<std::pair<int, int>, uint64_t> now;
      for (auto &kv : by) {
        oneShot([&](VkCommandBuffer cb) {
          const uint32_t l = static_cast<uint32_t>(kv.first);
          vkc::barrier(cb, layerArr.i, VK_IMAGE_ASPECT_COLOR_BIT, l, 1, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                       VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
          VkBufferImageCopy bc{};
          bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, l, 1};
          bc.imageExtent = {static_cast<uint32_t>(VLP_W), static_cast<uint32_t>(VLP_H), 1};
          vkCmdCopyImageToBuffer(cb, layerArr.i, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, rb.b, 1, &bc);
          vkc::barrier(cb, layerArr.i, VK_IMAGE_ASPECT_COLOR_BIT, l, 1, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
                       VK_ACCESS_TRANSFER_READ_BIT, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
        });
        const uint32_t *px = reinterpret_cast<const uint32_t *>(rb.p);
        for (auto &gk : kv.second) {
          PostGeo &g = *gk.first;
          const int k = gk.second;
          uint64_t h = 1469598103934665603ull;
          for (int y = 0; y < g.dev[k].height(); y++)
            for (int x = 0; x < g.dev[k].width(); x++) h = (h ^ px[static_cast<size_t>(g.py[k] + y) * VLP_W + g.px[k] + x]) * 1099511628211ull;
          const std::pair<int, int> id{g.P->i, k};
          if (check && g.kept[k]) {
            auto it = was.find(id);
            if (it == was.end() || it->second != h) diff++;
          }
          now[id] = h;
        }
      }
      was.swap(now);
    };
    sums(false);
    // (los corrimientos de cada cuadro, en px: despacio, un número no entero, un lanzamiento, frenando y hacia atrás)
    const double dy[6] = {7, 12.4, 151.3, 131.6, -24.7, -19.2};
    double y = E.snapY;
    for (int q = 0; q < 6; q++) {
      y += dy[q] / E.dpr;
      buildFrame(E.snapT + (q + 1) / 120.0, y, s, true);
      oneShot([&](VkCommandBuffer cb) { record(cb, T, s, false); });
      steps++;
      painted += std::lround(fc_.n9[N13_LPAINT]); kept += std::lround(fc_.n9[N13_LKEEP]); oot += std::lround(fc_.n9[N13_OOT]);
      bad += std::lround(fc_.n9[N13_HBAD]); sub += std::lround(fc_.n9[N13_HSUB]); all += std::lround(fc_.n9[N13_HALFALL]);
      sums(true);
    }
    D.free(rb);
    char b[300];
    std::snprintf(b, sizeof b, "{\"pasos\":%ld,\"pintadas\":%ld,\"copiadas\":%ld,\"fueraDeTurno\":%ld,\"distintas\":%ld,\"sinCubrir\":%ld,\"noEnteras\":%ld,\"noEntran\":%ld}",
                  steps, painted, kept, oot, diff, bad, sub, all);
    return b;
  }

#include "SpikeVkRit.h"
#include "SpikeVk16.h"

  void buildFrame(double tIn, double y, int s, bool snap) {
#ifdef SN_PGO_GEN
    // (decimoctava prueba) para compilar con un perfil de uso: se escribe cada 600 cuadros
    if (fno % 600 == 599) {
      __llvm_profile_set_filename("/sdcard/Android/data/com.soulnet.spike3/files/pgo/%p.profraw");
      __llvm_profile_write_file();
    }
#endif
    Engine &E = Engine::get();
    fc_ = FrameCnt();
    E.cnt = Cnt();
    // (novena prueba, arreglo 3) vmem0: como antes, todo al empezar; si no, la de baja resolución crece si en el cuadro
    // anterior algo no entró
    if (E.cfg.vmem0) { ensureLayers(NPAGE); ensureLow(LOW_W, LOW_H); }
    if (lowMiss) { growLow(); lowMiss = false; }
    fc_.n9[N9_LOWKB] = lowW * lowH * 4 / 1024.0;
    dv.clear();
    fondoCmds.clear();
    lowRuns.clear();
    preRounds.clear();
    preRoundTex.clear();
    preRoundDepth.clear();
    mainSegs.clear();
    lives.clear();
    occFirst = -1;
    occFirst8 = -1; occN8 = 0;
    fondoOcc.clear();
    recMs = 0;
    tmpX = 0; tmpY = 0; tmpRowH = 0;
    begin17();
    snapBlur.clear();
    snapNest.clear();
    plates_.clear();
    mainOrd_.clear();
    ritPaints_.clear();
    vis.clear();
    postsOn_ = 0;
    mFigs_ = 0;
    w16_ = W16();
    desvOver_.clear();
    desvPosts_.clear();
    desvOK_ = false;
    liso18_ = false;
    lowFX = -1; lowFY = 0; lowFRowH = 0;
    const int n = static_cast<int>(E.rs.size() / 2);
    if (!n) return;
    const double t = E.cfg.frozen ? 0 : tIn;
    const double vh = E.vh;
    const FondoAt f = fondoAt(E.rs.data(), n, y + vh / 2, vh);
    E.cnt.morph = f.j >= 0;
    E.morphNow.store(f.j >= 0 ? 1 : 0, std::memory_order_relaxed);
    const double now = Engine::nowMs();
    // (los programas que ya no están: lo suyo en la GPU se suelta)
    for (auto it = geos.begin(); it != geos.end();) {
      Prog *P = E.find(it->first);
      if (!P || P != it->second.P || P->gen != it->second.gen) {
        freeGeo(it->second);
        ritDrop(it->first);
        it = geos.erase(it);
      } else {
        ++it;
      }
    }
    // (undécima prueba) el post del centro: el último cuyo borde de arriba (menos la mitad del espacio entre posts) está
    // antes del centro de la pantalla, como en App.js
    int centerI = -1;
    {
      const double cy = y + vh / 2;
      for (int i = 0; i < n; i++) {
        const double gapH = i > 0 ? E.rs[2 * i] - E.rs[2 * i - 1] : 0;
        if (E.rs[2 * i] - gapH / 2 <= cy) centerI = i;
      }
    }
    ritBegin(y, tIn, snap);
    // el Fondo (decimosexta prueba: antes que los posts, para saber si entra entero en la textura a baja resolución)
    if (!E.cfg.noFondo) fondo(f, t, y);
    sinNodos18_ = puede18();
    // los posts: sus nodos con inc (solo lo que cambia), y a la GPU solo lo que cambió en este cuadro o en el anterior
    for (int i = 0; i < n && !E.cfg.noPosts; i++) {
      const double top = E.rs[2 * i] - y;
      const double H = E.rs[2 * i + 1] - E.rs[2 * i];
      Prog *pr = E.find(i);
      const bool on = top < vh && top + H > 0;
      if (on) postsOn_++;
      if (!snap) E.noteVisible(i, on, pr != nullptr, now);
      if (!snap) E.notePost(i, on, on && i == centerI, pr, now);
      if (!snap) E.noteGone(i, top, H, pr, now);
      // (decimotercera prueba, vplaca) lo que se ve y no tiene nada armado: su placa
      if (on && E.cfg.vplaca && (!pr || E.cfg.placaAll)) {
        const double op = focusOf(std::fabs(slotP(y, vh, E.rs[2 * i], H)));
        if (op >= 0.002) plates_.push_back({i, top, H, op});
        if (E.cfg.placaAll) continue;
      }
      if (!pr) continue;
      if (top - pr->ovTop > vh || top + H + pr->ovBottom < 0) continue;
      const double p = slotP(y, vh, E.rs[2 * i], H);
      const double aw = f.i == i ? (f.j < 0 ? 1 : 1 - f.t) : f.j == i ? f.t : 0;
      const double op = focusOf(std::fabs(p));
      if (op < 0.002) continue;
      // (decimoquinta prueba, vritmo) un post a menos de 120 va por su textura: lo que le toca pintar en este cuadro y la copia
      if (ritOn_ && ritPost(i, *pr, y, tIn, s, on)) continue;
      E.evalPost(*pr, t, p);
      PostGeo *g = geo(*pr);
      if (!g) continue;
      if (!snap && rg18r_.on) miraDueno18(i, *pr);
      g->ne = pr->ne.data();
      g->dpr = E.dpr;
      mainOrd_.push_back({g, nullptr});
      g->top = top; g->focus = op; g->aw = aw;
      // (vdesv) entero, y el Fondo repintado encima
      g->fade = op;
      g->desv = E.cfg.vdesv && op < 0.999 && desvOK_ && itemPath();
      if (E.cfg.vdesv && op < 0.999 && !g->desv) w16_.desvNo++;
      if (g->desv) g->focus = 1;
      if (snap) desvPosts_.push_back({top * E.dpr, (top + H) * E.dpr, op});
      vis.push_back(g);
      const int nn = pr->nodes();
      if (sinNodos18_) continue;  // (g->sync queda atrás: el primer cuadro del camino de siempre los manda todos)
      const bool all = forceSync > 0 || g->sync[s] != static_cast<int>(fno) - 2;
      for (int k = 0; k < nn; k++) {
        const bool ch = pr->neChanged[k] != 0;
        if (all || ch || g->prevCh[k]) {
          writeNode(s, g->nOff + k, pr->ne.data() + k * ST, 1);
          fc_.nodes++;
        }
        g->prevCh[k] = ch ? 1 : 0;
      }
      if (all) writePost0(s, *g);
      g->sync[s] = static_cast<int>(fno);
    }
    if (forceSync > 0 && !snap) forceSync--;
    ritEnd(y);
    // las capas: por vértice, armadas antes o en el mosaico; y los tramos a baja resolución
    int dynN = 0;
    const double dpr = E.dpr;
    std::vector<PreL> &pre = pre18_;
    pre.clear();
    // (decimotercera prueba) vlfit y vlhalf: qué capas se pintan, y el rect de cada una
    const bool plan13 = (E.cfg.vlfit || E.cfg.vlhalf) && !E.cfg.vtile;
    startHalf(y, snap);
    for (PostGeo *g : vis)
      if (!g->inst) { g->wT = winT_; g->wB = winB_; }
    int occPost = -1;
    for (size_t vi = 0; vi < vis.size(); vi++) {
      PostGeo &g = *vis[vi];
      Prog &P = *g.P;
      g.dynBase = dynN;
      dynN += static_cast<int>(g.lays.size() + g.lows.size());
      dyn18_ = dynN;
      for (size_t k = 0; k < g.lays.size(); k++) {
        LayerI &L = g.lays[k];
        float *nd = nodeRec(s, g.nOff + static_cast<uint32_t>(std::max(0, L.node)));
        const float la = L.node >= 0 ? g.ne[L.node * ST + 14] : 1;
        g.res[k] = R_PRE;
        g.sol[k] = 0;
        g.lvl[k] = 0;
        if (!g.inRange(L.comp0)) { g.res[k] = R_SKIP; g.kept[k] = 0; g.knockOn[k] = 0; continue; }
        bool hasKids = false;
        for (size_t c = 0; c < g.lays.size(); c++)
          if (g.lays[c].parent == static_cast<int>(k)) hasKids = true;
        if (!hasKids && vertexOK(g, L)) g.res[k] = R_VERT;
        // (novena prueba) las capas de 2 o 3 piezas: cuántas; con vknock, por vértice con la cobertura de lo de arriba
        g.knockOn[k] = 0;
        fc_.n9[N9_LAY] += 1;
        if (g.layPieces[k] == 2) fc_.n9[N9_LAY2] += 1;
        if (g.layPieces[k] == 3) fc_.n9[N9_LAY3] += 1;
        if (E.cfg.vknock && itemPath() && g.knockOK[k] && !hasKids && g.res[k] != R_VERT) {
          g.res[k] = R_VERT;
          g.knockOn[k] = 1;
          fc_.n9[N9_KNOCK] += 1;
          fc_.n9[N9_KNOCKPC] += g.layPieces[k];
        }
        // (si la de afuera va por vértice no puede tener capas adentro; las de adentro de una que se salta, también)
        if (L.parent >= 0 && g.res[L.parent] == R_SKIP) g.res[k] = R_SKIP;
        g.kept[k] = 0;
        nd[17] = g.res[k] == R_VERT ? la : 1;
        if (g.res[k] != R_PRE) continue;
        if (plan13) continue;  // (vlfit y vlhalf: planLays)
        g.dev[k] = layerDev(g, L);
        if (g.dev[k].isEmpty()) { g.res[k] = R_SKIP; continue; }
        if (E.cfg.vtile && L.depth <= 2) {
          g.res[k] = R_TILE;
          g.lvl[k] = L.depth;
          fc_.lTile++;
        } else {
          pre.push_back({&g, static_cast<int>(k), L.depth - (E.cfg.vtile ? 2 : 0)});
        }
        if (snap) {
          for (size_t c = 0; c < g.lays.size(); c++)
            if (g.lays[c].parent == static_cast<int>(k)) { snapNest.push_back(g.dev[k]); break; }
        }
      }
      for (size_t k = 0; k < g.lays.size(); k++)
        if (g.res[k] == R_VERT) fc_.lVert++;
      if (snap && plan13)
        for (size_t k = 0; k < g.lays.size(); k++)
          if (g.res[k] == R_PRE && g.lays[k].parent >= 0 && g.res[g.lays[k].parent] == R_PRE) snapNest.push_back(layerDev(g, g.lays[g.lays[k].parent]));
      // la oclusión: la figura opaca de un post enfocado del todo
      if (E.cfg.vdepth && occPost < 0 && g.occOk && g.focus >= 0.999 && P.oqNode >= 0 && g.ne[P.oqNode * ST + 12] >= 0.999) occPost = static_cast<int>(vi);
    }
    // las armadas antes: su lugar en cada textura (por la paridad de su profundidad), por filas, de la más alta a la más baja
    {
      const auto tl = Clock::now();
      if (plan13) planLays(pre);
      // (diagnóstico: 2048 como mucho 2 páginas; 4096, solo 2048 × 2048 de cada una)
      const int maxPg = (E.cfg.vkDbg & 2048) ? 2 : NPAGE;
      std::vector<Pg> &pages = pgs18_;
      pages.clear();
      if (halfOn_) {
        placeHalf(pre, pages, maxPg);
      } else {
        std::vector<int> &ids = idL18_;
        ids.clear();
        for (int k = 0; k < maxPg; k++) ids.push_back(k);
        pack(pre, ids, maxPg, pages, true);
      }
      int maxD = 0, top = 0;
      for (const PreL &L : pre) {
        if (L.pg < 0) {
          // (no entra: va por vértice, aproximada)
          fc_.lNoFit++;
          L.g->res[L.k] = R_VERT;
          nodeRec(s, L.g->nOff + static_cast<uint32_t>(std::max(0, L.g->lays[L.k].node)))[17] = L.g->lays[L.k].node >= 0 ? L.g->ne[L.g->lays[L.k].node * ST + 14] : 1;
          continue;
        }
        L.g->px[L.k] = L.x; L.g->py[L.k] = L.y; L.g->pg[L.k] = L.pg;
        L.g->lvl[L.k] = L.pd;
        maxD = std::max(maxD, L.pd);
        fc_.lPre++;
      }
      for (const Pg &p : pages) top = std::max(top, p.id + 1);
      fc_.pages = static_cast<int>(pages.size());
      ensureLayers(top);
      fc_.n9[N9_PAGES] = layCap;
      commitHalf(pre);
      noteLays(pages);
      // las vueltas: una por profundidad (la más honda primero) y por página
      roundIx.assign(static_cast<size_t>(maxD + 1) * NPAGE, -1);
      for (int d = maxD; d >= 1; d--)
        for (const Pg &p : pages) {
          if (p.par != (d & 1)) continue;
          roundIx[static_cast<size_t>(d) * NPAGE + p.id] = static_cast<int>(preRoundTex.size());
          preRoundTex.push_back(p.id);
          preRoundDepth.push_back(d);
        }
      preRounds.assign(preRoundTex.size(), {});
      fc_.n9[N13_LAYMS] += msSince(tl);
    }
    // las cajas de este cuadro (capas y tramos)
    for (PostGeo *gp : vis) {
      PostGeo &g = *gp;
      const double dpr = g.dpr;
      for (size_t k = 0; k < g.lays.size(); k++) {
        float *d = dynRec(s, g.dynBase + g.lays[k].dyn);
        std::memset(d, 0, DYW * 4);
        if (g.res[k] != R_PRE && g.res[k] != R_TILE) continue;
        const SkIRect &r = g.dev[k];
        d[0] = static_cast<float>(r.fLeft / dpr); d[1] = static_cast<float>(r.fTop / dpr);
        d[2] = static_cast<float>(r.fRight / dpr); d[3] = static_cast<float>(r.fBottom / dpr);
        if (g.res[k] == R_PRE) {
          d[4] = static_cast<float>(g.px[k]); d[5] = static_cast<float>(g.py[k]);
          d[6] = static_cast<float>(g.px[k] + r.width()); d[7] = static_cast<float>(g.py[k] + r.height());
          d[8] = static_cast<float>(16 + g.pg[k]);
        } else {
          d[8] = static_cast<float>(2 + g.lvl[k]);
        }
        d[9] = 1;
        // (vlhalf) lo que cambió el desvanecido del post desde que se pintó (el shader lo multiplica al copiar)
        if (g.kept[k]) d[9] = static_cast<float>(layFade(g, static_cast<int>(k)) / g.hl[k].fa);
        if (g.kept[k] && std::fabs(static_cast<double>(d[1]) * dpr - r.fTop) > 0.01) fc_.n9[N13_HSUB] += 1;
        d[10] = VLP_W; d[11] = VLP_H;
      }
    }
    // los tramos a baja resolución (a un cuarto de la pantalla)
    const double den = dpr / 4;
    int lowX = 0, lowY = 0, lowRowH = 0;
    // (los de los posts, desde arriba de la textura; los del Fondo, desde abajo: cada uno en su mitad)
    auto lowPlace = [&](double w, double h, int &rx, int &ry) {
      const int GW = static_cast<int>(std::ceil(w * den)) + 2, GH = static_cast<int>(std::ceil(h * den)) + 2;
      const bool ok = place(lowX, lowY, lowRowH, GW, GH, lowW, lowH / 2, rx, ry);
      if (!ok && (lowW < LOW_W || lowH < LOW_H)) lowMiss = true;
      return ok;
    };
    for (PostGeo *gp : vis) {
      PostGeo &g = *gp;
      Prog &P = *g.P;
      for (size_t k = 0; k < g.lows.size(); k++) {
        LowI &L = g.lows[k];
        float *d = dynRec(s, g.dynBase + L.dyn);
        std::memset(d, 0, DYW * 4);
        g.lowOn[k] = 0;
        if (!g.inRange(L.comp0)) continue;
        // (vlhalf) un tramo de adentro de una capa que se copia no se dibuja; el de una que se pinta, con la franja de más
        double wt = 0, wb = vh;
        if (g.inst) { wt = g.wT; wb = g.wB; }
        else if (halfOn_) {
          bool skip = false;
          for (size_t q = 0; q < g.lays.size(); q++)
            if (L.comp0 >= g.lays[q].in0 && L.comp0 < g.lays[q].in1 && g.res[q] == R_PRE) { if (g.kept[q]) skip = true; wt = winT_; wb = winB_; }
          if (skip) continue;
        }
        double a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9;
        for (int j = L.o + OPS; j < L.e; j += OPS) {
          const int code = static_cast<int>(P.ops[j]);
          if (code != QUAD && code != QUAD_BOX && code != TRI) continue;
          SkRect r;
          if (!opBounds(g, j, r)) continue;
          a0 = std::min(a0, static_cast<double>(r.fLeft + 1)); b0 = std::min(b0, static_cast<double>(r.fTop + 1));
          a1 = std::max(a1, static_cast<double>(r.fRight - 1)); b1 = std::max(b1, static_cast<double>(r.fBottom - 1));
        }
        a0 = std::max(0.0, std::floor(a0)); b0 = std::max(std::floor(wt), std::floor(b0));
        a1 = std::min(static_cast<double>(E.vw), std::ceil(a1)); b1 = std::min(std::ceil(wb) == std::ceil(vh) ? vh : std::ceil(wb), std::ceil(b1));
        if (a1 <= a0 || b1 <= b0) continue;
        int rx = 0, ry = 0;
        if (!lowPlace(a1 - a0, b1 - b0, rx, ry)) continue;
        g.lowOn[k] = 1;
        d[0] = static_cast<float>(a0); d[1] = static_cast<float>(b0); d[2] = static_cast<float>(a1); d[3] = static_cast<float>(b1);
        d[4] = static_cast<float>(rx + 1); d[5] = static_cast<float>(ry + 1);
        d[6] = static_cast<float>(rx + 1 + (a1 - a0) * den); d[7] = static_cast<float>(ry + 1 + (b1 - b0) * den);
        d[8] = 2; d[9] = 1; d[10] = static_cast<float>(lowW); d[11] = static_cast<float>(lowH);
        LowRun R;
        R.x0 = a0; R.y0 = b0; R.den = den; R.rx = rx; R.ry = ry;
        R.w = static_cast<int>(std::ceil((a1 - a0) * den)) + 2; R.h = static_cast<int>(std::ceil((b1 - b0) * den)) + 2;
        R.mode = 3 | 4;
        R.ranges = {L.in0, L.in1 - L.in0};
        R.g = &g;
        R.nodeD = g.nodeD(); R.postD = g.postD();
        lowRuns.push_back(R);
        fc_.low++;
        if (snap) snapBlur.push_back(SkIRect::MakeLTRB(static_cast<int>(a0 * dpr), static_cast<int>(b0 * dpr), static_cast<int>(std::ceil(a1 * dpr)), static_cast<int>(std::ceil(b1 * dpr))));
      }
    }
    // los datos de cada post
    uint32_t seq = SEQ0;
    for (size_t vi = 0; vi < vis.size(); vi++) {
      PostGeo &g = *vis[vi];
      Prog &P = *g.P;
      // (vocc) el orden de pintado: el Fondo primero, después los posts en el orden en que se dibujan
      g.seqBase = seq;
      seq += static_cast<uint32_t>(P.ops.size() / OPS) + 1;
      float *pp = postRec(s, g.slot);
      pp[0] = static_cast<float>(g.top);
      pp[1] = static_cast<float>(g.focus);
      pp[2] = static_cast<float>(g.aw);
      pp[3] = static_cast<float>(1 / g.dpr);
      // la inversa de post0 (un giro y un corrimiento)
      const float *m = P.post0;
      const double det = static_cast<double>(m[0]) * m[3] - static_cast<double>(m[1]) * m[2];
      const double ia = m[3] / det, ib = -m[1] / det, ic = -m[2] / det, id = m[0] / det;
      pp[4] = static_cast<float>(ia); pp[5] = static_cast<float>(ib); pp[6] = static_cast<float>(ic); pp[7] = static_cast<float>(id);
      pp[8] = static_cast<float>(-(ia * m[4] + ic * m[5]));
      pp[9] = static_cast<float>(-(ib * m[4] + id * m[5]));
      for (int k = 0; k < 8; k++) pp[10 + k] = g.card[k];
      pp[18] = occPost < 0 ? -1.f : static_cast<int>(vi) < occPost ? 1e9f : static_cast<int>(vi) == occPost ? static_cast<float>(g.occSeq) : -1.f;
      pp[19] = static_cast<float>(g.dynBase);
      pp[20] = static_cast<float>(g.seqBase);
    }
    // los tramos de la pasada principal, de las capas armadas antes (por ronda) y del mosaico
    // (vritmo: los que se copian de su textura, en su lugar del orden, con una marca)
    if (E.cfg.vdesv && desvOK_) mainDesv(s);
    else for (size_t k = 0; k < mainOrd_.size(); k++) {
      const MainE &M = mainOrd_[k];
      if (M.g) { emitRange(*M.g, M.g->iOff, M.g->iOff + M.g->iN, mainSegs, 0, 0); continue; }
      Seg c;
      c.t = 4;
      c.first = static_cast<uint32_t>(k);
      mainSegs.push_back(c);
    }
    for (RPaint &R : ritPaints_) emitRange(R.r->g, R.r->g.rA, R.r->g.rB, R.segs, 0, 0);
    for (PostGeo *gp : vis) {
      PostGeo &g = *gp;
      for (size_t k = 0; k < g.lays.size(); k++) {
        if (g.res[k] != R_PRE || g.kept[k]) continue;
        const LayerI &L = g.lays[k];
        const int round = g.lvl[k] >= 0 && static_cast<size_t>(g.lvl[k]) * NPAGE + g.pg[k] < roundIx.size() ? roundIx[static_cast<size_t>(g.lvl[k]) * NPAGE + g.pg[k]] : -1;
        if (round < 0 || round >= static_cast<int>(preRounds.size())) continue;
        auto &segs = preRounds[round];
        Seg b;
        b.t = 3;  // (empieza una capa: limpiar su rect y correr al lugar en la textura)
        b.rect = SkIRect::MakeXYWH(g.px[k], g.py[k], g.dev[k].width(), g.dev[k].height());
        b.mode = static_cast<uint32_t>(L.nClipOut) | (L.cardOut ? 4u : 0u);
        b.first = static_cast<uint32_t>(g.dev[k].fLeft - g.px[k]);
        b.count = static_cast<uint32_t>(g.dev[k].fTop - g.py[k]);
        b.g = &g;
        b.comp0 = static_cast<uint32_t>(k);  // (cuál)
        segs.push_back(b);
        emitRange(g, L.in0, L.in1, segs, 0, b.mode);
      }
    }
    // (octava prueba) los tramos de a una operación: la tarjeta recortada, las celdas de las capas y las claves justas
    {
      const auto tr = Clock::now();
      buildItems(s);
      recMs += msSince(tr);
    }
    if (parte18_) {
      // (X_PARTE) lo de la pasada principal se arma con lo demás ya en la GPU (resto18, desde record)
      arma18(s, 1);
      if (cpuv_) return;
      parte18_ = false;
      segItems(mainSegs, s, mainItems);
    }
    // la oclusión
    if (occPost >= 0) {
      PostGeo &g = *vis[occPost];
      Prog &P = *g.P;
      const double ins = 0.3 * P.oq[4] + 1.5;
      const double x0 = P.oq[0] + ins, y0 = P.oq[1] + ins, x1 = P.oq[0] + P.oq[2] - ins, y1 = P.oq[1] + P.oq[3] - ins;
      if (x1 > x0 + 4 && y1 > y0 + 4) {
        const float *m = P.post0;
        SkPoint q[4];
        const double cx[4] = {x0, x1, x1, x0}, cy[4] = {y0, y0, y1, y1};
        for (int c = 0; c < 4; c++) q[c] = {static_cast<float>(m[0] * cx[c] + m[2] * cy[c] + m[4]), static_cast<float>(m[1] * cx[c] + m[3] * cy[c] + m[5] + g.top)};
        occFirst = static_cast<int>(dv.size());
        const int ix[6] = {0, 1, 2, 0, 2, 3};
        for (int c : ix) {
          vkc::DV v{};
          v.pos[0] = q[c].fX; v.pos[1] = q[c].fY;
          v.info[2] = 2;
          dv.push_back(v);
        }
        fc_.occl = 1;
      }
    }
    // (vfondoc) el Fondo, recortado debajo de la figura que cubre la tarjeta
    if (E.cfg.vfondoc) cutFondo();
    drawPlates();
    // (vocc, vnucleo) los centros opacos, al final de lo armado en la CPU
    if (E.cfg.vocc || E.cfg.vnucleo) {
      const auto tr = Clock::now();
      buildOcc(s);
      recMs += msSince(tr);
      w16_.msCore += msSince(tr);
    }
    E.cnt.nodes = fc_.nodes;
    if (dv.size() > CAP_DV) dv.resize(CAP_DV);
    dvN = static_cast<uint32_t>(dv.size());
    vert18(s);
    if (!cpuv_ && gemN_) {
      // (X_SOLAPE: el camino de siempre no sabe de gemelas; el cuadro se arma otra vez, y por un rato sin ellas)
      solNo18_ = fno + 600;
      resetHalf();
      forceSync = 2;
      buildFrame(tIn, y, s, snap);
      return;
    }
    if (!cpuv_) viejo18(s);
  }
  // Los tramos de índices de [a, b) de un post: salta lo de adentro de las capas armadas antes y de los tramos a baja
  // resolución (que se dibujan aparte) y la caja de las capas por vértice o que se saltan; las del mosaico se abren acá.
  void emitRange(PostGeo &g, uint32_t a, uint32_t b, std::vector<Seg> &out, int level, uint32_t mode) {
    uint32_t cur = a;
    auto put = [&](uint32_t x, uint32_t y) {
      if (y <= x) return;
      Seg s;
      s.g = &g;
      s.t = 0; s.first = x; s.count = y - x; s.level = level; s.mode = mode;
      out.push_back(s);
    };
    // (lo que abre algo, en orden: capas y tramos)
    struct It { uint32_t c0; int k; bool low; };
    It ar[48];
    size_t na = 0;
    std::vector<It> mas;  // (casi nunca: más de 48 en un post)
    auto pone = [&](const It &x) { if (mas.empty() && na < 48) { ar[na++] = x; return; } if (mas.empty()) mas.assign(ar, ar + na); mas.push_back(x); };
    for (size_t k = 0; k < g.lays.size(); k++)
      if (g.lays[k].comp0 >= a && g.lays[k].comp0 < b) pone({g.lays[k].comp0, static_cast<int>(k), false});
    for (size_t k = 0; k < g.lows.size(); k++)
      if (g.lows[k].comp0 >= a && g.lows[k].comp0 < b) pone({g.lows[k].comp0, static_cast<int>(k), true});
    It *it0 = mas.empty() ? ar : mas.data(), *it1 = it0 + (mas.empty() ? na : mas.size());
    std::sort(it0, it1, [](const It &x, const It &y) { return x.c0 < y.c0; });
    for (const It *ip = it0; ip < it1; ip++) {
      const It &it = *ip;
      if (it.c0 < cur) continue;
      if (it.low) {
        const LowI &L = g.lows[it.k];
        if (g.lowOn[it.k]) { put(cur, L.comp0 + 6); cur = L.in1; }
        else { put(cur, L.comp0); cur = L.comp0 + 6; }
        continue;
      }
      const LayerI &L = g.lays[it.k];
      switch (g.res[it.k]) {
        case R_VERT: put(cur, L.comp0); cur = L.comp0 + 6; break;
        case R_SKIP: put(cur, L.comp0 + (g.sol[it.k] >= 2 ? 6 : 0)); cur = L.in1; break;
        case R_PRE: put(cur, L.comp0 + 6); cur = L.in1; break;
        case R_TILE: {
          put(cur, L.comp0);
          Seg s;
          s.t = 1; s.level = g.lvl[it.k]; s.rect = g.dev[it.k];
          s.mode = static_cast<uint32_t>(L.nClipOut) | (L.cardOut ? 4u : 0u);
          out.push_back(s);
          emitRange(g, L.in0, L.in1, out, g.lvl[it.k], s.mode);
          Seg e;
          e.t = 2; e.level = g.lvl[it.k]; e.comp0 = L.comp0; e.mode = mode; e.rect = g.dev[it.k];
          out.push_back(e);
          cur = L.in1;
          break;
        }
      }
    }
    put(cur, b);
  }

  // ---------- (octava prueba) los tramos de cada cuadro de a una operación ----------
  // Con vcardc, vlaymesh o vsmall, los tramos de la pasada principal y de las capas armadas antes se arman operación por
  // operación: cada una con su clave (vsmall: la justa), recortada por la tarjeta (vcardc) o, la caja de una capa, solo
  // en las celdas que tocan lo de adentro (vlaymesh). Lo que se arma en el hilo de render va a la parte del cuadro de los
  // vértices y los índices estáticos (FRV0, FRI0).
  std::vector<Item> mainItems;
  std::vector<std::vector<Item>> preItems;
  uint32_t fvN = 0, fiN = 0;
  int frS = 0;
  double recMs = 0;
  std::vector<PV> pts_, cpts_;
  std::vector<uint32_t> pst_, cpst_;
  bool itemPath() const {
    const Cfg &c = Engine::get().cfg;
    return (c.vcardc || c.vlaymesh || c.vsmall) && !c.vtile;
  }
  // la tarjeta de un post en este cuadro: de las coordenadas del post a las de la tarjeta (la inversa de post0) y vuelta
  struct CardF {
    double ia, ib, ic, id, ie, iff;  // post -> tarjeta
    double a, b, c, d, e, f;         // tarjeta -> post
    double X[6], Y[6];               // los cortes (ver clipCard)
    bool ok = false;
  };
  CardF cardOf(PostGeo &g) {
    CardF C;
    const float *m = g.P->post0;
    C.a = m[0]; C.b = m[1]; C.c = m[2]; C.d = m[3]; C.e = m[4]; C.f = m[5];
    const double det = C.a * C.d - C.b * C.c;
    if (det == 0) return C;
    C.ia = C.d / det; C.ib = -C.b / det; C.ic = -C.c / det; C.id = C.a / det;
    C.ie = -(C.ia * C.e + C.ic * C.f); C.iff = -(C.ib * C.e + C.id * C.f);
    const double L = g.card[0], T = g.card[1], R = g.card[2], B = g.card[3];
    if (R <= L || B <= T) return C;
    const double px = 1 / g.dpr;
    const double h = 0.5 * px;
    double rm = std::max(std::max(g.card[4], g.card[5]), std::max(g.card[6], g.card[7]));
    rm = std::min(rm, std::min(R - L, B - T) / 2);
    const double cx = std::min(rm + px, (R - L) / 2), cy = std::min(rm + px, (B - T) / 2);
    const double xs[6] = {L - h, L + h, L + cx, R - cx, R - h, R + h}, ys[6] = {T - h, T + h, T + cy, B - cy, B - h, B + h};
    for (int k = 0; k < 6; k++) { C.X[k] = xs[k]; C.Y[k] = ys[k]; }
    C.ok = true;
    return C;
  }
  // los pedazos de la tarjeta (rects en sus coordenadas): 3 sin la tarjeta (el centro) y 8 con ella (los bordes y las
  // esquinas). Es una partición del rect de la tarjeta agrandado medio píxel. (El diseño dice "hasta 9 pedazos, solo
  // las 4 esquinas con la tarjeta"; acá también las franjas de 1 px de los bordes rectos llevan la tarjeta, por el
  // antialias de su borde, que si no se perdería.)
  static void pieces(const CardF &C, double out[11][4], bool card[11]) {
    const double *X = C.X, *Y = C.Y;
    const double r[11][4] = {
        {X[2], Y[1], X[3], Y[4]}, {X[1], Y[2], X[2], Y[3]}, {X[3], Y[2], X[4], Y[3]},
        {X[0], Y[0], X[2], Y[2]}, {X[3], Y[0], X[5], Y[2]}, {X[0], Y[3], X[2], Y[5]}, {X[3], Y[3], X[5], Y[5]},
        {X[2], Y[0], X[3], Y[1]}, {X[2], Y[4], X[3], Y[5]}, {X[0], Y[2], X[1], Y[3]}, {X[4], Y[2], X[5], Y[3]}};
    for (int k = 0; k < 11; k++) {
      for (int q = 0; q < 4; q++) out[k][q] = r[k][q];
      card[k] = k >= 3;
    }
  }
  // un polígono convexo (con su cobertura) recortado contra un rect alineado (en las coordenadas en que está)
  // (decimoctava prueba, paso de CPU) recortar contra ne semiplanos sin pedir memoria: val(e, p) >= 0 es adentro. Un lado que
  // tiene todo adentro no se recorre. false: no entra en la pila (se hace como antes)
  template <class F> static bool corta18P(const PV *in, size_t n, size_t ne, F &&val, std::vector<PV> &out) {
    constexpr size_t N = 96;
    PV A[N], B[N], *a = A, *b = B;
    double v[N];
    if (n + 2 > N) return false;
    std::copy(in, in + n, a);
    for (size_t e = 0; e < ne && n; e++) {
      bool todo = true;
      for (size_t i = 0; i < n; i++) { v[i] = val(e, a[i]); todo = todo && v[i] >= 0; }
      if (todo) continue;
      size_t m = 0;
      for (size_t i = 0; i < n; i++) {
        const size_t j = i + 1 < n ? i + 1 : 0;
        if (m + 2 > N) return false;
        if (v[i] >= 0) b[m++] = a[i];
        if ((v[i] >= 0) != (v[j] >= 0)) {
          const PV &P0 = a[i], &P1 = a[j];
          const double t = v[i] / (v[i] - v[j]);
          b[m++] = {static_cast<float>(P0.x + (P1.x - P0.x) * t), static_cast<float>(P0.y + (P1.y - P0.y) * t), static_cast<float>(P0.w + (P1.w - P0.w) * t)};
        }
      }
      std::swap(a, b);
      n = m;
    }
    if (n >= 3) out.assign(a, a + n); else out.clear();
    return true;
  }
  // SkRect::join, en el lugar (la de Skia es una llamada a otra parte de la biblioteca)
  static inline void une(SkRect &a, const SkRect &b) {
    if (!(b.fLeft < b.fRight && b.fTop < b.fBottom)) return;
    if (!(a.fLeft < a.fRight && a.fTop < a.fBottom)) { a = b; return; }
    a.fLeft = std::min(a.fLeft, b.fLeft); a.fTop = std::min(a.fTop, b.fTop);
    a.fRight = std::max(a.fRight, b.fRight); a.fBottom = std::max(a.fBottom, b.fBottom);
  }
  static void clipRect(const std::vector<PV> &in, double x0, double y0, double x1, double y1, std::vector<PV> &out) {
    if (corta18P(in.data(), in.size(), 4, [&](size_t e, const PV &p) -> double {
          switch (e) { case 0: return p.x - x0; case 1: return x1 - p.x; case 2: return p.y - y0; default: return y1 - p.y; }
        }, out)) return;
    std::vector<PV> a = in, b;
    for (int e = 0; e < 4 && !a.empty(); e++) {
      b.clear();
      auto val = [&](const PV &p) {
        switch (e) { case 0: return p.x - x0; case 1: return x1 - p.x; case 2: return p.y - y0; default: return y1 - p.y; }
      };
      for (size_t i = 0; i < a.size(); i++) {
        const PV &P0 = a[i], &P1 = a[(i + 1) % a.size()];
        const double v0 = val(P0), v1 = val(P1);
        if (v0 >= 0) b.push_back(P0);
        if ((v0 >= 0) != (v1 >= 0)) {
          const double t = v0 / (v0 - v1);
          b.push_back({static_cast<float>(P0.x + (P1.x - P0.x) * t), static_cast<float>(P0.y + (P1.y - P0.y) * t), static_cast<float>(P0.w + (P1.w - P0.w) * t)});
        }
      }
      a.swap(b);
    }
    out = a.size() >= 3 ? a : std::vector<PV>();
  }
  // las operaciones de un post en [first, first + count)
  std::pair<size_t, size_t> opsIn(const PostGeo &g, uint32_t first, uint32_t count) const {
    auto lo = std::lower_bound(g.ops.begin(), g.ops.end(), first, [](const OpI &o, uint32_t v) { return o.i0 < v; });
    auto hi = std::lower_bound(lo, g.ops.end(), first + count, [](const OpI &o, uint32_t v) { return o.i0 < v; });
    return {static_cast<size_t>(lo - g.ops.begin()), static_cast<size_t>(hi - g.ops.begin())};
  }
  // (vsmall) la clave justa de una operación en este cuadro: su fuente, el tono si lo tiene, la tarjeta (card: -1 la
  // suya, 0 sin, 1 con) y sus máscaras
  uint32_t exactKey(PostGeo &g, const OpI &o, uint32_t mode, int card) {
    Prog &P = *g.P;
    uint32_t f = 0;
    if (o.kind <= K_K) {
      if (o.fl & F_A8) {
        f = 1u << SRC_A8;
      } else {
        const float *S = P.SPR.data() + o.spr * SS;
        const uint32_t L = bpm()[static_cast<uint32_t>(S[0]) & 0xFFFF];
        f = L != NONE && (L & 0x80000000u) ? 1u << SRC_ASTC : 1u << SRC_RGBA;
        const float h = o.node >= 0 ? g.ne[o.node * ST + ((o.fl & F_IN) ? 16 : 15)] : 0.f;
        if (h != 0) f |= FT_HUE;
      }
    } else if (o.kind == K_FAN) {
      f = 1u << SRC_SOLID;
    } else if (o.kind == K_LAY) {
      f = o.sub >= 0 && g.res[o.sub] == R_TILE ? 1u << SRC_AUX : 1u << SRC_LAYER;
      if (vertOn_ && o.sub >= 0) f |= static_cast<uint32_t>(g.pg[o.sub]) << 24;  // (X_VERT: su página, que va en los descriptores)
    } else {
      f = 1u << SRC_LOW;
    }
    const bool cd = card >= 0 ? card != 0 : ((o.fl & F_CARD) && !(mode & 4u));
    if (cd) f |= FT_CARD;
    const int nm = static_cast<int>((o.fl >> 6) & 3u) - static_cast<int>(mode & 3u);
    if (nm >= 1) f |= FT_M1;
    if (nm >= 2) f |= FT_M2;
    if (nm >= 3) f |= FT_M3;
    return f | FT_EXACT_;
  }
  uint32_t keyOf(PostGeo &g, const OpI &o, uint32_t mode, int card) {
    if (Engine::get().cfg.vsmall) return exactKey(g, o, mode, card);
    return featOf(o.raw, mode | (card == 0 ? 4u : 0u));
  }
  // el rect en pantalla (dp) de una operación
  bool opRect(PostGeo &g, const OpI &o, int s, SkRect &r) {
    if (o.kind <= K_FAN) return opBounds(g, o.k * OPS, r);
    const float *d = dynRec(s, g.dynBase + (o.kind == K_LAY ? g.lays[o.sub].dyn : g.lows[o.sub].dyn));
    if (d[9] == 0) return false;
    r = SkRect::MakeLTRB(d[0] - 1, d[1] - 1, d[2] + 1, d[3] + 1);
    return true;
  }
  // los polígonos convexos que dibuja una operación (en las coordenadas del post), como los arma el shader de vértices
  bool cubre18_ = false;  // (X_FINA, para cubrir) la malla fina, aunque la operación se dibuje con la de siempre
  bool opPrims(PostGeo &g, const OpI &o, int s, std::vector<PV> &pts, std::vector<uint32_t> &st) {
    Engine &E = Engine::get();
    Prog &P = *g.P;
    pts.clear();
    st.clear();
    if (o.kind <= K_K) {
      if (o.spr < 0) return false;
      const float *S = P.SPR.data() + o.spr * SS;
      if (bpm()[static_cast<uint32_t>(S[0]) & 0xFFFF] == NONE) return false;
      const float *m = (o.node >= 0 ? g.ne + o.node * ST : P.post0) + (o.kind == K_K && o.node >= 0 ? 6 : 0);
      auto put = [&](float u, float v) {
        const double lx = S[2] + u * S[4], ly = S[3] + v * S[5];
        pts.push_back({static_cast<float>(m[0] * lx + m[2] * ly + m[4]), static_cast<float>(m[1] * lx + m[3] * ly + m[5]), 1.f});
      };
      const BoxG *fi = o.fina ? o.fina : cubre18_ ? finaOf(P, o.spr) : nullptr;
      const std::vector<float> *mesh = fi ? &fi->meshF : o.spr < static_cast<int>(P.MS.size()) && !P.MS[o.spr].empty() ? &P.MS[o.spr] : nullptr;
      if (mesh) {
        const float *M = mesh->data();
        int mo = 1;
        for (int q = 0, np = static_cast<int>(M[0]); q < np; q++) {
          const int cnt = static_cast<int>(M[mo++]);
          st.push_back(static_cast<uint32_t>(pts.size()));
          for (int i = 0; i < cnt; i++) put(M[mo + 2 * i], M[mo + 2 * i + 1]);
          mo += 2 * cnt;
        }
      } else {
        st.push_back(0);
        put(0, 0); put(1, 0); put(1, 1); put(0, 1);
      }
    } else if (o.kind == K_FAN) {
      const Obj &ob = P.objs[o.spr];
      const float *m = o.node >= 0 ? g.ne + o.node * ST : P.post0;
      Prim pr;
      E.buildFan(pr, m, ob.pts, ob.bw, ob.bh);
      const int n = static_cast<int>(ob.pts.size());
      auto tri = [&](int i, float wi, int j, float wj, int k, float wk) {
        st.push_back(static_cast<uint32_t>(pts.size()));
        pts.push_back({pr.pos[i].fX, pr.pos[i].fY, wi});
        pts.push_back({pr.pos[j].fX, pr.pos[j].fY, wj});
        pts.push_back({pr.pos[k].fX, pr.pos[k].fY, wk});
      };
      for (int i = 0; i < n; i++) {
        const int j = (i + 1) % n;
        tri(0, 1, 1 + i, 1, 1 + j, 1);
        tri(1 + i, 1, 1 + n + i, 0, 1 + n + j, 0);
        tri(1 + i, 1, 1 + n + j, 0, 1 + j, 1);
      }
    } else {
      const float *d = dynRec(s, g.dynBase + (o.kind == K_LAY ? g.lays[o.sub].dyn : g.lows[o.sub].dyn));
      if (d[9] == 0) return false;
      const float t = static_cast<float>(g.top);
      st.push_back(0);
      pts.push_back({d[0], d[1] - t, 1}); pts.push_back({d[2], d[1] - t, 1}); pts.push_back({d[2], d[3] - t, 1}); pts.push_back({d[0], d[3] - t, 1});
    }
    return !st.empty();
  }
  // (vlaymesh) la caja de una capa armada antes, solo en las celdas de 32 px que toca lo de adentro (las seguidas de cada
  // fila, en un rect): rects que no se superponen
  bool layCells(PostGeo &g, const OpI &o, int s, std::vector<PV> &pts, std::vector<uint32_t> &st) {
    const LayerI &L = g.lays[o.sub];
    const SkIRect dv = g.dev[o.sub];
    if (dv.isEmpty()) return false;
    const double dpr = g.dpr;
    constexpr int CS = 32;
    if (halfOn_ && g.kept[o.sub]) {
      // (vlhalf) las celdas de cuando se pintó, corridas con el post; sin ellas (la capa no se veía), el rect entero
      const HL &h = g.hl[o.sub];
      pts.clear();
      st.clear();
      auto put = [&](const SkIRect &c) {
        const float x0 = static_cast<float>((dv.fLeft + c.fLeft) / dpr), x1 = static_cast<float>((dv.fLeft + c.fRight) / dpr);
        const float y0 = static_cast<float>((dv.fTop + c.fTop) / dpr - g.top), y1 = static_cast<float>((dv.fTop + c.fBottom) / dpr - g.top);
        st.push_back(static_cast<uint32_t>(pts.size()));
        pts.push_back({x0, y0, 1}); pts.push_back({x1, y0, 1}); pts.push_back({x1, y1, 1}); pts.push_back({x0, y1, 1});
      };
      if (h.hasCells) for (const SkIRect &c : h.cells) put(c);
      else put(SkIRect::MakeWH(dv.width(), dv.height()));
      return true;
    }
    const int nx = (dv.width() + CS - 1) / CS, ny = (dv.height() + CS - 1) / CS;
    std::vector<uint8_t> on(static_cast<size_t>(nx) * ny, 0);
    auto markR = [&](double x0, double y0, double x1, double y1) {
      // (px de la pantalla, con 1 px de margen por el antialias y el filtrado)
      const int a0 = std::max(0, static_cast<int>(std::floor((x0 - 1 - dv.fLeft) / CS))), a1 = std::min(nx - 1, static_cast<int>(std::floor((x1 + 1 - dv.fLeft) / CS)));
      const int b0 = std::max(0, static_cast<int>(std::floor((y0 - 1 - dv.fTop) / CS))), b1 = std::min(ny - 1, static_cast<int>(std::floor((y1 + 1 - dv.fTop) / CS)));
      for (int y = b0; y <= b1; y++)
        for (int x = a0; x <= a1; x++) on[static_cast<size_t>(y) * nx + x] = 1;
    };
    std::vector<PV> pp, band;
    std::vector<uint32_t> ps;
    auto [a, b] = opsIn(g, L.in0, L.in1 - L.in0);
    for (size_t q = a; q < b; q++) {
      const OpI &c = g.ops[q];
      if (c.i1 <= c.i0) continue;
      if (c.kind == K_LAY || c.kind == K_LOW) {
        // (una capa o un tramo de adentro: su rect, y lo suyo se salta)
        const float *d = dynRec(s, g.dynBase + (c.kind == K_LAY ? g.lays[c.sub].dyn : g.lows[c.sub].dyn));
        if (c.kind == K_LAY && g.res[c.sub] == R_VERT) continue;
        if (d[9] != 0) markR(d[0] * dpr, d[1] * dpr, d[2] * dpr, d[3] * dpr);
        const uint32_t e = c.kind == K_LAY ? g.lays[c.sub].in1 : g.lows[c.sub].in1;
        while (q + 1 < b && g.ops[q + 1].i0 < e) q++;
        continue;
      }
      if (!opPrims(g, c, s, pp, ps)) continue;
      for (size_t k = 0; k < ps.size(); k++) {
        const size_t e = k + 1 < ps.size() ? ps[k + 1] : pp.size();
        std::vector<PV> poly(pp.begin() + static_cast<long>(ps[k]), pp.begin() + static_cast<long>(e));
        double y0 = 1e9, y1 = -1e9;
        for (auto &p : poly) { p.x = static_cast<float>(p.x * dpr); p.y = static_cast<float>((p.y + g.top) * dpr); y0 = std::min(y0, static_cast<double>(p.y)); y1 = std::max(y1, static_cast<double>(p.y)); }
        // (por filas de celdas: lo que el polígono ocupa en cada una)
        const int r0 = std::max(0, static_cast<int>(std::floor((y0 - 1 - dv.fTop) / CS))), r1 = std::min(ny - 1, static_cast<int>(std::floor((y1 + 1 - dv.fTop) / CS)));
        for (int r = r0; r <= r1; r++) {
          const double by0 = dv.fTop + r * CS - 1, by1 = dv.fTop + (r + 1) * CS + 1;
          clipRect(poly, -1e9, by0, 1e9, by1, band);
          if (band.empty()) continue;
          double x0 = 1e9, x1 = -1e9;
          for (auto &p : band) { x0 = std::min(x0, static_cast<double>(p.x)); x1 = std::max(x1, static_cast<double>(p.x)); }
          // (solo esta fila: el margen de arriba y abajo ya está en la franja)
          markR(x0, dv.fTop + r * CS + 1.5, x1, dv.fTop + r * CS + 2);
        }
      }
    }
    pts.clear();
    st.clear();
    const double t = g.top;
    int cells = 0;
    HL *hs = halfOn_ && !g.inst ? &g.hl[o.sub] : nullptr;
    if (hs) { hs->cells.clear(); hs->hasCells = true; }
    for (int y = 0; y < ny; y++) {
      int x = 0;
      while (x < nx) {
        if (!on[static_cast<size_t>(y) * nx + x]) { x++; continue; }
        int e = x;
        while (e < nx && on[static_cast<size_t>(y) * nx + e]) e++;
        cells += e - x;
        const double X0 = dv.fLeft + x * CS, X1 = std::min<double>(dv.fRight, dv.fLeft + e * CS);
        const double Y0 = dv.fTop + y * CS, Y1 = std::min<double>(dv.fBottom, dv.fTop + (y + 1) * CS);
        if (hs) hs->cells.push_back(SkIRect::MakeLTRB(x * CS, y * CS, static_cast<int>(X1) - dv.fLeft, static_cast<int>(Y1) - dv.fTop));
        st.push_back(static_cast<uint32_t>(pts.size()));
        const float x0 = static_cast<float>(X0 / dpr), x1 = static_cast<float>(X1 / dpr), y0 = static_cast<float>(Y0 / dpr - t), y1 = static_cast<float>(Y1 / dpr - t);
        pts.push_back({x0, y0, 1}); pts.push_back({x1, y0, 1}); pts.push_back({x1, y1, 1}); pts.push_back({x0, y1, 1});
        x = e;
      }
    }
    fc_.layCells += cells;
    fc_.layCellsAll += nx * ny;
    return true;
  }
  // los polígonos, a la parte del cuadro (vk: 6 sin la tarjeta, 7 con la de la operación); devuelve el primer índice
  bool emitPolys(const OpI &o, const std::vector<PV> &pts, const std::vector<uint32_t> &st, uint32_t vk, uint32_t &first, uint32_t &count, SkRect *box) {
    uint32_t nv = static_cast<uint32_t>(pts.size()), ni = 0;
    for (size_t k = 0; k < st.size(); k++) {
      const size_t e = k + 1 < st.size() ? st[k + 1] : pts.size();
      if (e - st[k] >= 3) ni += 3 * static_cast<uint32_t>(e - st[k] - 2);
    }
    if (fvN + nv > FRV || fiN + ni > FRI) return false;
    vkc::SV *V = sv_.get() + FRV0 + frS * FRV;
    uint32_t *I = si_.get() + FRI0 + frS * FRI;
    const uint32_t fv0 = fvN, fi0 = fiN;
    const uint32_t vb = FRV0 + frS * FRV;
    first = FRI0 + frS * FRI + fiN;
    for (size_t k = 0; k < st.size(); k++) {
      const size_t e = k + 1 < st.size() ? st[k + 1] : pts.size();
      const uint32_t v0 = fvN;
      // (X_FINA: el abanico no arranca en un lado con vértices en el medio, ver Fina18::arranca)
      const size_t n = e - st[k];
      size_t s0 = 0;
      if (o.fina && n > 3) {
        const PV *p = pts.data() + st[k];
        auto cr = [&](size_t i, size_t j, size_t q) {
          return std::fabs((static_cast<double>(p[j].x) - p[i].x) * (p[q].y - p[i].y) - (static_cast<double>(p[q].x) - p[i].x) * (p[j].y - p[i].y));
        };
        auto peor = [&](size_t i) { return std::min(cr(i, (i + 1) % n, (i + 2) % n), cr(i, (i + n - 1) % n, (i + n - 2) % n)); };
        double mejor = peor(0);
        for (size_t i = 1; i < n && mejor < 0.5; i++) { const double v = peor(i); if (v > mejor) { mejor = v; s0 = i; } }
      }
      for (size_t j = 0; j < n; j++) {
        const size_t i = st[k] + (s0 + j) % n;
        V[fvN++] = {pts[i].x, pts[i].y, o.oi | (vk << 28), pts[i].w};
        if (box) une(*box, SkRect::MakeLTRB(pts[i].x, pts[i].y, pts[i].x + 0.01f, pts[i].y + 0.01f));
      }
      for (uint32_t i = 2; i < e - st[k]; i++) {
        I[fiN++] = vb + v0; I[fiN++] = vb + v0 + i - 1; I[fiN++] = vb + v0 + i;
      }
    }
    count = FRI0 + frS * FRI + fiN - first;
    if (!vertOn_) {
      std::memcpy(reinterpret_cast<vkc::SV *>(bV.p) + vb + fv0, V + fv0, (fvN - fv0) * sizeof(vkc::SV));
      std::memcpy(reinterpret_cast<uint32_t *>(bI.p) + first, I + fi0, (fiN - fi0) * 4);
    }
    if (count) { fvAt_.push_back({first, nv, static_cast<uint32_t>(st.size())}); }
    return true;
  }
  // ---------- (duodécima prueba) lo que queda fuera de su contenedor, y los pedazos ----------
  struct Quad4 { double x[4], y[4]; };
  // los contenedores de la operación en curso: su caja agrandada 1 px, en las coordenadas del post
  Quad4 vinQ_[3];
  int vinN_ = 0;
  static Quad4 quadOf(const float *m, double x0, double y0, double x1, double y1) {
    Quad4 q;
    const double X[4] = {x0, x1, x1, x0}, Y[4] = {y0, y0, y1, y1};
    for (int k = 0; k < 4; k++) { q.x[k] = m[0] * X[k] + m[2] * Y[k] + m[4]; q.y[k] = m[1] * X[k] + m[3] * Y[k] + m[5]; }
    return q;
  }
  // los contenedores de una operación (sus recortes): su caja agrandada 1 px, en las coordenadas del post
  int contQ(PostGeo &g, const OpI &o, Quad4 *out) {
    Prog &P = *g.P;
    const int ncl = static_cast<int>((o.fl >> 6) & 3u);
    const int nn = P.nodes();
    int n = 0;
    for (int k = 0; k < ncl; k++) {
      const int cn = o.cl[2 * k], cs = o.cl[2 * k + 1];
      if (cn < 0 || cn >= nn || cs < 0 || (cs + 1) * SS > static_cast<int>(P.SPR.size())) continue;
      const float *m = g.ne + cn * ST;
      const float *S = P.SPR.data() + cs * SS;
      // (1 px de la pantalla, en lo local del contenedor)
      const double sx = std::hypot(m[0], m[1]), sy = std::hypot(m[2], m[3]);
      if (sx < 1e-6 || sy < 1e-6) continue;
      const double ex = 1 / (g.dpr * sx), ey = 1 / (g.dpr * sy);
      out[n++] = quadOf(m, S[2] - ex, S[3] - ey, S[2] + S[4] + ex, S[3] + S[5] + ey);
    }
    return n;
  }
  // ejes separadores: los dos lados de cada paralelogramo
  static bool apart(const Quad4 &a, const Quad4 &b) {
    for (const Quad4 *q : {&b, &a})
      for (int e = 0; e < 2; e++) {
        const double nx = -(q->y[e + 1] - q->y[e]), ny = q->x[e + 1] - q->x[e];
        if (nx * nx + ny * ny < 1e-12) continue;
        double a0 = 1e18, a1 = -1e18, b0 = 1e18, b1 = -1e18;
        for (int k = 0; k < 4; k++) {
          const double p = a.x[k] * nx + a.y[k] * ny, r = b.x[k] * nx + b.y[k] * ny;
          a0 = std::min(a0, p); a1 = std::max(a1, p); b0 = std::min(b0, r); b1 = std::max(b1, r);
        }
        if (a1 < b0 || a0 > b1) return true;
      }
    return false;
  }
  bool vinOut(const Quad4 &q) const {
    for (int k = 0; k < vinN_; k++) if (apart(q, vinQ_[k])) return true;
    return false;
  }
  // arma los contenedores de la operación y prueba su caja entera (true: queda afuera de alguno)
  bool vinBox(PostGeo &g, const OpI &o) {
    Prog &P = *g.P;
    vinN_ = contQ(g, o, vinQ_);
    if (!vinN_) return false;
    fc_.n9[N12_VINBOX] += 1;
    Quad4 q;
    const float *m = o.node >= 0 ? g.ne + o.node * ST : P.post0;
    if (o.kind == K_FAN) {
      // (con el borde que se desvanece, 1 px)
      const Obj &ob = P.objs[o.spr];
      const double sdet = std::sqrt(std::fabs(static_cast<double>(m[0]) * m[3] - static_cast<double>(m[1]) * m[2]));
      const double f = 1 / (g.dpr * (sdet > 0 ? sdet : 1));
      q = quadOf(m, -ob.bw / 2 - f, -ob.bh / 2 - f, ob.bw / 2 + f, ob.bh / 2 + f);
    } else {
      const float *S = P.SPR.data() + o.spr * SS;
      q = quadOf(m + (o.kind == K_K && o.node >= 0 ? 6 : 0), S[2], S[3], S[2] + S[4], S[3] + S[5]);
    }
    if (!vinOut(q)) return false;
    fc_.n9[N12_VINBOXOFF] += 1;
    return true;
  }
  // (arm3) un punto de un pedazo: en la tarjeta (para cortar) y en las coordenadas del post (lo que se manda)
  struct PQ { double x, y, rx, ry; };
  // corta un polígono convexo en una recta de la tarjeta (ax: 0, x = at; 1, y = at): los dos lados llevan el mismo punto, y
  // el punto no depende del sentido en que se recorre el borde. Así dos pedazos vecinos quedan con los mismos vértices en
  // su unión, y no aparecen píxeles sin pintar ni pintados dos veces
  static void cutQ(const std::vector<PQ> &in, int ax, double at, std::vector<PQ> &lo, std::vector<PQ> &hi) {
    lo.clear(); hi.clear();
    const size_t n = in.size();
    for (size_t i = 0; i < n; i++) {
      const PQ &A = in[i], &B = in[(i + 1) % n];
      const double va = (ax ? A.y : A.x) - at, vb = (ax ? B.y : B.x) - at;
      if (va <= 0) lo.push_back(A);
      if (va >= 0) hi.push_back(A);
      if ((va < 0 && vb > 0) || (va > 0 && vb < 0)) {
        const bool sw = va > 0;
        const PQ &P = sw ? B : A, &Q = sw ? A : B;
        const double vp = sw ? vb : va, vq = sw ? va : vb, t = vp / (vp - vq);
        PQ r = {P.x + (Q.x - P.x) * t, P.y + (Q.y - P.y) * t, P.rx + (Q.rx - P.rx) * t, P.ry + (Q.ry - P.ry) * t};
        (ax ? r.y : r.x) = at;
        lo.push_back(r); hi.push_back(r);
      }
    }
    if (lo.size() < 3) lo.clear();
    if (hi.size() < 3) hi.clear();
  }
  // (arm3) los tramos de una caja partida: de cada pedazo que toca la pantalla, la tarjeta y sus contenedores, sus índices
  // de siempre (los seguidos, juntos). Si alguno cruza el borde de la tarjeta, los de esa caja salen todos de este hilo (el
  // diseño dice solo los que cruzan: mezclarlos con los que ubica el shader dejaba píxeles sueltos en las uniones, porque
  // las dos cuentas no dan exactamente lo mismo): los que cruzan, recortados, y los de adentro, enteros
  // (las listas de los recortes de opItems y pieceItems, de un cuadro al otro)
  std::vector<PV> oP18_[2], oA18_, oB18_;
  std::vector<uint32_t> oS18_[2];
  std::vector<PQ> pq18_[6];
  struct Vis18 { size_t j; SkRect r; bool cross; };
  std::vector<Vis18> vis18_;  // (los pedazos que se ven de una caja, en pieceItems)
  void pieceItems(PostGeo &g, const OpI &o, uint32_t mode, int s, std::vector<Item> &out) {
    Engine &E = Engine::get();
    (void)s;
    Prog &P = *g.P;
    const BoxG *B = splitOf(P, o.spr);
    if (!B) return;
    const float *S = P.SPR.data() + o.spr * SS;
    const float *m = (o.node >= 0 ? g.ne + o.node * ST : P.post0) + (o.kind == K_K && o.node >= 0 ? 6 : 0);
    const bool cardOn = E.cfg.vcardc && (o.fl & F_CARD) && !(mode & 4u);
    CardF C;
    if (cardOn) C = cardOf(g);
    const bool card = cardOn && C.ok;
    const T18::CardZ *Z = card && conT18() && zonas18(g).ok ? &cz18_ : nullptr;  // (X_CARDV)
    const double *X = C.X, *Y = C.Y;
    std::vector<Vis18> &vis = vis18_;
    vis.clear();
    bool any = false;
    for (size_t j = 0; j < B->pcs.size(); j++) {
      const auto &pi = B->pcs[j];
      const auto ix = g.pcI[static_cast<size_t>(o.pc0) + j];
      if (ix.second <= ix.first) continue;
      const Quad4 q = quadOf(m, S[2] + pi.u0 * S[4], S[3] + pi.v0 * S[5], S[2] + pi.u1 * S[4], S[3] + pi.v1 * S[5]);
      bool off = false;
      if (vinN_) {
        fc_.n9[N12_VINPC] += 1;
        off = vinOut(q);
        if (off) fc_.n9[N12_VINPCOFF] += 1;
      }
      SkRect r = SkRect::MakeLTRB(1e9f, 1e9f, -1e9f, -1e9f);
      double mn[2] = {1e18, 1e18}, mx[2] = {-1e18, -1e18};
      for (int k = 0; k < 4; k++) {
        const float x = static_cast<float>(q.x[k]), y = static_cast<float>(q.y[k] + g.top);
        r.fLeft = std::min(r.fLeft, x); r.fRight = std::max(r.fRight, x); r.fTop = std::min(r.fTop, y); r.fBottom = std::max(r.fBottom, y);
        if (card) {
          const double cx = C.ia * q.x[k] + C.ic * q.y[k] + C.ie, cy = C.ib * q.x[k] + C.id * q.y[k] + C.iff;
          mn[0] = std::min(mn[0], cx); mx[0] = std::max(mx[0], cx); mn[1] = std::min(mn[1], cy); mx[1] = std::max(mx[1], cy);
        }
      }
      r.outset(1, 1);
      if (E.cfg.vscr && offWin(g, r)) continue;
      bool cross = false;
      if (card) {
        if (mx[0] <= X[0] || mn[0] >= X[5] || mx[1] <= Y[0] || mn[1] >= Y[5]) { fc_.clipOut++; continue; }
        cross = !((mn[0] >= X[2] && mx[0] <= X[3] && mn[1] >= Y[1] && mx[1] <= Y[4]) || (mn[0] >= X[1] && mx[0] <= X[4] && mn[1] >= Y[2] && mx[1] <= Y[3]));
        // (uno que cruza cuenta aunque vin lo descarte: así los demás salen por el mismo camino con y sin vin)
        if (cross) { any = true; if (!off) fc_.n9[N12_PCCROSS] += 1; } else if (!off) fc_.clipIn++;
      }
      if (off) continue;
      vis.push_back({j, r, cross});
    }
    if (vis.empty()) return;
    if (any && Z) {
      // (X_CARDV) cada polígono contra las zonas de la tarjeta (si no entra, sigue el camino de siempre)
      const bool tono = llevaTono18(g, o, mode);
      const std::vector<float> &uv = o.fina ? B->uvF : B->uv;
      corte18_.limpia();
      for (const Vis18 &v : vis) {
        const auto &pi = B->pcs[v.j];
        const float w = static_cast<float>(g.pcRef[o.spr] + v.j);
        for (uint32_t pq = o.fina ? B->finaP[v.j] : pi.p0; pq < (o.fina ? B->finaP[v.j + 1] : pi.p1); pq++) {
          const auto &pl = o.fina ? B->polysF[pq] : B->polys[pq];
          cq18_.clear();
          for (uint32_t i = 0; i < pl.n; i++) {
            const double lx = S[2] + static_cast<double>(uv[2 * (pl.v0 + i)]) * S[4], ly = S[3] + static_cast<double>(uv[2 * (pl.v0 + i) + 1]) * S[5];
            cq18_.push_back(punto18(C, m[0] * lx + m[2] * ly + m[4], m[1] * lx + m[3] * ly + m[5], w));
          }
          corta1T18(*Z, C, cq18_.data(), cq18_.size(), tono);
        }
      }
      if (emite18(g, o, mode, out)) { fc_.clipBoxes++; return; }
    }
    if (any) {
      fc_.clipBoxes++;
      std::vector<PV> (&outP)[2] = oP18_;
      std::vector<uint32_t> (&outS)[2] = oS18_;
      std::vector<PQ> &rest = pq18_[0], &col = pq18_[1], &more = pq18_[2], &down = pq18_[3], &cell = pq18_[4], &m2 = pq18_[5];
      for (int w = 0; w < 2; w++) { outP[w].clear(); outS[w].clear(); }
      for (const Vis18 &v : vis) {
        const auto &pi = B->pcs[v.j];
        const float w = static_cast<float>(g.pcRef[o.spr] + v.j);
        const std::vector<float> &uv = o.fina ? B->uvF : B->uv;
        for (uint32_t pq = o.fina ? B->finaP[v.j] : pi.p0; pq < (o.fina ? B->finaP[v.j + 1] : pi.p1); pq++) {
          const auto &pl = o.fina ? B->polysF[pq] : B->polys[pq];
          rest.clear();
          for (uint32_t i = 0; i < pl.n; i++) {
            const double lx = S[2] + static_cast<double>(uv[2 * (pl.v0 + i)]) * S[4], ly = S[3] + static_cast<double>(uv[2 * (pl.v0 + i) + 1]) * S[5];
            const double x = m[0] * lx + m[2] * ly + m[4], y = m[1] * lx + m[3] * ly + m[5];
            rest.push_back({C.ia * x + C.ic * y + C.ie, C.ib * x + C.id * y + C.iff, x, y});
          }
          // la grilla de la tarjeta (6 rectas de cada lado): la columna k está entre X[k-1] y X[k]
          for (int cx = 0; cx <= 5 && !rest.empty(); cx++) {
            cutQ(rest, 0, X[cx], col, more);
            rest.swap(more);
            if (!cx || col.empty()) continue;
            down = col;
            for (int cy = 0; cy <= 5 && !down.empty(); cy++) {
              cutQ(down, 1, Y[cy], cell, m2);
              down.swap(m2);
              if (!cy || cell.empty()) continue;
              const bool in = (cx == 3 && cy >= 2 && cy <= 4) || ((cx == 2 || cx == 4) && cy == 3);
              const int wc = in ? 0 : 1;
              fc_.clipPieces++;
              outS[wc].push_back(static_cast<uint32_t>(outP[wc].size()));
              for (const PQ &p : cell) outP[wc].push_back({static_cast<float>(p.rx), static_cast<float>(p.ry), w});
            }
          }
        }
      }
      // (si no entra en la parte del cuadro, la caja entera con sus vértices de siempre y la tarjeta en el shader, abajo)
      uint32_t ni = 0;
      for (int w = 0; w < 2; w++) for (size_t k = 0; k < outS[w].size(); k++) ni += 3 * static_cast<uint32_t>((k + 1 < outS[w].size() ? outS[w][k + 1] : outP[w].size()) - outS[w][k] - 2);
      if (fvN + outP[0].size() + outP[1].size() <= FRV && fiN + ni <= FRI) {
        for (int w = 1; w >= 0; w--) {
          if (outP[w].empty()) continue;
          uint32_t f = 0, c = 0;
          SkRect box = SkRect::MakeEmpty();
          if (!emitPolys(o, outP[w], outS[w], w ? 7u : 6u, f, c, &box) || !c) continue;
          box.offset(0, static_cast<float>(g.top));
          box.outset(1, 1);
          Item it;
          it.first = f; it.count = c; it.feat = keyOf(g, o, mode, w); it.r = box;
          out.push_back(it);
        }
        return;
      }
    }
    const uint32_t key = keyOf(g, o, mode, card && !any ? 0 : -1);
    Item cur;
    for (const Vis18 &v : vis) {
      const auto ix = g.pcI[static_cast<size_t>(o.pc0) + v.j];
      if (cur.count && cur.first + cur.count == ix.first) { cur.count += ix.second - ix.first; une(cur.r, v.r); continue; }
      if (cur.count) out.push_back(cur);
      cur = Item();
      cur.first = ix.first; cur.count = ix.second - ix.first; cur.feat = key; cur.r = v.r;
    }
    if (cur.count) out.push_back(cur);
  }
  // los tramos de una operación (en orden)
  void opItems(PostGeo &g, const OpI &o, uint32_t mode, int s, std::vector<Item> &out) {
    Engine &E = Engine::get();
    if (o.i1 <= o.i0) return;
    if (o.kind == K_LAY && o.sub >= 0 && g.sol[o.sub] && (g.res[o.sub] == R_PRE || g.sol[o.sub] >= 2)) {
      gemela18(g, o, mode, s, out);
      if (g.res[o.sub] != R_PRE) return;
    }
    {
      // (décima prueba) un elemento cuya caja (opRect, con su margen de 1 dp) queda entera fuera de la pantalla: se
      // cuenta siempre; con vscr no se recorta contra la tarjeta ni se manda. Lo que cruza el borde lo corta la GPU
      SkRect r0;
      fc_.n9[N10_POSTEL] += 1;
      if (opRect(g, o, s, r0)) {
        if (offWin(g, r0)) {
          fc_.n9[N10_POSTELOFF] += 1;
          if (E.cfg.vscr) return;
        }
      }
    }
    // (duodécima prueba, vin) lo de adentro de otro elemento que cae entero fuera de la caja de su contenedor
    vinN_ = 0;
    if (E.cfg.vin && o.kind <= K_FAN && ((o.fl >> 6) & 3u)) {
      if (vinBox(g, o)) return;
    }
    if (o.pc0 >= 0) { pieceItems(g, o, mode, s, out); return; }
    // (novena prueba, vknock) las piezas de abajo de una capa que va con la cobertura de lo de arriba
    const uint32_t kx = o.knock >= 0 && o.knock < static_cast<int>(g.knockOn.size()) && g.knockOn[o.knock] ? FT_KNOCK : 0u;
    auto keyK = [&](int card) { return keyOf(g, o, mode, card) | kx; };
    // (vsplit) el centro plano y lo de adentro de un contenedor sin máscara, si corresponde
    if (E.cfg.vsplit && !kx && o.kind <= K_K && splitItems(g, o, mode, s, out)) return;
    auto push = [&](uint32_t first, uint32_t count, uint32_t feat, const SkRect &r) {
      if (!count) return;
      Item it;
      it.first = first; it.count = count; it.feat = feat; it.r = r;
      out.push_back(it);
    };
    SkRect r = SkRect::MakeLTRB(-1e6f, -1e6f, 1e6f, 1e6f);
    if (E.cfg.vsmall && !opRect(g, o, s, r)) r = SkRect::MakeLTRB(-1e6f, -1e6f, 1e6f, 1e6f);
    const bool cardOn = E.cfg.vcardc && (o.fl & F_CARD) && !(mode & 4u);
    const bool lay = E.cfg.vlaymesh && o.kind == K_LAY && o.sub >= 0 && g.res[o.sub] == R_PRE;
    // (decimoctava prueba, X_CUBRE y X_CUBREB) la capa que se copia o el tramo desenfocado, solo donde tiene algo
    std::vector<PV> &pts = pts_;
    std::vector<uint32_t> &st = pst_;
    const bool cub = (lay || o.kind == K_LOW) && cubreOp18(g, o, s, pts, st);
    if (cub && st.empty()) return;
    if (!cardOn && !lay && !cub) { push(o.i0, o.i1 - o.i0, keyK(-1), r); return; }
    const bool ok = cub ? true : lay ? layCells(g, o, s, pts, st) : opPrims(g, o, s, pts, st);
    if (!ok) {
      if (!lay) push(o.i0, o.i1 - o.i0, keyK(-1), r);
      return;
    }
    // (sin la tarjeta: las celdas de la capa tal cual)
    auto emitAll = [&](uint32_t vk, uint32_t feat) {
      uint32_t f = 0, c = 0;
      SkRect box = SkRect::MakeEmpty();
      if (emitPolys(o, pts, st, vk, f, c, &box)) {
        box.offset(0, static_cast<float>(g.top));
        box.outset(1, 1);
        push(f, c, feat, box);
      } else if (!lay) {
        push(o.i0, o.i1 - o.i0, keyK(-1), r);
      }
    };
    if (!cardOn) { emitAll(7, keyK(-1)); return; }
    const CardF C = cardOf(g);
    if (!C.ok) { if (lay) emitAll(7, keyK(-1)); else push(o.i0, o.i1 - o.i0, keyK(-1), r); return; }
    if (conT18() && caja18(g, o, mode, C, r, !lay && !cub, out)) return;
    // a las coordenadas de la tarjeta
    std::vector<PV> &cp = cpts_;
    cp.resize(pts.size());
    double mn[2] = {1e18, 1e18}, mx[2] = {-1e18, -1e18};
    for (size_t i = 0; i < pts.size(); i++) {
      const double x = pts[i].x, y = pts[i].y;
      cp[i] = {static_cast<float>(C.ia * x + C.ic * y + C.ie), static_cast<float>(C.ib * x + C.id * y + C.iff), pts[i].w};
      mn[0] = std::min(mn[0], static_cast<double>(cp[i].x)); mn[1] = std::min(mn[1], static_cast<double>(cp[i].y));
      mx[0] = std::max(mx[0], static_cast<double>(cp[i].x)); mx[1] = std::max(mx[1], static_cast<double>(cp[i].y));
    }
    const double *X = C.X, *Y = C.Y;
    // entera fuera: no se dibuja
    if (mx[0] <= X[0] || mn[0] >= X[5] || mx[1] <= Y[0] || mn[1] >= Y[5]) { fc_.clipOut++; return; }
    // entera en el centro (en uno de los dos brazos de la cruz que no necesita la tarjeta): sin la tarjeta
    if ((mn[0] >= X[2] && mx[0] <= X[3] && mn[1] >= Y[1] && mx[1] <= Y[4]) || (mn[0] >= X[1] && mx[0] <= X[4] && mn[1] >= Y[2] && mx[1] <= Y[3])) {
      fc_.clipIn++;
      if (lay || cub) emitAll(6, keyK(0));
      else push(o.i0, o.i1 - o.i0, keyK(0), r);
      return;
    }
    // cruza el borde: cada polígono contra cada pedazo
    double pr[11][4];
    bool pc[11];
    pieces(C, pr, pc);
    std::vector<PV> (&outP)[2] = oP18_;
    std::vector<uint32_t> (&outS)[2] = oS18_;
    std::vector<PV> &poly = oA18_, &clipped = oB18_;
    for (int w = 0; w < 2; w++) { outP[w].clear(); outS[w].clear(); }
    for (size_t k = 0; k < st.size(); k++) {
      const size_t e = k + 1 < st.size() ? st[k + 1] : cp.size();
      poly.assign(cp.begin() + static_cast<long>(st[k]), cp.begin() + static_cast<long>(e));
      double a0 = 1e18, b0 = 1e18, a1 = -1e18, b1 = -1e18;
      for (auto &p : poly) { a0 = std::min(a0, static_cast<double>(p.x)); a1 = std::max(a1, static_cast<double>(p.x)); b0 = std::min(b0, static_cast<double>(p.y)); b1 = std::max(b1, static_cast<double>(p.y)); }
      for (int q = 0; q < 11; q++) {
        const double *R = pr[q];
        if (R[2] <= R[0] || R[3] <= R[1]) continue;
        if (a1 <= R[0] || a0 >= R[2] || b1 <= R[1] || b0 >= R[3]) continue;
        if (a0 >= R[0] && a1 <= R[2] && b0 >= R[1] && b1 <= R[3]) clipped = poly;
        else clipRect(poly, R[0], R[1], R[2], R[3], clipped);
        if (clipped.empty()) continue;
        const int w = pc[q] ? 1 : 0;
        outS[w].push_back(static_cast<uint32_t>(outP[w].size()));
        for (auto &p : clipped) outP[w].push_back({static_cast<float>(C.a * p.x + C.c * p.y + C.e), static_cast<float>(C.b * p.x + C.d * p.y + C.f), p.w});
        fc_.clipPieces++;
      }
    }
    fc_.clipBoxes++;
    for (int w = 1; w >= 0; w--) {
      if (outP[w].empty()) continue;
      uint32_t f = 0, c = 0;
      SkRect box = SkRect::MakeEmpty();
      if (!emitPolys(o, outP[w], outS[w], w ? 7u : 6u, f, c, &box)) {
        // (no entra en la parte del cuadro: la operación entera, con la tarjeta)
        if (!lay) push(o.i0, o.i1 - o.i0, keyK(-1), r);
        break;
      }
      box.offset(0, static_cast<float>(g.top));
      box.outset(1, 1);
      push(f, c, keyK(w), box);
    }
  }
  // ---------- (novena prueba, vsplit) cada pedazo con el programa más barato ----------
  // un polígono convexo recortado contra otro convexo (cualquier sentido)
  static void clipConvex(const std::vector<PV> &in, const std::vector<PV> &clip, std::vector<PV> &out) {
    double sa = 0;
    for (size_t i = 0; i < clip.size(); i++) {
      const PV &a = clip[i], &b = clip[(i + 1) % clip.size()];
      sa += static_cast<double>(a.x) * b.y - static_cast<double>(b.x) * a.y;
    }
    const double sg = sa >= 0 ? 1 : -1;
    if (corta18P(in.data(), in.size(), clip.size(), [&](size_t e, const PV &p) -> double {
          const PV &c0 = clip[e], &c1 = clip[e + 1 < clip.size() ? e + 1 : 0];
          return sg * ((static_cast<double>(c1.x) - c0.x) * (p.y - c0.y) - (static_cast<double>(c1.y) - c0.y) * (p.x - c0.x));
        }, out)) return;
    std::vector<PV> a = in, b;
    for (size_t e = 0; e < clip.size() && !a.empty(); e++) {
      const PV &c0 = clip[e], &c1 = clip[(e + 1) % clip.size()];
      auto val = [&](const PV &p) { return sg * ((static_cast<double>(c1.x) - c0.x) * (p.y - c0.y) - (static_cast<double>(c1.y) - c0.y) * (p.x - c0.x)); };
      b.clear();
      for (size_t i = 0; i < a.size(); i++) {
        const PV &P0 = a[i], &P1 = a[(i + 1) % a.size()];
        const double v0 = val(P0), v1 = val(P1);
        if (v0 >= 0) b.push_back(P0);
        if ((v0 >= 0) != (v1 >= 0)) {
          const double t = v0 / (v0 - v1);
          b.push_back({static_cast<float>(P0.x + (P1.x - P0.x) * t), static_cast<float>(P0.y + (P1.y - P0.y) * t), static_cast<float>(P0.w + (P1.w - P0.w) * t)});
        }
      }
      a.swap(b);
    }
    out = a.size() >= 3 ? a : std::vector<PV>();
  }
  static double polyArea(const PV *p, size_t n) {
    double a = 0;
    for (size_t i = 0; i < n; i++) a += static_cast<double>(p[i].x) * p[(i + 1) % n].y - static_cast<double>(p[(i + 1) % n].x) * p[i].y;
    return std::abs(a) * 0.5;
  }
  // la tarjeta de una operación en este cuadro: 2 no tiene; -1 entera fuera; 0 entera en el centro (sin la tarjeta); 1 cruza
  int cardState(PostGeo &g, const OpI &o, uint32_t mode, int s) {
    if (!((o.fl & F_CARD) && !(mode & 4u))) return 2;
    if (!opPrims(g, o, s, pts_, pst_)) return 1;
    const CardF C = cardOf(g);
    if (!C.ok) return 1;
    double mn[2] = {1e18, 1e18}, mx[2] = {-1e18, -1e18};
    for (const PV &p : pts_) {
      const double x = C.ia * p.x + C.ic * p.y + C.ie, y = C.ib * p.x + C.id * p.y + C.iff;
      mn[0] = std::min(mn[0], x); mn[1] = std::min(mn[1], y); mx[0] = std::max(mx[0], x); mx[1] = std::max(mx[1], y);
    }
    const double *X = C.X, *Y = C.Y;
    if (mx[0] <= X[0] || mn[0] >= X[5] || mx[1] <= Y[0] || mn[1] >= Y[5]) return -1;
    if ((mn[0] >= X[2] && mx[0] <= X[3] && mn[1] >= Y[1] && mx[1] <= Y[4]) || (mn[0] >= X[1] && mx[0] <= X[4] && mn[1] >= Y[2] && mx[1] <= Y[3])) return 0;
    return 1;
  }
  // el centro opaco de una caja (occUV) en las coordenadas del post
  bool centerOf(PostGeo &g, const OpI &o, std::vector<PV> &poly) {
    Prog &P = *g.P;
    poly.clear();
    if (o.occ != 2 || o.node < 0 || o.spr < 0) return false;
    const float *S = P.SPR.data() + o.spr * SS;
    if (bpm()[static_cast<uint32_t>(S[0]) & 0xFFFF] == NONE) return false;
    const float *ne = g.ne + o.node * ST;
    for (size_t i = 2; i + 1 < o.occUV.size(); i += 2) {
      const double lx = S[2] + o.occUV[i] * S[4], ly = S[3] + o.occUV[i + 1] * S[5];
      poly.push_back({static_cast<float>(ne[0] * lx + ne[2] * ly + ne[4]), static_cast<float>(ne[1] * lx + ne[3] * ly + ne[5]), 1});
    }
    return poly.size() >= 3;
  }
  // Una caja de un canal con centro: el centro primero, con el programa plano (color sólido) y escribiendo su profundidad,
  // y después la caja entera con la prueba estricta. Lo de adentro de un contenedor con centro: lo que cae en el centro
  // del contenedor, sin la máscara (y escribiendo su profundidad), y después la caja entera con la máscara y la prueba
  // estricta; si cae entera fuera de la caja del contenedor, no se dibuja. Solo pedazos grandes; las que cruzan la tarjeta
  // quedan como con vcardc. Devuelve false si no hizo nada (sigue el camino de siempre).
  bool splitItems(PostGeo &g, const OpI &o, uint32_t mode, int s, std::vector<Item> &out) {
    Engine &E = Engine::get();
    const auto t0 = Clock::now();
    const int ncl = static_cast<int>((o.fl >> 6) & 3u) - static_cast<int>(mode & 3u);
    const bool flatC = o.occ == 2 && (o.fl & F_A8) && ncl <= 0;
    const bool maskC = ncl == 1 && (mode & 3u) == 0 && o.ctrOf >= 0;
    if (!flatC && !maskC) return false;
    const int cs = cardState(g, o, mode, s);
    if (cs == 1) { fc_.n9[N9_SPLITMS] += msSince(t0); return false; }
    if (cs == -1) { fc_.clipOut++; fc_.n9[N9_SPLITMS] += msSince(t0); return true; }
    const int cardArg = cs == 0 ? 0 : -1;
    const double dpr = E.dpr;
    const double minA = 4096 / (dpr * dpr);  // (un pedazo se separa si tiene al menos 64 × 64 px)
    std::vector<PV> center, inP;
    std::vector<uint32_t> inS;
    bool useFlat = false, useIn = false;
    double flatA = 0;
    if (flatC && centerOf(g, o, center)) {
      flatA = polyArea(center.data(), center.size());
      useFlat = flatA >= minA;
    }
    if (maskC) {
      const OpI &ct = g.ops[o.ctrOf];
      std::vector<PV> cc, cbox, piece;
      Prog &P = *g.P;
      if (centerOf(g, ct, cc) && ct.node >= 0) {
        const float *S = P.SPR.data() + ct.spr * SS;
        const float *ne = g.ne + ct.node * ST;
        auto put = [&](float u, float v) {
          const double lx = S[2] + u * S[4], ly = S[3] + v * S[5];
          cbox.push_back({static_cast<float>(ne[0] * lx + ne[2] * ly + ne[4]), static_cast<float>(ne[1] * lx + ne[3] * ly + ne[5]), 1});
        };
        put(0, 0); put(1, 0); put(1, 1); put(0, 1);
        if (opPrims(g, o, s, pts_, pst_)) {
          // (entera fuera de la caja del contenedor: cobertura 0)
          double ox0 = 1e18, oy0 = 1e18, ox1 = -1e18, oy1 = -1e18, bx0 = 1e18, by0 = 1e18, bx1 = -1e18, by1 = -1e18;
          for (const PV &p : pts_) { ox0 = std::min(ox0, (double)p.x); ox1 = std::max(ox1, (double)p.x); oy0 = std::min(oy0, (double)p.y); oy1 = std::max(oy1, (double)p.y); }
          for (const PV &p : cbox) { bx0 = std::min(bx0, (double)p.x); bx1 = std::max(bx1, (double)p.x); by0 = std::min(by0, (double)p.y); by1 = std::max(by1, (double)p.y); }
          if (ox1 <= bx0 - 1 || ox0 >= bx1 + 1 || oy1 <= by0 - 1 || oy0 >= by1 + 1) {
            fc_.n9[N9_SPLITOUT] += 1;
            fc_.n9[N9_SPLITMS] += msSince(t0);
            return true;
          }
          double inA = 0;
          for (size_t k = 0; k < pst_.size(); k++) {
            const size_t e = k + 1 < pst_.size() ? pst_[k + 1] : pts_.size();
            std::vector<PV> poly(pts_.begin() + static_cast<long>(pst_[k]), pts_.begin() + static_cast<long>(e));
            clipConvex(poly, cc, piece);
            if (piece.empty()) continue;
            const double a = polyArea(piece.data(), piece.size());
            if (a < minA / 4) continue;
            inS.push_back(static_cast<uint32_t>(inP.size()));
            inP.insert(inP.end(), piece.begin(), piece.end());
            inA += a;
          }
          useIn = inA >= minA;
        }
      }
    }
    if (!useFlat && !useIn) { fc_.n9[N9_SPLITMS] += msSince(t0); return false; }
    fc_.n9[N9_SPLITBOX] += 1;
    auto pushIt = [&](uint32_t first, uint32_t count, uint32_t feat, SkRect box) {
      box.offset(0, static_cast<float>(g.top));
      box.outset(1, 1);
      Item it;
      it.first = first; it.count = count; it.feat = feat; it.r = box;
      out.push_back(it);
    };
    bool ctrDone = false;
    if (useFlat) {
      uint32_t f = 0, c = 0;
      SkRect box = SkRect::MakeEmpty();
      const std::vector<uint32_t> st0 = {0};
      if (emitPolys(o, center, st0, 6, f, c, &box)) {
        pushIt(f, c, (1u << SRC_SOLID) | FT_EXACT_ | FT_CTR, box);
        fc_.n9[N9_SPLITCTR] += 1;
        fc_.n9[N9_SPLITPC] += 1;
        fc_.n9[N9_SPLITSOLID] += flatA / (E.vw * E.vh);
        ctrDone = true;
      }
    }
    if (useIn) {
      uint32_t f = 0, c = 0;
      SkRect box = SkRect::MakeEmpty();
      if (emitPolys(o, inP, inS, 6, f, c, &box)) {
        pushIt(f, c, keyOf(g, o, mode | 1u, cardArg) | FT_CTR | (ctrDone ? FT_STRICT : 0u), box);
        fc_.n9[N9_SPLITIN] += 1;
        fc_.n9[N9_SPLITPC] += static_cast<double>(inS.size());
        ctrDone = true;
      }
    }
    // la caja entera, con la prueba estricta (lo ya pintado de este elemento no se vuelve a pintar)
    SkRect r = SkRect::MakeLTRB(-1e6f, -1e6f, 1e6f, 1e6f);
    if (opRect(g, o, s, r)) {}
    Item it;
    it.first = o.i0; it.count = o.i1 - o.i0; it.feat = keyOf(g, o, mode, cardArg) | (ctrDone ? FT_STRICT : 0u); it.r = r;
    out.push_back(it);
    if (cs == 0) fc_.clipIn++;
    fc_.n9[N9_SPLITMS] += msSince(t0);
    return true;
  }
  // (vsmall) juntar los tramos de la misma clave: uno se adelanta hasta el último de su clave si no se toca con nada de
  // lo que se dibuja entre medio (con los rects en pantalla, como reord)
  static bool hits(const SkRect &a, const SkRect &b) {
    return a.fLeft < b.fRight && b.fLeft < a.fRight && a.fTop < b.fBottom && b.fTop < a.fBottom;
  }
  // (decimoctava prueba, paso de CPU: los grupos, encadenados dentro de una sola lista)
  struct Gr18 { uint32_t f; int ini, fin; SkRect u; };
  std::vector<Gr18> gr18_;
  std::vector<int> sig18_;
  std::vector<Item> ord18_;
  void reorder(std::vector<Item> &v, size_t a, size_t b) {
    if (b - a < 3) return;
    constexpr int LOOK = 32;
    gr18_.clear();
    sig18_.assign(b - a, -1);
    for (size_t i = a; i < b; i++) {
      const Item &x = v[i];
      const int n = static_cast<int>(gr18_.size()), yo = static_cast<int>(i - a);
      int j = -1;
      for (int q = n - 1; q >= 0 && q >= n - LOOK; q--)
        if (gr18_[q].f == x.feat) { j = q; break; }
      bool ok = j >= 0;
      for (int q = j + 1; ok && q < n; q++) {
        if (!hits(gr18_[q].u, x.r)) continue;
        for (int y = gr18_[q].ini; y >= 0; y = sig18_[y])
          if (hits(v[a + y].r, x.r)) { ok = false; break; }
      }
      if (ok) {
        sig18_[gr18_[j].fin] = yo;
        gr18_[j].fin = yo;
        une(gr18_[j].u, x.r);
      } else {
        gr18_.push_back({x.feat, yo, yo, x.r});
      }
    }
    ord18_.assign(v.begin() + static_cast<long>(a), v.begin() + static_cast<long>(b));
    size_t o = a;
    for (const Gr18 &B : gr18_)
      for (int y = B.ini; y >= 0; y = sig18_[y]) v[o++] = ord18_[y];
  }
  // los tramos de una lista de Seg (en orden); los que empiezan una capa armada antes quedan como marca
  // (las cajas partidas están repartidas por la memoria: se piden un par de operaciones antes)
  static void antes18(const PostGeo &g, size_t q, size_t b) {
    const Prog &P = *g.P;
    if (q + 3 < b && g.ops[q + 3].pc0 >= 0) __builtin_prefetch(P.BX[g.ops[q + 3].spr].get());
    if (q + 1 < b && g.ops[q + 1].pc0 >= 0) {
      const OpI &o = g.ops[q + 1];
      const BoxG *B = P.BX[o.spr].get();
      if (B) { __builtin_prefetch(B->pcs.data()); __builtin_prefetch(g.pcI.data() + o.pc0); __builtin_prefetch(o.fina ? static_cast<const void *>(B->uvF.data()) : static_cast<const void *>(B->uv.data())); }
    }
  }
  void segItems(std::vector<Seg> &segs, int s, std::vector<Item> &out) {
    Engine &E = Engine::get();
    out.clear();
    size_t start = 0;
    auto close = [&]() {
      if (E.cfg.vsmall) reorder(out, start, out.size());
      start = out.size();
    };
    for (size_t k = 0; k < segs.size(); k++) {
      const Seg &sg = segs[k];
      if (sg.t >= 3) {
        close();
        Item m;
        m.mark = static_cast<int>(k);
        out.push_back(m);
        start = out.size();
        continue;
      }
      if (sg.t != 0 || !sg.g) continue;
      PostGeo &g = *sg.g;
      auto [a, b] = opsIn(g, sg.first, sg.count);
      const size_t o0 = out.size(), f0 = fvAt_.size();
      for (size_t q = a; q < b; q++) {
        const size_t w0 = out.size();
        if (vertOn_) antes18(g, q, b);
        opItems(g, g.ops[q], sg.mode, s, out);
        for (size_t w = w0; w < out.size(); w++) if (!out[w].gem) { out[w].g = &g; out[w].o = &g.ops[q]; out[w].mode = sg.mode; }
      }
      // (decimosexta prueba) los vértices y los pedazos que se mandan
      for (size_t q = o0; q < out.size(); q++) if (out[q].first < FRI0) countGeo(g, out[q].first, out[q].first + out[q].count, fc_.verts16, fc_.polys16);
      for (size_t q = f0; q < fvAt_.size(); q++) { fc_.verts16 += fvAt_[q][1]; fc_.polys16 += fvAt_[q][2]; }
    }
    close();
    // (los seguidos de la misma clave y con índices seguidos, en uno)
    size_t w = 0;
    for (size_t i = 0; i < out.size(); i++) {
      if (vertOn_) { w = out.size(); break; }  // (X_VERT: se juntan al escribir sus vértices)
      if (w > 0 && out[i].mark < 0 && out[w - 1].mark < 0 && out[w - 1].feat == out[i].feat && out[w - 1].first + out[w - 1].count == out[i].first) {
        out[w - 1].count += out[i].count;
        une(out[w - 1].r, out[i].r);  // (vritmo: el rect de lo que toca una parte sale de acá)
        continue;
      }
      out[w++] = out[i];
    }
    out.resize(w);
    fc_.items += static_cast<int>(w);
    for (const Item &it : out) if (it.mark < 0) fc_.n9[N12_IDX] += it.count;
  }
  void buildItems(int s) {
    fvN = fiN = 0;
    gemN_ = 0;
    fvAt_.clear();
    frS = s;
    vertOn_ = puede18();
    if (!vertOn_ && x18(X_VERT) && fno % 120 == 7)
      __android_log_print(ANDROID_LOG_WARN, "soulnet", "X_VERT no se puede usar: juego %d (%s), minimos %d, plano %d, items %d, din %.3f, fijo %d", P_.juego, juego18_.c_str(),
                          P_.minimos(P_.juego) ? 1 : 0, arr[0].plano ? 1 : 0, itemPath() ? 1 : 0, dynSc, static_cast<int>(fixCur));
    parte18_ = vertOn_ && sirveP18();
    if (parte18_) cpuv_ = false;
    for (uint32_t &c : cub18_) c = 0;
    msCub_ = 0;
    mainItems.clear();
    preItems.assign(preRounds.size(), {});
    if (!itemPath()) return;
    if (!parte18_) segItems(mainSegs, s, mainItems);
    for (size_t r = 0; r < preRounds.size(); r++) segItems(preRounds[r], s, preItems[r]);
    for (RPaint &R : ritPaints_) segItems(R.segs, s, R.items);
  }

  // ---------- (octava prueba, vocc) los centros opacos ----------
  // Los de los posts, en cada cuadro (de adelante hacia atrás): el abanico de las figuras sólidas sin su borde y el
  // polígono que encontró el armado en las cajas (figuras desenfocadas e imágenes), si la opacidad final del elemento es
  // 1 en este cuadro. (El diseño los colapsa en el shader de vértices; acá se arman en el hilo de render, que sobra.)
  // Con la tarjeta, el centro se recorta a lo que la tarjeta no toca. Después, los del Fondo (Chunk::occ).
  int occFirst8 = -1, occN8 = 0;
  std::vector<std::array<uint32_t, 3>> fvAt_;  // (por lo que arma emitPolys: su primer índice, sus vértices y sus polígonos)
  void buildOcc(int s) {
    Engine &E = Engine::get();
    (void)s;
    occFirst8 = static_cast<int>(dv.size());
    auto tri = [&](float x0, float y0, float x1, float y1, float x2, float y2, uint32_t seq) {
      const float X[3] = {x0, x1, x2}, Y[3] = {y0, y1, y2};
      for (int k = 0; k < 3; k++) {
        vkc::DV v{};
        v.pos[0] = X[k]; v.pos[1] = Y[k];
        v.info[3] = seq;
        dv.push_back(v);
      }
    };
    // (decimosexta prueba) cada malla interior se dibuja triángulo por triángulo desde su centro: no siempre es convexa
    std::vector<PV> core, cp, t3, clipped;
    const double minA = snmesh::CORE_MIN / (static_cast<double>(E.dpr) * E.dpr);
    for (int vi = static_cast<int>(vis.size()) - 1; vi >= 0; vi--) {
      PostGeo &g = *vis[vi];
      if (g.inst) continue;
      CardF C;
      bool cardDone = false;
      for (int q = static_cast<int>(g.ops.size()) - 1; q >= 0; q--) {
        const OpI &o = g.ops[q];
        if ((o.occ != 1 && o.occ != 2) || !opaque16(g, o)) continue;
        if (o.occ == 1) {
          const Obj &ob = g.P->objs[o.spr];
          const float *m = matOf(g, o);
          if (std::fabs(static_cast<double>(m[0]) * m[3] - static_cast<double>(m[1]) * m[2]) * ob.bw * ob.bh < minA) continue;
        }
        if (!coreOf16(g, o, core)) continue;
        SkRect b = SkRect::MakeLTRB(1e9f, 1e9f, -1e9f, -1e9f);
        for (auto &p : core) { b.fLeft = std::min(b.fLeft, p.x); b.fRight = std::max(b.fRight, p.x); b.fTop = std::min(b.fTop, p.y); b.fBottom = std::max(b.fBottom, p.y); }
        if (b.fRight <= 0 || b.fLeft >= E.vw || b.fBottom + g.top <= 0 || b.fTop + g.top >= E.vh) continue;
        const uint32_t seq = g.seqBase + static_cast<uint32_t>(o.k) + 1;
        const size_t n = core.size() - 1;
        const float top = static_cast<float>(g.top);
        bool whole = !(o.fl & F_CARD);
        if (!whole) {
          // (a lo que la tarjeta no toca: la cruz del centro)
          if (!cardDone) { C = cardOf(g); cardDone = true; }
          if (!C.ok) continue;
          cp.clear();
          double a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9;
          for (auto &p : core) {
            cp.push_back({static_cast<float>(C.ia * p.x + C.ic * p.y + C.ie), static_cast<float>(C.ib * p.x + C.id * p.y + C.iff), 1});
            a0 = std::min<double>(a0, cp.back().x); a1 = std::max<double>(a1, cp.back().x); b0 = std::min<double>(b0, cp.back().y); b1 = std::max<double>(b1, cp.back().y);
          }
          if (a1 <= C.X[1] || a0 >= C.X[4] || b1 <= C.Y[1] || b0 >= C.Y[4]) continue;
          whole = (a0 >= C.X[2] && a1 <= C.X[3] && b0 >= C.Y[1] && b1 <= C.Y[4]) || (a0 >= C.X[1] && a1 <= C.X[4] && b0 >= C.Y[2] && b1 <= C.Y[3]);
        }
        const size_t at = dv.size();
        for (size_t i = 1; i <= n; i++) {
          const size_t j = i % n + 1;
          if (whole) { tri(core[0].x, core[0].y + top, core[i].x, core[i].y + top, core[j].x, core[j].y + top, seq); continue; }
          t3 = {cp[0], cp[i], cp[j]};
          // (los dos brazos, el segundo sin la parte del primero)
          const double R[3][4] = {{C.X[2], C.Y[1], C.X[3], C.Y[4]}, {C.X[1], C.Y[2], C.X[2], C.Y[3]}, {C.X[3], C.Y[2], C.X[4], C.Y[3]}};
          for (const auto &r : R) {
            clipRect(t3, r[0], r[1], r[2], r[3], clipped);
            for (size_t k = 1; k + 1 < clipped.size(); k++) {
              const PV *v3[3] = {&clipped[0], &clipped[k], &clipped[k + 1]};
              float X[3], Y[3];
              for (int z = 0; z < 3; z++) { X[z] = static_cast<float>(C.a * v3[z]->x + C.c * v3[z]->y + C.e); Y[z] = static_cast<float>(C.b * v3[z]->x + C.d * v3[z]->y + C.f + g.top); }
              tri(X[0], Y[0], X[1], Y[1], X[2], Y[2], seq);
            }
          }
        }
        if (dv.size() == at) continue;
        fc_.occN++;
        w16_.cores++;
      }
    }
    // el Fondo (los elementos de atrás hacia adelante en chunks; acá al revés)
    for (int k = static_cast<int>(fondoOcc.size()) - 1; k >= 0; k--) {
      const auto &F = fondoOcc[k];
      for (size_t i = 0; i + 2 < F.second.size(); i += 3) tri(F.second[i].fX, F.second[i].fY, F.second[i + 1].fX, F.second[i + 1].fY, F.second[i + 2].fX, F.second[i + 2].fY, F.first);
      if (!F.second.empty()) fc_.occN++;
    }
    occN8 = static_cast<int>(dv.size()) - occFirst8;
    if (occN8 <= 0) occFirst8 = -1;
  }
  // (los centros del Fondo de este cuadro: el orden de pintado + 1 de su elemento y sus triángulos)
  std::vector<std::pair<uint32_t, std::vector<SkPoint>>> fondoOcc;

  // ---------- (decimotercera prueba, vplaca) la placa de un post sin armar ----------
  // El rectángulo de la tarjeta, con su radio, su inclinación y su borde, de un solo color (card.js): anillos que no se
  // superponen, con el antialias de 1 px afuera y entre el borde y el relleno. Va después del Fondo y antes de los posts.
  struct PlateI { int i; double top, H, op; };
  std::vector<PlateI> plates_;
  void drawPlates() {
    Engine &E = Engine::get();
    constexpr int PLW = 9, NA = 10;
    const uint32_t first = static_cast<uint32_t>(dv.size());
    for (const PlateI &pl : plates_) {
      if ((static_cast<size_t>(pl.i) + 1) * PLW > E.plates.size()) continue;
      const float *q = E.plates.data() + static_cast<size_t>(pl.i) * PLW;
      const double W = E.vw - 2 * E.side, H = pl.H;
      if (W <= 0 || H <= 0) continue;
      const double R = std::max(0.0, std::min<double>(q[0], std::min(W, H) / 2)), h = 0.5 / E.dpr;
      const double an = q[1] * 3.14159265358979323846 / 180, cs = std::cos(an), sn = std::sin(an);
      const double bw = q[7] >= 0 ? std::min<double>(q[2], std::min(W, H) / 2) : 0;
      const uint32_t bc = q[7] >= 0 ? static_cast<uint32_t>(q[7]) : 0;
      const float op = static_cast<float>(pl.op), fa = q[6] * op;
      const float fill[4] = {q[3] / 255 * fa, q[4] / 255 * fa, q[5] / 255 * fa, fa};
      const float bord[4] = {static_cast<float>((bc >> 16) & 255) / 255 * op, static_cast<float>((bc >> 8) & 255) / 255 * op, static_cast<float>(bc & 255) / 255 * op, op};
      const float *outer = bw > 0 ? bord : fill;
      const float none[4] = {0, 0, 0, 0};
      struct P2 { double x, y; };
      auto contour = [&](double in) {
        std::vector<P2> c;
        const double r = std::max(0.0, R - in), w = W / 2 - in, g = H / 2 - in;
        for (int k = 0; k < 4; k++) {
          const double sx = k == 0 || k == 3 ? 1 : -1, sy = k < 2 ? 1 : -1;
          for (int a = 0; a <= NA; a++) {
            const double t = (k + static_cast<double>(a) / NA) * 1.5707963267948966;
            const double x = sx * (w - r) + r * std::cos(t), y = sy * (g - r) + r * std::sin(t);
            c.push_back({E.side + W / 2 + cs * x - sn * y, pl.top + H / 2 + sn * x + cs * y});
          }
        }
        return c;
      };
      auto put = [&](const P2 &p, const float *c) {
        vkc::DV v{};
        v.pos[0] = static_cast<float>(p.x); v.pos[1] = static_cast<float>(p.y);
        for (int k = 0; k < 4; k++) v.col[k] = c[k];
        v.info[0] = SRC_SOLID;
        v.info[3] = SEQ0 - 1;
        dv.push_back(v);
      };
      auto ring = [&](const std::vector<P2> &a, const float *ca, const std::vector<P2> &b, const float *cb) {
        for (size_t i = 0; i < a.size(); i++) {
          const size_t j = (i + 1) % a.size();
          put(a[i], ca); put(a[j], ca); put(b[j], cb);
          put(a[i], ca); put(b[j], cb); put(b[i], cb);
        }
      };
      std::vector<P2> in = contour(h);
      ring(contour(-h), none, in, outer);
      if (bw > 2 * h) {
        const std::vector<P2> b0 = contour(bw - h), b1 = contour(bw + h);
        ring(in, bord, b0, bord);
        ring(b0, bord, b1, fill);
        in = b1;
      }
      const P2 c{E.side + W / 2, pl.top + H / 2};
      for (size_t i = 0; i < in.size(); i++) { put(c, fill); put(in[i], fill); put(in[(i + 1) % in.size()], fill); }
      fc_.n9[N13_PLATE] += 1;
    }
    const uint32_t n = static_cast<uint32_t>(dv.size()) - first;
    if (n) fondoCmds.push_back({0, first, n, 0});
  }

  // ---------- el Fondo ----------
  static bool timeDep(const MEl &f) {
    for (int k = 0; k < f.nsets; k++) {
      const AnimSet &s = f.sets[k];
      for (int a = 0; a < s.n; a++)
        if (static_cast<int>(s.list[a * AS + 1]) != BY_SCROLL) return true;
    }
    return false;
  }
  bool subtreeTime(const MEl &f) {
    Engine &E = Engine::get();
    if (timeDep(f)) return true;
    for (int k = f.kidsOff; k < f.kidsOff + f.kidsN; k++)
      if (subtreeTime(E.mels_[k])) return true;
    return false;
  }
  static void colOf(uint32_t c, float *o) {
    const float a = static_cast<float>((c >> 24) & 255) / 255;
    o[0] = static_cast<float>((c >> 16) & 255) / 255 * a;
    o[1] = static_cast<float>((c >> 8) & 255) / 255 * a;
    o[2] = static_cast<float>(c & 255) / 255 * a;
    o[3] = a;
  }
  // una caja (o un abanico) armada en la CPU, como triángulos: tex en px de su textura (tw, th)
  void addPrim(Chunk &C, const Prim &pr, uint32_t src, uint32_t layer, float tw, float th, float hue, bool fan) {
    for (uint16_t ix : pr.idx) {
      vkc::DV v{};
      v.pos[0] = pr.pos[ix].fX; v.pos[1] = pr.pos[ix].fY;
      v.uv[0] = pr.tex[ix].fX / tw; v.uv[1] = pr.tex[ix].fY / th;
      colOf(pr.col[ix], v.col);
      v.info[0] = src; v.info[1] = layer; v.info[2] = 0;
      v.hue = hue;
      C.v.push_back(v);
    }
    (void)fan;
  }
  // (vplaca) el último Fondo que se dibujó entero: de qué post y con qué avance del scroll
  int lastF_ = -1;
  double lastFP_ = 0;
  void fondo(const FondoAt &f0, double t, double y) {
    Engine &E = Engine::get();
    FondoAt f = f0;
    Prog *pi = E.find(f.i);
    Prog *pj = f.j >= 0 ? E.find(f.j) : nullptr;
    E.mels_.clear();
    E.mpts_.clear();
    int off = -1, cnum = 0;
    const double vh = E.vh;
    auto pOf = [&](int i) { return slotP(y, vh, E.rs[2 * i], E.rs[2 * i + 1] - E.rs[2 * i]); };
    double pI = 0, pJ = 0;
    if ((f.j < 0 || E.cfg.noMorph) && pi) {
      pI = pOf(f.i);
      E.morphList(&pi->fondo, pi, pI, nullptr, nullptr, 0, 0, off, cnum);
    } else if (f.j >= 0 && pi && pj) {
      pI = pOf(f.i); pJ = pOf(f.j);
      E.morphList(&pi->fondo, pi, pI, &pj->fondo, pj, pJ, f.t, off, cnum);
    }
    if (off < 0) {
      // (falta el Fondo de algún post. Con vplaca no desaparece: entre dos posts, si falta uno, queda quieto el del que sí
      // está; si falta el del centro, el último que se dibujó. El armado no suelta ese post; si igual no estuviera, el más
      // cercano que haya)
      fc_.n9[N13_FONDOMISS] = 1;
      Prog *q = nullptr;
      int qi = -1;
      double qp = 0;
      if (E.cfg.vplaca) {
        if (f.j >= 0 && !E.cfg.noMorph && (pi || pj)) { qi = pi ? f.i : f.j; q = pi ? pi : pj; qp = pOf(qi); }
        else if (lastF_ >= 0 && (q = E.find(lastF_))) { qi = lastF_; qp = lastFP_; }
        else {
          for (auto &kv : E.progs)
            if (qi < 0 || std::abs(kv.first - f.i) < std::abs(qi - f.i)) { qi = kv.first; q = kv.second.get(); }
          if (q) qp = std::max(-1.0, std::min(1.0, pOf(qi)));
        }
      }
      if (!q) { chunks.clear(); return; }
      f.i = qi; f.j = -1; f.t = 0;
      pi = q; pj = nullptr;
      pI = qp; pJ = 0;
      E.morphList(&q->fondo, q, qp, nullptr, nullptr, 0, 0, off, cnum);
      if (!snapping) { lastF_ = qi; lastFP_ = qp; E.fondoPost.store(qi); }
    } else if (E.cfg.vplaca && !snapping) {
      const bool second = f.j >= 0 && !E.cfg.noMorph && f.t >= 0.5;
      lastF_ = second ? f.j : f.i;
      lastFP_ = second ? pJ : pI;
      E.fondoPost.store(lastF_);
    }
    // (inc del Fondo: lo de cada elemento se rehace solo si cambió el scroll o depende del tiempo)
    // (duodécima prueba: y si cambió alguna caja de los dos posts; antes, una del Fondo que pasaba a lo completo con todo
    // quieto se quedaba en el borrador hasta el próximo movimiento)
    const double key[7] = {static_cast<double>(f.i), static_cast<double>(f.j), f.t, pI, pJ, pi ? static_cast<double>(pi->geomVer) : -1, pj ? static_cast<double>(pj->geomVer) : -1};
    bool same = std::memcmp(key, fKey, sizeof key) == 0 && static_cast<int>(chunks.size()) == cnum;
    // (en la captura todo se rehace)
    if (snapping && !snapSame_) same = false;
    if (margen18_ != x18(X_FMARGEN)) { margen18_ = !margen18_; same = false; }
    if (rec18On_ != x18(X_VERT)) { rec18On_ = !rec18On_; same = false; }
    nz18_ = 0;
    std::memcpy(fKey, key, sizeof key);
    // (decimoséptima prueba) los pasos que falten, de a una figura por cuadro; y lo desenfocado que se puede volver a usar
    if (E.cfg.vpasos) stepsPlan(f, y);
    if (stepsNew_) { same = false; stepsNew_ = false; }
    keep17(f);
    if (static_cast<int>(chunks.size()) != cnum) chunks.assign(cnum, Chunk());
    const float id[6] = {1, 0, 0, 1, 0, 0};
    const size_t lives0 = lives.size();
    const int tmp0[3] = {tmpX, tmpY, tmpRowH};
    for (int pass = 0; pass < 2; pass++) {
      liveOver_ = false;
      for (int k = 0; k < cnum; k++) {
        Chunk &C = chunks[k];
        const MEl &m = E.mels_[off + k];
        // (vquieto: una figura desenfocada en vivo que no cambió tampoco se rehace; su máscara sigue en su lugar)
        if (same && C.valid && (!C.live || E.cfg.vquieto) && (E.cfg.frozen || !subtreeTime(m))) continue;
        deCero18(C);
        C.valid = true;
        walk(C, off + k, 1, id, E.vw, E.vh, t, 1, 0, 0, true);
        fc_.fondoRe++;
      }
      // (vquieto: no entró una máscara porque quedaban las de antes: se empieza de nuevo, con la textura vacía)
      if (!liveOver_ || !liveLoad_) break;
      liveReset();
      liveLoad_ = false;
      same = false;
      lives.resize(lives0);
      tmpX = tmp0[0]; tmpY = tmp0[1]; tmpRowH = tmp0[2];
    }
    for (int k = 0; k < cnum; k++) { fc_.fLive += chunks[k].lives; fc_.fStep += chunks[k].steps; }
    for (const auto &li : lives) (li.steps ? fc_.sMade : fc_.fBlur)++;
    // armar la lista: con vlow, los tramos seguidos de cajas desenfocadas van a baja resolución
    const double dpr = E.dpr;
    const double den0 = dpr / 4;
    // (décima prueba) el Fondo desglosado (lo desenfocado en total y lo que se transforma), las figuras y las que quedan
    // enteras afuera, también de los elementos que no se rehicieron en este cuadro
    for (int q = 0; q < cnum; q++) {
      const Chunk &C = chunks[q];
      fc_.n9[N10_F_BLURALL] += C.area[0] / (E.vw * E.vh);
      fc_.n9[N10_F_MORPH] += C.areaMorph / (E.vw * E.vh);
      fc_.n9[N10_FFIG] += C.figs;
      fc_.n9[N10_FFIGOFF] += C.figsOff;
      fc_.n9[N10_FMORPHN] += C.morphN;
      mFigs_ += C.morphN;
    }
    // (con vscr, un elemento que quedó sin nada no corta un tramo)
    auto none = [&](int q) { return chunks[q].c.empty(); };
    int k = 0;
    // (X_FLISO, X_FOPACO) lo que está detrás de un rectángulo opaco que tapa la pantalla no se ve; y él, si es el primero, es
    // el color con el que se limpia
    int lleno = -1;
    if (x18(X_FLISO | X_FOPACO) && !E.cfg.vdesv)
      for (int q = 0; q < cnum; q++) if (chunks[q].lleno) lleno = q;
    if (lleno >= 0) k = lleno;
    while (k < cnum) {
      if (E.cfg.vlow && chunks[k].blurBox) {
        int e = k, nb = 0;
        double sumA = 0, minB = 1e9;
        SkRect u = SkRect::MakeEmpty();
        while (e < cnum && (chunks[e].blurBox || (E.cfg.vscr && none(e)))) {
          if (chunks[e].blurBox) {
            u.join(chunks[e].box);
            nb++;
            for (double a : chunks[e].area) sumA += a;
            minB = std::min(minB, chunks[e].minBlur);
          }
          e++;
        }
        double a0 = std::max(0.0, std::floor(static_cast<double>(u.fLeft))), b0 = std::max(0.0, std::floor(static_cast<double>(u.fTop)));
        double a1 = std::min(static_cast<double>(E.vw), std::ceil(static_cast<double>(u.fRight))), b1 = std::min(vh, std::ceil(static_cast<double>(u.fBottom)));
        // (vlowm) conviene si la suma de las áreas pasa la de la caja que lo pasa a la pantalla; la resolución, ¼ o más
        // si el desvío más chico lo pide (al menos 2,5 puntos por desvío)
        bool worth = nb >= 2;
        if (worth && E.cfg.vlowm && !(sumA > std::max(0.0, a1 - a0) * std::max(0.0, b1 - b0))) { worth = false; fc_.n9[N10_LOWNOWIN] += 1; }
        double den = den0;
        if (E.cfg.vlowm && minB < 1e8) {
          den = std::min(static_cast<double>(dpr), std::max(den0, 2.5 / minB));
          if (den > den0 * 1.0001) fc_.n9[N10_LOWDEN] += 1;
        }
        if (worth) {
          int GW = static_cast<int>(std::ceil((a1 - a0) * den)) + 2, GH = static_cast<int>(std::ceil((b1 - b0) * den)) + 2;
          int rx = -1, ry = -1;
          // (vdesv) si el Fondo entero es este tramo: con la pantalla entera, sobre un rectángulo negro opaco (la pantalla
          // empieza negra: se ve igual), para repintarlo encima de los posts desvanecidos
          bool all = E.cfg.vdesv && k == 0;
          for (int q = e; q < cnum && all; q++) all = none(q);
          if (all) {
            const int W2 = static_cast<int>(std::ceil(E.vw * den)) + 2, H2 = static_cast<int>(std::ceil(vh * den)) + 2;
            if (W2 <= lowW && H2 <= lowH) lowFondoPlace(W2, H2, rx, ry);
            else if (lowW < LOW_W || lowH < LOW_H) lowMiss = true;
            if (rx >= 0) { a0 = 0; b0 = 0; a1 = E.vw; b1 = vh; GW = W2; GH = H2; } else all = false;
          }
          if (rx < 0 && a1 > a0 && b1 > b0 && GW <= lowW && GH <= lowH) lowFondoPlace(GW, GH, rx, ry);
          if (rx < 0 && a1 > a0 && b1 > b0 && (lowW < LOW_W || lowH < LOW_H)) lowMiss = true;
          if (rx >= 0) {
            LowRun R;
            R.fondo = true;
            R.x0 = a0; R.y0 = b0; R.den = den; R.rx = rx; R.ry = ry; R.w = GW; R.h = GH;
            const uint32_t first = static_cast<uint32_t>(dv.size());
            if (all) {
              const float m = static_cast<float>(2 / den), QX[4] = {-m, E.vw + m, E.vw + m, -m}, QY[4] = {-m, -m, static_cast<float>(vh) + m, static_cast<float>(vh) + m};
              for (int c : {0, 1, 2, 0, 2, 3}) {
                vkc::DV v{};
                v.pos[0] = QX[c]; v.pos[1] = QY[c];
                v.col[3] = 1;
                v.info[0] = SRC_SOLID;
                dv.push_back(v);
              }
              desvOK_ = true;
              desvR_ = {a0, b0, den, rx, ry};
            }
            // (X_FLISO) el tramo empieza de su color, sin leer el atlas y sin mezclar: quedan los mismos bytes que hoy
            const bool lz = x18(X_FLISO) && k == lleno && !all;
            if (lz) {
              const double m = 2 / den, QX[4] = {a0 - m, a1 + m, a1 + m, a0 - m}, QY[4] = {b0 - m, b0 - m, b1 + m, b1 + m};
              for (int c : {0, 1, 2, 0, 2, 3}) {
                vkc::DV v{};
                v.pos[0] = static_cast<float>(QX[c]); v.pos[1] = static_cast<float>(QY[c]);
                std::memcpy(v.col, chunks[k].lisoC, sizeof chunks[k].lisoC);
                v.col[3] = 1;
                v.info[0] = SRC_SOLID;
                dv.push_back(v);
              }
            }
            for (int q = k + (lz ? 1 : 0); q < e; q++) dv.insert(dv.end(), chunks[q].v.begin(), chunks[q].v.end());
            for (int q = k; q < e; q++) {
              for (double a : chunks[q].area) fc_.n9[N9_F_LOW] += a / (E.vw * E.vh);
              fc_.n9[N10_F_MORPHLOW] += chunks[q].areaMorph / (E.vw * E.vh);
            }
            for (size_t q = first; q < dv.size(); q++) dv[q].info[3] = static_cast<uint32_t>(k + 1);
            R.ranges = {first, static_cast<uint32_t>(dv.size()) - first};
            const bool opaco = x18(X_FOPACO) && k == lleno && !all && a0 <= 0 && b0 <= 0 && a1 >= E.vw && b1 >= vh;
            R.opacos = lz ? 6 : opaco ? static_cast<uint32_t>(chunks[k].v.size()) : 0;
            lowRuns.push_back(R);
            // la caja que lo pasa a la pantalla
            const uint32_t cf = static_cast<uint32_t>(dv.size());
            const float X[4] = {static_cast<float>(a0), static_cast<float>(a1), static_cast<float>(a1), static_cast<float>(a0)};
            const float Y[4] = {static_cast<float>(b0), static_cast<float>(b0), static_cast<float>(b1), static_cast<float>(b1)};
            const float U[4] = {static_cast<float>(rx + 1), static_cast<float>(rx + 1 + (a1 - a0) * den), static_cast<float>(rx + 1 + (a1 - a0) * den), static_cast<float>(rx + 1)};
            const float W[4] = {static_cast<float>(ry + 1), static_cast<float>(ry + 1), static_cast<float>(ry + 1 + (b1 - b0) * den), static_cast<float>(ry + 1 + (b1 - b0) * den)};
            const int ix[6] = {0, 1, 2, 0, 2, 3};
            for (int c : ix) {
              vkc::DV v{};
              v.pos[0] = X[c]; v.pos[1] = Y[c];
              v.uv[0] = U[c] / lowW; v.uv[1] = W[c] / lowH;
              v.col[0] = v.col[1] = v.col[2] = v.col[3] = 1;
              v.info[0] = 4;  // S_LOW
              v.info[3] = static_cast<uint32_t>(k + 1);
              dv.push_back(v);
            }
            fondoCmds.push_back({0, cf, 6, 0, opaco});
            fc_.low++;
            if (snapping) snapBlur.push_back(SkIRect::MakeLTRB(static_cast<int>(a0 * dpr), static_cast<int>(b0 * dpr), static_cast<int>(std::ceil(a1 * dpr)), static_cast<int>(std::ceil(b1 * dpr))));
            k = e;
            continue;
          }
        }
      }
      if (x18(X_FLISO) && k == lleno) {
        liso18_ = true;
        std::memcpy(lisoC_, chunks[k].lisoC, sizeof lisoC_);
        k++;
        continue;
      }
      // (un elemento: sus vértices y dibujos, corridos a su lugar en dv)
      Chunk &C = chunks[k];
      const uint32_t base = static_cast<uint32_t>(dv.size());
      dv.insert(dv.end(), C.v.begin(), C.v.end());
      // (vocc: el orden de pintado del elemento, y su centro)
      for (size_t q = base; q < dv.size(); q++) dv[q].info[3] = static_cast<uint32_t>(k + 1);
      if (!C.occ.empty()) fondoOcc.push_back({static_cast<uint32_t>(k + 1), C.occ});
      for (FC c : C.c) {
        c.first += base;
        fondoCmds.push_back(c);
      }
      fc_.ana += C.ana;
      fc_.steps += C.steps;
      fc_.live += C.lives;
      for (int q = 0; q < 5; q++) fc_.n9[N9_F_BLUR + q] += C.area[q] / (E.vw * E.vh);
      if (C.lives || C.steps) fc_.n9[N9_F_LIVE] += C.area[0] / (E.vw * E.vh);
      k++;
    }
    // (diagnóstico, vkDbg 64: 10 pantallas enteras de un color casi transparente, para medir cuánto cuesta pintar una)
    if (E.cfg.vkDbg & 64) {
      for (int n = 0; n < 10; n++) {
        const uint32_t cf = static_cast<uint32_t>(dv.size());
        const float X[4] = {0, static_cast<float>(E.vw), static_cast<float>(E.vw), 0};
        const float Y[4] = {0, 0, static_cast<float>(vh), static_cast<float>(vh)};
        const int ix[6] = {0, 1, 2, 0, 2, 3};
        for (int c : ix) {
          vkc::DV v{};
          v.pos[0] = X[c]; v.pos[1] = Y[c];
          v.col[0] = v.col[1] = v.col[2] = v.col[3] = 0.01f;
          v.info[0] = 0;  // S_SOLID
          dv.push_back(v);
        }
        fondoCmds.push_back({0, cf, 6, 0});
      }
    }
  }
  // (décima prueba) entera fuera de la pantalla (W × H, dp), con 1 dp de margen para no perder un borde suavizado
  // (los elementos de los posts: con vlhalf, la pantalla y la franja por la que entra lo que se desliza)
  bool offWin(const PostGeo &g, const SkRect &b) const { return b.isEmpty() || b.fRight < -1 || b.fBottom < g.wT - 1 || b.fLeft > Engine::get().vw + 1 || b.fTop > g.wB + 1; }
  static bool offRect(const SkRect &b, double W, double H) { return b.isEmpty() || b.fRight < -1 || b.fBottom < -1 || b.fLeft > W + 1 || b.fTop > H + 1; }
  bool skippedOff_ = false;  // (softEl no armó un desenfoque en vivo por quedar afuera, con vscr)
  int lowFX = -1, lowFY = 0, lowFRowH = 0;
  void lowFondoPlace(int GW, int GH, int &rx, int &ry) {
    // (los tramos del Fondo van desde abajo de la textura, para no pisar los de los posts)
    if (lowFX < 0 || lowFX + GW > lowW) {
      if (lowFX >= 0) lowFY += lowFRowH + 2;
      lowFX = 0;
      lowFRowH = 0;
    }
    if (lowFY + GH > lowH / 2) return;
    rx = lowFX;
    ry = lowH - 1 - lowFY - GH;
    lowFX += GW + 2;
    lowFRowH = std::max(lowFRowH, GH);
  }
  // (novena prueba) el área de una lista de triángulos, dentro de la pantalla (cada triángulo, por la parte de su rect que
  // cae adentro: alcanza para el desglose)
  static double triArea(const std::vector<vkc::DV> &v, size_t a, size_t b, double W, double H) {
    double t = 0;
    for (size_t i = a; i + 2 < b; i += 3) {
      const float *p = v[i].pos, *q = v[i + 1].pos, *r = v[i + 2].pos;
      const double ar = std::abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) * 0.5;
      if (ar <= 0) continue;
      const double x0 = std::min({p[0], q[0], r[0]}), x1 = std::max({p[0], q[0], r[0]});
      const double y0 = std::min({p[1], q[1], r[1]}), y1 = std::max({p[1], q[1], r[1]});
      const double bw = x1 - x0, bh = y1 - y0;
      if (bw <= 0 || bh <= 0) continue;
      const double iw = std::max(0.0, std::min(x1, W) - std::max(x0, 0.0)), ih = std::max(0.0, std::min(y1, H) - std::max(y0, 0.0));
      t += ar * (iw * ih) / (bw * bh);
    }
    return t;
  }
  // un elemento del Fondo y lo de adentro (drawFondo), con el stencil para los recortes de lo de adentro (sd: bits puestos)
  void walk(Chunk &C, int k0, int count, const float *bm, double RW, double RH, double t, double alphaBase, double hueBase, int sd, bool top = false) {
    Engine &E = Engine::get();
    for (int k = k0; k < k0 + count; k++) {
      const MEl &f = E.mels_[k];
      if (f.op < 0.002) continue;
      const AnimOut o = animOut(f.sets, f.nsets, t);
      float M[6];
      Engine::compose(bm, f.x * RW + o.dx * RW, f.y * RH + o.dy * RH, o.rot, o.sx, o.sy, M);
      const double alpha = alphaBase * f.op * o.op;
      const bool group = f.k == K_GROUP;
      const double hue = hueBase + (group ? 0 : o.hue);
      const size_t before = C.v.size();
      if (!group && alpha >= 0.002) {
        const FEl &a = *f.a;
        if (f.geo) {
          if (f.k == K_FIG && f.soft <= 0.001) fan(C, f, M, hue, alpha);
          else if (!(f.k == K_FIG && softEl(C, f, M, RW, RH, hue, alpha))) {
            // (sin las dos cajas en el atlas no hay con qué aproximar: una figura nítida no tiene, y desaparecía mientras el
            // desenfoque era chico)
            if (f.k == K_FIG && !(hasBox(f.pa, f.a) && (!f.b || hasBox(f.pb, f.b)))) feather(C, f, M, RW, RH, hue, alpha);
            else geoApprox(C, f, M, hue, alpha);
          }
        } else if (a.tri) {
          // (vocc: una figura sólida del Fondo que no se transforma, suelta y opaca, tiene centro: su abanico sin el borde)
          fan(C, f, M, hue, alpha, top && sd == 0 && !f.b && alpha >= 254.5 / 255);
        } else if (a.sp >= 0) {
          box(C, *f.pa, a.sp, M, 1, 1, f.rgb, hue, alpha * f.alphaK);
          if (sd == 0 && a.blurEl && !f.kidsN && count == 1) {
            C.blurBox = true;
            for (size_t q = before; q < C.v.size(); q++) C.box.join(SkRect::MakeXYWH(C.v[q].pos[0], C.v[q].pos[1], 0.01f, 0.01f));
            if (f.soft > 0.001) C.minBlur = std::min(C.minBlur, (f.soft * (RW + RH)) / 8);
          }
        }
        if (top && count == 1 && sd == 0 && !f.kidsN && !f.geo && f.k == K_FIG && a.shape == 0 && C.v.size() > before && (a.tri || hasBox(f.pa, f.a)) && alpha * f.alphaK >= 254.5 / 255 && lleno18(f, M, RW, RH)) {
          float lc[4];
          colOf(argb(f.rgb[0], f.rgb[1], f.rgb[2], hue, 1), lc);
          C.lleno = true;
          std::memcpy(C.lisoC, lc, sizeof C.lisoC);
        }
      }
      // (décima prueba) lo que queda entero fuera de la pantalla (con 1 dp de margen): se cuenta siempre; con vscr, no se
      // dibuja (lo desenfocado en vivo ya no se armó: softEl). Lo de adentro de un contenedor se revisa por separado
      if (!group && (C.v.size() > before || skippedOff_)) {
        C.figs++;
        bool off = skippedOff_;
        if (!off) {
          SkRect bb = SkRect::MakeEmpty();
          for (size_t q = before; q < C.v.size(); q++) bb.join(SkRect::MakeXYWH(C.v[q].pos[0], C.v[q].pos[1], 0.01f, 0.01f));
          off = offRect(bb, E.vw, E.vh);
        }
        if (off) {
          C.figsOff++;
          if (E.cfg.vscr) {
            C.v.resize(before);
            if (sd == 0 && count == 1) { C.blurBox = false; C.box = SkRect::MakeEmpty(); C.minBlur = 1e9; }
          }
        }
        skippedOff_ = false;
        if (f.geo && C.v.size() > before) C.morphN++;
        // (vlowm) una figura desenfocada que se transforma, suelta (ni recorta ni está recortada), va a los tramos a baja
        // resolución como las quietas
        if (E.cfg.vlowm && f.geo && f.k == K_FIG && f.soft > 0.001 && sd == 0 && !f.kidsN && count == 1 && C.v.size() > before) {
          C.blurBox = true;
          for (size_t q = before; q < C.v.size(); q++) C.box.join(SkRect::MakeXYWH(C.v[q].pos[0], C.v[q].pos[1], 0.01f, 0.01f));
          C.minBlur = std::min(C.minBlur, (f.soft * (RW + RH)) / 8);
        }
      }
      // (decimoctava prueba, X_VERT) lo de adentro va recortado desde la CPU, sin stencil
      if (sd && rec18On_ && C.v.size() > before) dentro18(C, before);
      if (C.v.size() > before) C.c.push_back({sd && !rec18On_ ? 1 : 0, static_cast<uint32_t>(before), static_cast<uint32_t>(C.v.size() - before), static_cast<uint8_t>(rec18On_ ? 0 : sd)});
      if (C.v.size() > before) {
        // (novena prueba) el tipo: figura desenfocada, figura nítida, textura, texto o imagen
        const bool soft = f.k == K_FIG && f.soft > 0.001;
        const int cat = f.k == K_FIG ? (soft ? 0 : 1) : f.k == K_TEX ? 2 : f.k == K_TEXT ? 3 : 4;
        const double ar = triArea(C.v, before, C.v.size(), E.vw, E.vh);
        C.area[cat] += ar;
        if (soft && f.geo) C.areaMorph += ar;
      }
      if (f.kidsN) {
        const double kw = f.w * RW, kh = f.h * RH;
        float K[6] = {M[0], M[1], M[2], M[3], static_cast<float>(M[4] - M[0] * (kw / 2) - M[2] * (kh / 2)), static_cast<float>(M[5] - M[1] * (kw / 2) - M[3] * (kh / 2))};
        int bit = -1;
        uint32_t sf = 0, sc = 0;
        if (!group) {
          // el recorte: el polígono (o el rect del texto) en el stencil, con un bit por nivel (par-impar)
          for (int b = 0; b < 8; b++)
            if (!(sd & (1 << b))) { bit = b; break; }
          if (bit >= 0) {
            std::vector<SkPoint> pp;
            if (f.k == K_TEXT) {
              pp = {{0, 0}, {static_cast<float>(kw), 0}, {static_cast<float>(kw), static_cast<float>(kh)}, {0, static_cast<float>(kh)}};
            } else {
              int np = 0;
              const SkPoint *pts = E.ptsOf(f, np);
              for (int q = 0; q < np; q++) pp.push_back({static_cast<float>(pts[q].fX * kw), static_cast<float>(pts[q].fY * kh)});
            }
            if (rec18On_) abre18R(pp, K);
            sf = static_cast<uint32_t>(C.v.size());
            for (size_t q = 1; q + 1 < pp.size() && !rec18On_; q++) {
              for (const SkPoint &p : {pp[0], pp[q], pp[q + 1]}) {
                vkc::DV v{};
                v.pos[0] = K[0] * p.fX + K[2] * p.fY + K[4];
                v.pos[1] = K[1] * p.fX + K[3] * p.fY + K[5];
                C.v.push_back(v);
              }
            }
            sc = static_cast<uint32_t>(C.v.size()) - sf;
            if (!rec18On_) C.c.push_back({2, sf, sc, static_cast<uint8_t>(1 << bit)});
          }
        }
        walk(C, f.kidsOff, f.kidsN, K, kw, kh, t, alpha, group ? hueBase + o.hue : hueBase, bit >= 0 ? (sd | (1 << bit)) : sd);
        if (bit >= 0 && rec18On_) nz18_--;
        else if (bit >= 0) C.c.push_back({2, sf, sc, static_cast<uint8_t>(1 << bit)});  // (lo vuelve a 0)
      }
    }
  }
  // (de cero, sin soltar la memoria de sus listas)
  static void deCero18(Chunk &C) {
    auto v = std::move(C.v); auto c = std::move(C.c); auto o = std::move(C.occ);
    C = Chunk();
    v.clear(); c.clear(); o.clear();
    C.v = std::move(v); C.c = std::move(c); C.occ = std::move(o);
  }
  static Prim &deCero18(Prim &p) {
    auto a = std::move(p.pos), b = std::move(p.tex); auto c = std::move(p.idx); auto d = std::move(p.col);
    p = Prim();
    a.clear(); b.clear(); c.clear(); d.clear();
    p.pos = std::move(a); p.tex = std::move(b); p.idx = std::move(c); p.col = std::move(d);
    return p;
  }
  Prim prF18_, prC18_;
  std::vector<SkPoint> ppF18_;
  std::vector<float> pmC18_;
  void fan(Chunk &C, const MEl &f, const float *M, double hue, double alpha, bool occ = false) {
    Engine &E = Engine::get();
    int np = 0;
    const SkPoint *pts = E.ptsOf(f, np);
    std::vector<SkPoint> &pp = ppF18_;
    pp.assign(pts, pts + np);
    Prim &pr = deCero18(prF18_);
    E.buildFan(pr, M, pp, static_cast<float>(f.bw), static_cast<float>(f.bh));
    if (occ && E.cfg.vocc)
      for (int i = 0; i < np; i++) {
        const int j = (i + 1) % np;
        C.occ.push_back(pr.pos[0]); C.occ.push_back(pr.pos[1 + i]); C.occ.push_back(pr.pos[1 + j]);
      }
    Engine::colorize(pr, argb(f.rgb[0], f.rgb[1], f.rgb[2], hue, alpha));
    addPrim(C, pr, 0, 0, 1, 1, 0, true);
  }
  void box(Chunk &C, const Prog &P, int sp, const float *M, double kx, double ky, const double *rgb, double hue, double al) {
    if (sp < 0 || (sp + 1) * SS > static_cast<int>(P.SPR.size()) || al < 0.002) return;
    const float *Sp = P.SPR.data() + sp * SS;
    if (const BoxG *B = splitOf(P, sp)) {
      // (arm3) cada pedazo, con la capa y el corrimiento de su mosaico
      const float Mk[6] = {static_cast<float>(M[0] * kx), static_cast<float>(M[1] * kx), static_cast<float>(M[2] * ky), static_cast<float>(M[3] * ky), M[4], M[5]};
      const bool a8 = Sp[1] != 0;
      std::vector<float> &pm = pmC18_;
      float So[SS];
      for (const auto &pc : B->pcs) {
        const uint32_t L = bpm()[static_cast<uint32_t>(pc.page) & 0xFFFF];
        if (L == NONE) continue;
        std::memcpy(So, Sp, sizeof So);
        for (int k = 0; k < 4; k++) { So[6 + 2 * k] += pc.ox; So[7 + 2 * k] += pc.oy; }
        pm.assign(1, static_cast<float>(pc.p1 - pc.p0));
        for (uint32_t q = pc.p0; q < pc.p1; q++) {
          const auto &pl = B->polys[q];
          pm.push_back(static_cast<float>(pl.n));
          pm.insert(pm.end(), B->uv.begin() + 2 * static_cast<long>(pl.v0), B->uv.begin() + 2 * static_cast<long>(pl.v0 + pl.n));
        }
        Prim &pr = deCero18(prC18_);
        Engine::buildQuad(pr, Mk, So, &pm);
        Engine::colorize(pr, a8 ? argb(rgb[0], rgb[1], rgb[2], hue, al) : argb(255, 255, 255, 0, al));
        addPrim(C, pr, a8 ? 1 : (L & 0x80000000u) ? 6 : 2, L & 0x7FFFFFFFu, PAGE, PAGE, a8 ? 0.f : static_cast<float>(hue), false);
      }
      return;
    }
    const uint32_t L = bpm()[static_cast<uint32_t>(Sp[0]) & 0xFFFF];
    if (L == NONE) return;
    const bool a8 = Sp[1] != 0;
    float Mk[6] = {static_cast<float>(M[0] * kx), static_cast<float>(M[1] * kx), static_cast<float>(M[2] * ky), static_cast<float>(M[3] * ky), M[4], M[5]};
    const std::vector<float> *mesh = sp < static_cast<int>(P.MS.size()) && !P.MS[sp].empty() ? &P.MS[sp] : nullptr;
    Prim &pr = deCero18(prC18_);
    Engine::buildQuad(pr, Mk, Sp, mesh);
    const uint32_t src = a8 ? 1 : (L & 0x80000000u) ? 6 : 2;
    Engine::colorize(pr, a8 ? argb(rgb[0], rgb[1], rgb[2], hue, al) : argb(255, 255, 255, 0, al));
    addPrim(C, pr, src, L & 0x7FFFFFFFu, PAGE, PAGE, a8 ? 0.f : static_cast<float>(hue), false);
  }
  // la caja de un elemento está armada (con todos sus pedazos)
  template <typename PP> bool hasBox(const PP &P, const FEl *a) {
    if (!P || !a || a->sp < 0 || (a->sp + 1) * SS > static_cast<int>(P->SPR.size()) || !(a->bw > 0 && a->bh > 0)) return false;
    if (const BoxG *B = splitOf(*P, a->sp)) {
      for (const auto &pc : B->pcs) if (bpm()[static_cast<uint32_t>(pc.page) & 0xFFFF] == NONE) return false;
      return true;
    }
    return bpm()[static_cast<uint32_t>(P->SPR[static_cast<size_t>(a->sp) * SS]) & 0xFFFF] != NONE;
  }
  // Una figura apenas desenfocada: su polígono con el borde que se desvanece en una franja. Un borde recto desenfocado con
  // desvío s se parece a una rampa de 2,5 s de ancho (la misma pendiente en el medio)
  void feather(Chunk &C, const MEl &f, const float *M, double RW, double RH, double hue, double alpha) {
    Engine &E = Engine::get();
    int np = 0;
    const SkPoint *pts = E.ptsOf(f, np);
    if (np < 3) return;
    const double bw = (f.w + f.soft) * RW, bh = (f.h + f.soft) * RH, blur = (f.soft * (RW + RH)) / 8;
    const double sc = std::sqrt(std::fabs(static_cast<double>(M[0]) * M[3] - static_cast<double>(M[1]) * M[2]));
    const double d = std::max(0.5 / (E.dpr * (sc > 0 ? sc : 1)), std::min(1.253 * blur, 0.24 * std::min(bw, bh)));
    std::vector<double> X(np), Y(np), ox(np), oy(np);
    double ar = 0;
    for (int i = 0; i < np; i++) { X[i] = (pts[i].fX - 0.5) * bw; Y[i] = (pts[i].fY - 0.5) * bh; }
    for (int i = 0; i < np; i++) { const int j = (i + 1) % np; ar += X[i] * Y[j] - X[j] * Y[i]; }
    const double sg = ar < 0 ? -1 : 1;
    for (int i = 0; i < np; i++) {
      // la bisectriz de las normales de sus dos lados, hacia afuera
      const int a = (i + np - 1) % np, b = (i + 1) % np;
      double ax = Y[i] - Y[a], ay = X[a] - X[i], bx = Y[b] - Y[i], by = X[i] - X[b];
      const double la = std::max(1e-9, std::hypot(ax, ay)), lb = std::max(1e-9, std::hypot(bx, by));
      ax /= la; ay /= la; bx /= lb; by /= lb;
      const double k = 1 / std::max(0.4, 1 + ax * bx + ay * by);
      ox[i] = sg * d * (ax + bx) * k; oy[i] = sg * d * (ay + by) * k;
    }
    float col[4], none[4] = {0, 0, 0, 0};
    colOf(argb(f.rgb[0], f.rgb[1], f.rgb[2], hue, alpha), col);
    auto put = [&](double x, double y, const float *c) {
      vkc::DV v{};
      v.pos[0] = static_cast<float>(M[0] * x + M[2] * y + M[4]);
      v.pos[1] = static_cast<float>(M[1] * x + M[3] * y + M[5]);
      std::memcpy(v.col, c, sizeof v.col);
      v.info[0] = 0;  // S_SOLID
      C.v.push_back(v);
    };
    for (int i = 0; i < np; i++) {
      const int j = (i + 1) % np;
      const double ix = X[i] - ox[i], iy = Y[i] - oy[i], jx = X[j] - ox[j], jy = Y[j] - oy[j];
      const double Ix = X[i] + ox[i], Iy = Y[i] + oy[i], Jx = X[j] + ox[j], Jy = Y[j] + oy[j];
      put(0, 0, col); put(ix, iy, col); put(jx, jy, col);
      put(ix, iy, col); put(Ix, Iy, none); put(Jx, Jy, none);
      put(ix, iy, col); put(Jx, Jy, none); put(jx, jy, col);
    }
  }
  void geoApprox(Chunk &C, const MEl &f, const float *M, double hue, double alpha) {
    const FEl &a = *f.a;
    if (a.sp >= 0 && a.bw > 0 && a.bh > 0) box(C, *f.pa, a.sp, M, f.bw / a.bw, f.bh / a.bh, f.rgb, hue, alpha * f.ta * f.alphaK);
    if (f.b && f.b->sp >= 0 && f.b->bw > 0 && f.b->bh > 0) {
      const double ak = f.b->alpha ? f.alphaK * a.alpha / f.b->alpha : 1;
      box(C, *f.pb, f.b->sp, M, f.bw / f.b->bw, f.bh / f.b->bh, f.rgb, hue, alpha * f.tb * (a.k == K_TEX ? ak : 1));
    }
  }
  // Una figura desenfocada que cambia de forma: con vsoft, con su fórmula (óvalos y rectángulos) o con los pasos ya
  // desenfocados; si no, desenfocada en vivo en la GPU (como softLive, en una grilla gruesa).
  bool softEl(Chunk &C, const MEl &f, const float *M, double RW, double RH, double hue, double alpha) {
    Engine &E = Engine::get();
    const double blur = (f.soft * (RW + RH)) / 8;
    if (blur <= 0) return false;
    const double bw = (f.w + f.soft) * RW, bh = (f.h + f.soft) * RH;
    const double r = 4 * blur;
    {
      // (las que el cuadro de Skia no desenfoca en vivo por grandes, softLive, van como allá: con las cajas del atlas, geoApprox;
      //  con la fórmula se verían mejor, pero se comparan contra Skia)
      const double q = blur / 2.5;
      const double GW = std::ceil((bw + 2 * r) / q), GH = std::ceil((bh + 2 * r) / q);
      if (GW * GH > 60000 || GW > LIVE_W || GH > LIVE_H) return false;
    }
    float col[4];
    colOf(argb(f.rgb[0], f.rgb[1], f.rgb[2], hue, alpha), col);
    const double dpr = E.dpr;
    auto quad = [&](double lx, double ly, double lw, double lh, auto fill) {
      const double X[4] = {lx, lx + lw, lx + lw, lx}, Y[4] = {ly, ly, ly + lh, ly + lh};
      const int ix[6] = {0, 1, 2, 0, 2, 3};
      SkRect bb = SkRect::MakeEmpty();
      for (int c : ix) {
        vkc::DV v{};
        v.pos[0] = static_cast<float>(M[0] * X[c] + M[2] * Y[c] + M[4]);
        v.pos[1] = static_cast<float>(M[1] * X[c] + M[3] * Y[c] + M[5]);
        std::memcpy(v.col, col, sizeof col);
        fill(v, X[c], Y[c]);
        bb.join(SkRect::MakeXYWH(v.pos[0], v.pos[1], 0.01f, 0.01f));
        C.v.push_back(v);
      }
      if (snapping) {
        snapBlur.push_back(SkIRect::MakeLTRB(static_cast<int>(bb.fLeft * dpr), static_cast<int>(bb.fTop * dpr), static_cast<int>(std::ceil(bb.fRight * dpr)), static_cast<int>(std::ceil(bb.fBottom * dpr))));
        figs17_.push_back(snapBlur.back());
      }
    };
    // (X_FMARGEN) lo mismo, con un polígono convexo de adentro de la caja (en fracciones de ella)
    auto poli = [&](double lx, double ly, double lw, double lh, const std::vector<PF18> &P, auto fill) {
      SkRect bb = SkRect::MakeEmpty();
      auto pon = [&](const PF18 &p) {
        const double X = lx + p.x * lw, Y = ly + p.y * lh;
        vkc::DV v{};
        v.pos[0] = static_cast<float>(M[0] * X + M[2] * Y + M[4]);
        v.pos[1] = static_cast<float>(M[1] * X + M[3] * Y + M[5]);
        std::memcpy(v.col, col, sizeof col);
        fill(v, X, Y);
        bb.join(SkRect::MakeXYWH(v.pos[0], v.pos[1], 0.01f, 0.01f));
        C.v.push_back(v);
      };
      for (size_t i = 1; i + 1 < P.size(); i++) { pon(P[0]); pon(P[i]); pon(P[i + 1]); }
      if (snapping) {
        snapBlur.push_back(SkIRect::MakeLTRB(static_cast<int>(bb.fLeft * dpr), static_cast<int>(bb.fTop * dpr), static_cast<int>(std::ceil(bb.fRight * dpr)), static_cast<int>(std::ceil(bb.fBottom * dpr))));
        figs17_.push_back(snapBlur.back());
      }
    };
    const FEl *a = f.a, *b = f.b;
    if (E.cfg.vsoft && b && a->shape == b->shape && (a->shape == 0 || a->shape == 1)) {
      // con su fórmula: el rect (0, 0, bw, bh) o el óvalo inscripto, desenfocados con sigma = blur
      const uint32_t src = a->shape == 0 ? 9 : 10;
      quad(-bw / 2 - r, -bh / 2 - r, bw + 2 * r, bh + 2 * r, [&](vkc::DV &v, double x, double y) {
        v.info[0] = src;
        v.x[0] = static_cast<float>(x + bw / 2); v.x[1] = static_cast<float>(y + bh / 2);
        v.p[0] = static_cast<float>(bw); v.p[1] = static_cast<float>(bh); v.p[2] = static_cast<float>(blur);
      });
      C.ana++;
      return true;
    }
    if (E.cfg.vsoft && b && a->pts.size() == b->pts.size() && f.pa && f.pb) {
      // con los pasos ya desenfocados (de este par, con estas cajas)
      StepE *se = steps(f, RW, RH);
      if (se && se->ready && se->N >= 2) {
        const double tt = f.tb;
        const double sp = std::min(1.0, std::max(0.0, tt)) * (se->N - 1);
        const int k0 = std::min(se->N - 2, static_cast<int>(std::floor(sp)));
        const double fr = sp - k0;
        const StepE::S &A = se->s[k0], &B = se->s[k0 + 1];
        quad(-bw / 2 - r, -bh / 2 - r, bw + 2 * r, bh + 2 * r, [&](vkc::DV &v, double x, double y) {
          v.info[0] = 8;  // S_MIX
          const double u = (x + bw / 2 + r) / (bw + 2 * r), w = (y + bh / 2 + r) / (bh + 2 * r);
          v.uv[0] = static_cast<float>((A.x + u * (A.bw + 2 * A.r) / A.q) / 2048);
          v.uv[1] = static_cast<float>((A.y + w * (A.bh + 2 * A.r) / A.q) / 2048);
          v.x[0] = static_cast<float>((B.x + u * (B.bw + 2 * B.r) / B.q) / 2048);
          v.x[1] = static_cast<float>((B.y + w * (B.bh + 2 * B.r) / B.q) / 2048);
          v.p[0] = static_cast<float>(fr);
        });
        C.steps++;
        return true;
      }
      if (se) C.live = true;  // (los pasos se arman en este cuadro: el próximo los usa)
    }
    // (decimoséptima prueba, vpasos) con los pasos ya desenfocados del par de posts, si están; si no, en vivo
    if (E.cfg.vpasos && b && f.pa && f.pb) {
      if (const StepF *se = stepsFor(f, RW, RH)) {
        if (E.cfg.vscr) {
          const double X[4] = {-bw / 2 - r, bw / 2 + r, bw / 2 + r, -bw / 2 - r}, Y[4] = {-bh / 2 - r, -bh / 2 - r, bh / 2 + r, bh / 2 + r};
          SkRect bb = SkRect::MakeEmpty();
          for (int c = 0; c < 4; c++)
            bb.join(SkRect::MakeXYWH(static_cast<float>(M[0] * X[c] + M[2] * Y[c] + M[4]), static_cast<float>(M[1] * X[c] + M[3] * Y[c] + M[5]), 0.01f, 0.01f));
          if (offRect(bb, E.vw, E.vh)) { skippedOff_ = true; return true; }
        }
        const double sp = std::min(1.0, std::max(0.0, f.tb)) * (se->N - 1);
        const int s0 = std::min(se->N - 2, static_cast<int>(std::floor(sp)));
        const StepE::S &A = se->s[s0], &B = se->s[s0 + 1];
        auto mezcla = [&](vkc::DV &v, double x, double y) {
          v.info[0] = 8;  // S_MIX
          const double u = (x + bw / 2 + r) / (bw + 2 * r), w = (y + bh / 2 + r) / (bh + 2 * r);
          v.uv[0] = static_cast<float>((A.x + u * (A.bw + 2 * A.r) / A.q) / 2048);
          v.uv[1] = static_cast<float>((A.y + w * (A.bh + 2 * A.r) / A.q) / 2048);
          v.x[0] = static_cast<float>((B.x + u * (B.bw + 2 * B.r) / B.q) / 2048);
          v.x[1] = static_cast<float>((B.y + w * (B.bh + 2 * B.r) / B.q) / 2048);
          v.p[0] = static_cast<float>(sp - s0);
        };
        if (x18(X_FMARGEN)) {
          std::vector<PF18> P, Q;
          malla18(A.ap, B.ap, P, Q);
          poli(-bw / 2 - r, -bh / 2 - r, bw + 2 * r, bh + 2 * r, P, mezcla);
        } else quad(-bw / 2 - r, -bh / 2 - r, bw + 2 * r, bh + 2 * r, mezcla);
        C.steps++;
        return true;
      }
    }
    // en vivo: el polígono en la grilla, desenfocado en la GPU
    const double q = blur / 2.5;
    const int GW = static_cast<int>(std::ceil((bw + 2 * r) / q)), GH = static_cast<int>(std::ceil((bh + 2 * r) / q));
    if (GW * GH > 60000 || GW < 1 || GH < 1 || GW > LIVE_W || GH > LIVE_H) return false;
    if (E.cfg.vscr) {
      // (décima prueba) entera fuera de la pantalla: no se desenfoca
      const double X[4] = {-bw / 2 - r, -bw / 2 - r + GW * q, -bw / 2 - r + GW * q, -bw / 2 - r}, Y[4] = {-bh / 2 - r, -bh / 2 - r, -bh / 2 - r + GH * q, -bh / 2 - r + GH * q};
      SkRect bb = SkRect::MakeEmpty();
      for (int c = 0; c < 4; c++)
        bb.join(SkRect::MakeXYWH(static_cast<float>(M[0] * X[c] + M[2] * Y[c] + M[4]), static_cast<float>(M[1] * X[c] + M[3] * Y[c] + M[5]), 0.01f, 0.01f));
      if (offRect(bb, E.vw, E.vh)) { skippedOff_ = true; return true; }
    }
    int tx, ty, dx = 0, dy = 0;
    int np = 0;
    const SkPoint *pts = E.ptsOf(f, np);
    // (vquieto) la misma máscara (la forma en su grilla) ya está en la textura: no se vuelve a desenfocar
    uint64_t lk = 0;
    bool hit = false;
    if (E.cfg.vquieto) {
      lk = hash17(pts, static_cast<size_t>(np) * sizeof(SkPoint), 0x51ed27);
      const double g[4] = {bw, bh, r, q};
      lk = hash17(g, sizeof g, lk);
      auto it = liveC_.find(lk);
      if (it != liveC_.end()) { hit = true; dx = it->second.first; dy = it->second.second; }
    }
    if (!hit) {
      if (!place(tmpX, tmpY, tmpRowH, GW, GH, LIVE_W, LIVE_H, tx, ty)) return false;
      if (!place(liveX, liveY, liveRowH, GW, GH, LIVE_W, LIVE_H, dx, dy)) { liveOver_ = true; return false; }
      LiveItem li;
      li.tx = tx; li.ty = ty; li.GW = GW; li.GH = GH; li.dx = dx; li.dy = dy;
      for (int k = 0; k < np; k++) li.poly.push_back({static_cast<float>(tx + (pts[k].fX * bw + r) / q), static_cast<float>(ty + (pts[k].fY * bh + r) / q)});
      lives.push_back(std::move(li));
      if (E.cfg.vquieto) liveC_[lk] = {dx, dy};
    }
    quad(-bw / 2 - r, -bh / 2 - r, GW * q, GH * q, [&](vkc::DV &v, double x, double y) {
      v.info[0] = 5;
      v.uv[0] = static_cast<float>((dx + (x + bw / 2 + r) / q) / LIVE_W);
      v.uv[1] = static_cast<float>((dy + (y + bh / 2 + r) / q) / LIVE_H);
    });
    C.live = true;
    C.lives++;
    return true;
  }
  static bool place(int &x, int &y, int &rowH, int w, int h, int W, int H, int &ox, int &oy) {
    if (x + w > W) { x = 0; y += rowH + 2; rowH = 0; }
    if (y + h > H) return false;
    ox = x; oy = y;
    x += w + 2;
    rowH = std::max(rowH, h);
    return true;
  }
  // los pasos de un par (a, b) de figuras: N cajas desenfocadas, de t = 0 a t = 1 (se arman una vez, en la pasada de
  // desenfoque, y quedan en la textura de los pasos)
  StepE *steps(const MEl &f, double RW, double RH) {
    Engine &E = Engine::get();
    auto key = std::make_pair(f.a, f.b);
    auto it = stepsCache.find(key);
    if (it != stepsCache.end()) {
      StepE &S = it->second;
      if (E.find(S.pa->i) == S.pa && E.find(S.pb->i) == S.pb && !S.s.empty() && std::fabs(S.s[0].bw - (f.a->w + f.a->soft) * RW) < 0.5) return &S;
      stepsCache.erase(it);
    }
    const FEl &a = *f.a, &b = *f.b;
    // cuántos: que entre dos pasos ningún punto se mueva más que sigma
    double mv = 0;
    const double sg = std::min(a.soft, b.soft) * (RW + RH) / 8;
    for (size_t k = 0; k < a.pts.size(); k++) {
      const double dx = (b.pts[k].fX * (b.w + b.soft) - a.pts[k].fX * (a.w + a.soft)) * RW;
      const double dy = (b.pts[k].fY * (b.h + b.soft) - a.pts[k].fY * (a.h + a.soft)) * RH;
      mv = std::max(mv, std::sqrt(dx * dx + dy * dy));
    }
    const int N = std::max(2, std::min(24, static_cast<int>(std::ceil(mv / std::max(1.0, sg))) + 1));
    StepE S;
    S.pa = f.pa; S.pb = f.pb; S.N = N;
    for (int k = 0; k < N; k++) {
      const double tt = static_cast<double>(k) / (N - 1);
      const double w = lerp(a.w, b.w, tt), h = lerp(a.h, b.h, tt), soft = lerp(a.soft, b.soft, tt);
      const double blur = soft * (RW + RH) / 8;
      if (blur <= 0) return nullptr;
      StepE::S st;
      st.bw = (w + soft) * RW; st.bh = (h + soft) * RH; st.r = 4 * blur; st.q = blur / 2.5;
      st.GW = static_cast<int>(std::ceil((st.bw + 2 * st.r) / st.q));
      st.GH = static_cast<int>(std::ceil((st.bh + 2 * st.r) / st.q));
      if (st.GW * st.GH > 60000) return nullptr;
      int x, y;
      if (!place(stepX, stepY, stepRowH, st.GW, st.GH, 2048, 2048, x, y)) {
        // (la textura de los pasos se llenó: se vacía)
        stepsCache.clear();
        stepX = stepY = stepRowH = 0;
        return nullptr;
      }
      st.x = x; st.y = y;
      int tx, ty;
      if (!place(tmpX, tmpY, tmpRowH, st.GW, st.GH, LIVE_W, LIVE_H, tx, ty)) return nullptr;
      LiveItem li;
      li.tx = tx; li.ty = ty; li.GW = st.GW; li.GH = st.GH; li.dx = x; li.dy = y; li.steps = true;
      for (size_t q = 0; q < a.pts.size(); q++) {
        const double px = lerp(a.pts[q].fX, b.pts[q].fX, tt), py = lerp(a.pts[q].fY, b.pts[q].fY, tt);
        li.poly.push_back({static_cast<float>(tx + (px * st.bw + st.r) / st.q), static_cast<float>(ty + (py * st.bh + st.r) / st.q)});
      }
      lives.push_back(std::move(li));
      S.s.push_back(st);
    }
    S.ready = false;
    auto &ref = stepsCache[key];
    ref = S;
    stepsMade.push_back(key);
    return &ref;
  }
  static double lerp(double a, double b, double t) { return a + (b - a) * t; }
  std::vector<std::pair<const FEl *, const FEl *>> stepsMade;

  // ---------- grabar ----------
  struct Target {
    VkFramebuffer fb = VK_NULL_HANDLE, fb0 = VK_NULL_HANDLE, fbT = VK_NULL_HANDLE;
    VkRenderPass rp = VK_NULL_HANDLE, rp0 = VK_NULL_HANDLE, rpT = VK_NULL_HANDLE;
    int w = 0, h = 0;
    Att *at = nullptr;
    bool swap = false;  // (vdyn) la pantalla (no la captura)
  };
  Target swapTarget(uint32_t img) {
    Target T;
    T.fb = fbMain[img]; T.fb0 = fbMain0[img]; T.fbT = fbTile[img];
    T.rp = rpMain; T.rp0 = rpMain0; T.rpT = rpTile;
    T.w = static_cast<int>(sw.ext.width); T.h = static_cast<int>(sw.ext.height);
    T.at = &att[0];
    T.swap = true;
    return T;
  }
#include "SpikeVk18.h"
  void writeSet(int s) {
    std::vector<VkWriteDescriptorSet> w;
    VkDescriptorBufferInfo bi[9] = {{bO.b, 0, VK_WHOLE_SIZE}, {bS.b, 0, VK_WHOLE_SIZE}, {bPM.b, 0, VK_WHOLE_SIZE}, {bN[s].b, 0, VK_WHOLE_SIZE},
                                    {bP[s].b, 0, VK_WHOLE_SIZE}, {bD[s].b, 0, VK_WHOLE_SIZE}, {bDbg.b, 0, VK_WHOLE_SIZE},
                                    {bHue[s].b, 0, VK_WHOLE_SIZE}, {bCnt[s].b, 0, VK_WHOLE_SIZE}};
    const uint32_t bb[9] = {0, 1, 2, 3, 4, 5, 13, 16, 17};
    for (int k = 0; k < 9; k++) {
      VkWriteDescriptorSet x{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
      x.dstSet = set0[s];
      x.dstBinding = bb[k];
      x.descriptorCount = 1;
      x.descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
      x.pBufferInfo = &bi[k];
      w.push_back(x);
    }
    const VkImageLayout SR = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    // (con X_PLANO los shaders leen una textura 2D: mientras no hay atlas, cualquier 2D sirve)
    auto av = [&](int a) { return arr[a].img.v ? arr[a].img.v : a < 2 && x18(X_PLANO) ? liveTex.v : dummyArr.v; };
    VkDescriptorImageInfo ii[9] = {{samp, av(0), SR}, {samp, av(1), SR}, {samp, av(2), SR}, {samp, layerArr.v ? layerArr.v : dummyArr.v, SR}, {samp, lowTex.v ? lowTex.v : liveTex.v, SR},
                                   {samp, liveTex.v, SR}, {samp, stepsTex.v, SR}, {samp, tmpA.v, SR}, {samp, tmpB.v, SR}};
    // (el de un canal tiene que ser un arreglo de un canal: si no hay ninguna página todavía, el falso sirve igual)
    const uint32_t ib[9] = {6, 7, 8, 9, 10, 11, 12, 14, 15};
    for (int k = 0; k < 9; k++) {
      VkWriteDescriptorSet x{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
      x.dstSet = set0[s];
      x.dstBinding = ib[k];
      x.descriptorCount = 1;
      x.descriptorType = VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER;
      x.pImageInfo = &ii[k];
      w.push_back(x);
    }
    vkUpdateDescriptorSets(D.d, static_cast<uint32_t>(w.size()), w.data(), 0, nullptr);
    setDirty[s] = false;
    writeSet18(s);
    writeSetFV(s);
  }
  void beginRP(VkCommandBuffer cb, VkRenderPass rp, VkFramebuffer fb, int w, int h, int ncol, bool ds, bool black, const SkIRect *area = nullptr) {
    VkClearValue cv[4];
    for (int k = 0; k < 4; k++) cv[k].color = {{0, 0, 0, black ? 1.f : 0.f}};
    if (black && liso18_) cv[0].color = {{lisoC_[0], lisoC_[1], lisoC_[2], 1.f}};  // (X_FLISO)
    if (ds) cv[ncol].depthStencil = {1, 0};
    VkRenderPassBeginInfo bi{VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO};
    bi.renderPass = rp;
    bi.framebuffer = fb;
    // (area: solo esa parte se carga, se limpia y se guarda)
    SkIRect A = SkIRect::MakeWH(w, h);
    if (area && !A.intersect(*area)) A = SkIRect::MakeWH(1, 1);
    bi.renderArea = {{A.fLeft, A.fTop}, {static_cast<uint32_t>(A.width()), static_cast<uint32_t>(A.height())}};
    bi.clearValueCount = static_cast<uint32_t>(ncol + (ds ? 1 : 0));
    bi.pClearValues = cv;
    vkCmdBeginRenderPass(cb, &bi, VK_SUBPASS_CONTENTS_INLINE);
    VkViewport vp{0, 0, static_cast<float>(w), static_cast<float>(h), 0, 1};
    vkCmdSetViewport(cb, 0, 1, &vp);
    VkRect2D sc = bi.renderArea;
    vkCmdSetScissor(cb, 0, 1, &sc);
    fc_.passes++;
  }
  void push(VkCommandBuffer cb, const vkc::PC &pc, VkPipelineLayout lay) {
    vkCmdPushConstants(cb, lay, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, sizeof(pc), &pc);
  }
  // Graba el cuadro entero en cb, con la pantalla de destino T.
  void record(VkCommandBuffer cb, Target &T, int s, bool ts) {
    Engine &E = Engine::get();
    if (setDirty[s]) writeSet(s);
    VkCommandBuffer c = cb;
    cbFin_ = cb;
    msResto_ = msEnvA_ = 0;
    if (ts) tsParte_[s] = false;
    if (ts && sinMarcas18()) for (uint32_t k = 2; k <= (parte18_ ? 4u : 5u); k++) vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, qpool, static_cast<uint32_t>(s) * 8 + k);
    const float dpr = E.dpr;
    VkDeviceSize zo = 0;
    auto bindStatic = [&]() {
      vkCmdBindVertexBuffers(c, 0, 1, &bV.b, &zo);
      vkCmdBindIndexBuffer(c, bI.b, 0, VK_INDEX_TYPE_UINT32);
    };
    auto bindDyn = [&]() { vkCmdBindVertexBuffers(c, 0, 1, &bDV[s].b, &zo); };
    const VkDescriptorSet set18 = setOf18(s);  // (decimoctava prueba: con otras texturas para el atlas)
    auto bindSet = [&](VkPipelineLayout lay) { vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, lay, 0, 1, &set18, 0, nullptr); };
    // (va en el modo de todo lo que se dibuja: la verificación del shader de vértices y vcard, la tarjeta solo donde hace falta)
    const uint32_t dbgBit = (dbgVs ? 16u : 0u) | (E.cfg.vcard ? 64u : 0u) | (E.cfg.vcard && E.cfg.vcardg ? 128u : 0u);
    // (prueba rápida de la GPU) el conteo de píxeles: en cero antes del cuadro
    if (P_.cnt) {
      vkCmdFillBuffer(c, bCnt[s].b, 0, CNT_BYTES, 0);
      VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER};
      mb.srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
      mb.dstAccessMask = VK_ACCESS_SHADER_READ_BIT | VK_ACCESS_SHADER_WRITE_BIT;
      vkCmdPipelineBarrier(c, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, 0, 1, &mb, 0, nullptr, 0, nullptr);
    }
    // 1. el desenfoque en vivo y los pasos (en las texturas de un canal)
    if (E.cfg.vkDbg & 8) lives.clear();
    if (!lives.empty()) {
      if (!suave18(c, s)) {
      // (los polígonos, como abanicos desde su centro, en tmpA)
      std::vector<vkc::DV> pv;
      for (auto &li : lives) {
        SkPoint cc{0, 0};
        for (auto &p : li.poly) cc += p;
        cc.scale(1.f / static_cast<float>(li.poly.size()));
        for (size_t q = 0; q < li.poly.size(); q++) {
          const SkPoint &a = li.poly[q], &b = li.poly[(q + 1) % li.poly.size()];
          for (const SkPoint &p : {cc, a, b}) {
            vkc::DV v{};
            v.pos[0] = p.fX; v.pos[1] = p.fY;
            v.col[0] = v.col[1] = v.col[2] = v.col[3] = 1;
            pv.push_back(v);
          }
        }
      }
      const uint32_t pf = parte18_ ? CAP_DV / 2 : dvN;  // (X_PARTE: los de la pasada principal todavía no están)
      // (las cajas del desenfoque: para H, de tmpA a tmpB en el rect de la grilla; para V, de tmpB al destino)
      std::vector<vkc::DV> hv, vv, sv;
      for (auto &li : lives) {
        const float X0 = static_cast<float>(li.tx), Y0 = static_cast<float>(li.ty), X1 = X0 + li.GW, Y1 = Y0 + li.GH;
        const float D0 = static_cast<float>(li.dx), E0 = static_cast<float>(li.dy), D1 = D0 + li.GW, E1 = E0 + li.GH;
        const float px[4][2] = {{X0, Y0}, {X1, Y0}, {X1, Y1}, {X0, Y1}};
        const float pd[4][2] = {{D0, E0}, {D1, E0}, {D1, E1}, {D0, E1}};
        const int ix[6] = {0, 1, 2, 0, 2, 3};
        for (int q : ix) {
          vkc::DV v{};
          v.pos[0] = px[q][0]; v.pos[1] = px[q][1];
          v.uv[0] = px[q][0] / LIVE_W; v.uv[1] = px[q][1] / LIVE_H;
          hv.push_back(v);
          v.pos[0] = pd[q][0]; v.pos[1] = pd[q][1];
          (li.steps ? sv : vv).push_back(v);
        }
      }
      vkc::DV *base = reinterpret_cast<vkc::DV *>(bDV[s].p);
      uint32_t at = pf;
      auto put = [&](const std::vector<vkc::DV> &x) {
        const uint32_t f = at;
        if (at + x.size() <= CAP_DV) { std::memcpy(base + at, x.data(), x.size() * sizeof(vkc::DV)); at += static_cast<uint32_t>(x.size()); }
        return f;
      };
      const uint32_t fP = put(pv), fH = put(hv), fV = put(vv), fS = put(sv);
      vkc::PC pc;
      pc.size[0] = LIVE_W; pc.size[1] = LIVE_H;
      pc.mode = 32;
      VkPipeline pd = P_.get(D, RC_R8, PK_DYN, 0, false, false, false, 1u << SRC_SOLID), pb = P_.get(D, RC_R8, PK_BLUR, 0, false), pb2 = P_.get(D, RC_R8, PK_BLUR, 1, false);
      // (solo la parte de las auxiliares que se usa, con un margen para lo que lee el desenfoque de al lado)
      SkIRect aG = SkIRect::MakeEmpty(), aD = SkIRect::MakeEmpty();
      for (auto &li : lives) {
        aG.join(SkIRect::MakeXYWH(li.tx, li.ty, li.GW, li.GH));
        if (!li.steps) aD.join(SkIRect::MakeXYWH(li.dx, li.dy, li.GW, li.GH));
      }
      aG.outset(32, 32);
      aD.outset(4, 4);
      // (décima prueba, vsclear) las pasadas que desenfocan limpian su textura entera: con solo una parte, la GPU trae de
      // la memoria el resto de cada mosaico que toca
      const bool scl = E.cfg.vsclear;
      beginRP(c, rpR8Clear, fbTmpA, LIVE_W, LIVE_H, 1, false, false, scl ? nullptr : &aG);
      vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, pd);
      bindSet(P_.lay);
      bindDyn();
      push(c, pc, P_.lay);
      pas18_ = 1;
      mB18(c, static_cast<uint32_t>(pv.size()));
      vkCmdDraw(c, static_cast<uint32_t>(pv.size()), 1, fP, 0);
      mE18(c);
      fc_.calls++;
      vkCmdEndRenderPass(c);
      beginRP(c, rpR8Clear, fbTmpB, LIVE_W, LIVE_H, 1, false, false, scl ? nullptr : &aG);
      vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, pb);
      pc.extra[0] = 1.f / LIVE_W; pc.extra[1] = 0; pc.extra[2] = 2.5f; pc.extra[3] = 0;
      push(c, pc, P_.lay);
      mB18(c, static_cast<uint32_t>(hv.size()));
      vkCmdDraw(c, static_cast<uint32_t>(hv.size()), 1, fH, 0);
      mE18(c);
      fc_.calls++;
      vkCmdEndRenderPass(c);
      pc.extra[0] = 0; pc.extra[1] = 1.f / LIVE_H; pc.extra[3] = 1;
      if (!vv.empty()) {
        // (vquieto: si en la textura hay máscaras que se siguen usando, se carga y se limpia solo el lugar de las nuevas)
        beginRP(c, liveLoad_ ? rpR8Load : rpR8Clear, fbLive, LIVE_W, LIVE_H, 1, false, false, scl && !liveLoad_ ? nullptr : &aD);
        if (liveLoad_) clear17(c, false, aD);
        vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, pb2);
        push(c, pc, P_.lay);
        mB18(c, static_cast<uint32_t>(vv.size()));
        vkCmdDraw(c, static_cast<uint32_t>(vv.size()), 1, fV, 0);
        mE18(c);
        fc_.calls++;
        vkCmdEndRenderPass(c);
      }
      if (!sv.empty()) {
        pc.size[0] = 2048; pc.size[1] = 2048;
        // (decimoséptima prueba: solo la parte que se escribe, y limpia: puede tener pasos de un par que ya pasó)
        SkIRect aS = SkIRect::MakeEmpty();
        for (auto &li : lives) if (li.steps) aS.join(SkIRect::MakeXYWH(li.dx, li.dy, li.GW, li.GH));
        aS.outset(2, 2);
        if (!aS.intersect(SkIRect::MakeWH(2048, 2048))) aS = SkIRect::MakeWH(1, 1);
        beginRP(c, rpR8Load, fbSteps, 2048, 2048, 1, false, false, &aS);
        clear17(c, true, aS);
        vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, pb2);
        push(c, pc, P_.lay);
        mB18(c, static_cast<uint32_t>(sv.size()));
        vkCmdDraw(c, static_cast<uint32_t>(sv.size()), 1, fS, 0);
        mE18(c);
        fc_.calls++;
        vkCmdEndRenderPass(c);
      }
      }
      for (auto &k : stepsMade) {
        auto it = stepsCache.find(k);
        if (it != stepsCache.end()) it->second.ready = true;
      }
      stepsMade.clear();
      ready17();
    }
    marcaT18(c, ts, s, 2);
    // 2. lo desenfocado a baja resolución
    pas18_ = 2;
    if (!lowRuns.empty()) {
      SkIRect aL = SkIRect::MakeEmpty();
      if (x18(X_LOW_AREA)) for (auto &R : lowRuns) aL.join(SkIRect::MakeXYWH(std::max(0, R.rx), std::max(0, R.ry), R.w, R.h));
      beginRP(c, rpOffClear, fbLow, lowW, lowH, 1, false, false, aL.isEmpty() ? nullptr : &aL);
      bindSet(P_.lay);
      if (cpuv_) {
        uint32_t cur = NONE;
        abrePas18(c, s);
        for (const Dr18 &d : drLow_) {
          if (d.feat == NONE) {
            if (d.vb) { vkCmdSetScissor(c, 0, 1, &bandas_[d.i0]); continue; }
            const LowRun &R = lowRuns[d.i0];
            VkRect2D sc{{std::max(0, R.rx), std::max(0, R.ry)}, {static_cast<uint32_t>(R.w), static_cast<uint32_t>(R.h)}};
            vkCmdSetScissor(c, 0, 1, &sc);
            continue;
          }
          dibuja18(c, s, RC_OFF, d, cur);
        }
      } else for (auto &R : lowRuns) {
        // (decimoquinta prueba) cada tramo, recortado a su lugar: lo que se salía de la pantalla pintaba sobre el de al lado
        // (2097152, diagnóstico: sin recortar, como hasta la decimocuarta)
        if (!(Engine::get().cfg.vkDbg & 2097152)) {
          VkRect2D sc{{std::max(0, R.rx), std::max(0, R.ry)}, {static_cast<uint32_t>(R.w), static_cast<uint32_t>(R.h)}};
          vkCmdSetScissor(c, 0, 1, &sc);
        }
        vkc::PC pc;
        pc.k[0] = pc.k[1] = static_cast<float>(R.den);
        pc.off[0] = static_cast<float>(R.rx + 1 - R.x0 * R.den);
        pc.off[1] = static_cast<float>(R.ry + 1 - R.y0 * R.den);
        pc.size[0] = static_cast<float>(lowW); pc.size[1] = static_cast<float>(lowH);
        pc.dpr = dpr;
        pc.mode = R.mode | dbgBit;
        pc.extra[0] = R.nodeD; pc.extra[1] = R.postD;
        if (R.fondo) {
          vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, RC_OFF, PK_DYN, 0, false, false, false, featDV(R.ranges[0], R.ranges[1])));
          bindDyn();
          push(c, pc, P_.lay);
          mB18(c, R.ranges[1]);
          vkCmdDraw(c, R.ranges[1], 1, R.ranges[0], 0);
          mE18(c);
        } else {
          vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, RC_OFF, PK_STATIC, 0, false, dbgVs, false, featRange(R.ranges[0], R.ranges[1], R.mode)));
          bindStatic();
          push(c, pc, P_.lay);
          mB18(c, R.ranges[1]);
          vkCmdDrawIndexed(c, R.ranges[1], 1, R.ranges[0], 0, 0);
          mE18(c);
        }
        fc_.calls++;
      }
      if (x18(X_TILE_LOW)) vacios18(c);
      vkCmdEndRenderPass(c);
    }
    marcaT18(c, ts, s, 3);
    // 3. las capas armadas antes, de la más honda a la de afuera (alternando las dos capas de la textura)
    pas18_ = 3;
    VkImageLayout lay[NPAGE];
    for (auto &l : lay) l = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    VkDrawIndexedIndirectCommand *ind = reinterpret_cast<VkDrawIndexedIndirectCommand *>(bInd[s].p);
    uint32_t indN = 0, indStart = 0;
    auto flushInd = [&]() {
      const uint32_t n = indN - indStart;
      if (!n) return;
      if (mapOn_) { uint32_t q = 0; for (uint32_t k = indStart; k < indN; k++) q += ind[k].indexCount; mB18(c, q); }
      if (D.props.limits.maxDrawIndirectCount >= n && n > 1 && !(Engine::get().cfg.vkDbg & 4) && !x18(X_DIR)) {
        vkCmdDrawIndexedIndirect(c, bInd[s].b, indStart * sizeof(VkDrawIndexedIndirectCommand), n, sizeof(VkDrawIndexedIndirectCommand));
        fc_.calls++;
      } else {
        for (uint32_t k = indStart; k < indN; k++) { vkCmdDrawIndexed(c, ind[k].indexCount, 1, ind[k].firstIndex, 0, 0); fc_.calls++; }
      }
      mE18(c);
      fc_.ind += static_cast<int>(n);
      indStart = indN;
    };
    auto addInd = [&](uint32_t first, uint32_t count) {
      if (indN >= CAP_IND) return;
      fc_.idx += static_cast<int>(count);
      ind[indN++] = {count, 1, first, 0, 0};
    };
    // un tramo de los posts cortado donde cambia la clave: cada parte con el pipeline de lo que tiene (bindFeat)
    uint32_t curFeat = NONE;
    std::function<void(uint32_t)> bindFeat;
    const uint32_t dbgMode = (E.cfg.vkDbg & 2) ? 7u : 0u;
    auto addIndK = [&](uint32_t first, uint32_t count, uint32_t mode) {
      const uint32_t end = first + count;
      auto it = runs_.upper_bound(first);
      uint32_t raw = it == runs_.begin() ? FT_ALL : std::prev(it)->second;
      uint32_t x = first;
      while (x < end) {
        const uint32_t y = it == runs_.end() ? end : std::min(end, it->first);
        if (y > x) {
          const uint32_t f = featOf(raw, mode | dbgMode);
          if (f != curFeat) {
            flushInd();
            bindFeat(f);
            curFeat = f;
            fc_.feats++;
          }
          addInd(x, y - x);
        }
        x = y;
        if (it != runs_.end() && it->first <= x) { raw = it->second; ++it; }
      }
    };
    // (octava prueba) un tramo con su clave ya armada
    auto addItem = [&](const Item &it) {
      if (it.feat != curFeat) {
        flushInd();
        if (pas18_ == 4 && x18(X_SWITCH)) {
          // (para medir: un cambio de programa y un dibujo sin nada, de más)
          const uint32_t a18 = (1u << SRC_LAYER) | FT_EXACT_, b18 = (1u << SRC_A8) | FT_EXACT_;
          bindFeat(it.feat == a18 ? b18 : a18);
          vkCmdDraw(c, 1, 1, 0, 0);
        }
        bindFeat(it.feat);
        curFeat = it.feat;
        fc_.feats++;
      }
      addInd(it.first, it.count);
    };
    for (size_t r = 0; r < preRounds.size(); r++) {
      auto &segs = preRounds[r];
      if (segs.empty()) continue;
      const int tx = preRoundTex[r];
      if (tx >= layCap) continue;  // (arreglo 3: no se pudo reservar la página)
      // (novena prueba, vlclear) la vuelta empieza limpiando su rectángulo, sin cargarlo ni limpiar cada capa. Vale si nada
      // de una vuelta anterior en esta página se lee después: lo de una vuelta de profundidad d lo leen las de d - 1 (o la
      // pasada principal, si d es 1), y esas tienen que haber pasado ya
      bool lclr = (E.cfg.vlclear || x18(X_LCLEAR)) && rpOffLClear != VK_NULL_HANDLE;
      if (lclr) {
        for (size_t q = 0; q < r && lclr; q++) {
          if (preRoundTex[q] != tx || preRounds[q].empty()) continue;
          const int dq = preRoundDepth[q];
          if (dq <= 1) { lclr = false; break; }
          for (size_t u = r; u < preRoundDepth.size(); u++)
            if (preRoundDepth[u] == dq - 1 && !preRounds[u].empty()) { lclr = false; break; }
        }
        fc_.n9[lclr ? N9_LCLR : N9_LCLRNO] += 1;
      }
      vkc::barrier(c, layerArr.i, VK_IMAGE_ASPECT_COLOR_BIT, static_cast<uint32_t>(tx), 1, lay[tx], VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
                   VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT | VK_ACCESS_COLOR_ATTACHMENT_READ_BIT,
                   VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT);
      // (solo la parte de la textura con las capas de esta vuelta: cargar y guardar toda la página costaba como dibujarla)
      SkIRect area = SkIRect::MakeEmpty();
      for (auto &sg : segs)
        if (sg.t == 3) area.join(sg.rect);
      if (E.cfg.vkDbg & 1024) area = SkIRect::MakeWH(VLP_W, VLP_H);  // (diagnóstico: toda la página)
      beginRP(c, lclr ? rpOffLClear : rpOffLoad, fbLayer[tx], VLP_W, VLP_H, 1, false, false, &area);
      curFeat = NONE;
      bindFeat = [&](uint32_t f) { vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, RC_OFF, PK_STATIC, 0, false, dbgVs, false, f)); };
      bindSet(P_.lay);
      bindStatic();
      vkc::PC pc;
      pc.k[0] = pc.k[1] = dpr;
      pc.size[0] = VLP_W; pc.size[1] = VLP_H;
      pc.dpr = dpr;
      bool sinLimpiar = false;  // (X_LPRIM: la primera operación limpia su celda)
      auto layerBegin = [&](const Seg &sg) {
          flushInd();
          VkClearAttachment ca{VK_IMAGE_ASPECT_COLOR_BIT, 0, {{{0, 0, 0, 0}}}};
          VkClearRect cr{{{sg.rect.fLeft, sg.rect.fTop}, {static_cast<uint32_t>(sg.rect.width()), static_cast<uint32_t>(sg.rect.height())}}, 0, 1};
          if (!lclr && !sinLimpiar) vkCmdClearAttachments(c, 1, &ca, 1, &cr);
          // (cada capa, recortada a su rect: lo que se sale pisaría a la de al lado en la página)
          vkCmdSetScissor(c, 0, 1, &cr.rect);
          pc.off[0] = -static_cast<float>(static_cast<int>(sg.first));
          pc.off[1] = -static_cast<float>(static_cast<int>(sg.count));
          pc.mode = sg.mode | dbgBit;
          pc.k[0] = pc.k[1] = pc.dpr = static_cast<float>(sg.g->dpr);
          pc.extra[0] = sg.g->nodeD(); pc.extra[1] = sg.g->postD();
          push(c, pc, P_.lay);
      };
      if (cpuv_) {
        uint32_t cur = NONE;
        abrePas18(c, s);
        for (const Dr18 &d : drPre_[r]) {
          if (d.feat == NONE) { sinLimpiar = d.vb == 1; layerBegin(segs[d.i0]); continue; }
          dibuja18(c, s, RC_OFF, d, cur);
        }
      } else if (itemPath() && r < preItems.size()) {
        // (octava prueba) los tramos de a una operación, ya con su clave
        for (const Item &it : preItems[r]) {
          if (it.mark >= 0) { layerBegin(segs[it.mark]); continue; }
          addItem(it);
        }
      } else {
        for (auto &sg : segs) {
          if (sg.t == 3) { layerBegin(sg); continue; }
          if (sg.t == 0) addIndK(sg.first, sg.count, sg.mode);
        }
      }
      flushInd();
      if (x18(X_TILE_L)) vacios18(c);
      vkCmdEndRenderPass(c);
      lay[tx] = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    }
    marcaT18(c, ts, s, 4);
    // (los fragmentos: con el conteo de siempre, o solo con la consulta, 268435456, que no cambia los shaders)
    const bool fragQ = (E.cfg.vkDbg & 268435456) != 0;
    const bool statQ = (P_.cnt || fragQ) && spool != VK_NULL_HANDLE && ts;
    if (statQ) vkCmdResetQueryPool(c, spool, s, 1);
    if (statQ && fragQ) { vkCmdResetQueryPool(c, spool, s + 2, 1); vkCmdBeginQuery(c, spool, s + 2, 0); }
    // 3b. (vritmo) lo que se renueva en este cuadro, cada post en su textura
    const bool rJoin = ritJoin();
    int rPg = -1;  // (la página de la pasada abierta)
    if (rJoin) std::stable_sort(ritPaints_.begin(), ritPaints_.end(), [](const RPaint &a, const RPaint &b) { return a.r->pg < b.r->pg; });
    for (size_t rk = 0; rk < ritPaints_.size(); rk++) {
      RPaint &R = ritPaints_[rk];
      curFeat = NONE;
      if (rJoin) {
        if (R.r->pg != rPg) {
          if (rPg >= 0) vkCmdEndRenderPass(c);
          rPg = ritJoinBegin(c, rk, R.r->pg) ? R.r->pg : -1;
        }
        if (rPg < 0 || !ritJoinPart(c, R)) continue;
      } else if (!ritPaintBegin(c, R)) continue;
      bindFeat = [&](uint32_t f) { vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, RC_OFF, PK_STATIC, 0, false, dbgVs, false, f)); };
      bindSet(P_.lay);
      bindStatic();
      const PostGeo &g = R.r->g;
      vkc::PC pc;
      pc.k[0] = pc.k[1] = pc.dpr = static_cast<float>(g.dpr);
      pc.off[0] = static_cast<float>(R.r->x - R.r->reg.fLeft);
      pc.off[1] = static_cast<float>(R.r->y - R.r->reg.fTop);
      pc.size[0] = RP_W; pc.size[1] = RP_H;
      pc.mode = dbgBit;
      pc.extra[0] = g.nodeD(); pc.extra[1] = g.postD();
      push(c, pc, P_.lay);
      // (1048576, diagnóstico: la pasada de cada post sin dibujar nada, lo que cuesta cargarla y guardarla)
      if (!(E.cfg.vkDbg & 1048576)) for (const Item &it : R.items) if (it.mark < 0) addItem(it);
      flushInd();
      if (!rJoin) vkCmdEndRenderPass(c);
    }
    if (rPg >= 0) vkCmdEndRenderPass(c);
    if (statQ && fragQ) vkCmdEndQuery(c, spool, s + 2);
    if (parte18_ && ts && sinMarcas18()) vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qpool, static_cast<uint32_t>(s) * 8 + 5);
    else marcaT18(c, ts, s, 5);
    if (parte18_) c = sigue18(c, s);
    // 4. la pasada principal
    pas18_ = 4;
    const bool tile = E.cfg.vtile;
    const bool dep = E.cfg.vdepth;
    const bool occQ = (E.cfg.vkDbg & 32) != 0;
    if (occQ) vkCmdResetQueryPool(c, opool, s, 1);
    // (decimosexta prueba) la profundidad, solo en los cuadros con algo opaco
    const bool occ8 = (E.cfg.vocc || E.cfg.vnucleo) && occFirst8 >= 0;
    const bool split9 = E.cfg.vsplit && itemPath();  // (vsplit: la profundidad, el lugar en el orden de pintado)
    bool needDS = dep || occFirst >= 0 || occ8 || split9;
    for (const FC &f : fondoCmds) needDS = needDS || f.t != 0;
    const RC rc = tile ? RC_TILE : needDS ? RC_MAIN : RC_MAIN0;
    // (novena prueba, vdyn) a menos resolución: en dynImg, arriba a la izquierda, y después se agranda; con la superficie
    // achicada (setFixedSize), en la pantalla tal cual, con la escala de lo que se achicó
    Target M = T;
    double rX = 1, rY = 1;
    if (T.swap && fixCur < 1000 && fullSwW > 0) { rX = static_cast<double>(T.w) / fullSwW; rY = static_cast<double>(T.h) / fullSwH; }
    const bool upP = dynSc < 0.999 && !tile && rpDynOff != VK_NULL_HANDLE;
    if (upP) {
      ensureDyn(T.w, T.h);
      M.fb = fbDyn; M.fb0 = fbDyn0; M.rp = rpDynOff; M.rp0 = rpDynOff0;
      M.w = std::max(1, static_cast<int>(std::lround(T.w * dynSc)));
      M.h = std::max(1, static_cast<int>(std::lround(T.h * dynSc)));
      rX *= static_cast<double>(M.w) / T.w;
      rY *= static_cast<double>(M.h) / T.h;
    }
    if (tile) beginRP(c, M.rpT, M.fbT, M.w, M.h, 3, true, true);
    else if (needDS) beginRP(c, M.rp, M.fb, M.w, M.h, 1, true, true);
    else beginRP(c, M.rp0, M.fb0, M.w, M.h, 1, false, true);
    if (occQ) vkCmdBeginQuery(c, opool, s, D.occPrecise ? VK_QUERY_CONTROL_PRECISE_BIT : 0);
    if (statQ) vkCmdBeginQuery(c, spool, s, 0);
    bindSet(P_.lay);
    vkCmdSetStencilCompareMask(c, VK_STENCIL_FACE_FRONT_AND_BACK, 0xFF);
    vkCmdSetStencilWriteMask(c, VK_STENCIL_FACE_FRONT_AND_BACK, 0xFF);
    vkCmdSetStencilReference(c, VK_STENCIL_FACE_FRONT_AND_BACK, 0);
    vkc::PC pc;
    pc.k[0] = static_cast<float>(dpr * rX); pc.k[1] = static_cast<float>(dpr * rY);
    pc.size[0] = static_cast<float>(M.w); pc.size[1] = static_cast<float>(M.h);
    pc.dpr = static_cast<float>(dpr * rX);
    pc.mode = (dep ? 8u : 0u) | (occ8 || split9 ? 256u : 0u) | dbgBit;
    // (vocc) los centros opacos, de adelante hacia atrás, solo en la profundidad
    if (occ8 && occFirst8 >= 0 && static_cast<uint32_t>(occFirst8 + occN8) <= dvN) {
      vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, rc, PK_OCC, 0, false));
      bindDyn();
      push(c, pc, P_.lay);
      vkCmdDraw(c, static_cast<uint32_t>(occN8), 1, static_cast<uint32_t>(occFirst8), 0);
      fc_.calls++;
    }
    if (occFirst >= 0) {
      vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, rc, PK_OCC, 0, true));
      bindDyn();
      push(c, pc, P_.lay);
      vkCmdDraw(c, 6, 1, static_cast<uint32_t>(occFirst), 0);
      fc_.calls++;
    }
    if (cpuv_) {
      uint32_t cur = NONE;
      abrePas18(c, s);
      for (const Dr18 &d : drMain_) dibuja18(c, s, rc, d, cur);
      if (x18(X_MOSAICO) && cur != NONE) for (size_t k = drMain_.size(); k < 64; k++) vkCmdDraw(c, 1, 1, 0, 0);
    }
    // el Fondo
    if (!fondoCmds.empty() && !cpuv_) {
      bindDyn();
      uint64_t cur = ~0ull;
      for (const FC &f : fondoCmds) {
        const PK k = f.t == 0 ? PK_DYN : f.t == 1 ? PK_DYN_ST : PK_STENCIL;
        const uint32_t ft = k == PK_STENCIL ? FT_ALL : featDV(f.first, f.count);
        const uint64_t key = static_cast<uint64_t>(k) | (static_cast<uint64_t>(ft) << 8);
        if (key != cur) {
          vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, rc, k, 0, dep, false, (E.cfg.vkDbg & 1) != 0 && k != PK_STENCIL, ft));
          push(c, pc, P_.lay);
          cur = key;
        }
        if (f.t == 1) {
          vkCmdSetStencilCompareMask(c, VK_STENCIL_FACE_FRONT_AND_BACK, f.bits);
          vkCmdSetStencilReference(c, VK_STENCIL_FACE_FRONT_AND_BACK, f.bits);
        } else if (f.t == 2) {
          vkCmdSetStencilWriteMask(c, VK_STENCIL_FACE_FRONT_AND_BACK, f.bits);
        }
        mB18(c, f.count);
        vkCmdDraw(c, f.count, 1, f.first, 0);
        mE18(c);
        fc_.calls++;
      }
    }
    // los posts: los tramos seguidos en un solo dibujo indirecto; las capas del mosaico, cada una en su auxiliar
    bindStatic();
    int target = 0;
    std::vector<int> tstack;
    std::vector<uint32_t> mstack;
    bindFeat = [&](uint32_t f) { vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, rc, PK_STATIC, target, dep, dbgVs, (E.cfg.vkDbg & 1) != 0, f)); };
    auto bindTarget = [&](int tg, uint32_t mode) {
      (void)tg;
      curFeat = NONE;
      bindSet(P_.lay);
      vkc::PC q = pc;
      q.mode = (dep ? 8u : 0u) | (occ8 || split9 ? 256u : 0u) | mode | dbgBit | ((E.cfg.vkDbg & 2) ? 7u : 0u);
      push(c, q, P_.lay);
    };
    bindTarget(0, 0);
    if (itemPath() && !cpuv_) {
      for (const Item &it : mainItems) {
        if (it.mark < 0) { addItem(it); continue; }
        if (mainSegs[it.mark].t == 5) {
          // (vdesv) el Fondo encima del post que se acaba de dibujar
          const Seg &d = mainSegs[it.mark];
          flushInd();
          if (d.first + d.count > dvN) continue;
          vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, rc, PK_DYN, 0, dep, false, (E.cfg.vkDbg & 1) != 0, featDV(d.first, d.count)));
          bindDyn();
          push(c, pc, P_.lay);
          vkCmdDraw(c, d.count, 1, d.first, 0);
          fc_.calls++;
          bindStatic();
          bindTarget(0, 0);
          continue;
        }
        if (mainSegs[it.mark].t != 4) continue;
        flushInd();
        ritCopy(c, *mainOrd_[mainSegs[it.mark].first].r, M.w, M.h, rX, rY, needDS);
        bindStatic();
        bindTarget(0, 0);
      }
    }
    for (const Seg &sg : mainSegs) {
      if (itemPath()) break;
      if (sg.t == 0) { addIndK(sg.first, sg.count, sg.mode); continue; }
      flushInd();
      if (sg.t == 1) {
        // una capa del mosaico: su auxiliar, limpia en su rect, recibe lo de adentro
        VkClearAttachment ca{VK_IMAGE_ASPECT_COLOR_BIT, static_cast<uint32_t>(sg.level), {{{0, 0, 0, 0}}}};
        SkIRect r = sg.rect;
        r.intersect(SkIRect::MakeWH(T.w, T.h));
        if (!r.isEmpty()) {
          VkClearRect cr{{{r.fLeft, r.fTop}, {static_cast<uint32_t>(r.width()), static_cast<uint32_t>(r.height())}}, 0, 1};
          vkCmdClearAttachments(c, 1, &ca, 1, &cr);
        }
        tstack.push_back(target);
        target = sg.level;
        bindTarget(target, sg.mode);
      } else {
        // termina: lo dibujado se lee en la memoria del mosaico y se mezcla con su opacidad en la de afuera
        VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER};
        mb.srcAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT;
        mb.dstAccessMask = VK_ACCESS_INPUT_ATTACHMENT_READ_BIT;
        vkCmdPipelineBarrier(c, VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_DEPENDENCY_BY_REGION_BIT, 1, &mb, 0, nullptr, 0, nullptr);
        target = tstack.empty() ? 0 : tstack.back();
        if (!tstack.empty()) tstack.pop_back();
        vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.get(D, rc, PK_COMP, target, dep, dbgVs));
        vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.layTile, 0, 1, &set0[s], 0, nullptr);
        vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.layTile, 1, 1, &T.at->set1, 0, nullptr);
        vkc::PC q = pc;
        q.mode = (dep ? 8u : 0u) | sg.mode | dbgBit;
        push(c, q, P_.layTile);
        vkCmdDrawIndexed(c, 6, 1, sg.comp0, 0, 0);
        fc_.calls++;
        VkMemoryBarrier mb2{VK_STRUCTURE_TYPE_MEMORY_BARRIER};
        mb2.srcAccessMask = VK_ACCESS_INPUT_ATTACHMENT_READ_BIT;
        mb2.dstAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT;
        vkCmdPipelineBarrier(c, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT, VK_DEPENDENCY_BY_REGION_BIT, 1, &mb2, 0, nullptr, 0, nullptr);
        bindTarget(target, sg.mode);
      }
    }
    flushInd();
    if (occQ) { vkCmdEndQuery(c, opool, s); oValid[s] = true; }
    if (statQ) { vkCmdEndQuery(c, spool, s); sValid[s] = true; }
    vkCmdEndRenderPass(c);
    if (upP) {
      // (vdyn) la pasada que agranda, a la pantalla (cuenta en la principal)
      VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER};
      mb.srcAccessMask = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT;
      mb.dstAccessMask = VK_ACCESS_SHADER_READ_BIT;
      vkCmdPipelineBarrier(c, VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, 0, 1, &mb, 0, nullptr, 0, nullptr);
      beginRP(c, T.rp0, T.fb0, T.w, T.h, 1, false, true);
      vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, upPipe);
      vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, upPL, 0, 1, &upSet, 0, nullptr);
      const float u[8] = {static_cast<float>(T.w), static_cast<float>(T.h), static_cast<float>(M.w) / T.w, static_cast<float>(M.h) / T.h,
                          (M.w - 0.5f) / T.w, (M.h - 0.5f) / T.h, 0, 0};
      vkCmdPushConstants(c, upPL, VK_SHADER_STAGE_FRAGMENT_BIT, 0, sizeof u, u);
      vkCmdDraw(c, 3, 1, 0, 0);
      fc_.calls++;
      vkCmdEndRenderPass(c);
    }
    if (ts) { vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qpool, s * 8 + 6); ritW_[s] = ritWork_; }
    if (P_.cnt) {
      VkMemoryBarrier mb{VK_STRUCTURE_TYPE_MEMORY_BARRIER};
      mb.srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT;
      mb.dstAccessMask = VK_ACCESS_HOST_READ_BIT;
      vkCmdPipelineBarrier(c, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_HOST_BIT, 0, 1, &mb, 0, nullptr, 0, nullptr);
      if (ts) cValid[s] = true;
    }
    E.cnt.calls = fc_.calls;
    E.cnt.batches = fc_.ind;
  }
  void readTimestamps(int s) {
    // (prueba rápida de la GPU) el conteo de píxeles de este cuadro y las ejecuciones del shader de píxeles de la
    // pasada principal, solo mientras se graba (como lo demás)
    if (cValid[s] || sValid[s]) {
      Engine &E = Engine::get();
      bool rec;
      {
        std::lock_guard<std::mutex> g(E.smu);
        rec = E.stats.rec;
      }
      if (rec && !cntRec) {
        std::fill(cntAcc.begin(), cntAcc.end(), 0.0);
        cntFrames = fragInv = fragInvN = 0;
      }
      cntRec = rec;
      if (cValid[s]) {
        cValid[s] = false;
        if (rec) {
          const uint32_t *p = reinterpret_cast<const uint32_t *>(bCnt[s].p);
          for (uint32_t k = 0; k < CNT_SLOTS * CNT_CLS; k++) {
            uint64_t a = 0;
            for (uint32_t b = 0; b < CNT_BINS; b++) a += p[k * CNT_BINS + b];
            cntAcc[k] += static_cast<double>(a);
          }
          cntFrames++;
        }
      }
      if (sValid[s]) {
        sValid[s] = false;
        uint64_t n = 0;
        if (vkGetQueryPoolResults(D.d, spool, s, 1, sizeof n, &n, 8, VK_QUERY_RESULT_64_BIT) == VK_SUCCESS && rec) {
          fragInv += static_cast<double>(n);
          fragInvN++;
        }
        fragMain_ = static_cast<double>(n) / 1e6;
        if (E.cfg.vkDbg & 268435456) {
          n = 0;
          fragRit_ = vkGetQueryPoolResults(D.d, spool, s + 2, 1, sizeof n, &n, 8, VK_QUERY_RESULT_64_BIT) == VK_SUCCESS ? static_cast<double>(n) / 1e6 : -1;
        }
      }
    }
    if (oValid[s]) {
      uint64_t n = 0;
      if (vkGetQueryPoolResults(D.d, opool, s, 1, sizeof n, &n, 8, VK_QUERY_RESULT_64_BIT) == VK_SUCCESS) {
        oValid[s] = false;
        occPx += static_cast<double>(n) / (static_cast<double>(sw.ext.width) * sw.ext.height);
        occN++;
      }
    }
    if (!tsValid[s]) return;
    uint64_t q[8] = {0};
    if (tiempos18(s, q, VK_QUERY_RESULT_64_BIT) != VK_SUCCESS) return;
    tsValid[s] = false;
    const double k = D.tsPeriod / 1e6;
    leeU18(s);
    const double gu = gU_[s];  // (X_LUEGO: la subida que fue antes de este cuadro)
    // (q[5]: entre las capas y la pasada principal, lo que se pinta de los posts con su propio ritmo)
    lastGpuMs = (q[6] - q[0]) * k + gu;  // (vdyn)
    ritGpu(lastGpuMs, ritW_[s]);
    Engine &E = Engine::get();
    std::lock_guard<std::mutex> g(E.smu);
    auto &S = E.stats;
    // (décima prueba) en el cuadro del registro al que corresponden
    if (tsRec[s] >= 0 && tsRec[s] < E.frameLogN) {
      auto &R = E.frameLog[tsRec[s]];
      R.gpu = static_cast<float>((q[6] - q[0]) * k + gu);
      for (int p = 0; p < 4; p++) R.gp[p] = static_cast<float>((q[p + 1] - q[p]) * k);
      R.gp[0] += static_cast<float>(gu);
      R.gp[4] = static_cast<float>((q[6] - q[5]) * k);
      R.gPaint = static_cast<float>((q[5] - q[4]) * k);
      R.frag = E.cfg.vkDbg & 268435456 ? static_cast<float>(fragMain_) : -1;
      if (E.cfg.vkDbg & 268435456) { R.gp[0] = static_cast<float>(fragRit_); R.gp[1] = static_cast<float>(fragMain_); }
    }
    tsRec[s] = -1;
    if (!S.rec) return;
    S.vgFrame.push_back(static_cast<float>((q[6] - q[0]) * k + gu));
    for (int p = 0; p < 4; p++) S.vgPass[p].push_back(static_cast<float>((q[p + 1] - q[p]) * k + (p ? 0 : gu)));
    S.vgPass[4].push_back(static_cast<float>((q[6] - q[5]) * k));
  }
  // (décima prueba) cuándo se mostró cada cuadro (VK_GOOGLE_display_timing), en el cuadro del registro de su presentación
  void readPresents() {
    if (!vkGetPastPT) return;
    uint32_t n = 0;
    if (vkGetPastPT(D.d, sw.sc, &n, nullptr) != VK_SUCCESS || !n) return;
    std::vector<VkPastPresentationTimingGOOGLE> v(n);
    if (vkGetPastPT(D.d, sw.sc, &n, v.data()) != VK_SUCCESS) return;
    Engine &E = Engine::get();
    std::lock_guard<std::mutex> g(E.smu);
    for (uint32_t k = 0; k < n; k++) {
      if (presId - v[k].presentID < 200) notePresent(v[k].presentID, static_cast<double>(v[k].actualPresentTime));
      const int ri = presRec[v[k].presentID % PRES_N];
      if (ri >= 0 && ri < E.frameLogN && presId - v[k].presentID < PRES_N) E.frameLog[ri].presNs = static_cast<double>(v[k].actualPresentTime);
    }
  }
  PFN_vkGetPastPresentationTimingGOOGLE vkGetPastPT = nullptr;
  int logThis = -1;
  void publishInfo() {
    Engine &E = Engine::get();
    double mem[3] = {0, 0, 0};
    int used[3] = {0, 0, 0};
    for (int a = 0; a < 3; a++) {
      mem[a] = arr[a].img.bytes / 1048576.0;
      used[a] = arr[a].cap - static_cast<int>(arr[a].freeL.size());
    }
    char b[700];
    std::snprintf(b, sizeof b,
                  "{\"a8MB\":%.1f,\"rgbaMB\":%.1f,\"astcMB\":%.1f,\"a8Layers\":%d,\"rgbaLayers\":%d,\"astcLayers\":%d,\"a8Used\":%d,\"rgbaUsed\":%d,\"astcUsed\":%d,"
                  "\"idx\":%d,\"feats\":%d,\"dv\":%u,\"occScreens\":%.2f,\"astcJobs\":%d,\"astcMs\":%.1f,\"astcSrcMB\":%.1f,\"astcMsPerMB\":%.2f,\"posts\":%d,\"freeV\":%u,\"freeI\":%u,\"swap\":\"%dx%d\",\"fmt\":%d,\"lazy\":%s,\"maxLayers\":%u,\"maxDim\":%u%s}",
                  mem[0], mem[1], mem[2], arr[0].cap, arr[1].cap, arr[2].cap, used[0], used[1], used[2], fc_.idx, fc_.feats, dvN, occN ? occPx / occN : 0.0, astcJobs, astcMs, astcMB,
                  astcMB > 0 ? astcMs / astcMB : 0.0, static_cast<int>(geos.size()), aV.freeCount(), aI.freeCount(), sw.ext.width, sw.ext.height,
                  static_cast<int>(swFmt), D.lazy ? "true" : "false", D.props.limits.maxImageArrayLayers, D.props.limits.maxImageDimension2D,
                  vsResult.empty() ? "" : (",\"vs\":" + vsResult).c_str());
    std::string j = b;
    {
      // (novena prueba) la memoria de las texturas de la GPU (arreglo 3) y el sombreado variable del dispositivo
      double ma = 0, ml = 0, mlo = 0, mx = 0;
      memMB(ma, ml, mlo, mx);
      const double scr = static_cast<double>(sw.ext.width) * sw.ext.height * 4 * sw.views.size() / 1048576.0;
      char m[700];
      std::snprintf(m, sizeof m,
                    ",\"mem\":{\"atlasMB\":%.1f,\"capasMB\":%.1f,\"bajaMB\":%.1f,\"auxMB\":%.1f,\"pantallaMB\":%.1f,\"totalMB\":%.1f,\"paginas\":%d,\"baja\":\"%dx%d\",\"ritmoMB\":%.1f},\"adpf\":%d,\"rit\":{\"s\":%.3f}"
                    ",\"vrs\":{\"ext\":%s,\"pipeline\":%s,\"primitive\":%s,\"attachment\":%s,\"rates\":%s},\"f16\":{\"shaderFloat16\":%s,\"storageInputOutput16\":%s,\"usa\":%s}",
                    ma, ml, mlo, mx, scr, ma + ml + mlo + mx + scr + ritMB(), layCap, lowW, lowH, ritMB(), hintSt_, ritS_, D.vrsExt ? "true" : "false", D.vrsPipe ? "true" : "false",
                    D.vrsPrim ? "true" : "false", D.vrsAtt ? "true" : "false", D.vrsRates.c_str(),
                    D.float16 ? "true" : "false", D.io16 ? "true" : "false", P_.fast == 3 ? "true" : "false");
      j.insert(j.size() - 1, m);
    }
    // (prueba rápida de la GPU) el conteo: por variante (pasada, tipo y FEAT), los píxeles por cuadro de cada clase
    if (cntFrames > 0 || fragInvN > 0) {
      std::string c = ",\"cnt\":{\"frames\":" + std::to_string(static_cast<long>(cntFrames)) + ",\"fragInv\":" + std::to_string(fragInvN > 0 ? fragInv / fragInvN : 0.0) +
                      ",\"fragInvN\":" + std::to_string(static_cast<long>(fragInvN)) + ",\"slots\":[";
      bool first = true;
      for (size_t k = 0; k < P_.slotKey.size() + 1 && k < CNT_SLOTS; k++) {
        double tot = 0;
        for (uint32_t q = 0; q < CNT_CLS; q++) tot += cntAcc[k * CNT_CLS + q];
        if (tot <= 0 || cntFrames <= 0) continue;
        const uint32_t key = k < P_.slotKey.size() ? P_.slotKey[k] : 0xFFFFFFFFu;
        c += first ? "" : ",";
        first = false;
        // (cls: las 32 clases de antes, juntando las de los bits nuevos; hi: las clases con bits nuevos, [clase, píxeles])
        double low32[32] = {};
        std::string hi;
        for (uint32_t q = 0; q < CNT_CLS; q++) {
          const double v = cntAcc[k * CNT_CLS + q] / cntFrames;
          low32[q & 31u] += v;
          if (q >= 32 && v >= 0.5) {
            char x[48];
            std::snprintf(x, sizeof x, "%s[%u,%.0f]", hi.empty() ? "" : ",", q, v);
            hi += x;
          }
        }
        c += "{\"key\":" + std::to_string(key) + ",\"cls\":[";
        for (uint32_t q = 0; q < 32; q++) {
          char x[32];
          std::snprintf(x, sizeof x, "%s%.0f", q ? "," : "", low32[q]);
          c += x;
        }
        c += "],\"hi\":[" + hi + "]}";
      }
      c += "]}";
      j.insert(j.size() - 1, c);
    }
    std::lock_guard<std::mutex> g(E.smu);
    E.vkJson = j;
  }

  // ---------- (diagnóstico) las páginas en PNG ----------
  // Con la opción `atlas`, a los 6 s: cada página usada del atlas (de un canal: blanco con su alfa sobre negro; de color:
  // tal cual, con su alfa), las páginas de las capas armadas antes y la textura de lo desenfocado a baja resolución, en
  // files/atlas del celular. Las ASTC no se guardan (están comprimidas).
  bool atlasDone = false;
  void dumpAtlas() {
    atlasDone = true;
    vkDeviceWaitIdle(D.d);
    const std::string dir = "/sdcard/Android/data/com.soulnet.spike3/files/atlas";
    std::filesystem::create_directories(dir);
    const VkDeviceSize maxB = static_cast<VkDeviceSize>(std::max(PAGE, VLP_W)) * std::max(PAGE, VLP_H) * 4;
    vkc::Buf rb = D.buffer(maxB, VK_BUFFER_USAGE_TRANSFER_DST_BIT);
    const VkImageLayout SR = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, TS = VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
    int n = 0;
    std::string names;
    auto one = [&](VkImage img, int layer, int w, int h, bool a8, const std::string &name, int ox = 0, int oy = 0) {
      oneShot([&](VkCommandBuffer cb) {
        vkc::barrier(cb, img, VK_IMAGE_ASPECT_COLOR_BIT, static_cast<uint32_t>(layer), 1, SR, TS, VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT,
                     VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
        VkBufferImageCopy bc{};
        bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, static_cast<uint32_t>(layer), 1};
        bc.imageOffset = {ox, oy, 0};
        bc.imageExtent = {static_cast<uint32_t>(w), static_cast<uint32_t>(h), 1};
        vkCmdCopyImageToBuffer(cb, img, TS, rb.b, 1, &bc);
        vkc::barrier(cb, img, VK_IMAGE_ASPECT_COLOR_BIT, static_cast<uint32_t>(layer), 1, TS, SR, VK_ACCESS_TRANSFER_READ_BIT, VK_ACCESS_SHADER_READ_BIT,
                     VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
      });
      std::vector<uint32_t> px(static_cast<size_t>(w) * h);
      const uint8_t *src = static_cast<const uint8_t *>(rb.p);
      if (a8) {
        for (size_t i = 0; i < px.size(); i++) { const uint32_t a = src[i]; px[i] = 0xFF000000u | a | (a << 8) | (a << 16); }
      } else {
        std::memcpy(px.data(), src, px.size() * 4);
      }
      if (Engine::writePng(dir + "/" + name + ".png", w, h, px.data(), !a8)) {
        n++;
        names += (names.empty() ? "\"" : ",\"") + name + "\"";
      }
    };
    for (int a = 0; a < 2; a++) {
      if (!arr[a].img.i) continue;
      std::vector<char> isFree(static_cast<size_t>(arr[a].cap), 0);
      for (int l : arr[a].freeL)
        if (l >= 0 && l < arr[a].cap) isFree[l] = 1;
      for (int l = 0; l < arr[a].cap; l++)
        if (!isFree[l]) one(arr[a].img.i, arr[a].plano ? 0 : l, PAGE, PAGE, a == 0, std::string(a == 0 ? "a8-" : "color-") + std::to_string(l), arr[a].plano ? PAGE * (l % arr[a].cols) : 0, arr[a].plano ? PAGE * (l / arr[a].cols) : 0);
    }
    for (int k = 0; k < layCap; k++) one(layerArr.i, k, VLP_W, VLP_H, false, "capas-" + std::to_string(k));
    if (lowTex.i) one(lowTex.i, 0, lowW, lowH, false, "baja");
    D.free(rb);
    tsValid[0] = tsValid[1] = false;
    logLine("SNRUN {\"ev\":\"atlas\",\"dir\":\"" + dir + "\",\"n\":" + std::to_string(n) + ",\"files\":[" + names + "]}");
  }

  // ---------- (octava prueba) el modelo de costo ----------
  // "Primero, medir el costo de un fragmento" (docs/tecnologia.md): rectángulos de pantalla completa en una textura del
  // tamaño de la pantalla, variando una cosa por vez; cada configuración con 2 y con 8 pantallas, 5 veces (la mediana),
  // y la diferencia da los ms por millón de fragmentos. Cada resultado va al log (SNRUN, ev "cost").
  bool costDone = false;
  void costModel() {
    Engine &E = Engine::get();
    costDone = true;
    vkDeviceWaitIdle(D.d);
    const int W = static_cast<int>(sw.ext.width), H = static_cast<int>(sw.ext.height);
    if (W <= 0 || H <= 0) return;
    if (setDirty[0]) writeSet(0);
    // (8388608: solo la escena del filtro de Vello, sin el modelo de costo, que tarda más de un minuto y calienta)
    if (E.cfg.vkDbg & 8388608) {
      filterScene();
      logLine("SNRUN {\"ev\":\"costDone\",\"n\":0}");
      tsValid[0] = tsValid[1] = false;
      return;
    }
    vkc::Img img = D.image(VK_FORMAT_R8G8B8A8_UNORM, W, H, 1, VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_SAMPLED_BIT, VK_IMAGE_ASPECT_COLOR_BIT);
    VkFramebuffer fb = vkc::makeFB(D, rpOffClear, {img.v}, W, H);
    VkQueryPool qp = VK_NULL_HANDLE;
    VkQueryPoolCreateInfo qi{VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO};
    qi.queryType = VK_QUERY_TYPE_TIMESTAMP;
    qi.queryCount = 2;
    VKC(vkCreateQueryPool(D.d, &qi, nullptr, &qp));
    struct C8 {
      const char *n;
      int nv, fl, pr, alu, tex, texl, scat, func, br, live, usev, blend;
    };
    // (base: 4 números interpolados que se leen, sin cuentas ni lecturas, con la mezcla)
    const C8 L[] = {
        {"base", 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"noblend", 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0},
        {"alu8", 1, 0, 0, 8, 0, 0, 0, 0, 0, 0, 1, 1},
        {"alu32", 1, 0, 0, 32, 0, 0, 0, 0, 0, 0, 1, 1},
        {"alu64", 1, 0, 0, 64, 0, 0, 0, 0, 0, 0, 1, 1},
        {"alu128", 1, 0, 0, 128, 0, 0, 0, 0, 0, 0, 1, 1},
        {"alu32m", 1, 0, 1, 32, 0, 0, 0, 0, 0, 0, 1, 1},
        {"alu128m", 1, 0, 1, 128, 0, 0, 0, 0, 0, 0, 1, 1},
        {"tex1", 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1},
        {"tex2", 1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 1},
        {"tex3", 1, 0, 0, 0, 3, 0, 0, 0, 0, 0, 1, 1},
        {"tex3L", 1, 0, 0, 0, 3, 1, 0, 0, 0, 0, 1, 1},
        {"tex1S", 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 1},
        {"tex3S", 1, 0, 0, 0, 3, 0, 1, 0, 0, 0, 1, 1},
        {"tex3LS", 1, 0, 0, 0, 3, 1, 1, 0, 0, 0, 1, 1},
        {"tex1lod", 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1},
        {"tex3lod", 1, 0, 0, 0, 3, 0, 0, 1, 0, 0, 1, 1},
        {"tex1fetch", 1, 0, 0, 0, 1, 0, 0, 2, 0, 0, 1, 1},
        {"tex3fetch", 1, 0, 0, 0, 3, 0, 0, 2, 0, 0, 1, 1},
        {"tex3m", 1, 0, 1, 0, 3, 0, 0, 0, 0, 0, 1, 1},
        {"tex3lodm", 1, 0, 1, 0, 3, 0, 0, 1, 0, 0, 1, 1},
        {"nv2", 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"nv4", 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"nv8", 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"nv1f", 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"nv2f", 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"nv4f", 4, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"nv8f", 8, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"nv8u", 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1},
        {"nv8m", 8, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"nv4m", 4, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1},
        {"live8", 1, 0, 0, 32, 0, 0, 0, 0, 0, 8, 1, 1},
        {"live16", 1, 0, 0, 32, 0, 0, 0, 0, 0, 16, 1, 1},
        {"live24", 1, 0, 0, 32, 0, 0, 0, 0, 0, 24, 1, 1},
        {"live24m", 1, 0, 1, 32, 0, 0, 0, 0, 0, 24, 1, 1},
        {"br1", 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1},
        {"br2", 1, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 1},
        {"tex1alu32", 1, 0, 0, 32, 1, 0, 0, 0, 0, 0, 1, 1},
        {"tex3alu32nv8", 8, 0, 0, 32, 3, 0, 0, 0, 0, 0, 1, 1},
        // (decimotercera prueba) lo que falta para comparar 32 bits, mediump y float16_t (pr 2, con las constantes convertidas
        // una vez): 32 cuentas encadenadas, y una lectura más 32 cuentas
        {"tex1alu32m", 1, 0, 1, 32, 1, 0, 0, 0, 0, 0, 1, 1},
        {"alu32h", 1, 0, 2, 32, 0, 0, 0, 0, 0, 0, 1, 1},
        {"tex1alu32h", 1, 0, 2, 32, 1, 0, 0, 0, 0, 0, 1, 1},
    };
    std::map<std::string, VkShaderModule> mods;
    auto mod = [&](const std::string &n) {
      auto it = mods.find(n);
      if (it != mods.end()) return it->second;
      const snvk::SpvE *e = vkc::spvOf(n.c_str());
      VkShaderModule m = e ? D.shader(e->p, e->sz) : VK_NULL_HANDLE;
      mods[n] = m;
      return m;
    };
    const int layers = std::max(1, arr[1].img.v ? arr[1].cap : 1);
    std::vector<VkPipeline> pipes;
    for (const C8 &k : L) {
      const std::string base = "cost_n" + std::to_string(k.nv) + "f" + std::to_string(k.fl) + "p" + std::to_string(k.pr);
      if (k.pr == 2 && !D.float16) continue;
      VkShaderModule vs = mod(k.pr == 2 ? "cost_n1f0p0_vert" : base + "_vert"), fsm = mod(base + "_frag");
      if (!vs || !fsm) continue;
      const int32_t sp[8] = {k.alu, k.tex, k.texl, k.scat, k.func, k.br, k.live, k.usev};
      VkSpecializationMapEntry me[8];
      for (uint32_t q = 0; q < 8; q++) me[q] = {q, q * 4, 4};
      VkSpecializationInfo si{8, me, sizeof sp, sp};
      VkPipelineShaderStageCreateInfo st[2]{};
      st[0].sType = st[1].sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
      st[0].stage = VK_SHADER_STAGE_VERTEX_BIT; st[0].module = vs; st[0].pName = "main";
      st[1].stage = VK_SHADER_STAGE_FRAGMENT_BIT; st[1].module = fsm; st[1].pName = "main"; st[1].pSpecializationInfo = &si;
      VkPipelineVertexInputStateCreateInfo vi{VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO};
      VkPipelineInputAssemblyStateCreateInfo ia{VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO};
      ia.topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
      VkPipelineViewportStateCreateInfo vp{VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO};
      vp.viewportCount = 1; vp.scissorCount = 1;
      VkPipelineRasterizationStateCreateInfo rs{VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO};
      rs.polygonMode = VK_POLYGON_MODE_FILL; rs.cullMode = VK_CULL_MODE_NONE; rs.lineWidth = 1;
      VkPipelineMultisampleStateCreateInfo ms{VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO};
      ms.rasterizationSamples = VK_SAMPLE_COUNT_1_BIT;
      VkPipelineColorBlendAttachmentState cb{};
      cb.blendEnable = k.blend ? VK_TRUE : VK_FALSE;
      cb.srcColorBlendFactor = cb.srcAlphaBlendFactor = VK_BLEND_FACTOR_ONE;
      cb.dstColorBlendFactor = cb.dstAlphaBlendFactor = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA;
      cb.colorBlendOp = cb.alphaBlendOp = VK_BLEND_OP_ADD;
      cb.colorWriteMask = 0xF;
      VkPipelineColorBlendStateCreateInfo bl{VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO};
      bl.attachmentCount = 1; bl.pAttachments = &cb;
      VkDynamicState dyn[2] = {VK_DYNAMIC_STATE_VIEWPORT, VK_DYNAMIC_STATE_SCISSOR};
      VkPipelineDynamicStateCreateInfo dy{VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO};
      dy.dynamicStateCount = 2; dy.pDynamicStates = dyn;
      VkGraphicsPipelineCreateInfo gp{VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO};
      gp.stageCount = 2; gp.pStages = st; gp.pVertexInputState = &vi; gp.pInputAssemblyState = &ia; gp.pViewportState = &vp;
      gp.pRasterizationState = &rs; gp.pMultisampleState = &ms; gp.pColorBlendState = &bl; gp.pDynamicState = &dy;
      gp.layout = P_.lay; gp.renderPass = rpOffClear;
      VkPipeline pl = VK_NULL_HANDLE;
      if (vkCreateGraphicsPipelines(D.d, VK_NULL_HANDLE, 1, &gp, nullptr, &pl) != VK_SUCCESS) continue;
      pipes.push_back(pl);
      auto run = [&](int K) {
        std::vector<double> t;
        for (int rep = 0; rep < 5; rep++) {
          oneShot([&](VkCommandBuffer c) {
            vkCmdResetQueryPool(c, qp, 0, 2);
            VkClearValue cv{};
            VkRenderPassBeginInfo bi{VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO};
            bi.renderPass = rpOffClear; bi.framebuffer = fb;
            bi.renderArea = {{0, 0}, {static_cast<uint32_t>(W), static_cast<uint32_t>(H)}};
            bi.clearValueCount = 1; bi.pClearValues = &cv;
            vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, qp, 0);
            vkCmdBeginRenderPass(c, &bi, VK_SUBPASS_CONTENTS_INLINE);
            VkViewport v{0, 0, static_cast<float>(W), static_cast<float>(H), 0, 1};
            vkCmdSetViewport(c, 0, 1, &v);
            vkCmdSetScissor(c, 0, 1, &bi.renderArea);
            vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, pl);
            vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, P_.lay, 0, 1, &set0[0], 0, nullptr);
            const float pcv[12] = {1, 1, 0.9999f, 0.0001f, 1, static_cast<float>(layers), 0, 0, 0, 0, 0, 0};
            vkCmdPushConstants(c, P_.lay, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, sizeof(vkc::PC), pcv);
            vkCmdDraw(c, static_cast<uint32_t>(6 * K), 1, 0, 0);
            vkCmdEndRenderPass(c);
            vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qp, 1);
          });
          uint64_t q[2] = {0, 0};
          if (vkGetQueryPoolResults(D.d, qp, 0, 2, sizeof q, q, 8, VK_QUERY_RESULT_64_BIT | VK_QUERY_RESULT_WAIT_BIT) == VK_SUCCESS)
            t.push_back(static_cast<double>(q[1] - q[0]) * D.tsPeriod / 1e6);
        }
        std::sort(t.begin(), t.end());
        return t.empty() ? 0.0 : t[t.size() / 2];
      };
      const double m2 = run(2), m8 = run(8);
      const double perScreen = (m8 - m2) / 6;
      const double perM = perScreen / (static_cast<double>(W) * H / 1e6);
      char b[300];
      std::snprintf(b, sizeof b, "SNRUN {\"ev\":\"cost\",\"name\":\"%s\",\"ms2\":%.4f,\"ms8\":%.4f,\"msPerScreen\":%.4f,\"msPerMFrag\":%.4f,\"w\":%d,\"h\":%d,\"layers\":%d}",
                    k.n, m2, m8, perScreen, perM, W, H, layers);
      logLine(b);
    }
    filterScene();
    logLine("SNRUN {\"ev\":\"costDone\",\"n\":" + std::to_string(pipes.size()) + "}");
    for (VkPipeline p : pipes) vkDestroyPipeline(D.d, p, nullptr);
    for (auto &kv : mods)
      if (kv.second) vkDestroyShaderModule(D.d, kv.second, nullptr);
    vkDestroyQueryPool(D.d, qp, nullptr);
    vkDestroyFramebuffer(D.d, fb, nullptr);
    D.free(img);
    tsValid[0] = tsValid[1] = false;
    (void)E;
  }

  // (decimoquinta prueba, "El filtro de Vello") la escena sintética, igual a la del programa de Vello (tools/t15/vello):
  // 1080 × 2400, imágenes de pantalla completa a 1:1 con alfa, una encima de otra (2 y 8), y 8 más 14 grupos con opacidad
  // (dos imágenes que se superponen, primero a una página y después a la pantalla, como las capas de los posts: 2,65
  // pantallas en total, lo que mide Toda extrema). 60 cuadros seguidos de cada una
  void filterScene() {
    static constexpr int FW = 1080, FH = 2400, GW = 1000, GH = 490;
    ritPipes();
    vkc::Img src = D.image(VK_FORMAT_R8G8B8A8_UNORM, FW, FH, 1, VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT, VK_IMAGE_ASPECT_COLOR_BIT);
    vkc::Img dst = D.image(VK_FORMAT_R8G8B8A8_UNORM, FW, FH, 1, RT_, VK_IMAGE_ASPECT_COLOR_BIT);
    vkc::Img page = D.image(VK_FORMAT_R8G8B8A8_UNORM, VLP_W, 3520, 1, RT_, VK_IMAGE_ASPECT_COLOR_BIT);
    vkc::Buf up = D.buffer(static_cast<VkDeviceSize>(FW) * FH * 4, VK_BUFFER_USAGE_TRANSFER_SRC_BIT);
    uint32_t h = 1;
    for (int y = 0; y < FH; y++)
      for (int x = 0; x < FW; x++) {
        h = h * 1664525u + 1013904223u;
        const int a = 128 + ((x / 60 + y / 60) & 1) * 64;
        const int v[3] = {x * 255 / FW, y * 255 / FH, static_cast<int>(h >> 28) * 8};
        uint8_t *o = up.p + (static_cast<size_t>(y) * FW + x) * 4;
        for (int c = 0; c < 3; c++) o[c] = static_cast<uint8_t>(v[c] * a / 255);
        o[3] = static_cast<uint8_t>(a);
      }
    oneShot([&](VkCommandBuffer c) {
      vkc::barrier(c, src.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0, VK_ACCESS_TRANSFER_WRITE_BIT, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT);
      VkBufferImageCopy bc{};
      bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
      bc.imageExtent = {FW, FH, 1};
      vkCmdCopyBufferToImage(c, up.b, src.i, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &bc);
      vkc::barrier(c, src.i, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
    });
    VkFramebuffer fd = vkc::makeFB(D, rpOffClear, {dst.v}, FW, FH), fp = vkc::makeFB(D, rpOffClear, {page.v}, VLP_W, 3520);
    VkPipeline pl = ritPipe(rpOffClear);
    VkDescriptorPool dp = VK_NULL_HANDLE;
    VkDescriptorPoolSize ps{VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 2};
    VkDescriptorPoolCreateInfo pc{VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO};
    pc.maxSets = 2; pc.poolSizeCount = 1; pc.pPoolSizes = &ps;
    VKC(vkCreateDescriptorPool(D.d, &pc, nullptr, &dp));
    VkDescriptorSet ds[2];
    for (int k = 0; k < 2; k++) {
      VkDescriptorSetAllocateInfo da{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO};
      da.descriptorPool = dp; da.descriptorSetCount = 1; da.pSetLayouts = &ritSL_;
      VKC(vkAllocateDescriptorSets(D.d, &da, &ds[k]));
      VkDescriptorImageInfo ii{samp, k ? page.v : src.v, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
      VkWriteDescriptorSet w{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
      w.dstSet = ds[k]; w.descriptorCount = 1; w.descriptorType = VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER; w.pImageInfo = &ii;
      vkUpdateDescriptorSets(D.d, 1, &w, 0, nullptr);
    }
    VkQueryPool qp = VK_NULL_HANDLE;
    VkQueryPoolCreateInfo qi{VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO};
    qi.queryType = VK_QUERY_TYPE_TIMESTAMP; qi.queryCount = 2;
    VKC(vkCreateQueryPool(D.d, &qi, nullptr, &qp));
    auto pass = [&](VkCommandBuffer c, VkFramebuffer fb, int w, int hh, int set) {
      VkClearValue cv{};
      VkRenderPassBeginInfo bi{VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO};
      bi.renderPass = rpOffClear; bi.framebuffer = fb; bi.renderArea = {{0, 0}, {static_cast<uint32_t>(w), static_cast<uint32_t>(hh)}};
      bi.clearValueCount = 1; bi.pClearValues = &cv;
      vkCmdBeginRenderPass(c, &bi, VK_SUBPASS_CONTENTS_INLINE);
      VkViewport v{0, 0, static_cast<float>(w), static_cast<float>(hh), 0, 1};
      vkCmdSetViewport(c, 0, 1, &v);
      vkCmdSetScissor(c, 0, 1, &bi.renderArea);
      vkCmdBindPipeline(c, VK_PIPELINE_BIND_POINT_GRAPHICS, pl);
      vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, ritPL_, 0, 1, &ds[set], 0, nullptr);
    };
    // (un rectángulo de w × h en (x, y), desde (u, v) de una textura de tw × th; todo en px)
    auto rect = [&](VkCommandBuffer c, float x, float y, float w, float hh, float u, float v, float tw, float th, float W, float H, float al) {
      const float p[16] = {x, y, x + w, y + hh, u / tw, v / th, (u + w) / tw, (v + hh) / th, (u + 0.5f) / tw, (v + 0.5f) / th, (u + w - 0.5f) / tw, (v + hh - 0.5f) / th, W, H, al, 0};
      vkCmdPushConstants(c, ritPL_, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, sizeof p, p);
      vkCmdDraw(c, 6, 1, 0, 0);
    };
    const struct { const char *n; int k, g; } SC[3] = {{"capas2", 2, 0}, {"capas8", 8, 0}, {"capas8g14", 8, 14}};
    for (const auto &q : SC) {
      std::vector<double> t;
      for (int rep = 0; rep < 60; rep++) {
        oneShot([&](VkCommandBuffer c) {
          vkCmdResetQueryPool(c, qp, 0, 2);
          vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, qp, 0);
          if (q.g) {
            pass(c, fp, VLP_W, 3520, 0);
            for (int g = 0; g < q.g; g++) {
              const float x = static_cast<float>((g & 1) * 1088), y = static_cast<float>((g >> 1) * 500);
              rect(c, x, y, 700, 343, 40, 60, FW, FH, VLP_W, 3520, 1);
              rect(c, x + 300, y + 147, 700, 343, 200, 900, FW, FH, VLP_W, 3520, 1);
            }
            vkCmdEndRenderPass(c);
          }
          pass(c, fd, FW, FH, 0);
          for (int k = 0; k < q.k; k++) rect(c, 0, 0, FW, FH, 0, 0, FW, FH, FW, FH, 1);
          if (q.g) vkCmdBindDescriptorSets(c, VK_PIPELINE_BIND_POINT_GRAPHICS, ritPL_, 0, 1, &ds[1], 0, nullptr);
          for (int g = 0; g < q.g; g++) rect(c, 40, static_cast<float>(g * 146), GW, GH, static_cast<float>((g & 1) * 1088), static_cast<float>((g >> 1) * 500), VLP_W, 3520, FW, FH, 0.5f);
          vkCmdEndRenderPass(c);
          vkCmdWriteTimestamp(c, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, qp, 1);
        });
        uint64_t z[2] = {0, 0};
        if (vkGetQueryPoolResults(D.d, qp, 0, 2, sizeof z, z, 8, VK_QUERY_RESULT_64_BIT | VK_QUERY_RESULT_WAIT_BIT) == VK_SUCCESS) t.push_back(static_cast<double>(z[1] - z[0]) * D.tsPeriod / 1e6);
      }
      std::sort(t.begin(), t.end());
      char b[200];
      if (!t.empty()) {
        std::snprintf(b, sizeof b, "SNRUN {\"ev\":\"cost\",\"name\":\"filtro-%s\",\"ms\":%.4f,\"p10\":%.4f,\"p90\":%.4f,\"n\":%zu}", q.n, t[t.size() / 2], t[t.size() / 10], t[t.size() * 9 / 10], t.size());
        logLine(b);
      }
    }
    vkDestroyPipeline(D.d, pl, nullptr);
    vkDestroyQueryPool(D.d, qp, nullptr);
    vkDestroyDescriptorPool(D.d, dp, nullptr);
    vkDestroyFramebuffer(D.d, fd, nullptr);
    vkDestroyFramebuffer(D.d, fp, nullptr);
    D.free(src); D.free(dst); D.free(page); D.free(up);
  }

  // ---------- la captura de la verificación ----------
  bool snapping = false;
  std::vector<SkIRect> snapBlur, snapNest;
  void snapshot(int slot, int s) {
    Engine &E = Engine::get();
    const int W = static_cast<int>(std::ceil(E.vw * E.dpr)), H = static_cast<int>(std::ceil(E.vh * E.dpr));
    if (snapW != W || snapH != H || !snapImg.i) {
      vkDeviceWaitIdle(D.d);
      if (fbSnap) vkDestroyFramebuffer(D.d, fbSnap, nullptr);
      if (fbSnapTile) vkDestroyFramebuffer(D.d, fbSnapTile, nullptr);
      if (fbSnap0) vkDestroyFramebuffer(D.d, fbSnap0, nullptr);
      if (snapImg.i) D.free(snapImg);
      D.free(bRead);
      snapImg = D.image(swFmt, W, H, 1, VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT, VK_IMAGE_ASPECT_COLOR_BIT);
      att[1] = makeAtt(W, H, att[1]);
      fbSnap = vkc::makeFB(D, rpSnap, {snapImg.v, att[1].ds.v}, W, H);
      fbSnap0 = vkc::makeFB(D, rpSnap0, {snapImg.v}, W, H);
      fbSnapTile = vkc::makeFB(D, rpTileSnap, {snapImg.v, att[1].aux1.v, att[1].aux2.v, att[1].ds.v}, W, H);
      bRead = D.buffer(static_cast<VkDeviceSize>(W) * H * 4, VK_BUFFER_USAGE_TRANSFER_DST_BIT);
      snapW = W; snapH = H;
    }
    // (la cuenta del shader de vértices: cada vértice escribe dónde quedó, para compararlo con la de la CPU)
    const bool vs = P_.juego == 0;  // (decimoctava prueba: los shaders del banco no tienen la variante que escribe los vértices)
    espejo18();
    if (vs && bDbg.size < CAP_V * 16) {
      vkDeviceWaitIdle(D.d);
      D.free(bDbg);
      bDbg = D.buffer(static_cast<VkDeviceSize>(CAP_V) * 16, VK_BUFFER_USAGE_STORAGE_BUFFER_BIT);
      setDirty[0] = setDirty[1] = true;
    }
    if (vs) std::memset(bDbg.p, 0xFF, static_cast<size_t>(CAP_V) * 16);
    dbgVs = vs;
    snapping = true;
    resetHalf();
    ritReset();
    Target T;
    T.fb = fbSnap; T.fb0 = fbSnap0; T.fbT = fbSnapTile; T.rp = rpSnap; T.rp0 = rpSnap0; T.rpT = rpTileSnap; T.w = W; T.h = H; T.at = &att[1];
    ritWarm(T, s);
    const std::vector<SkIRect> blur17 = warm17(T, s);
    snapSame_ = E.cfg.vquieto;
    buildFrame(E.snapT, E.snapY, s, true);
    snapSame_ = false;
    snapBlur.insert(snapBlur.end(), blur17.begin(), blur17.end());
    figs17_.insert(figs17_.end(), figsWarm_.begin(), figsWarm_.end());
    oneShot([&](VkCommandBuffer cb) {
      record(cb, T, s, false);
      VkBufferImageCopy bc{};
      bc.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
      bc.imageExtent = {static_cast<uint32_t>(W), static_cast<uint32_t>(H), 1};
      vkCmdCopyImageToBuffer(cb, snapImg.i, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, bRead.b, 1, &bc);
    });
    extra17_ = extra17();
    std::string half;
    const bool rit = ritOn_ && !E.cfg.vdesvRef;
    if (rit) {
      const std::vector<uint8_t> first(bRead.p, bRead.p + static_cast<size_t>(W) * H * 4);
      const FrameCnt keep = fc_;
      const auto nest = snapNest;
      const auto blur = snapBlur;
      dbgVs = false;
      half = ritCheck(T, s, first);
      fc_ = keep;
      snapNest = nest;
      snapBlur = blur;
      std::memcpy(bRead.p, first.data(), first.size());
    } else if (E.cfg.vlhalf && !E.cfg.vdesvRef) {
      const std::vector<uint8_t> first(bRead.p, bRead.p + static_cast<size_t>(W) * H * 4);
      const FrameCnt keep = fc_;
      const auto nest = snapNest;
      const auto blur = snapBlur;
      dbgVs = false;
      half = halfCheck(T, s);
      fc_ = keep;
      snapNest = nest;
      snapBlur = blur;
      std::memcpy(bRead.p, first.data(), first.size());
    }
    resetHalf();
    ritReset();
    ritStill_ = false;
    snapping = false;
    dbgVs = false;
    forceSync = 2;
    chunks.clear();
    Engine::Snap &S = E.snaps[slot];
    S.w = W; S.h = H; S.t = E.snapT; S.y = E.snapY; S.calls = fc_.calls;
    S.nest = snapNest;
    S.blur = snapBlur;
    S.px.assign(static_cast<size_t>(W) * H, 0);
    std::memcpy(S.px.data(), bRead.p, S.px.size() * 4);
    if (swFmt == VK_FORMAT_B8G8R8A8_UNORM)
      for (auto &p : S.px) p = (p & 0xFF00FF00u) | ((p >> 16) & 0xFFu) | ((p & 0xFFu) << 16);
    // (con halfCheck, los nodos ya son los del último cuadro: la cuenta de los vértices no se compara)
    // (con vdesvref, lo de los posts en su textura ya se soltó)
    std::string v = vs && half.empty() && !(E.cfg.vdesvRef && !E.cfg.vdesv) ? vsCheck(s) : "";
    vsResult = v;
    char b[400];
    std::snprintf(b, sizeof b, "\"vk\":true,\"calls\":%d,\"ind\":%d,\"passes\":%d,\"lVert\":%d,\"lPre\":%d,\"lTile\":%d,\"lNoFit\":%d,\"pages\":%d,\"low\":%d,\"live\":%d,\"steps\":%d,\"ana\":%d,\"occl\":%d%s%s",
                  fc_.calls, fc_.ind, fc_.passes, fc_.lVert, fc_.lPre, fc_.lTile, fc_.lNoFit, fc_.pages, fc_.low, fc_.live, fc_.steps, fc_.ana, fc_.occl, v.empty() ? "" : ",\"vs\":", v.c_str());
    S.extra = b + std::string(",\"placas\":") + std::to_string(static_cast<int>(fc_.n9[N13_PLATE])) + extra16() + extra17_ + (half.empty() ? "" : std::string(rit ? ",\"rit\":" : ",\"half\":") + half);
    E.snapResult = std::string("{\"ok\":true,\"slot\":") + std::to_string(slot) + ",\"w\":" + std::to_string(W) + ",\"h\":" + std::to_string(H) +
                   ",\"calls\":" + std::to_string(fc_.calls) + ",\"t\":" + std::to_string(E.snapT) + ",\"y\":" + std::to_string(E.snapY) + "," + S.extra + "}";
  }
  // la cuenta del shader de vértices contra la de la CPU (buildQuad y buildFan de SpikeFeed.h, con las mismas matrices)
  std::string vsCheck(int s) {
    Engine &E = Engine::get();
    const float *dbg = reinterpret_cast<const float *>(bDbg.p);
    double maxAbs = 0, maxRel = 0;
    long nv = 0, nOps = 0;
    for (PostGeo *gp : vis) {
      PostGeo &g = *gp;
      Prog &P = *g.P;
      const std::vector<float> &O = P.ops;
      const vkc::SV *V = reinterpret_cast<const vkc::SV *>(bV.p);
      for (int k = 0; k < static_cast<int>(O.size() / OPS); k++) {
        const int o = k * OPS;
        const int code = static_cast<int>(O[o]);
        if (code != QUAD && code != QUAD_BOX && code != TRI) continue;
        if (g.opIdx[k] == NONE) continue;
        const int n = static_cast<int>(O[o + 2]);
        const float *m = n >= 0 ? g.ne + n * ST : P.post0;
        Prim pr;
        if (code == TRI) {
          const Obj &ob = P.objs[static_cast<int>(O[o + 1])];
          E.buildFan(pr, m, ob.pts, ob.bw, ob.bh);
        } else {
          const int sp = static_cast<int>(O[o + 1]);
          const std::vector<float> *mesh = sp < static_cast<int>(P.MS.size()) && !P.MS[sp].empty() ? &P.MS[sp] : nullptr;
          std::vector<float> pm;
          if (const BoxG *B = splitOf(P, sp)) {
            // (arm3: la malla partida, en el orden en que se armó)
            pm.push_back(static_cast<float>(B->polys.size()));
            for (const auto &pl : B->polys) {
              pm.push_back(static_cast<float>(pl.n));
              pm.insert(pm.end(), B->uv.begin() + 2 * static_cast<long>(pl.v0), B->uv.begin() + 2 * static_cast<long>(pl.v0 + pl.n));
            }
            mesh = &pm;
          }
          Engine::buildQuad(pr, code == QUAD_BOX ? m + 6 : m, P.SPR.data() + sp * SS, mesh);
        }
        // (los vértices de esta operación, en el orden en que se armaron)
        uint32_t v0 = NONE;
        for (uint32_t q = g.vOff; q < g.vOff + g.vN; q++)
          if ((V[q].ref & 0x0FFFFFFFu) == g.opIdx[k]) { v0 = q; break; }
        if (v0 == NONE) continue;
        bool any = false;
        for (size_t q = 0; q < pr.pos.size(); q++) {
          const float *d = dbg + (v0 + q) * 4;
          if (std::isnan(d[0]) || d[3] != 0) continue;
          const double ex = pr.pos[q].fX, ey = pr.pos[q].fY + g.top;
          const double da = std::max(std::fabs(d[0] - ex), std::fabs(d[1] - ey));
          maxAbs = std::max(maxAbs, da);
          maxRel = std::max(maxRel, da / std::max(1.0, std::max(std::fabs(ex), std::fabs(ey))));
          nv++;
          any = true;
        }
        if (any) nOps++;
      }
    }
    (void)s;
    char b[200];
    std::snprintf(b, sizeof b, "{\"verts\":%ld,\"ops\":%ld,\"maxAbs\":%.6f,\"maxRel\":%.8f,\"ok\":%s}", nv, nOps, maxAbs, maxRel, nv > 0 && maxRel <= 1e-4 ? "true" : "false");
    return b;
  }
};

}  // namespace snfeed
