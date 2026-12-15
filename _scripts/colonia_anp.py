#!/usr/bin/env python3
"""Grilla de alta resolución del puerto de Colonia con las batimetrías de la ANP (pedido de Marto 15/12/2026).
Fuentes: Plano 26057 Puerto Deportivo (29/10/2026) y 26018 Puerto Comercial (05/2026), monohaz 200 kHz, 1:750 —
sondajes leídos de la imagen (anp_glifos.py → anp_sondajes.py → anp_filtro.py).
Cero: "0 del mareógrafo ANP Puerto Colonia". Contra la SOHMA 52 en fondo natural 0–4 m: diferencia mediana −0,1…+0,2 m
→ se toma igual al plano de reducción de Colonia (ref 'colonia') y se resta 0,1 m por seguridad.
Solo celdas a ≤ 1,8× el espaciado de un sondaje (sin extrapolar); el resto −128 → ahí sigue mandando la grilla SOHMA.
La ANP aclara que el plano es informativo y no apto para navegación: se cita en 'fuente'."""
import json, base64
import numpy as np
from scipy.interpolate import griddata
from scipy.spatial import cKDTree
W, S, E, N, CEL = -57.8562, -34.4822, -57.8352, -34.4655, 0.00007
cols, rows = int(round((E - W) / CEL)), int(round((N - S) / CEL))
lon = W + (np.arange(cols) + 0.5) * CEL; lat = N - (np.arange(rows) + 0.5) * CEL
LO, LA = np.meshgrid(lon, lat)
out = np.full((rows, cols), np.nan)
for nom, dmax in (('comercial', 18), ('deportivo', 14)):  # el deportivo (más nuevo) pisa al comercial
    sd = json.load(open(f'datos/sondajes_anp_{nom}.json'))['sondajes']
    P = np.array([[s['lon'], s['lat']] for s in sd]); z = np.array([s['z'] for s in sd])
    g = griddata(P, z, (LO, LA), method='linear')
    esc = np.array([92000, 111000])
    d, _ = cKDTree(P * esc).query(np.c_[LO.ravel(), LA.ravel()] * esc)
    g[(d.reshape(LO.shape) > dmax)] = np.nan
    out = np.where(np.isnan(g), out, g)
from scipy import ndimage
lab, n = ndimage.label(~np.isnan(out)); tam = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
out[np.isin(lab, 1 + np.nonzero(tam < 25)[0])] = np.nan  # islotes sueltos (lecturas aisladas)
q = np.where(np.isnan(out), -128, np.clip(np.floor((out - 0.1) * 10), 0, 126)).astype(np.int8)
o = {'medida': True, 'w': W, 's': S, 'e': E, 'n': N, 'cols': cols, 'rows': rows, 'ref': 'colonia',
     'unidad': 'decimetros al plano de reduccion de Colonia (≈ 0 del mareógrafo ANP), -128 sin dato',
     'fuente': 'ANP Uruguay, batimetrías Puerto Deportivo (29/10/2026) y Comercial (05/2026) de Colonia, 1:750 — informativas, no aptas para navegación según la ANP',
     'b64': base64.b64encode(q.tobytes()).decode()}
json.dump(o, open('docs/datos/profundidad_colonia_anp.json', 'w'), separators=(',', ':'))
v = q[q > -128] / 10
print(f'grilla {cols}x{rows}; con dato {len(v)}; min {v.min()} max {v.max()}; {len(json.dumps(o))//1024} KB')
from PIL import Image
im = np.zeros((rows, cols, 3), np.uint8) + 230
pal = [(255, 120, 120), (255, 190, 120), (250, 240, 140), (160, 230, 160), (120, 200, 255), (60, 130, 230)]
for i, (a, b) in enumerate(((0, 1), (1, 2), (2, 3), (3, 5), (5, 8), (8, 99))):
    im[(q > -128) & (q / 10 >= a) & (q / 10 < b)] = pal[i]
Image.fromarray(im).resize((cols * 3, rows * 3), Image.NEAREST).save('_trabajo/colonia_anp_control.png')
