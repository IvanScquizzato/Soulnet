# Resumen de una traza de atrace en texto (adb exec-out atrace ...): en qué se va el tiempo de cada hilo de la app.
# Uso: python -I atrace.py traza.txt <pid> [hilos.txt] [cpus.json] [--json salida.json]
#   hilos.txt: la salida de `ps -T -p <pid>` (los hilos de la app); sin él, los que la traza marca con ese tgid.
#   cpus.json: la frecuencia máxima de cada núcleo (kHz), para separar los grandes de los chicos; sin él, todos iguales.
# - Tiempo en CPU de cada hilo de la app (sched_switch): total, % de la traza, en núcleos grandes y la frecuencia media
#   del núcleo mientras corría (cpu_frequency).
# - Secciones de ATrace (B|pid|nombre ... E|pid): las nuestras (sn.*) en cualquier hilo y nivel, con su hilo; las de
#   primer nivel del hilo principal (el de UI).
# - Pausas de la recolección de basura (secciones y hilos con GC, Hades o HermesGC en el nombre).
import json
import re
import sys
from collections import defaultdict

args = list(sys.argv[1:])
out_json = None
if '--json' in args:
    k = args.index('--json')
    out_json = args[k + 1]
    del args[k:k + 2]
path, pid = args[0], int(args[1])
threads_path = args[2] if len(args) > 2 else None
cpus_path = args[3] if len(args) > 3 else None

line_re = re.compile(r'^\s*(.+?)-(\d+)\s+\(\s*([\d-]+)\)\s+\[(\d+)\]\s+\S+\s+([\d.]+):\s+(\w+):\s+(.*)$')
line_re2 = re.compile(r'^\s*(.+?)-(\d+)\s+\[(\d+)\]\s+\S+\s+([\d.]+):\s+(\w+):\s+(.*)$')

app = {}  # tid -> nombre (ps -T: USER PID TID PPID VSZ RSS WCHAN ADDR S CMD)
if threads_path:
    for raw in open(threads_path, encoding='utf-8', errors='replace'):
        c = raw.split()
        if len(c) >= 10 and c[1].isdigit() and c[2].isdigit() and int(c[1]) == pid:
            app[int(c[2])] = ' '.join(c[9:])
cpu_max = []
if cpus_path:
    try:
        cpu_max = json.load(open(cpus_path))
    except Exception:
        cpu_max = []
top_f = max(cpu_max) if cpu_max else 0


def big(cpu):
    return bool(cpu_max) and cpu < len(cpu_max) and cpu_max[cpu] == top_f and min(cpu_max) != top_f


freq = {}
run_start = {}
cpu_t = defaultdict(float)
cpu_big = defaultdict(float)
cpu_fk = defaultdict(float)
cpu_fk_t = defaultdict(float)
names = {}
stacks = defaultdict(list)
sn = defaultdict(list)
top_sec = defaultdict(list)
gc = defaultdict(list)
t_first = t_last = None
tgid_of = {}


def is_app(tid):
    return tid in app if app else tgid_of.get(tid) == pid


def account(tid, ts):
    if tid not in run_start:
        return
    t0, cpu = run_start.pop(tid)
    d = ts - t0
    if d <= 0:
        return
    cpu_t[tid] += d
    if big(cpu):
        cpu_big[tid] += d
    f = freq.get(cpu)
    if f:
        cpu_fk[tid] += d * f
        cpu_fk_t[tid] += d


for raw in open(path, encoding='utf-8', errors='replace'):
    m = line_re.match(raw)
    if m:
        comm, tid, tg, cpu, ts, ev, rest = m.groups()
        if tg.isdigit():
            tgid_of[int(tid)] = int(tg)
    else:
        m = line_re2.match(raw)
        if not m:
            continue
        comm, tid, cpu, ts, ev, rest = m.groups()
    tid = int(tid)
    cpu = int(cpu)
    ts = float(ts)
    names.setdefault(tid, comm)
    if t_first is None:
        t_first = ts
    t_last = ts
    if ev == 'cpu_frequency':
        fm = re.search(r'state=(\d+) cpu_id=(\d+)', rest)
        if fm:
            freq[int(fm.group(2))] = int(fm.group(1))
    elif ev == 'sched_switch':
        pm = re.search(r'prev_comm=(.*?) prev_pid=(\d+).*?==> next_comm=(.*?) next_pid=(\d+)', rest)
        if not pm:
            continue
        pp, np_ = int(pm.group(2)), int(pm.group(4))
        names.setdefault(pp, pm.group(1))
        names[np_] = pm.group(3)
        account(pp, ts)
        run_start[np_] = (ts, cpu)
    elif ev == 'tracing_mark_write':
        if rest.startswith('B|'):
            parts = rest.split('|', 2)
            stacks[tid].append((parts[2] if len(parts) > 2 else '?', ts))
        elif rest.startswith('E') and stacks[tid]:
            name, t0 = stacks[tid].pop()
            d = (ts - t0) * 1000
            if name.startswith('sn.'):
                sn[(tid, name)].append(d)
            if re.search(r'\bGC\b|gc|Hades|HermesGC', name):
                gc[name[:60]].append(d)
            if tid == pid and not stacks[tid]:
                top_sec[re.sub(r'\d+', '#', name)[:60]].append(d)

