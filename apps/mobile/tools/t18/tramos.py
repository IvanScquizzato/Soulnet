# Decimoctava prueba: el camino de cada cuadro hasta enviarlo a la GPU, por tramos (ms), en los que llegan a tiempo y en los
# que llegan tarde. python tools/t18/tramos.py corrida.scroll.csv [...]
import csv, sys
import numpy as np
sys.stdout.reconfigure(encoding='utf-8')
for p in sys.argv[1:]:
    R = [r for r in csv.DictReader(open(p)) if float(r['pres'] or 0) > 0]
    c = lambda k: np.array([float(r.get(k) or 0) for r in R])
    v, pr = c('vsync'), c('pres')
    per = np.median(np.diff(v)) / 1e6
    lat = (pr - v) / 1e6
    base = np.median(lat)
    tarde = lat > base + per * 0.5
    env = c('reloj') - c('presentar')
    ini = env - c('nodos') - c('grabar') - c('enviar') - c('esp_gpu') - c('esp_buf')
    T = {'esperar la GPU': c('esp_gpu'), 'pedir la pantalla': c('esp_buf'), 'subir y preparar': ini, 'nodos': c('nodos'), 'grabar': c('grabar'), 'enviar': c('enviar'), 'hasta enviar': env, 'presentar': c('presentar'), 'CPU del hilo': c('cpu'), 'GPU': c('gpu'), 'subida (GPU)': c('g_sub')}
    for k in ('ini', 'rd_ini', 'rd_nodos', 'rd_env', 'ms_a', 'ms_luego', 'ms_geo', 'cvol', 'cinv', 'via', 'geos'):
        if k in R[0]: T[k] = c(k)
    print(f"{p[-52:]}  {len(R)} cuadros, período {per:.2f}, latencia {base:.1f}, tarde {tarde.sum()} ({100*tarde.mean():.1f} %)")
    print(f"  {'':18s} {'p50':>6s} {'p90':>6s} {'p95':>6s} {'p99':>6s} | a tiempo   tarde (media)")
    for k, x in T.items():
        q = np.percentile(x, [50, 90, 95, 99])
        print(f"  {k:18s} {q[0]:6.2f} {q[1]:6.2f} {q[2]:6.2f} {q[3]:6.2f} | {x[~tarde].mean():6.2f}  {x[tarde].mean() if tarde.any() else 0:6.2f}")
