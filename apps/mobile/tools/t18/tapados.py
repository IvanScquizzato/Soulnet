# Decimoctava prueba: cuántos píxeles de la pasada principal no pintan nada y cuántos quedan tapados después por uno opaco, de las
# fotos con los juegos que cuentan (imagen.mjs v=x:576+j:fpz,x:576+j:fpo dt=0 png=1), bajadas a una carpeta.
#   python tapados.py <carpeta>
import sys, glob, os, re
import numpy as np
from PIL import Image
sys.stdout.reconfigure(encoding='utf-8')
def png(p): return np.asarray(Image.open(p).convert('RGB'))
T = {}
for p in sorted(glob.glob(os.path.join(sys.argv[1], '*-b.png'))):
    m = re.match(r'(\w+)-(.+)-(\d)-0-b\.png', os.path.basename(p)); feed, at, v = m.groups()
    T.setdefault(feed, {}).setdefault(at, {})[v] = png(p)
for feed, L in T.items():
    A = []
    print(feed)
    for at, V in L.items():
        z, o = V['1'].astype(np.int64), V['2'].astype(np.int64); tot = z[..., 1].sum() / 1e6; vac = z[..., 2].sum() / 1e6; ve = o[..., 0].sum() / 1e6
        A.append((tot, vac, tot - ve)); print('  %-10s %6.2f Mpx, vacíos %5.2f (%2.0f %%), tapados %5.2f (%2.0f %%)  máx por píxel %d' % (at, tot, vac, 100 * vac / tot, tot - ve, 100 * (tot - ve) / tot, z[..., 1].max()))
    a = np.mean(A, 0); print('  promedio   %6.2f Mpx, vacíos %5.2f (%2.0f %%), tapados %5.2f (%2.0f %%)' % (a[0], a[1], 100 * a[1] / a[0], a[2], 100 * a[2] / a[0]))
