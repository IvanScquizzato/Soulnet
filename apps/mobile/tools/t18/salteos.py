# Decimoctava prueba: de los cuadros perdidos, cuántos saltea a propósito el ritmo del scroll (SpikeVk.h, frame(): latHi >= 4)
# para volver a la demora corta, y cuántos se pierden por llegar tarde. python tools/t18/salteos.py corrida.csv [...]
import csv, sys
import numpy as np
sys.stdout.reconfigure(encoding='utf-8')
for p in sys.argv[1:]:
    R = list(csv.DictReader(open(p)))
    f = lambda k: np.array([float(r[k] or 0) for r in R])
    v, pr, w = f('vsync'), f('pres'), f('reloj')
    n = len(R)
    dv = np.diff(v) / 1e6
    per = np.median(dv)
    lat = np.where(pr > 0, (pr - v) / 1e6, np.nan)
    base = np.nanmedian(lat)
    if base > 30: base = np.nanpercentile(lat, 5)
    alto = lat > base + 0.75 * per
    # los huecos en el hilo de render (lo que cuenta run3): un cuadro que no se hizo
    h = [i for i in range(1, n) if dv[i - 1] > 1.5 * per]
    perd = sum(int(round(dv[i - 1] / per)) - 1 for i in h)
    salt = lento = otro = 0
    for i in h:
        k = int(round(dv[i - 1] / per)) - 1
        # (latHi se entera unos 3 cuadros después: 4 seguidos con la demora alta entre los 9 anteriores)
        a = alto[max(0, i - 9):i]
        c = m = 0
        for x in a:
            c = c + 1 if x else 0
            m = max(m, c)
        if w[i - 1] > per * 0.9: lento += k
        elif m >= 4: salt += k
        else: otro += k
    # las subidas de la demora: cada una muestra dos veces el cuadro anterior
    ok = ~np.isnan(lat)
    L = np.round((lat[ok] - base) / per)
    sube = int(np.sum(np.maximum(0, np.diff(L))))
    baja = int(np.sum(np.maximum(0, -np.diff(L))))
    tot = n + perd
    print(f"{p[-50:]:50s} {n} cuadros; no hechos {perd} ({100*perd/tot:.2f} %): salteados a propósito {salt} ({100*salt/tot:.2f} %), el hilo tardó más de un período {lento}, otros {otro}; la demora sube {sube} veces y baja {baja}; con la demora alta el {100*np.nanmean(alto):.0f} %")
