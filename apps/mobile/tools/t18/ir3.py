# Desensamblador del código del Adreno 6xx (ir3), escrito para la decimoctava prueba.
# Lee los binarios que deja el driver del celular en la caché de pipelines (vkpipe.cache). Los campos de cada instrucción
# son los que documenta Mesa (instr-a3xx.h / ir3-cat*.xml).
import struct, sys
TY = ['f16', 'f32', 'u16', 'u32', 's16', 's32', 'u8', 's8']
HALF = {0, 2, 4, 6, 7}
CAT0 = {0:'nop',1:'br',2:'jump',3:'call',4:'ret',5:'kill',6:'end',7:'emit',8:'cut',9:'chmask',10:'chsh',11:'flow_rev',16:'bkt',17:'stks',18:'stkr',19:'xset',20:'xclr',21:'getone',22:'dbg',23:'shps',24:'shpe',29:'predt',30:'predf',31:'prede'}
CAT2 = {0:'add.f',1:'min.f',2:'max.f',3:'mul.f',4:'sign.f',5:'cmps.f',6:'absneg.f',7:'cmpv.f',9:'floor.f',10:'ceil.f',11:'rndne.f',12:'rndaz.f',13:'trunc.f',16:'add.u',17:'add.s',18:'sub.u',19:'sub.s',20:'cmps.u',21:'cmps.s',22:'min.u',23:'min.s',24:'max.u',25:'max.s',26:'absneg.s',28:'and.b',29:'or.b',30:'not.b',31:'xor.b',33:'cmpv.u',34:'cmpv.s',48:'mul.u24',49:'mul.s24',50:'mull.u',51:'bfrev.b',52:'clz.s',53:'clz.b',54:'shl.b',55:'shr.b',56:'ashr.b',57:'bary.f',58:'mgen.b',59:'getbit.b',60:'setrm',61:'cbits.b',62:'shb',63:'msad'}
CAT3 = {0:'mad.u16',1:'madsh.u16',2:'mad.s16',3:'madsh.m16',4:'mad.u24',5:'mad.s24',6:'mad.f16',7:'mad.f32',8:'sel.b16',9:'sel.b32',10:'sel.s16',11:'sel.s32',12:'sel.f16',13:'sel.f32',14:'sad.s16',15:'sad.s32'}
CAT4 = {0:'rcp',1:'rsq',2:'log2',3:'exp2',4:'sin',5:'cos',6:'sqrt',9:'hrsq',10:'hlog2',11:'hexp2'}
CAT5 = {0:'isam',1:'isaml',2:'isamm',3:'sam',4:'samb',5:'saml',6:'samgq',7:'getlod',8:'conv',9:'convm',10:'getsize',11:'getbuf',12:'getpos',13:'getinfo',14:'dsx',15:'dsy',16:'gather4r',17:'gather4g',18:'gather4b',19:'gather4a',20:'samgp0',21:'samgp1',22:'samgp2',23:'samgp3',24:'dsxpp.1',25:'dsypp.1',26:'rgetpos',27:'rgetinfo'}
CAT6 = {0:'ldg',1:'ldl',2:'ldp',3:'stg',4:'stl',5:'stp',6:'ldib',7:'g2l',8:'l2g',9:'prefetch',10:'ldlw',11:'stlw',14:'resfmt',15:'resinfo',16:'atomic.add',17:'atomic.sub',18:'atomic.xchg',19:'atomic.inc',20:'atomic.dec',21:'atomic.cmpxchg',22:'atomic.min',23:'atomic.max',24:'atomic.and',25:'atomic.or',26:'atomic.xor',27:'ldgb',29:'stib',30:'ldc',31:'ldlv'}
COND = ['lt','le','gt','ge','eq','ne','6','7']
FLUT = {0:'0.0',1:'0.5',2:'1.0',3:'2.0',4:'e',5:'pi',6:'1/pi',7:'1/log2(e)',8:'log2(e)',9:'1/log2(10)',10:'log2(10)',11:'4.0'}
XYZW = 'xyzw'
def reg(n, half=False):
    r, c = n >> 2, n & 3
    if r == 61 : return ('a1.' if c == 1 else 'a0.') + ('x' if c < 2 else XYZW[c])
    if r == 62: return 'p0.' + XYZW[c]
    return ('hr' if half else 'r') + str(r) + '.' + XYZW[c]
