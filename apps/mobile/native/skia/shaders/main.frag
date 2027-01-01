#version 450
#extension GL_GOOGLE_include_directive : require
// (decimotercera prueba, vf16) F16: la cobertura (lo que se lee de un canal, las máscaras y la tarjeta), con float16_t
// explícito. El color, el tono y las coordenadas siguen en 32: con ellos en 16 la imagen no cumplía la verificación
#ifdef F16
#extension GL_EXT_shader_explicit_arithmetic_types_float16 : require
#ifdef F16IO
#extension GL_EXT_shader_16bit_storage : require
#endif
#define H1 float16_t
#define H2 f16vec2
#define H3 f16vec3
#define H4 f16vec4
#define HM3 f16mat3
#else
#define H1 float
#define H2 vec2
#define H3 vec3
#define H4 vec4
#define HM3 mat3
#endif
// El shader de píxeles de todo el cuadro: leer la página (o la capa, el tramo a baja resolución, la página en vivo o los
// pasos del desenfoque), el tono de las cajas a color (punto 4), las máscaras de los recortes (3), la tarjeta (3) y el
// desenfoque de la transformación del Fondo con su fórmula (9). Variantes: OUT3 (las 3 salidas de la pasada con las
// capas en el mosaico) y COMP (la mezcla de una capa del mosaico, que lee la superficie auxiliar en la memoria del mosaico).
#include "common.glsl"

#ifdef VFP
precision mediump float;
#endif
// (vfast) las lecturas sin derivadas: las páginas no tienen niveles; las capas, en píxeles enteros y sin filtrar
#ifdef VFP
#define TEX(s, c) textureLod(s, c, 0.0)
#else
#define TEX(s, c) texture(s, c)
#endif
// (CNT con vocc: el conteo solo de lo que pasa la prueba de profundidad)
#ifdef CNT
layout(early_fragment_tests) in;
#endif

#define IO in
#include "varyings.glsl"
#ifdef T2D
#define TEXC(uv) TEX(rgbaArr, uv)
#else
#define TEXC(uv) TEX(rgbaArr, vec3(uv, float(vInfo.y)))
#endif

// Qué puede aparecer en lo que dibuja este pipeline (constante de especialización): bits 0-10, las fuentes (1 << S_*);
// 11, el tono; 12, la tarjeta; 13-15, una, dos o tres máscaras. Cada tramo de dibujo usa la variante con lo que tiene:
// en el Adreno, un shader con todo adentro reserva los registros del camino más caro para cada píxel, y pintar un color
// liso costaba seis veces lo que cuesta con un shader chico.
layout(constant_id = 0) const uint FEAT = 0xFFFFu;
// (CNT, la prueba rápida de la GPU: el número de esta variante en el buffer del conteo; la asigna la CPU)
layout(constant_id = 1) const uint SLOT = 0u;
// (octava prueba, vsmall) EXACT: lo de FEAT es exactamente lo que necesita cada caja del tramo (una sola fuente, el tono
// y la tarjeta en todas, la cantidad de máscaras justa): sin ramas sobre lo de cada caja
layout(constant_id = 2) const bool EXACT = false;
const uint FT_HUE = 2048u, FT_CARD = 4096u, FT_M1 = 8192u, FT_M2 = 16384u, FT_M3 = 32768u;
bool has(uint b) { return (FEAT & b) != 0u; }
bool hasS(uint s) { return (FEAT & (1u << s)) != 0u; }
// la fuente s, si este tramo la puede tener y es la de esta caja
bool isS(uint s, uint src) { return hasS(s) && (EXACT || src == s); }

layout(location = 0) out vec4 o0;
#ifdef OUT3
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
#endif
#ifdef COMP
layout(input_attachment_index = 0, set = 1, binding = 0) uniform subpassInput aux1;
layout(input_attachment_index = 1, set = 1, binding = 1) uniform subpassInput aux2;
#endif

#ifdef DYN
float erfA(float x) {
  float s = sign(x);
  x = abs(x);
  float t = 1.0 / (1.0 + 0.3275911 * x);
  float y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x);
  return s * y;
}
float Phi(float x) { return 0.5 + 0.5 * erfA(x * 0.70710678); }
#endif

