# Saca los bloques zlib de la caché de pipelines del driver (vkpipe.cache) y anota dónde está cada uno.
import sys, zlib, struct, os, json
f = sys.argv[1]; out = sys.argv[2]
d = open(f, 'rb').read()
os.makedirs(out, exist_ok=True)
print('largo', len(d), 'cabecera', d[:32].hex())
pos = 0x20; n = 0; idx = []
i = 0
while True:
    i = d.find(b'\x78\x9c', i)
    if i < 0: break
    try:
        o = zlib.decompressobj(); r = o.decompress(d[i:])
        used = len(d) - i - len(o.unused_data)
        if o.eof and len(r) > 64:
            pre = d[max(0, i-32):i]
            open(os.path.join(out, '%04d.bin' % n), 'wb').write(r)
            idx.append({'n': n, 'off': i, 'comp': used, 'len': len(r), 'pre': pre.hex()})
            n += 1; i += used; continue
    except zlib.error: pass
    i += 1
json.dump(idx, open(os.path.join(out, 'idx.json'), 'w'))
print('bloques', n)
for e in idx[:12]: print(e)
print('total descomprimido', sum(e['len'] for e in idx))
