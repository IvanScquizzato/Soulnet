# Decimoctava prueba: la imagen en movimiento. Las fotos quietas no ven un cuadro suelto mal dibujado (una caja recién publicada que
# lee el atlas antes de que llegue lo suyo): graba la pantalla durante una corrida de scroll y lanzamientos y busca esos cuadros.
#   python tools/t18/movimiento.py <feed>[,<feed>…] <base|x18-N> [hz=120[,90]] [n=1] [nombre=…] [seg=24]
#   python tools/t18/movimiento.py ver <grabación.mp4>                 (solo buscar)
#   (var=todo.entera: sin vlhalf, como abre la app sin opciones)
# Un cuadro sano se arma moviendo pedazos del anterior y del siguiente. En un parpadeo, un pedazo no está en ninguno de los dos, y el
# anterior y el siguiente sí se parecen entre ellos. Lo que se mueve muy rápido también cae acá (las figuras del Fondo de Rami, que
# giran con el scroll): por eso cada sospechoso queda en una hoja, con sus vecinos, para mirarlo.
# Las grabaciones, las listas y las hojas van en C:/sn/tmp/t18/movimiento. Grabar también le cuesta a la GPU: los tiempos de estas
# corridas no sirven.
import csv, glob, os, re, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import av, numpy as np
from PIL import Image, ImageDraw

DIR = 'C:/sn/tmp/t18/movimiento'
APP = 'C:/sn/apps/mobile'
ADB = 'C:/Android/sdk/platform-tools/adb.exe'
B, R = 8, 24          # (el video a un cuarto: 180 × 320; pedazos de 8, hasta ±24 px para arriba y para abajo)
UMBRAL = 45           # (los parpadeos que se vieron: de 74 a 130; lo que gira rápido: de 15 a 80)


