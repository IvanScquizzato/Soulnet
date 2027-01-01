# Paso de CPU: resume un perfil de simpleperf del hilo de render. perfil.py <archivo.data> [propio|total|quien <función>] [n]
import sys, collections, os, re
sys.path.insert(0,'C:/Android/sdk/ndk/27.1.12297006/simpleperf')
sys.stdout.reconfigure(encoding='utf-8')
from simpleperf_report_lib import ReportLib
f=sys.argv[1]; que=sys.argv[2] if len(sys.argv)>2 else 'propio'
arg=sys.argv[3] if len(sys.argv)>3 else ''
BAJO=os.environ.get('BAJO','')  # (solo las muestras que pasan por esa función)
L=ReportLib(); L.SetRecordFile(f); L.SetSymfs(os.path.join(os.path.dirname(f),'binary_cache'))
def corto(s):
    s=re.sub(r'\bsnfeed::|std::__ndk1::|VkR::','',s)
    s=re.sub(r'\(.*$','',s) if '(' in s and not s.startswith('(') else s
    return s[:70]
P=collections.Counter(); T=collections.Counter(); Q=collections.Counter(); D=collections.Counter(); tot=0
while True:
    s=L.GetNextSample()
    if not s: break
    if s.thread_comm!='sn.render': continue
    e=s.period
    y=L.GetSymbolOfCurrentSample(); c=L.GetCallChainOfCurrentSample()
    n=corto(y.symbol_name); d=os.path.basename(y.dso_name.split('!')[-1])
    if d.startswith('[kernel') or 'kallsyms' in d: n='[kernel]'
    elif 'adreno' in d: n='[driver de la GPU]'
    pila=[n]+[corto(c.entries[i].symbol.symbol_name) for i in range(c.nr)]
    if BAJO and not any(BAJO in x for x in pila): continue
    tot+=e; P[n]+=e; D[d]+=e
    for x in set(pila): T[x]+=e
    if que=='quien' and arg in n:
        # (la primera función nuestra hacia arriba, y las dos que la llaman)
        k=next((i for i,x in enumerate(pila) if i and not re.match(r'scudo|malloc|free|operator|__aarch|@plt|unknown|\[|__|vector|void|pthread|allocator|std',x)),0)
        Q[' < '.join(pila[k:k+3])]+=e
print('por biblioteca:',', '.join('%s %.1f %%'%(k,100*v/tot) for k,v in D.most_common(8)))
R={'propio':P,'total':T,'quien':Q}[que]; N=int(sys.argv[4]) if len(sys.argv)>4 else int(arg) if arg.isdigit() else 45
ac=0
for k,v in R.most_common(N):
    ac+=v; print('%5.2f %%  %s%s'%(100*v/tot,('%5.1f  '%(100*ac/tot)) if que=='propio' else '',k))
