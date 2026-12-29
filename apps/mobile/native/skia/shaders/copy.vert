#version 450
// (decimoquinta prueba, vritmo) la copia de la textura de un post a la pantalla: un rectángulo en píxeles
layout(push_constant) uniform U {
  vec4 r;   // en la pantalla (px): izquierda, arriba, derecha, abajo
  vec4 t;   // en la textura (fracción)
  vec4 lim; // sin salir de su lugar (medio texel adentro)
  vec4 m;   // tamaño de la pantalla (px), cuánto cambió el desvanecido, -
} u;
layout(location = 0) out highp vec2 vUV;
void main() {
  const vec2 q[6] = vec2[6](vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0));
  vec2 a = q[gl_VertexIndex];
  vUV = mix(u.t.xy, u.t.zw, a);
  gl_Position = vec4(mix(u.r.xy, u.r.zw, a) / u.m.xy * 2.0 - 1.0, 0.0, 1.0);
}
