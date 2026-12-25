#version 450
// (novena prueba, vdyn) cada píxel de la pantalla lee el cuadro chico con filtrado lineal. a.xy: el tamaño de la
// pantalla; a.zw: la parte usada de la textura (fracción); b.xy: el máximo de las coordenadas (medio texel antes del borde
// de la parte usada, para no leer lo que quedó afuera)
layout(set = 0, binding = 0) uniform sampler2D src;
layout(push_constant) uniform U {
  vec4 a;
  vec4 b;
} u;
layout(location = 0) out vec4 o;
void main() {
  vec2 uv = min(gl_FragCoord.xy / u.a.xy * u.a.zw, u.b.xy);
  o = texture(src, uv);
}