#ifdef CARD
// la tarjeta: la distancia al rectángulo redondeado, con antialias de 1 px (cardEffect); todo en px
H1 cardCov() {
  highp vec4 rad = vCardR;
  highp vec2 h = vCardH;
  highp vec2 q = vCard;
  highp float r = q.x < 0.0 ? (q.y < 0.0 ? rad.x : rad.w) : (q.y < 0.0 ? rad.y : rad.z);
  r = min(r, min(h.x, h.y));
  highp vec2 d = abs(q) - h + r;
  highp float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
  return H1(clamp(0.5 - dist, 0.0, 1.0));
}
#endif
// (decimoctava prueba) lo que se lee de un canal: con RG, del canal que toca de la textura de a dos páginas; con T2D, de
// la textura 2D, en px
#ifdef RG
#ifdef T2D
#define A8PG(c, L) (TEX(a8Arr, c).rg)
#else
#define A8PG(c, L) (TEX(a8Arr, vec3((c) / 2048.0, float(L))).rg)
#endif
H1 maskCovS(highp vec2 c, vec4 e, uint L, vec2 sel) {
  H2 a = H2(clamp(e.xy, 0.0, 1.0) * clamp(e.zw, 0.0, 1.0));
  return H1(dot(A8PG(c, L), sel)) * a.x * a.y;
}
#define maskCov(c, e, L, sel) maskCovS(c, e, L, sel)
#else
#define maskCov(c, e, L, sel) maskCov0(c, e, L)
#endif
// la máscara del contenedor en su caja de la página, cortada en el borde de la caja (maskEffect)
#ifndef RG
H1 maskCov0(highp vec2 c, vec4 e, uint L) {
  if (L == NONE) return H1(0.0);
  H2 a = H2(clamp(e.xy, 0.0, 1.0) * clamp(e.zw, 0.0, 1.0));
#ifdef T2D
  return H1(TEX(a8Arr, c).r) * a.x * a.y;
#else
  return H1(TEX(a8Arr, vec3(c / 2048.0, float(L))).r) * a.x * a.y;
#endif
}
#endif
#ifdef VFE
// (VFE) las distancias a los bordes desde el rect de la caja
vec4 edges(highp vec2 c, highp vec4 r) { return vec4(c - r.xy, r.zw - c); }
#define E0 edges(vM0, vR0)
#define E1 edges(vM12.xy, vR1)
#define E2 edges(vM12.zw, vR2)
#else
#define E0 vE0
#define E1 vE1
#define E2 vE2
#endif
#ifdef DYN
// un rectángulo (0, 0, w, h) desenfocado con sigma: exacto
float blurRect(vec2 p, vec2 wh, float sg) {
  vec2 a = vec2(Phi(p.x / sg) - Phi((p.x - wh.x) / sg), Phi(p.y / sg) - Phi((p.y - wh.y) / sg));
  return a.x * a.y;
}
// un óvalo inscripto en (0, 0, w, h) desenfocado: integración numérica en y (12 muestras)
float blurEllipse(vec2 p, vec2 wh, float sg) {
  vec2 rr = wh * 0.5;
  vec2 q = p - rr;
  float t0 = max(-rr.y, q.y - 3.5 * sg);
  float t1 = min(rr.y, q.y + 3.5 * sg);
  if (t1 <= t0) return 0.0;
  const int N = 12;
  float dt = (t1 - t0) / float(N);
  float acc = 0.0;
  for (int i = 0; i < N; i++) {
    float t = t0 + (float(i) + 0.5) * dt;
    float u = t / rr.y;
    float hw = rr.x * sqrt(max(0.0, 1.0 - u * u));
    float g = exp(-0.5 * ((q.y - t) / sg) * ((q.y - t) / sg));
    acc += g * (Phi((q.x + hw) / sg) - Phi((q.x - hw) / sg));
  }
  return acc * dt / (sg * 2.5066283);
}
#endif

#ifdef KNOCK
// (vknock) la cobertura de una pieza de arriba en este píxel: su alfa en la página, fuera de su caja 0
float knockCov(highp vec2 c, vec4 e, uint L, uint f) {
  if (L == NONE) return 0.0;
  vec2 a = clamp(e.xy, 0.0, 1.0) * clamp(e.zw, 0.0, 1.0);
  vec3 p = vec3(c / 2048.0, float(L));
  float v = f == 1u ? TEX(a8Arr, p).r : f == 2u ? TEX(astcArr, p).a : TEX(rgbaArr, p).a;
  return v * a.x * a.y;
}
#endif

