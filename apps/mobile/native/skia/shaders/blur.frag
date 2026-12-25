#version 450
#extension GL_GOOGLE_include_directive : require
// El desenfoque en vivo del Fondo (punto 9 sin la fórmula, y los pasos ya desenfocados): gaussiano separable de sigma
// 2,5 px de la grilla (como softLive), en una dirección (pc.extra.xy) leyendo la textura auxiliar pc.extra.w.
#include "common.glsl"
layout(set = 0, binding = 14) uniform sampler2D tmpA;
layout(set = 0, binding = 15) uniform sampler2D tmpB;
layout(location = 1) in vec2 vUV;
layout(location = 0) out vec4 o0;
void main() {
  vec2 d = pc.extra.xy;
  // (sigma fija: los pesos quedan constantes al compilar)
  const float sg = 2.5;
  const int R = 8;
  float acc = 0.0, ws = 0.0;
  bool fromA = pc.extra.w < 0.5;
  for (int i = -R; i <= R; i++) {
    float w = exp(-0.5 * float(i * i) / (sg * sg));
    vec2 uv = vUV + d * float(i);
    float v = fromA ? texture(tmpA, uv).r : texture(tmpB, uv).r;
    acc += w * v;
    ws += w;
  }
  o0 = vec4(acc / ws);
}
