# "Los cuadros que quedan al deslizar rápido": las tablas y la decisión, de results/t19 (node tools/t3/run3.mjs p19).
#   python tools/t19/tablas.py      (las guarda también en results/t19/tablas.md)
# Con el margen y el dedo: cuenta si dura más de un cuadro (en el que toca, el cuadro ya había empezado).
# Los perdidos, como en tools/t18/tablas.py: por la hora en que la pantalla mostró cada cuadro.
import csv, json, sys, statistics as st
sys.stdout.reconfigure(encoding='utf-8')
D = 'C:/sn/apps/mobile/results/t19/'
J = json.load(open(D + 'state.json', encoding='utf-8'))['jobs']
N = {'extrema': 'Toda extrema', 'varios': 'Varios', 'mezclada': 'Mezclada', 'samples': 'Ejemplos'}
V = [('todo.entera', 'como abre hoy'), ('todo.entera.mov', '`vlmov`'), ('todo.entera.mov.dem', '`vlmov` y `demlanz`')]
out = []
def di(x=''): out.append(x); print(x)
def c(x, d=2): return '—' if x is None else f'{x:.{d}f}'.replace('.', ',')
def lee(id, w):
    j = J.get(id)
    if not j or j.get('status') != 'done' or not j.get('r18'): return None
    R = list(csv.DictReader(open(f'{D}{id}.{w}.csv', encoding='utf-8')))
    P = [float(q['pres']) / 1e6 for q in R if float(q['pres']) > 0]
    H = [b - a for a, b in zip(P, P[1:])]; x = sum(max(0, round(h * 0.12) - 1) for h in H); via = [int(q['via']) for q in R]
    return {'p': 100 * x / (len(P) + x), 'hueco': max(H), 'gpu': j['r18']['bajar' if w == 'scroll' else 'lanz']['gpu'], 'half': 100 * sum(v & 16 > 0 for v in via) / len(via),
            'dem': 100 * sum(v & 8 > 0 for v in via) / len(via), 'malo': sum(v & 40 == 40 and u & 40 == 40 for v, u in zip(via, via[1:])), 'dueno': (j['r18'].get('dueno') or {}).get(w, [0])[0], 'gone': j['r18'].get('gone') or 0}
M = {}
for w, t in (('fling', 'En los lanzamientos'), ('scroll', 'Al bajar')):
    di(f'\n### {t}\n\n| | GPU | Perdidos: mediana (cada corrida) | Hueco mayor | Capas cada dos cuadros | Con el período de más |\n|---|---|---|---|---|---|')
    for f in N:
        for v, n in V:
            L = [x for x in (lee(f't19-{f}-{v}-{k}', w) for k in (1, 2, 3)) if x]
            if not L: continue
            m = M[f, v, w] = st.median(x['p'] for x in L)
            di(f"| {N[f]}, {n} | {c(st.median(x['gpu'] for x in L))} | **{c(m)} %** ({' · '.join(c(x['p']) for x in L)}) | {max(x['hueco'] for x in L):.0f} ms | {c(st.mean(x['half'] for x in L), 0)} % | {c(st.mean(x['dem'] for x in L), 0)} % |")
            for x, k in ((sum(q['dueno'] for q in L), 'pedazos ajenos'), (sum(q['gone'] for q in L), 'posts sin armar'), (sum(q['malo'] for q in L), 'cuadros con el margen y el dedo en la pantalla')):
                if x: di(f'\n**{N[f]}, {n}: {x} {k}**\n')
di('\n### Decisión\n')
for (a, _), (b, n) in zip(V, V[1:]):
    F = ('extrema', 'varios')
    if any((f, v, w) not in M for f in F for v in (a, b) for w in ('fling', 'scroll')): di(f'- {n}: faltan corridas'); continue
    ok = all(M[f, b, 'fling'] < M[f, a, 'fling'] and M[f, b, 'scroll'] <= M[f, a, 'scroll'] for f in F)
    det = '; '.join('%s: lanzamientos %s → %s %%, al bajar %s → %s %%' % (N[f], *(c(M[f, v, w]) for w in ('fling', 'scroll') for v in (a, b))) for f in F)
    di(f"- {n}, contra la anterior: {'SE QUEDA' if ok else 'se descarta'} ({det}). Menos de 1 % en los lanzamientos: {'sí' if all(M[f, b, 'fling'] < 1 for f in F) else 'no'}")
open(D + 'tablas.md', 'w', encoding='utf-8', newline='').write('\n'.join(out) + '\n')
