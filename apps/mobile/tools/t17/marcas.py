# Decimoséptima prueba: quién dibuja en cada traza (marcas de atrace de un .pftrace, sin bibliotecas).
#   python tools/t17/marcas.py results/t17/t17-extrema-base-traza.pftrace
import collections, re, sys
def vi(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1; r |= (c & 127) << s; s += 7
        if c < 128: return r, i
def fl(b):
    i = 0
    while i < len(b):
        k, i = vi(b, i); t = k & 7
        if t == 0: v, i = vi(b, i)
        elif t == 2: l, i = vi(b, i); v = b[i:i + l]; i += l
        else: n = 8 if t == 1 else 4; v = b[i:i + n]; i += n
        yield k >> 3, t, v
W = re.compile(r'^DrawFrames|^dequeueBuffer - |^drawLayersInternal|^QueuePresentKHR|^HWCSession::PresentDisplay::')
ev = []
for f, t, p in fl(open(sys.argv[1], 'rb').read()):
    if f != 1: continue
    for f2, t2, v2 in fl(p):
        if f2 != 1 or t2 != 2: continue
        for f3, t3, v3 in fl(v2):
            if f3 != 2: continue
            ts = pid = 0; buf = None
            for f4, t4, v4 in fl(v3):
                if f4 == 1: ts = v4
                elif f4 == 2: pid = v4
                elif f4 == 3 and t4 == 2:
                    for f5, _, v5 in fl(v4):
                        if f5 == 2: buf = v5.decode('utf8', 'replace').strip()
            if buf: ev.append((ts, pid, buf))
s = (max(e[0] for e in ev) - min(e[0] for e in ev)) / 1e9
C = collections.Counter()
for _, _, buf in ev:
    q = buf.split('|', 2)
    if q[0] == 'B' and len(q) > 2 and W.search(q[2]): C[(q[1], re.sub(r'[\d#]+.*$', '', q[2]))] += 1
print(f'{s:.2f} s')
for (pid, n), c in C.most_common(): print(f'  {pid:>6} {n:55} {c / s:6.1f}/s')
