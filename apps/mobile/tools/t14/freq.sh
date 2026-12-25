#!/system/bin/sh
# diagnóstico de la decimocuarta prueba: 10 veces por segundo, frecuencias, temperaturas y uso de los núcleos (sin crear procesos, salvo el sleep)
S=/sys/devices/system/cpu
for z in /sys/class/thermal/thermal_zone*; do read t < $z/type; case "$t" in cpu-1-0-usr) A=$z;; cpu-1-2-usr) B=$z;; gpuss-0-usr) G=$z;; back_temp) K=$z;; front_temp) F=$z;; pm7250b-ibat-lvl0) I=$z;; esac; done
CD=""; for c in /sys/class/thermal/cooling_device*; do read t < $c/type; CD="$CD $t"; done
echo "# $CD"
N=0
while [ $N -lt ${1:-600} ]; do
  N=$((N+1))
  read up x < /proc/uptime
  read c0 < $S/cpu0/cpufreq/scaling_cur_freq; read m0 < $S/cpu0/cpufreq/scaling_max_freq
  read c6 < $S/cpu6/cpufreq/scaling_cur_freq; read m6 < $S/cpu6/cpufreq/scaling_max_freq
  read a < $A/temp; read b < $B/temp; read g < $G/temp; read k < $K/temp; read f < $F/temp
  st=""; for c in /sys/class/thermal/cooling_device*; do read s < $c/cur_state; st="$st,$s"; done
  cp=""; while read n u ni sy id rest; do case $n in cpu[0-7]) cp="$cp $((u+ni+sy)):$id";; intr) break;; esac; done < /proc/stat
  echo "$up|$c0|$m0|$c6|$m6|$a|$b|$g|$k|$f|$st|$cp"
  sleep 0.1
done
