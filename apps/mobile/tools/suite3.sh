#!/bin/bash
# Segunda prueba, con el arreglo de volver a armar los posts reducidos: la serie de C con los tres topes y, en cada
# límite del barrido, la corrida normal y la de 1/16 de los píxeles (tiny), para separar la GPU de la CPU.
cd "$(dirname "$0")/.."
ADB=/c/Android/sdk/platform-tools/adb.exe
LOG=results/suite3.log
bat() { $ADB shell dumpsys battery | grep -m1 ' level' | tr -dc 0-9; }
# si la batería baja del 20 %, espera (con la app cerrada) hasta que vuelva al 35 %
waitbat() { local b=$(bat); if [ -n "$b" ] && [ "$b" -lt 20 ]; then $ADB shell am force-stop com.soulnet.spike; while [ -n "$b" ] && [ "$b" -lt 35 ]; do echo "$(date +%T) batería $b%: espero" >> $LOG; sleep 180; b=$(bat); done; fi; echo "$(date +%T) batería $b%" >> $LOG; }
run() { waitbat; env "${@:4}" timeout 900 node --experimental-websocket tools/bench.mjs app "$1" "$2" "$3" 2>&1 | grep -E "ui .* fps|no terminó|Error" | cut -c1-200 >> $LOG; }
for c in 48 32 64; do for f in samples mezclada extrema varios; do run $f C 60 CAP=$c TAG=fix; done; done
for id in b13 b14 g10 g11 v12 v13 b80 b87 g57 g62 v80 v87; do run $id C 30 TAG=lim; run $id C 30 TAG=lim DBG=tiny; done
echo "$(date +%T) FIN" >> $LOG
