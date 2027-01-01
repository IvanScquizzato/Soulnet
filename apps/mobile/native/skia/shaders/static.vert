#version 450
#extension GL_GOOGLE_include_directive : require
#ifdef F16IO
#extension GL_EXT_shader_explicit_arithmetic_types_float16 : require
#extension GL_EXT_shader_16bit_storage : require
#define TO4(x) (x)
#define TO3(x) (x)
#else
#define TO4(x) (x)
#define TO3(x) (x)
#endif
// Las cajas y los abanicos de los posts: los vértices se subieron una sola vez (relativos a su caja, con el número de su
// operación); acá se arman las esquinas con la matriz del nodo de este cuadro (punto 2), el color con tono y alfa (4),
// el lugar en la máscara de cada recorte (3) y en la tarjeta.
#include "common.glsl"

layout(location = 0) in vec2 inAB;
layout(location = 1) in uint inRef;
// (octava prueba) la cobertura del vértice en los pedazos armados en el hilo de render (vk 6 y 7): 1 adentro, 0 en el
// borde de afuera de los abanicos
layout(location = 2) in float inW;

#define IO out
#include "varyings.glsl"

// (duodécima prueba) dos pedazos vecinos pueden ir con variantes distintas (con y sin la tarjeta): el mismo punto tiene que
// caer en el mismo lugar
invariant gl_Position;

void kill() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vColor = TO4(vec4(0.0));
  vInfo = uvec2(0u);
#ifdef DBG
  if ((pc.mode & 16u) != 0u) dbg[gl_VertexIndex] = vec4(0.0, 0.0, 0.0, 1.0);
#endif
}

