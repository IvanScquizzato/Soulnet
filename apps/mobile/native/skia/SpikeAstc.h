#pragma once
// Spike Soulnet, séptima prueba, punto 10 ("Texturas comprimidas"): un codificador ASTC 4 × 4 simple para las páginas a
// color. Cada bloque: una partición, colores RGBA directos (CEM 12) con los extremos en 8 bits (QUANT_256) y 16 pesos de
// 2 bits (QUANT_4), en la grilla de 4 × 4. Los extremos salen del eje de la caja de colores (del más oscuro al más
// claro, con el signo de la covarianza); cada peso, del más cercano de los 4 niveles (0, 21, 43 y 64 de 64).
// Con 2 bits por peso todo entra en bits sin trits ni quints: 11 (modo) + 2 + 4 + 64 (extremos) + 32 (pesos) = 113.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>

namespace snastc {

// modo del bloque: grilla de 4 × 4 (A = 2, B = 0, bits 3:2 = 00), rango de pesos R = 100 (0..3), sin precisión doble
constexpr uint32_t BLOCK_MODE = 0x42;
constexpr uint32_t CEM_RGBA = 12;

inline void putBits(uint8_t *b, int pos, int n, uint32_t v) {
  for (int i = 0; i < n; i++)
    if ((v >> i) & 1u) b[(pos + i) >> 3] |= static_cast<uint8_t>(1u << ((pos + i) & 7));
}

// px: 16 píxeles RGBA (premultiplicados, por filas); out: 16 bytes
inline void encodeBlock(const uint8_t *px, uint8_t *out) {
  std::memset(out, 0, 16);
  float mn[4] = {255, 255, 255, 255}, mx[4] = {0, 0, 0, 0}, mean[4] = {0, 0, 0, 0};
  for (int i = 0; i < 16; i++)
    for (int c = 0; c < 4; c++) {
      const float v = px[i * 4 + c];
      mn[c] = std::min(mn[c], v);
      mx[c] = std::max(mx[c], v);
      mean[c] += v / 16;
    }
  // el eje: la diagonal de la caja, con cada canal hacia donde crece junto con el de mayor rango
  int big = 0;
  for (int c = 1; c < 4; c++)
    if (mx[c] - mn[c] > mx[big] - mn[big]) big = c;
  float e0[4], e1[4];
  for (int c = 0; c < 4; c++) {
    float cov = 0;
    for (int i = 0; i < 16; i++) cov += (px[i * 4 + c] - mean[c]) * (px[i * 4 + big] - mean[big]);
    if (cov >= 0) { e0[c] = mn[c]; e1[c] = mx[c]; } else { e0[c] = mx[c]; e1[c] = mn[c]; }
  }
  // (los extremos en 8 bits)
  uint8_t q0[4], q1[4];
  for (int c = 0; c < 4; c++) {
    q0[c] = static_cast<uint8_t>(std::lround(e0[c]));
    q1[c] = static_cast<uint8_t>(std::lround(e1[c]));
  }
  // sin contracción del azul: la suma RGB del segundo tiene que ser mayor o igual (si no, se dan vuelta)
  bool flip = false;
  if (q1[0] + q1[1] + q1[2] < q0[0] + q0[1] + q0[2]) {
    for (int c = 0; c < 4; c++) std::swap(q0[c], q1[c]);
    flip = true;
  }
  (void)flip;
  // los pesos: el más cercano de los 4 niveles a la proyección en el eje
  static const float LV[4] = {0.f, 21.f / 64, 43.f / 64, 1.f};
  float d[4], dd = 0;
  for (int c = 0; c < 4; c++) {
    d[c] = static_cast<float>(q1[c]) - static_cast<float>(q0[c]);
    dd += d[c] * d[c];
  }
  uint32_t W = 0;
  for (int i = 0; i < 16; i++) {
    int w = 0;
    if (dd > 0) {
      float t = 0;
      for (int c = 0; c < 4; c++) t += (px[i * 4 + c] - q0[c]) * d[c];
      t /= dd;
      float best = 1e9f;
      for (int k = 0; k < 4; k++) {
        const float e = std::fabs(t - LV[k]);
        if (e < best) { best = e; w = k; }
      }
    }
    W |= static_cast<uint32_t>(w) << (2 * i);
  }
  putBits(out, 0, 11, BLOCK_MODE);
  putBits(out, 11, 2, 0);  // una partición
  putBits(out, 13, 4, CEM_RGBA);
  // los extremos: r0 r1 g0 g1 b0 b1 a0 a1
  int pos = 17;
  for (int c = 0; c < 4; c++) {
    putBits(out, pos, 8, q0[c]);
    putBits(out, pos + 8, 8, q1[c]);
    pos += 16;
  }
  // los pesos: desde el bit 127 hacia abajo, con los bits dados vuelta
  for (int i = 0; i < 32; i++)
    if ((W >> i) & 1u) out[(127 - i) >> 3] |= static_cast<uint8_t>(1u << ((127 - i) & 7));
}

// una región de bloques (bx0..bx1, by0..by1, en bloques) de una página RGBA de w px de ancho -> bloques seguidos
inline void encodeRegion(const uint8_t *page, int w, int bx0, int by0, int bx1, int by1, uint8_t *out) {
  uint8_t blk[64];
  for (int by = by0; by < by1; by++)
    for (int bx = bx0; bx < bx1; bx++) {
      for (int y = 0; y < 4; y++) std::memcpy(blk + y * 16, page + (static_cast<size_t>(by * 4 + y) * w + bx * 4) * 4, 16);
      encodeBlock(blk, out);
      out += 16;
    }
}

}  // namespace snastc
