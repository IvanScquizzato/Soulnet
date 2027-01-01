#version 450
// (decimoctava prueba, X_VERT) los vértices ya terminados en el hilo de render (SpikeVk18V.h): solo se copian, y al shader
// de píxeles le llega nada más que lo que usa.
//  SRC: 0 color liso, 1 un canal, 2 a color, 3 una capa, 4 a baja resolución, 5 en vivo, 8 la mezcla de dos pasos
//  TONO: la matriz del tono, ya por la opacidad;  CARD: la tarjeta;  MASK: cuántas máscaras (0 a 3)
layout(location = 0) in vec4 inPU;  // el lugar en el destino (de -1 a 1) y en la textura
layout(location = 1) in vec4 inC;   // el color, premultiplicado
#ifdef GEM
layout(location = 2) in float inS;  // (X_SOLAPE) la opacidad y la tarjeta de la capa
layout(location = 14) out float vS;
#endif
#if SRC != 0
layout(location = 0) out highp vec2 vUV;
#endif
#if SRC == 0 || SRC == 1 || SRC == 5 || SRC == 8
layout(location = 1) out vec4 vC;
#else
layout(location = 1) out float vA;
#endif
#ifdef TONO
layout(location = 3) in vec3 inH0;
layout(location = 4) in vec3 inH1;
layout(location = 5) in vec3 inH2;
layout(location = 2) flat out vec3 vH0;
layout(location = 3) flat out vec3 vH1;
layout(location = 4) flat out vec3 vH2;
#endif
#ifdef CARD
layout(location = 6) in vec2 inK;
layout(location = 7) in vec4 inKR;
layout(location = 8) in vec2 inKH;
layout(location = 5) out highp vec2 vK;
layout(location = 6) flat out highp vec4 vKR;
layout(location = 7) flat out highp vec2 vKH;
#endif
#if MASK >= 1
layout(location = 9) in vec2 inM0;
layout(location = 10) in vec4 inE0;
layout(location = 8) out highp vec2 vM0;
layout(location = 9) out vec4 vE0;
#endif
#if MASK >= 2
layout(location = 11) in vec4 inM12;
layout(location = 12) in vec4 inE1;
layout(location = 10) out highp vec2 vM1;
layout(location = 11) out vec4 vE1;
#endif
#if MASK >= 3
layout(location = 13) in vec4 inE2;
layout(location = 12) out highp vec2 vM2;
layout(location = 13) out vec4 vE2;
#endif
#if SRC == 8
layout(location = 14) in vec2 inX;
layout(location = 15) in float inP;
layout(location = 14) out highp vec2 vX;
layout(location = 15) flat out float vP;
#endif
void main() {
  gl_Position = vec4(inPU.xy, 0.5, 1.0);
#ifdef GEM
  vS = inS;
#endif
#if SRC != 0
#ifdef FIJO
  vUV = inPU.zw * 0.0 + 0.5;  // (para medir: siempre el mismo texel, sin traer nada de la memoria)
#else
  vUV = inPU.zw;
#endif
#endif
#if SRC == 0 || SRC == 1 || SRC == 5 || SRC == 8
  vC = inC;
#elif SRC == 3
  vA = inC.a * 2.0;  // (la copia de una capa puede aclarar lo pintado hace un cuadro: SpikeVk18V.h escribe la mitad)
#else
  vA = inC.a;
#endif
#ifdef TONO
  vH0 = inH0; vH1 = inH1; vH2 = inH2;
#endif
#ifdef CARD
  vK = inK; vKR = inKR; vKH = inKH;
#endif
#if MASK >= 1
  vM0 = inM0; vE0 = inE0;
#endif
#if MASK >= 2
  vM1 = inM12.xy; vE1 = inE1;
#endif
#if MASK >= 3
  vM2 = inM12.zw; vE2 = inE2;
#endif
#if SRC == 8
  vX = inX; vP = inP;
#endif
}