def bl(a):
    h, w = a.shape
    return a[:h // B * B, :w // B * B].reshape(h // B, B, w // B, B).mean((1, 3))


def corre(a, b):      # cuánto se corrió la feed de a a b (con el promedio de cada fila)
    x, y = a[:, 40:140].mean(1), b[:, 40:140].mean(1)
    H = len(x)
    return min(range(-R, R + 1), key=lambda d: np.abs(x[max(0, -d):H - max(0, d)] - y[max(0, d):H - max(0, -d)]).mean())


def mejor(a, b, ds=range(-R, R + 1)):  # por pedazo de a, la menor diferencia con b corrido
    H = a.shape[0]
    m = None
    for d in ds:
        if abs(d) > R: continue
        x = np.full(a.shape, 60, np.int16)
        if d >= 0: x[:H - d] = np.abs(a[:H - d] - b[d:])
        else: x[-d:] = np.abs(a[-d:] - b[:H + d])
        e = bl(x)
        m = e if m is None else np.minimum(m, e)
    return m


def lee(v, sal):      # todos los cuadros, chicos y en gris, una sola vez
    c = av.open(v)
    s = c.streams.video[0]
    s.thread_type = 'AUTO'
    T, F = [], []
    for f in c.decode(s):
        T.append(float(f.pts * s.time_base))
        F.append(f.reformat(180, 320, 'gray').to_ndarray())
    np.save(sal, np.stack(F))
    return T


def parte(sal, T, i0, i1):  # [t, pedazos malos, la mayor diferencia, x, y, ms desde el anterior]
    F = np.load(sal, mmap_mode='r')
    out = []
    for i in range(max(1, i0), min(len(T) - 1, i1)):
        # (después de un corte largo, el anterior no es el vecino de verdad)
        if T[i] - T[i - 1] >= 0.026 or T[i + 1] - T[i] >= 0.026: continue
        A, M, C = (F[k].astype(np.int16) for k in (i - 1, i, i + 1))
        if np.abs(M - A).mean() < 0.02 and np.abs(C - M).mean() < 0.02: continue
        # (primero, con pocos corrimientos: si ningún pedazo se aparta de los dos vecinos, con todos tampoco)
        d1, d2 = corre(M, A), corre(M, C)
        if np.minimum(mejor(M, A, {0, d1 - 1, d1, d1 + 1}), mejor(M, C, {0, d2 - 1, d2, d2 + 1}))[2:-7].max() <= UMBRAL: continue
        r1, r2, r3 = (x[2:-7] for x in (mejor(M, A), mejor(M, C), mejor(A, C)))  # (sin la barra de estado ni la de botones)
        r = np.minimum(r1, r2)
        e = r - r3
        malo = (r > 6) & (e > 4)
        y, x = np.unravel_index(np.argmax(e), e.shape)
        if e.max() > UMBRAL: out.append([T[i], int(malo.sum()), float(e.max()), int(x * B * 4), int((y + 2) * B * 4), (T[i] - T[i - 1]) * 1000])
    return out


def hoja(v, sal, ts, n=1, w=360):
    h = int(w * 1060 / 720)
    o = Image.new('RGB', ((w + 6) * (2 * n + 1), (h + 18) * len(ts)), (255, 0, 0))
    g = ImageDraw.Draw(o)
    for y, t in enumerate(ts):
        c = av.open(v)
        s = c.streams.video[0]
        c.seek(int(max(0, t - 0.5) / s.time_base), stream=s)
        a, d = [], []
        for f in c.decode(s):
            q = float(f.pts * s.time_base)
            if q <= t + 1e-3: a = (a + [(q, f)])[-(n + 1):]
            elif len(d) < n: d.append((q, f))
            else: break
        for x, (q, f) in enumerate(a + d):
            o.paste(f.to_image().crop((0, 30, 720, 1090)).resize((w, h), Image.LANCZOS), (x * (w + 6), y * (h + 18) + 16))
            g.text((x * (w + 6) + 3, y * (h + 18) + 2), '%.4f' % q, fill=(255, 255, 255))
    o.save(sal)


def busca(v, nombre):
    sal = f'{DIR}/{nombre}.npy'
    T = lee(v, sal)
    P, n = 8, len(T)
    with ProcessPoolExecutor(P) as ex:
        q = list(ex.map(parte, [sal] * P, [T] * P, [k * n // P for k in range(P)], [(k + 1) * n // P for k in range(P)]))
    os.remove(sal)
    S = sorted((r for o in q for r in o), key=lambda r: -r[1])
    hojas = []
    for k in range(0, min(len(S), 12), 4):
        p = f'{DIR}/{nombre}-hoja{k // 4}.png'
        hoja(v, p, [r[0] for r in S[k:k + 4]])
        hojas.append(p)
    with open(f'{DIR}/{nombre}.csv', 'w') as f:
        f.write('t,pedazos,mayor,x,y,ms\n' + ''.join(','.join(str(round(x, 4)) for x in r) + '\n' for r in sorted(S)))
    return n, S, hojas


def graba(feed, x, nombre, hz, seg, var='todo'):
    env = {**os.environ, 'T18': 'x' if x == 'base' else f'{x},j18-fp'}
    r = subprocess.Popen(['node', 'tools/t3/run3.mjs', 'p18one', feed, 'base' if x == 'base' else var, str(hz), 'ges'], cwd=APP, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8')
    time.sleep(7)
    tel = f'/data/local/tmp/sn18/{nombre}.mp4'
    subprocess.run([ADB, 'shell', f'screenrecord --size 720x1280 --bit-rate 60000000 --time-limit {seg} {tel}'], capture_output=True)
    v = f'{DIR}/{nombre}.mp4'
    subprocess.run([ADB, 'pull', tel, v], capture_output=True)
    subprocess.run([ADB, 'shell', 'rm', '-f', tel], capture_output=True)
    sal = r.communicate(timeout=120)[0]
    m = re.search(r'>> (t18-\S+?): (.*)', sal)
    id_, res = (m.group(1), m.group(2)) if m else ('', 'sin resultado')
    # cuántos cuadros subieron algo: ahí es donde puede pasar
    sub = 0
    for p in glob.glob(f'{APP}/results/t18/corridas/{id_}.*.csv') if id_ else []:
        sub += sum(float(q.get('up_kb') or 0) > 0 for q in csv.DictReader(open(p)))
    return v, id_, res, sub


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    os.makedirs(DIR, exist_ok=True)
    A = [a for a in sys.argv[1:] if '=' not in a]
    O = dict(a.split('=') for a in sys.argv[1:] if '=' in a)
    if A[0] == 'ver':
        n, S, H = busca(A[1], O.get('nombre', os.path.basename(A[1])[:-4]))
        print(n, 'cuadros,', len(S), 'sospechosos:', '  '.join('%.4f (%d, %d)' % (r[0], r[1], r[2]) for r in S[:12]), *H)
        sys.exit()
    feeds, x = A[0].split(','), A[1]
    hzs, seg = [int(h) for h in O.get('hz', '120').split(',')], int(O.get('seg', 24))

    def mira(nombre, v, res, sub):
        n, S, H = busca(v, nombre) if os.path.exists(v) else (0, [], [])
        print(f'{nombre}: {n} cuadros grabados, {sub} con subida en la corrida, {len(S)} sospechosos', '  '.join('%.4f (%d, %d)' % (r[0], r[1], r[2]) for r in S[:8]), *H, '|', res[:150], flush=True)

    # (se busca en una grabación mientras se hace la que sigue)
    with ThreadPoolExecutor(1) as ex:
        for k in range(int(O.get('n', 1))):
            for feed in feeds:
                for hz in hzs:
                    nombre = f"{O.get('nombre', '')}{feed}-{hz}{'-base' if x == 'base' else ''}-{k + 1}"
                    v, _, res, sub = graba(feed, x, nombre, hz, seg, O.get('var', 'todo'))
                    ex.submit(mira, nombre, v, res, sub)
