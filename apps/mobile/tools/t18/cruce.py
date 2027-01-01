# (decimoctava prueba) qué tienen en común los cuadros perdidos, sumando varias corridas:
#   python cruce.py <csv> [<csv> ...]
# Para cada columna, la proporción de perdidos por tramo de esa columna. Un cuadro perdido es el que se mostró tarde: el que dejó
# un hueco de más de 1,5 períodos con el anterior.
import csv, glob, sys
import numpy as np
sys.stdout.reconfigure(encoding='utf-8')
HZ = 120.0
P = 1000.0 / HZ
T = []
for pat in sys.argv[1:]:
    for p in glob.glob(pat):
        R = [r for r in csv.DictReader(open(p)) if float(r['pres'] or 0) > 0]
        pr = np.array([float(r['pres']) for r in R])
        esc = 1.0 if np.median(np.diff(pr)) < 1000 else 1e-6
        d = np.diff(pr) * esc
        for k in range(1, len(R)):
            f = {c: float(v) if v and c not in ('ritmos',) else 0.0 for c, v in R[k].items()}
            f['falta'] = max(0, round(d[k - 1] / P) - 1)
            f['prev_kb'] = float(R[k - 1]['up_kb'] or 0)
            f['prev_reloj'] = float(R[k - 1]['reloj'] or 0)
            f['prev_gpu'] = float(R[k - 1]['gpu'] or 0)
            T.append(f)
n = len(T)
falta = np.array([f['falta'] for f in T])
print(f'{n} cuadros; faltan {int(falta.sum())} en {int((falta > 0).sum())} huecos ({100 * falta.sum() / (n + falta.sum()):.2f} %)')
def tabla(nombre, col, cortes):
    x = np.array([f[col] for f in T])
    print(f'  {nombre}:', end='')
    for a, b in zip(cortes[:-1], cortes[1:]):
        m = (x >= a) & (x < b)
        if m.sum(): print(f'  [{a:g}, {b:g}) {int(m.sum())}: {100 * falta[m].sum() / (m.sum() + falta[m].sum()):.1f} % ({int(falta[m].sum())})', end='')
    print()
tabla('KB que sube', 'up_kb', [0, 1, 64, 128, 256, 512, 1024, 9999])
tabla('KB del cuadro anterior', 'prev_kb', [0, 1, 64, 128, 256, 512, 1024, 9999])
tabla('GPU', 'gpu', [0, 5, 6, 6.5, 7, 7.5, 8, 8.33, 99])
tabla('CPU', 'cpu', [0, 2.5, 3, 3.5, 4, 5, 99])
tabla('reloj del hilo', 'reloj', [0, 2.5, 3, 3.5, 4, 5, 6, 8, 99])
tabla('reloj del anterior', 'prev_reloj', [0, 2.5, 3, 3.5, 4, 5, 6, 8, 99])
tabla('hilos armando', 'busy', [0, 1, 2, 3, 4, 9])
tabla('pasos que prepara', 'pasos_hechos', [0, 1, 2, 3, 99])
tabla('presentar', 'presentar', [0, 0.4, 0.6, 0.8, 1, 1.5, 2, 99])
tabla('espera de la GPU', 'esp_gpu', [0, 0.05, 0.2, 0.5, 1, 2, 99])
tabla('espera del buffer', 'esp_buf', [0, 0.05, 0.2, 0.5, 1, 2, 99])
tabla('capas', 'g_capas', [0, 0.5, 1, 1.5, 2, 9])
tabla('t (s)', 't', [0, 1000, 2000, 4000, 6000, 8000, 10000, 12000, 14000, 99999])
