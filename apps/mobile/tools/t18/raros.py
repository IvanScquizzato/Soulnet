# Decimoctava prueba: las fotos con píxeles raros de una corrida de imagen.mjs guardada.   python raros.py <archivo.json> [mínimo de px con más de 3]
import json, sys
sys.stdout.reconfigure(encoding='utf-8')
R = json.load(open(sys.argv[1], encoding='utf-8')); m = int(sys.argv[2]) if len(sys.argv) > 2 else 3
for f, r in R.items():
    V = r['lugares'][0]['r'][0]['vars']
    for l in r['lugares']:
        for x in l['r']:
            for q in x.get('filas', []):
                if q[4] >= m or q[6] > 20: print(f, l['at'], V[q[0]], 'dt', q[1], '>1', q[3], '>3', q[4], '>8', q[5], 'máx', q[6], 'caja', q[8:])
