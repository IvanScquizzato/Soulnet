// Spike Soulnet, séptima prueba: el renderer propio para el cuadro (docs/tecnologia.md, "Renderer propio para el cuadro").
// Lo común a los shaders: los buffers (estáticos, del programa de cada post, y por cuadro), las texturas y las cuentas.

// ---------- estáticos (se suben al instalar el programa del post) ----------
// una operación (caja, abanico o la caja de una capa o de un tramo a baja resolución): 20 números
//  0 nodo (índice absoluto en Nodes)  1 caja (índice absoluto en Sprs)  2 flags  3 post (índice en Posts)
//  4 rgb (8 bits cada uno)  5 bw  6 bh (float, abanicos)  7 orden dentro del post  8 caja por cuadro (Dyns, relativo al post)
//  9-11 los nodos de las capas por vértice que la contienen (o ~0)  12-17 recortes: (nodo, caja) × 3 (o ~0)
layout(std430, set = 0, binding = 0) readonly buffer Ops { uint op[]; };
// una caja del atlas: lx, ly, lw, lh, 4 esquinas en la página (px), página (id), a8, -, -
layout(std430, set = 0, binding = 1) readonly buffer Sprs { float spr[]; };
// página -> capa del arreglo de texturas (~0: no está)
layout(std430, set = 0, binding = 2) readonly buffer PageMap { uint pmap[]; };
// ---------- por cuadro ----------
// un nodo: M (6), K (6), alfa del cuerpo, de adentro y de la capa, tono del cuerpo y de adentro, opacidad por vértice, -, -
layout(std430, set = 0, binding = 3) readonly buffer Nodes { float nd[]; };
// un post: 0 dy, 1 foco, 2 aw, 3 aa de la tarjeta, 4-9 inversa de post0, 10-13 tarjeta (l, t, r, b), 14-17 radios,
// 18 orden de lo opaco (profundidad), 19 base de Dyns, 20 (vocc) el orden de pintado de su primera operación, 21-23 -
layout(std430, set = 0, binding = 4) readonly buffer Posts { float pp[]; };
// una caja por cuadro (capa armada antes, en el mosaico o tramo a baja resolución): rect en pantalla (dp), rect en la
// textura (px), textura (0-1 capas, 2 baja resolución, 3-4 auxiliares del mosaico), válida, ancho y alto de la textura
layout(std430, set = 0, binding = 5) readonly buffer Dyns { float dy[]; };

// (decimoctava prueba) RG: las páginas de un canal van de a dos en una textura de dos canales, que el driver guarda
// comprimida (la de uno, no). T2D: las páginas de cada clase, en una sola textura 2D: así la
// lectura se hace antes de que empiece el shader de píxeles
#ifdef T2D
layout(set = 0, binding = 6) uniform sampler2D a8Arr;
layout(set = 0, binding = 7) uniform sampler2D rgbaArr;
#else
layout(set = 0, binding = 6) uniform sampler2DArray a8Arr;
layout(set = 0, binding = 7) uniform sampler2DArray rgbaArr;
#endif
layout(set = 0, binding = 8) uniform sampler2DArray astcArr;
layout(set = 0, binding = 9) uniform sampler2DArray layerArr;
layout(set = 0, binding = 10) uniform sampler2D lowTex;
layout(set = 0, binding = 11) uniform sampler2D liveTex;
layout(set = 0, binding = 12) uniform sampler2D stepsTex;
#ifdef DBG
layout(std430, set = 0, binding = 13) writeonly buffer Dbg { vec4 dbg[]; };
#endif
// (prueba rápida de la GPU, vhue en su segunda forma: la matriz de tono de cada nodo armada en el hilo de render, por
// nodo y por cuerpo o adentro: 3 filas, nodo * 2 + adentro)
layout(std430, set = 0, binding = 16) readonly buffer HueM { vec4 hm[]; };
// (prueba rápida de la GPU, el conteo de píxeles: por variante (SLOT), 8 clases × 64 bins)
#ifdef CNT
layout(std430, set = 0, binding = 17) buffer Cnt { uint cn[]; };
#endif

layout(push_constant) uniform PC {
  vec2 k;     // dp -> px del destino
  vec2 off;   // corrimiento en px del destino
  vec2 size;  // tamaño del destino (px)
  float dpr;
  uint mode;  // bits 0-1: recortes de afuera que no se aplican; 2: sin la tarjeta; 3: profundidad; 4: depuración;
              // 5: px del destino (dyn); 6: vcard (la tarjeta solo donde hace falta); 8: vocc (la profundidad es
              // el orden de pintado)
  vec4 extra;
} pc;

const uint OPW = 20u;
const uint SPW = 16u;
const uint NDW = 20u;
const uint PPW = 24u;
const uint DYW = 12u;
const uint NONE = 0xFFFFFFFFu;

// flags de una operación
const uint F_KIND = 7u;      // 0 caja con M, 1 caja con K, 2 abanico, 3 caja de una capa, 4 caja de un tramo
const uint F_IN = 8u;        // alfa y tono de adentro
const uint F_AW = 16u;       // por el avance del Fondo (Alrededor)
const uint F_CARD = 32u;     // recortada por la tarjeta
const uint F_NCLIP = 64u;    // (2 bits) cuántos recortes con máscara
const uint F_A8 = 256u;

