#!/bin/bash
# Arma la app de la tercera prueba (com.soulnet.spike3) y la instala, compilada de antemano.
#   tools/t3/rebuild.sh        la de siempre
#   tools/t3/rebuild.sh sdp    (novena prueba) depurable, para las capturas de Vulkan con Snapdragon Profiler; para medir
#                              con los tiempos de la prueba, volver a armar la de siempre
cd "$(dirname "$0")/../../android" || exit 1
export JAVA_HOME="C:/Program Files/Java/jdk-21" NODE_ENV=production MSYS_NO_PATHCONV=1
# (décima prueba) la carpeta temporal de Gradle dentro del spike: con la del sistema, prefab no podía crear la suya
mkdir -p /c/sn/tmp
export JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=C:/sn/tmp" TMP="C:\\sn\\tmp" TEMP="C:\\sn\\tmp"
EXTRA=""
[ "$1" = "sdp" ] && EXTRA="-PsnDebuggable -PsnPerfil"
[ "$1" = "perfil" ] && EXTRA="-PsnPerfil"
./gradlew assembleRelease -q $EXTRA > ../results/t3/build.log 2>&1 || { tail -30 ../results/t3/build.log; exit 1; }
timeout 300 adb ${ADB_S:+-s $ADB_S} install -r app/build/outputs/apk/release/app-release.apk && timeout 300 adb ${ADB_S:+-s $ADB_S} shell cmd package compile -m speed -f com.soulnet.spike3
