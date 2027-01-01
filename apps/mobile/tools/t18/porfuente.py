# Decimoctava prueba: los píxeles vacíos de la pasada principal según la fuente (fotos de imagen.mjs con los juegos fpq y fpr,
# en ese orden, dt=0 png=1), en la carpeta actual
import glob,re,sys
import numpy as np
from PIL import Image
sys.stdout.reconfigure(encoding='utf-8')
T={}
for p in sorted(glob.glob('*-b.png')):
    f,at,v=re.match(r'(\w+)-(.+)-(\d)-0-b\.png',p).groups()
    T.setdefault(f,{}).setdefault(at,{})[v]=np.asarray(Image.open(p).convert('RGB')).astype(np.int64).sum((0,1))/1e6
for f,L in T.items():
    a=np.mean([V['1'] for V in L.values()],0); b=np.mean([V['2'] for V in L.values()],0)
    print(f, ' | '.join('%s: %.2f vacíos de %.2f Mpx (%.0f %%)'%(n,x,y,100*x/y) for n,x,y in zip(('un canal','capa','baja'),a,b)))
