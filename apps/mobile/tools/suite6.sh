#!/bin/bash
# Segunda prueba, repetida con el cuadro grabado una sola vez (antes se grababa dos veces: ver results/serie-dosgrab).
# Todo en una tanda: serie A/B/C, topes, diagnósticos del Fondo, barridos con bisección y la GPU contra la CPU en
# cada límite. Espera si la batería baja (con la app cerrada).
cd "$(dirname "$0")/.."
ADB=/c/Android/sdk/platform-tools/adb.exe
LOG=results/suite6.log
bat() { timeout 20 $ADB shell dumpsys battery | grep -m1 ' level' | tr -dc 0-9; }
waitbat() {
  local b=$(bat)
  if [ -z "$b" ] || [ "$b" -lt "${1:-30}" ]; then
    $ADB shell am force-stop com.soulnet.spike
    while [ -z "$b" ] || [ "$b" -lt 60 ]; do echo "$(date +%T) batería ${b:-?}%: espero" >> $LOG; sleep 300; b=$(bat); done
  fi
  echo "$(date +%T) batería $b%" >> $LOG
}
run() { waitbat; env "${@:4}" timeout 900 node --experimental-websocket tools/bench.mjs app "$1" "$2" "$3" 2>&1 | grep -E "ui .* fps|no terminó|Error" | cut -c1-200 >> $LOG; }
waitbat 50
for f in samples mezclada extrema varios; do for v in A B C; do run $f $v 60; done; done
for c in 32 64; do for f in mezclada extrema varios; do run $f C 60 CAP=$c; done; done
run mezclada C 60 DBG=focuslayer
run mezclada C 60 DBG=nomorph
run mezclada C 60 DBG=tworec
for p in b g v; do waitbat; EXTRA=$([ $p = v ] || echo 1) node tools/sweep.mjs $p >> $LOG 2>&1; done
# en cada límite: el primero que no llega a 60 fps y el primero que colapsa, normal y con 1/16 de los píxeles
for p in b g v; do
  for n in $(node -e "const l=require('./results/sweep-$p.json').limits; console.log([l.at60[1], l.collapse[1]].filter(Boolean).join(' '))"); do
    run $p$n C 30 TAG=lim; run $p$n C 30 TAG=lim DBG=tiny
  done
done
echo "$(date +%T) FIN" >> $LOG
