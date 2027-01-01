// Lo que pasa del shader de vértices al de píxeles (IO es out en los de vértices e in en el de píxeles). Cada variante
// declara solo lo que usa: en el Adreno, armar cada triángulo cuesta según cuántos números lleva cada vértice, aunque el
// shader de píxeles no los lea (con 20 de más, la pasada principal tardaba un tercio más con un shader trivial).
//  CARD: la tarjeta;  MASK 1 o 3: una o hasta tres máscaras;  DYN: lo armado en la CPU (el desenfoque con fórmula).
#ifndef MASK
#define MASK 0
#endif
// (octava prueba, vfast: VFP, lo que alcanza con 16 bits va en mediump; las coordenadas de textura y las distancias en
// px a la tarjeta siguen en 32. VFE: en lugar de las distancias a los bordes de la caja de cada máscara, interpoladas
// (vE0 a vE2), el rect de la caja fijo y las restas en el shader de píxeles)
#ifdef VFP
#define MP mediump
#else
#define MP
#endif
// (decimotercera prueba, vf16) F16IO: el color y el tono pasan en 16 bits (con storageInputOutput16); sin él llegan en 32 y
// el shader de píxeles los convierte al entrar
#ifdef F16IO
#define VC4 vec4
// (el tono, siempre en 32: en 16 la imagen no cumplía en Toda extrema y Varios)
#define VC3 vec3
#else
#define VC4 MP vec4
#define VC3 MP vec3
#endif
layout(location = 0) IO VC4 vColor;
layout(location = 1) IO highp vec2 vUV;
layout(location = 2) flat IO uvec2 vInfo;  // x: fuente | flags | cuántas máscaras << 8;  y: capa de la textura
// el tono de las cajas a color. Sin HUEA ni HUEB: coseno y seno del ángulo, y el shader de píxeles arma la matriz.
// HUEA (vhue, primera forma): la matriz ya armada en el shader de vértices, por columnas. HUEB (vhue, segunda forma):
// nada; el shader de píxeles la lee del buffer HueM con el índice que va en vInfo.x (bits 12 en adelante).
#if defined(HUEA)
layout(location = 3) flat IO VC3 vH0;
layout(location = 15) flat IO VC3 vH1;
layout(location = 16) flat IO VC3 vH2;
#elif !defined(HUEB)
layout(location = 3) flat IO vec2 vHue;
#endif
#ifdef CARD
layout(location = 4) IO highp vec2 vCard;         // el punto en la tarjeta, desde su centro (px)
layout(location = 5) flat IO highp vec4 vCardR;   // sus radios (px)
layout(location = 6) flat IO highp vec2 vCardH;   // la mitad de su ancho y alto (px)
#endif
#if MASK >= 1
layout(location = 7) IO highp vec2 vM0;           // el punto en la página de la máscara (px)
#ifdef VFE
layout(location = 8) flat IO highp vec4 vR0;      // el rect de su caja en la página, agrandado 0,5 (px)
#else
layout(location = 8) IO MP vec4 vE0;              // la distancia a los bordes de su caja, más 0,5 (px)
#endif
layout(location = 9) flat IO uvec3 vMS;           // la capa de la página de cada máscara
#endif
#if MASK >= 3
layout(location = 10) IO highp vec4 vM12;
#ifdef VFE
layout(location = 11) flat IO highp vec4 vR1;
layout(location = 12) flat IO highp vec4 vR2;
#else
layout(location = 11) IO MP vec4 vE1;
layout(location = 12) IO MP vec4 vE2;
#endif
#endif
#ifdef DYN
layout(location = 13) IO vec4 vX;
layout(location = 14) flat IO vec4 vP;
#endif
// (novena prueba, vknock) KNOCK: una pieza de abajo de una capa reemplazada por la cobertura de lo de arriba. El punto
// en la página de la pieza de más arriba (xy) y de la del medio (zw), las distancias a los bordes de sus cajas, sus
// capas de la textura, de qué arreglo leen (bits 0-1 la de arriba, 2-3 la del medio: 1 un canal, 2 ASTC) y cuántas son
// (bits 4 en adelante), y sus opacidades y la de la capa
#ifdef KNOCK
layout(location = 17) IO highp vec4 vK;
layout(location = 18) IO MP vec4 vKE1;
layout(location = 19) IO MP vec4 vKE2;
layout(location = 20) flat IO uvec4 vKL;
layout(location = 21) flat IO vec4 vKA;
// el recorte de cada pieza de arriba que la de abajo no tiene (el contenedor del grupo, que recorta a lo de adentro
// pero no al cuerpo): el punto en su página (xy la de arriba, zw la del medio), las distancias a los bordes de su caja
// y su capa de la textura (NONE: no tiene)
layout(location = 22) IO highp vec4 vKM;
layout(location = 23) IO MP vec4 vKME1;
layout(location = 24) IO MP vec4 vKME2;
layout(location = 25) flat IO uvec2 vKML;
#endif
// (decimoctava prueba, RG) el canal que lee la caja de un canal y el de cada máscara
#ifdef RG
layout(location = 26) flat IO vec2 vSel;
#if MASK >= 1
layout(location = 27) flat IO vec2 vSelM0;
#endif
#if MASK >= 3
layout(location = 28) flat IO vec4 vSelM12;
#endif
#endif
