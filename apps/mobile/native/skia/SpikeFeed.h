#pragma once
// Spike Soulnet: el motor de la feed ("Renderer propio para el cuadro", docs/tecnologia.md). Lo que comparten el renderer
// propio (SpikeVk.h, que arma y dibuja el cuadro en Vulkan), el armado del atlas (src/render/arm3.js y SpikePrep.h) y la app:
// - los programas de los posts (Feed.setProg o setProgKey: llegan una vez) y las matrices de sus nodos, calculando en cada
//   cuadro solo lo que cambia: lo quieto una vez, lo animado por scroll cuando cambia el avance del post y lo animado por
//   tiempo siempre (evalPost);
// - la geometría de cada caja y de cada figura, y el Fondo con su transformación de un post al siguiente (morphList);
// - la cola del hilo de render (SpikeFeedThread.cpp): lo que se sube al atlas y los programas, en orden;
// - lo que se mide (Stats, el registro por cuadro y por post) y las capturas de la verificación;
// - Skia.Feed, lo que llama la app.
// Hasta la decimocuarta prueba este archivo tenía además el cuadro dibujado con Skia; se borró al adoptar el renderer propio.
#include "SpikeHilos18.h"
#include <jsi/jsi.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <sys/stat.h>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <sched.h>
#include <time.h>
#include <utility>
#include <vector>

#include "SpikeAnim.h"

#include "JsiSkCanvas.h"
#include "JsiSkData.h"
#include "JsiSkImage.h"
#include "JsiSkNativeObjects.h"
#include "JsiSkPath.h"
#include "JsiSkRRect.h"
#include "JsiSkSurface.h"

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdocumentation"
#include "include/core/SkCanvas.h"
#include "include/core/SkData.h"
#include "include/core/SkImage.h"
#include "include/core/SkImageInfo.h"
#include "include/core/SkPaint.h"
#include "include/core/SkPath.h"
#include "include/core/SkPixmap.h"
#include "include/core/SkRRect.h"
#include "include/core/SkSurface.h"
#include "include/core/SkStream.h"
#include "include/encode/SkPngEncoder.h"
#pragma clang diagnostic pop

#ifdef __ANDROID__
#include <android/log.h>
#include <android/trace.h>
#include <dlfcn.h>
#endif
#include <sys/stat.h>

namespace snfeed {

namespace jsi = facebook::jsi;

constexpr int SS = 14;      // largo de cada caja: page, a8, lx, ly, lw, lh, u0, v0, u1, v1, u2, v2, u3, v3
constexpr int OPS = 8;      // largo de cada operación
constexpr int PAGE = 2048;  // ancho de las páginas (y de la página en vivo): el shader de varias páginas corre u de a 2048
constexpr int LOW_W = 2048;
constexpr int LOW_H = 2048;
constexpr int LIVE_W = 2048;
// (sexta prueba) las páginas de capas: la segunda solo si una capa armada antes tiene adentro otra (la de afuera va en la
// otra página: no se puede leer la página en la que se dibuja)
constexpr int LIVE_H = 1024;
enum Op { QUAD = 1, TRI, CLIP_RRECT, CLIP_PATH, POP, LAYER, LAYER_PLAIN, MASK, QUAD_BOX, LOW_BEGIN, LOW_END, MCLIP_BEGIN, MCLIP_END };
enum Kind { K_FIG = 0, K_TEX, K_IMAGE, K_TEXT, K_GROUP };

using Clock = std::chrono::steady_clock;
inline double msSince(Clock::time_point a) { return std::chrono::duration<double, std::milli>(Clock::now() - a).count(); }

// ---------- marcas en la traza ----------
inline void traceBegin(const char *n) {
#ifdef __ANDROID__
  ATrace_beginSection(n);
#else
  (void)n;
#endif
}
inline void traceEnd() {
#ifdef __ANDROID__
  ATrace_endSection();
#endif
}
// (ATrace_setCounter es de la API 29: se busca en tiempo de ejecución)
inline void traceCounter(const char *n, int64_t v) {
#ifdef __ANDROID__
  using Fn = void (*)(const char *, int64_t);
  static Fn fn = reinterpret_cast<Fn>(dlsym(RTLD_DEFAULT, "ATrace_setCounter"));
  if (fn) fn(n, v);
#else
  (void)n; (void)v;
#endif
}
inline void logLine(const std::string &s) {
#ifdef __ANDROID__
  __android_log_print(ANDROID_LOG_INFO, "ReactNativeJS", "%s", s.c_str());
#else
  (void)s;
#endif
}

// ---------- el programa de un post (atlas.js, buildProgram, y el Fondo de buildFondo) ----------
struct Obj {
  int t = 0;  // 0 abanico (figura sólida), 1 rectángulo, 2 rect redondeado, 3 camino
  std::vector<SkPoint> pts;
  float bw = 0, bh = 0;
  SkRect r = SkRect::MakeEmpty();
  SkRRect rr;
  SkPath path;
};

// un elemento del Fondo (buildFondo), con lo que hace falta para transformarlo en el de otro post (fondoc.js, morphC)
struct FEl {
  int k = K_FIG;
  std::string ck;  // clave de compatibilidad (tipo y textura, imagen o texto y fuente)
  int shape = 0;
  float x = 0, y = 0, w = 0, h = 0, soft = 0, op = 1, RW = 0, RH = 0, bw = 0, bh = 0, alpha = 1, size = 0;
  float rgb[3] = {255, 255, 255};
  int sp = -1;
  bool tri = false, blurEl = false, hasKclip = false;
  SkPath kclip;
  std::vector<double> anims;  // AS por animación (en double, como en JS)
  std::vector<SkPoint> pts;  // la forma, en fracciones de la caja
  std::vector<FEl> kids;
};

// lo que se guarda de una caja (o un abanico) de un post, relativo al post (con su borde de arriba en 0)
struct Prim {
  std::vector<SkPoint> pos, tex;
  std::vector<uint16_t> idx;
  std::vector<SkColor> col;
  SkRect box = SkRect::MakeEmpty();
  float fill = 0;
  bool valid = false;
  bool hasColor = false;
  SkColor color = 0;
  int fanN = 0;  // en un abanico: cuántos puntos tiene la forma (el color de afuera es transparente)
  int stamp = -1;  // el cuadro en que se calculó (para no recalcularla dos veces en el mismo)
};

// (duodécima prueba, arm3) una caja armada en C++ (finishPcs): su malla entera (como en MS; con [0], una caja transparente:
// no se dibuja) y, si va en más de un mosaico, sus pedazos y la malla partida en ellos. (u, v): fracciones de la caja
struct BoxG {
  int w = 0, h = 0;
  std::vector<float> mesh;
  bool split = false;
  struct Pc {
    int page = 0;
    float ox = 0, oy = 0;              // se suma al lugar en px de la caja para dar el de la página
    float u0 = 0, v0 = 0, u1 = 0, v1 = 0;  // el rect de lo que pinta
    uint32_t p0 = 0, p1 = 0;           // sus polígonos en `polys`
  };
  struct Poly { uint32_t v0 = 0, n = 0; };
  std::vector<Pc> pcs;                 // (sin los transparentes)
  std::vector<Poly> polys;             // por pedazo
  std::vector<float> uv;               // u, v de cada vértice
  int id18 = -1;                       // (decimoctava prueba) parte * 4096 + caja: de quién son los pedazos
  // (decimoctava prueba, SpikeVk18D.h) las copias al atlas de sus pedazos: la página y el rect
  struct Sub { int page = 0, x = 0, y = 0, w = 0, h = 0; };
  std::vector<Sub> sub18;
  // (decimoctava prueba, X_FINA) la malla fina (SpikeMalla18.h), si conviene: entera y, con pedazos, los polígonos de cada uno
  // (los de pcs[j], de finaP[j] a finaP[j + 1])
  std::vector<float> meshF, uvF;
  std::vector<Poly> polysF;
  std::vector<uint32_t> finaP;
};

struct Prog {
  int i = 0, gen = 0, level = 0;
  std::vector<std::shared_ptr<BoxG>> BX;  // (arm3) por caja, o vacío
  float W = 0, H = 0, tilt = 0, ovTop = 0, ovBottom = 0;
  std::vector<float> N, ops, SPR;
  std::vector<double> A;  // (las animaciones, en double)
  std::vector<std::vector<float>> MS;
  std::vector<Obj> objs;
  bool hasOpaque = false;
  float oq[5] = {0, 0, 0, 0, 0};  // x, y, w, h, r
  std::vector<FEl> fondo;
  // por nodo: 0 quieto, 1 animado solo por scroll, 2 por tiempo (con lo heredado del contenedor)
  std::vector<uint8_t> cls;
  // estado entre cuadros
  std::vector<float> ne;
  std::vector<uint8_t> neValid, neChanged;
  float post0[6] = {1, 0, 0, 1, 0, 0};  // la matriz del post con su borde de arriba en 0
  double lastP = -9;
  // (sexta prueba) por operación: dónde termina lo que abre (POP o MCLIP_END; -1 si no abre nada)
  std::vector<int> match;
  // (séptima prueba) cambia cada vez que cambia algo de las cajas (para volver a armar sus vértices en la GPU); y el nodo
  // de la figura opaca (para no pintar lo tapado), o -1
  int geomVer = 0;
  int oqNode = -1;
  // (undécima prueba) la calidad de cada caja: 0 la final (resolución completa), 1 el borrador, 2 + nivel si está reducida;
  // notFull: cuántas no están en la final; maxQ: la peor
  std::vector<uint8_t> q;
  int notFull = 0, maxQ = 0;
  void recountQ() {
    notFull = 0; maxQ = 0;
    for (uint8_t x : q) { if (x) notFull++; if (x > maxQ) maxQ = x; }
  }
  int nodes() const { return static_cast<int>(N.size() / NS); }
};

// un elemento del Fondo en este cuadro: quieto (de un post) o transformándose (de dos)
struct MEl {
  const FEl *a = nullptr;
  const Prog *pa = nullptr;
  const FEl *b = nullptr;  // (el del otro post, si es compatible: para la aproximación de lo que cambia de forma)
  const Prog *pb = nullptr;
  double ta = 1, tb = 0;
  int k = 0;
  double x = 0, y = 0, w = 0, h = 0, soft = 0, op = 1, bw = 0, bh = 0, alphaK = 1;
  double rgb[3] = {255, 255, 255};
  bool geo = false;
  int ptsOff = -1, ptsN = 0;  // en mpts (si se interpolaron); si no, los de a
  AnimSet sets[2];
  int nsets = 0;
  int kidsOff = 0, kidsN = 0;
};

struct Cfg {
  // inc: recalcular solo los nodos que cambian; thread: lo que llega de JS pasa por la cola del hilo de render (la feed);
  // sin él, los programas se instalan al llegar (check4.js, que no abre ninguna superficie)
  // (X18_COLA y X18_INC: la decimocuarta prueba dejó de pasar thread e inc desde la app; se vuelven a prender con x18)
  static constexpr uint64_t X18_COLA = 1ull << 49, X18_INC = 1ull << 50, X18_BORRADOR = 1ull << 51;
  bool inc = false, thread = false;
  // (diagnóstico) sin el Fondo, sin los posts, sin la transformación del Fondo, con el tiempo quieto
  bool noFondo = false, noPosts = false, noMorph = false, frozen = false;
  double ubMs = 2;
  double hz = 60;
  // (séptima prueba, "Renderer propio para el cuadro") cada parte de la GPU con su opción: vtile (6, las capas en el
  // mosaico), vdepth (7, no pintar lo tapado), vlow (8, lo desenfocado a baja resolución), vsoft (9, el desenfoque de la
  // transformación del Fondo en el shader) y vastc (10, las páginas a color comprimidas con ASTC)
  bool vtile = false, vdepth = false, vlow = false, vsoft = false, vastc = false;
  // (prueba rápida de la GPU, "Prueba rápida: por qué cuesta la GPU del renderer propio") vhue: el tono una vez por caja
  // (1: la matriz armada en el shader de vértices; 2: armada en el hilo de render y leída del buffer de nodos); vcard: la
  // tarjeta solo donde hace falta. El conteo de píxeles por variante va con vkDbg 8192.
  int vhue = 0;
  bool vcard = false;
  // (vcardg: además, las cajas sin malla que cruzan un borde recto de la tarjeta se recortan como geometría contra su
  // rectángulo; se usa con vcard)
  bool vcardg = false;
  // (octava prueba, "GPU del renderer propio: menos fragmentos y fragmentos más baratos") vocc: la oclusión entre
  // elementos (los centros opacos en la profundidad); vcardc: la tarjeta recortada en la CPU; vlaymesh: mallas justas
  // para las capas; vmesh2: mallas más ajustadas al armar (en atlas.js); vsmall: programas chicos (una variante por
  // combinación, agrupadas); vfast: el shader de píxeles revisado (mediump, textureLod y texelFetch; vfaste: además,
  // las distancias a los bordes de las máscaras en el shader de píxeles)
  bool vocc = false, vcardc = false, vlaymesh = false, vsmall = false;
  int vfast = 0;
  // (medición) vflat: la variante (clase de pasada | tipo << 4 | FEAT << 8) que se dibuja con el shader plano, con sus
  // números interpolados (-1: ninguna); vcost: correr el modelo de costo al empezar (y seguir con la feed)
  double vflat = -1;
  bool vcost = false;
  bool atlasDump = false;  // (diagnóstico, opción atlas: las páginas en PNG a los 6 s; SpikeVk.h, dumpAtlas)
  // (novena prueba, "Después de la octava prueba: arreglos y menos fragmentos") vlclear: la pasada de capas sin cargar
  // (cada vuelta empieza limpiando); vknock: las capas de 2 o 3 piezas con la cobertura de lo de arriba; vrs: sombreado
  // variable (si el dispositivo lo tiene); vdyn: resolución dinámica en el hilo propio (1, agrandando con una pasada
  // propia; 2, achicando la superficie con setFixedSize; vdynFix: fija en 0,9, para la verificación); vsplit: cada
  // pedazo de cada caja con el programa más barato; vwarm: los programas que se usaron antes, creados al empezar (con la
  // caché de pipelines guardada); vmem0: las superficies auxiliares como antes del arreglo 3 (todas al empezar)
  bool vlclear = false, vknock = false, vrs = false, vsplit = false, vwarm = false, vmem0 = false;
  // (décima prueba, "Lo que se transforma en el Fondo, a baja resolución" y "Lo que queda fuera de la pantalla") vlowm:
  // las figuras desenfocadas que se transforman también van a los tramos a baja resolución (sobre vlow); vsclear: las
  // pasadas del desenfoque en vivo limpian su textura entera (sin traer nada de la memoria); vscr: lo que queda entero
  // fuera de la pantalla no se recorta, no se desenfoca ni se manda
  bool vlowm = false, vsclear = false, vscr = false;
  int vdyn = 0;
  double vdynFix = 0;
  // (diagnóstico del renderer propio, bits: 1 shader de píxeles trivial en los posts, 2 sin tarjeta ni máscaras, 4 sin
  // dibujo indirecto, 8 sin el desenfoque en vivo del Fondo)
  int vkDbg = 0;
  // (duodécima prueba) vin: descartar cada pedazo de lo que está dentro de otro elemento y cae entero fuera de su contenedor
  bool vin = false;
  // las capas de cada clase del atlas, reservadas al empezar (si falta una, se cuenta: layerMiss)
  int resA8 = 0, resRgba = 0;
  // (decimotercera prueba) vplaca: un post que se ve sin nada armado, con una placa del color de su tarjeta, y el Fondo no
  // desaparece por un post sin armar; vlfit: cada capa reserva solo el rectángulo de lo que se pinta adentro; vlhalf: a
  // 120 Hz, cada capa se pinta cada dos cuadros; vf16: el shader de píxeles con float16_t explícito (si el dispositivo lo
  // tiene). placaAll (verificación): la placa en lugar de cada post, aunque esté armado
  bool pace = true, pace2 = false;  // (scroll parejo; pace2: unos 41 ms hasta la pantalla; con pace3, 57, que con 4 búferes hacía perder cuadros)
  bool vplaca = false, vlfit = false, vlhalf = false, vf16 = false, placaAll = false;
  // (decimoquinta prueba, "Los posts a su propio ritmo") vritmo: 0, todos a 120; 1, cada post a 120, 90, 80 o 60 según lo que
  // tarda la GPU; 90, 80 o 60, todos a ese. vrapido: al deslizar rápido, lo que va por textura se pinta a 0,8. vadpf: el
  // hilo de render le avisa al sistema cuánto tarda (PerformanceHintManager)
  int vritmo = 0;
  bool vrapido = false, vadpf = false;
  // (decimosexta prueba, "Pintar menos en los posts") vmesh3: el umbral (px) de las mallas con los lados justos (0, las de
  // siempre); vnucleo: la malla interior descarta lo que tapa; vfondoc: el Fondo recortado debajo de la figura que cubre la
  // tarjeta; vdesv: el desvanecido del post entero, repintando el Fondo encima. vdesvRef (verificación): el post armado en
  // una textura y copiado con su opacidad
  double vmesh3 = 0;
  bool vnucleo = false, vfondoc = false, vdesv = false, vdesvRef = false;
  // (decimoséptima prueba) vpasos: la transformación del Fondo con pasos ya desenfocados y guardados; vquieto: no volver a
  // desenfocar una forma que no cambió
  bool vpasos = false, vquieto = false;
  // (decimoctava prueba, "Instrucción por instrucción") los cambios de la prueba, un bit cada uno (ver SpikeVk18.h)
  uint64_t x18 = 0;
  // ("Los cuadros que quedan al deslizar rápido", SpikeDesliza.h) vlmov: vlhalf solo al deslizar rápido; demlanz: un período más
  // de margen, solo en los lanzamientos
  bool vlmov = false, demlanz = false;
  bool porCola() const { return thread || (x18 & X18_COLA); }
};

// contadores de un cuadro (los llena SpikeVk.h; lo demás que mide va en Stats, vk)
struct Cnt {
  int calls = 0, batches = 0, nodes = 0;
  bool morph = false;
};

// cola de lo que llega al hilo propio (en orden: una caja nunca apunta a una región que todavía no se subió)
enum CmdT { C_UP = 1, C_DROP, C_PROG, C_UNPROG, C_SPR, C_RESET, C_RING };
struct Cmd {
  int t = 0, i = 0, gen = 0, k = 0, id = 0, x = 0, y = 0, w = 0, h = 0;
  bool a8 = false;
  sk_sp<SkData> data;
  std::shared_ptr<Prog> prog;
  std::vector<float> vals, mesh;
  bool hasMesh = false;
  std::shared_ptr<BoxG> box;  // (arm3)
  int own18 = -1;             // (C_UP, SpikeVk18D.h) BoxG::id18 de la caja
};

// resúmenes (mediana, p95, máximo, media)
struct Sum {
  int n = 0;
  double med = 0, p95 = 0, max = 0, mean = 0;
};
inline Sum summarize(std::vector<float> v) {
  Sum r;
  r.n = static_cast<int>(v.size());
  if (!r.n) return r;
  std::sort(v.begin(), v.end());
  double t = 0;
  for (float x : v) t += x;
  r.mean = t / r.n;
  r.med = v[r.n / 2];
  r.p95 = v[std::min(r.n - 1, static_cast<int>(0.95 * r.n))];
  r.max = v[r.n - 1];
  return r;
}

// lo que se mide mientras se graba una corrida
// (novena prueba) lo que se cuenta por cuadro en Stats::n9 (SpikeVk.h), con su nombre en vk.x9
enum N9 {
  N9_PROG = 0, N9_PROGMS, N9_LAY, N9_LAY2, N9_LAY3, N9_F_BLUR, N9_F_SHARP, N9_F_TEX, N9_F_TEXT, N9_F_IMG, N9_F_LOW, N9_F_LIVE,
  N9_DYN9, N9_DYNSW, N9_SPLITBOX, N9_SPLITPC, N9_SPLITMS, N9_SPLITCTR, N9_SPLITSOLID, N9_SPLITIN, N9_SPLITOUT, N9_KNOCK, N9_KNOCKPC,
  N9_LCLR, N9_LCLRNO, N9_PAGES, N9_LOWKB, N9_DYNFR,
  // (décima prueba) el Fondo: lo desenfocado en total (a resolución completa y a baja), lo que se transforma de eso y,
  // de lo que se transforma, lo que va a baja resolución; los tramos a baja resolución que piden más de ¼ (vlowm) y los
  // que no convienen (la suma de sus áreas no pasa la de la caja que los pasa a la pantalla). Lo que queda fuera de la
  // pantalla: los elementos de los posts y las figuras del Fondo, en total y enteros afuera
  N10_F_BLURALL, N10_F_MORPH, N10_F_MORPHLOW, N10_LOWDEN, N10_LOWNOWIN, N10_POSTEL, N10_POSTELOFF, N10_FFIG, N10_FFIGOFF, N10_FMORPHN,
  // (duodécima prueba) los índices que se mandan a dibujar (de los posts); los pedazos que cruzan el borde de la tarjeta;
  // con vin: lo de adentro que se prueba, lo que se descarta entero, los pedazos que se prueban y se descartan, y los ms
  N12_IDX, N12_PCCROSS, N12_VINBOX, N12_VINBOXOFF, N12_VINPC, N12_VINPCOFF, N12_VINMS,
  // (decimotercera prueba) las placas dibujadas; si faltó el Fondo de algún post (en ese cuadro). Las capas armadas antes:
  // las pantallas que reservan todas, las que se pintan en este cuadro, cuántas se pintan y cuántas se copian de lo
  // pintado en el anterior (vlhalf), las que se pintan fuera de su turno (y de esas, las que se mueven de turno para
  // emparejarlos), los cuadros en que no entraron en las páginas (se pintan todas), las que se copian sin cubrir lo que
  // se ve (tiene que dar 0) o corridas un número no entero de píxeles (también), y los ms de la CPU en decidirlo
  N13_PLATE, N13_FONDOMISS, N13_RESV, N13_PAINT, N13_LPAINT, N13_LKEEP, N13_OOT, N13_REBAL, N13_HALFALL, N13_HBAD, N13_HSUB, N13_LAYMS, N13_USEDPG,
  // (decimoquinta prueba, vritmo) las partes que se pintan y las copias; las renovaciones enteras en un cuadro (y las que
  // fueron porque lo pintado no alcanzaba a cubrir); las que no entran en las texturas; los cambios de ritmo; las copias que no
  // cubren lo que se ve y las que muestran algo a medias (tienen que dar 0); las pantallas pintadas y copiadas; los ms de la CPU
  N15_PAINTS, N15_COPIES, N15_FULL, N15_FULLCOV, N15_NOFIT, N15_CHG, N15_BAD, N15_INCOMP, N15_PPX, N15_CPX, N15_MS,
  N9_N
};
static const char *const N9_NAMES[N9_N] = {
  "programasNuevos", "programasMs", "capas", "capas2", "capas3", "fondoDesenf", "fondoNitidas", "fondoTexturas", "fondoTextos",
  "fondoImagenes", "fondoBaja", "fondoVivo", "dyn09", "dynCambios", "splitCajas", "splitPedazos", "splitMs", "splitCentros",
  "splitPlanos", "splitAdentro", "splitAfuera", "knockCapas", "knockPiezas", "lclearVueltas", "lclearConCarga", "paginasCapas",
  "bajaKB", "dynCuadros", "fondoDesenfTotal", "fondoTransf", "fondoTransfBaja", "tramosMasDe4", "tramosNoConvienen",
  "postEls", "postElsAfuera", "fondoFigs", "fondoFigsAfuera", "fondoFigsTransf",
  "indices", "pedazosCruzan", "vinCajas", "vinCajasAfuera", "vinPedazos", "vinPedazosAfuera", "vinMs",
  "placas", "fondoFalta", "capasReserva", "capasPintadas", "capasN", "capasCopiadas", "capasFueraDeTurno", "capasEmparejar",
  "capasNoEntran", "capasSinCubrir", "capasCorridaNoEntera", "capasMs", "paginasUsadas",
  "ritPartes", "ritCopias", "ritEnteras", "ritEnterasBorde", "ritNoEntran", "ritCambios", "ritSinCubrir", "ritIncompletas", "ritPintado", "ritCopiado", "ritMs"};

struct Stats {
  bool rec = false;
  // cuadros (en el hilo propio: los del hilo de render)
  int n = 0, dropped = 0, big = 0, mN = 0, mDrop = 0, upFrames = 0, upLost = 0;
  double ms = 0, worst = 0, mMs = 0, upBytes = 0;
  std::vector<std::vector<float>> gaps;
  // por cuadro (sumas)
  double calls = 0, batches = 0, nodes = 0;
  int recs = 0;
  std::vector<float> tVert, tDraw, tSwap, tUp, tFrame, tGrab;
  std::vector<float> waits;  // cuánto quedó sin dibujar un post que ya entró en pantalla (ms; 0 si ya estaba)
  // el desfase entre lo dibujado y las vistas: (cuadro en ms, scroll usado)
  std::vector<std::pair<double, float>> yR, yU;
  // (séptima prueba, el renderer propio) la GPU por cuadro y por pasada (ms; con las consultas de tiempo de Vulkan):
  // 0 subida, 1 desenfoque en vivo y pasos, 2 baja resolución, 3 capas armadas antes, 4 principal; y por cuadro: llamadas
  // de dibujo, dibujos indirectos, pasadas, nodos subidos, capas (por vértice, antes, en el mosaico), tramos, Fondo en vivo
  // (octava prueba) la CPU del hilo de render también con los recortes de la tarjeta (vCpu[4], dentro de nodos); y por
  // cuadro: cajas recortadas, pedazos, centros opacos dibujados, tramos de dibujo y cambios de programa
  std::vector<float> vgFrame, vgPass[5], vCpu[5];
  double vClipBoxes = 0, vClipPieces = 0, vClipOut = 0, vClipIn = 0, vOccN = 0, vItems = 0, vFeats = 0, vLayCells = 0, vLayCellsAll = 0;
  double vCalls = 0, vInd = 0, vPasses = 0, vNodes = 0, vLVert = 0, vLPre = 0, vLTile = 0, vLow = 0, vLive = 0, vSteps = 0, vAna = 0, vOccl = 0, vFondoRe = 0;
  int vRecs = 0;
  // (novena prueba) sumas por cuadro de lo nuevo (SpikeVk.h, N9_*; se publican en vk.x9 divididas por los cuadros) y
  // los cuadros con programas creados y los que se perdieron después (como upFrames y upLost)
  double n9[N9_N] = {};
  // (decimoctava prueba) los cuadros que no van con los vértices de la CPU (X_VERT): todos, y por qué (viejo18_); 7, las veces
  // que crecieron los buffers
  // 8, los pedazos dibujados sin sus píxeles en el atlas, y 9, en cuántos cuadros; 10, las copias encima de otra del mismo cuadro
  long v18[11] = {};
  int progFrames = 0, progLost = 0;
  std::vector<float> vDynMs;  // (vdyn) lo que tardó cada cambio de escala en el hilo de render
  void reset() { *this = Stats(); }
};

// ---------- el motor ----------
class VkR;  // (séptima prueba: SpikeVk.h)
class Engine {
  friend class VkR;

public:
  static Engine &get() {
    static Engine e;
    return e;
  }

