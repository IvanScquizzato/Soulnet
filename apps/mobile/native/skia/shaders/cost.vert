#version 450
// Octava prueba, el modelo de costo ("Primero, medir el costo de un fragmento", docs/tecnologia.md): rectángulos de
// pantalla completa (6 vértices cada uno, desde gl_VertexIndex), con NV vec4 que pasan al shader de píxeles (FLATV:
// fijos; si no, interpolados). Variantes: NV (1, 2, 4 u 8 vec4: 4 a 32 números), FLATV y la precisión (VFP).
#ifndef NV
#define NV 1
#endif
#ifdef VFP
#define MP mediump
#else
#define MP
#endif
#ifdef FLATV
#define Q flat
#else
#define Q
#endif
layout(push_constant) uniform PC {
  vec4 a;  // x, y: el rect en NDC (de -a.xy a a.xy); z, w: las constantes de la cadena de ALU
  vec4 b;  // x: la rama uniforme; y: capas de la textura; z, w: -
} pc;
layout(location = 0) out highp vec2 vUV;
layout(location = 1) Q out MP vec4 vV[NV];
void main() {
  const vec2 c[6] = vec2[6](vec2(0, 0), vec2(1, 0), vec2(1, 1), vec2(0, 0), vec2(1, 1), vec2(0, 1));
  vec2 p = c[gl_VertexIndex % 6];
  vUV = p;
  for (int i = 0; i < NV; i++) vV[i] = vec4(p.x * float(i + 1), p.y * 0.5, p.x * p.y, 0.25 * float(i));
  gl_Position = vec4((p * 2.0 - 1.0) * pc.a.xy, 0.5, 1.0);
}
