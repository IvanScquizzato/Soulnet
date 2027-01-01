# Decimoctava prueba: el mapa del camino nuevo, por programa: cuántos píxeles pinta cada uno en cada pasada y cuánto se estima que
# cuestan, con los precios medidos en el banco (porprograma.mjs).   python mapa2.py <mapa.json> [<otro mapa.json> para comparar]
import sys, json
sys.stdout.reconfigure(encoding='utf-8')
PAS = {1: 'suave', 2: 'baja', 3: 'capas', 4: 'principal'}
FU = ['liso', '1 canal', 'color', 'capa', 'baja res', 'en vivo', 'astc', 'aux', 'pasos', 'rect', 'elipse']
def nombre(f):
    s = '+'.join(n for i, n in enumerate(FU) if f >> i & 1)
    return s + ' tono' * (f >> 11 & 1) + ' tarjeta' * (f >> 12 & 1) + (' 3 másc' if f >> 15 & 1 else ' 2 másc' if f >> 14 & 1 else ' 1 másc' if f >> 13 & 1 else '')
def precio(f, p):
    m = 3 if f >> 15 & 1 else 2 if f >> 14 & 1 else 1 if f >> 13 & 1 else 0
    b = .155 if f & 1 else (.48 if p == 3 else .19) if f & 2 else .57 if f >> 11 & 1 else .38 if f & 4 else .31 if f & 8 else .21 if f & 16 else .31
    return (max(b, .48) + .14 * m if m else b) + (.2 if f >> 12 & 1 else 0)
def lee(a):
    M = json.load(open(a, encoding='utf-8')); S = {}
    for feed, R in M.items():
        T = S.setdefault(feed, {}); L = R['lugares']
        for l in L:
            for x in l['r'][0]['filas']:
                p, k, dib, ind, ia, vs, pr, fs = x[:8]
                z = T.setdefault((p, k >> 8 & 0xffff), [0] * 4)
                for i, v in enumerate((dib, vs, pr, fs)): z[i] += v / len(L)
    return S
A = lee(sys.argv[1]); B = lee(sys.argv[2]) if len(sys.argv) > 2 else {}
for feed, T in A.items():
    print('%s, por cuadro' % feed)
    for p in (4, 3, 2, 1):
        F = [(k, v) for k, v in T.items() if k[0] == p]
        if not F: continue
        t = [sum(v[i] for _, v in F) for i in range(4)]; e = sum(v[3] / 1e6 * precio(k[1], p) for k, v in F)
        print('  %s: %.2f Mpx, %d dibujos, %d vértices, %d triángulos; píxeles, unos %.2f ms' % (PAS[p], t[3] / 1e6, t[0], t[1], t[2], e))
        for k, v in sorted(F, key=lambda x: -x[1][3] * precio(x[0][1], p))[:9]:
            o = B.get(feed, {}).get(k)
            print('    %-34s %6.3f Mpx  %4.2f ms  dib %4.1f  vért %5d%s' % (nombre(k[1]), v[3] / 1e6, v[3] / 1e6 * precio(k[1], p), v[0], v[1], '' if o is None else '   antes %.3f' % (o[3] / 1e6)))
