# La estructura de un bloque de la caché: secciones (tipo, lugar, largo) y, en cada shader (tipo 2), su tabla de partes.
import struct, sys, glob, collections
def u32(d, o): return struct.unpack_from('<I', d, o)[0]
def secciones(d):
    if u32(d, 0) != 0xb10bcace: return None
    n = u32(d, 8); h = u32(d, 12); out = []
    for k in range(n):
        o = h + 32 * k
        out.append(struct.unpack_from('<8I', d, o))
    return out
def tabla(d, base):
    # entradas de 5 enteros (id, lugar, largo, cuantos, paso) desde base + 0x34
    t = {}; o = base + 0x34 - 0x4
    k = 0
    # buscar el principio: id 0 seguido de id 1 a 20 bytes
    for s in range(0x20, 0x60, 4):
        if u32(d, base + s) == 0 and u32(d, base + s + 20) == 1 and u32(d, base + s + 40) == 2:
            o = base + s; break
    while u32(d, o) == k and k < 80:
        t[k] = struct.unpack_from('<4I', d, o + 4); o += 20; k += 1
    return t
if __name__ == '__main__':
    d = open(sys.argv[1], 'rb').read()
    for s in secciones(d):
        print([hex(x) for x in s])
        if s[0] == 2:
            b = s[1]
            print('   cab', ' '.join('%08x' % u32(d, b + 4*i) for i in range(16)))
            for i, e in tabla(d, b).items():
                if e[1]: print('   ', i, [hex(x) for x in e])