def con(n, half=False): return ('hc' if half else 'c') + str(n >> 2) + '.' + XYZW[n & 3]
def s11(v): return v - 2048 if v & 1024 and False else (v - 2048 if v >= 1024 else v)
def msrc(v, half, r, isf):
    # 16 bits de cat2/cat4: 0-10 valor, 11 relativo, 12 constante, 13 inmediato, 14 neg, 15 abs
    neg, ab = (v >> 14) & 1, (v >> 15) & 1
    if v & (1 << 13):
        # (13 y 11: un decimal de la tabla; 13 solo: un entero de 11 bits con signo)
        s = '(' + FLUT.get(v & 0x3FF, 'flut%d' % (v & 0x3FF)) + ')' if v & (1 << 11) else str(s11(v & 0x7FF))
    elif v & (1 << 12):  s = con(v & 0xFFF, half)
    elif v & (1 << 11): s = ('c' if v & (1 << 10) else 'r') + '<a0.x + %d>' % ((v & 0x3FF) - (1024 if v & 0x200 else 0))
    else:
        s = reg(v & 0xFF, half)
        if v & (1 << 10): s = '(last)' + s
    if ab: s = '|' + s + '|'
    if neg: s = '-' + s
    return ('(r)' if r else '') + s
def m3src(v, half, neg, r):
    # 13 bits de cat3
    if v & (1 << 12): s = con(v & 0xFFF, half)
    elif v & (1 << 11): s = ('c' if v & (1 << 10) else 'r') + '<a0.x + %d>' % ((v & 0x3FF) - (1024 if v & 0x200 else 0))
    else:
        s = reg(v & 0xFF, half)
        if v & (1 << 10): s = '(last)' + s
    return ('(r)' if r else '') + ('-' if neg else '') + s
