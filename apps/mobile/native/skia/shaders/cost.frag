#version 450
// Octava prueba, el modelo de costo: un fragmento que hace una cosa por vez (constantes de especialización), para saber
// cuántos ms por millón de fragmentos cuesta cada una. Lee el arreglo de texturas a color del atlas (binding 7).
// (decimotercera prueba) F16: las mismas cuentas con float16_t explícito, con las constantes convertidas una sola vez
#ifdef F16
#extension GL_EXT_shader_explicit_arithmetic_types_float16 : require
#define H1 float16_t
#define H4 f16vec4
#else
#define H1 float
#define H4 vec4
#endif
#ifndef NV
#define NV 1
#endif
#ifdef VFP
precision mediump float;
#define MP mediump
#else
#define MP
#endif
#ifdef FLATV
#define Q flat
#else
#define Q
#endif
layout(set = 0, binding = 7) uniform sampler2DArray rgbaArr;
layout(push_constant) uniform PC {
  vec4 a;
  vec4 b;
} pc;
layout(location = 0) in highp vec2 vUV;
layout(location = 1) Q in MP vec4 vV[NV];
layout(location = 0) out vec4 o0;

layout(constant_id = 0) const int ALU = 0;    // largo de la cadena de multiplicaciones y sumas
layout(constant_id = 1) const int TEXN = 0;   // lecturas de textura, 0 a 3
layout(constant_id = 2) const int TEXL = 0;   // 0: de la misma capa; 1: de capas distintas
layout(constant_id = 3) const int SCAT = 0;   // 0: coordenadas parejas; 1: dispersas
layout(constant_id = 4) const int FUNC = 0;   // 0 texture, 1 textureLod, 2 texelFetch
layout(constant_id = 5) const int BR = 0;     // 0 sin rama; 1 una rama que toman todos igual; 2 una que no
layout(constant_id = 6) const int LIVE = 0;   // valores vivos de más (registros), 0 a 24
layout(constant_id = 7) const int USEV = 1;   // leer los números interpolados

void main() {
  H4 acc = H4(0.0);
#ifdef F16
  H1 ka = H1(pc.a.z), kb = H1(pc.a.w);
#else
#define ka pc.a.z
#define kb pc.a.w
#endif
  if (USEV != 0)
    for (int i = 0; i < NV; i++) acc += H4(vV[i]);
  for (int t = 0; t < TEXN; t++) {
    highp vec2 c = vUV;
    if (SCAT != 0) {
      // (dispersas: cada píxel lee lejos del de al lado)
      highp vec2 f = gl_FragCoord.xy;
      c = fract(vec2(f.x * 0.6180339 + f.y * 0.3819660, f.y * 0.7548776 + f.x * 0.5698402) + float(t) * 0.1234);
    } else {
      c = c * 0.5 + float(t) * 0.01;
    }
    float L = TEXL != 0 ? min(float(t), pc.b.y - 1.0) : 0.0;
    if (FUNC == 0) acc += H4(texture(rgbaArr, vec3(c, L)));
    else if (FUNC == 1) acc += H4(textureLod(rgbaArr, vec3(c, L), 0.0));
    else acc += H4(texelFetch(rgbaArr, ivec3(ivec2(c * 2047.0), int(L)), 0));
  }
  H1 lv[24];
  for (int i = 0; i < LIVE; i++) lv[i] = acc.x * H1(i + 1) + H1(vUV.y) * H1(i);
  H1 x = acc.x + acc.y + H1(vUV.x);
  for (int i = 0; i < ALU; i++) x = x * ka + kb;
  if (BR == 1) {
    if (pc.b.x > 0.5) {
      for (int i = 0; i < 8; i++) x = x * ka + kb;
    } else {
      for (int i = 0; i < 8; i++) x = x * kb + ka;
    }
  } else if (BR == 2) {
    if (fract(gl_FragCoord.x * 0.5) > 0.25) {
      for (int i = 0; i < 8; i++) x = x * ka + kb;
    } else {
      for (int i = 0; i < 8; i++) x = x * kb + ka;
    }
  }
  for (int i = 0; i < LIVE; i++) x += lv[i] * x;
  o0 = vec4(H4(x, acc.z, acc.w, H1(1.0)) * H1(0.001));
}
