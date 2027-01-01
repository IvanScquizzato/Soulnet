# Decimoctava prueba: cuántos de los píxeles que se pintan no pintan nada, por programa (banco.mjs que=mapa con el juego fpz,
# que descarta los vacíos, y la consulta que cuenta los que quedan).
#   python vacios.py <mapa.json>
import sys, json
sys.stdout.reconfigure(encoding='utf-8')
PAS = {1: 'suave', 2: 'baja', 3: 'capas', 4: 'principal'}; FU = ['liso', '1 canal', 'color', 'capa', 'baja res', 'en vivo', 'astc', 'aux', 'pasos']
def nombre(k):
    f = k >> 8
    return '+'.join(n for i, n in enumerate(FU) if f >> i & 1) + ' tono' * (f >> 11 & 1) + ' tarjeta' * (f >> 12 & 1) + (' 3 máscaras' if f >> 15 & 1 else ' 2 máscaras' if f >> 14 & 1 else ' 1 máscara' if f >> 13 & 1 else '') + ' (sin mezclar)' * (f >> 17 & 1)
M = json.load(open(sys.argv[1], encoding='utf-8'))
for feed, R in M.items():
    T = {}; L = R['lugares']; cp = [0, 0]
    for l in L:
        q = l['r'][0]
        for i in (0, 1): cp[i] += q.get('capas', [0, 0])[i] / len(L)
        for p, k, dib, ind, ia, vs, pr, fs, pt in q['filas']:
            z = T.setdefault((p, k), [0] * 5)
            for i, v in enumerate((dib, vs, pr, fs, pt)): z[i] += v / len(L)
    print('\n%s: capas sin limpiar %.1f, limpiadas %.1f por cuadro' % (feed, *cp))
    for p in (4, 3, 2, 1):
        F = [(k[1], v) for k, v in T.items() if k[0] == p]
        if not F: continue
        a, b = sum(v[3] for _, v in F), sum(v[4] for _, v in F)
        print('  %-9s %6.2f Mfrag, vacíos %5.2f (%.0f %%), %d dibujos, %d vértices, %d triángulos' % (PAS[p], a / 1e6, (a - b) / 1e6, 100 * (a - b) / max(1, a), sum(v[0] for _, v in F), sum(v[1] for _, v in F), sum(v[2] for _, v in F)))
        for k, v in sorted(F, key=lambda x: x[1][4] - x[1][3]):
            if v[3] > 2e3: print('      %-36s %6.3f Mfrag, vacíos %6.3f (%.0f %%)  vért %5d tri %5d' % (nombre(k), v[3] / 1e6, (v[3] - v[4]) / 1e6, 100 * (v[3] - v[4]) / v[3], v[1], v[2]))
