# Decimoctava prueba: suma y desarma las opciones x18 por nombre (para no sumar a mano).
#   python tools/t18/bits.py SUAVE FOPACO [1000000]   -> el número (lee todas las SpikeVk18*.h);   python tools/t18/bits.py = 137453586944 -> los nombres
import re, sys
import glob
B = {}
for p in sorted(glob.glob('C:/sn/apps/mobile/native/skia/SpikeVk18*.h')):
    s = re.sub(r'//.*', '', open(p, encoding='utf-8').read())
    for e in re.findall(r'enum\s*:\s*uint(?:64|32)_t\s*\{(.*?)\}', s, re.S):
        for n, v in re.findall(r'X_(\w+)\s*=\s*(1u(?:ll)?\s*<<\s*\d+|\d+)', e):
            B[n] = eval(re.sub(r'1u(?:ll)?', '1', v))
if len(sys.argv) > 2 and sys.argv[1] == '=':
    for a in sys.argv[2:]:
        v = int(a); print(a, '=', ' + '.join(n for n, b in sorted(B.items(), key=lambda x: x[1]) if v & b), '' if v == sum(b for b in B.values() if v & b) else '(+ %d sin nombre)' % (v - sum(b for b in B.values() if v & b)))
else:
    t = 0
    for a in sys.argv[1:]: t |= int(a) if a.isdigit() else B[a]
    print(t)