class I: pass
def dec(w):
    lo, hi = w & 0xFFFFFFFF, w >> 32
    i = I(); i.w = w; cat = hi >> 29; i.cat = cat
    i.jp = (hi >> 27) & 1; i.sy = (hi >> 28) & 1; i.ss = (hi >> 12) & 1 if cat != 5 else 0
    i.rpt = 0; i.nop = 0; i.dst = None; i.half = False; i.txt = ''; i.op = '?'; i.srcs = []
    if cat == 0:
        opc = ((hi >> 23) & 15) | (((hi >> 17) & 1) << 4)
        i.op = CAT0.get(opc, 'cat0.%d' % opc); i.rpt = (hi >> 8) & 7
        im = lo - (1 << 32) if lo & 0x80000000 else lo
        i.imm = im
        if i.op == 'br':
            bt = (hi >> 5) & 7; nm = ['br','brao','braa','brac.%d' % (hi & 31),'bany','ball','brax','br7'][bt]
            c0 = ('!' if (hi >> 20) & 1 else '') + 'p0.' + XYZW[(hi >> 21) & 3]
            i.op = nm.split('.')[0]; i.txt = nm + ' ' + c0 + ((', ' + ('!' if (hi >> 13) & 1 else '') + 'p0.' + XYZW[(hi >> 14) & 3]) if bt in (1, 2) else '') + ', #%d' % im
        elif i.op == 'jump' or i.op in ('shps','bkt','getone','predt','predf','call'): i.txt = i.op + ' #%d' % im
        elif i.op == 'kill': i.txt = 'kill ' + ('!' if (hi >> 20) & 1 else '') + 'p0.' + XYZW[(hi >> 21) & 3]
        else: i.txt = i.op
    elif cat == 1:
        i.rpt = (hi >> 8) & 7; dt = (hi >> 14) & 7; st = (hi >> 18) & 7; op2 = (hi >> 25) & 3
        srr = (hi >> 11) & 1
        d = hi & 0xFF
        i.dst = (d, dt in HALF); i.half = dt in HALF
        i.op = ['mov' if dt == st else 'cov', 'mov.op1', 'swz', 'movmsk'][op2]
        if (hi >> 22) & 1:
            if st == 1: s = '%g' % struct.unpack('<f', struct.pack('<I', lo))[0]
            elif st == 0: s = 'h(0x%x)' % lo
            else: s = str(lo if st in (2, 3, 6) else (lo - (1 << 32) if lo & 0x80000000 else lo))
            if st == 3 and lo > 65535: s = '0x%x' % lo
        elif (hi >> 21) & 1: s = con(lo & 0xFFF, st in HALF) if not (lo >> 11) & 1 else 'c<a0.x + %d>' % (lo & 0x3FF)
        elif lo & (1 << 11): s = ('c' if lo & (1 << 10) else 'r') + '<a0.x + %d>' % ((lo & 0x3FF) - (1024 if lo & 0x200 else 0))
        else: s = reg(lo & 0xFF, st in HALF)
        i.txt = '%s.%s%s %s, %s%s' % (i.op, TY[st], TY[dt], ('r<a0.x + %d>' % d) if (hi >> 17) & 1 else reg(d, dt in HALF), '(r)' if srr else '', s)
    elif cat == 2:
        i.rpt = (hi >> 8) & 3; sat = (hi >> 10) & 1; r1 = (hi >> 11) & 1; r2 = (hi >> 19) & 1
        full = (hi >> 20) & 1; opc = (hi >> 21) & 63; i.op = CAT2.get(opc, 'cat2.%d' % opc)
        dh = (hi >> 14) & 1; ei = (hi >> 15) & 1
        if i.rpt == 0: i.nop = r1 | (r2 << 1); r1 = r2 = 0
        half = not full
        d = hi & 0xFF
        i.dst = (d, half ^ bool(dh)) if (d >> 2) not in (61, 62) else (d, False)
        isf = opc < 16
        a = msrc(lo & 0xFFFF, half, r1, isf); b = msrc(lo >> 16, half, r2, isf)
        if i.op == 'bary.f':
            a = msrc(lo & 0xFFFF, False, r1, False)
            b = msrc(lo >> 16, False, r2, False)
        one = i.op in ('sign.f','absneg.f','floor.f','ceil.f','rndne.f','rndaz.f','trunc.f','not.b','absneg.s','bfrev.b','clz.s','clz.b','cbits.b','setrm')
        nm = i.op + ('.' + COND[(hi >> 16) & 7] if i.op.startswith('cmp') else '')
        i.half = half
        i.txt = '%s %s%s%s, %s%s' % (nm, '(sat)' if sat else '', '(ei)' if ei else '', reg(d, i.dst[1]), a, '' if one else ', ' + b)
    elif cat == 3:
        i.rpt = (hi >> 8) & 3; sat = (hi >> 10) & 1; r1 = (hi >> 11) & 1; opc = (hi >> 23) & 15
        i.op = CAT3[opc]; half = i.op.endswith('16'); dh = (hi >> 14) & 1
        a, c = lo & 0xFFFF, lo >> 16
        r2 = (a >> 15) & 1; r3 = (c >> 13) & 1
        if i.rpt == 0 : i.nop = r1 | (r2 << 1); r1 = r2 = 0
        d = hi & 0xFF; i.dst = (d, half ^ bool(dh)); i.half = half
        s2v = (hi >> 15) & 0xFF
        s2 = con(s2v, half) if (a >> 13) & 1 else reg(s2v, half)
        # (el segundo operando constante usa 8 bits)
        i.txt = '%s %s%s, %s, %s%s%s, %s' % (i.op, '(sat)' if sat else '', reg(d, i.dst[1]), m3src(a & 0x1FFF, half, (a >> 14) & 1, r1), '(r)' if r2 else '', '-' if (c >> 14) & 1 else '', s2, m3src(c & 0x1FFF, half, (c >> 15) & 1, r3))
    elif cat == 4:
        i.rpt = (hi >> 8) & 3; sat = (hi >> 10) & 1; r1 = (hi >> 11) & 1; full = (hi >> 20) & 1; opc = (hi >> 21) & 63
        i.op = CAT4.get(opc, 'cat4.%d' % opc); dh = (hi >> 14) & 1; half = not full; d = hi & 0xFF
        i.dst = (d, half ^ bool(dh)); i.half = half
        i.txt = '%s %s%s, %s' % (i.op, '(sat)' if sat else '', reg(d, i.dst[1]), msrc(lo & 0xFFFF, half, r1, True))
    elif cat == 5:
        opc = (hi >> 22) & 31; i.op = CAT5.get(opc, 'cat5.%d' % opc); d = hi & 0xFF; wm = (hi >> 8) & 15; ty = (hi >> 12) & 7
        fl = ''.join(n for b, n in ((16, '.3d'), (17, '.a'), (20, '.o'), (21, '.p'), (18, '.s')) if (hi >> b) & 1)
        s2en = (hi >> 19) & 1; full = lo & 1; s1, s2 = (lo >> 1) & 0xFF, (lo >> 9) & 0xFF
        i.dst = (d, ty in HALF); i.half = ty in HALF
        i.wm = wm
        ms = ''.join(XYZW[k] for k in range(4) if (wm >> k) & 1)
        if s2en:
            ex = 'bindless/s2en base=%d desc=%d s3=%s' % (((hi >> 15) & 1) | (((lo >> 19) & 3) << 1), lo >> 29, reg((lo >> 21) & 0xFF, True))
        else: ex = 's#%d, t#%d' % ((lo >> 21) & 15, lo >> 25)
        i.txt = '%s%s (%s)(%s)%s, %s, %s, %s' % (i.op, fl, TY[ty], ms, reg(d, i.half), reg(s1, not full), reg(s2, not full) if s2 else '-', ex)
    elif cat == 6:
        opc = (hi >> 22) & 31; i.op = CAT6.get(opc, 'cat6.%d' % opc)
        # (a6xx: la forma nueva lleva el opcode en 14-18 de la palabra baja)
        if (lo >> 14) & 31 and opc == 0 and (hi >> 20) == 0xC02:
            pass
        d = hi & 0xFF
        i.dst = (d, False)
        i.txt = '%s ? dst=%s lo=%08x hi=%08x' % (i.op, reg(d), lo, hi)
    elif cat == 7:
        opc = (hi >> 23) & 15
        i.op = {0:'bar',1:'fence',2:'sleep',3:'icinv',4:'dccln'}.get(opc, 'cat7.%d' % opc); i.txt = i.op + ' hi=%08x' % hi
    pre = ''
    if i.jp: pre += '(jp)'
    if i.sy: pre += '(sy)'
    if i.ss: pre += '(ss)'
    if cat < 5 and i.rpt: pre += '(rpt%d)' % i.rpt
    if i.nop: pre += '(nop%d)' % i.nop
    ul = {1: 13, 2: 13, 3: 13, 4: 13}.get(cat)
    if ul and (hi >> ul) & 1: pre += '(ul)'
    i.pre = pre
    return i
