#version 450
layout(set = 0, binding = 0) uniform mediump sampler2D src;
layout(push_constant) uniform U {
  vec4 r;
  vec4 t;
  vec4 lim;
  vec4 m;
} u;
layout(location = 0) in highp vec2 vUV;
layout(location = 0) out mediump vec4 o;
// (m.z: lo que cambió el desvanecido desde que se pintó. Si el post se aclara pasa de 1: los elementos encimados ya están
// casi opacos y sus colores no pueden pasar de su opacidad, o el post se ve quemado por un cuadro)
void main() {
  vec4 v = texture(src, clamp(vUV, u.lim.xy, u.lim.zw)) * u.m.z;
  o = v / max(1.0, v.a);
}
