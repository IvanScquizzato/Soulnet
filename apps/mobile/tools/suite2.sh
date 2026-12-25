#!/bin/bash
# Segunda prueba: la serie principal (A, B y C), los topes de memoria de C y el enfoque como capa.
# Corre cada feed y variante por separado para poder esperar entre corridas si la batería baja.
cd "$(dirname "$0")/.."
ADB=/c/Android/sdk/platform-tools/adb.exe
LOG=results/suite2.log
bat() { $ADB shell dumpsys battery | grep -m1 ' level' | tr -dc 0-9; }
waitbat() {
  local b=$(bat)
  while [ -n "$b" ] && [ "$b" -lt 20 ]; do echo "$(date +%T) batería $b%: espero" >> $LOG; sleep 120; b=$(bat); done
  echo "$(date +%T) batería $b%" >> $LOG
}
run() { # feeds variants [env...]
  waitbat
  env "${@:3}" timeout 900 node --experimental-websocket tools/bench.mjs app "$1" "$2" 60 2>&1 | grep -E "ui .* fps|no terminó|Error" >> $LOG
}
for f in samples mezclada extrema varios; do for v in A B C; do run $f $v; done; done
for c in 32 64; do for f in mezclada extrema varios; do run $f C CAP=$c; done; done
run mezclada C DBG=focuslayer
echo "$(date +%T) FIN" >> $LOG
