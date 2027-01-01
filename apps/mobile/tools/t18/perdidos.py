# Decimoctava prueba: qué cuadros se pierden en una corrida de scroll y qué tienen de distinto.   python perdidos.py <id>.scroll.csv [hz]
import sys, csv
import numpy as np
sys.stdout.reconfigure(encoding='utf-8')
hz = float(sys.argv[2]) if len(sys.argv) > 2 else 120.0; P = 1000 / hz
R = list(csv.DictReader(open(sys.argv[1], encoding='utf-8')))
def c(k): return np.array([float(r[k] or 'nan') for r in R])
g, cpu, up, mo, pres, vs, lost = c('gpu'), c('cpu'), c('up_kb'), c('morph'), c('pres'), c('vsync'), c('lost')
# (la hora en que se mostró; si no está, la del cuadro anterior no se compara)
n = len(R); d = np.diff(pres) / 1e6; d[(pres[1:] <= 0) | (pres[:-1] <= 0)] = 0; saltos = np.where(d > 1.5 * P)[0] + 1
perd = np.round(d[saltos - 1] / P).astype(int) - 1
tot = (vs[-1] - vs[0]) / 1e6 / P
print(f'{n} cuadros; faltan {perd.sum()} de {tot:.0f} ({100*perd.sum()/tot:.1f} %), en {len(saltos)} saltos; lost={int(np.nansum(lost))}')
bz = c('busy')
for b in range(int(np.nanmax(bz)) + 1):
    m = bz == b
    if m.sum(): print(f'  con {b} hilos armando: {m.sum():5d} cuadros, CPU {np.nanmean(cpu[m]):5.2f}, p95 {np.nanpercentile(cpu[m],95):5.2f}, GPU {np.nanmean(g[m]):5.2f}, perdidos {int(np.nansum(lost[m])):4d} ({100*np.nansum(lost[m])/m.sum():4.1f} %)')
if 'nuc0' in R[0]:
    nu = c('nuc0')
    for a, b in ((0, 5), (6, 7)):
        m = (nu >= a) & (nu <= b)
        if m.sum(): print(f'  en los núcleos {a} a {b}: {m.sum():5d} cuadros, CPU {np.nanmean(cpu[m]):5.2f}, perdidos {int(np.nansum(lost[m])):4d}')
print(f'GPU media {np.nanmean(g):.2f} p50 {np.nanpercentile(g,50):.2f} p90 {np.nanpercentile(g,90):.2f} p95 {np.nanpercentile(g,95):.2f} p99 {np.nanpercentile(g,99):.2f} máx {np.nanmax(g):.2f}; pasan de {P:.2f}: {100*np.nanmean(g>P):.1f} %')
print(f'CPU media {np.nanmean(cpu):.2f} p95 {np.nanpercentile(cpu,95):.2f}; con subida {100*np.mean(up>0):.0f} % (KB media {np.mean(up):.0f}); transformando {100*np.mean(mo>0):.0f} %')
for nom, m in (('con transformación', mo > 0), ('sin', mo <= 0), ('con subida', up > 0), ('sin subida', up <= 0), ('con subida de más de 300 KB', up > 300)):
    k = np.zeros(n, bool); k[saltos] = True
    if m.sum(): print(f'  {nom:28s} {m.sum():5d} cuadros, GPU {np.nanmean(g[m]):.2f}, p95 {np.nanpercentile(g[m],95):.2f}, perdidos {100*perd[m[saltos]].sum()/m.sum():.1f} %')
print('los saltos (cuadro: faltan | GPU de los 4 anteriores y él | CPU | subida | trabajo | transformando)')
tr = c('trabajo')
for s, q in list(zip(saltos, perd))[:int(sys.argv[3]) if len(sys.argv) > 3 else 60]:
    a = max(0, s - 4); print(f'{s:5d} t={float(R[s]["t"])/1000:5.2f}s {q} | ' + ' '.join(f'{x:5.1f}' for x in g[a:s+1]) + ' | ' + ' '.join(f'{x:4.1f}' for x in cpu[a:s+1]) + ' | ' + ' '.join(f'{x:4.0f}' for x in up[a:s+1]) + ' | ' + ' '.join(f'{x:.0f}' for x in mo[a:s+1]))