void main() {
#ifdef FLAT
  o0 = vColor;
  return;
#endif
#ifdef FLATV
  // (octava prueba, qué variante se lleva el tiempo) el shader plano de una variante, que lee todos sus números
  // interpolados (pc.extra.z es 0: no cambian el color, pero el compilador no los puede sacar)
  {
    vec4 acc = vec4(vUV, float(vInfo.x), float(vInfo.y));
#if defined(HUEA)
    acc.xyz += vH0 + vH1 + vH2;
#endif
#ifdef CARD
    acc += vec4(vCard, vCardH) + vCardR;
#endif
#if MASK >= 1
    acc += vec4(vM0, vec2(vMS.xy)) + E0;
#endif
#if MASK >= 3
    acc += vM12 + E1 + E2;
#endif
#ifdef DYN
    acc += vX + vP;
#endif
    o0 = vColor + acc * pc.extra.z;
    return;
  }
#endif
  uint src = vInfo.x & 15u;
  // (vf16: el color y su producto van en 32: en 16, el redondeo se sumaba capa sobre capa y la imagen no cumplía)
#define vC vColor
  vec4 c;
#ifdef CNT
  float a8v = -1.0;  // (novena prueba: lo que leyó del atlas de un canal)
#endif
  if (isS(S_SOLID, src)) {
    c = vC;
  } else if (isS(S_A8, src)) {
#ifdef CNT
    a8v = TEX(a8Arr, vec3(vUV, float(vInfo.y))).r;
    c = vC * a8v;
#elif defined(RG) && defined(T2D)
    c = vC * dot(TEX(a8Arr, vUV).rg, vSel);
#elif defined(RG)
    c = vC * dot(TEX(a8Arr, vec3(vUV, float(vInfo.y))).rg, vSel);
#elif defined(T2D)
    c = vC * TEX(a8Arr, vUV).r;
#else
    c = vC * float(H1(TEX(a8Arr, vec3(vUV, float(vInfo.y))).r));
#endif
  } else if (isS(S_RGBA, src) || isS(S_ASTC, src)) {
    vec4 t = !hasS(S_ASTC) || (!EXACT && src == S_RGBA) || (EXACT && hasS(S_RGBA)) ? (TEXC(vUV)) : (TEX(astcArr, vec3(vUV, float(vInfo.y))));
    if (has(FT_HUE) && (EXACT || (vInfo.x & V_HUE) != 0u) && t.a > 0.0) {
      // (vf16: esta cuenta sigue en 32; solo la pagan las cajas con tono)
      vec3 u = t.rgb / t.a;
#if defined(HUEA)
      u = clamp(mat3(vH0, vH1, vH2) * u, 0.0, 1.0);
#elif defined(HUEB)
      u = clamp(hueRows(vInfo.x >> 12, u), 0.0, 1.0);
#else
      u = clamp(hueMatCS(vHue.x, vHue.y) * u, 0.0, 1.0);
#endif
      t = vec4(u * t.a, t.a);
    }
    c = t * vC.a;
  } else if (isS(S_LAYER, src)) {
#ifdef VFP
    c = (texelFetch(layerArr, ivec3(ivec2(vUV * vec2(textureSize(layerArr, 0).xy)), int(vInfo.y)), 0)) * vC.a;
#else
    c = (texture(layerArr, vec3(vUV, float(vInfo.y)))) * vC.a;
#endif
  } else if (isS(S_LOW, src)) {
    c = (TEX(lowTex, vUV)) * vC.a;
  } else if (isS(S_LIVE, src)) {
    c = vC * float(H1(TEX(liveTex, vUV).r));
#ifdef DYN
  } else if (isS(S_MIX, src)) {
    c = vC * mix(TEX(stepsTex, vUV).r, TEX(stepsTex, vX.xy).r, vP.x);
  } else if (isS(S_ARECT, src)) {
    c = vC * float(H1(blurRect(vX.xy, vP.xy, vP.z)));
  } else if (isS(S_AELL, src)) {
    c = vC * float(H1(blurEllipse(vX.xy, vP.xy, vP.z)));
#endif
  } else {
#ifdef COMP
    c = (vInfo.y == 0u ? subpassLoad(aux1) : subpassLoad(aux2)) * vC.a;
#else
    c = vec4(0.0);
#endif
  }
  H1 cov = H1(1.0);
#ifdef CNT
  float covC = 1.0;
  bool calcC = false, calcM = false;
  const float srcA = c.a;
#endif
#ifdef CARD
  if (has(FT_CARD) && (EXACT || (vInfo.x & V_CARD) != 0u)) {
#ifdef CNT
    covC = cardCov();
    calcC = true;
    cov *= covC;
#else
    cov *= cardCov();
#endif
  }
#endif
#ifdef CNT
  float covM = 1.0;
#endif
#if MASK >= 1
  uint nm = (vInfo.x >> 8) & 3u;
#ifdef CNT
  if (has(FT_M1) && (EXACT || nm > 0u)) { covM *= maskCov(vM0, E0, vMS.x, vSelM0); calcM = true; }
#if MASK >= 3
  if (has(FT_M2) && (EXACT || nm > 1u)) covM *= maskCov(vM12.xy, E1, vMS.y, vSelM12.xy);
  if (has(FT_M3) && (EXACT || nm > 2u)) covM *= maskCov(vM12.zw, E2, vMS.z, vSelM12.zw);
#endif
  cov *= covM;
#else
  if (has(FT_M1) && (EXACT || nm > 0u)) cov *= maskCov(vM0, E0, vMS.x, vSelM0);
#if MASK >= 3
  if (has(FT_M2) && (EXACT || nm > 1u)) cov *= maskCov(vM12.xy, E1, vMS.y, vSelM12.xy);
  if (has(FT_M3) && (EXACT || nm > 2u)) cov *= maskCov(vM12.zw, E2, vMS.z, vSelM12.zw);
#endif
#endif
#endif
  c *= float(cov);
#ifdef KNOCK
  {
    // (vknock) con α la opacidad de la capa y t la cobertura de la de arriba (con la tarjeta y las máscaras de este
    // píxel, que son las mismas para todas las piezas): la de abajo de dos se pinta con α (1 - t) / (1 - α t); la de
    // abajo de tres, con b la cobertura de la del medio y f2 = α (1 - t) / (1 - α t) el factor de la del medio,
    // con α (1 - t) (1 - b) / ((1 - f2 b) (1 - α t)). El α ya viene en el color (como por vértice)
    uint nk = vKL.z >> 4u;
    float al = vKA.z;
    // (con el recorte de la de arriba que esta no tiene: el contenedor del grupo, que recorta a lo de adentro)
    float t = knockCov(vK.xy, vKE1, vKL.x, vKL.z & 3u) * vKA.x * cov * (vKML.x != NONE ? maskCov(vKM.xy, vKME1, vKML.x, 0) : 1.0);
    float den = 1.0 - al * t;
    float g2 = (1.0 - t) <= 1e-6 ? 0.0 : (1.0 - t) / max(den, 1e-6);
    float g = 1.0;
    if (nk == 1u) {
      g = g2;
    } else if (nk >= 2u) {
      float bb = knockCov(vK.zw, vKE2, vKL.y, (vKL.z >> 2u) & 3u) * vKA.y * cov * (vKML.y != NONE ? maskCov(vKM.zw, vKME2, vKML.y, 0) : 1.0);
      float n1 = (1.0 - t) * (1.0 - bb);
      float d1 = (1.0 - al * g2 * bb) * den;
      g = n1 <= 1e-6 ? 0.0 : n1 / max(d1, 1e-6);
    }
    c *= g;
  }
#endif
#ifdef CNT
  // el conteo: cada píxel suma 1 en su clase (bit 0, la tarjeta lo deja en 0 o casi; 1, las máscaras; 2, lo que sale es
  // transparente, por lo que sea; 3, se calculó la distancia a la tarjeta; 4, se aplicó el tono), en uno de 32 bins
  // (para que no esperen todos en la misma dirección)
  {
    const float Z = 0.5 / 255.0;
    uint cls = (covC < Z ? 1u : 0u) | (covM < Z ? 2u : 0u) | (c.a < Z ? 4u : 0u);
#ifdef CARD
    if (has(FT_CARD) && (vInfo.x & V_CARD) != 0u) cls |= 8u;
#endif
    if (has(FT_HUE) && (vInfo.x & V_HUE) != 0u && (src == S_RGBA || src == S_ASTC)) cls |= 16u;
    // (novena prueba) 5, la fuente ya era transparente (antes de la tarjeta y las máscaras: margen de la malla o celda
    // vacía de una capa); 6, se calculó la tarjeta y dio 1; 7, se calculó alguna máscara; 8, y dio 1; 9, se leyó el
    // atlas de un canal y dio 1 (alcanzaba con el color sólido); 10, la fuente es una capa
    const float U = 1.0 - Z;
    if (srcA < Z) cls |= 32u;
    if (calcC && covC >= U) cls |= 64u;
    if (calcM) cls |= 128u;
    if (calcM && covM >= U) cls |= 256u;
    if (a8v >= U) cls |= 512u;
    if (src == S_LAYER) cls |= 1024u;
    // (los pedazos de vcardc sin tarjeta y lo que se pinta en una celda de vlaymesh no tienen clase propia)
    uint bin = (uint(gl_FragCoord.x) + 7u * uint(gl_FragCoord.y)) & 7u;
    atomicAdd(cn[(min(SLOT, 63u) * 2048u + cls) * 8u + bin], 1u);
  }
#endif
  o0 = c;
#ifdef OUT3
  o1 = c;
  o2 = c;
#endif
}
