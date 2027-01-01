#version 450
// Referencia para la frecuencia de la GPU: N cuentas encadenadas, sin texturas
layout(push_constant) uniform PC { vec4 a; vec4 b; } pc;
layout(location = 0) in vec4 vC;
layout(location = 0) out vec4 o0;
void main() { float x = vC.x; for (int i = 0; i < N; i++) x = x * pc.a.z + pc.a.w; o0 = vec4(x * 0.001); }
