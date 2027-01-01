#version 450
layout(push_constant) uniform PC { ivec4 r; uint off; float lado; } pc;
layout(std430, set = 0, binding = 0) readonly buffer Sub { uint d[]; };
layout(location = 0) out vec4 o0;
void main() {
  uvec2 p = uvec2(gl_FragCoord.xy) - uvec2(pc.r.xy);
  uint i = pc.off + p.y * uint(pc.r.z) + p.x;
  o0 = vec4(float((d[i >> 2] >> ((i & 3u) * 8u)) & 255u) / 255.0);
}