def lee(b): return [dec(w) for (w,) in struct.iter_unpack('<Q', b[:len(b) // 8 * 8])]
def corta(L):
    # hasta el último end (después hay relleno de nops)
    e = max([k for k, i in enumerate(L) if i.cat == 0 and i.op in ('end', 'chsh', 'chmask')] or [len(L) - 1])
    return L[:e + 1]
def cuenta(L):
    # instrucciones (1 por repetición), esperas y lo que más pesa
    c = dict(total=0, ciclos=0, nop=0, bary=0, sam=0, cat1=0, cat2=0, cat3=0, cat4=0, cat5=0, cat6=0, sy=0, ss=0, br=0)
    regs = 0
    for i in L:
        n = 1 + i.rpt
        if i.op == 'nop': c['nop'] += n; c['ciclos'] += n
        else:
            c['total'] += n; c['ciclos'] += n + i.nop; c['nop'] += i.nop
            if i.cat: c['cat%d' % i.cat] = c.get('cat%d' % i.cat, 0) + (n if i.cat != 5 else 1)
            if i.op == 'bary.f': c['bary'] += n
            if i.cat == 0 and i.op in ('br', 'jump', 'brao', 'braa', 'bany', 'ball'): c['br'] += 1
        c['sy'] += i.sy; c['ss'] += i.ss
        if i.dst and (i.dst[0] >> 2) < 48:
            r = i.dst[0] + (i.rpt if i.cat != 5 else (max(k for k in range(4) if (i.wm >> k) & 1) if i.wm else 0))
            regs = max(regs, (r >> 2) + 1 if not i.dst[1] else ((r >> 2) + 2) // 2)
    c['regs'] = regs
    return c
def texto(L): return '\n'.join('%4d  %-18s %s' % (k, i.pre, i.txt) for k, i in enumerate(L))