void main() {
  uint oi = inRef & 0x0FFFFFFFu;
  uint vk = inRef >> 28;
  // (octava prueba: vcardc y vlaymesh) 6 y 7: un punto ya en las coordenadas del post (sin el corrimiento), armado en el
  // hilo de render: el pedazo de una caja recortada por la tarjeta (7 con la tarjeta, 6 sin) o una celda de una capa.
  // El lugar en la textura se vuelve a calcular desde el punto, como vcardg.
  bool pt = vk >= 6u;
  uint b = oi * OPW;
  // (decimoquinta prueba, vritmo) una renovación de un post tiene sus propios nodos y su propio lugar en Posts: cuánto hay
  // que correr los números de la operación (0 en lo demás)
  uint dN = uint(int(pc.extra.x)), dP = uint(int(pc.extra.y));
  uint node = op[b] + dN;
  uint sp = op[b + 1u];
  uint fl = op[b + 2u];
  uint post = op[b + 3u] + dP;
  uint kind = fl & F_KIND;
  uint pb = post * PPW;
  float dyp = pp[pb];
  uint nb = node * NDW;
  // la opacidad de las capas por vértice que la contienen
  float amul = 1.0;
  for (uint k = 0u; k < 3u; k++) {
    uint ln = op[b + 9u + k];
    if (ln != NONE) amul *= nd[(ln + dN) * NDW + 17u];
  }
  vec2 pos;
  vec2 uv = vec2(0.0);
  uint src = S_SOLID;
  uint layer = 0u;
  float alpha;
  vec4 col;
#if defined(HUEA)
  vH0 = TO3(vec3(1.0, 0.0, 0.0));
  vH1 = TO3(vec3(0.0, 1.0, 0.0));
  vH2 = TO3(vec3(0.0, 0.0, 1.0));
#elif !defined(HUEB)
  vHue = vec2(1.0, 0.0);
#endif
  uint hueIdx = 0u;
  bool hue = false;
  bool inn = (fl & F_IN) != 0u;
  // (vcard: las 4 esquinas de la caja en lo del post, sin el corrimiento, para ver si cae entera dentro o fuera de la
  // tarjeta; los abanicos, con el borde que se desvanece)
  bool vc = (pc.mode & 64u) != 0u && (fl & F_CARD) != 0u && (pc.mode & 4u) == 0u;
  vec2 q0 = vec2(0.0), q1 = vec2(0.0), q2 = vec2(0.0), q3 = vec2(0.0);
  // (vcardg: lo que hace falta para volver a calcular el lugar en la textura de una esquina recortada; solo las cajas sin
  // malla, marcadas con 5, y las de las capas y los tramos, que son rectángulos)
  uint sS = 0u, mbS = 0u;
  vec2 P0 = vec2(0.0), P1 = vec2(1.0), T0 = vec2(0.0), T1 = vec2(0.0), TS = vec2(1.0);
  bool geoOK = false, clipped = false;
  if (kind <= 1u) {
    // una caja del atlas (con su malla: a, b son u, w dentro de la caja)
    uint s = sp * SPW;
    // (duodécima prueba, arm3) el vértice de un pedazo: w es el lugar en Sprs de su registro (página y corrimiento)
    bool pcd = inW > 1.5;
    uint pr = uint(inW + 0.5) * 4u;
    layer = pcd ? pmap[floatBitsToUint(spr[pr]) & 0xFFFFu] : sprLayer(s);
    if (layer == NONE) { kill(); return; }
    bool a8 = spr[s + 13u] != 0.0;
    uint mb = nb + (kind == 1u ? 6u : 0u);
    vec2 l = vec2(spr[s] + inAB.x * spr[s + 2u], spr[s + 1u] + inAB.y * spr[s + 3u]);
    pos = xf(mb, l);
    sS = s; mbS = mb;
    geoOK = vk == 5u;
    vec2 abT = inAB;
    if (pt) {
      pos = inAB;
      vec2 lp = xfInv(mb, inAB);
      abT = (lp - vec2(spr[s], spr[s + 1u])) / vec2(spr[s + 2u], spr[s + 3u]);
    }
    if (vc && !pt) {
      vec2 a = vec2(spr[s], spr[s + 1u]), e = a + vec2(spr[s + 2u], spr[s + 3u]);
      q0 = xf(mb, a); q1 = xf(mb, vec2(e.x, a.y)); q2 = xf(mb, e); q3 = xf(mb, vec2(a.x, e.y));
    }
    uv = (sprTex(s, abT) + (pcd ? vec2(spr[pr + 1u], spr[pr + 2u]) : vec2(0.0))) / 2048.0;
    alpha = pp[pb + 1u] * amul * ((fl & F_AW) != 0u ? pp[pb + 2u] : 1.0);
    alpha *= inn ? nd[nb + 13u] : nd[nb + 12u];
    float h = inn ? nd[nb + 16u] : nd[nb + 15u];
    if (alpha < 0.002) { kill(); return; }
    if (a8) {
      uint c = op[b + 4u];
      col = argbPremul(vec3(float((c >> 16) & 255u), float((c >> 8) & 255u), float(c & 255u)), h, alpha);
      src = S_A8;
    } else {
      col = argbPremul(vec3(255.0), 0.0, alpha);
      src = (layer & 0x80000000u) != 0u ? S_ASTC : S_RGBA;
      layer &= 0x7FFFFFFFu;
      float hm = jsmod(h, 360.0);
      if (h != 0.0 && hm != 0.0) {
#if defined(HUEB)
        hueIdx = node * 2u + (inn ? 1u : 0u);
#else
        float ar = radians(hm);
#if defined(HUEA)
        mat3 M = hueMatCS(cos(ar), sin(ar));
        vH0 = TO3(M[0]);
        vH1 = TO3(M[1]);
        vH2 = TO3(M[2]);
#else
        vHue = vec2(cos(ar), sin(ar));
#endif
#endif
        hue = true;
      }
    }
  } else if (kind == 2u) {
    // un abanico (figura sólida): centro, borde de adentro y de afuera con 1 px que se desvanece (buildFan)
    float a = nd[nb], bb = nd[nb + 1u], c = nd[nb + 2u], d = nd[nb + 3u];
    float sdet = sqrt(abs(a * d - bb * c));
    float fr = 1.0 / (pc.dpr * (sdet != 0.0 ? sdet : 1.0));
    float bw = uintBitsToFloat(op[b + 5u]), bh = uintBitsToFloat(op[b + 6u]);
    vec2 l = vec2(0.0);
    if (vk != 1u && !pt) {
      l = vec2((inAB.x - 0.5) * bw, (inAB.y - 0.5) * bh);
      float len = length(l);
      if (len == 0.0) len = 1.0;
      vec2 u = (l / len) * fr / 2.0;
      l = vk == 2u ? l - u : l + u;
    }
    pos = pt ? inAB : xf(nb, l);
    if (vc && !pt) {
      vec2 e = vec2(bw, bh) * 0.5 + fr;
      q0 = xf(nb, -e); q1 = xf(nb, vec2(e.x, -e.y)); q2 = xf(nb, e); q3 = xf(nb, vec2(-e.x, e.y));
    }
    alpha = pp[pb + 1u] * amul * ((fl & F_AW) != 0u ? pp[pb + 2u] : 1.0) * nd[nb + 12u];
    if (alpha < 0.002) { kill(); return; }
    uint cc = op[b + 4u];
    col = argbPremul(vec3(float((cc >> 16) & 255u), float((cc >> 8) & 255u), float(cc & 255u)), nd[nb + 15u], alpha);
    if (vk == 3u) col = vec4(0.0);
    if (pt) col *= inW;
  } else {
    // la caja de una capa (armada antes o en el mosaico) o de un tramo a baja resolución: su rect de este cuadro
    uint db = (uint(pp[pb + 19u]) + op[b + 8u]) * DYW;
    if (dy[db + 9u] == 0.0) { kill(); return; }
    vec2 p0 = vec2(dy[db], dy[db + 1u]), p1 = vec2(dy[db + 2u], dy[db + 3u]);
    vec2 abL = pt ? (inAB + vec2(0.0, dyp) - p0) / (p1 - p0) : inAB;
    pos = pt ? inAB + vec2(0.0, dyp) : mix(p0, p1, inAB);
    pos.y -= dyp;  // (se le vuelve a sumar abajo)
    if (vc && !pt) {
      vec2 d = vec2(0.0, dyp);
      q0 = p0 - d; q1 = vec2(p1.x, p0.y) - d; q2 = p1 - d; q3 = vec2(p0.x, p1.y) - d;
    }
    vec2 t0 = vec2(dy[db + 4u], dy[db + 5u]), t1 = vec2(dy[db + 6u], dy[db + 7u]);
    uv = mix(t0, t1, abL) / vec2(dy[db + 10u], dy[db + 11u]);
    P0 = p0; P1 = p1; T0 = t0; T1 = t1; TS = vec2(dy[db + 10u], dy[db + 11u]);
    geoOK = true;
    uint sel = uint(dy[db + 8u]);
    alpha = kind == 3u ? nd[nb + 14u] * amul : 1.0;
    if (alpha < 0.002) { kill(); return; }
    col = argbPremul(vec3(255.0), 0.0, alpha);
    // (vlhalf) una capa que se copia de lo pintado en el cuadro anterior: lo que cambió el desvanecido del post (si no, 1)
    if (kind == 3u) col *= dy[db + 9u];
    // (16 en adelante: una página de las capas armadas antes; 2: baja resolución; 3 a 15: el mosaico)
    src = sel >= 16u ? S_LAYER : sel == 2u ? S_LOW : S_AUX;
    layer = sel >= 16u ? sel - 16u : sel - 3u;
  }
  pos.y += dyp;
  // la tarjeta: en las coordenadas del post (post0 sin dy)
  uint skipC = pc.mode & 3u;
  bool card = (fl & F_CARD) != 0u && (pc.mode & 4u) == 0u && vk != 6u;
  vec2 q = pos - vec2(0.0, dyp);
  // (en px: el antialias de la tarjeta es de 1 px, como cardEffect)
  float ik = 1.0 / pp[pb + 3u];
#ifdef CARD
  {
    vec4 rect = vec4(pp[pb + 10u], pp[pb + 11u], pp[pb + 12u], pp[pb + 13u]) * ik;
    vec2 cc = vec2(pp[pb + 4u] * q.x + pp[pb + 6u] * q.y + pp[pb + 8u], pp[pb + 5u] * q.x + pp[pb + 7u] * q.y + pp[pb + 9u]) * ik;
    vec2 ctr = (rect.xy + rect.zw) * 0.5;
    vCard = cc - ctr;
    vCardH = (rect.zw - rect.xy) * 0.5;
    vCardR = vec4(pp[pb + 14u], pp[pb + 15u], pp[pb + 16u], pp[pb + 17u]) * ik;
    // vcard: si la caja cae entera dentro del rectángulo de la tarjeta achicado en su radio mayor (y en medio píxel), la
    // cobertura es 1 en todos sus píxeles y no se calcula; si cae entera fuera, del mismo lado y a más de medio píxel,
    // es 0 y la caja no se dibuja. (Todos los vértices de la caja hacen la misma cuenta: el resultado es el mismo.)
    if (card && vc && !pt) {
      mat2 A = mat2(pp[pb + 4u], pp[pb + 5u], pp[pb + 6u], pp[pb + 7u]);
      vec2 T = vec2(pp[pb + 8u], pp[pb + 9u]);
      vec2 k0 = (A * q0 + T) * ik - ctr, k1 = (A * q1 + T) * ik - ctr, k2 = (A * q2 + T) * ik - ctr, k3 = (A * q3 + T) * ik - ctr;
      vec2 mn = min(min(k0, k1), min(k2, k3)), mx = max(max(k0, k1), max(k2, k3));
      vec4 rr = vCardR;
      float t = max(max(max(rr.x, rr.y), max(rr.z, rr.w)), 0.5);
      if (all(greaterThanEqual(mn, -vCardH + t)) && all(lessThanEqual(mx, vCardH - t))) {
        card = false;
      } else if (mx.x < -vCardH.x - 0.5 || mn.x > vCardH.x + 0.5 || mx.y < -vCardH.y - 0.5 || mn.y > vCardH.y + 0.5) {
        kill();
        return;
      } else if ((pc.mode & 128u) != 0u && geoOK) {
        // vcardg: la caja cruza el borde; si es un rectángulo alineado con la tarjeta, se recorta como geometría contra
        // el rectángulo de la tarjeta agrandado medio píxel (lo que queda afuera tiene cobertura 0). Cada esquina va al
        // borde, y su lugar en la textura se vuelve a calcular desde ahí. Las esquinas redondeadas siguen con la distancia.
        vec2 e01 = k1 - k0, e03 = k3 - k0;
        const float EPS = 1e-4;
        bool aligned = (abs(e01.y) <= EPS * abs(e01.x) && abs(e03.x) <= EPS * abs(e03.y)) || (abs(e01.x) <= EPS * abs(e01.y) && abs(e03.y) <= EPS * abs(e03.x));
        if (aligned) {
          vec2 lo = max(mn, -vCardH - 0.5), hi = min(mx, vCardH + 0.5);
          vec2 kc = clamp(vCard, lo, hi);
          if (kc != vCard) {
            vec2 qn = inverse(A) * ((kc + ctr) / ik - T);
            q = qn;
            pos = qn + vec2(0.0, dyp);
            vCard = kc;
            clipped = true;
            if (kind <= 1u) {
              vec2 l = xfInv(mbS, qn);
              vec2 ab = (l - vec2(spr[sS], spr[sS + 1u])) / vec2(spr[sS + 2u], spr[sS + 3u]);
              uv = sprTex(sS, ab) / 2048.0;
            } else {
              vec2 ab = (pos - P0) / (P1 - P0);
              uv = mix(T0, T1, ab) / TS;
            }
          }
        }
      }
    }
  }
#else
  card = false;
#endif
  // los recortes con máscara: el punto en lo local del contenedor y de ahí a su caja en la página
  uint ncl = (fl >> 6) & 3u;
  uint nm = 0u;
#if MASK >= 1
  uvec3 ms = uvec3(NONE);
  vec2 mm[3] = vec2[3](vec2(0.0), vec2(0.0), vec2(0.0));
  vec4 me[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
  vec4 mr[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));
  for (uint k = skipC; k < ncl && nm < uint(MASK); k++) {
    uint cn = op[b + 12u + 2u * k];
    uint cs = op[b + 13u + 2u * k];
    uint s = cs * SPW;
    vec2 loc = xfInv((cn + dN) * NDW, q);
    vec2 ab = vec2((loc.x - spr[s]) / spr[s + 2u], (loc.y - spr[s + 1u]) / spr[s + 3u]);
    vec2 t0 = vec2(spr[s + 4u], spr[s + 5u]), t1 = vec2(spr[s + 6u], spr[s + 7u]), t3 = vec2(spr[s + 10u], spr[s + 11u]);
    mm[nm] = t0 + ab.x * (t1 - t0) + ab.y * (t3 - t0);
    vec4 r = sprRect(s);
    me[nm] = vec4(mm[nm] - r.xy + 0.5, r.zw - mm[nm] + 0.5);
    mr[nm] = vec4(r.xy - 0.5, r.zw + 0.5);
    ms[nm] = sprLayer(s);
    nm++;
  }
#ifdef RG
  vSelM0 = canal(ms[0]);
#if MASK >= 3
  vSelM12 = vec4(canal(ms[1]), canal(ms[2]));
#endif
#endif
#ifdef T2D
  for (uint k = 0u; k < uint(MASK); k++) if (ms[k] != NONE) mm[k] = (mm[k] + pagA8(ms[k])) * IA8;
#elif defined(RG)
  for (uint k = 0u; k < uint(MASK); k++) if (ms[k] != NONE) ms[k] >>= 1;
#endif
  vM0 = mm[0];
  vMS = ms;
#ifdef VFE
  vR0 = mr[0];
#else
  vE0 = me[0];
#endif
#if MASK >= 3
  vM12 = vec4(mm[1], mm[2]);
#ifdef VFE
  vR1 = mr[1];
  vR2 = mr[2];
#else
  vE1 = me[1];
  vE2 = me[2];
#endif
#endif
#endif
#ifdef KNOCK
  {
    // (vknock) cada pieza de arriba: el punto en lo local de su nodo y de ahí a su caja en la página (como las máscaras),
    // y su opacidad sin la de las capas (lo que tapa dentro del grupo)
    vec2 kuv[2] = vec2[2](vec2(0.0), vec2(0.0));
    vec4 ke[2] = vec4[2](vec4(-1.0), vec4(-1.0));
    uint kl[2] = uint[2](NONE, NONE);
    float ka[2] = float[2](0.0, 0.0);
    uint kfl = 0u, nk = 0u;
    vec2 kmu[2] = vec2[2](vec2(0.0), vec2(0.0));
    vec4 kme[2] = vec4[2](vec4(0.0), vec4(0.0));
    uint kml[2] = uint[2](NONE, NONE);
    for (uint j = 0u; j < 2u; j++) {
      uint u = op[b + 18u + j];
      if (u == NONE) continue;
      nk++;
      uint ub = u * OPW;
      uint unb = (op[ub] + dN) * NDW;
      uint us = op[ub + 1u] * SPW;
      uint ufl = op[ub + 2u];
      uint upb = (op[ub + 3u] + dP) * PPW;
      uint umb = unb + ((ufl & F_KIND) == 1u ? 6u : 0u);
      vec2 l = xfInv(umb, q);
      vec2 ab = (l - vec2(spr[us], spr[us + 1u])) / vec2(spr[us + 2u], spr[us + 3u]);
      vec2 t = sprTex(us, ab);
      vec4 r = sprRect(us);
      kuv[j] = t;
      ke[j] = vec4(t - r.xy + 0.5, r.zw - t + 0.5);
      uint L = sprLayer(us);
      bool ua8 = spr[us + 13u] != 0.0;
      uint f = ua8 ? 1u : (L != NONE && (L & 0x80000000u) != 0u) ? 2u : 0u;
      kl[j] = L == NONE ? NONE : (L & 0x7FFFFFFFu);
      kfl |= f << (2u * j);
      bool uin = (ufl & F_IN) != 0u;
      ka[j] = pp[upb + 1u] * ((ufl & F_AW) != 0u ? pp[upb + 2u] : 1.0) * (uin ? nd[unb + 13u] : nd[unb + 12u]);
      // su recorte que esta pieza no tiene (a lo sumo uno: lo controla buildGeo), como las máscaras
      uint uncl = (ufl >> 6) & 3u;
      for (uint k2 = 0u; k2 < uncl; k2++) {
        uint kcn = op[ub + 12u + 2u * k2], kcs = op[ub + 13u + 2u * k2];
        bool same = false;
        for (uint m = 0u; m < ncl; m++)
          if (op[b + 12u + 2u * m] == kcn && op[b + 13u + 2u * m] == kcs) same = true;
        if (same) continue;
        uint ks = kcs * SPW;
        vec2 kloc = xfInv((kcn + dN) * NDW, q);
        vec2 kab = vec2((kloc.x - spr[ks]) / spr[ks + 2u], (kloc.y - spr[ks + 1u]) / spr[ks + 3u]);
        vec2 k0 = vec2(spr[ks + 4u], spr[ks + 5u]), k1 = vec2(spr[ks + 6u], spr[ks + 7u]), k3 = vec2(spr[ks + 10u], spr[ks + 11u]);
        kmu[j] = k0 + kab.x * (k1 - k0) + kab.y * (k3 - k0);
        vec4 kr = sprRect(ks);
        kme[j] = vec4(kmu[j] - kr.xy + 0.5, kr.zw - kmu[j] + 0.5);
        kml[j] = sprLayer(ks);
        break;
      }
    }
    vKM = vec4(kmu[0], kmu[1]);
    vKME1 = kme[0];
    vKME2 = kme[1];
    vKML = uvec2(kml[0], kml[1]);
    vK = vec4(kuv[0], kuv[1]);
    vKE1 = ke[0];
    vKE2 = ke[1];
    vKL = uvec4(kl[0], kl[1], kfl | (nk << 4u), 0u);
    vKA = vec4(ka[0], ka[1], amul, 0.0);
  }
#endif
  vColor = TO4(col);
#ifdef RG
  vSel = src == S_A8 ? canal(layer) : vec2(1.0, 0.0);
#endif
#ifdef T2D
  if (src == S_A8) uv = (uv * 2048.0 + pagA8(layer)) * IA8;
  if (src == S_RGBA) uv = (uv * 2048.0 + pagRgba(layer)) * IRGBA;
#elif defined(RG)
  if (src == S_A8) layer >>= 1;
#endif
  vUV = uv;
  vInfo = uvec2(src | (hue ? V_HUE : 0u) | (card ? V_CARD : 0u) | (nm << 8) | (hueIdx << 12), layer);
  vec2 px = pos * pc.k + pc.off;
  float z = 0.5;
  if ((pc.mode & 8u) != 0u) z = float(op[b + 7u]) < pp[pb + 18u] ? 0.75 : 0.25;
  // (vocc) la profundidad es el lugar en el orden de pintado: lo que se pinta después, más cerca
  if ((pc.mode & 256u) != 0u) z = 1.0 - (pp[pb + 20u] + float(op[b + 7u]) + 1.0) * (1.0 / 4194304.0);
  gl_Position = vec4(px / pc.size * 2.0 - 1.0, z, 1.0);
#ifdef DBG
  // (solo la variante de la verificación: escribir desde el shader de vértices le quita al Adreno el dibujo por mosaicos)
  // (una esquina recortada por vcardg no se compara con la cuenta de la CPU: se marca como las que no se dibujan)
  if ((pc.mode & 16u) != 0u) dbg[gl_VertexIndex] = vec4(pos, alpha, clipped || pt ? 1.0 : 0.0);
#endif
}
