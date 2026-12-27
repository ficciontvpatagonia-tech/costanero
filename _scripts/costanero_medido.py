#!/usr/bin/env python3
"""Canal Costanero: baja la profundidad que muestra la app donde HAY MÁS DE DOS mediciones de ecosonda de Marto que dan menos agua
(Marto 27/12/2026). Solo BAJA: donde la app ya muestra lo mismo o menos, no se pinta. No toca el croquis de Kalfayan: es un archivo
aparte que manda sobre él en esos pedacitos.
Grupo = sondas ≥ DIF m por debajo de la app, encadenadas a ≤ CADENA m; zona = envolvente del grupo + BORDE m.
Valor de cada celda = la medición más cercana, o la más baja de las que estén a ≤ BORDE m.
Salida: docs/datos/profundidad_medida_costanero.json (cero H-118, protegido)"""
import base64, json, math
import numpy as np
from shapely.geometry import MultiPoint, Point
from comparar_sondas import R, app
DIF, CADENA, BORDE, CELDA, MINIMO = .15, 160, 40, 6, 3
KY = 110540; KX = 111320 * math.cos(math.radians(-34.462)); LA, LO = -34.46, -58.485
S = [(*((s['lon'] - LO) * KX, (s['lat'] - LA) * KY), s['prof_h118'], app(s['lat'], s['lon'])[0], s['hora'])
     for s in json.loads((R / 'batimetria/ecosonda.json').read_text())['sondas'] if -34.468 < s['lat'] < -34.456 and -58.49 < s['lon'] < -58.47]
baj = [s for s in S if s[3] is not None and s[2] - s[3] <= -DIF + .011]
grupos = []
for s in baj:
    j = [g for g in grupos if any(math.hypot(s[0] - o[0], s[1] - o[1]) <= CADENA for o in g)]
    grupos = [g for g in grupos if g not in j] + [[s] + [o for g in j for o in g]]
grupos = [g for g in grupos if len(g) >= MINIMO]
for g in grupos: print('grupo', len(g), 'días', sorted({s[4][:10] for s in g}), sorted(s[2] for s in g))
zonas = [MultiPoint([s[:2] for s in g]).convex_hull.buffer(BORDE) for g in grupos]
b = np.array([z.bounds for z in zonas]); x0, y0, x1, y1 = b[:, 0].min() - 12, b[:, 1].min() - 12, b[:, 2].max() + 12, b[:, 3].max() + 12
C, F = math.ceil((x1 - x0) / CELDA), math.ceil((y1 - y0) / CELDA); x1, y0 = x0 + C * CELDA, y1 - F * CELDA
q = np.full((F, C), -128, np.int8)
for r in range(F):
    for c in range(C):
        x, y = x0 + (c + .5) * CELDA, y1 - (r + .5) * CELDA
        if not any(z.contains(Point(x, y)) for z in zonas): continue
        d = sorted((math.hypot(x - s[0], y - s[1]), s[2]) for s in S); v = min([d[0][1]] + [z for m, z in d if m <= BORDE])
        a = app(LA + y / KY, LO + x / KX)[0]
        if a is not None and v < a - .05: q[r, c] = math.floor(v * 10 + 1e-6)
(R / 'docs/datos/profundidad_medida_costanero.json').write_text(json.dumps(dict(ref='medido', anio='2026', w=LO + x0 / KX, e=LO + x1 / KX, s=LA + y0 / KY, n=LA + y1 / KY,
    cols=C, rows=F, unidad='dm al cero H-118, -128 sin dato', fuente='Canal Costanero: ecosonda, 12 y 26/12/2026', b64=base64.b64encode(q.tobytes()).decode())))
print(f'{C}×{F}, {int((q != -128).sum())} celdas, {q[q != -128].min() / 10} a {q.max() / 10} m')