span = (t_last - t_first) if t_first is not None else 0
for tid in list(run_start):
    account(tid, t_last or 0)


def med(a):
    a = sorted(a)
    return a[len(a) // 2] if a else 0


def p95(a):
    a = sorted(a)
    return a[min(len(a) - 1, int(0.95 * len(a)))] if a else 0


def tname(tid):
    return app.get(tid) or names.get(tid, '?')


res = {'span': round(span, 2), 'pid': pid, 'cpus': cpu_max, 'threads': [], 'sn': [], 'main': [], 'gc': []}
print(f'traza de {span:.2f} s; núcleos (kHz máx): {cpu_max or "?"}')
print('\nHilos de la app con más CPU: ms, % de la traza, % en núcleos grandes, frecuencia media mientras corría:')
rows = sorted(((t, v) for t, v in cpu_t.items() if is_app(t)), key=lambda x: -x[1])
for t, v in rows[:20]:
    bigp = 100 * cpu_big[t] / v if v else 0
    fm = cpu_fk[t] / cpu_fk_t[t] / 1000 if cpu_fk_t[t] else None
    fs = f'{fm:6.0f} MHz' if fm else '     ? MHz'
    print(f'  {v * 1000:9.1f}  {100 * v / max(span, 1e-9):5.1f}%  grandes {bigp:5.1f}%  {fs}  {t:6d}  {tname(t)}')
    res['threads'].append({'tid': t, 'name': tname(t), 'ms': round(v * 1000, 1), 'pct': round(100 * v / max(span, 1e-9), 1), 'bigPct': round(bigp, 1), 'mhz': round(fm) if fm else None})
print('\nNuestras secciones (sn.*), en cada hilo (ms totales, cantidad, mediana, p95):')
for (t, n), a in sorted(sn.items(), key=lambda x: -sum(x[1])):
    print(f'  {sum(a):9.1f}  {len(a):6d}  {med(a):7.2f}  {p95(a):7.2f}  {n}  [{tname(t)}]')
    res['sn'].append({'name': n, 'thread': tname(t), 'tid': t, 'ms': round(sum(a), 1), 'n': len(a), 'med': round(med(a), 2), 'p95': round(p95(a), 2)})
print('\nSecciones de primer nivel del hilo principal (ms totales, cantidad, mediana):')
for k, a in sorted(top_sec.items(), key=lambda x: -sum(x[1]))[:20]:
    print(f'  {sum(a):9.1f}  {len(a):6d}  {med(a):7.2f}  {k}')
    res['main'].append({'name': k, 'ms': round(sum(a), 1), 'n': len(a), 'med': round(med(a), 2)})
print('\nRecolección de basura (secciones):')
for k, a in sorted(gc.items(), key=lambda x: -sum(x[1])):
    print(f'  {sum(a):9.1f}  {len(a):6d}  {med(a):7.2f}  máx {max(a):7.2f}  {k}')
    res['gc'].append({'name': k, 'ms': round(sum(a), 1), 'n': len(a), 'med': round(med(a), 2), 'max': round(max(a), 2)})
for t, v in rows:
    if re.search(r'gc|hades', tname(t), re.I):
        print(f'  hilo {tname(t)}: {v * 1000:.1f} ms en CPU')
        res['gc'].append({'name': 'hilo ' + tname(t), 'ms': round(v * 1000, 1)})
if not res['gc']:
    print('  (ninguna en la traza: ver gc en el resultado de la corrida, de HermesInternal)')
if out_json:
    json.dump(res, open(out_json, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