  std::mutex mu;   // todo lo de abajo (el cuadro, los programas, las páginas)
  std::mutex qmu;  // la cola del hilo propio
  std::mutex smu;  // las estadísticas
  Cfg cfg;
  double progPrev = 0;  // (novena prueba) los programas creados en el cuadro anterior (noteFrame)
  std::vector<float> rs;
  float vw = 0, vh = 0, side = 0, dpr = 1;
  std::unordered_map<int, std::shared_ptr<Prog>> progs;
  std::deque<Cmd> queue;
  size_t queueBytes = 0;
  std::atomic<double> scrollY{0};
  std::atomic<bool> dedo{false};  // (demlanz) hay un dedo en la pantalla (MainActivity.kt)
  // (scroll parejo) las últimas posiciones del scroll con la hora del cuadro del hilo de UI que las dejó, tomadas con ese
  // cuadro ya terminado (SpikeFeedSurface.kt). El hilo de dibujo pide la de una hora fija (un período antes de su cuadro),
  // así no depende de cuál de los dos hilos llega primero
  struct SY { double ns = 0, y = 0; };
  SY sy[16];
  int syN = 0;
  std::mutex symu;
  std::atomic<double> paceNs{0};  // el período pedido (ns); 0, sin ajustar
  std::atomic<int> syLate{0};
  // (decimoséptima prueba, vrecorre) el recorrido de un scroll normal, grabado (1) o reproducido (2): (ns desde el
  // comienzo, y). Reproducido, el renderer saca la posición de acá y la lista se queda quieta
  std::vector<SY> path;
  int pathMode = 0;
  double pathT0 = 0;
  static double monoNs() {
    timespec t{};
    clock_gettime(CLOCK_MONOTONIC, &t);
    return static_cast<double>(t.tv_sec) * 1e9 + static_cast<double>(t.tv_nsec);
  }
  double pathAt(double ns) const {
    if (path.empty()) return 0;
    const double t = ns - pathT0;
    auto it = std::upper_bound(path.begin(), path.end(), t, [](double v, const SY &e) { return v < e.ns; });
    if (it == path.begin()) return path.front().y;
    if (it == path.end()) return path.back().y;
    const SY &b = *it, &a = *(it - 1);
    return a.y + (b.y - a.y) * (t - a.ns) / std::max(1.0, b.ns - a.ns);
  }
  void putY(double ns, double y) {
    std::lock_guard<std::mutex> g(symu);
    if (pathMode == 1 && path.size() < 20000 && (path.empty() || ns - pathT0 > path.back().ns)) path.push_back({ns - pathT0, y});
    if (syN && ns <= sy[(syN - 1) & 15].ns) { sy[(syN - 1) & 15].y = y; return; }
    sy[syN & 15] = {ns, y};
    syN++;
  }
  double smoothY(double ns, double fallback) {
    const double per = paceNs.load();
    std::lock_guard<std::mutex> g(symu);
    if (pathMode == 2) return std::round(pathAt(ns - std::max(0.0, per)) * dpr) / dpr;
    if (per <= 0 || !syN) return fallback;
    const double t = ns - per;
    const int n = std::min(syN, 16);
    const SY last = sy[(syN - 1) & 15];
    double y = last.y;
    if (t >= last.ns) {
      // (el hilo de UI viene atrasado: sigue a la misma velocidad, un período como mucho)
      if (t - last.ns > 1e6) {
        syLate++;
        if (n > 1) {
          const SY p = sy[(syN - 2) & 15];
          const double d = last.ns - p.ns;
          if (d > 0 && d < 50e6 && std::abs(last.y - p.y) < 400) y = std::max(0.0, last.y + (last.y - p.y) / d * std::min(t - last.ns, per));
        }
      }
    } else {
      SY b = last;
      y = sy[(syN - n) & 15].y;
      for (int k = 2; k <= n; k++) {
        const SY a = sy[(syN - k) & 15];
        if (a.ns <= t) {
          // (un salto, scrollTo: sin pasar por el medio)
          y = std::abs(b.y - a.y) > 1500 ? a.y : a.y + (b.y - a.y) * (t - a.ns) / (b.ns - a.ns);
          break;
        }
        b = a;
      }
    }
    return std::round(y * dpr) / dpr;  // (en píxeles enteros, como el scroll del sistema)
  }
  std::atomic<double> clockTo{-1};  // (decimosexta prueba) la hora (s) desde la que siguen las animaciones: los lugares quietos, iguales
  double clockOff = 0;
  bool clockSet = false;
  std::atomic<int> coreBad{0};  // (decimosexta prueba) cajas con centro opaco cuya malla interior no pasó la comprobación
  Stats stats;
  Cnt cnt;
  // (décima prueba, "Antes de medir") el registro por cuadro de toda la corrida, en memoria reservada al empezar (lo
  // llena el renderer propio, SpikeVk.h; framesDump lo escribe al terminar). Los tiempos de la GPU llegan dos cuadros
  // después y se anotan en el cuadro al que corresponden; el momento en que se mostró, cuando lo informa el sistema
  // (VK_GOOGLE_display_timing)
  struct FR {
    double tMs = 0, y = 0, dtMs = 0, vsyncNs = 0, presNs = 0;
    float gpu = -1, gp[5] = {-1, -1, -1, -1, -1};
    float nodos = 0, grabar = 0, enviar = 0, presentar = 0, waitGpu = 0, waitBuf = 0, wall = 0, cpu = 0; int8_t nuc0 = -1, nuc1 = -1;
    float upKB = 0;
    int16_t lost = 0, morph = 0, mFigs = 0, busy = 0, pump = 0, posts = 0, lives = 0, lows = 0, queue = 0;
    // (decimoquinta prueba) pintar los posts en sus texturas (ms de la GPU), el trabajo del cuadro (pantallas, por su peso),
    // la CPU en decidirlo, las renovaciones enteras, las que no entran, los cambios de ritmo, los errores, las texturas en uso
    // y el ritmo de cada post que se ve (post, ritmo)
    float gPaint = -1, rWork = 0, rMs = 0;
    int16_t rFull = 0, rNoFit = 0, rChg = 0, rBad = 0, rTex = 0, rpN = 0;
    int16_t rp[6][2] = {};
    // (decimosexta prueba) los fragmentos de la pasada principal (millones; -1 sin la consulta); los vértices, los pedazos y los
    // índices de los posts; las mallas interiores dibujadas, los posts con el Fondo recortado y cuánto se recortó (pantallas);
    // lo que se repinta del Fondo encima de los desvanecidos (pantallas), cuántos van así y cuántos no pudieron, y las celdas
    // donde se pisan dos posts; y la CPU de cada parte (ms)
    float frag = -1, verts = 0, polys = 0, idx = 0, cutScr = 0, desvScr = 0, msCore = 0, msFondo = 0, msDesv = 0;
    int16_t cores = 0, holes = 0, desvPosts = 0, desvNo = 0, over = 0;
    // (decimoséptima prueba) las figuras del Fondo con su desenfoque en vivo, las que se desenfocaron en el cuadro, las que
    // van con pasos, los pasos armados y su CPU (ms)
    int16_t fLive = 0, fBlur = 0, fStep = 0, sMade = 0;
    float msStep = 0;
    // (decimoctava prueba) desde el vsync hasta empezar el cuadro; lo que el hilo esperó por un núcleo hasta armar, armando y
    // hasta enviar; hasta el primer envío (X_PARTE); lo que se hizo después de presentar (X_LUEGO); armar posts en la GPU y
    // cuántos (ms); los cambios de contexto, los propios y los que impuso el sistema; y por dónde fue: 1, los vértices en la
    // CPU; 2, en dos envíos; 4, con la subida hecha antes; 8, con la demora un período más larga;
    // 16, las capas cada dos cuadros; 32, con el dedo en la pantalla
    float ini = 0, rdIni = 0, rdNodos = 0, rdEnv = 0, msA = 0, msLuego = 0, msGeo = 0;
    int16_t cVol = 0, cInv = 0, geos = 0, via = 0;
    int16_t dueno = 0;  // (SpikeVk18D.h) los pedazos dibujados sin sus píxeles en el atlas
  };
  std::vector<FR> frameLog;
  int frameLogN = 0;
  double frameLogT0 = -1;
  // (décima prueba) si los hilos de armado están trabajando (App.js: building): cuántas cajas se están dibujando en los
  // hilos de armado y si el armado está en curso en el hilo de JS
  std::atomic<int> buildBusy{0}, buildPump{0};
  // (décima prueba, paso 1: upwait) si el último cuadro transformaba el Fondo; lo consulta el armado
  std::atomic<int> morphNow{0};
  // (décima prueba, los posts vacíos) cada post que entró en pantalla sin nada armado: cuál, cuándo (ms de la corrida),
  // cuánto esperó (-1: no llegó a armarse) y cómo estaba la cola de armado al entrar
  struct Empty {
    int i = 0;
    double tMs = 0, waitMs = -1, y = 0;
    int busy = 0, pump = 0, queue = 0, built = 0;
  };
  std::vector<Empty> empties;
  // (undécima prueba) cada vez que un post entra en la pantalla (el primer píxel de su tarjeta): con qué calidad entró
  // (q: la peor de sus cajas, 0 completo; 99 sin nada armado), cuánto estuvo en pantalla sin lo completo, cuándo llegó al
  // centro (el post que tiene el centro de la pantalla) y con qué calidad, cuánto estuvo ahí sin lo completo y cuándo se
  // vio completo. start: ya se veía cuando empezó la corrida (no cuenta como entrada)
  struct Visit {
    int i = 0, start = 0, inQ = 99, centerQ0 = -1, centerMaxQ = -1;
    double tIn = 0, tOut = -1, tFull = -1, tCenter = -1, offFullMs = 0, centerOffFullMs = 0, lastT = 0, y = 0;
    // (decimotercera prueba) cuánto se vio sin su borrador (hasta que llegó o hasta que salió), cuadro por cuadro, y cuándo
    // llegó (-1: salió sin él)
    double noDraftMs = 0, tDraft = -1;
    bool had = false;
  };
  std::vector<Visit> visits;
  std::unordered_map<int, int> curVisit;
  void notePost(int i, bool on, bool center, const Prog *pr, double now) {
    std::lock_guard<std::mutex> g(smu);
    if (!stats.rec) return;
    auto it = curVisit.find(i);
    const double t = frameLogT0 >= 0 ? now - frameLogT0 : 0;
    const int q = pr ? pr->maxQ : 99;
    const bool full = pr && !pr->notFull;
    if (!on) {
      if (it != curVisit.end()) {
        Visit &v = visits[it->second];
        v.tOut = t;
        if (!v.had) v.noDraftMs += t - v.lastT;
        curVisit.erase(it);
      }
      return;
    }
    if (it == curVisit.end()) {
      if (visits.size() >= 4000) return;
      Visit v;
      v.i = i; v.tIn = t; v.lastT = t; v.inQ = q; v.y = scrollY.load();
      v.start = frameLogN <= 1 ? 1 : 0;
      if (full) v.tFull = t;
      v.had = pr != nullptr;
      if (pr) v.tDraft = t;
      if (center) { v.tCenter = t; v.centerQ0 = q; v.centerMaxQ = q; }
      curVisit[i] = static_cast<int>(visits.size());
      visits.push_back(v);
      return;
    }
    Visit &v = visits[it->second];
    const double dt = t - v.lastT;
    v.lastT = t;
    // (lo que se vio desde el cuadro anterior es lo de ese cuadro)
    if (!v.had) v.noDraftMs += dt;
    v.had = pr != nullptr;
    if (pr && v.tDraft < 0) v.tDraft = t;
    if (!full) v.offFullMs += dt;
    else if (v.tFull < 0) v.tFull = t;
    if (center) {
      if (v.tCenter < 0) { v.tCenter = t; v.centerQ0 = q; }
      if (q > v.centerMaxQ) v.centerMaxQ = q;
      if (!full) v.centerOffFullMs += dt;
    }
  }
  // (duodécima prueba) las desapariciones, cuadro por cuadro y con el scroll de verdad: un post que se ve (la tarjeta o lo
  // de Alrededor) y que tenía algo armado se queda sin nada. Aparte, los que bajan de lo completo al borrador a la vista
  struct Gone { int i = 0; double tMs = 0, y = 0; bool card = false; };
  std::vector<Gone> gones, downs;
  struct Seen { float ovT = 0, ovB = 0; bool prog = false, full = false; };
  std::unordered_map<int, Seen> seen_;
  void noteGone(int i, double top, double H, const Prog *pr, double now) {
    auto it = seen_.find(i);
    if (it == seen_.end() && !pr) return;
    Seen &S = it == seen_.end() ? seen_[i] : it->second;
    if (pr) { S.ovT = pr->ovTop; S.ovB = pr->ovBottom; }
    const bool vis = top - S.ovT < vh && top + H + S.ovB > 0;
    if (!vis) { seen_.erase(i); return; }
    const bool full = pr && !pr->notFull;
    if ((S.prog && !pr) || (S.full && pr && !full)) {
      std::lock_guard<std::mutex> g(smu);
      auto &L = pr ? downs : gones;
      if (stats.rec && L.size() < 1000) L.push_back({i, frameLogT0 >= 0 ? now - frameLogT0 : 0, scrollY.load(), top < vh && top + H > 0});
    }
    S.prog = pr != nullptr;
    S.full = full;
  }
  // (arm3) las cajas que terminó finishPcs, por parte y número de caja (con qmu), hasta que la parte se suelta
  std::unordered_map<int, std::unordered_map<int, std::shared_ptr<BoxG>>> boxes;
  std::shared_ptr<BoxG> boxOf(int part, int k) {
    std::lock_guard<std::mutex> g(qmu);
    auto it = boxes.find(part);
    if (it == boxes.end()) return nullptr;
    auto jt = it->second.find(k);
    return jt == it->second.end() ? nullptr : jt->second;
  }
  // (undécima prueba) los lugares del atlas que el armado soltó (con la cola tomada: una caja terminada en código nativo
  // no sube a un lugar que ya se soltó) y las capas que le faltaron al renderer
  std::unordered_set<int> deadSlots;
  // (decimotercera prueba) armhora: las partes en pausa (con qmu; un lote se corta antes de la caja que sigue)
  std::unordered_set<int> heldParts;
  // vplaca: 9 números por post (card.js, plates) y el post del último Fondo que se dibujó (el armado no lo suelta)
  std::vector<float> plates;
  std::atomic<int> fondoPost{-1};
  std::atomic<int> layerMiss{0};
  // (sexta prueba, verificación de la imagen) capturas de la pantalla en un tiempo y un scroll fijos, para comparar la
  // misma pantalla con y sin cada opción: snap(slot, t, y) la pide para el próximo cuadro y cmpSnaps(a, b, ruta) compara
  struct Snap {
    int w = 0, h = 0, calls = 0;
    double t = 0, y = 0;
    std::vector<uint32_t> px;
    std::vector<SkIRect> nest;  // (las capas anidadas: el rectángulo en pantalla de cada capa con otra capa adentro)
    std::vector<SkIRect> blur;  // (séptima prueba: las zonas desenfocadas a baja resolución o con el desenfoque en el shader)
    std::string extra;          // (séptima prueba: lo que agrega el renderer propio al resultado, JSON sin llaves)
  };
  std::atomic<int> wantSnap{-1};
  // (decimoctava prueba) el banco: 1 pedido, 2 con respuesta
  std::atomic<int> ben18{0};
  std::string ben18Req, ben18Res;
  std::string juego18;  // (el juego de shaders de afuera del banco: la verificación de la imagen)
  double snapT = 0, snapY = 0;
  std::unordered_map<int, Snap> snaps;
  std::string snapResult;
  std::unordered_map<int, double> vis;  // posts en pantalla: desde cuándo esperan (ms) o -1

  Prog *find(int i) {
    auto it = progs.find(i);
    return it == progs.end() ? nullptr : it->second.get();
  }

  // ---------- un post ----------
  // las matrices de sus nodos en este cuadro (con inc, solo lo que cambia)
  void evalPost(Prog &P, double t, double p) {
    const bool pChanged = P.lastP != p;
    P.lastP = p;
    const int nn = P.nodes();
    const bool inc = cfg.inc || (cfg.x18 & Cfg::X18_INC);
    for (int i = 0; i < nn; i++) {
      // (frozen: lo que depende del tiempo se trata como lo que depende solo del scroll: con inc no se recalcula nada por el reloj)
      const bool need = !inc || !P.neValid[i] || (P.cls[i] == 2 && !cfg.frozen) || (P.cls[i] >= 1 && pChanged);
      if (need) {
        evalNode(i, P.N.data(), P.A.data(), t, p, P.post0, P.ne.data());
        P.neValid[i] = 1;
        P.neChanged[i] = 1;
        cnt.nodes++;
      } else {
        P.neChanged[i] = 0;
      }
    }
  }

