# Decimoctava prueba: compila un juego de shaders para el banco y lo manda al celular (files/spv/<nombre>).
#   python juego.py <nombre> <carpeta> [DEFINES ...]
# Los shaders que estén en la carpeta reemplazan a los de la app (native/skia/shaders); se compilan solo las variantes de los
# shaders que cambian (y las de todos, si cambian common.glsl o varyings.glsl), con las definiciones de lo adoptado (vhue).
import sys, os, subprocess, shutil, concurrent.futures as cf
AQUI = os.path.dirname(os.path.abspath(__file__)); APP = os.path.normpath(os.path.join(AQUI, '..', '..', 'native', 'skia', 'shaders'))
ADB = 'C:/Android/sdk/platform-tools/adb.exe'; GLSLC = 'C:/Android/sdk/ndk/27.1.12297006/shader-tools/windows-x86_64/glslc.exe'
TEL = '/sdcard/Android/data/com.soulnet.spike3/files/spv'; TMP = 'C:/sn/tmp/t18/juegos'
SOLO = os.environ.get('SOLO')
if SOLO: SOLO = tuple(SOLO.split(','))
def variantes():
    V = []
    for c in (0, 1):
        for m in (0, 1, 3):
            d = ['-DMASK=%d' % m, '-DHUEA'] + (['-DCARD'] if c else [])
            V += [('static_c%dm%d' % (c, m), 'static.vert', d), ('main_c%dm%d' % (c, m), 'main.frag', d)]
    for h in (0, 1):
        for c in (0, 1):
            for m in (0, 1, 3):
                for l in ('', 'l'):
                    if h and l: continue
                    V.append(('fv_h%dc%dm%d%s' % (h, c, m, l), 'fv.vert', ['-DMASK=%d' % m, '-DHUEA'] + (['-DHUEX'] if h else []) + (['-DCARD'] if c else []) + (['-DCAPA'] if l else [])))
    V.append(('fv_mix', 'fv.vert', ['-DMASK=0', '-DHUEA', '-DDYN']))
    # (fp: los programas mínimos; el nombre es la clave: 1 << fuente | 2048 tono | 4096 tarjeta | 8192, 16384, 32768 máscaras)
    for src in (0, 1, 2, 3, 4, 5, 8):
        for h in ((0, 1) if src == 2 else (0,)):
            for c in ((0,) if src in (5, 8) else (0, 1)):
                for m in ((0,) if src in (5, 8) else (0, 1, 2, 3)):
                    k = (1 << src) | (2048 if h else 0) | (4096 if c else 0) | (0, 8192, 24576, 57344)[m]
                    d = ['-DSRC=%d' % src, '-DMASK=%d' % m] + (['-DTONO'] if h else []) + (['-DCARD'] if c else [])
                    V += [('fpv_%x' % k, 'fp.vert', d), ('fpf_%x' % k, 'fp.frag', d)]
                    # (X_SOLAPE: la parte de una capa que va directo)
                    if src <= 2: V += [('fpv_%x' % (k | 512), 'fp.vert', d + ['-DGEM']), ('fpf_%x' % (k | 512), 'fp.frag', d + ['-DGEM'])]
    return V + [('dyn', 'dyn.vert', ['-DDYN', '-DHUEA']), ('maind', 'main.frag', ['-DDYN', '-DHUEA']), ('blur', 'blur.frag', [])]
def compilar(nombre, carpeta, defs=()):
    src = os.path.join(TMP, nombre, 'src'); out = os.path.join(TMP, nombre, 'spv')
    shutil.rmtree(os.path.join(TMP, nombre), ignore_errors=True); os.makedirs(out); shutil.copytree(APP, src)
    cambian = set()
    for f in os.listdir(carpeta):
        if f.endswith(('.vert', '.frag', '.glsl')): shutil.copy(os.path.join(carpeta, f), src); cambian.add(f)
    todo = bool(cambian & {'common.glsl', 'varyings.glsl'}) or bool(defs)
    def una(v):
        n, f, d = v
        r = subprocess.run([GLSLC, '-O', '--target-env=vulkan1.1', '-fshader-stage=' + f[-4:], *d, *['-D' + x for x in defs], '-I', src, '-o', os.path.join(out, n + '.spv'), os.path.join(src, f)], capture_output=True, text=True)
        return (n, r.stderr) if r.returncode else None
    L = [v for v in variantes() if (todo or v[1] in cambian) and (SOLO is None or v[0].startswith(SOLO))]
    # (PRINCIPAL=<definición>: además, los de píxeles de la pasada principal con esa definición, con una m)
    if os.environ.get('PRINCIPAL'): L += [(n + 'm', f, d + ['-D' + os.environ['PRINCIPAL']]) for n, f, d in L if n.startswith('fpf_')]
    with cf.ThreadPoolExecutor(6) as ex: mal = [x for x in ex.map(una, L) if x]
    for n, e in mal: print('ERROR en', n, e)
    if mal: sys.exit(1)
    return out, [v[0] for v in L]
if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    n, d = sys.argv[1], sys.argv[2]
    out, L = compilar(n, d, sys.argv[3:])
    subprocess.run([ADB, 'shell', 'rm -rf %s/%s; mkdir -p %s/%s' % (TEL, n, TEL, n)], check=True)
    r = subprocess.run([ADB, 'push', *[os.path.join(out, x) for x in os.listdir(out)], '%s/%s/' % (TEL, n)], capture_output=True, text=True)
    print(n, len(L), 'programas', '' if r.returncode == 0 else r.stderr)
