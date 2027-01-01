# Decimoctava prueba: las tablas de scroll del informe, de results/t18/corridas/ (las fases p18, p18b, p18c y p18d).
#   python tools/t18/tablas.py            -> las tablas y los criterios (las guarda también en results/t18/tablas-scroll.md)
# Los cuadros perdidos: todas las veces que la pantalla repitió un cuadro, por la hora en que mostró cada uno (el .csv de la corrida).
# frames10 (run3.mjs), la cuenta de los informes anteriores, no mira los huecos al lado de un cuadro sin hora, o sea, uno que se
# salteó porque llegó tarde: en la base a 120 Hz da lo mismo, pero a 90 Hz esconde más de la mitad.
import csv, json, sys, statistics as st
sys.stdout.reconfigure(encoding='utf-8')
D = 'C:/sn/apps/mobile/results/t18/'
J = json.load(open(D + 'corridas/state.json', encoding='utf-8'))['jobs']
N = {'extrema': 'Toda extrema', 'varios': 'Varios', 'mezclada': 'Mezclada', 'samples': 'Ejemplos'}
W = {'bajar': 'scroll', 'lanz': 'fling'}
out = []
def di(x=''): out.append(x); print(x)
def perdidos(id, w, hz):
    P = [float(q['pres']) / 1e6 for q in csv.DictReader(open(f'{D}corridas/{id}.{W[w]}.csv', encoding='utf-8')) if float(q['pres']) > 0]
    H = [b - a for a, b in zip(P, P[1:])]; x = sum(max(0, round(h * hz / 1000) - 1) for h in H)
    return 100 * x / (len(P) + x), max(H)
def c(x, d=2): return '—' if x is None else f'{x:.{d}f}'.replace('.', ',')
def med(x): x = [q for q in x if q is not None]; return st.median(x) if x else None
def grupo(f, v, ks, w='bajar'):
    I = [f't18-{f}-{v}-{k}' for k in ks]
    I = [i for i in I if J.get(i) and J[i].get('status') == 'done' and (J[i].get('r18') or {}).get(w)]
    R = [J[i]['r18'] for i in I]; P = [perdidos(i, w, 90 if '-90-' in i else 120) for i in I]
    return {'n': len(I), 'gpu': med([r[w]['gpu'] for r in R]), 'cpu': med([r[w]['cpu'] for r in R]), 'drop': med([p[0] for p in P]), 'drops': [p[0] for p in P], 'hueco': max([p[1] for p in P], default=0),
            'informes': [r[w]['drop'] for r in R], 'android': [(J[i].get('res') or {}).get('sfDrop') for i in I],
            'mal': sum((r.get('dueno') or {}).get(W[w], [0, 0])[1] for r in R), 'gone': sum(r.get('gone') or 0 for r in R)}
cada = lambda g: ' · '.join(c(x, 1) for x in g['drops'])
di('### Al bajar, a 120 Hz\n\n| | GPU | CPU | Perdidos: mediana (cada corrida) | Cuadros con pedazos ajenos |\n|---|---|---|---|---|')
for f in ('extrema', 'varios'):
    for v, t in (('base', 'antes'), ('todo', 'todo junto'), ('todo.rec', 'todo junto, lista quieta')):
        g = grupo(f, v, (1, 2, 3)); di(f"| {N[f]}, {t} | {c(g['gpu'])} | {c(g['cpu'])} | **{c(g['drop'], 1)} %** ({cada(g)}) | {g['mal']} |" if g['n'] == 3 else f"| {N[f]}, {t} | faltan: hay {g['n']} |")
di('\n### Con lanzamientos, a 120 Hz (una de cada una)\n\n| | GPU al bajar | Perdidos al bajar | Perdidos en los lanzamientos | Posts sin armar | Cuadros con pedazos ajenos en los lanzamientos |\n|---|---|---|---|---|---|')
for f in ('mezclada', 'samples', 'extrema', 'varios'):
    for v, t in (('base', 'antes'), ('todo', 'todo junto')):
        a, b = grupo(f, v, ('ges',)), grupo(f, v, ('ges',), 'lanz')
        di(f"| {N[f]}, {t} | {c(a['gpu'])} | {c(a['drop'], 1)} % | {c(b['drop'], 1)} % | {a['gone']} | {b['mal']} |" if a['n'] else f'| {N[f]}, {t} | falta |')
di('\n### 90 Hz con `vlhalf`, y sin ella\n\n| | GPU al bajar | Perdidos al bajar | Perdidos en los lanzamientos |\n|---|---|---|---|')
for f in ('extrema', 'varios'):
    for v, ks, t in (('todo', ('90-1', '90-2', '90-3'), '90 Hz'), ('todo.entera', ('90-1',), '90 Hz, sin `vlhalf`'), ('todo.entera', ('120-1', '120-2', '120-3'), '120 Hz, sin `vlhalf`')):
        a, b = grupo(f, v, ks), grupo(f, v, ks, 'lanz')
        di(f"| {N[f]}, {t} | {c(a['gpu'])} | {c(a['drop'], 1)} % ({cada(a)}) | {c(b['drop'], 1)} % ({cada(b)}) |" if a['n'] else f'| {N[f]}, {t} | falta |')
di('\n### Las que aprueban, contadas de las tres formas\n\n| | Esta cuenta (y el hueco mayor) | La de los informes anteriores | Android |\n|---|---|---|---|')
for f in ('extrema', 'varios'):
    for k in (1, 2, 3):
        g = grupo(f, 'todo.rec', (k,)); di(f"| {N[f]}, {k} | {c(g['drop'])} % ({g['hueco']:.0f} ms) | {c(g['informes'][0])} % | {c(g['android'][0], 1)} % |" if g['n'] else f'| {N[f]}, {k} | falta |')
T = [q['temp'] for k, q in J.items() if k.startswith('t18-') and '-prueba' not in k and q.get('r18') and q.get('temp')]
di(f"\n{len(T)} corridas; batería de {max(x[2] for x in T)} a {min(x[3] for x in T)} %, temperatura al empezar de {c(min(x[0] for x in T), 1)} a {c(max(x[0] for x in T), 1)} °C\n")
for f in ('extrema', 'varios'):
    a, b = grupo(f, 'todo.rec', (1, 2, 3)), grupo(f, 'todo', (1, 2, 3)); d, e = grupo(f, 'todo', ('90-1', '90-2', '90-3')), grupo(f, 'todo', ('90-1', '90-2', '90-3'), 'lanz')
    di(f"- {N[f]}: {'APRUEBA' if a['n'] == 3 and a['drop'] < 5 else 'NO APRUEBA'} con la lista quieta ({c(a['drop'])} %); con la lista normal, {c(b['drop'])} %; a 90 Hz, {c(d['drop'])} % al bajar y {c(e['drop'])} % en los lanzamientos")
open(D + 'tablas-scroll.md', 'w', encoding='utf-8', newline='').write('# Decimoctava prueba: las corridas de scroll\n\n(python tools/t18/tablas.py)\n\n' + '\n'.join(out) + '\n')
