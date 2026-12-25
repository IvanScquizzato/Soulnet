# Resume las capturas Trace de Snapdragon Profiler exportadas a CSV: ms de GPU por cuadro, por pasada y por etapa.
#   python tools/t3/etapas.py trace-A.csv trace-B.csv
import csv,collections,statistics as st,bisect,re
def kind(x):
    if '[2048, 1024]' in x: return 'suave (desenfoque en vivo)'
    if '[1024, 2048]' in x: return 'baja resolucion'
    if '[2176, 2432]' in x: return 'capas'
    if '[1080, 2400]' in x: return 'principal'
    return x
for f in __import__('sys').argv[1:]:
    T=collections.defaultdict(list)
    for r in csv.DictReader(open(f,encoding='utf-8-sig',errors='replace'),skipinitialspace=True): T[r['Track']].append((int(r['TimestampStart']),int(r['TimestampEnd']),r['Block Name'],r['Extra Data']))
    S=sorted(T['Surfaces']); st0=[s[0] for s in S]; fr=sorted(x[0] for x in T['Frame']); N=len(fr)
    agg=collections.defaultdict(lambda: collections.Counter()); cnt=collections.Counter(); mode=collections.defaultdict(collections.Counter)
    per=collections.defaultdict(float); perk=collections.defaultdict(lambda: collections.defaultdict(float))
    for s in S:
        k=kind(s[2]); d=(s[1]-s[0])/1000; agg[k]['TOTAL']+=d; cnt[k]+=1
        fi=int(re.search(r'Frame Index: (\d+)',s[3]).group(1)); per[fi]+=d; perk[fi][k]+=d
        mode[k][re.search(r'Number of Bins: (\d+)',s[3]).group(1)+' '+re.search(r'Render Mode: (\w+)',s[3]).group(1)]+=1
    binms=collections.defaultdict(list)
    for t in ['Binning','Render','GMEM Load Color','GMEM Store Color','Blit']:
        for a,b,n,_ in T[t]:
            i=bisect.bisect_right(st0,a)-1
            k=kind(S[i][2]) if i>=0 and a<=S[i][1] else 'fuera'
            agg[k][t]+=(b-a)/1000
            if t=='Render' and k=='principal': binms[i].append((b-a)/1000)
    print('==',f,N)
    for k,c in agg.items(): print(f"{k:28} /fr {cnt[k]/N:.2f}",{t:round(v/N,3) for t,v in c.items()},mode[k].most_common(3))
    v=sorted(per.values()); print('GPU/cuadro mean %.2f med %.2f p95 %.2f max %.2f >16.7: %.0f%%'%(st.mean(v),st.median(v),v[int(.95*len(v))],v[-1],100*sum(x>16.67 for x in v)/len(v)))
    for k in agg:
        if k!='fuera': w=sorted(perk[i].get(k,0) for i in perk); print('   ',k,'med',round(st.median(w),2),'p95',round(w[int(.95*len(w))],2))
    span=(fr[-1]-fr[0])/1e6; print('fps %.1f; esperados %.0f; faltan %.0f (%.1f%%)'%((N-1)/span,span*60,span*60-(N-1),100*(1-(N-1)/(span*60))))
    L=[b for b in binms.values() if len(b)==20]; print('bins con 20:',len(L),'media por mosaico',[round(st.mean(b[i] for b in L),2) for i in range(20)] if L else collections.Counter(len(b) for b in binms.values()).most_common(3))
    g=collections.Counter(); 
    # parejo en el tiempo?
    q=sorted(per); h=len(q)//5; print('por quinto',[round(st.mean(per[i] for i in q[j*h:(j+1)*h]),2) for j in range(5)])
    b=collections.Counter(); 
    for a,_,_,_ in T['Blit']: b[bisect.bisect_right(fr,a)]+=1
    print('blits por cuadro',collections.Counter(b.values()).most_common(4))
