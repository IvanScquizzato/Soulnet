#version 450
#extension GL_GOOGLE_include_directive : require
#ifdef F16IO
#extension GL_EXT_shader_explicit_arithmetic_types_float16 : require
#extension GL_EXT_shader_16bit_storage : require
#define TO4(x) (x)
#define TO3(x) (x)
#else
#define TO4(x) (x)
#define TO3(x) (x)
#endif
// Lo que se arma en la CPU en cada cuadro (el Fondo y sus transformaciones, la oclusión y los pasos del desenfoque).
#include "common.glsl"

layout(location = 0) in vec2 inPos;    // dp de la pantalla (o px del destino, con mode bit 5)
layout(location = 1) in vec2 inUV;     // normalizada
layout(location = 2) in vec4 inColor;  // premultiplicado
layout(location = 3) in uvec4 inInfo;  // fuente | flags, capa, z (0: atrás, 1: adelante), -
layout(location = 4) in vec4 inX;
layout(location = 5) in vec4 inP;
layout(location = 6) in float inHue;

#define IO out
#include "varyings.glsl"

void main() {
  vColor = TO4(inColor);
  vUV = inUV;
  uint src = inInfo.x & 15u;
  bool hue = false;
  // (HUEA, vhue: la matriz armada acá. El Fondo no tiene nodos en el buffer: con las dos formas de vhue usa esta)
#if defined(HUEA)
  vH0 = TO3(vec3(1.0, 0.0, 0.0));
  vH1 = TO3(vec3(0.0, 1.0, 0.0));
  vH2 = TO3(vec3(0.0, 0.0, 1.0));
#else
  vHue = vec2(1.0, 0.0);
#endif
  float hm = jsmod(inHue, 360.0);
  if (inHue != 0.0 && hm != 0.0 && (src == S_RGBA || src == S_ASTC)) {
    float ar = radians(hm);
#if defined(HUEA)
    mat3 M = hueMatCS(cos(ar), sin(ar));
    vH0 = TO3(M[0]);
    vH1 = TO3(M[1]);
    vH2 = TO3(M[2]);
#else
    vHue = vec2(cos(ar), sin(ar));
#endif
    hue = true;
  }
  vInfo = uvec2(src | (hue ? V_HUE : 0u), inInfo.y);
#ifdef RG
  vSel = src == S_A8 ? canal(inInfo.y) : vec2(1.0, 0.0);
#endif
#ifdef T2D
  if (src == S_A8) vUV = (inUV * 2048.0 + pagA8(inInfo.y)) * IA8;
  if (src == S_RGBA) vUV = (inUV * 2048.0 + pagRgba(inInfo.y)) * IRGBA;
#elif defined(RG)
  if (src == S_A8) vInfo.y = inInfo.y >> 1;
#endif
  vX = inX;
  vP = inP;
  vec2 px = (pc.mode & 32u) != 0u ? inPos : inPos * pc.k + pc.off;
  float z = 0.5;
  if ((pc.mode & 8u) != 0u) z = inInfo.z == 2u ? 0.5 : inInfo.z == 1u ? 0.25 : 0.75;
  // (vocc) el lugar en el orden de pintado (w: el orden + 1; 0, atrás de todo)
  if ((pc.mode & 256u) != 0u) z = 1.0 - float(inInfo.w) * (1.0 / 4194304.0);
  gl_Position = vec4(px / pc.size * 2.0 - 1.0, z, 1.0);
}
