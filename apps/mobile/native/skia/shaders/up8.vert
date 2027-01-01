#version 450
// (decimoctava prueba) la subida a la textura de un canal de a dos páginas: un rectángulo que lee la zona de subida y escribe
// solo su canal (copiar un buffer a la textura escribiría los dos)
layout(push_constant) uniform PC { ivec4 r; uint off; float lado; } pc;  // x, y, ancho y alto (px); dónde empieza (bytes)
void main() {
  vec2 p = vec2(pc.r.xy) + vec2(float(gl_VertexIndex & 1), float(gl_VertexIndex >> 1)) * vec2(pc.r.zw);
  gl_Position = vec4(p / pc.lado * 2.0 - 1.0, 0.0, 1.0);
}