  // ---------- geometría ----------
  // una caja: el rect local de la caja S con la matriz m (a, b, c, d, e, f), con su malla si tiene
  static void buildQuad(Prim &pr, const float *m, const float *S, const std::vector<float> *mesh) {
    const float a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5];
    const float lx = S[2], ly = S[3], x1 = lx + S[4], y1 = ly + S[5];
    const SkPoint P[4] = {{a * lx + c * ly + e, b * lx + d * ly + f}, {a * x1 + c * ly + e, b * x1 + d * ly + f},
                          {a * x1 + c * y1 + e, b * x1 + d * y1 + f}, {a * lx + c * y1 + e, b * lx + d * y1 + f}};
    const float area = std::fabs(a * d - b * c) * S[4] * S[5];
    pr.pos.clear(); pr.tex.clear(); pr.idx.clear();
    pr.fanN = 0;
    if (mesh && !mesh->empty()) {
      const float *M = mesh->data();
      const SkPoint p0 = P[0];
      const SkPoint pu = P[1] - P[0];
      const SkPoint pv = P[3] - P[0];
      const SkPoint t0 = {S[6], S[7]};
      const SkPoint tu = {S[8] - S[6], S[9] - S[7]};
      const SkPoint tv = {S[12] - S[6], S[13] - S[7]};
      int o = 1;
      double ar = 0;
      const int np = static_cast<int>(M[0]);
      for (int q = 0; q < np; q++) {
        const int n = static_cast<int>(M[o]);
        o++;
        const int first = static_cast<int>(pr.pos.size());
        for (int i = 0; i < n; i++) {
          const float u = M[o + 2 * i];
          const float w = M[o + 2 * i + 1];
          const int j = (i + 1) % n;
          ar += u * M[o + 2 * j + 1] - M[o + 2 * j] * w;
          pr.pos.push_back({p0.fX + u * pu.fX + w * pv.fX, p0.fY + u * pu.fY + w * pv.fY});
          pr.tex.push_back({t0.fX + u * tu.fX + w * tv.fX, t0.fY + u * tu.fY + w * tv.fY});
          if (i >= 2) {
            const int nv = static_cast<int>(pr.pos.size()) - 1;
            pr.idx.push_back(static_cast<uint16_t>(first));
            pr.idx.push_back(static_cast<uint16_t>(nv - 1));
            pr.idx.push_back(static_cast<uint16_t>(nv));
          }
        }
        o += 2 * n;
      }
      pr.fill = static_cast<float>(area * std::fabs(ar) / 2);
    } else {
      for (int k = 0; k < 4; k++) {
        pr.pos.push_back(P[k]);
        pr.tex.push_back({S[6 + 2 * k], S[7 + 2 * k]});
      }
      const uint16_t I[6] = {0, 1, 2, 0, 2, 3};
      pr.idx.assign(I, I + 6);
      pr.fill = area;
    }
    pr.box = SkRect::MakeEmpty();
    if (!pr.pos.empty()) pr.box.setBounds(SkSpan<const SkPoint>(pr.pos.data(), pr.pos.size()));
    pr.valid = true;
    pr.hasColor = false;
  }
  // una figura sólida: abanico desde el centro de su caja con un borde de 1 px que se desvanece
  void buildFan(Prim &pr, const float *m, const std::vector<SkPoint> &pts, float bw, float bh) const {
    const float a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5];
    const double s = std::sqrt(std::fabs(a * d - b * c));
    const double fr = 1 / (dpr * (s ? s : 1));
    const int n = static_cast<int>(pts.size());
    pr.pos.clear(); pr.tex.clear(); pr.idx.clear();
    pr.pos.push_back({e, f});
    for (int i = 0; i < n; i++) {
      const double lx = (pts[i].fX - 0.5) * bw;
      const double ly = (pts[i].fY - 0.5) * bh;
      double len = std::sqrt(lx * lx + ly * ly);
      if (!len) len = 1;
      const double ux = ((lx / len) * fr) / 2;
      const double uy = ((ly / len) * fr) / 2;
      const double x = lx - ux, y = ly - uy;
      pr.pos.push_back({static_cast<float>(a * x + c * y + e), static_cast<float>(b * x + d * y + f)});
    }
    for (int i = 0; i < n; i++) {
      const double lx = (pts[i].fX - 0.5) * bw;
      const double ly = (pts[i].fY - 0.5) * bh;
      double len = std::sqrt(lx * lx + ly * ly);
      if (!len) len = 1;
      const double ux = ((lx / len) * fr) / 2;
      const double uy = ((ly / len) * fr) / 2;
      const double x = lx + ux, y = ly + uy;
      pr.pos.push_back({static_cast<float>(a * x + c * y + e), static_cast<float>(b * x + d * y + f)});
    }
    pr.tex.assign(pr.pos.size(), SkPoint{2, 2});
    for (int i = 0; i < n; i++) {
      const int j = (i + 1) % n;
      const uint16_t ii = static_cast<uint16_t>(1 + i), jj = static_cast<uint16_t>(1 + j);
      const uint16_t io = static_cast<uint16_t>(1 + n + i), jo = static_cast<uint16_t>(1 + n + j);
      const uint16_t tri[9] = {0, ii, jj, ii, io, jo, ii, jo, jj};
      pr.idx.insert(pr.idx.end(), tri, tri + 9);
    }
    pr.fill = static_cast<float>(std::fabs(a * d - b * c) * bw * bh * 0.8);
    pr.fanN = n;
    pr.box = SkRect::MakeEmpty();
    pr.box.setBounds(SkSpan<const SkPoint>(pr.pos.data(), pr.pos.size()));
    pr.valid = true;
    pr.hasColor = false;
  }
  static void colorize(Prim &pr, SkColor color) {
    if (pr.hasColor && pr.color == color && pr.col.size() == pr.pos.size()) return;
    pr.col.assign(pr.pos.size(), color);
    if (pr.fanN) {
      const SkColor none = color & 0x00ffffff;
      for (int i = 0; i < pr.fanN; i++) pr.col[1 + pr.fanN + i] = none;
    }
    pr.color = color;
    pr.hasColor = true;
  }



  // ---------- el Fondo (la referencia en JavaScript: fondoc.js, withPC y morphC) ----------
  static bool compatible(const FEl &a, const FEl &b) { return a.k == b.k && a.ck == b.ck; }
  static double lerp(double a, double b, double t) { return a + (b - a) * t; }
  // Arma en mels_ la lista de un Fondo (B nulo: quieto, de un post) o de la transformación de A en B con avance t.
  // Devuelve dónde empieza y cuántos son (lo de adentro de cada uno va en otro tramo de mels_).
  void morphList(const std::vector<FEl> *A, const Prog *pa, double pA, const std::vector<FEl> *B, const Prog *pb, double pB,
                 double t, int &off, int &count) {
    const int nA = A ? static_cast<int>(A->size()) : 0;
    const int nB = B ? static_cast<int>(B->size()) : 0;
    const int n = std::max(nA, nB);
    // primero se cuentan (cada pareja compatible es uno; si no, uno por cada lado)
    count = 0;
    for (int i = 0; i < n; i++) {
      const FEl *a = i < nA ? &(*A)[i] : nullptr;
      const FEl *b = i < nB ? &(*B)[i] : nullptr;
      if (!B) count += a ? 1 : 0;
      else if (a && b && compatible(*a, *b)) count++;
      else count += (a ? 1 : 0) + (b ? 1 : 0);
    }
    off = static_cast<int>(mels_.size());
    mels_.resize(off + count);
    int at = off;
    for (int i = 0; i < n; i++) {
      const FEl *a = i < nA ? &(*A)[i] : nullptr;
      const FEl *b = i < nB ? &(*B)[i] : nullptr;
      if (!B) {
        if (a) single(at++, a, pa, pA, a->op);
      } else if (a && b && compatible(*a, *b)) {
        pair(at++, a, pa, pA, b, pb, pB, t);
      } else {
        if (a) single(at++, a, pa, pA, a->op * (1 - t));
        if (b) single(at++, b, pb, pB, b->op * t);
      }
    }
  }
  void setBase(MEl &o, const FEl *a, const Prog *pa) {
    o.a = a; o.pa = pa; o.b = nullptr; o.pb = nullptr; o.ta = 1; o.tb = 0;
    o.k = a->k; o.x = a->x; o.y = a->y; o.w = a->w; o.h = a->h; o.soft = a->soft; o.op = a->op;
    o.bw = a->bw; o.bh = a->bh; o.alphaK = 1;
    o.rgb[0] = a->rgb[0]; o.rgb[1] = a->rgb[1]; o.rgb[2] = a->rgb[2];
    o.geo = false; o.ptsOff = -1; o.ptsN = 0; o.nsets = 0; o.kidsOff = 0; o.kidsN = 0;
  }
  void single(int at, const FEl *a, const Prog *pa, double p, double op) {
    {
      MEl &o = mels_[at];
      setBase(o, a, pa);
      o.op = op;
      o.sets[0] = AnimSet{a->anims.empty() ? nullptr : a->anims.data(), static_cast<int>(a->anims.size() / AS), p, 1};
      o.nsets = 1;
    }
    if (!a->kids.empty()) {
      int ko = 0, kn = 0;
      morphList(&a->kids, pa, p, nullptr, nullptr, 0, 0, ko, kn);
      mels_[at].kidsOff = ko;
      mels_[at].kidsN = kn;
    }
  }
  void pair(int at, const FEl *a, const Prog *pa, double pA, const FEl *b, const Prog *pb, double pB, double t) {
    {
      MEl &o = mels_[at];
      setBase(o, a, pa);
      o.b = b; o.pb = pb; o.ta = 1 - t; o.tb = t;
      o.x = lerp(a->x, b->x, t); o.y = lerp(a->y, b->y, t); o.w = lerp(a->w, b->w, t); o.h = lerp(a->h, b->h, t);
      o.soft = lerp(a->soft, b->soft, t); o.op = lerp(a->op, b->op, t);
      o.sets[0] = AnimSet{a->anims.empty() ? nullptr : a->anims.data(), static_cast<int>(a->anims.size() / AS), pA, 1 - t};
      o.sets[1] = AnimSet{b->anims.empty() ? nullptr : b->anims.data(), static_cast<int>(b->anims.size() / AS), pB, t};
      o.nsets = 2;
      o.geo = a->w != b->w || a->h != b->h || a->soft != b->soft || a->shape != b->shape || (a->k == K_TEXT && a->size != b->size);
      if (a->shape != b->shape && a->pts.size() == b->pts.size()) {
        o.ptsOff = static_cast<int>(mpts_.size());
        o.ptsN = static_cast<int>(a->pts.size());
        for (size_t k = 0; k < a->pts.size(); k++)
          mpts_.push_back({static_cast<float>(lerp(a->pts[k].fX, b->pts[k].fX, t)), static_cast<float>(lerp(a->pts[k].fY, b->pts[k].fY, t))});
      }
      for (int c = 0; c < 3; c++) o.rgb[c] = lerp(a->rgb[c], b->rgb[c], t);
      if (a->k == K_TEX && a->alpha) o.alphaK = lerp(a->alpha, b->alpha, t) / a->alpha;
      if (o.geo) {
        o.bw = (o.w + (a->k == K_TEXT ? 0 : o.soft)) * a->RW;
        o.bh = (o.h + (a->k == K_TEXT ? 0 : o.soft)) * a->RH;
      }
    }
    if (!a->kids.empty() || !b->kids.empty()) {
      int ko = 0, kn = 0;
      morphList(&a->kids, pa, pA, &b->kids, pb, pB, t, ko, kn);
      mels_[at].kidsOff = ko;
      mels_[at].kidsN = kn;
    }
  }
  const SkPoint *ptsOf(const MEl &f, int &n) const {
    if (f.ptsOff >= 0) { n = f.ptsN; return mpts_.data() + f.ptsOff; }
    n = static_cast<int>(f.a->pts.size());
    return f.a->pts.data();
  }
  // la matriz de un elemento: la de su contenedor, corrida, girada y escalada 
  static void compose(const float *bm, double tx, double ty, double rot, double sx, double sy, float *M) {
    const double a0 = bm[0], b0 = bm[1], c0 = bm[2], d0 = bm[3];
    M[4] = static_cast<float>(a0 * tx + c0 * ty + bm[4]);
    M[5] = static_cast<float>(b0 * tx + d0 * ty + bm[5]);
    double aa = a0, bb = b0, cc = c0, dd = d0;
    if (rot != 0) {
      const double r = (jsmod(rot, 360) * PI) / 180;
      const double cs = std::cos(r), sn = std::sin(r);
      aa = a0 * cs + c0 * sn;
      bb = b0 * cs + d0 * sn;
      cc = -a0 * sn + c0 * cs;
      dd = -b0 * sn + d0 * cs;
    }
    M[0] = static_cast<float>(aa * sx); M[1] = static_cast<float>(bb * sx);
    M[2] = static_cast<float>(cc * sy); M[3] = static_cast<float>(dd * sy);
  }
  // Para la prueba (check4.js): el Fondo de i (o su transformación en j con avance tm), sin dibujarlo. Por cada elemento
  // (en orden de dibujo, con lo de adentro después de cada uno): matriz (6), alfa, tono, tipo y si cambia de forma.
  void testFondo(int i, int j, double tm, double pI, double pJ, double time, double W, double H, std::vector<float> &out) {
    Prog *pi = find(i);
    Prog *pj = j >= 0 ? find(j) : nullptr;
    mels_.clear();
    mpts_.clear();
    int off = -1, cnum = 0;
    if (pi && j < 0) morphList(&pi->fondo, pi, pI, nullptr, nullptr, 0, 0, off, cnum);
    else if (pi && pj) morphList(&pi->fondo, pi, pI, &pj->fondo, pj, pJ, tm, off, cnum);
    if (off < 0) return;
    const float id[6] = {1, 0, 0, 1, 0, 0};
    testWalk(off, cnum, id, W, H, time, 1, 0, out);
  }
  void testWalk(int off, int count, const float *bm, double RW, double RH, double t, double alphaBase, double hueBase, std::vector<float> &out) {
    for (int k = off; k < off + count; k++) {
      const MEl &f = mels_[k];
      if (f.op < 0.002) continue;
      const AnimOut o = animOut(f.sets, f.nsets, t);
      float M[6];
      compose(bm, f.x * RW + o.dx * RW, f.y * RH + o.dy * RH, o.rot, o.sx, o.sy, M);
      const double alpha = alphaBase * f.op * o.op;
      const bool group = f.k == K_GROUP;
      const double hue = hueBase + (group ? 0 : o.hue);
      out.insert(out.end(), M, M + 6);
      out.push_back(static_cast<float>(alpha));
      out.push_back(static_cast<float>(hue));
      out.push_back(static_cast<float>(f.k));
      out.push_back(f.geo ? 1.f : 0.f);
      if (f.kidsN) {
        const double kw = f.w * RW;
        const double kh = f.h * RH;
        const float K[6] = {M[0], M[1], M[2], M[3], static_cast<float>(M[4] - M[0] * (kw / 2) - M[2] * (kh / 2)),
                            static_cast<float>(M[5] - M[1] * (kw / 2) - M[3] * (kh / 2))};
        testWalk(f.kidsOff, f.kidsN, K, kw, kh, t, alpha, group ? hueBase + o.hue : hueBase, out);
      }
    }
  }

  // ---------- programas ----------
  // (al llegar un programa: lo que sale una sola vez)
  void install(std::shared_ptr<Prog> P) {
    const int nn = P->nodes();
    P->cls.assign(nn, 0);
    for (int i = 0; i < nn; i++) {
      const float *nd = P->N.data() + i * NS;
      const int par = static_cast<int>(nd[0]);
      uint8_t c = par >= 0 && par < i ? P->cls[par] : 0;
      const int ao = static_cast<int>(nd[7]) * AS;
      const int ae = ao + static_cast<int>(nd[8]) * AS;
      for (int k = ao; k < ae && k + AS <= static_cast<int>(P->A.size()); k += AS) {
        const int by = static_cast<int>(P->A[k + 1]);
        c = std::max<uint8_t>(c, by == BY_SCROLL ? 1 : 2);
      }
      P->cls[i] = c;
    }
    P->ne.assign(static_cast<size_t>(nn) * ST, 0);
    P->neValid.assign(nn, 0);
    P->neChanged.assign(nn, 0);
    // (sexta prueba) dónde termina lo que abre cada operación
    {
      const int nops = static_cast<int>(P->ops.size() / OPS);
      P->match.assign(nops, -1);
      std::vector<int> stk;
      for (int k = 0; k < nops; k++) {
        const int code = static_cast<int>(P->ops[k * OPS]);
        if (code == CLIP_RRECT || code == CLIP_PATH || code == LAYER || code == LAYER_PLAIN || code == MCLIP_BEGIN) stk.push_back(k);
        else if ((code == POP || code == MCLIP_END) && !stk.empty()) {
          P->match[stk.back()] = k * OPS;
          stk.pop_back();
        }
      }
    }
    // la matriz del post con su borde de arriba en 0 (drawPostC: inclinación alrededor del centro de la tarjeta)
    const double r = (P->tilt * PI) / 180;
    const double cs = std::cos(r), sn = std::sin(r);
    P->post0[0] = static_cast<float>(cs); P->post0[1] = static_cast<float>(sn);
    P->post0[2] = static_cast<float>(-sn); P->post0[3] = static_cast<float>(cs);
    P->post0[4] = static_cast<float>(side + P->W / 2 - cs * (P->W / 2) + sn * (P->H / 2));
    P->post0[5] = static_cast<float>(P->H / 2 - sn * (P->W / 2) - cs * (P->H / 2));
    // (undécima prueba) la versión de la geometría, única entre todos los programas: el nuevo puede quedar en la misma
    // dirección que el que reemplaza, con la misma generación (el armado puede volver a publicar el mismo post al rearmar el
    // borrador), y el renderer propio reusaba la geometría vieja, con las cajas en sus lugares de antes
    P->geomVer = ++geomSeq_;
    progs[P->i] = std::move(P);
  }
  int geomSeq_ = 0;
  void unprog(int i, int gen) {
    auto it = progs.find(i);
    if (it != progs.end() && (gen < 0 || it->second->gen == gen)) progs.erase(it);
  }
  void spr(int i, int gen, int k, const std::vector<float> &vals, const std::vector<float> *mesh, std::shared_ptr<BoxG> box = nullptr) {
    Prog *P = find(i);
    if (!P || P->gen != gen || (k + 1) * SS > static_cast<int>(P->SPR.size())) return;
    std::copy(vals.begin(), vals.begin() + std::min<size_t>(SS, vals.size()), P->SPR.begin() + k * SS);
    // (undécima prueba) la calidad de la caja, después de sus 14 valores
    if (vals.size() > static_cast<size_t>(SS) && k < static_cast<int>(P->q.size())) { P->q[k] = static_cast<uint8_t>(vals[SS]); P->recountQ(); }
    if (k >= static_cast<int>(P->MS.size())) P->MS.resize(k + 1);
    P->MS[k] = box ? box->mesh : mesh ? *mesh : std::vector<float>();
    if (box || !P->BX.empty()) {
      if (k >= static_cast<int>(P->BX.size())) P->BX.resize(k + 1);
      P->BX[k] = std::move(box);
    }
    P->geomVer = ++geomSeq_;
  }
  void clearAll() {
    progs.clear();
    vis.clear();
    seen_.clear();
    // (los ids de las páginas vuelven a empezar con cada feed)
    dropped_.clear();
  }

  // ---------- la cola del hilo propio ----------
  void enqueue(Cmd &&c) {
    std::lock_guard<std::mutex> g(qmu);
    if (c.t == C_UP && c.data) queueBytes += c.data->size();
    queue.push_back(std::move(c));
  }
  // Procesa la cola en el hilo propio con un presupuesto (ms); devuelve los bytes subidos.
  double processQueue(double budgetMs) {
    const auto t0 = Clock::now();
    double bytes = 0;
    bool any = false;
    traceBegin("sn.subir");
    for (;;) {
      Cmd c;
      {
        std::lock_guard<std::mutex> g(qmu);
        if (queue.empty()) break;
        c = std::move(queue.front());
        queue.pop_front();
        if (c.t == C_UP && c.data) queueBytes -= std::min(queueBytes, c.data->size());
      }
      any = true;
      // (séptima prueba) con el renderer propio, las páginas son suyas: la subida, soltarlas y empezar de nuevo van ahí;
      // si no hay lugar para subir en este cuadro, la tira vuelve a la cola y sigue en el próximo
      if (vkHook && (c.t == C_UP || c.t == C_DROP || c.t == C_RESET || c.t == C_RING)) {
        if ((c.t == C_UP || c.t == C_RING) && dropped_.count(c.id)) continue;
        if (c.t == C_DROP) dropped_[c.id] = 1;
        if (c.t == C_RESET) { clearAll(); dropped_.clear(); }
        const double nb = c.t == C_UP ? static_cast<double>(c.w) * c.h * (c.a8 ? 1 : 4) : 0;
        if (!vkHook(c)) {
          std::lock_guard<std::mutex> g(qmu);
          if (c.t == C_UP && c.data) queueBytes += c.data->size();
          queue.push_front(std::move(c));
          break;
        }
        bytes += nb;
        if (msSince(t0) > budgetMs) break;
        continue;
      }
      if (c.t == C_DROP) dropped_[c.id] = 1;
      if (c.t == C_UP || c.t == C_DROP || c.t == C_RING) continue;  // (sin superficie no hay páginas)
      if (c.t == C_PROG) {
        install(std::move(c.prog));
      } else if (c.t == C_UNPROG) {
        unprog(c.i, c.gen);
      } else if (c.t == C_SPR) {
        spr(c.i, c.gen, c.k, c.vals, c.hasMesh ? &c.mesh : nullptr, std::move(c.box));
      } else if (c.t == C_RESET) {
        clearAll();
        dropped_.clear();
      }
      if (msSince(t0) > budgetMs) break;
    }
    traceEnd();
    if (any) {
      const double ms = msSince(t0);
      std::lock_guard<std::mutex> g(smu);
      if (stats.rec) stats.tUp.push_back(static_cast<float>(ms));
    }
    return bytes;
  }
  // (séptima prueba) la subida del renderer propio: true si se hizo (o se descartó), false si no entra en este cuadro
  std::function<bool(Cmd &)> vkHook;
  // (séptima prueba) lo que agrega el renderer propio a stats(): JSON (memoria del atlas, compresión, capas)
  std::string vkJson;

  // ---------- estadísticas ----------
  static double nowMs() { return std::chrono::duration<double, std::milli>(Clock::now().time_since_epoch()).count(); }
  // cuánto queda sin dibujar un post que ya entró en pantalla (App.js, vis)
  void noteVisible(int i, bool on, bool built, double now) {
    auto it = vis.find(i);
    if (!on) {
      if (it != vis.end()) vis.erase(it);
      return;
    }
    if (it == vis.end()) {
      if (built) { vis[i] = -1; addWait(0); } else { vis[i] = now; noteEmpty(i, now); }
    } else if (it->second >= 0 && built) {
      addWait(now - it->second);
      std::lock_guard<std::mutex> g(smu);
      for (auto e = empties.rbegin(); e != empties.rend(); ++e)
        if (e->i == i && e->waitMs < 0) { e->waitMs = now - it->second; break; }
      it->second = -1;
    }
  }
  void noteEmpty(int i, double now) {
    // (la cola, antes y sin el candado de las estadísticas: nunca se toman los dos juntos)
    int qn = 0;
    {
      std::lock_guard<std::mutex> q(qmu);
      qn = static_cast<int>(queue.size());
    }
    std::lock_guard<std::mutex> g(smu);
    if (!stats.rec || empties.size() >= 400) return;
    Empty e;
    e.i = i;
    e.tMs = frameLogT0 >= 0 ? now - frameLogT0 : 0;
    e.y = scrollY.load();
    e.busy = buildBusy.load();
    e.pump = buildPump.load();
    e.queue = qn;
    e.built = static_cast<int>(progs.size());
    empties.push_back(e);
  }
  void addWait(double ms) {
    std::lock_guard<std::mutex> g(smu);
    if (stats.rec) stats.waits.push_back(static_cast<float>(ms));
  }
  // suma los contadores de este cuadro a la corrida (y a la traza)
  void noteCounts(double vertMs, double drawMs) {
    traceCounter("sn.llamadas", cnt.calls);
    std::lock_guard<std::mutex> g(smu);
    lastCnt_ = cnt;
    if (!stats.rec) return;
    stats.recs++;
    stats.calls += cnt.calls; stats.batches += cnt.batches; stats.nodes += cnt.nodes;
    stats.tVert.push_back(static_cast<float>(vertMs));
    stats.tDraw.push_back(static_cast<float>(drawMs));
  }
  // un cuadro mostrado (en el hilo propio): dt en ms, con el período de la pantalla pedida
  void noteFrame(double dt, double upPrev, double y, double frameMs) {
    std::lock_guard<std::mutex> g(smu);
    if (!stats.rec || dt <= 0) return;
    const double per = 1000 / cfg.hz;
    stats.n++;
    stats.ms += dt;
    if (dt > stats.worst) stats.worst = dt;
    const int lost = static_cast<int>(std::lround(dt / per)) - 1;
    if (lost > 0) {
      stats.dropped += lost;
      if (dt > 50) stats.big++;
      if (stats.gaps.size() < 300) stats.gaps.push_back({static_cast<float>(std::round(stats.ms)), static_cast<float>(std::round(dt)), static_cast<float>(std::round(y))});
    }
    if (upPrev > 0) {
      stats.upFrames++;
      stats.upBytes += upPrev;
      if (lost > 0) stats.upLost += lost;
    }
    if (progPrev > 0) {
      stats.progFrames++;
      if (lost > 0) stats.progLost += lost;
    }
    if (lastCnt_.morph) {
      stats.mN++;
      stats.mMs += dt;
      if (lost > 0) stats.mDrop += lost;
    }
    stats.tFrame.push_back(static_cast<float>(frameMs));
  }
  void noteSwap(double ms) {
    std::lock_guard<std::mutex> g(smu);
    if (stats.rec) stats.tSwap.push_back(static_cast<float>(ms));
  }
  void noteY(bool ui, double tsMs, float y) {
    std::lock_guard<std::mutex> g(smu);
    if (!stats.rec) return;
    auto &v = ui ? stats.yU : stats.yR;
    if (v.size() < 20000) v.emplace_back(tsMs, y);
  }

  // ---------- verificación de la imagen (sexta prueba) ----------
  static bool writePng(const std::string &path, int W, int H, const uint32_t *px, bool premul) {
    if (path.empty()) return true;
    SkFILEWStream out(path.c_str());
    if (!out.isValid()) return false;
    SkPixmap pm(SkImageInfo::Make(W, H, kRGBA_8888_SkColorType, premul ? kPremul_SkAlphaType : kOpaque_SkAlphaType), px, static_cast<size_t>(W) * 4);
    SkPngEncoder::Options o;
    o.fZLibLevel = 3;
    return SkPngEncoder::Encode(&out, pm, o);
  }
  // Compara dos capturas: píxeles distintos, la mayor diferencia de un canal y cuántos píxeles difieren en más de 1 y
  // en más de 8 niveles. Con `base` (una ruta sin extensión), guarda la segunda y la diferencia (base-dif.png), y con
  // `pathA`, también la primera. En la diferencia, la primera va a un
  // cuarto de brillo; en azul lo que difiere en 1 nivel, en amarillo de 2 a 8 y en rojo más de 8).
  std::string cmpSnaps(int a, int b, const std::string &base, const std::string &pathA) {
    auto ia = snaps.find(a), ib = snaps.find(b);
    if (ia == snaps.end() || ib == snaps.end()) return "{\"ok\":false,\"msg\":\"falta una captura\"}";
    const Snap &A = ia->second, &B = ib->second;
    if (A.w != B.w || A.h != B.h || A.px.empty()) return "{\"ok\":false,\"msg\":\"tamaños distintos\"}";
    const size_t n = A.px.size();
    long diff = 0, over1 = 0, over8 = 0, over1Out = 0;
    int maxd = 0, maxOut = 0;
    // (fuera de las capas anidadas de cualquiera de las dos capturas)
    std::vector<uint8_t> inNest(n, 0);
    for (const Snap *Z : {&A, &B})
      for (SkIRect r : Z->nest)
        if (r.intersect(SkIRect::MakeWH(A.w, A.h)))
          for (int yy = r.top(); yy < r.bottom(); yy++) std::fill(inNest.begin() + static_cast<size_t>(yy) * A.w + r.left(), inNest.begin() + static_cast<size_t>(yy) * A.w + r.right(), 1);
    long nestPx = 0;
    for (uint8_t v : inNest) nestPx += v;
    // (séptima prueba) las zonas desenfocadas de cualquiera de las dos: la diferencia media ahí (el mayor de los canales)
    std::vector<uint8_t> inBlur(n, 0);
    for (const Snap *Z : {&A, &B})
      for (SkIRect r : Z->blur)
        if (r.intersect(SkIRect::MakeWH(A.w, A.h)))
          for (int yy = r.top(); yy < r.bottom(); yy++) std::fill(inBlur.begin() + static_cast<size_t>(yy) * A.w + r.left(), inBlur.begin() + static_cast<size_t>(yy) * A.w + r.right(), 1);
    long blurPx = 0, blurOver8 = 0;
    double blurSum = 0;
    std::vector<uint32_t> dp;
    if (!base.empty()) dp.assign(n, 0);
    for (size_t i = 0; i < n; i++) {
      const uint32_t pa = A.px[i], pb = B.px[i];
      int md = 0;
      if (pa != pb) {
        diff++;
        for (int sh = 0; sh < 32; sh += 8) md = std::max(md, std::abs(static_cast<int>((pa >> sh) & 255) - static_cast<int>((pb >> sh) & 255)));
        maxd = std::max(maxd, md);
        if (md > 1) over1++;
        if (md > 8) over8++;
        if (!inNest[i]) {
          maxOut = std::max(maxOut, md);
          if (md > 1) over1Out++;
        }
      }
      if (inBlur[i]) {
        blurPx++;
        blurSum += md;
        if (md > 8) blurOver8++;
      }
      if (!dp.empty()) {
        uint32_t o;
        if (md > 8) o = 0xFF0000FFu;
        else if (md > 1) o = 0xFF00FFFFu;
        else if (md == 1) o = 0xFFFF8000u;
        else {
          const uint32_t l = ((pa & 255) * 3 + ((pa >> 8) & 255) * 6 + ((pa >> 16) & 255)) / 40;
          o = 0xFF000000u | (l << 16) | (l << 8) | l;
          if (inNest[i]) o = 0xFF000000u | ((l + 20) << 8) | l / 2;  // (las capas anidadas, en verde oscuro)
        }
        dp[i] = o;
      }
    }
    bool wrote = true;
    if (!base.empty()) {
      const auto slash = base.find_last_of('/');
      if (slash != std::string::npos) ::mkdir(base.substr(0, slash).c_str(), 0775);
      if (!pathA.empty()) wrote = writePng(pathA + ".png", A.w, A.h, A.px.data(), true) && wrote;
      wrote = writePng(base + ".png", B.w, B.h, B.px.data(), true) && wrote;
      wrote = writePng(base + "-dif.png", A.w, A.h, dp.data(), false) && wrote;
    }
    long over8Out = 0;
    // (fuera de las zonas desenfocadas: el criterio de los bordes para lo que se compara aparte)
    for (size_t i = 0; i < n; i++) {
      if (inBlur[i] || A.px[i] == B.px[i]) continue;
      int md = 0;
      for (int sh = 0; sh < 32; sh += 8) md = std::max(md, std::abs(static_cast<int>((A.px[i] >> sh) & 255) - static_cast<int>((B.px[i] >> sh) & 255)));
      if (md > 8) over8Out++;
    }
    char bb[200];
    std::snprintf(bb, sizeof bb, ",\"blurPct\":%.3f,\"blurMean\":%.3f,\"blurOver8Pct\":%.4f,\"over8NoBlurPct\":%.4f",
                  100.0 * blurPx / static_cast<double>(n), blurPx ? blurSum / blurPx : 0.0, blurPx ? 100.0 * blurOver8 / blurPx : 0.0,
                  100.0 * over8Out / static_cast<double>(n));
    char buf[700];
    std::snprintf(buf, sizeof buf,
                  "{\"ok\":true,\"w\":%d,\"h\":%d,\"diff\":%ld,\"over1\":%ld,\"over8\":%ld,\"over8Pct\":%.4f,\"maxDelta\":%d,\"over1Out\":%ld,\"maxOut\":%d,\"nestRects\":%d,\"nestPct\":%.3f,\"callsA\":%d,\"callsB\":%d,\"yA\":%.2f,\"yB\":%.2f,\"tA\":%.3f,\"tB\":%.3f,\"png\":%s",
                  A.w, A.h, diff, over1, over8, 100.0 * over8 / static_cast<double>(n), maxd, over1Out, maxOut, static_cast<int>(A.nest.size() + B.nest.size()),
                  100.0 * nestPx / static_cast<double>(n), A.calls, B.calls, A.y, B.y, A.t, B.t, wrote ? "true" : "false");
    std::string out = std::string(buf) + bb;
    if (!A.extra.empty()) out += ",\"a\":{" + A.extra + "}";
    if (!B.extra.empty()) out += ",\"b\":{" + B.extra + "}";
    return out + "}";
  }

