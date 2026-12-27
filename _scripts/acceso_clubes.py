#!/usr/bin/env python3
"""Acceso a los clubes de San Isidro (Sarandí, Buchardo…): profundidades medidas por Marto con ecosonda el 26/12/2026
(15:10 a 15:18), puestas en la app por pedido suyo (27/12). La carta H-118 no tiene detalle ahí (daba 0,0 o nada).
Franja de ±ANCHO m sobre el recorrido; entre dos mediciones vale la MÁS BAJA de las dos. No pisa el relevamiento de Kalfayan
(solo se llena donde él no tiene dato). Al cero H-118, con la altura medida del río ya descontada (sondas_ecosonda.py).
Salida: docs/datos/profundidad_medida.json (protegido) → python3 _scripts/subir_protegido.py profundidad_medida.json"""
import base64, json, math
import numpy as np
from comparar_sondas import R, KAL, prof
DESDE, HASTA, ANCHO, CELDA = '2026-12-26 15:10', '2026-12-26 15:18', 25, 5
P = [s for s in json.loads((R / 'batimetria/ecosonda.json').read_text())['sondas'] if DESDE <= s['hora'] <= HASTA]
KY = 110540; KX = 111320 * math.cos(math.radians(-34.452)); la0, lo0 = P[0]['lat'], P[0]['lon']
X = [((p['lon'] - lo0) * KX, (p['lat'] - la0) * KY, p['prof_h118']) for p in P]
for p in P: print(p['hora'], p['lat'], p['lon'], p['prof_h118'])
print('tramos (m):', [round(math.hypot(b[0] - a[0], b[1] - a[1])) for a, b in zip(X, X[1:])])
m = ANCHO + 3 * CELDA
x0, x1 = min(x[0] for x in X) - m, max(x[0] for x in X) + m; y0, y1 = min(x[1] for x in X) - m, max(x[1] for x in X) + m
C, F = math.ceil((x1 - x0) / CELDA), math.ceil((y1 - y0) / CELDA); x1, y0 = x0 + C * CELDA, y1 - F * CELDA
q = np.full((F, C), -128, np.int8)
for r in range(F):
    for c in range(C):
        x, y = x0 + (c + .5) * CELDA, y1 - (r + .5) * CELDA; v = []
        for a, b in zip(X, X[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]; t = min(max(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0), 1)
            if math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) <= ANCHO: v.append(min(a[2], b[2]))
        if v and all(prof(g, la0 + y / KY, lo0 + x / KX) is None for _, g in KAL): q[r, c] = math.floor(min(v) * 10 + 1e-6)
(R / 'docs/datos/profundidad_medida.json').write_text(json.dumps(dict(ref='medido', anio='2026', medida=True, w=lo0 + x0 / KX, e=lo0 + x1 / KX, s=la0 + y0 / KY, n=la0 + y1 / KY,
    cols=C, rows=F, unidad='dm al cero H-118, -128 sin dato', fuente='Acceso a los clubes de San Isidro: ecosonda, 26/12/2026', b64=base64.b64encode(q.tobytes()).decode())))
print(f'{C}×{F}, {int((q != -128).sum())} celdas, {q[q != -128].min() / 10} a {q.max() / 10} m')
