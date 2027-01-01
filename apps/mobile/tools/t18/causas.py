# Decimoctava prueba: por qué se pierde cada cuadro de una corrida de scroll (.scroll.csv). Mira el cuadro que llegó tarde y los
# dos anteriores: la GPU de cada uno, la CPU, la espera por la GPU y por la pantalla, la subida y los pasos del desenfoque.
#   python causas.py <corrida.scroll.csv> [hz=120] [cuántos listar=20]
import csv, sys
import numpy as np
sys.stdout.reconfigure(encoding='utf-8')
R = list(csv.DictReader(open(sys.argv[1], encoding='utf-8'))); HZ = float(sys.argv[2]) if len(sys.argv) > 2 else 120; N = int(sys.argv[3]) if len(sys.argv) > 3 else 20
P = 1000 / HZ
c = lambda k: np.array([float(r.get(k) or 'nan') for r in R])
g, cpu, lost, busy, up, pasos = c('gpu'), c('cpu'), c('lost'), c('busy'), c('up_kb'), c('pasos_hechos')
suave, sub, capas, baja, princ, eg, eb, reloj = c('g_suave'), c('g_sub'), c('g_capas'), c('g_baja'), c('g_princ'), c('esp_gpu'), c('esp_buf'), c('reloj')
an = lambda x, k: np.r_[np.full(k, np.nan), x[:-k]]
L = np.where(lost > 0)[0]
mx = np.nanmax(np.stack([g, an(g, 1), an(g, 2)]), axis=0)
clase = lambda i: 'GPU' if mx[i] > P * 0.985 else 'CPU' if cpu[i] > P * 0.6 or reloj[i] > P * 0.95 and cpu[i] > P * 0.45 else 'otra'
C = {}
for i in L: C.setdefault(clase(i), []).append(i)
print(f'{len(R)} cuadros, {int(np.nansum(lost))} perdidos en {len(L)} cuadros: ' + ', '.join(f'{k} {len(v)}' for k, v in C.items()))
for k, v in C.items():
    v = np.array(v)
    print(f'  {k}: GPU máx {np.nanmean(mx[v]):.2f}, CPU {np.nanmean(cpu[v]):.2f}, reloj {np.nanmean(reloj[v]):.2f}, con subida {int((up[v]>0).sum())} ({np.nanmean(up[v]):.0f} KB), con pasos {int((pasos[v]>0).sum())}, con armado {int((busy[v]>0).sum())}, desenfoque {np.nanmean(suave[v]):.2f}, capas {np.nanmean(capas[v]):.2f}')
if N: print('  cuadro | GPU de los 2 anteriores y él | desenfoque, subida, capas, principal | CPU, reloj, espera GPU, espera pantalla | KB, pasos, hilos')
for i in L[:N]:
    print(f'  {i:5d} | ' + ' '.join(f'{x:5.2f}' for x in g[max(0, i - 2):i + 1]) + f' | {suave[i]:.2f} {sub[i]:.2f} {capas[i]:.2f} {princ[i]:.2f} | {cpu[i]:.2f} {reloj[i]:.2f} {eg[i]:.2f} {eb[i]:.2f} | {up[i]:.0f} {pasos[i]:.0f} {busy[i]:.0f}')
