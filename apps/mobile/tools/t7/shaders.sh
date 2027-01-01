#!/usr/bin/env bash
# Séptima prueba: compila los shaders del renderer propio (native/skia/shaders) a SPIR-V con el glslc del NDK y los deja
# en native/skia/SpikeVkShaders.h (arreglos de uint32_t). Correr después de tocar un shader.
set -euo pipefail
cd "$(dirname "$0")/../../native/skia/shaders"
GLSLC="${GLSLC:-/c/Android/sdk/ndk/27.1.12297006/shader-tools/windows-x86_64/glslc.exe}"
OUT=../SpikeVkShaders.h
TMP=$(mktemp -d)
build() { # nombre archivo etapa [defines...]
  local n=$1 f=$2 st=$3; shift 3
  # (de a 6 a la vez: son independientes; si alguno falla queda anotado y se corta al final)
  while [ "$(jobs -rp | wc -l)" -ge 6 ]; do wait -n || true; done
  { "$GLSLC" -O --target-env=vulkan1.1 -fshader-stage="$st" "$@" -o "$TMP/$n.spv" "$f" 2> "$TMP/$n.log" || echo "$n" >> "$TMP/fallos"; } &
}
# las variantes de los posts: con o sin la tarjeta (c) y sin, con una o con hasta tres máscaras (m), cada una solo con lo
# que pasa de vértices a píxeles que usa (shaders/varyings.glsl)
for c in 0 1; do
  for m in 0 1 3; do
    D="-DMASK=$m"
    [ "$c" = 1 ] && D="$D -DCARD"
    build static_c${c}m${m}_vert static.vert vert $D
    build staticdbg_c${c}m${m}_vert static.vert vert $D -DDBG
    build main_c${c}m${m}_frag main.frag frag $D
    build main3_c${c}m${m}_frag main.frag frag $D -DOUT3
    # (prueba rápida de la GPU) vhue: el tono armado en el shader de vértices (h1, HUEA) o leído del buffer de nodos
    # (h2, HUEB); y el conteo de píxeles por variante (mainc, CNT)
    for h in 1 2; do
      H=$([ "$h" = 1 ] && echo -DHUEA || echo -DHUEB)
      build static_h${h}_c${c}m${m}_vert static.vert vert $D $H
      build staticdbg_h${h}_c${c}m${m}_vert static.vert vert $D $H -DDBG
      build main_h${h}_c${c}m${m}_frag main.frag frag $D $H
    done
    build mainc_c${c}m${m}_frag main.frag frag $D -DCNT
    # (octava prueba) vfast: mediump y las lecturas sin derivadas (h1f); con las distancias a los bordes de las máscaras
    # en el shader de píxeles (h1e en el de vértices, h1fe en el de píxeles); el shader plano que lee los números
    # interpolados de la variante (flatv_h1)
    build static_h1e_c${c}m${m}_vert static.vert vert $D -DHUEA -DVFE
    build staticdbg_h1e_c${c}m${m}_vert static.vert vert $D -DHUEA -DVFE -DDBG
    build main_h1f_c${c}m${m}_frag main.frag frag $D -DHUEA -DVFP
    build main_h1fe_c${c}m${m}_frag main.frag frag $D -DHUEA -DVFP -DVFE
    build flatv_h1_c${c}m${m}_frag main.frag frag $D -DHUEA -DFLATV
    # (decimotercera prueba) vf16: float16_t explícito en el de píxeles (h1h); con el color y el tono también en 16 bits
    # entre los dos shaders, si el dispositivo tiene storageInputOutput16 (h1i, en los dos)
    build main_h1h_c${c}m${m}_frag main.frag frag $D -DHUEA -DF16
    build main_h1i_c${c}m${m}_frag main.frag frag $D -DHUEA -DF16 -DF16IO
    build static_h1i_c${c}m${m}_vert static.vert vert $D -DHUEA -DF16IO
    build staticdbg_h1i_c${c}m${m}_vert static.vert vert $D -DHUEA -DF16IO -DDBG
    # (novena prueba) vknock: las piezas de abajo de una capa reemplazada por la cobertura de lo de arriba (h1k)
    build static_h1k_c${c}m${m}_vert static.vert vert $D -DHUEA -DKNOCK
    build staticdbg_h1k_c${c}m${m}_vert static.vert vert $D -DHUEA -DKNOCK -DDBG
    build main_h1k_c${c}m${m}_frag main.frag frag $D -DHUEA -DKNOCK
  done
