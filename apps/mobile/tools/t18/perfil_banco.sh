#!/bin/bash
# Paso de CPU: el perfil del hilo de render mientras corre el banco (la app, armada con "tools/t3/rebuild.sh perfil").
# perfil_banco.sh <feed> <variante> <lugares> [segundos] [nombre] -> C:/sn/tmp/t18/perfil/<nombre>.data
export MSYS_NO_PATHCONV=1
ADB=/c/Android/sdk/platform-tools/adb.exe; F=$1; V=$2; K=$3; S=${4:-8}; N=${5:-banco-$F}
O=C:/sn/tmp/t18/perfil; mkdir -p $O; cd /c/sn/apps/mobile
timeout 90 node tools/t18/banco.mjs $F v=$V,$V ks=$K rondas=2 n=24 > $O/$N-banco.log 2>&1 &
R=$!
for i in $(seq 1 60); do P=$($ADB shell pidof com.soulnet.spike3 | tr -d '\r'); [ -n "$P" ] && break; sleep 0.5; done
sleep ${ESPERA:-7}
P=$($ADB shell pidof com.soulnet.spike3 | tr -d '\r')
$ADB shell "simpleperf record --app com.soulnet.spike3 -p $P -e cpu-cycles -f 4000 -g --duration $S -o /data/local/tmp/sn18/perf.data" 2>&1 | tail -2
$ADB pull -q /data/local/tmp/sn18/perf.data $O/$N.data
wait $R; tail -3 $O/$N-banco.log | cut -c1-240
