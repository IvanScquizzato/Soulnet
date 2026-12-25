# Las zonas donde difieren dos capturas en más de 3 niveles (bloques de 16 px juntados), y un recorte de la peor
import sys, numpy as np
from PIL import Image
def zonas(a,b,out=None,lim=3):
    A=np.asarray(Image.open(a).convert('RGB')).astype(int);B=np.asarray(Image.open(b).convert('RGB')).astype(int)
    D=np.abs(A-B).max(2); h=np.bincount(np.minimum(D.ravel(),100),minlength=101)
    ys,xs=np.where(D>lim); r=[]
    seen={}
    for y,x in zip(ys//24,xs//24): seen.setdefault((y,x),0); seen[(y,x)]+=1
    todo=set(seen)
    while todo:
        q=[todo.pop()]; c=[]
        while q:
            p=q.pop(); c.append(p)
            for dy in(-1,0,1):
                for dx in(-1,0,1):
                    n=(p[0]+dy,p[1]+dx)
                    if n in todo: todo.remove(n); q.append(n)
        y0=min(p[0] for p in c)*24;x0=min(p[1] for p in c)*24;y1=max(p[0] for p in c)*24+24;x1=max(p[1] for p in c)*24+24
        r.append((sum(seen[p] for p in c),x0,y0,x1,y1,int(D[y0:y1,x0:x1].max())))
    r.sort(reverse=True)
    print(b.split('/')[-1],'>0',int((D>0).sum()),'>1',int((D>1).sum()),'>3',int((D>3).sum()),r[:5])
    if out and r:
        _,x0,y0,x1,y1,_=r[0]; x0=max(0,x0-20);y0=max(0,y0-20);x1=min(1080,x1+20,x0+420);y1=min(2400,y1+20,y0+420)
        S=[Image.fromarray(np.clip(M[y0:y1,x0:x1],0,255).astype('uint8')).resize(((x1-x0)*2,(y1-y0)*2),0) for M in(A,B,D[...,None].repeat(3,2)*6)]
        W=Image.new('RGB',(sum(s.width for s in S)+20,S[0].height)); x=0
        for s in S: W.paste(s,(x,0)); x+=s.width+10
        W.save(out)
if __name__=='__main__': zonas(sys.argv[1],sys.argv[2],sys.argv[3] if len(sys.argv)>3 else None)
