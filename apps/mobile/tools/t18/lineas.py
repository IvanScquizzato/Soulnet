# Paso de CPU, instrucción por instrucción: en qué líneas del código cae el tiempo propio de nuestras funciones.
# lineas.py <archivo.data> [función, o * para todas] [n] [asm]
import sys, collections, os, re, subprocess, json
sys.path.insert(0,'C:/Android/sdk/ndk/27.1.12297006/simpleperf')
sys.stdout.reconfigure(encoding='utf-8')
from simpleperf_report_lib import ReportLib
f=sys.argv[1]; fn=sys.argv[2] if len(sys.argv)>2 else '*'; N=int(sys.argv[3]) if len(sys.argv)>3 else 40
asm=len(sys.argv)>4 and sys.argv[4]=='asm'
LIB=os.environ.get('LIB','C:/sn/apps/mobile/node_modules/@shopify/react-native-skia/android/build/intermediates/cxx/RelWithDebInfo/5u2pu376/obj/arm64-v8a/librnskia.so')
BIN='C:/Android/sdk/ndk/27.1.12297006/toolchains/llvm/prebuilt/windows-x86_64/bin/'
L=ReportLib(); L.SetRecordFile(f); L.SetSymfs(os.path.join(os.path.dirname(os.path.abspath(f)),'binary_cache'))
A=collections.Counter(); S={}; tot=0
while True:
    s=L.GetNextSample()
    if not s: break
    if s.thread_comm!='sn.render': continue
    c=L.GetCallChainOfCurrentSample()
    if not any('cuadro18' in c.entries[i].symbol.symbol_name for i in range(c.nr)): continue
    tot+=s.period
    y=L.GetSymbolOfCurrentSample()
    if 'librnskia' not in y.dso_name: continue
    A[y.vaddr_in_file]+=s.period; S[y.vaddr_in_file]=y.symbol_name
dirs=sorted(A)
r=subprocess.run([BIN+'llvm-symbolizer.exe','--obj='+LIB,'--output-style=JSON','--inlines'],input='\n'.join(hex(a) for a in dirs),capture_output=True,text=True,encoding='utf-8')
inf=[json.loads(x) for x in r.stdout.splitlines() if x.strip()]
def corto(s): return re.sub(r'\(.*$','',re.sub(r'\bsnfeed::|std::__ndk1::|VkR::','',s)) if s else '?'
porl=collections.Counter(); porf=collections.Counter()
for a,x in zip(dirs,inf):
    q=x.get('Symbol') or [{}]
    pila=[(corto(z.get('FunctionName','')),os.path.basename(z.get('FileName','')),z.get('Line',0)) for z in q]
    # (la línea nuestra más de adentro; lo de la biblioteca estándar se cuenta en quien la llama)
    k=next((i for i,z in enumerate(pila) if z[1].startswith('Spike')),0)
    raiz=pila[-1][0]
    for i in range(len(pila)):
        if pila[i][1].startswith('Spike'): porf[pila[i][0]]+=A[a]
    if fn!='*' and not any(fn in z[0] for z in pila): continue
    porl[(pila[k][1],pila[k][2],raiz)]+=A[a]
if asm:
    for a in sorted(A,key=lambda a:-A[a])[:N]:
        if fn=='*' or fn in S[a]: print('%5.2f %%  %x  %s'%(100*A[a]/tot,a,corto(S[a])))
    sys.exit()
src={}
def linea(fi,n):
    for D in (os.environ.get('SRC','C:/sn/apps/mobile/native/skia'),):
        p=D+'/'+fi
        if fi not in src: src[fi]=open(p,encoding='utf-8',errors='replace').read().split('\n') if os.path.exists(p) else []
    v=src[fi]; return v[n-1].strip()[:130] if 0<n<=len(v) else ''
su=sum(porl.values()); print('%s: %.2f %% del cuadro'%(fn,100*su/tot))
for (fi,n,raiz),v in porl.most_common(N): print('%5.2f %%  %s:%d  %s'%(100*v/tot,fi,n,linea(fi,n)))
