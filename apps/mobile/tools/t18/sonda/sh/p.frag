#version 450
layout(set = 0, binding = 6) uniform sampler2DArray a8Arr;
layout(set = 0, binding = 7) uniform sampler2DArray rgbaArr;
layout(set = 0, binding = 8) uniform sampler2D a8Big;
layout(set = 0, binding = 9) uniform sampler2D rgbaBig;
#if defined(COLS)
layout(location = 0) in vec4 vC;
#define CA vC.a
#elif defined(COLF)
layout(location = 0) flat in vec4 vC;
#define CA vC.a
#elif defined(A1S)
layout(location = 0) in float vC;
#define CA vC
#elif defined(A1F)
layout(location = 0) flat in float vC;
#define CA vC
#endif
#if defined(ARRS)
layout(location = 1) in vec3 vUV;
#define CO vUV
#elif !defined(SOLID)
layout(location = 1) in vec2 vUV;
#endif
#if defined(ARR)
layout(location = 2) flat in uvec2 vInfo;
#define CO vec3(vUV, float(vInfo.y))
#elif defined(ARRF)
layout(location = 2) flat in float vL;
#define CO vec3(vUV, vL)
#endif
layout(location = 0) out vec4 o0;
void main() {
#ifdef SOLID
  o0 = vC;
#elif defined(A8)
#ifdef D2
  o0 = vC * texture(a8Big, vUV).r;
#else
  o0 = vC * texture(a8Arr, CO).r;
#endif
#else
#ifdef D2
  vec4 t = texture(rgbaBig, vUV);
#else
  vec4 t = texture(rgbaArr, CO);
#endif
#ifdef CA
  o0 = t * CA;
#else
  o0 = t;
#endif
#endif
}
