# Decimoctava prueba: compila shaders con el driver del celular y muestra su código, o mide cuánto tardan (sonda.cpp).
#   python sonda.py compilar <lista.txt> [carpeta de salida]
#   python sonda.py medir <lista.txt> [k=v ...]
# Cada línea de la lista:  nombre | archivo.vert DEFINES | archivo.frag DEFINES | vértices (pv, sv, dv, no) | mezcla | constantes fs | constantes vs
# Los archivos se buscan en la carpeta de la lista, en sh/ y en los shaders de la app. Un candado (tmp/t18/celular.lock)
# evita que dos usen el celular a la vez.
import sys, os, subprocess, hashlib, time, struct, json
AQUI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(AQUI))
sys.stdout.reconfigure(encoding='utf-8')
import ir3, partes, zlib
ADB = 'C:/Android/sdk/platform-tools/adb.exe'; GLSLC = 'C:/Android/sdk/ndk/27.1.12297006/shader-tools/windows-x86_64/glslc.exe'
BIN = 'C:/sn/tmp/t18/sonda/sonda'; TMP = 'C:/sn/tmp/t18/sonda'; APP = os.path.join(AQUI, '..', '..', '..', 'native', 'skia', 'shaders'); TEL = '/data/local/tmp/sn18'; LOCK = 'C:/sn/tmp/t18/celular.lock'
def adb(*a, **k): return subprocess.run([ADB] + list(a), capture_output=True, text=True, encoding='utf-8', errors='replace', **k)
def tomar(espera=900):
    t0 = time.time()
    while True:
        try: fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY); os.write(fd, str(os.getpid()).encode()); os.close(fd); return
        except FileExistsError:
            if time.time() - t0 > espera: sys.exit('el celular está ocupado (celular.lock)')
            time.sleep(0.5)
def soltar():
    try: os.remove(LOCK)
    except OSError: pass
def buscar(n, base):
    for d in (base, os.path.join(AQUI, 'sh'), APP):
        p = os.path.join(d, n)
        if os.path.exists(p): return p
    sys.exit('no está el shader ' + n)
def spv(txt, base, out):
    p = txt.split(); src = buscar(p[0], base); defs = ['-D' + x for x in p[1:]]
    if src.endswith('.spv'): h = os.path.basename(src); open(os.path.join(out, h), 'wb').write(open(src, 'rb').read()); return h
    h = hashlib.md5((open(src, encoding='utf-8').read() + ' '.join(defs) + ''.join(open(os.path.join(APP, i), encoding='utf-8').read() for i in ('common.glsl', 'varyings.glsl'))).encode()).hexdigest()[:10] + ('.vert' if '.vert' in p[0] else '.frag') + '.spv'
    o = os.path.join(out, h)
    if not os.path.exists(o):
        r = subprocess.run([GLSLC, '-O', '--target-env=vulkan1.1', '-fshader-stage=' + ('vert' if '.vert' in p[0] else 'frag')] + defs + ['-I', base, '-I', APP, '-o', o, src], capture_output=True, text=True)
        if r.returncode: sys.exit('glslc: ' + txt + '\n' + r.stderr)
    return h
def armar(lst, out):
    os.makedirs(out, exist_ok=True); base = os.path.dirname(os.path.abspath(lst)); L = []
    for l in open(lst, encoding='utf-8'):
        l = l.split('#')[0].strip()
        if not l: continue
        t = [x.strip() for x in l.split('|')] + [''] * 7
        L.append('|'.join([t[0], spv(t[1], base, out), spv(t[2], base, out), t[3] or 'pv', t[4] or '1', t[5].replace(' ', ''), t[6].replace(' ', '')]))
    open(os.path.join(out, 'lista.txt'), 'w', newline='\n').write('\n'.join(L) + '\n'); return L
def subir(out, run):
    adb('shell', 'mkdir -p %s/%s/out' % (TEL, run)); adb('push', BIN, TEL + '/sonda'); adb('shell', 'chmod 755 %s/sonda' % TEL)
    r = subprocess.run([ADB, 'push'] + [os.path.join(out, f) for f in os.listdir(out) if f.endswith('.spv') or f == 'lista.txt'] + ['%s/%s/' % (TEL, run)], capture_output=True, text=True)
    if r.returncode: sys.exit(r.stderr)
def shaders(datos):
    # el código de cada shader de una caché: [('pixeles'|'vertices'|'reparto', instrucciones)]
    o = []; i = 0
    while True:
        i = datos.find(b'\x78\x9c', i)
        if i < 0: break
        try: z = zlib.decompressobj(); d = z.decompress(datos[i:]); assert z.eof
        except Exception: i += 1; continue
        i += len(datos) - i - len(z.unused_data); S = partes.secciones(d) if len(d) > 64 else None
        if not S: continue
        nv = 0
        for s in S:
            if s[0] != 2: continue
            e = partes.tabla(d, s[1]).get(10); L = ir3.corta(ir3.lee(d[s[1] + e[0]: s[1] + e[0] + e[1]]))
            if partes.u32(d, s[1] + 8) == 1: o.append(('pixeles', L))
            else: o.append((('vertices', 'reparto')[min(nv, 1)], L)); nv += 1
    return o
def resumen(c): return 'ciclos %4d  ins %4d  nop %4d  bary %2d  tex %2d  mem %3d  sfu %2d  sy %2d  ss %2d  regs %2d' % (c['ciclos'], c['total'], c['nop'], c['bary'], c['cat5'], c['cat6'], c['cat4'], c['sy'], c['ss'], c['regs'])
def main():
    modo, lst = sys.argv[1], sys.argv[2]; run = os.path.splitext(os.path.basename(lst))[0]; out = os.path.join(TMP, run); L = armar(lst, out)
    tomar()
    try:
        subir(out, run)
        if modo == 'medir':
            r = adb('shell', '%s/sonda medir %s/%s/lista.txt %s' % (TEL, TEL, run, ' '.join(sys.argv[3:])), timeout=590); print(r.stdout, r.stderr); return
        r = adb('shell', 'rm -f %s/%s/out/*; %s/sonda compilar %s/%s/lista.txt %s/%s/out' % (TEL, run, TEL, TEL, run, TEL, run), timeout=590)
        if 'LISTO' not in r.stdout or 'ERROR' in r.stdout: print(r.stdout, r.stderr)
        dst = os.path.join(out, 'cache'); os.makedirs(dst, exist_ok=True); adb('pull', '%s/%s/out/.' % (TEL, run), dst)
    finally: soltar()
    fin = sys.argv[3] if len(sys.argv) > 3 else os.path.join(out, 'codigo'); os.makedirs(fin, exist_ok=True)
    for l in L:
        n = l.split('|')[0]; p = os.path.join(dst, n + '.cache')
        if not os.path.exists(p): print(n, 'sin compilar'); continue
        t = []
        for et, I in shaders(open(p, 'rb').read()): c = ir3.cuenta(I); print('%-34s %-8s %s' % (n, et, resumen(c))); t.append('== %s %s: %s\n%s\n' % (n, et, resumen(c), ir3.texto(I)))
        open(os.path.join(fin, n + '.txt'), 'w', encoding='utf-8').write('\n'.join(t))
    print('código en', fin)
if __name__ == '__main__': main()
