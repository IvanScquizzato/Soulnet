# Decimoctava prueba: cruza el mapa (píxeles por programa) con lo que se ahorra al apagar los píxeles de cada programa.
#   python porpixel.py <mapa-tabla.json> <porprog-extrema.json> <porprog-varios.json>
import sys, json
sys.stdout.reconfigure(encoding='utf-8')
M = json.load(open(sys.argv[1], encoding='utf-8')); PISO = 0.155
for feed, f in (('extrema', sys.argv[2]), ('varios', sys.argv[3])):
    P = json.load(open(f, encoding='utf-8')); 
    if 'filas' not in P: print(feed, list(P.keys())[:8], str(P)[:400]); continue
    print('\n' + feed); tot = 0
    for x in sorted(P['filas'], key=lambda x: -x['ms']):
        m = [q for q in M[feed].get(x['pasada'], []) if q['nombre'] == x['nombre']]
        if not m: print('  ?', x); continue
        m = m[0]; mf = m['fs'] / 1e6; sob = x['ms'] - PISO * mf; tot += max(0, sob)
        print('  %-10s %-34s %6.3f ms %7.3f Mfrag %6.2f ms/Mfrag  sobra %6.3f  dib %5.1f  ciclos %s' % (x['pasada'], x['nombre'], x['ms'], mf, x['ms'] / max(mf, 1e-6), sob, m['dib'], (m.get('pixeles') or {}).get('ciclos', '?')))
    print('  lo que pasa del piso de pintar (0,155 ms por millón): %.2f ms' % tot)
