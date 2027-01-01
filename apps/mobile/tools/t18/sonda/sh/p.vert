#version 450
// Los vértices de la sonda: cajas armadas en la CPU. Cada variante declara solo lo que pasa al de píxeles.
layout(location = 0) in vec2 inP;
layout(location = 1) in vec2 inUV;
layout(location = 2) in vec4 inC;
layout(location = 3) in vec4 inA;  // x: página de un canal; y: página de color
layout(location = 4) in vec4 inB;  // las coordenadas en las 2D: xy un canal, zw color
#if defined(COLS)
layout(location = 0) out vec4 vC;
#elif defined(COLF)
layout(location = 0) flat out vec4 vC;
#elif defined(A1S)
layout(location = 0) out float vC;
#elif defined(A1F)
layout(location = 0) flat out float vC;
#endif
#if defined(ARRS)
layout(location = 1) out vec3 vUV;
#elif !defined(SOLID)
layout(location = 1) out vec2 vUV;
#endif
#if defined(ARR)
layout(location = 2) flat out uvec2 vInfo;
#elif defined(ARRF)
layout(location = 2) flat out float vL;
#endif
void main() {
  gl_Position = vec4(inP, 0.5, 1.0);
#if defined(COLS) || defined(COLF)
  vC = inC;
#elif defined(A1S) || defined(A1F)
  vC = inC.a;
#endif
#ifdef A8
#define PG inA.x
#define U2 inB.xy
#else
#define PG inA.y
#define U2 inB.zw
#endif
#if defined(ARRS)
  vUV = vec3(inUV, PG);
#elif defined(D2)
  vUV = U2;
#elif !defined(SOLID)
  vUV = inUV;
#endif
#if defined(ARR)
  vInfo = uvec2(1u, uint(PG));
#elif defined(ARRF)
  vL = PG;
#endif
}
