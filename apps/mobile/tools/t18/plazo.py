# (decimoctava prueba) el plazo de un cuadro: cuánto puede pasar desde que empieza hasta que termina la GPU sin que se muestre tarde
#   python plazo.py <csv> [<csv> ...]
import csv, glob, sys
import numpy as np
sys.stdout.reconfigure(encoding='utf-8')
HZ = 120.0
P = 1000 / HZ
T = []
for pat in sys.argv[1:]:
    for p in glob.glob(pat):
        R = [r for r in csv.DictReader(open(p)) if float(r['pres'] or 0) > 0]
        pr = np.array([float(r['pres']) for r in R]) / 1e6
        vs = np.array([float(r['vsync']) for r in R]) / 1e6
        for k in range(1, len(R)):
            g = lambda c: float(R[k][c] or 0)
            T.append((pr[k] - vs[k], g('reloj'), g('gpu'), max(0, round((pr[k] - pr[k - 1]) / P) - 1), g('presentar'), pr[k - 1] - vs[k - 1], g('cpu'), g('busy'), g('up_kb'), g('pasos_hechos')))
T = np.array(T)
lat, rel, gpu, falta, pres, lat0 = T[:, 0], T[:, 1], T[:, 2], T[:, 3], T[:, 4], T[:, 5]
base = np.percentile(lat, 25)
tarde = lat > base + P * 0.6
print(f'{len(T)} cuadros; faltan {int(falta.sum())} ({100 * falta.sum() / (len(T) + falta.sum()):.2f} %). Del vsync a la pantalla: {np.median(lat):.2f} ms; {100 * tarde.mean():.1f} % va un período más tarde')
antes = lat0 <= base + P * 0.6  # (el anterior llegó a tiempo: sin lugar de sobra en la cola)
for nombre, s in (('reloj + GPU', rel + gpu), ('hasta enviar + GPU', rel - pres + gpu), ('el mayor de los dos', np.maximum(rel - pres + gpu, rel))):
    print(f'  {nombre} (con el anterior a tiempo):', end='')
    for a in np.arange(7, 17, 0.5):
        m = antes & (s >= a) & (s < a + 0.5)
        if m.sum() > 4: print(f'  {a:.1f}: {int(m.sum())}, {100 * tarde[m].mean():.0f} %', end='')
    print()
s = rel - pres + gpu
print('  hasta enviar + GPU: p50 %.2f, p90 %.2f, p95 %.2f, p98 %.2f, p99 %.2f' % tuple(np.percentile(s, [50, 90, 95, 98, 99])))
print('  hasta enviar: p50 %.2f, p90 %.2f, p95 %.2f, p99 %.2f;  presentar: p50 %.2f, p90 %.2f, p95 %.2f, p99 %.2f' % (*np.percentile(rel - pres, [50, 90, 95, 99]), *np.percentile(pres, [50, 90, 95, 99])))
# de los que llegan tarde sin lugar de sobra: qué les sobra
m = antes & tarde
print(f'  {int(m.sum())} llegan tarde: hasta enviar {np.mean((rel - pres)[m]):.2f} (los demás {np.mean((rel - pres)[antes & ~tarde]):.2f}), GPU {np.mean(gpu[m]):.2f} ({np.mean(gpu[antes & ~tarde]):.2f}), presentar {np.mean(pres[m]):.2f} ({np.mean(pres[antes & ~tarde]):.2f})')