private:
  std::vector<MEl> mels_;
  std::vector<SkPoint> mpts_;
  std::unordered_map<int, int> dropped_;
  Cnt lastCnt_;
};

// ---------- de JS a C++ ----------
// un arreglo de números (Float32Array o Array)
// (lo mismo, en double: los parámetros de las animaciones, que multiplican al reloj)
inline std::vector<double> readNumsD(jsi::Runtime &rt, const jsi::Value &v);
inline std::vector<float> readNums(jsi::Runtime &rt, const jsi::Value &v) {
  std::vector<float> out;
  if (!v.isObject()) return out;
  auto o = v.asObject(rt);
  if (o.isArray(rt)) {
    auto a = o.asArray(rt);
    const size_t n = a.size(rt);
    out.resize(n);
    for (size_t i = 0; i < n; i++) {
      auto x = a.getValueAtIndex(rt, i);
      out[i] = x.isNumber() ? static_cast<float>(x.asNumber()) : 0.f;
    }
    return out;
  }
  auto buf = o.getProperty(rt, "buffer");
  if (!buf.isObject()) return out;
  auto ab = buf.asObject(rt).getArrayBuffer(rt);
  const size_t off = static_cast<size_t>(o.getProperty(rt, "byteOffset").asNumber());
  const size_t len = static_cast<size_t>(o.getProperty(rt, "byteLength").asNumber());
  const auto bpe = o.getProperty(rt, "BYTES_PER_ELEMENT");
  const int k = bpe.isNumber() ? static_cast<int>(bpe.asNumber()) : 4;
  const uint8_t *p = ab.data(rt) + off;
  if (k == 4) {
    out.resize(len / 4);
    std::memcpy(out.data(), p, out.size() * 4);
  } else if (k == 8) {
    out.resize(len / 8);
    for (size_t i = 0; i < out.size(); i++) {
      double d;
      std::memcpy(&d, p + i * 8, 8);
      out[i] = static_cast<float>(d);
    }
  }
  return out;
}
inline double num(jsi::Runtime &rt, const jsi::Object &o, const char *k, double def = 0) {
  auto v = o.getProperty(rt, k);
  return v.isNumber() ? v.asNumber() : v.isBool() ? (v.getBool() ? 1 : 0) : def;
}
inline bool flag(jsi::Runtime &rt, const jsi::Object &o, const char *k) {
  auto v = o.getProperty(rt, k);
  return v.isBool() ? v.getBool() : v.isNumber() ? v.asNumber() != 0 : false;
}
inline std::vector<SkPoint> readPts(jsi::Runtime &rt, const jsi::Value &v) {
  std::vector<SkPoint> out;
  if (!v.isObject()) return out;
  auto o = v.asObject(rt);
  if (o.isArray(rt)) {
    auto a = o.asArray(rt);
    const size_t n = a.size(rt);
    // [[x, y], …] (POLY de @soulnet/model) o [x, y, x, y, …]
    if (n && a.getValueAtIndex(rt, 0).isObject()) {
      for (size_t i = 0; i < n; i++) {
        auto q = a.getValueAtIndex(rt, i).asObject(rt).asArray(rt);
        out.push_back({static_cast<float>(q.getValueAtIndex(rt, 0).asNumber()), static_cast<float>(q.getValueAtIndex(rt, 1).asNumber())});
      }
      return out;
    }
  }
  auto f = readNums(rt, v);
  for (size_t i = 0; i + 1 < f.size(); i += 2) out.push_back({f[i], f[i + 1]});
  return out;
}
inline std::vector<double> readNumsD(jsi::Runtime &rt, const jsi::Value &v) {
  std::vector<double> out;
  if (!v.isObject()) return out;
  auto o = v.asObject(rt);
  if (o.isArray(rt)) {
    auto a = o.asArray(rt);
    const size_t n = a.size(rt);
    out.resize(n);
    for (size_t i = 0; i < n; i++) {
      auto x = a.getValueAtIndex(rt, i);
      out[i] = x.isNumber() ? x.asNumber() : 0.0;
    }
    return out;
  }
  auto buf = o.getProperty(rt, "buffer");
  if (!buf.isObject()) return out;
  auto ab = buf.asObject(rt).getArrayBuffer(rt);
  const size_t off = static_cast<size_t>(o.getProperty(rt, "byteOffset").asNumber());
  const size_t len = static_cast<size_t>(o.getProperty(rt, "byteLength").asNumber());
  const auto bpe = o.getProperty(rt, "BYTES_PER_ELEMENT");
  const int k = bpe.isNumber() ? static_cast<int>(bpe.asNumber()) : 4;
  const uint8_t *p = ab.data(rt) + off;
  if (k == 8) {
    out.resize(len / 8);
    std::memcpy(out.data(), p, out.size() * 8);
  } else {
    out.resize(len / 4);
    for (size_t i = 0; i < out.size(); i++) {
      float f;
      std::memcpy(&f, p + i * 4, 4);
      out[i] = f;
    }
  }
  return out;
}

inline Obj readObj(jsi::Runtime &rt, const std::shared_ptr<RNSkia::RNSkPlatformContext> &, const jsi::Value &v) {
  Obj ob;
  if (!v.isObject()) return ob;
  auto o = v.asObject(rt);
  if (o.hasProperty(rt, "pts")) {
    ob.t = 0;
    ob.pts = readPts(rt, o.getProperty(rt, "pts"));
    ob.bw = static_cast<float>(num(rt, o, "bw"));
    ob.bh = static_cast<float>(num(rt, o, "bh"));
    return ob;
  }
  if (auto path = RNSkia::tryGetJsiObject<RNSkia::JsiSkPath>(rt, o)) {
    ob.t = 3;
    ob.path = RNSkia::JsiSkPath::pathFromValue(rt, v);
    return ob;
  }
  if (o.getProperty(rt, "w").isNumber() && o.getProperty(rt, "x").isNumber()) {
    ob.t = 1;
    ob.r = SkRect::MakeXYWH(static_cast<float>(num(rt, o, "x")), static_cast<float>(num(rt, o, "y")), static_cast<float>(num(rt, o, "w")),
                            static_cast<float>(num(rt, o, "h")));
    return ob;
  }
  ob.t = 2;
  ob.rr = *RNSkia::JsiSkRRect::fromValue(rt, v);
  ob.r = ob.rr.rect();
  return ob;
}
inline FEl readFEl(jsi::Runtime &rt, const jsi::Object &o) {
  FEl f;
  f.k = static_cast<int>(num(rt, o, "k"));
  auto ck = o.getProperty(rt, "ck");
  f.ck = ck.isString() ? ck.asString(rt).utf8(rt) : "";
  f.shape = static_cast<int>(num(rt, o, "shape"));
  f.x = static_cast<float>(num(rt, o, "x")); f.y = static_cast<float>(num(rt, o, "y"));
  f.w = static_cast<float>(num(rt, o, "w")); f.h = static_cast<float>(num(rt, o, "h"));
  f.soft = static_cast<float>(num(rt, o, "soft")); f.op = static_cast<float>(num(rt, o, "op", 1));
  f.RW = static_cast<float>(num(rt, o, "RW")); f.RH = static_cast<float>(num(rt, o, "RH"));
  f.bw = static_cast<float>(num(rt, o, "bw")); f.bh = static_cast<float>(num(rt, o, "bh"));
  f.alpha = static_cast<float>(num(rt, o, "alpha", 1)); f.size = static_cast<float>(num(rt, o, "size"));
  auto rgb = readNums(rt, o.getProperty(rt, "rgb"));
  for (size_t c = 0; c < 3 && c < rgb.size(); c++) f.rgb[c] = rgb[c];
  f.sp = static_cast<int>(num(rt, o, "sp", -1));
  f.tri = flag(rt, o, "tri");
  f.blurEl = flag(rt, o, "blurEl");
  auto kc = o.getProperty(rt, "kclip");
  if (kc.isObject()) {
    f.hasKclip = true;
    f.kclip = RNSkia::JsiSkPath::pathFromValue(rt, kc);
  }
  f.anims = readNumsD(rt, o.getProperty(rt, "anims"));
  f.pts = readPts(rt, o.getProperty(rt, "pts"));
  auto kids = o.getProperty(rt, "kids");
  if (kids.isObject() && kids.asObject(rt).isArray(rt)) {
    auto a = kids.asObject(rt).asArray(rt);
    const size_t n = a.size(rt);
    for (size_t i = 0; i < n; i++) f.kids.push_back(readFEl(rt, a.getValueAtIndex(rt, i).asObject(rt)));
  }
  return f;
}
// el programa de un post, tal como lo arma App.js (feedc.js, packProg)
inline std::shared_ptr<Prog> readProg(jsi::Runtime &rt, const std::shared_ptr<RNSkia::RNSkPlatformContext> &ctx, int i, const jsi::Object &o) {
  auto P = std::make_shared<Prog>();
  P->i = i;
  P->gen = static_cast<int>(num(rt, o, "gen"));
  P->level = static_cast<int>(num(rt, o, "level"));
  P->W = static_cast<float>(num(rt, o, "W")); P->H = static_cast<float>(num(rt, o, "H"));
  P->tilt = static_cast<float>(num(rt, o, "tilt"));
  P->ovTop = static_cast<float>(num(rt, o, "ovTop")); P->ovBottom = static_cast<float>(num(rt, o, "ovBottom"));
  P->N = readNums(rt, o.getProperty(rt, "N"));
  P->A = readNumsD(rt, o.getProperty(rt, "A"));
  P->ops = readNums(rt, o.getProperty(rt, "ops"));
  P->SPR = readNums(rt, o.getProperty(rt, "SPR"));
  {
    // (undécima prueba) la calidad de cada caja; sin ella, todas en la final salvo un post reducido (level)
    auto qv = o.getProperty(rt, "Q");
    const size_t nb = P->SPR.size() / SS;
    if (qv.isObject()) {
      auto qs = readNums(rt, qv);
      P->q.assign(nb, 0);
      for (size_t k = 0; k < nb && k < qs.size(); k++) P->q[k] = static_cast<uint8_t>(qs[k]);
    } else {
      P->q.assign(nb, P->level > 0 ? static_cast<uint8_t>(2 + P->level) : 0);
    }
    P->recountQ();
  }
  auto ms = o.getProperty(rt, "MS");
  if (ms.isObject() && ms.asObject(rt).isArray(rt)) {
    auto a = ms.asObject(rt).asArray(rt);
    const size_t n = a.size(rt);
    P->MS.resize(n);
    for (size_t k = 0; k < n; k++) P->MS[k] = readNums(rt, a.getValueAtIndex(rt, k));
  }
  {
    // (arm3) las cajas armadas en C++: la parte de cada una
    auto bv = o.getProperty(rt, "B");
    if (bv.isObject()) {
      auto bs = readNums(rt, bv);
      const size_t nb = P->SPR.size() / SS;
      P->BX.resize(nb);
      P->MS.resize(nb);
      for (size_t k = 0; k < nb && k < bs.size(); k++)
        if (bs[k] > 0 && (P->BX[k] = Engine::get().boxOf(static_cast<int>(bs[k]), static_cast<int>(k)))) P->MS[k] = P->BX[k]->mesh;
    }
  }
  auto objs = o.getProperty(rt, "objs");
  if (objs.isObject() && objs.asObject(rt).isArray(rt)) {
    auto a = objs.asObject(rt).asArray(rt);
    const size_t n = a.size(rt);
    for (size_t k = 0; k < n; k++) P->objs.push_back(readObj(rt, ctx, a.getValueAtIndex(rt, k)));
  }
  auto oq = o.getProperty(rt, "opaque");
  if (oq.isObject()) {
    auto q = oq.asObject(rt);
    P->hasOpaque = true;
    P->oq[0] = static_cast<float>(num(rt, q, "x")); P->oq[1] = static_cast<float>(num(rt, q, "y"));
    P->oq[2] = static_cast<float>(num(rt, q, "w")); P->oq[3] = static_cast<float>(num(rt, q, "h"));
    P->oq[4] = static_cast<float>(num(rt, q, "r"));
    P->oqNode = static_cast<int>(num(rt, q, "node", -1));
  }
  auto fd = o.getProperty(rt, "fondoC");
  if (fd.isObject() && fd.asObject(rt).isArray(rt)) {
    auto a = fd.asObject(rt).asArray(rt);
    const size_t n = a.size(rt);
    for (size_t k = 0; k < n; k++) P->fondo.push_back(readFEl(rt, a.getValueAtIndex(rt, k).asObject(rt)));
  }
  return P;
}

} // namespace snfeed