done
build maind_h1f_frag main.frag frag -DDYN -DHUEA -DVFP
build maind_h1h_frag main.frag frag -DDYN -DHUEA -DF16
build maind_h1i_frag main.frag frag -DDYN -DHUEA -DF16 -DF16IO
build dyn_h1i_vert dyn.vert vert -DDYN -DHUEA -DF16IO
build cost_n1f0p2_frag cost.frag frag -DNV=1 -DF16
build flatvd_h1_frag main.frag frag -DDYN -DHUEA -DFLATV
# (octava prueba) el modelo de costo: NV vec4 interpolados (n) o fijos (f), en 32 o 16 bits (p)
for nv in 1 2 4 8; do
  for fl in 0 1; do
    for pr in 0 1; do
      D="-DNV=$nv"
      [ "$fl" = 1 ] && D="$D -DFLATV"
      [ "$pr" = 1 ] && D="$D -DVFP"
      build cost_n${nv}f${fl}p${pr}_vert cost.vert vert $D
      build cost_n${nv}f${fl}p${pr}_frag cost.frag frag $D
    done
  done
done
build dyn_h1_vert dyn.vert vert -DDYN -DHUEA
build maind_h1_frag main.frag frag -DDYN -DHUEA
build maindc_frag main.frag frag -DDYN -DCNT
build comp3_frag main.frag frag -DCARD -DMASK=3 -DOUT3 -DCOMP
build dyn_vert dyn.vert vert -DDYN
build maind_frag main.frag frag -DDYN
build main3d_frag main.frag frag -DDYN -DOUT3
build flat_frag main.frag frag -DFLAT
build blur_frag blur.frag frag
# (novena prueba, vdyn) la pasada que agranda
build up_vert up.vert vert
build up_frag up.frag frag
# (decimoquinta prueba, vritmo) la copia de la textura de un post
build copy_vert copy.vert vert
build copy_frag copy.frag frag
# (decimoctava prueba) la subida a la textura de un canal de a dos páginas
build up8_vert up8.vert vert
build up8_frag up8.frag frag
# (decimoctava prueba) los programas mínimos, con los vértices terminados en la CPU: el nombre es la clave (1 << fuente |
# 0x800 tono | 0x1000 tarjeta | 0x2000, 0x4000 y 0x8000, cada máscara). Es el juego "fp"
for src in 0 1 2 3 4 5 8; do
  for h in 0 1; do
    [ "$h" = 1 ] && [ "$src" != 2 ] && continue
    for c in 0 1; do
      for m in 0 1 2 3; do
        [ "$src" = 5 ] || [ "$src" = 8 ] && [ "$c$m" != 00 ] && continue
        K=$(( (1 << src) | h * 2048 | c * 4096 | (m > 0 ? 8192 : 0) | (m > 1 ? 16384 : 0) | (m > 2 ? 32768 : 0) ))
        D="-DSRC=$src -DMASK=$m"
        [ "$h" = 1 ] && D="$D -DTONO"
        [ "$c" = 1 ] && D="$D -DCARD"
        build "$(printf 'fpv_%x' "$K")" fp.vert vert $D
        build "$(printf 'fpf_%x' "$K")" fp.frag frag $D
        # (X_SOLAPE: la parte de una capa que va directo, 0x200)
        if [ "$src" -le 2 ]; then
          build "$(printf 'fpv_%x' "$(( K | 512 ))")" fp.vert vert $D -DGEM
          build "$(printf 'fpf_%x' "$(( K | 512 ))")" fp.frag frag $D -DGEM
        fi
      done
    done
  done
done
wait
if [ -f "$TMP/fallos" ]; then
  while read -r n; do echo "ERROR en $n:"; cat "$TMP/$n.log"; done < "$TMP/fallos"
  rm -rf "$TMP"
  exit 1
fi
{
  echo "#pragma once"
  echo "// Generado por tools/t7/shaders.sh a partir de native/skia/shaders (no editar a mano)."
  echo "#include <cstdint>"
  echo "namespace snvk {"
  for f in "$TMP"/*.spv; do
    n=$(basename "$f" .spv)
    echo "static const uint32_t SPV_${n}[] = {"
    od -An -v -tx4 -w16 "$f" | sed 's/ \([0-9a-f]\{8\}\)/0x\1,/g'
    echo "};"
  done
  # (la tabla por nombre, para los que se buscan así)
  echo "struct SpvE { const char *n; const uint32_t *p; size_t sz; };"
  echo "static const SpvE SPV_TABLE[] = {"
  for f in "$TMP"/*.spv; do
    n=$(basename "$f" .spv)
    echo "  {\"$n\", SPV_${n}, sizeof(SPV_${n})},"
  done
  echo "};"
  echo "}  // namespace snvk"
} > "$OUT"
rm -rf "$TMP"
echo "listo: $OUT"
