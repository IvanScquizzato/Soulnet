# Decimoctava prueba: el mapa. Junta los dibujos de un cuadro (banco.mjs que=mapa) con el código que compiló el driver
# (que=codigo, bajado de files/cod) y dice cuánto pone cada programa en cada pasada.
#   python mapa.py <mapa.json> <carpeta de cod> [salida.json]
import sys, os, json, glob
AQUI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, AQUI); sys.path.insert(0, os.path.join(AQUI, 'sonda'))
sys.stdout.reconfigure(encoding='utf-8')
import ir3
from sonda import shaders
PAS = {1: 'suave', 2: 'baja', 3: 'capas', 4: 'principal'}; TIPO = {0: 'caja', 1: 'fondo', 2: 'fondo con stencil', 3: 'stencil', 4: 'mezcla', 5: 'ocl', 6: 'desenfoque'}
FU = ['liso', '1 canal', 'color', 'capa', 'baja res', 'en vivo', 'astc', 'aux', 'pasos', 'rect', 'elipse']
def nombre(k):
    c, t, f = k & 15, (k >> 4) & 15, k >> 8
    if t == 6: return 'desenfoque'
    if t == 3: return 'stencil'
    s = '+'.join(n for i, n in enumerate(FU) if f >> i & 1)
    s += ' tono' * (f >> 11 & 1) + ' tarjeta' * (f >> 12 & 1) + (' 3 máscaras' if f >> 15 & 1 else ' 2 máscaras' if f >> 14 & 1 else ' 1 máscara' if f >> 13 & 1 else '')
    return ('fondo: ' if t in (1, 2) else '') + s + ('' if (f >> 16) & 1 or t in (1, 2) else ' (mezcla de fuentes)' if bin(f & 0x7ff).count('1') > 1 else '')
def codigo(d):
    o = {}
    for p in glob.glob(os.path.join(d, '*.cache')):
        b = os.path.basename(p)[:-6].split('_')
        if b[1] != os.environ.get('JUEGO', '0'): continue
        S = {}
        for n, L in shaders(open(p, 'rb').read()): S.setdefault(n, ir3.cuenta(L))
        o[int(b[0])] = S
    return o
def main():
    M = json.load(open(sys.argv[1], encoding='utf-8')); C = codigo(sys.argv[2]); sal = {}
    for feed, R in M.items():
        L = R['lugares']; T = {}
        for l in L:
            for p, k, dib, ind, ia, vs, pr, fs in l['r'][0]['filas']:
                z = T.setdefault((p, k), [0] * 6)
                for i, v in enumerate((dib, ind, ia, vs, pr, fs)): z[i] += v / len(L)
        print('\n%s (promedio de %d lugares, por cuadro)' % (feed, len(L)))
        for p in (4, 3, 2, 1):
            F = [(k[1], v) for k, v in T.items() if k[0] == p]
            if not F: continue
            tf = sum(v[5] for _, v in F); print('  %s: %.2f Mfrag, %d dibujos, %d índices, %d vértices calculados, %d triángulos' % (PAS[p], tf / 1e6, sum(v[0] for _, v in F), sum(v[1] for _, v in F), sum(v[3] for _, v in F), sum(v[4] for _, v in F)))
            for k, v in sorted(F, key=lambda x: -x[1][5] * max(12, C.get(x[0], {}).get('pixeles', {}).get('ciclos', 12))):
                s = C.get(k, {}); fx = s.get('pixeles', {}); vx = s.get('vertices', {}); rx = s.get('reparto', {})
                print('    %-44s %6.3f Mfrag %5.1f%%  dib %5.1f  vért %6d  tri %6d | pix ciclos %3s regs %2s tex %s bary %2s | vért ciclos %4s mem %3s | reparto %4s %3s' % (nombre(k), v[5] / 1e6, 100 * v[5] / max(1, tf), v[0], v[3], v[4], fx.get('ciclos', '?'), fx.get('regs', '?'), fx.get('cat5', '?'), fx.get('bary', '?'), vx.get('ciclos', '?'), vx.get('cat5', 0) + vx.get('cat6', 0) if vx else '?', rx.get('ciclos', '?'), rx.get('cat5', 0) + rx.get('cat6', 0) if rx else '?'))
            sal.setdefault(feed, {})[PAS[p]] = [dict(k=k, nombre=nombre(k), dib=v[0], ind=v[1], vs=v[3], tri=v[4], fs=v[5], **{n: C.get(k, {}).get(n) for n in ('pixeles', 'vertices', 'reparto')}) for k, v in F]
    if len(sys.argv) > 3: json.dump(sal, open(sys.argv[3], 'w', encoding='utf-8'), ensure_ascii=False)
main()