// fuentes (vInfo.x & 15)
const uint S_SOLID = 0u, S_A8 = 1u, S_RGBA = 2u, S_LAYER = 3u, S_LOW = 4u, S_LIVE = 5u, S_ASTC = 6u, S_AUX = 7u,
           S_MIX = 8u, S_ARECT = 9u, S_AELL = 10u;
const uint V_HUE = 16u, V_CARD = 32u;

mat3 hueMatCS(float c, float s) {
  // (filas, como hueMatrix de SpikeAnim.h)
  return mat3(0.213 + c * 0.787 - s * 0.213, 0.213 - c * 0.213 + s * 0.143, 0.213 - c * 0.213 - s * 0.787,
              0.715 - c * 0.715 - s * 0.715, 0.715 + c * 0.285 + s * 0.14, 0.715 - c * 0.715 + s * 0.715,
              0.072 - c * 0.072 + s * 0.928, 0.072 - c * 0.072 - s * 0.283, 0.072 + c * 0.928 + s * 0.072);
}
// (vhue, segunda forma) la matriz de un nodo leída del buffer: sus filas, aplicadas a u
vec3 hueRows(uint i, vec3 u) {
  uint b = i * 3u;
  return vec3(dot(hm[b].xyz, u), dot(hm[b + 1u].xyz, u), dot(hm[b + 2u].xyz, u));
}
mat3 hueMat(float deg) {
  float a = radians(deg);
  return hueMatCS(cos(a), sin(a));
}
float jsmod(float x, float m) { return x - m * floor(x / m); }
// argb de SpikeAnim.h: el color con tono (recortado y truncado) y el alfa a 8 bits, premultiplicado
vec4 argbPremul(vec3 rgb, float hue, float a) {
  float h = jsmod(hue, 360.0);
  if (hue != 0.0 && h != 0.0) rgb = floor(clamp(hueMat(h) * rgb, 0.0, 255.0));
  else rgb = floor(rgb);
  float A = a <= 0.0 ? 0.0 : a >= 1.0 ? 255.0 : floor(a * 255.0 + 0.5);
  return vec4(rgb / 255.0 * (A / 255.0), A / 255.0);
}
vec2 xf(uint b, vec2 p) { return vec2(nd[b] * p.x + nd[b + 2u] * p.y + nd[b + 4u], nd[b + 1u] * p.x + nd[b + 3u] * p.y + nd[b + 5u]); }
// la inversa de la matriz M del nodo aplicada a un punto
vec2 xfInv(uint b, vec2 q) {
  float a = nd[b], bb = nd[b + 1u], c = nd[b + 2u], d = nd[b + 3u], e = nd[b + 4u], f = nd[b + 5u];
  float det = a * d - bb * c;
  if (det == 0.0) det = 1e-9;
  vec2 r = q - vec2(e, f);
  return vec2(d * r.x - c * r.y, -bb * r.x + a * r.y) / det;
}
// lo local de una caja (lx, ly, lw, lh) -> la página (px): bilineal en sus 4 esquinas
vec2 sprTex(uint s, vec2 ab) {
  vec2 t0 = vec2(spr[s + 4u], spr[s + 5u]), t1 = vec2(spr[s + 6u], spr[s + 7u]);
  vec2 t2 = vec2(spr[s + 8u], spr[s + 9u]), t3 = vec2(spr[s + 10u], spr[s + 11u]);
  return mix(mix(t0, t1, ab.x), mix(t3, t2, ab.x), ab.y);
}
uint sprLayer(uint s) {
  uint pg = floatBitsToUint(spr[s + 12u]);
  return pmap[pg & 0xFFFFu];
}
vec4 sprRect(uint s) {
  vec4 r = vec4(spr[s + 4u], spr[s + 5u], spr[s + 4u], spr[s + 5u]);
  for (uint k = 1u; k < 4u; k++) {
    vec2 t = vec2(spr[s + 4u + 2u * k], spr[s + 5u + 2u * k]);
    r.xy = min(r.xy, t);
    r.zw = max(r.zw, t);
  }
  return r;
}
#ifdef T2D
// 1 / el tamaño de cada textura (8192 × 8192 y 6144 × 4096)
const vec2 IA8 = vec2(1.0 / 8192.0), IRGBA = vec2(1.0 / 6144.0, 1.0 / 4096.0);
// el lugar de una página en la textura 2D (px): las de un canal en 4 columnas (con RG, de a dos); las de color, en 3
#ifdef RG
vec2 pagA8(uint L) { uint q = L >> 1; return vec2(float(q & 3u), float(q >> 2)) * 2048.0; }
#else
vec2 pagA8(uint L) { return vec2(float(L & 3u), float(L >> 2)) * 2048.0; }
#endif
vec2 pagRgba(uint L) { return vec2(float(L % 3u), float(L / 3u)) * 2048.0; }
#endif
#ifdef RG
// qué canal: el de la página (la NONE, ninguno)
vec2 canal(uint L) { return L == NONE ? vec2(0.0) : (L & 1u) != 0u ? vec2(0.0, 1.0) : vec2(1.0, 0.0); }
#endif
