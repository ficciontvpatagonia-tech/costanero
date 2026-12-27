#!/usr/bin/env python3
"""Canal Sur Isla Sola (acceso a Carmelo), correr DESPUÉS de carmelo.py. La H-1101 dibuja el canal dragado y balizado pero sin
profundidad, y la grilla lo rellenaba con los bancos de los costados (seco). Entre las balizas vale como mínimo 0,4 m: lo más bajo
del tramo en el relevamiento CARP de jun-jul 2020 (eje 1,2–1,4 m), sin contar 2 sondas sueltas que se secan. Solo SUBE lo que estaba
por debajo de 0,4. Sin avisos en la app (Marto 27/12/2026): se corrige cuando haya datos nuevos.
Después: subir_protegido.py carta_carmelo.geojson profundidad_carmelo.json"""
import base64, json, math, pathlib
import numpy as np
from shapely.geometry import shape, mapping, LineString
from shapely.affinity import scale
A = pathlib.Path(__file__).resolve().parent.parent / 'docs/datos'
MIN, MEDIO = 4, 60  # dm · m a cada lado del eje
DRAGADO, MEDIO_D = 15, 20  # ANP terminó en ago 2024 el dragado a 1,80 m de diseño, 40 m de ancho, 2.550 m (gub.uy/mtop); 1,5 por el embancamiento desde entonces
EJE = [(-58.3322, -34.02275), (-58.3309007, -34.0227699), (-58.3022869, -34.0232742), (-58.3003, -34.0233)]  # centro de los pares de balizas (OSM)
KX, KY = 111320 * math.cos(math.radians(-34.023)), 110540
canal = scale(LineString([(x * KX, y * KY) for x, y in EJE]).buffer(MEDIO, cap_style=2), 1 / KX, 1 / KY, origin=(0, 0))
g = json.loads((A / 'profundidad_carmelo.json').read_text())
q = np.frombuffer(base64.b64decode(g['b64']), np.int8).reshape(g['rows'], g['cols']).copy()
from shapely.geometry import Point
n = nd = 0; EJE_M = LineString([(x * KX, y * KY) for x, y in EJE])
for r in range(g['rows']):
    la = g['n'] - (r + .5) * (g['n'] - g['s']) / g['rows']
    if abs(la + 34.023) > .002: continue
    for c in range(g['cols']):
        lo = g['w'] + (c + .5) * (g['e'] - g['w']) / g['cols']
        # celda dentro del canal dragado (o cuyo centro queda a menos de media celda de él: el canal es más angosto que la celda)
        if q[r, c] < DRAGADO and canal.contains(Point(lo, la)) and EJE_M.distance(Point(lo * KX, la * KY)) <= max(MEDIO_D, (g['n'] - g['s']) / g['rows'] * KY * .75): q[r, c] = DRAGADO; nd += 1
        elif q[r, c] < MIN and canal.contains(Point(lo, la)): q[r, c] = MIN; n += 1
g['b64'] = base64.b64encode(q.tobytes()).decode(); (A / 'profundidad_carmelo.json').write_text(json.dumps(g)); print('celdas a 0,4 m:', n, '· a 1,5 m:', nd, '· alto de celda m', round((g['n'] - g['s']) / g['rows'] * KY))
C = json.loads((A / 'carta_carmelo.geojson').read_text()); F = []; k = 0
for f in C['features']:
    s = shape(f['geometry']).buffer(0)
    if f['properties'].get('z') in ('seca', 'tierra') and s.intersects(canal):
        i, d = s.intersection(canal), s.difference(canal); k += 1; print('se recorta', f['properties']['z'], round(i.area * KX * KY), 'm²')
        F.append({'type': 'Feature', 'properties': {**f['properties'], 'z': 'agua'}, 'geometry': mapping(i)})
        if not d.is_empty: F.append({**f, 'geometry': mapping(d)})
    else: F.append(f)
if k: C['features'] = F; (A / 'carta_carmelo.geojson').write_text(json.dumps(C, ensure_ascii=False, separators=(',', ':')))