// ---------- (undécima prueba, armnat) la caja terminada en código nativo ----------
// Los mismos algoritmos de src/render/mesh.js (meshOf y occOf), con las mismas cuentas en double y en el mismo orden
// (sin contraer multiplicaciones y sumas: así dan exactamente lo mismo que en JavaScript).
#pragma clang fp contract(off)
namespace snmesh {
// Las 16 direcciones (cos y sin de 2πj/16). No se calculan acá: el compilador las pliega al compilar con la biblioteca
// matemática de la PC, y Hermes las calcula en el celular con la suya; en los cosenos casi cero (cos 90° ≈ 6e-17) difieren
// en el último bit, y eso cambiaba el último bit de algún vértice en unas pocas cajas (4 de 1736 en Mezclada). JavaScript
// manda las suyas (Skia.Feed.meshDirs, con las mismas cuentas que meshOf de mesh.js) y se usan esas.
inline double g_cs[16], g_sn[16];
inline std::atomic<bool> g_dirs{false};
inline bool meshOf(const uint8_t *px, int rw, int rh, int bpp, bool rot, std::vector<double> &out) {
  const int DIRS = 16, MAXBANDS = 6;
  std::vector<int> L(rh), R(rh);
  const int off = bpp == 4 ? 3 : 0;
  for (int y = 0; y < rh; y++) {
    const size_t row = static_cast<size_t>(y) * rw * bpp + off;
    int l = -1;
    for (int x = 0; x < rw; x++) if (px[row + static_cast<size_t>(x) * bpp] > 1) { l = x; break; }
    L[y] = l;
    if (l < 0) { R[y] = -1; continue; }
    int r = l;
    for (int x = rw - 1; x > l; x--) if (px[row + static_cast<size_t>(x) * bpp] > 1) { r = x; break; }
    R[y] = r;
  }
  std::vector<std::pair<int, int>> bands;
  int y0 = -1, gap = 0;
  for (int y = 0; y <= rh; y++) {
    const bool has = y < rh && L[y] >= 0;
    if (has) {
      if (y0 < 0) y0 = y;
      gap = 0;
    } else if (y0 >= 0) {
      gap++;
      if (gap >= 3 || y == rh) { bands.push_back({y0, y - gap + 1}); y0 = -1; gap = 0; }
    }
  }
  if (bands.empty()) return false;
  while (static_cast<int>(bands.size()) > MAXBANDS) {
    size_t bi = 0;
    double bg = INFINITY;
    for (size_t i = 0; i + 1 < bands.size(); i++) { const double g = bands[i + 1].first - bands[i].second; if (g < bg) { bg = g; bi = i; } }
    const std::pair<int, int> m{bands[bi].first, bands[bi + 1].second};
    bands.erase(bands.begin() + bi, bands.begin() + bi + 2);
    bands.insert(bands.begin() + bi, m);
  }
  out.clear();
  out.push_back(static_cast<double>(bands.size()));
  double cs[16], sn[16];
  if (g_dirs.load(std::memory_order_acquire)) {
    for (int j = 0; j < DIRS; j++) { cs[j] = g_cs[j]; sn[j] = g_sn[j]; }
  } else {
    // (sin las de JavaScript: en tiempo de ejecución, sin plegar)
    for (int j = 0; j < DIRS; j++) { volatile double a = (2 * M_PI * j) / DIRS; cs[j] = std::cos(a); sn[j] = std::sin(a); }
  }
  const double w = rot ? rh : rw;
  const double h = rot ? rw : rh;
  std::vector<double> pts;
  for (size_t b = 0; b < bands.size(); b++) {
    double d[16];
    for (int j = 0; j < DIRS; j++) d[j] = -INFINITY;
    for (int y = bands[b].first; y < bands[b].second; y++) {
      if (L[y] < 0) continue;
      const double xs0 = L[y] - 0.5;
      const double xs1 = R[y] + 1.5;
      const double ya = y - 0.5;
      const double yb = y + 1.5;
      for (int j = 0; j < DIRS; j++) {
        const double c = cs[j];
        const double s = sn[j];
        const double xm = c >= 0 ? xs1 : xs0;
        const double ym = s >= 0 ? yb : ya;
        const double p1 = xm * c;
        const double p2 = ym * s;
        const double v = p1 + p2;
        if (v > d[j]) d[j] = v;
      }
    }
    pts.clear();
    for (int j = 0; j < DIRS; j++) {
      const int k = (j + 1) % DIRS;
      const double a1 = cs[j] * sn[k], a2 = sn[j] * cs[k];
      const double det = a1 - a2;
      const double b1 = d[j] * sn[k], b2 = sn[j] * d[k];
      double x = (b1 - b2) / det;
      const double c1 = cs[j] * d[k], c2 = d[j] * cs[k];
      double y = (c1 - c2) / det;
      x = x < 0 ? 0 : x > rw ? rw : x;
      y = y < 0 ? 0 : y > rh ? rh : y;
      const size_t n = pts.size();
      if (n && std::fabs(pts[n - 2] - x) < 0.25 && std::fabs(pts[n - 1] - y) < 0.25) continue;
      pts.push_back(x);
      pts.push_back(y);
    }
    if (pts.size() > 2 && std::fabs(pts[0] - pts[pts.size() - 2]) < 0.25 && std::fabs(pts[1] - pts[pts.size() - 1]) < 0.25) pts.resize(pts.size() - 2);
    out.push_back(static_cast<double>(pts.size() / 2));
    for (size_t i = 0; i < pts.size(); i += 2) {
      const double bx = pts[i];
      const double by = pts[i + 1];
      if (rot) { out.push_back(by / w); out.push_back((rw - bx) / h); } else { out.push_back(bx / w); out.push_back(by / h); }
    }
  }
  return true;
}
// cands: los polígonos (cada uno x, y, x, y, …) en las coordenadas del elemento
inline bool occOf(const uint8_t *px, int rw, int rh, int bpp, bool rot, const std::vector<std::vector<double>> &cands, double lx, double ly, double lw, double lh,
                  double w, double h, std::vector<double> &o) {
  (void)rh;
  const int off = bpp == 4 ? 3 : 0;
  const double kx = w / lw;
  const double ky = h / lh;
  const double M = 1.5;
  for (const auto &P : cands) {
    const int n = static_cast<int>(P.size() / 2);
    if (n < 3) continue;
    std::vector<double> U(n), V(n);
    double v0 = INFINITY, v1 = -INFINITY;
    for (int i = 0; i < n; i++) {
      U[i] = (P[2 * i] - lx) * kx;
      V[i] = (P[2 * i + 1] - ly) * ky;
      if (V[i] < v0) v0 = V[i];
      if (V[i] > v1) v1 = V[i];
    }
    bool ok = v0 - M >= 0 && v1 + M <= h;
    for (double y = std::floor(v0 - M); ok && y < std::ceil(v1 + M); y++) {
      const double ya = y - M;
      const double yb = y + 1 + M;
      double xa = INFINITY, xb = -INFINITY;
      for (int i = 0; i < n; i++) {
        const int j = (i + 1) % n;
        const bool pi = V[i] >= ya && V[i] <= yb;
        if (pi) { if (U[i] < xa) xa = U[i]; if (U[i] > xb) xb = U[i]; }
        const double yys[2] = {ya, yb};
        for (double yy : yys) {
          const double q1 = V[i] - yy, q2 = V[j] - yy;
          if (q1 * q2 < 0) {
            const double num = (U[j] - U[i]) * (yy - V[i]);
            const double x = U[i] + num / (V[j] - V[i]);
            if (x < xa) xa = x;
            if (x > xb) xb = x;
          }
        }
      }
      if (xa > xb) continue;
      const double x0 = std::floor(xa - M);
      const double x1 = std::ceil(xb + M);
      if (x0 < 0 || x1 > w) { ok = false; break; }
      for (double x = x0; x < x1; x++) {
        const double sx = rot ? rw - 1 - y : x;
        const double sy = rot ? x : y;
        if (px[static_cast<size_t>((sy * rw + sx) * bpp + off)] < 255) { ok = false; break; }
      }
    }
    if (!ok) continue;
    o.clear();
    for (int i = 0; i < n; i++) { o.push_back((P[2 * i] - lx) / lw); o.push_back((P[2 * i + 1] - ly) / lh); }
    return true;
  }
  return false;
}
// (duodécima prueba) lo que partir una malla necesita está en SpikeSplit.h, que también se prueba en la PC
#include "SpikeSplit.h"
// (decimosexta prueba) las mallas con los lados justos y la malla interior
#include "SpikeCore.h"
#include "SpikeCoreChk.h"
// (decimoctava prueba) las mallas finas; g_fina: si se arman
#include "SpikeMalla18.h"
inline std::atomic<bool> g_fina{false};
inline double threadCpuMs() {
  timespec ts{};
  clock_gettime(CLOCK_THREAD_CPUTIME_ID, &ts);
  return ts.tv_sec * 1000.0 + ts.tv_nsec / 1e6;
}
} // namespace snmesh
#pragma clang fp contract(on)

// (decimocuarta prueba) la preparación de los posts y el dibujo de sus cajas en C++
#include "SpikePrep.h"

namespace RNSkia {

// Skia.Feed (JS): el motor de arriba. Sin el hilo propio, todo se llama desde el hilo de UI (el worklet que graba el
// cuadro y la cola de subida); con el hilo propio, el hilo de JS manda los programas y la subida a la cola, y el hilo de
// render (SpikeFeedThread.cpp) los procesa y dibuja.
class JsiSpikeFeed : public JsiSkNativeObject<JsiSpikeFeed> {
public:
  static constexpr const char *CLASS_NAME = "SpikeFeed";
  explicit JsiSpikeFeed(std::shared_ptr<RNSkPlatformContext> context) : JsiSkNativeObject<JsiSpikeFeed>(std::move(context)) {}
  size_t getMemoryPressure() override { return 1024; }

