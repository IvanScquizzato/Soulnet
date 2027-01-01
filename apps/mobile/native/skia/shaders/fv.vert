#version 450
#extension GL_GOOGLE_include_directive : require
// (decimoctava prueba, X_VERT) los vértices ya terminados en el hilo de render (SpikeVk18V.h): solo se copian.
//  HUEX: con tono;  CARD y MASK, como en varyings.glsl;  DYN: la mezcla de dos pasos del Fondo
layout(location = 0) in vec4 inPU;  // el lugar en el destino (de -1 a 1) y en la textura
layout(location = 1) in vec4 inC;   // el color, premultiplicado
#ifdef CAPA
layout(location = 2) in uint inL;   // la capa de la textura (las páginas de las capas armadas antes)
#endif
#ifdef HUEX
layout(location = 3) in vec3 inH0;
layout(location = 4) in vec3 inH1;
layout(location = 5) in vec3 inH2;
#endif
#ifdef CARD
layout(location = 6) in vec2 inK;
layout(location = 7) in vec4 inKR;
layout(location = 8) in vec2 inKH;
#endif
#if MASK >= 1
layout(location = 9) in vec2 inM0;
layout(location = 10) in vec4 inE0;
#endif
#if MASK >= 3
layout(location = 11) in vec4 inM12;
layout(location = 12) in vec4 inE1;
layout(location = 13) in vec4 inE2;
#endif
#ifdef DYN
layout(location = 14) in vec2 inX;
layout(location = 15) in float inP;
#endif
#define IO out
#include "varyings.glsl"
void main() {
  gl_Position = vec4(inPU.xy, 0.5, 1.0);
  vUV = inPU.zw;
  vColor = inC;
#ifdef CAPA
  vInfo = uvec2(0u, inL);
#else
  vInfo = uvec2(0u);
#endif
#ifdef HUEX
  vH0 = inH0; vH1 = inH1; vH2 = inH2;
#else
  // (el driver exige que lleguen todos los números que declara el shader de píxeles)
  vH0 = vec3(1.0, 0.0, 0.0); vH1 = vec3(0.0, 1.0, 0.0); vH2 = vec3(0.0, 0.0, 1.0);
#endif
#ifdef CARD
  vCard = inK; vCardR = inKR; vCardH = inKH;
#endif
#if MASK >= 1
  vM0 = inM0; vE0 = inE0; vMS = uvec3(0u);
#endif
#if MASK >= 3
  vM12 = inM12; vE1 = inE1; vE2 = inE2;
#endif
#ifdef DYN
  vX = vec4(inX, 0.0, 0.0);
  vP = vec4(inP, 0.0, 0.0, 0.0);
#endif
}
