#!/usr/bin/env python3
"""SOHMA 52 (27/12/2026), correr DESPUÉS de sohma52_vector.py y sohma52_revision.py:
1) saca 4 «tierras» falsas: rótulos y boyas de la carta leídos como tierra (Martín Fierro/boya N° 1, Bajo Garnet, Helios, Aníbal Alberto);
   quedan como agua con la MENOR profundidad de alrededor (los naufragios están aparte, en peligros.json)
2) aviso SOHMA 41/2021: en 34°28,58' S 57°52,47' W el 6,2 pasa a 4,4 (se aplica en el punto y en el 6,2 impreso al lado, a ~125 m)
Se puede correr más de una vez. Después: subir_protegido.py carta_colonia.geojson profundidad_colonia.json sondajes.json"""
import base64, json, math, pathlib
import numpy as np
from shapely.geometry import shape, Point
R = pathlib.Path(__file__).resolve().parent.parent; A = R / 'docs/datos'
FALSAS = {'Martín Fierro / N° 1': (-34.4767, -57.89404), 'N° 1 (seca)': (-34.47681, -57.89502), 'Bajo Garnet': (-34.48352, -57.89598),
          'Helios': (-34.45595, -57.9003), 'Helios (seca)': (-34.45598, -57.89957), 'Aníbal Alberto': (-34.47405, -57.81207)}
AVISO, SESENTAYDOS = (-(34 + 28.58 / 60), -(57 + 52.47 / 60)), (-34.47636, -57.87323)
c = json.loads((A / 'carta_colonia.geojson').read_text()); g = json.loads((A / 'profundidad_colonia.json').read_text())
q = np.frombuffer(base64.b64decode(g['b64']), np.int8).reshape(g['rows'], g['cols']).copy(); q0 = q.copy()
dx, dy = (g['e'] - g['w']) / g['cols'], (g['n'] - g['s']) / g['rows']
LO, LA = g['w'] + (np.arange(g['cols']) + .5) * dx, g['n'] - (np.arange(g['rows']) + .5) * dy
KX, KY = 91770, 110540
nuevas, zonas = [], []
for f in c['features']:
    p = f['properties']; s = shape(f['geometry'])
    if p.get('z') in ('tierra', 'seca') and s.geom_type == 'Polygon' and s.area * 1.02e10 < 15000:
        n = next((n for n, (la, lo) in FALSAS.items() if math.hypot((s.centroid.y - la) * KY, (s.centroid.x - lo) * KX) < 25), None)
        if n: zonas.append((n, s)); f = {**f, 'properties': {**p, 'z': 'agua'}}; print('tierra falsa → agua:', n, round(s.area * 1.02e10), 'm²')
    nuevas.append(f)
c['features'] = nuevas
malas = np.zeros_like(q, bool)
for n, s in zonas:
    b = s.buffer(.0004)
    for r in np.nonzero(abs(LA - s.centroid.y) < .003)[0]:
        for k in np.nonzero(abs(LO - s.centroid.x) < .004)[0]:
            if q[r, k] < 0 and b.contains(Point(LO[k], LA[r])): malas[r, k] = True
for r, k in zip(*np.nonzero(malas)):
    for m in range(1, 8):
        v = [q0[i, j] for i in range(r - m, r + m + 1) for j in range(k - m, k + m + 1) if q0[i, j] >= 0 and not malas[i, j]]
        if len(v) >= 3: q[r, k] = min(v); break
print('celdas rellenadas:', int(malas.sum()), sorted(set(q[malas].tolist())))
y, x = np.meshgrid(LA, LO, indexing='ij'); cerca = np.zeros_like(malas)
for t in np.linspace(0, 1, 6):
    la, lo = AVISO[0] + t * (SESENTAYDOS[0] - AVISO[0]), AVISO[1] + t * (SESENTAYDOS[1] - AVISO[1]); cerca |= np.hypot((y - la) * KY, (x - lo) * KX) < 75
b = cerca & (q > 44); q[b] = 44; print('aviso 41/2021: celdas bajadas a 4,4:', int(b.sum()))
g['b64'] = base64.b64encode(q.tobytes()).decode()
S = json.loads((A / 'sondajes.json').read_text())
S['sohma'] = [s for s in S['sohma'] if not (s[2] == 6.2 and math.hypot((s[0] - SESENTAYDOS[0]) * KY, (s[1] - SESENTAYDOS[1]) * KX) < 60)]
if not any(s[2] == 4.4 and abs(s[0] - AVISO[0]) < 1e-4 and abs(s[1] - AVISO[1]) < 1e-4 for s in S['sohma']): S['sohma'].append([round(AVISO[0], 5), round(AVISO[1], 5), 4.4])
(A / 'carta_colonia.geojson').write_text(json.dumps(c, ensure_ascii=False, separators=(',', ':')))
(A / 'profundidad_colonia.json').write_text(json.dumps(g)); (A / 'sondajes.json').write_text(json.dumps(S, ensure_ascii=False, separators=(',', ':')))
print('fuera de esas zonas no cambió nada:', bool(((q == q0) | malas | b).all()))
