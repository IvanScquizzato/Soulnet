#version 450
// (decimoctava prueba, X_VERT) un programa mínimo por caso (las definiciones, en fp.vert). Las coordenadas de todas las
// texturas llegan derecho del interpolador, y las texturas están en los primeros lugares de la tabla: el Adreno las lee
// antes de que empiece el shader.
layout(set = 0, binding = 0) uniform sampler2D a8;
layout(set = 0, binding = 1) uniform sampler2D rgba;
layout(set = 0, binding = 2) uniform sampler2D capa;
layout(set = 0, binding = 3) uniform sampler2D baja;
layout(set = 0, binding = 4) uniform sampler2D vivo;
layout(set = 0, binding = 5) uniform sampler2D pasos;
#if SRC != 0
layout(location = 0) in highp vec2 vUV;
#endif
#if SRC == 0 || SRC == 1 || SRC == 5 || SRC == 8
layout(location = 1) in vec4 vC;
#else
layout(location = 1) in float vA;
#endif
#ifdef TONO
layout(location = 2) flat in vec3 vH0;
layout(location = 3) flat in vec3 vH1;
layout(location = 4) flat in vec3 vH2;
#endif
#ifdef CARD
layout(location = 5) in highp vec2 vK;
layout(location = 6) flat in highp vec4 vKR;
layout(location = 7) flat in highp vec2 vKH;
#endif
#if MASK >= 1
layout(location = 8) in highp vec2 vM0;
layout(location = 9) in vec4 vE0;
#endif
#if MASK >= 2
layout(location = 10) in highp vec2 vM1;
layout(location = 11) in vec4 vE1;
#endif
#if MASK >= 3
layout(location = 12) in highp vec2 vM2;
layout(location = 13) in vec4 vE2;
#endif
#if SRC == 8
layout(location = 14) in highp vec2 vX;
layout(location = 15) flat in float vP;
#endif
layout(location = 0) out vec4 o;
#ifdef GEM
// (X_SOLAPE) la parte de la primera figura de una capa que va directo: lo que la capa guardaría de ella, en 8 bits, y después la
// opacidad y los recortes de la capa. Así da lo mismo que pintarla en la capa y copiarla
layout(location = 14) in float vS;
#define DIRECTO(c) floor((c) * 255.0 + 0.5) * (vS * k / 255.0)
#endif
#ifdef CARD
float tarjeta() {
  float r = vK.x < 0.0 ? (vK.y < 0.0 ? vKR.x : vKR.w) : (vK.y < 0.0 ? vKR.y : vKR.z);
  r = min(r, min(vKH.x, vKH.y));
  vec2 d = abs(vK) - vKH + r;
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
  return clamp(0.5 - dist, 0.0, 1.0);
}
#endif
// la máscara, cortada en el borde de su caja. Las dos distancias de un eje suman el ancho de la caja más 1: nunca son menores
// que 1 las dos, así que clamp(a) * clamp(b) es clamp(min(a, b))
float masc(highp vec2 c, vec4 e) {
  vec2 a = clamp(min(e.xy, e.zw), 0.0, 1.0);
  return (texture(a8, c).r * a.x) * a.y;
}
void main() {
  float k = 1.0;
#ifdef CARD
  k *= tarjeta();
#endif
#if MASK >= 1
  k *= masc(vM0, vE0);
#endif
#if MASK >= 2
  k *= masc(vM1, vE1);
#endif
#if MASK >= 3
  k *= masc(vM2, vE2);
#endif
#if SRC == 0
#ifdef GEM
  o = DIRECTO(vC);
#else
  o = vC * k;
#endif
#elif SRC == 1
#ifdef GEM
  o = DIRECTO(vC * texture(a8, vUV).r);
#else
  o = vC * (texture(a8, vUV).r * k);
#endif
#elif SRC == 2
  vec4 t = texture(rgba, vUV);
#ifdef TONO
  // (la matriz es lineal: aplicada al color premultiplicado y recortada entre 0 y el alfa da lo mismo que dividir, aplicar,
  // recortar entre 0 y 1 y volver a multiplicar; y ya trae la opacidad)
  t.a *= vA;
  t.rgb = clamp(vH0 * t.r + vH1 * t.g + vH2 * t.b, 0.0, t.a);
#ifdef GEM
  o = DIRECTO(t);
#else
  o = t * k;
#endif
#elif defined(GEM)
  o = DIRECTO(t * vA);
#else
  o = t * (vA * k);
#endif
#elif SRC == 3
  o = texture(capa, vUV) * (vA * k);
#elif SRC == 4
  o = texture(baja, vUV) * (vA * k);
#elif SRC == 5
  o = vC * (texture(vivo, vUV).r * k);
#elif SRC == 8
  o = vC * (mix(texture(pasos, vUV).r, texture(pasos, vX).r, vP) * k);
#endif
#ifdef CUENTA
  // (solo para contar en la pasada principal: el verde suma 1 por cada píxel que se pinta; el azul, los que no pintan nada; el
  // rojo suma 1 y vuelve a 1 cuando lo tapa uno opaco: lo que se ve)
  {
    bool vacio = max(max(o.r, o.g), max(o.b, o.a)) < 0.5 / 255.0;
#if CUENTA == 1
    o = vec4(0.0, 1.0, vacio ? 1.0 : 0.0, 0.0) / 255.0;
#elif CUENTA == 3
    // (los vacíos según la fuente: un canal, capa y baja resolución)
    o = vec4(SRC == 1 && vacio ? 1.0 : 0.0, SRC == 3 && vacio ? 1.0 : 0.0, SRC == 4 && vacio ? 1.0 : 0.0, 0.0) / 255.0;
#elif CUENTA == 4
    // (y todos los de cada una)
    o = vec4(SRC == 1 ? 1.0 : 0.0, SRC == 3 ? 1.0 : 0.0, SRC == 4 ? 1.0 : 0.0, 0.0) / 255.0;
#elif CUENTA == 5
    // (qué programa pintó el último píxel opaco: fuente | máscaras << 4 | tarjeta << 6 | tono << 7)
    int id = SRC + MASK * 16;
#ifdef CARD
    id += 64;
#endif
#ifdef TONO
    id += 128;
#endif
    o = o.a > 254.5 / 255.0 ? vec4(float(id) / 255.0, 1.0 / 255.0, 0.0, 1.0) : vec4(0.0);
#else
    o = vec4(1.0 / 255.0, 0.0, 0.0, o.a > 254.5 / 255.0 ? 1.0 : 0.0);
#endif
  }
#endif
}
