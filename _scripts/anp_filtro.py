#!/usr/bin/env python3
"""Limpia sondajes ANP leídos por imagen: descarta los que discrepan con la mediana de sus 24 vecinos
(|z − mediana| > max(0,8 m; 20 %)) y los bajos imposibles junto a agua honda. Uso: anp_filtro.py sondajes.json"""
import json, sys
import numpy as np
from scipy.spatial import cKDTree
f = sys.argv[1]; d = json.load(open(f)); S = d.get('crudos') or d['sondajes']
xy = np.array([[s['lon'] * 92000, s['lat'] * 111000] for s in S]); z = np.array([s['z'] for s in S])
dist, idx = cKDTree(xy).query(xy, k=25)
med = np.median(z[idx[:, 1:]], 1)
ok = np.abs(z - med) <= np.maximum(0.8, 0.2 * med)
# donde los números del plano se tocan (agua de 10–12 m) salen '1,0' y '0,x' falsos que pueden ser mayoría:
# < 2,5 m con un ≥ 9,5 m a menos de 20 m es imposible en este fondo → fuera
t = cKDTree(xy)
for i in np.nonzero(z < 2.5)[0]:
    if any(z[j] >= 9.5 for j in t.query_ball_point(xy[i], 20)): ok[i] = False
d['crudos'] = S; d['sondajes'] = [s for s, o in zip(S, ok) if o]
json.dump(d, open(f, 'w'))
print(f, len(S), '→', len(d['sondajes']), 'descartados', int((~ok).sum()))
