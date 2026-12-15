#!/usr/bin/env python3
"""Sondajes de las batimetrías de la ANP (Uruguay) leídos de la imagen del PDF (pedido de Marto 15/12/2026).
Plano 26057 Puerto Deportivo Colonia (29/10/2026) y 26018 Puerto Comercial Colonia (14–16/05/2026), 1:750, 150 dpi,
SIRGAS-ROU98 UTM 21S (≈ WGS84 / EPSG:32721), sondas al 0 del mareógrafo ANP Puerto Colonia.

Método: componentes oscuras (<110) → dos tamaños (enteros h≈15, decimales h≈11) → k-means por tamaño, grupos identificados a
ojo (BIG/SMALL de cada plano) → decimal = dígito chico 11 px más abajo y 0–7 px a la derecha del entero; entero solo = ,0.
Georreferencia: marcas de la grilla UTM del margen (detectadas al píxel) → ajuste lineal.
Uso: python3 _scripts/anp_sondajes.py PLANO.png glifos.json salida.json X0px E0 Y0px N0 px_por_m oy_min oy_max
     (glifos.json con 'd' asignado; deportivo: 559.5 421500 285.5 6185900 7.87333 -5 -3 · comercial: 675.5 422000 351.5 6185000 3.375 -10 -6)
Enteros de varias cifras (10, 11, 12 m): dígitos grandes contiguos en la misma línea."""
import json, sys, subprocess
from collections import defaultdict
png, gj, sal, x0, e0, y0, n0, ppm, oy0, oy1 = sys.argv[1], sys.argv[2], sys.argv[3], *map(float, sys.argv[4:11])
G = json.load(open(gj))
smalls = [x for x in G if not x['big'] and x.get('d') is not None]
cel = defaultdict(list)
for i, s in enumerate(smalls): cel[(s['y'] // 40, s['x'] // 40)].append(i)
usados, out = set(), []
bigs = sorted([b for b in G if b['big'] and b.get('d') is not None], key=lambda b: ((b['y'] + b['h']) // 6, b['x']))
corridas, cur = [], []
for b in bigs:  # dígitos grandes contiguos = un número de varias cifras
    if cur and abs(b['y'] + b['h'] - cur[-1]['y'] - cur[-1]['h']) <= 3 and -1 <= b['x'] - (cur[-1]['x'] + cur[-1]['w']) <= 4: cur.append(b)
    else:
        if cur: corridas.append(cur)
        cur = [b]
if cur: corridas.append(cur)
for run in corridas:
    b = run[-1]; dec = None
    for dy in (0, 1):
        for dx in (0, 1):
            for i in cel[(b['y'] // 40 + dy, b['x'] // 40 + dx)]:
                s = smalls[i]; ox = s['x'] - (b['x'] + b['w']); oy = s['y'] - (b['y'] + b['h'])  # decimal: arriba del chico vs base del grande
                if -1 <= ox <= 7 and oy0 <= oy <= oy1 and i not in usados: dec = i
    z = int(''.join(str(r['d']) for r in run)) + (smalls[dec]['d'] / 10 if dec is not None else 0)
    if dec is not None: usados.add(dec)
    x1 = (smalls[dec]['x'] + smalls[dec]['w']) if dec is not None else b['x'] + b['w']
    cx, cy = (run[0]['x'] + x1) / 2, b['y'] + b['h'] / 2
    out.append((cx, cy, round(z, 1)))
E = [e0 + (cx - x0) / ppm for cx, cy, z in out]; N = [n0 - (cy - y0) / ppm for cx, cy, z in out]
r = subprocess.run(['gdaltransform', '-s_srs', 'EPSG:32721', '-t_srs', 'EPSG:4326'], input='\n'.join(f'{e} {n}' for e, n in zip(E, N)),
                   capture_output=True, text=True).stdout.split('\n')
res = [{'lat': round(float(l.split()[1]), 7), 'lon': round(float(l.split()[0]), 7), 'z': z, 'px': round(cx), 'py': round(cy)}
       for (cx, cy, z), l in zip(out, r) if l.strip()]
json.dump({'fuente': png, 'cero': '0 del mareógrafo ANP Puerto Colonia', 'sondajes': res}, open(sal, 'w'))
print(len(res), 'sondajes; sin decimal:', len(corridas) - len(usados))
