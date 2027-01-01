# Decimoctava prueba: el código que compiló el driver para cada programa (files/cod, bajado con adb), en texto.
#   python codigo.py <carpeta de cod> <salida>
import sys, os, glob
AQUI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, AQUI); sys.path.insert(0, os.path.join(AQUI, 'sonda'))
sys.stdout.reconfigure(encoding='utf-8')
import ir3
from sonda import shaders, resumen
import importlib.util
sp = importlib.util.spec_from_file_location('mapa_', os.path.join(AQUI, 'mapa.py')); src = open(os.path.join(AQUI, 'mapa.py'), encoding='utf-8').read().rsplit('main()', 1)[0]; ns = {'__file__': os.path.join(AQUI, 'mapa.py')}; exec(src, ns)
d, sal = sys.argv[1], sys.argv[2]; os.makedirs(sal, exist_ok=True); CL = {0: 'principal', 2: 'aparte', 3: 'suave', 4: 'principal0'}
idx = []
for p in sorted(glob.glob(os.path.join(d, '*.cache'))):
    k, j = os.path.basename(p)[:-6].split('_'); k = int(k)
    n = CL.get(k & 15, str(k & 15)) + ' ' + ns['nombre'](k).replace(':', '').replace('+', '-') + ('' if j == '0' else ' juego' + j)
    f = os.path.join(sal, n.replace(' ', '_')[:90] + '_' + str(k) + '.txt')
    with open(f, 'w', encoding='utf-8') as o:
        for t, L in shaders(open(p, 'rb').read()):
            c = ir3.cuenta(L); o.write('== %s: %s\n%s\n\n' % (t, resumen(c), ir3.texto(L))); idx.append('%-60s %-9s %s' % (n, t, resumen(c)))
open(os.path.join(sal, 'indice.txt'), 'w', encoding='utf-8').write('\n'.join(idx))
print(len(idx), 'shaders')
