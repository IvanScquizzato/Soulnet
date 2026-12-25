# Quinta prueba: cuánto tiempo pasa cada hilo de la app trabajando y cuánto esperando, por sección de la traza.
#   python -I tools/t3/estados.py <traza.atrace.txt> <pid de la app>
# Lee una traza de atrace en texto (con sched): los cambios de hilo (sched_switch), quién despierta a quién
# (sched_waking) y las secciones (tracing_mark_write B/E). Para cada sección de cada hilo de la app suma el tiempo:
#   trabajando: el hilo corre en un núcleo;
#   listo: podría correr, pero el núcleo lo tiene otro (lo sacaron);
#   durmiendo (S): espera algo (un búfer libre, una señal de la GPU, otro hilo);
#   bloqueado (D): espera sin poder interrumpirse (en general, el driver o el disco).
# Y quién lo despertó cuando dormía (por ejemplo, un hilo binder de la app: el aviso de SurfaceFlinger de un búfer
# libre; un kworker: la señal de la GPU de que terminó).
import collections
import re
import sys

LINE = re.compile(r'^\s*(.+?)-(\d+)\s+\(\s*([\d-]+)\)\s+\[(\d+)\]\s+\S+\s+([\d.]+):\s+(\w+):\s?(.*)$')
SW = re.compile(r'prev_comm=(.*) prev_pid=(\d+) prev_prio=\d+ prev_state=(\S+) ==> next_comm=(.*) next_pid=(\d+)')
WK = re.compile(r'comm=(.*) pid=(\d+) prio')
NAMES = {'Run': 'trabajando', 'Runnable': 'listo', 'S': 'durmiendo', 'D': 'bloqueado'}


def main(path, pid):
    ev = []
    tgid = {}
    for line in open(path, errors='replace'):
        m = LINE.match(line)
        if not m:
            continue
        comm, tid, tg, _cpu, ts, name, rest = m.groups()
        tid = int(tid)
        if tg.strip('-'):
            tgid[tid] = int(tg)
        if name in ('sched_switch', 'sched_waking', 'tracing_mark_write'):
            ev.append((float(ts), tid, comm, name, rest))
    if not ev:
        print('la traza no tiene eventos')
        return
    ev.sort(key=lambda e: e[0])
    names = {}
    state = {}
    stack = collections.defaultdict(list)
    acc = collections.defaultdict(collections.Counter)
    count = collections.Counter()
    wakers = collections.defaultdict(collections.Counter)
    last_waker = {}

    def account(tid, t):
        if tid not in state:
            return
        st, since = state[tid]
        d = (t - since) * 1000
        if d <= 0:
            return
        for nm in {n for n, _ in stack[tid]}:
            acc[(tid, nm)][st] += d
        acc[(tid, '(todo)')][st] += d

    for t, tid, comm, name, rest in ev:
        if name == 'sched_switch':
            m = SW.match(rest)
            if not m:
                continue
            pc, pp, ps, nc, npid = m.groups()
            pp, npid = int(pp), int(npid)
            names[pp] = pc
            names[npid] = nc
            account(pp, t)
            state[pp] = ('Runnable' if ps.startswith('R') else 'D' if 'D' in ps else 'S', t)
            account(npid, t)
            if npid in state and state[npid][0] in ('S', 'D') and npid in last_waker:
                for nm in {n for n, _ in stack[npid]}:
                    wakers[(npid, nm)][last_waker[npid]] += 1
            state[npid] = ('Run', t)
        elif name == 'sched_waking':
            m = WK.match(rest)
            if m:
                last_waker[int(m.group(2))] = comm
        elif rest.startswith('B|'):
            parts = rest.split('|', 2)
            account(tid, t)
            if tid in state:
                state[tid] = (state[tid][0], t)
            nm = parts[2] if len(parts) > 2 else '?'
            # (los números de cuadro cambian en cada uno: se juntan)
            nm = re.sub(r'[\d.]+ms', '#ms', re.sub(r'\d{4,}', '#', nm))
            stack[tid].append((nm, t))
            count[(tid, nm)] += 1
        elif rest.startswith('E|'):
            account(tid, t)
            if tid in state:
                state[tid] = (state[tid][0], t)
            if stack[tid]:
                stack[tid].pop()

    span = ev[-1][0] - ev[0][0]
    print(f'Traza de {span:.2f} s, app {pid}. Por hilo y por sección: ms en total, veces, ms por vez y en qué se fue el tiempo.')
    app = sorted({k[0] for k in acc if tgid.get(k[0]) == pid}, key=lambda t: -acc[(t, '(todo)')]['Run'])
    for tid in app:
        tot = acc[(tid, '(todo)')]
        if tot['Run'] < 20:
            continue
        print(f"\n== {names.get(tid, '?')} ({tid}): trabajando {tot['Run']:.0f} ms de {sum(tot.values()):.0f}")
        rows = [(nm, c) for (t2, nm), c in acc.items() if t2 == tid and nm != '(todo)']
        rows.sort(key=lambda r: -sum(r[1].values()))
        for nm, c in rows[:25]:
            s = sum(c.values())
            if s < 5:
                continue
            n = count[(tid, nm)]
            parts = ', '.join(f"{NAMES[k]} {100 * c[k] / s:.0f}%" for k in ('Run', 'Runnable', 'S', 'D') if c[k] / s >= 0.01)
            w = wakers[(tid, nm)].most_common(3)
            ws = f"; lo despertó: {', '.join(f'{k} ({v})' for k, v in w)}" if w and (c['S'] + c['D']) / s >= 0.05 else ''
            print(f"  {nm[:60]:60s} {s:8.0f} ms  {n:5d} veces  {s / max(1, n):6.2f} ms/vez  {parts}{ws}")


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(__doc__ or 'uso: estados.py <traza.atrace.txt> <pid>')
        sys.exit(1)
    main(sys.argv[1], int(sys.argv[2]))
