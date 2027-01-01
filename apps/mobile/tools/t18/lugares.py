# Decimoctava prueba: por lugar de la feed (posición del scroll), la GPU por pasada y los cuadros perdidos, juntando varias
# corridas. python tools/t18/lugares.py <ancho en dp> corrida.csv [...]
import csv, sys
import numpy as np
sys.stdout.reconfigure(encoding='utf-8')
W = float(sys.argv[1])
A = {}
for p in sys.argv[2:]:
    R = list(csv.DictReader(open(p)))
    if len(R) < 100: continue
    v = np.array([float(r['vsync']) for r in R])
    per = np.median(np.diff(v)) / 1e6
    for i, r in enumerate(R):
        k = int(float(r['y']) // W)
        lost = max(0, int(round((v[i] - v[i - 1]) / 1e6 / per)) - 1) if i else 0
        A.setdefault(k, []).append([float(r[c] or 0) for c in ('gpu', 'g_princ', 'g_capas', 'g_baja', 'g_suave', 'g_sub', 'morph', 'f_vivas', 'posts', 'nodos', 'cpu', 'up_kb', 'presentar')] + [lost])
print('   y (dp)  cuadros  GPU  p90 | princ capas  baja suave   sub | morph vivas posts | nodos  cpu  presentar | perdidos  %')
T = np.concatenate([np.array(x) for x in A.values()])
tot = T[:, -1].sum()
for k in sorted(A):
    x = np.array(A[k]); m = x.mean(0)
    print(f"{k*W:8.0f} {len(x):7d} {m[0]:6.2f} {np.percentile(x[:,0],90):5.2f} | {m[1]:5.2f} {m[2]:5.2f} {m[3]:5.2f} {m[4]:5.2f} {m[5]:5.2f} | {m[6]:5.2f} {m[7]:5.2f} {m[8]:5.2f} | {m[9]:5.2f} {m[10]:5.2f} {m[12]:5.2f} | {x[:,-1].sum():4.0f} {100*x[:,-1].sum()/(len(x)+x[:,-1].sum()):5.1f}  {'#'*int(40*x[:,-1].sum()/max(1,tot))}")
print('total perdidos', tot, 'de', len(T))