  // setLayout(rs: Float32Array [t0, b0, …], vw, vh, side, dpr, cfg)
  JSI_HOST_FUNCTION(setLayout) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.mu);
    E.rs = snfeed::readNums(runtime, arguments[0]);
    E.vw = static_cast<float>(arguments[1].asNumber());
    E.vh = static_cast<float>(arguments[2].asNumber());
    E.side = static_cast<float>(arguments[3].asNumber());
    E.dpr = static_cast<float>(arguments[4].asNumber());
    if (count > 5 && arguments[5].isObject()) {
      auto c = arguments[5].asObject(runtime);
      auto &C = E.cfg;
      C.inc = snfeed::flag(runtime, c, "inc"); C.thread = snfeed::flag(runtime, c, "thread");
      C.noFondo = snfeed::flag(runtime, c, "noFondo"); C.noPosts = snfeed::flag(runtime, c, "noPosts");
      C.noMorph = snfeed::flag(runtime, c, "noMorph"); C.frozen = snfeed::flag(runtime, c, "frozen");
      C.vtile = snfeed::flag(runtime, c, "vtile"); C.vdepth = snfeed::flag(runtime, c, "vdepth");
      C.vlow = snfeed::flag(runtime, c, "vlow"); C.vsoft = snfeed::flag(runtime, c, "vsoft"); C.vastc = snfeed::flag(runtime, c, "vastc");
      C.vkDbg = static_cast<int>(snfeed::num(runtime, c, "vkDbg", 0));
      C.vhue = static_cast<int>(snfeed::num(runtime, c, "vhue", 0));
      C.vcard = snfeed::flag(runtime, c, "vcard");
      C.vcardg = snfeed::flag(runtime, c, "vcardg");
      C.vocc = snfeed::flag(runtime, c, "vocc"); C.vcardc = snfeed::flag(runtime, c, "vcardc"); C.vlaymesh = snfeed::flag(runtime, c, "vlaymesh");
      C.vsmall = snfeed::flag(runtime, c, "vsmall");
      C.vfast = static_cast<int>(snfeed::num(runtime, c, "vfast", 0));
      C.vflat = snfeed::num(runtime, c, "vflat", -1);
      C.vcost = snfeed::flag(runtime, c, "vcost");
      C.atlasDump = snfeed::flag(runtime, c, "atlasDump");
      C.vlclear = snfeed::flag(runtime, c, "vlclear");
      C.vknock = snfeed::flag(runtime, c, "vknock");
      C.vrs = snfeed::flag(runtime, c, "vrs");
      C.vsplit = snfeed::flag(runtime, c, "vsplit");
      C.vwarm = snfeed::flag(runtime, c, "vwarm");
      C.vmem0 = snfeed::flag(runtime, c, "vmem0");
      C.vlowm = snfeed::flag(runtime, c, "vlowm");
      C.vsclear = snfeed::flag(runtime, c, "vsclear");
      C.vscr = snfeed::flag(runtime, c, "vscr");
      C.vin = snfeed::flag(runtime, c, "vin");
      C.resA8 = static_cast<int>(snfeed::num(runtime, c, "resA8", 0));
      C.resRgba = static_cast<int>(snfeed::num(runtime, c, "resRgba", 0));
      C.vdyn = static_cast<int>(snfeed::num(runtime, c, "vdyn", 0));
      C.vdynFix = snfeed::num(runtime, c, "vdynFix", 0);
      C.pace = !snfeed::flag(runtime, c, "nopace"); C.pace2 = !snfeed::flag(runtime, c, "pace3"); C.vplaca = snfeed::flag(runtime, c, "vplaca"); C.placaAll = snfeed::flag(runtime, c, "placaAll");
      C.vlfit = snfeed::flag(runtime, c, "vlfit"); C.vlhalf = snfeed::flag(runtime, c, "vlhalf");
      C.vlmov = snfeed::flag(runtime, c, "vlmov"); C.demlanz = snfeed::flag(runtime, c, "demlanz");
      C.vf16 = snfeed::flag(runtime, c, "vf16");
      C.vritmo = static_cast<int>(snfeed::num(runtime, c, "vritmo", 0));
      C.vrapido = snfeed::flag(runtime, c, "vrapido"); C.vadpf = snfeed::flag(runtime, c, "vadpf");
      C.vmesh3 = snfeed::num(runtime, c, "vmesh3", 0);
      C.vnucleo = snfeed::flag(runtime, c, "vnucleo"); C.vfondoc = snfeed::flag(runtime, c, "vfondoc");
      C.vpasos = snfeed::flag(runtime, c, "vpasos"); C.vquieto = snfeed::flag(runtime, c, "vquieto");
      C.x18 = static_cast<uint64_t>(snfeed::num(runtime, c, "x18", 0));
      E.juego18 = c.hasProperty(runtime, "j18") && c.getProperty(runtime, "j18").isString() ? c.getProperty(runtime, "j18").asString(runtime).utf8(runtime) : "";
      C.vdesv = snfeed::flag(runtime, c, "vdesv"); C.vdesvRef = snfeed::flag(runtime, c, "vdesvRef");
      snmesh::g_meshTh.store(C.vmesh3);
      snmesh::g_core.store(C.vnucleo || C.vfondoc);
      snmesh::g_boxDpr.store(E.dpr);
      snmesh::g_fina.store((C.x18 & (1u << 20)) != 0);
      C.ubMs = snfeed::num(runtime, c, "ub", 2);
      C.hz = snfeed::num(runtime, c, "hz", 60);
    }
    if (count > 6 && arguments[6].isObject()) E.plates = snfeed::readNums(runtime, arguments[6]);
    else E.plates.clear();
    E.fondoPost.store(-1);
    return jsi::Value::undefined();
  }
  // reset(): suelta programas y páginas (en el hilo propio, por la cola)
  JSI_HOST_FUNCTION(reset) {
    auto &E = snfeed::Engine::get();
    if (E.cfg.porCola()) {
      snfeed::Cmd c;
      c.t = snfeed::C_RESET;
      E.enqueue(std::move(c));
    } else {
      std::lock_guard<std::mutex> g(E.mu);
      E.clearAll();
    }
    {
      std::lock_guard<std::mutex> g(E.smu);
      E.stats.reset();
    }
    return jsi::Value::undefined();
  }
  // setProg(i, prog)
  JSI_HOST_FUNCTION(setProg) {
    auto &E = snfeed::Engine::get();
    const int i = static_cast<int>(arguments[0].asNumber());
    auto P = snfeed::readProg(runtime, getContext(), i, arguments[1].asObject(runtime));
    if (E.cfg.porCola()) {
      snfeed::Cmd c;
      c.t = snfeed::C_PROG;
      c.prog = std::move(P);
      E.enqueue(std::move(c));
    } else {
      std::lock_guard<std::mutex> g(E.mu);
      E.install(std::move(P));
    }
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(unprog) {
    auto &E = snfeed::Engine::get();
    const int i = static_cast<int>(arguments[0].asNumber());
    const int gen = static_cast<int>(arguments[1].asNumber());
    if (E.cfg.porCola()) {
      snfeed::Cmd c;
      c.t = snfeed::C_UNPROG; c.i = i; c.gen = gen;
      E.enqueue(std::move(c));
    } else {
      std::lock_guard<std::mutex> g(E.mu);
      E.unprog(i, gen);
    }
    return jsi::Value::undefined();
  }
  // spr(i, gen, k, vals, mesh|null): una caja del post pasa del borrador a la resolución completa
  JSI_HOST_FUNCTION(spr) {
    auto &E = snfeed::Engine::get();
    snfeed::Cmd c;
    c.t = snfeed::C_SPR;
    c.i = static_cast<int>(arguments[0].asNumber());
    c.gen = static_cast<int>(arguments[1].asNumber());
    c.k = static_cast<int>(arguments[2].asNumber());
    c.vals = snfeed::readNums(runtime, arguments[3]);
    c.hasMesh = count > 4 && arguments[4].isObject();
    if (c.hasMesh) c.mesh = snfeed::readNums(runtime, arguments[4]);
    // (arm3: el número de la parte, después de la calidad)
    if (c.vals.size() > static_cast<size_t>(snfeed::SS) + 1) c.box = E.boxOf(static_cast<int>(c.vals[snfeed::SS + 1]), c.k);
    if (E.cfg.porCola()) {
      E.enqueue(std::move(c));
    } else {
      std::lock_guard<std::mutex> g(E.mu);
      E.spr(c.i, c.gen, c.k, c.vals, c.hasMesh ? &c.mesh : nullptr, std::move(c.box));
    }
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(dropPage) {
    auto &E = snfeed::Engine::get();
    const int id = static_cast<int>(arguments[0].asNumber());
    snfeed::Cmd c;
    c.t = snfeed::C_DROP; c.id = id;
    E.enqueue(std::move(c));
    return jsi::Value::undefined();
  }
  // upload(id, a8, x, y, w, h, data): una tira de una caja (hilo propio: a la cola)
  JSI_HOST_FUNCTION(upload) {
    auto &E = snfeed::Engine::get();
    snfeed::Cmd c;
    c.t = snfeed::C_UP;
    c.id = static_cast<int>(arguments[0].asNumber());
    c.a8 = arguments[1].isBool() && arguments[1].getBool();
    c.x = static_cast<int>(arguments[2].asNumber());
    c.y = static_cast<int>(arguments[3].asNumber());
    c.w = static_cast<int>(arguments[4].asNumber());
    c.h = static_cast<int>(arguments[5].asNumber());
    c.data = JsiSkData::fromValue(runtime, arguments[6]);
    E.enqueue(std::move(c));
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(has) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.mu);
    return jsi::Value(E.find(static_cast<int>(arguments[0].asNumber())) != nullptr);
  }
  JSI_HOST_FUNCTION(setScroll) {
    snfeed::Engine::get().scrollY.store(arguments[0].asNumber());
    return jsi::Value::undefined();
  }
  // markUI(cuadro en ms, scroll): lo que usó el hilo de UI (para el desfase)
  JSI_HOST_FUNCTION(markUI) {
    snfeed::Engine::get().noteY(true, arguments[0].asNumber(), static_cast<float>(arguments[1].asNumber()));
    snfeed::traceCounter("sn.y.ui", static_cast<int64_t>(arguments[1].asNumber()));
    return jsi::Value::undefined();
  }
  // rec(on): empezar (de cero) o dejar de medir
  JSI_HOST_FUNCTION(rec) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.smu);
    const bool on = arguments[0].isBool() && arguments[0].getBool();
    if (on) {
      E.stats.reset();
      // (décima prueba) el registro por cuadro y los posts vacíos empiezan de cero (la memoria, reservada una vez)
      if (E.frameLog.size() < 16384) E.frameLog.assign(16384, snfeed::Engine::FR());
      E.frameLogN = 0;
      E.frameLogT0 = snfeed::Engine::nowMs();
      E.empties.clear();
      E.empties.reserve(400);
      E.visits.clear();
      E.visits.reserve(4000);
      E.curVisit.clear();
      E.gones.clear();
      E.downs.clear();
    }
    E.stats.rec = on;
    return jsi::Value::undefined();
  }
  // (décima prueba) framesDump(ruta): escribe el registro por cuadro de la última corrida (CSV) y devuelve cuántos
  // cuadros; building(qué, delta): 0, una caja más (o menos) dibujándose en los hilos de armado; 1, el armado en el hilo
  // de JS empieza (1) o termina (0); now(): el reloj del motor (ms), para cruzarlo con el de JS; empties(): los posts
  // que entraron vacíos (JSON)
  JSI_HOST_FUNCTION(framesDump) {
    auto &E = snfeed::Engine::get();
    const std::string path = arguments[0].asString(runtime).utf8(runtime);
    std::lock_guard<std::mutex> g(E.smu);
    {
      const size_t sl = path.rfind('/');
      if (sl != std::string::npos) ::mkdir(path.substr(0, sl).c_str(), 0777);
    }
    FILE *f = std::fopen(path.c_str(), "w");
    if (!f) return jsi::Value(-1);
    std::fprintf(f, "i,t,y,dt,vsync,pres,lost,gpu,g_sub,g_suave,g_baja,g_capas,g_princ,nodos,grabar,enviar,presentar,esp_gpu,esp_buf,reloj,cpu,"
                    "morph,mfigs,up_kb,busy,pump,posts,vivos,tramos,cola,g_pintar,trabajo,rit_ms,enteras,noentran,cambios,errores,texturas,frag,verts,pedazos,indices,nucleos,ms_nucleo,fondo_posts,fondo_rec,ms_fondo,desv_area,desv_posts,desv_no,solapadas,ms_desv,f_vivas,f_desenf,f_pasos,pasos_hechos,ms_pasos,nuc0,nuc1,ini,rd_ini,rd_nodos,rd_env,ms_a,ms_luego,ms_geo,geos,cvol,cinv,via,dueno,ritmos\n");
    for (int k = 0; k < E.frameLogN; k++) {
      const auto &r = E.frameLog[k];
      std::fprintf(f, "%d,%.2f,%.1f,%.3f,%.0f,%.0f,%d,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%d,%d,%.1f,%d,%d,%d,%d,%d,%d,%.3f,%.3f,%.3f,%d,%d,%d,%d,%d,%.4f,%.0f,%.0f,%.0f,%d,%.4f,%d,%.4f,%.4f,%.4f,%d,%d,%d,%.4f,%d,%d,%d,%d,%.4f,%d,%d,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%d,%d,%d,%d,%d,",
                   k, r.tMs, r.y, r.dtMs, r.vsyncNs, r.presNs, r.lost, r.gpu, r.gp[0], r.gp[1], r.gp[2], r.gp[3], r.gp[4], r.nodos, r.grabar, r.enviar,
                   r.presentar, r.waitGpu, r.waitBuf, r.wall, r.cpu, r.morph, r.mFigs, r.upKB, r.busy, r.pump, r.posts, r.lives, r.lows, r.queue,
                   r.gPaint, r.rWork, r.rMs, r.rFull, r.rNoFit, r.rChg, r.rBad, r.rTex,
                   r.frag, r.verts, r.polys, r.idx, r.cores, r.msCore, r.holes, r.cutScr, r.msFondo, r.desvScr, r.desvPosts, r.desvNo, r.over, r.msDesv,
                   r.fLive, r.fBlur, r.fStep, r.sMade, r.msStep, r.nuc0, r.nuc1,
                   r.ini, r.rdIni, r.rdNodos, r.rdEnv, r.msA, r.msLuego, r.msGeo, r.geos, r.cVol, r.cInv, r.via, r.dueno);
      for (int q = 0; q < r.rpN; q++) std::fprintf(f, "%s%d:%d", q ? "|" : "", r.rp[q][0], r.rp[q][1]);
      std::fputc('\n', f);
    }
    std::fclose(f);
    return jsi::Value(E.frameLogN);
  }
  // saveText(ruta, texto): el resultado de una corrida, en un archivo del celular (con otro nombre hasta que está entero)
  JSI_HOST_FUNCTION(saveText) {
    const std::string path = arguments[0].asString(runtime).utf8(runtime), txt = arguments[1].asString(runtime).utf8(runtime);
    const std::string tmp = path + ".tmp";
    FILE *f = std::fopen(tmp.c_str(), "w");
    if (!f) return jsi::Value(false);
    const bool ok = std::fwrite(txt.data(), 1, txt.size(), f) == txt.size();
    return jsi::Value(std::fclose(f) == 0 && ok && std::rename(tmp.c_str(), path.c_str()) == 0);
  }
  JSI_HOST_FUNCTION(building) {
    auto &E = snfeed::Engine::get();
    const int what = static_cast<int>(arguments[0].asNumber());
    const int d = static_cast<int>(arguments[1].asNumber());
    if (what == 0) E.buildBusy.fetch_add(d);
    else E.buildPump.store(d);
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(now) { return jsi::Value(snfeed::Engine::nowMs()); }
  JSI_HOST_FUNCTION(morphing) { return jsi::Value(snfeed::Engine::get().morphNow.load(std::memory_order_relaxed) != 0); }
  JSI_HOST_FUNCTION(empties) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.smu);
    std::string j = "[";
    char b[200];
    for (size_t k = 0; k < E.empties.size(); k++) {
      const auto &e = E.empties[k];
      std::snprintf(b, sizeof b, "%s{\"i\":%d,\"t\":%.1f,\"y\":%.0f,\"wait\":%.1f,\"busy\":%d,\"pump\":%d,\"queue\":%d,\"progs\":%d}", k ? "," : "", e.i, e.tMs, e.y,
                    e.waitMs, e.busy, e.pump, e.queue, e.built);
      j += b;
    }
    j += "]";
    return jsi::String::createFromUtf8(runtime, j);
  }
  JSI_HOST_FUNCTION(pending) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.qmu);
    jsi::Object o(runtime);
    o.setProperty(runtime, "cmds", static_cast<double>(E.queue.size()));
    o.setProperty(runtime, "bytes", static_cast<double>(E.queueBytes));
    return o;
  }
  // stats(): el resumen de la corrida
  JSI_HOST_FUNCTION(stats) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.smu);
    const auto &S = E.stats;
    jsi::Object o(runtime);
    const double recs = std::max(1, S.recs);
    auto r1 = [](double x) { return std::round(x * 10) / 10; };
    auto r2 = [](double x) { return std::round(x * 100) / 100; };
    o.setProperty(runtime, "recs", S.recs);
    o.setProperty(runtime, "callsPerFrame", r1(S.calls / recs));
    o.setProperty(runtime, "batchesPerFrame", r1(S.batches / recs));
    o.setProperty(runtime, "nodesPerFrame", std::round(S.nodes / recs));
    auto sum = [&](const std::vector<float> &v) {
      auto s = snfeed::summarize(v);
      jsi::Object x(runtime);
      x.setProperty(runtime, "n", s.n);
      x.setProperty(runtime, "med", r2(s.med));
      x.setProperty(runtime, "p95", r2(s.p95));
      x.setProperty(runtime, "max", r2(s.max));
      x.setProperty(runtime, "mean", r2(s.mean));
      return x;
    };
    o.setProperty(runtime, "tVert", sum(S.tVert));
    o.setProperty(runtime, "tDraw", sum(S.tDraw));
    o.setProperty(runtime, "tSwap", sum(S.tSwap));
    o.setProperty(runtime, "tUp", sum(S.tUp));
    o.setProperty(runtime, "tFrame", sum(S.tFrame));
    o.setProperty(runtime, "waits", sum(S.waits));
    int waited = 0;
    for (float w : S.waits) if (w > 0) waited++;
    o.setProperty(runtime, "enter", static_cast<int>(S.waits.size()));
    o.setProperty(runtime, "waited", waited);
    // los cuadros del hilo propio (sin él, n = 0: los cuenta el hilo de UI)
    o.setProperty(runtime, "frames", S.n);
    if (S.n) {
      const double secs = S.ms / 1000;
      o.setProperty(runtime, "fps", r1(S.n / secs));
      o.setProperty(runtime, "dropped", S.dropped);
      o.setProperty(runtime, "droppedPct", r1(100.0 * S.dropped / (S.n + S.dropped)));
      o.setProperty(runtime, "worstMs", r1(S.worst));
      o.setProperty(runtime, "over50", S.big);
      o.setProperty(runtime, "secs", r1(secs));
      o.setProperty(runtime, "upFrames", S.upFrames);
      o.setProperty(runtime, "upLost", S.upLost);
      o.setProperty(runtime, "upKB", std::round(S.upBytes / 1024));
      o.setProperty(runtime, "morphFrames", S.mN);
      if (S.mN) {
        o.setProperty(runtime, "morphFps", r1(1000.0 * S.mN / S.mMs));
        o.setProperty(runtime, "morphDroppedPct", r1(100.0 * S.mDrop / (S.mN + S.mDrop)));
      }
      jsi::Array gaps(runtime, std::min<size_t>(30, S.gaps.size()));
      for (size_t k = 0; k < S.gaps.size() && k < 30; k++) {
        jsi::Array g3(runtime, 3);
        for (size_t q = 0; q < 3; q++) g3.setValueAtIndex(runtime, q, static_cast<double>(S.gaps[k][q]));
        gaps.setValueAtIndex(runtime, k, g3);
      }
      o.setProperty(runtime, "gaps", gaps);
    }
    // el desfase: por cada cuadro dibujado, el scroll que usó el hilo de UI en el mismo cuadro (misma marca de vsync)
    {
      std::unordered_map<long long, float> ui;
      for (const auto &u : S.yU) ui[std::llround(u.first)] = u.second;
      int matched = 0, off = 0;
      double sumD = 0, maxD = 0;
      std::vector<float> step, dd;
      for (size_t k = 0; k < S.yR.size(); k++) {
        if (k) step.push_back(std::fabs(S.yR[k].second - S.yR[k - 1].second));
        const long long key = std::llround(S.yR[k].first);
        auto it = ui.find(key);
        if (it == ui.end()) it = ui.find(key - 1);
        if (it == ui.end()) it = ui.find(key + 1);
        if (it == ui.end()) continue;
        matched++;
        const double d = std::fabs(S.yR[k].second - it->second);
        sumD += d;
        maxD = std::max(maxD, d);
        if (d > 0.5) { off++; dd.push_back(static_cast<float>(d)); }
      }
      std::vector<float> moving;
      for (float s : step) if (s > 0.5f) moving.push_back(s);
      const double per = snfeed::summarize(moving).med;
      jsi::Object x(runtime);
      x.setProperty(runtime, "render", static_cast<int>(S.yR.size()));
      x.setProperty(runtime, "ui", static_cast<int>(S.yU.size()));
      x.setProperty(runtime, "matched", matched);
      x.setProperty(runtime, "offFrames", off);
      x.setProperty(runtime, "meanPx", matched ? r2(sumD / matched) : 0);
      x.setProperty(runtime, "maxPx", r2(maxD));
      x.setProperty(runtime, "pxPerFrame", r2(per));
      x.setProperty(runtime, "medFrames", per > 0 ? r2(snfeed::summarize(dd).med / per) : 0);
      x.setProperty(runtime, "maxFrames", per > 0 ? r2(maxD / per) : 0);
      o.setProperty(runtime, "desfase", x);
    }
    // (séptima prueba) el renderer propio
    if (S.vRecs > 0) {
      const double vr = S.vRecs;
      jsi::Object v(runtime);
      auto sumObj = [&](const std::vector<float> &x) {
        jsi::Object q(runtime);
        const auto m = snfeed::summarize(x);
        q.setProperty(runtime, "med", r2(m.med));
        q.setProperty(runtime, "p95", r2(m.p95));
        double sum = 0;
        for (float f : x) sum += f;
        q.setProperty(runtime, "mean", x.empty() ? 0 : r2(sum / x.size()));
        q.setProperty(runtime, "n", static_cast<double>(x.size()));
        return q;
      };
      v.setProperty(runtime, "gpu", sumObj(S.vgFrame));
      const char *pn[5] = {"subida", "suave", "baja", "capas", "principal"};
      jsi::Object ps(runtime);
      for (int k = 0; k < 5; k++) ps.setProperty(runtime, pn[k], sumObj(S.vgPass[k]));
      v.setProperty(runtime, "pasadas", ps);
      const char *cn[5] = {"nodos", "grabar", "enviar", "presentar", "recortes"};
      jsi::Object cs(runtime);
      for (int k = 0; k < 5; k++) cs.setProperty(runtime, cn[k], sumObj(S.vCpu[k]));
      v.setProperty(runtime, "cpu", cs);
      v.setProperty(runtime, "callsPerFrame", r2(S.vCalls / vr));
      v.setProperty(runtime, "indirectPerFrame", r2(S.vInd / vr));
      v.setProperty(runtime, "passesPerFrame", r2(S.vPasses / vr));
      v.setProperty(runtime, "nodesUpPerFrame", r1(S.vNodes / vr));
      v.setProperty(runtime, "layersVertex", r2(S.vLVert / vr));
      v.setProperty(runtime, "layersPre", r2(S.vLPre / vr));
      v.setProperty(runtime, "layersTile", r2(S.vLTile / vr));
      v.setProperty(runtime, "lowRuns", r2(S.vLow / vr));
      v.setProperty(runtime, "fondoLive", r2(S.vLive / vr));
      v.setProperty(runtime, "fondoSteps", r2(S.vSteps / vr));
      v.setProperty(runtime, "fondoAnalytic", r2(S.vAna / vr));
      v.setProperty(runtime, "occlFramesPct", r1(100 * S.vOccl / vr));
      v.setProperty(runtime, "fondoRecalcPerFrame", r2(S.vFondoRe / vr));
      v.setProperty(runtime, "clipBoxesPerFrame", r2(S.vClipBoxes / vr));
      v.setProperty(runtime, "clipPiecesPerFrame", r2(S.vClipPieces / vr));
      v.setProperty(runtime, "clipOutPerFrame", r2(S.vClipOut / vr));
      v.setProperty(runtime, "clipInPerFrame", r2(S.vClipIn / vr));
      v.setProperty(runtime, "occPerFrame", r2(S.vOccN / vr));
      v.setProperty(runtime, "itemsPerFrame", r2(S.vItems / vr));
      v.setProperty(runtime, "programsPerFrame", r2(S.vFeats / vr));
      v.setProperty(runtime, "layCellsPerFrame", r2(S.vLayCells / vr));
      v.setProperty(runtime, "layCellsAllPerFrame", r2(S.vLayCellsAll / vr));
      v.setProperty(runtime, "recs", S.vRecs);
      {
        // (novena prueba) por cuadro; los cuadros con programas creados y los perdidos después; vdyn, cada cambio
        jsi::Object x(runtime);
        for (int k = 0; k < snfeed::N9_N; k++) x.setProperty(runtime, snfeed::N9_NAMES[k], std::round(S.n9[k] / vr * 1000) / 1000);
        x.setProperty(runtime, "frames", vr);
        static const char *const V18[11] = {"viejos", "viejosOpciones", "viejosFondo", "viejosTramos", "viejosFuentes", "viejosLleno", "viejos6", "vertCrece", "duenoMal", "duenoCuadros", "duenoPisa"};
        for (int k = 0; k < 11; k++) x.setProperty(runtime, V18[k], static_cast<double>(S.v18[k]));
        x.setProperty(runtime, "progFrames", S.progFrames);
        x.setProperty(runtime, "progLost", S.progLost);
        x.setProperty(runtime, "dynMs", sumObj(S.vDynMs));
        v.setProperty(runtime, "x9", x);
      }
      o.setProperty(runtime, "vk", v);
    }
    if (!E.vkJson.empty()) o.setProperty(runtime, "vkInfo", jsi::String::createFromUtf8(runtime, E.vkJson));
    return o;
  }
  // (sexta prueba) snap(slot, t, y): en el próximo cuadro, dibujarlo con ese tiempo y ese scroll en una superficie
  // aparte y guardar los píxeles (resultado en snapResult()); cmpSnaps(a, b, ruta, rutaA): comparar dos capturas (y,
  // con ruta, guardar la segunda y la diferencia en PNG; con rutaA, también la primera); dropSnaps(): soltarlas
  JSI_HOST_FUNCTION(snap) {
    auto &E = snfeed::Engine::get();
    {
      std::lock_guard<std::mutex> g(E.mu);
      E.snapResult.clear();
      E.snapT = arguments[1].asNumber();
      E.snapY = arguments[2].asNumber();
    }
    E.wantSnap.store(static_cast<int>(arguments[0].asNumber()));
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(snapResult) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.mu);
    return jsi::String::createFromUtf8(runtime, E.snapResult);
  }
  JSI_HOST_FUNCTION(cmpSnaps) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.mu);
    const std::string base = count > 2 && arguments[2].isString() ? arguments[2].asString(runtime).utf8(runtime) : "";
    const std::string pathA = count > 3 && arguments[3].isString() ? arguments[3].asString(runtime).utf8(runtime) : "";
    return jsi::String::createFromUtf8(runtime, E.cmpSnaps(static_cast<int>(arguments[0].asNumber()), static_cast<int>(arguments[1].asNumber()), base, pathA));
  }
  JSI_HOST_FUNCTION(dropSnaps) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.mu);
    if (count > 0 && arguments[0].isNumber()) E.snaps.erase(static_cast<int>(arguments[0].asNumber()));
    else E.snaps.clear();
    return jsi::Value::undefined();
  }
  // testNodes(N, A, t, p, post): las matrices, el alfa y el tono de cada nodo (para comparar con animOut en JS)
  JSI_HOST_FUNCTION(testNodes) {
    auto N = snfeed::readNums(runtime, arguments[0]);
    auto A = snfeed::readNumsD(runtime, arguments[1]);
    const double t = arguments[2].asNumber();
    const double p = arguments[3].asNumber();
    auto post = snfeed::readNums(runtime, arguments[4]);
    if (post.size() < 6) post = {1, 0, 0, 1, 0, 0};
    const int n = static_cast<int>(N.size() / snfeed::NS);
    std::vector<float> ne(static_cast<size_t>(n) * snfeed::ST, 0);
    for (int i = 0; i < n; i++) snfeed::evalNode(i, N.data(), A.data(), t, p, post.data(), ne.data());
    return toArray(runtime, ne);
  }
  // testFondo(i, j, tm, pI, pJ, time, vw, vh): por cada elemento del Fondo (en orden de dibujo, con lo de adentro):
  // matriz (6), alfa, tono, tipo, cambia de forma (como fondoc.js, morphC)
  JSI_HOST_FUNCTION(testFondo) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.mu);
    const int i = static_cast<int>(arguments[0].asNumber());
    const int j = static_cast<int>(arguments[1].asNumber());
    const double tm = arguments[2].asNumber();
    const double pI = arguments[3].asNumber();
    const double pJ = arguments[4].asNumber();
    const double time = arguments[5].asNumber();
    const double vw = arguments[6].asNumber();
    const double vh = arguments[7].asNumber();
    std::vector<float> out;
    E.testFondo(i, j, tm, pI, pJ, time, vw, vh, out);
    return toArray(runtime, out);
  }

  // ---------- (undécima prueba) el armado revisado ----------
  // ring(id, a8, x, y, w, h): el anillo de un texel alrededor de una caja, a cero (al volver a usar un hueco, lo que dejó
  // la caja anterior no se filtra en los bordes de la nueva)
  JSI_HOST_FUNCTION(ring) {
    auto &E = snfeed::Engine::get();
    snfeed::Cmd c;
    c.t = snfeed::C_RING;
    c.id = static_cast<int>(arguments[0].asNumber());
    c.a8 = arguments[1].isBool() && arguments[1].getBool();
    c.x = static_cast<int>(arguments[2].asNumber());
    c.y = static_cast<int>(arguments[3].asNumber());
    c.w = static_cast<int>(arguments[4].asNumber());
    c.h = static_cast<int>(arguments[5].asNumber());
    E.enqueue(std::move(c));
    return jsi::Value::undefined();
  }
  // slotDead(slot): el armado soltó ese lugar; una caja que termina después (armnat) no lo sube
  JSI_HOST_FUNCTION(slotDead) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.qmu);
    E.deadSlots.insert(static_cast<int>(arguments[0].asNumber()));
    E.boxes.erase(static_cast<int>(arguments[0].asNumber()));
    E.heldParts.erase(static_cast<int>(arguments[0].asNumber()));
    return jsi::Value::undefined();
  }
  // cpuNow(): el tiempo de CPU del hilo que llama (ms)
  JSI_HOST_FUNCTION(cpuNow) { return jsi::Value(snmesh::threadCpuMs()); }
  // (decimocuarta prueba) coreNow(): el núcleo en el que corre ahora el hilo que llama
  JSI_HOST_FUNCTION(coreNow) { return jsi::Value(static_cast<double>(sched_getcpu())); }
  // finishBox(surf, a8, rot, wantMesh, occ|null, lx, ly, lw, lh, w, h, page, x, y, strip, slot, ring): (armnat) desde un
  // hilo de armado, con la caja ya dibujada: lee los píxeles, calcula la malla y el centro opaco (como mesh.js) y pone las
  // tiras en la cola del hilo de render, con su página y su lugar (si el lugar no se soltó). Devuelve la malla y los
  // tiempos de cada paso (ms; de CPU del hilo)
  JSI_HOST_FUNCTION(finishBox) {
    auto &E = snfeed::Engine::get();
    double c0 = snmesh::threadCpuMs();
    auto surf = JsiSkSurface::objectFromValue(runtime, arguments[0]);
    const bool a8 = arguments[1].getBool();
    const bool rot = arguments[2].getBool();
    const bool wantMesh = arguments[3].getBool();
    const double lx = arguments[5].asNumber(), ly = arguments[6].asNumber(), lw = arguments[7].asNumber(), lh = arguments[8].asNumber();
    const int w = static_cast<int>(arguments[9].asNumber()), h = static_cast<int>(arguments[10].asNumber());
    const int page = static_cast<int>(arguments[11].asNumber());
    const int bx = static_cast<int>(arguments[12].asNumber()), by = static_cast<int>(arguments[13].asNumber());
    const int strip = static_cast<int>(arguments[14].asNumber());
    const int slot = static_cast<int>(arguments[15].asNumber());
    const bool ring = count > 16 && arguments[16].isBool() && arguments[16].getBool();
    const int rw = rot ? h : w, rh = rot ? w : h;
    const int bpp = a8 ? 1 : 4;
    const size_t rowB = static_cast<size_t>(rw) * bpp;
    jsi::Object res(runtime);
    // (los píxeles se leen una sola vez a un buffer que después comparten las tiras: sin copiar cada tira)
    sk_sp<SkData> all = SkData::MakeUninitialized(rowB * rh);
    const uint8_t *pxp = static_cast<const uint8_t *>(all->data());
    auto info = a8 ? SkImageInfo::MakeA8(rw, rh) : SkImageInfo::Make(rw, rh, kRGBA_8888_SkColorType, kPremul_SkAlphaType);
    if (!surf || !surf->readPixels(info, all->writable_data(), rowB, 0, 0)) {
      res.setProperty(runtime, "error", true);
      return res;
    }
    const double c1 = snmesh::threadCpuMs();
    std::vector<double> mesh;
    bool hasMesh = false;
    if (wantMesh) {
      hasMesh = snmesh::meshOf(pxp, rw, rh, bpp, rot, mesh);
      if (hasMesh && count > 4 && arguments[4].isObject()) {
        auto ca = arguments[4].asObject(runtime).asArray(runtime);
        std::vector<std::vector<double>> cands(ca.size(runtime));
        for (size_t k = 0; k < cands.size(); k++) {
          auto a = ca.getValueAtIndex(runtime, k).asObject(runtime).asArray(runtime);
          const size_t n = a.size(runtime);
          cands[k].resize(n);
          for (size_t m = 0; m < n; m++) cands[k][m] = a.getValueAtIndex(runtime, m).asNumber();
        }
        std::vector<double> oc;
        if (snmesh::occOf(pxp, rw, rh, bpp, rot, cands, lx, ly, lw, lh, w, h, oc)) {
          mesh.push_back(-1);
          mesh.push_back(static_cast<double>(oc.size() / 2));
          mesh.insert(mesh.end(), oc.begin(), oc.end());
        }
      }
    }
    const double c2 = snmesh::threadCpuMs();
    // las tiras (filas enteras), partes del mismo buffer
    std::vector<snfeed::Cmd> cmds;
    const int rows = strip > 0 ? std::max(1, static_cast<int>(strip / rowB)) : rh;
    if (ring) {
      snfeed::Cmd c;
      c.t = snfeed::C_RING; c.id = page; c.a8 = a8; c.x = bx; c.y = by; c.w = rw; c.h = rh;
      cmds.push_back(std::move(c));
    }
    for (int y = 0; y < rh; y += rows) {
      const int n = std::min(rows, rh - y);
      snfeed::Cmd c;
      c.t = snfeed::C_UP; c.id = page; c.a8 = a8; c.x = bx; c.y = by + y; c.w = rw; c.h = n;
      c.data = SkData::MakeSubset(all.get(), static_cast<size_t>(y) * rowB, static_cast<size_t>(n) * rowB);
      cmds.push_back(std::move(c));
    }
    const double c3 = snmesh::threadCpuMs();
    bool dead = false;
    {
      std::lock_guard<std::mutex> g(E.qmu);
      dead = E.deadSlots.count(slot) > 0;
      if (!dead) {
        for (auto &c : cmds) {
          if (c.t == snfeed::C_UP && c.data) E.queueBytes += c.data->size();
          E.queue.push_back(std::move(c));
        }
      }
    }
    if (hasMesh) {
      jsi::Array a(runtime, mesh.size());
      for (size_t k = 0; k < mesh.size(); k++) a.setValueAtIndex(runtime, k, mesh[k]);
      res.setProperty(runtime, "mesh", a);
    } else {
      res.setProperty(runtime, "mesh", jsi::Value::null());
    }
    res.setProperty(runtime, "dead", dead);
    res.setProperty(runtime, "rw", rw);
    res.setProperty(runtime, "rh", rh);
    res.setProperty(runtime, "read", c1 - c0);
    res.setProperty(runtime, "meshMs", c2 - c1);
    res.setProperty(runtime, "cut", c3 - c2);
    res.setProperty(runtime, "enq", snmesh::threadCpuMs() - c3);
    return res;
  }
  // ---------- (duodécima prueba) el atlas en mosaicos ----------
  JSI_HOST_FUNCTION(partDead) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.qmu);
    return jsi::Value(E.deadSlots.count(static_cast<int>(arguments[0].asNumber())) > 0);
  }
  // (decimotercera prueba, armhora) partHold(parte, sí): pone o saca una parte de la pausa; partHeld(parte): lo pregunta el
  // hilo de armado antes de cada caja de un lote. fondoNow(): el post del último Fondo dibujado con vplaca (o -1)
  JSI_HOST_FUNCTION(partHold) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.qmu);
    const int id = static_cast<int>(arguments[0].asNumber());
    if (count > 1 && arguments[1].isBool() && arguments[1].getBool()) E.heldParts.insert(id);
    else E.heldParts.erase(id);
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(partHeld) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.qmu);
    return jsi::Value(E.heldParts.count(static_cast<int>(arguments[0].asNumber())) > 0);
  }
  JSI_HOST_FUNCTION(fondoNow) { return jsi::Value(snfeed::Engine::get().fondoPost.load()); }
  // (decimoséptima prueba, vrecorre) pathRec(): empieza a grabar el recorrido; pathSave(ruta): termina y lo escribe (CSV),
  // devuelve cuántas posiciones; pathPlay(ruta): lo lee y lo empieza a reproducir, devuelve cuántas; pathOff(): vuelve al
  // scroll de la lista; pathY(): dónde va el recorrido ahora (dp; -1 si no se está reproduciendo)
  JSI_HOST_FUNCTION(pathRec) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.symu);
    E.path.clear();
    E.path.reserve(20000);
    E.pathT0 = snfeed::Engine::monoNs();
    E.pathMode = 1;
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(pathSave) {
    auto &E = snfeed::Engine::get();
    const std::string file = arguments[0].asString(runtime).utf8(runtime);
    std::lock_guard<std::mutex> g(E.symu);
    E.pathMode = 0;
    const size_t sl = file.rfind('/');
    if (sl != std::string::npos) ::mkdir(file.substr(0, sl).c_str(), 0777);
    FILE *f = std::fopen(file.c_str(), "w");
    if (!f) return jsi::Value(-1);
    for (const auto &p : E.path) std::fprintf(f, "%.0f,%.4f\n", p.ns, p.y);
    std::fclose(f);
    return jsi::Value(static_cast<double>(E.path.size()));
  }
  JSI_HOST_FUNCTION(pathPlay) {
    auto &E = snfeed::Engine::get();
    const std::string file = arguments[0].asString(runtime).utf8(runtime);
    std::vector<snfeed::Engine::SY> v;
    if (FILE *f = std::fopen(file.c_str(), "r")) {
      double a = 0, b = 0;
      while (std::fscanf(f, "%lf,%lf", &a, &b) == 2) v.push_back({a, b});
      std::fclose(f);
    }
    std::lock_guard<std::mutex> g(E.symu);
    E.path = std::move(v);
    E.pathT0 = snfeed::Engine::monoNs();
    E.pathMode = E.path.size() > 10 ? 2 : 0;
    return jsi::Value(static_cast<double>(E.path.size()));
  }
  // (decimoséptima prueba, la verificación) opt17(vpasos, vquieto): cambia solo esas dos, con el mismo atlas armado
  JSI_HOST_FUNCTION(opt17) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.mu);
    E.cfg.vpasos = arguments[0].getBool();
    E.cfg.vquieto = arguments[1].getBool();
    return jsi::Value::undefined();
  }
  // (decimoctava prueba) bench18(pedido): el banco, el mapa o el código compilado, en el próximo cuadro (ver SpikeVk18.h);
  // bench18Result(): la respuesta, o '' si todavía no está; opt18(bits, juego): cambia solo eso, con el mismo atlas armado
  JSI_HOST_FUNCTION(bench18) {
    auto &E = snfeed::Engine::get();
    if (E.ben18.load() == 1) return jsi::Value(false);
    {
      std::lock_guard<std::mutex> g(E.mu);
      E.ben18Req = arguments[0].asString(runtime).utf8(runtime);
    }
    E.ben18.store(1);
    return jsi::Value(true);
  }
  JSI_HOST_FUNCTION(bench18Result) {
    auto &E = snfeed::Engine::get();
    if (E.ben18.load() != 2) return jsi::String::createFromUtf8(runtime, "");
    std::lock_guard<std::mutex> g(E.mu);
    return jsi::String::createFromUtf8(runtime, E.ben18Res);
  }
  JSI_HOST_FUNCTION(opt18) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.mu);
    E.cfg.x18 = static_cast<uint64_t>(arguments[0].asNumber());
    E.juego18 = count > 1 && arguments[1].isString() ? arguments[1].asString(runtime).utf8(runtime) : "";
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(pathOff) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.symu);
    E.pathMode = 0;
    return jsi::Value::undefined();
  }
  JSI_HOST_FUNCTION(pathY) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.symu);
    return jsi::Value(E.pathMode == 2 ? E.pathAt(snfeed::Engine::monoNs()) : -1.0);
  }
  JSI_HOST_FUNCTION(scrollNow) { return jsi::Value(snfeed::Engine::get().scrollY.load()); }
  // goneLog(): las desapariciones y las bajadas al borrador de la corrida (JSON)
  JSI_HOST_FUNCTION(goneLog) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.smu);
    std::string j = "{";
    char b[160];
    for (int w = 0; w < 2; w++) {
      const auto &L = w ? E.downs : E.gones;
      j += w ? ",\"downs\":[" : "\"gones\":[";
      for (size_t k = 0; k < L.size(); k++) {
        std::snprintf(b, sizeof b, "%s{\"i\":%d,\"t\":%.1f,\"y\":%.0f,\"card\":%d}", k ? "," : "", L[k].i, L[k].tMs, L[k].y, L[k].card ? 1 : 0);
        j += b;
      }
      j += "]";
    }
    return jsi::String::createFromUtf8(runtime, j + "}");
  }
  // finishPcs(surf, a8, wantMesh, occ|null, lx, ly, lw, lh, w, h, parte, caja, pcs, strip, chk): la caja entera ya
  // dibujada: sus píxeles, su malla (como finishBox) y sus pedazos: pcs, 7 números por pedazo (página, x, y en la página
  // sin el margen; sx, sy, sw, sh en la caja). Cada pedazo sube con 1 px de margen (el píxel del vecino; transparente en
  // el borde de la caja); los transparentes no se suben. La malla se parte en los pedazos una sola vez.
  JSI_HOST_FUNCTION(finishPcs) {
    auto surf = JsiSkSurface::objectFromValue(runtime, arguments[0]);
    std::vector<std::vector<double>> cands;
    // (decimosexta prueba: true, la malla interior de sus píxeles)
    const bool core = arguments[3].isBool() && arguments[3].getBool() && snmesh::g_core.load();
    if (arguments[3].isObject()) {
      auto ca = arguments[3].asObject(runtime).asArray(runtime);
      cands.resize(ca.size(runtime));
      for (size_t k = 0; k < cands.size(); k++) cands[k] = snfeed::readNumsD(runtime, ca.getValueAtIndex(runtime, k));
    }
    auto pcs = snfeed::readNumsD(runtime, arguments[12]);
    auto n = [&](int k) { return arguments[k].asNumber(); };
    const PcsOut R = pcsOf(surf.get(), arguments[1].getBool(), arguments[2].getBool(), cands, core, n(4), n(5), n(6), n(7), static_cast<int>(n(8)), static_cast<int>(n(9)),
                           static_cast<int>(n(10)), static_cast<int>(n(11)), pcs, static_cast<int>(n(13)), arguments[14].getBool());
    jsi::Object res(runtime);
    if (R.error) { res.setProperty(runtime, "error", true); return res; }
    jsi::Array em(runtime, R.empty.size());
    for (size_t k = 0; k < R.empty.size(); k++) em.setValueAtIndex(runtime, k, R.empty[k]);
    res.setProperty(runtime, "empty", em);
    res.setProperty(runtime, "dead", R.dead);
    res.setProperty(runtime, "bytes", R.bytes);
    res.setProperty(runtime, "cover", R.cover);
    res.setProperty(runtime, "overlap", R.overlap);
    res.setProperty(runtime, "read", R.read);
    res.setProperty(runtime, "meshMs", R.mesh);
    res.setProperty(runtime, "cut", R.cut);
    return res;
  }
  // el núcleo de finishPcs (también lo usa el lote dibujado en C++, prepBatch)
  struct PcsOut { bool error = false, dead = false; std::vector<int> empty; double bytes = 0, cover = 0, overlap = 0, read = 0, mesh = 0, cut = 0; };
  static PcsOut pcsOf(SkSurface *surf, bool a8, bool wantMesh, const std::vector<std::vector<double>> &cands, bool core, double lx, double ly, double lw, double lh, int w, int h, int part, int kb,
                      const std::vector<double> &pcs, int strip, bool chk, bool finas = true) {
    auto &E = snfeed::Engine::get();
    const double c0 = snmesh::threadCpuMs();
    const int np = static_cast<int>(pcs.size() / 7);
    const int bpp = a8 ? 1 : 4;
    const size_t rowB = static_cast<size_t>(w) * bpp;
    std::vector<uint8_t> px(rowB * h);
    auto info = a8 ? SkImageInfo::MakeA8(w, h) : SkImageInfo::Make(w, h, kRGBA_8888_SkColorType, kPremul_SkAlphaType);
    PcsOut R;
    if (!np || !surf || !surf->readPixels(info, px.data(), rowB, 0, 0)) { R.error = true; return R; }
    const double c1 = snmesh::threadCpuMs();
    std::vector<double> mesh;
    bool hasMesh = false;
    if (wantMesh) {
      hasMesh = snmesh::meshOf(px.data(), w, h, bpp, false, mesh);
      if (!hasMesh) mesh.assign(1, 0.0);  // (toda transparente: sin polígonos, no se dibuja)
      const double q = snmesh::g_boxDpr.load();
      if (hasMesh) snmesh::meshReduce(mesh, lw * q, lh * q, snmesh::g_meshTh.load());
      if (hasMesh && core && snmesh::coreOf(px.data(), w, h, bpp, lw * q, lh * q, snmesh::CORE_MIN, mesh)) E.coreBad.fetch_add(1);
      if (hasMesh && !cands.empty()) {
        std::vector<double> oc;
        if (snmesh::occOf(px.data(), w, h, bpp, false, cands, lx, ly, lw, lh, w, h, oc)) {
          mesh.push_back(-1);
          mesh.push_back(static_cast<double>(oc.size() / 2));
          mesh.insert(mesh.end(), oc.begin(), oc.end());
        }
      }
    }
    auto B = std::make_shared<snfeed::BoxG>();
    B->w = w; B->h = h;
    B->mesh.assign(mesh.begin(), mesh.end());
    B->id18 = part * 4096 + kb;
    if (E.cfg.x18 & (1u << 31)) {
      // (decimoctava prueba, para mirar las mallas en la PC) la cobertura de la caja, tal cual va al atlas
      const std::string f = "/sdcard/Android/data/com.soulnet.spike3/files/cajas/" + std::to_string(part) + "-" + std::to_string(kb) + ".bin";
      if (FILE *o = std::fopen(f.c_str(), "wb")) {
        const float H[8] = {static_cast<float>(w), static_cast<float>(h), a8 ? 1.f : 0.f, static_cast<float>(lw), static_cast<float>(lh), static_cast<float>(snmesh::g_boxDpr.load()), static_cast<float>(mesh.size()), static_cast<float>(np)};
        std::fwrite(H, 4, 8, o);
        std::fwrite(mesh.data(), 8, mesh.size(), o);
        std::fwrite(pcs.data(), 8, pcs.size(), o);
        std::vector<uint8_t> a(static_cast<size_t>(w) * h);
        for (size_t z = 0; z < a.size(); z++) a[z] = px[z * bpp + (a8 ? 0 : 3)];
        std::fwrite(a.data(), 1, a.size(), o);
        std::fclose(o);
      }
    }
    std::vector<double> fina;
    if (hasMesh && finas && snmesh::g_fina.load()) {
      static thread_local snmesh::Fina18 G;
      const double q = snmesh::g_boxDpr.load();
      // (queda si ahorra más de medio microsegundo)
      if (G.arma(px.data(), w, h, bpp, lw * q, lh * q, fina) && G.costoDe(fina, lw * q * lh * q) + 500 < G.costoDe(mesh, lw * q * lh * q)) B->meshF.assign(fina.begin(), fina.end());
      else fina.clear();
    }
    const double c2 = snmesh::threadCpuMs();
    // los pedazos: cuáles son transparentes (con su margen; hasta 1/255, lo mismo que deja afuera la malla) y la copia
    std::vector<snfeed::Cmd> cmds;
    auto &empty = R.empty;
    std::vector<uint8_t> gone(np, 0);
    double bytes = 0;
    const int off = a8 ? 0 : 3;
    for (int q = 0; q < np; q++) {
      const double *p = pcs.data() + q * 7;
      const int page = static_cast<int>(p[0]), ox = static_cast<int>(p[1]), oy = static_cast<int>(p[2]);
      const int sx = static_cast<int>(p[3]), sy = static_cast<int>(p[4]), sw = static_cast<int>(p[5]), sh = static_cast<int>(p[6]);
      const int X0 = std::max(0, sx - 1), X1 = std::min(w, sx + sw + 1), Y0 = std::max(0, sy - 1), Y1 = std::min(h, sy + sh + 1);
      if (np > 1) {
        bool any = false;
        for (int y = Y0; y < Y1 && !any; y++) {
          const uint8_t *r = px.data() + y * rowB + static_cast<size_t>(X0) * bpp + off;
          for (int x = X0; x < X1; x++, r += bpp) if (*r > 1) { any = true; break; }
        }
        if (!any) { gone[q] = 1; empty.push_back(q); continue; }
      }
      const int tw = sw + 2, th = sh + 2;
      const size_t rb = static_cast<size_t>(tw) * bpp;
      const int rows = strip > 0 ? std::max(1, static_cast<int>(strip / rb)) : th;
      for (int y = 0; y < th; y += rows) {
        const int n = std::min(rows, th - y);
        snfeed::Cmd c;
        c.t = snfeed::C_UP; c.id = page; c.a8 = a8; c.x = ox - 1; c.y = oy - 1 + y; c.w = tw; c.h = n;
        c.own18 = B->id18;
        B->sub18.push_back({page, c.x, c.y, tw, n});
        c.data = SkData::MakeUninitialized(rb * n);
        uint8_t *d = static_cast<uint8_t *>(c.data->writable_data());
        for (int j = 0; j < n; j++, d += rb) {
          const int yy = sy - 1 + y + j;
          if (yy < 0 || yy >= h) { std::memset(d, 0, rb); continue; }
          const int l = X0 - (sx - 1), r = X1 - (sx - 1);
          if (l) std::memset(d, 0, static_cast<size_t>(l) * bpp);
          std::memcpy(d + static_cast<size_t>(l) * bpp, px.data() + yy * rowB + static_cast<size_t>(X0) * bpp, static_cast<size_t>(r - l) * bpp);
          if (r < tw) std::memset(d + static_cast<size_t>(r) * bpp, 0, static_cast<size_t>(tw - r) * bpp);
        }
        bytes += static_cast<double>(rb) * n;
        cmds.push_back(std::move(c));
      }
    }
    double cover = 0, overlap = 0;
    if (np > 1) {
      snmesh::splitMesh(mesh, w, h, pcs, gone, *B);
      if (chk) snmesh::splitCheck(mesh, w, h, pcs, gone, cover, overlap);
      if (!fina.empty()) {
        // (los pedazos son los mismos; lo de uno sin nada en la malla de siempre es transparente)
        auto cut = snmesh::cutMesh(fina, w, h, pcs);
        for (const auto &P : B->pcs) {
          B->finaP.push_back(static_cast<uint32_t>(B->polysF.size()));
          const double cx = (P.u0 + P.u1) / 2.0 * w, cy = (P.v0 + P.v1) / 2.0 * h;
          for (int z = 0; z < np; z++) {
            const double *p = pcs.data() + z * 7;
            if (cx < p[3] || cx >= p[3] + p[5] || cy < p[4] || cy >= p[4] + p[6]) continue;
            for (auto &C : cut[static_cast<size_t>(z)]) {
              const uint32_t n = static_cast<uint32_t>(C.p.size() / 2);
              snmesh::Fina18::arranca(C.p);
              B->polysF.push_back({static_cast<uint32_t>(B->uvF.size() / 2), n});
              for (uint32_t i = 0; i < n; i++) { B->uvF.push_back(static_cast<float>(C.p[2 * i] / w)); B->uvF.push_back(static_cast<float>(C.p[2 * i + 1] / h)); }
            }
            break;
          }
        }
        B->finaP.push_back(static_cast<uint32_t>(B->polysF.size()));
      }
    }
    const double c3 = snmesh::threadCpuMs();
    bool dead = false;
    {
      std::lock_guard<std::mutex> g(E.qmu);
      dead = E.deadSlots.count(part) > 0;
      if (!dead) {
        for (auto &c : cmds) {
          E.queueBytes += c.data->size();
          E.queue.push_back(std::move(c));
        }
        E.boxes[part][kb] = B;
      }
    }
    R.dead = dead; R.bytes = bytes; R.cover = cover; R.overlap = overlap; R.read = c1 - c0; R.mesh = c2 - c1; R.cut = c3 - c2;
    return R;
  }
  // ---------- (decimocuarta prueba) la preparación en C++ (native/skia/SpikePrep.h; la usan prepcpp.js y arm3.js) ----------
  static std::string str(jsi::Runtime &rt, const jsi::Value &v) { return v.asString(rt).utf8(rt); }
  static jsi::Value bufOf(jsi::Runtime &rt, const void *p, size_t bytes) { return jsi::ArrayBuffer(rt, std::make_shared<snprep::Buf>(p, bytes)); }
  // prepInit(json, fuentes): las formas, las fuentes del catálogo y las proporciones, de @soulnet/model
  JSI_HOST_FUNCTION(prepInit) {
    auto &G = snprep::Global::get();
    const auto j = snprep::parse(str(runtime, arguments[0]));
    std::lock_guard<std::mutex> g(G.mu);
    auto pts = [](const snprep::J *o, std::map<std::string, snprep::Pts> &out) {
      if (o) for (auto &x : o->o) { snprep::Pts p; for (auto &q : x.second.a) p.push_back({q.a.at(0).n, q.a.at(1).n}); out[x.first] = std::move(p); }
    };
    // (una sola vez: después las leen los hilos de armado sin candado)
    if (G.poly.empty()) {
      pts(j.get("pts"), G.pts);
      if (auto o = j.get("shape")) for (auto &x : o->o) G.shape[x.first] = static_cast<int>(x.second.n);
      if (auto o = j.get("ratio")) for (auto &x : o->o) G.ratio[x.first] = x.second.n;
      if (auto o = j.get("fonts")) for (auto &x : o->a) G.fonts.push_back(x.s);
      pts(j.get("poly"), G.poly);
      G.system = JsiSkFontMgrFactory::getFontMgr(getContext());
      G.provider = JsiSkTypefaceFontProvider::fromValue(runtime, arguments[1]);
      G.fontGen.fetch_add(1);
    }
    return jsi::Value::undefined();
  }
  // prepAsset(id, svg, texto): una imagen (base64) o un SVG (ya decodificado)
  JSI_HOST_FUNCTION(prepAsset) {
    auto &G = snprep::Global::get();
    auto A = std::make_shared<snprep::Asset>();
    auto t = str(runtime, arguments[2]);
    if (arguments[1].getBool()) A->svg = std::move(t);
    else {
      size_t len = 0;
      if (Base64::Decode(t.c_str(), t.size(), nullptr, &len) == Base64::Error::kNone) {
        auto d = SkData::MakeUninitialized(len);
        if (Base64::Decode(t.c_str(), t.size(), d->writable_data(), &len) == Base64::Error::kNone) A->img = SkImages::DeferredFromEncodedData(d);
      }
    }
    std::lock_guard<std::mutex> g(G.mu);
    G.assets[static_cast<int>(arguments[0].asNumber())] = A;
    return jsi::Value::undefined();
  }
  // prepPost(id, json | null): un post que llega a la feed (o que se va)
  JSI_HOST_FUNCTION(prepPost) {
    auto &G = snprep::Global::get();
    const int id = static_cast<int>(arguments[0].asNumber());
    auto t = arguments[1].isString() ? std::make_shared<std::string>(str(runtime, arguments[1])) : nullptr;
    std::lock_guard<std::mutex> g(G.mu);
    if (t) G.posts[id] = std::move(t); else G.posts.erase(id);
    return jsi::Value::undefined();
  }
  // prepRun(id del post, clave, W, vw, vh, dpr, mosaicos A8, mosaicos RGBA, low, occl, merge): preparar, desde un hilo de armado.
  // Devuelve [ok, json, textos, elementos, programa, Fondo, plantillas, CPU, reloj, núcleo al empezar y al terminar,
  // reloj del motor al empezar y al terminar] o { error }
  JSI_HOST_FUNCTION(prepRun) {
    auto &G = snprep::Global::get();
    snhilos::cede((snfeed::Engine::get().cfg.x18 & (1u << 23)) != 0);
    const double t0 = snfeed::Engine::nowMs();
    const int id = static_cast<int>(arguments[0].asNumber()), key = static_cast<int>(arguments[1].asNumber());
    std::shared_ptr<std::string> json;
    {
      std::lock_guard<std::mutex> g(G.mu);
      auto it = G.posts.find(id);
      if (it != G.posts.end() && !G.dropped.count(key)) json = it->second;
      if (!json) { G.dropped.erase(key); return jsi::Value::null(); }
    }
    snprep::Args a;
    a.W = arguments[2].asNumber(); a.vw = arguments[3].asNumber(); a.vh = arguments[4].asNumber(); a.dpr = arguments[5].asNumber();
    a.totA8 = arguments[6].asNumber(); a.totRgba = arguments[7].asNumber(); a.low = arguments[8].getBool(); a.occl = arguments[9].getBool();
    a.merge = count > 10 && arguments[10].isBool() && arguments[10].getBool();
    snfeed::traceBegin("sn.preparar");
    std::shared_ptr<snprep::Prepped> P;
    std::string err;
    try { P = snprep::run(*json, a); } catch (const std::exception &e) { err = e.what(); }
    snfeed::traceEnd();
    if (!P) {
      jsi::Object o(runtime);
      o.setProperty(runtime, "error", jsi::String::createFromUtf8(runtime, err.empty() ? "?" : err));
      return o;
    }
    {
      std::lock_guard<std::mutex> g(G.mu);
      if (G.dropped.erase(key)) return jsi::Value::null();
      G.done[key] = P;
    }
    const auto &c = P->cost;
    const double v[] = {1, c.json, c.txt, c.el, c.prog, c.fondo, c.tpl, c.cpu, c.wall, static_cast<double>(c.c0), static_cast<double>(c.c1), t0, snfeed::Engine::nowMs()};
    jsi::Array out(runtime, 13);
    for (size_t k = 0; k < 13; k++) out.setValueAtIndex(runtime, k, v[k]);
    return out;
  }
  static std::shared_ptr<snprep::Prepped> prepped(double key) {
    auto &G = snprep::Global::get();
    std::lock_guard<std::mutex> g(G.mu);
    auto it = G.done.find(static_cast<int>(key));
    return it == G.done.end() ? nullptr : it->second;
  }
  // prepGet(clave): los tamaños de las cajas (9 números de 64 bits por caja: lx, ly, lw, lh, kx, ky, a8, blur, máscara) y las plantillas
  JSI_HOST_FUNCTION(prepGet) {
    auto P = prepped(arguments[0].asNumber());
    if (!P) return jsi::Value::null();
    std::vector<double> s;
    s.reserve(P->S.size() * 9);
    for (auto &x : P->S) for (double v : {x.lx, x.ly, x.lw, x.lh, x.kx, x.ky, x.a8 ? 1.0 : 0.0, x.blur ? 1.0 : 0.0, x.mask() ? 1.0 : 0.0}) s.push_back(v);
    jsi::Object o(runtime);
    o.setProperty(runtime, "n", static_cast<double>(P->S.size()));
    o.setProperty(runtime, "level", static_cast<double>(P->level));
    o.setProperty(runtime, "S", bufOf(runtime, s.data(), s.size() * 8));
    o.setProperty(runtime, "draft", bufOf(runtime, P->hasDraft.data(), P->hasDraft.size()));
    o.setProperty(runtime, "D", bufOf(runtime, P->tplD.v.data(), P->tplD.v.size() * 4));
    o.setProperty(runtime, "F", bufOf(runtime, P->tplF.v.data(), P->tplF.v.size() * 4));
    return o;
  }
  // prepDrop(clave): soltar lo preparado (si todavía no empezó o no terminó, no se guarda)
  JSI_HOST_FUNCTION(prepDrop) {
    auto &G = snprep::Global::get();
    const int key = static_cast<int>(arguments[0].asNumber());
    const bool pend = count > 1 && arguments[1].isBool() && arguments[1].getBool();
    std::shared_ptr<snprep::Prepped> old; // (se destruye fuera del candado)
    std::lock_guard<std::mutex> g(G.mu);
    auto it = G.done.find(key);
    if (it != G.done.end()) { old = std::move(it->second); G.done.erase(it); } else if (pend) G.dropped.insert(key);
    return jsi::Value::undefined();
  }
  // prepLot(clave, parte, tira, malla, chk, cajas, borrador): un lote para prepBatch; cajas: Float64Array con { k, w, h, a8, pedazos,
  // 7 números por pedazo }. Devuelve su número: a los hilos de armado viaja solo eso
  JSI_HOST_FUNCTION(prepLot) {
    auto &G = snprep::Global::get();
    auto L = std::make_shared<snprep::Lot>();
    L->P = prepped(arguments[0].asNumber());
    L->part = static_cast<int>(arguments[1].asNumber()); L->strip = static_cast<int>(arguments[2].asNumber());
    L->mesh = arguments[3].getBool(); L->chk = arguments[4].getBool();
    L->boxes = snfeed::readNumsD(runtime, arguments[5]);
    L->draft = count > 6 && arguments[6].isBool() && arguments[6].getBool();
    std::lock_guard<std::mutex> g(G.mu);
    G.lots[++G.nLot] = L;
    return jsi::Value(static_cast<double>(G.nLot));
  }
  // prepBatch(lote): dibuja sus cajas, desde un hilo de armado (lo mismo que rasterBatch de raster.js). [corte, trabajo, fin,
  // comienzo]; corte: 0, 1 si la parte se soltó o 2 si quedó en pausa
  JSI_HOST_FUNCTION(prepBatch) {
    auto &G = snprep::Global::get();
    auto &E = snfeed::Engine::get();
    const double w0 = snfeed::Engine::nowMs();
    std::shared_ptr<snprep::Lot> L;
    {
      std::lock_guard<std::mutex> g(G.mu);
      auto it = G.lots.find(static_cast<int>(arguments[0].asNumber()));
      if (it != G.lots.end()) L = it->second;
    }
    // (X_BORRADOR: el borrador, que es lo que se espera para no ver el post vacío, no cede el paso y va con las mallas de siempre)
    const bool apura = L && L->draft && (E.cfg.x18 & snfeed::Cfg::X18_BORRADOR);
    snhilos::cede((E.cfg.x18 & (1u << 23)) != 0 && !apura);
    int cut = L && L->P ? 0 : 1;
    if (L) for (size_t j = 0; j + 5 <= L->boxes.size() && !cut;) {
      {
        std::lock_guard<std::mutex> g(E.qmu);
        if (E.deadSlots.count(L->part)) cut = 1; else if (E.heldParts.count(L->part)) cut = 2;
      }
      if (cut) break;
      snfeed::traceBegin("sn.caja");
      const double *b = L->boxes.data() + j;
      const int k = static_cast<int>(b[0]), w = static_cast<int>(b[1]), h = static_cast<int>(b[2]), np = static_cast<int>(b[4]);
      j += 5 + static_cast<size_t>(np) * 7;
      const double c0 = snmesh::threadCpuMs(), r0 = snfeed::Engine::nowMs();
      auto surf = snprep::drawBox(*L->P, k, w, h);
      const double dc = snmesh::threadCpuMs() - c0, dr = snfeed::Engine::nowMs() - r0;
      const auto &S = L->P->S[k];
      const auto R = pcsOf(surf.get(), b[3] != 0, L->mesh, {}, S.core() && snmesh::g_core.load(), S.lx, S.ly, S.lw, S.lh, w, h, L->part, k, std::vector<double>(b + 5, b + 5 + np * 7), L->strip, L->chk, !apura);
      auto &o = L->out;
      o.insert(o.end(), {R.error ? 2.0 : R.dead ? 1.0 : 0.0, R.bytes, dc, dr, R.read, R.mesh, R.cut, R.cover, R.overlap, static_cast<double>(R.empty.size())});
      o.insert(o.end(), R.empty.begin(), R.empty.end());
      L->n++;
      if (R.dead) cut = 1;
      snfeed::traceEnd();
    }
    const double end = snfeed::Engine::nowMs();
    jsi::Array out(runtime, 4);
    const double v[] = {static_cast<double>(cut), end - w0, end, w0};
    for (size_t k = 0; k < 4; k++) out.setValueAtIndex(runtime, k, v[k]);
    return out;
  }
  // prepTake(lote): el resultado de cada caja dibujada (Float64: cuántas; por caja: estado, bytes, dibujo de CPU y de reloj,
  // leer, malla, cortar, cobertura, superposición, transparentes y cuáles)
  JSI_HOST_FUNCTION(prepTake) {
    auto &G = snprep::Global::get();
    std::shared_ptr<snprep::Lot> L;
    {
      std::lock_guard<std::mutex> g(G.mu);
      auto it = G.lots.find(static_cast<int>(arguments[0].asNumber()));
      if (it == G.lots.end()) return jsi::Value::null();
      L = std::move(it->second);
      G.lots.erase(it);
    }
    L->out.insert(L->out.begin(), static_cast<double>(L->n));
    return bufOf(runtime, L->out.data(), L->out.size() * 8);
  }
  // setProgKey(i, clave, gen, SPR, Q, B): publicar un post preparado en C++: su clave y dónde quedó cada caja
  JSI_HOST_FUNCTION(setProgKey) {
    auto &E = snfeed::Engine::get();
    auto Q = prepped(arguments[1].asNumber());
    if (!Q) return jsi::Value(false);
    auto P = std::make_shared<snfeed::Prog>(*Q->base);
    P->i = static_cast<int>(arguments[0].asNumber());
    P->gen = static_cast<int>(arguments[2].asNumber());
    P->SPR = snfeed::readNums(runtime, arguments[3]);
    const auto qs = snfeed::readNums(runtime, arguments[4]), bs = snfeed::readNums(runtime, arguments[5]);
    const size_t nb = P->SPR.size() / snfeed::SS;
    P->q.assign(nb, 0);
    P->BX.resize(nb);
    P->MS.resize(nb);
    for (size_t k = 0; k < nb; k++) {
      if (k < qs.size()) P->q[k] = static_cast<uint8_t>(qs[k]);
      if (k < bs.size() && bs[k] > 0 && (P->BX[k] = E.boxOf(static_cast<int>(bs[k]), static_cast<int>(k)))) P->MS[k] = P->BX[k]->mesh;
    }
    P->recountQ();
    if (E.cfg.porCola()) {
      snfeed::Cmd c;
      c.t = snfeed::C_PROG;
      c.prog = std::move(P);
      E.enqueue(std::move(c));
    } else {
      std::lock_guard<std::mutex> g(E.mu);
      E.install(std::move(P));
    }
    return jsi::Value(true);
  }
  // (verificación, check14.js) prepDump(clave): todo lo preparado, en JSON; prepCmp(clave, caja, superficie de JavaScript, w, h):
  // la misma caja dibujada en C++ contra la de JavaScript: [píxeles, los que difieren en más de 1 nivel, en más de 3, el máximo]
  JSI_HOST_FUNCTION(prepDump) {
    auto P = prepped(arguments[0].asNumber());
    if (!P) return jsi::Value::null();
    return jsi::String::createFromUtf8(runtime, snprep::dump(*P));
  }
  JSI_HOST_FUNCTION(prepCmp) {
    auto P = prepped(arguments[0].asNumber());
    const int k = static_cast<int>(arguments[1].asNumber()), w = static_cast<int>(arguments[3].asNumber()), h = static_cast<int>(arguments[4].asNumber());
    auto js = JsiSkSurface::objectFromValue(runtime, arguments[2]);
    auto cp = P ? snprep::drawBox(*P, k, w, h) : nullptr;
    if (!js || !cp) return jsi::Value::null();
    const size_t rb = static_cast<size_t>(w) * 4;
    std::vector<uint8_t> a(rb * h), b(rb * h);
    auto info = SkImageInfo::Make(w, h, kRGBA_8888_SkColorType, kPremul_SkAlphaType);
    if (!js->readPixels(info, a.data(), rb, 0, 0) || !cp->readPixels(info, b.data(), rb, 0, 0)) return jsi::Value::null();
    double n1 = 0, n3 = 0, mx = 0;
    for (size_t p = 0; p < a.size(); p += 4) {
      int d = 0;
      for (int c = 0; c < 4; c++) d = std::max(d, std::abs(static_cast<int>(a[p + c]) - static_cast<int>(b[p + c])));
      if (d > 1) n1++;
      if (d > 3) n3++;
      mx = std::max(mx, static_cast<double>(d));
    }
    jsi::Array out(runtime, 4);
    const double v[] = {static_cast<double>(w) * h, n1, n3, mx};
    for (size_t q = 0; q < 4; q++) out.setValueAtIndex(runtime, q, v[q]);
    return out;
  }
  // meshDirs([cos × 16, sin × 16]): las direcciones de las mallas, calculadas en JavaScript (ver snmesh::g_cs)
  JSI_HOST_FUNCTION(meshDirs) {
    auto a = arguments[0].asObject(runtime).asArray(runtime);
    if (a.size(runtime) != 32) return jsi::Value(false);
    for (int j = 0; j < 16; j++) {
      snmesh::g_cs[j] = a.getValueAtIndex(runtime, j).asNumber();
      snmesh::g_sn[j] = a.getValueAtIndex(runtime, 16 + j).asNumber();
    }
    snmesh::g_dirs.store(true, std::memory_order_release);
    // (decimosexta prueba) las 128 de la malla interior
    if (count > 1 && arguments[1].isObject()) {
      auto b = arguments[1].asObject(runtime).asArray(runtime);
      if (b.size(runtime) != 256) return jsi::Value(false);
      for (int j = 0; j < 128; j++) {
        snmesh::g_c128[j] = b.getValueAtIndex(runtime, j).asNumber();
        snmesh::g_s128[j] = b.getValueAtIndex(runtime, 128 + j).asNumber();
      }
      snmesh::g_d128.store(true, std::memory_order_release);
    }
    return jsi::Value(true);
  }
  // (decimosexta prueba) clockAt(s): desde el próximo cuadro las animaciones siguen desde esa hora (-2: la de siempre)
  JSI_HOST_FUNCTION(clockAt) {
    snfeed::Engine::get().clockTo.store(arguments[0].asNumber());
    return jsi::Value::undefined();
  }
  // coreStats(): cuántas cajas con centro opaco no pasaron la comprobación de la malla interior
  JSI_HOST_FUNCTION(coreStats) { return jsi::Value(snfeed::Engine::get().coreBad.load()); }
  // meshCmp(superficie, a8, w, h, lw, lh, dpr, umbral): lo que calcula C++ para una caja: [la malla de siempre, la reducida, y con
  // la malla interior y el rectángulo] (Float64) y sus píxeles, para repetirlo con mesh.js (check14.js)
  JSI_HOST_FUNCTION(meshCmp) {
    auto surf = JsiSkSurface::objectFromValue(runtime, arguments[0]);
    const bool a8 = arguments[1].getBool();
    const int w = static_cast<int>(arguments[2].asNumber()), h = static_cast<int>(arguments[3].asNumber()), bpp = a8 ? 1 : 4;
    const double sx = arguments[4].asNumber() * arguments[6].asNumber(), sy = arguments[5].asNumber() * arguments[6].asNumber();
    std::vector<uint8_t> px(static_cast<size_t>(w) * h * bpp);
    auto info = a8 ? SkImageInfo::MakeA8(w, h) : SkImageInfo::Make(w, h, kRGBA_8888_SkColorType, kPremul_SkAlphaType);
    if (!surf || !surf->readPixels(info, px.data(), static_cast<size_t>(w) * bpp, 0, 0)) return jsi::Value::null();
    jsi::Object o(runtime);
    std::vector<double> m, c;
    if (snmesh::meshOf(px.data(), w, h, bpp, false, m)) {
      o.setProperty(runtime, "m", bufOf(runtime, m.data(), m.size() * 8));
      for (double th : {250.0, 1000.0, 4000.0}) {
        auto r = m;
        snmesh::meshReduce(r, sx, sy, th);
        o.setProperty(runtime, th == 250 ? "r250" : th == 1000 ? "r1000" : "r4000", bufOf(runtime, r.data(), r.size() * 8));
      }
      o.setProperty(runtime, "bad", snmesh::coreOf(px.data(), w, h, bpp, sx, sy, snmesh::CORE_MIN, c));
      o.setProperty(runtime, "opaco", snmesh::coreHoles(px.data(), w, h, bpp, c));
      o.setProperty(runtime, "c", bufOf(runtime, c.data(), c.size() * 8));
      // (decimoctava prueba) la malla fina, y cuánto cuesta cada una
      std::vector<double> f;
      snmesh::Fina18 G;
      if (G.arma(px.data(), w, h, bpp, sx, sy, f)) o.setProperty(runtime, "f", bufOf(runtime, f.data(), f.size() * 8));
    }
    o.setProperty(runtime, "px", bufOf(runtime, px.data(), px.size()));
    return o;
  }
  // postLog(): las entradas de cada post en la pantalla durante la corrida (JSON; ver Engine::Visit)
  JSI_HOST_FUNCTION(postLog) {
    auto &E = snfeed::Engine::get();
    std::lock_guard<std::mutex> g(E.smu);
    std::string j = "[";
    char b[400];
    for (size_t k = 0; k < E.visits.size(); k++) {
      const auto &v = E.visits[k];
      std::snprintf(b, sizeof b, "%s{\"i\":%d,\"s\":%d,\"in\":%.1f,\"out\":%.1f,\"q\":%d,\"full\":%.1f,\"off\":%.1f,\"c\":%.1f,\"cq\":%d,\"cmax\":%d,\"coff\":%.1f,\"y\":%.0f,\"nd\":%.1f,\"td\":%.1f}",
                    k ? "," : "", v.i, v.start, v.tIn, v.tOut, v.inQ, v.tFull, v.offFullMs, v.tCenter, v.centerQ0, v.centerMaxQ, v.centerOffFullMs, v.y, v.noDraftMs, v.tDraft);
      j += b;
    }
    j += "]";
    return jsi::String::createFromUtf8(runtime, j);
  }
  JSI_HOST_FUNCTION(layerMiss) { return jsi::Value(snfeed::Engine::get().layerMiss.load()); }

  static jsi::Value toArray(jsi::Runtime &rt, const std::vector<float> &v) {
    jsi::Array a(rt, v.size());
    for (size_t k = 0; k < v.size(); k++) a.setValueAtIndex(rt, k, static_cast<double>(v[k]));
    return a;
  }

  static void definePrototype(jsi::Runtime &runtime, jsi::Object &prototype) {
    installHostMethod(runtime, prototype, "setLayout", &JsiSpikeFeed::setLayout);
    installHostMethod(runtime, prototype, "reset", &JsiSpikeFeed::reset);
    installHostMethod(runtime, prototype, "setProg", &JsiSpikeFeed::setProg);
    installHostMethod(runtime, prototype, "unprog", &JsiSpikeFeed::unprog);
    installHostMethod(runtime, prototype, "spr", &JsiSpikeFeed::spr);
    installHostMethod(runtime, prototype, "dropPage", &JsiSpikeFeed::dropPage);
    installHostMethod(runtime, prototype, "upload", &JsiSpikeFeed::upload);
    installHostMethod(runtime, prototype, "has", &JsiSpikeFeed::has);
    installHostMethod(runtime, prototype, "setScroll", &JsiSpikeFeed::setScroll);
    installHostMethod(runtime, prototype, "markUI", &JsiSpikeFeed::markUI);
    installHostMethod(runtime, prototype, "saveText", &JsiSpikeFeed::saveText);
    installHostMethod(runtime, prototype, "rec", &JsiSpikeFeed::rec);
    installHostMethod(runtime, prototype, "pending", &JsiSpikeFeed::pending);
    installHostMethod(runtime, prototype, "stats", &JsiSpikeFeed::stats);
    installHostMethod(runtime, prototype, "snap", &JsiSpikeFeed::snap);
    installHostMethod(runtime, prototype, "snapResult", &JsiSpikeFeed::snapResult);
    installHostMethod(runtime, prototype, "cmpSnaps", &JsiSpikeFeed::cmpSnaps);
    installHostMethod(runtime, prototype, "dropSnaps", &JsiSpikeFeed::dropSnaps);
    installHostMethod(runtime, prototype, "testNodes", &JsiSpikeFeed::testNodes);
    installHostMethod(runtime, prototype, "testFondo", &JsiSpikeFeed::testFondo);
    installHostMethod(runtime, prototype, "framesDump", &JsiSpikeFeed::framesDump);
    installHostMethod(runtime, prototype, "building", &JsiSpikeFeed::building);
    installHostMethod(runtime, prototype, "morphing", &JsiSpikeFeed::morphing);
    installHostMethod(runtime, prototype, "now", &JsiSpikeFeed::now);
    installHostMethod(runtime, prototype, "empties", &JsiSpikeFeed::empties);
    installHostMethod(runtime, prototype, "ring", &JsiSpikeFeed::ring);
    installHostMethod(runtime, prototype, "slotDead", &JsiSpikeFeed::slotDead);
    installHostMethod(runtime, prototype, "cpuNow", &JsiSpikeFeed::cpuNow);
    installHostMethod(runtime, prototype, "coreNow", &JsiSpikeFeed::coreNow);
    installHostMethod(runtime, prototype, "finishBox", &JsiSpikeFeed::finishBox);
    installHostMethod(runtime, prototype, "meshDirs", &JsiSpikeFeed::meshDirs);
    installHostMethod(runtime, prototype, "clockAt", &JsiSpikeFeed::clockAt);
    installHostMethod(runtime, prototype, "coreStats", &JsiSpikeFeed::coreStats);
    installHostMethod(runtime, prototype, "meshCmp", &JsiSpikeFeed::meshCmp);
    installHostMethod(runtime, prototype, "postLog", &JsiSpikeFeed::postLog);
    installHostMethod(runtime, prototype, "layerMiss", &JsiSpikeFeed::layerMiss);
    installHostMethod(runtime, prototype, "finishPcs", &JsiSpikeFeed::finishPcs);
    installHostMethod(runtime, prototype, "partDead", &JsiSpikeFeed::partDead);
    installHostMethod(runtime, prototype, "prepInit", &JsiSpikeFeed::prepInit);
    installHostMethod(runtime, prototype, "prepAsset", &JsiSpikeFeed::prepAsset);
    installHostMethod(runtime, prototype, "prepPost", &JsiSpikeFeed::prepPost);
    installHostMethod(runtime, prototype, "prepRun", &JsiSpikeFeed::prepRun);
    installHostMethod(runtime, prototype, "prepGet", &JsiSpikeFeed::prepGet);
    installHostMethod(runtime, prototype, "prepDrop", &JsiSpikeFeed::prepDrop);
    installHostMethod(runtime, prototype, "prepLot", &JsiSpikeFeed::prepLot);
    installHostMethod(runtime, prototype, "prepBatch", &JsiSpikeFeed::prepBatch);
    installHostMethod(runtime, prototype, "prepTake", &JsiSpikeFeed::prepTake);
    installHostMethod(runtime, prototype, "setProgKey", &JsiSpikeFeed::setProgKey);
    installHostMethod(runtime, prototype, "prepDump", &JsiSpikeFeed::prepDump);
    installHostMethod(runtime, prototype, "prepCmp", &JsiSpikeFeed::prepCmp);
    installHostMethod(runtime, prototype, "partHold", &JsiSpikeFeed::partHold);
    installHostMethod(runtime, prototype, "partHeld", &JsiSpikeFeed::partHeld);
    installHostMethod(runtime, prototype, "fondoNow", &JsiSpikeFeed::fondoNow);
    installHostMethod(runtime, prototype, "scrollNow", &JsiSpikeFeed::scrollNow);
    installHostMethod(runtime, prototype, "pathRec", &JsiSpikeFeed::pathRec);
    installHostMethod(runtime, prototype, "pathSave", &JsiSpikeFeed::pathSave);
    installHostMethod(runtime, prototype, "pathPlay", &JsiSpikeFeed::pathPlay);
    installHostMethod(runtime, prototype, "pathOff", &JsiSpikeFeed::pathOff);
    installHostMethod(runtime, prototype, "opt17", &JsiSpikeFeed::opt17);
    installHostMethod(runtime, prototype, "bench18", &JsiSpikeFeed::bench18);
    installHostMethod(runtime, prototype, "bench18Result", &JsiSpikeFeed::bench18Result);
    installHostMethod(runtime, prototype, "opt18", &JsiSpikeFeed::opt18);
    installHostMethod(runtime, prototype, "pathY", &JsiSpikeFeed::pathY);
    installHostMethod(runtime, prototype, "goneLog", &JsiSpikeFeed::goneLog);
  }
};

} // namespace RNSkia
