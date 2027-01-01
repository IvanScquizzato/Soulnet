#!/bin/bash
# Paso de CPU: dónde se va el tiempo del hilo de render mientras se desliza. La app tiene que estar armada con
# "tools/t3/rebuild.sh perfil". perfil.sh <feed> <x18> [segundos] [nombre] -> C:/sn/tmp/t18/perfil/<nombre>.data
export MSYS_NO_PATHCONV=1
ADB=/c/Android/sdk/platform-tools/adb.exe; F=$1; X=$2; S=${3:-12}; N=${4:-$F}
O=C:/sn/tmp/t18/perfil; mkdir -p $O; cd /c/sn/apps/mobile
T18=x18-$X,j18-fp node tools/t3/run3.mjs p18one $F todo > $O/$N-corrida.log 2>&1 &
R=$!
# (la corrida desliza 15 s después de armar los primeros posts: se empieza cuando el celular avisa que arrancó)
for i in $(seq 1 40); do
  P=$($ADB shell pidof com.soulnet.spike3 | tr -d '\r'); [ -n "$P" ] && break; sleep 0.5
done
sleep ${ESPERA:-9}
T=$($ADB shell "ps -T -p $P -o TID,CMD" | tr -d '\r' | awk '/sn.render/{print $1; exit}')
echo "pid $P hilo $T"
$ADB shell "simpleperf record --app com.soulnet.spike3 -p $P -e ${EV:-cpu-cycles} -f 4000 -g --duration $S -o /data/local/tmp/sn18/perf.data" 2>&1 | tail -3
$ADB pull -q /data/local/tmp/sn18/perf.data $O/$N.data
wait $R; grep ">>" $O/$N-corrida.log | sed 's/.*>> //' | cut -c1-200
