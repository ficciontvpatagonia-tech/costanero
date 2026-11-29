#!/usr/bin/env python3
"""Cauces con nombre del Delta para el cartel "Navegando por el …" (pedido de Marto, 29/11/2026).

Fuentes: datos/osm_delta.json (OSM: waterway river/stream/canal con nombre + espejos de agua con nombre)
y docs/datos/rios.geojson (ríos ya rotulados). Grafía de la carta H-118 donde difiere (mismo dict que nombres_delta.py).
Salida docs/datos/cauces.json:
  { "l": [[nombre, g, [[lat, lon], ...]], ...],   ejes simplificados (~8 m); g=1 río, g=2 arroyo/canal
    "p": [[nombre, [[lat, lon], ...]], ...] }     espejos de agua con nombre (anillo exterior)
El "Río de la Plata" no va: es lo que se muestra cuando no se está en ningún cauce.
Uso: .venv/bin/python _scripts/cauces_delta.py
"""
import json, pathlib
from shapely.geometry import LineString, Polygon
from shapely.ops import linemerge, unary_union, polygonize

R = pathlib.Path(__file__).resolve().parent.parent
el = json.load(open(R / 'datos/osm_delta.json'))['elements']
CARTA = {'Arroyo Gelves': 'Arroyo Gélvez', 'Arroyo Las Chicas': 'Arroyo Las Chilcas', 'Arroyo Tutuparé': 'Arroyo Tuyuparé',
         'Arroyo Baldozas': 'Arroyo Baldosas', 'Canal 3': 'Canal Nº 3', 'Arroyo de los Angelitos': 'Arroyo Los Angelitos', 'Arroyo Luciano': 'Canal Luciano'}
FUERA = {'Río de la Plata'}
TOL = 8 / 111000  # simplificación ~8 m

lineas, rio = {}, {}
for e in el:
    t = e.get('tags', {}); n = t.get('name')
    if e['type'] != 'way' or t.get('waterway') not in ('river', 'stream', 'canal') or not n or n in FUERA or not n[0].isupper(): continue
    c = [(p['lon'], p['lat']) for p in e.get('geometry', []) if p]
    if len(c) > 1:
        n = CARTA.get(n, n); lineas.setdefault(n, []).append(LineString(c)); rio[n] = rio.get(n, False) or t['waterway'] == 'river'
for f in json.load(open(R / 'docs/datos/rios.geojson'))['features']:
    n = CARTA.get(f['properties']['nombre'], f['properties']['nombre'])
    if n in FUERA: continue
    lineas.setdefault(n, []).append(LineString(f['geometry']['coordinates'])); rio[n] = rio.get(n, False) or n.startswith(('Río', 'Paraná'))

out_l = []
for n, ls in sorted(lineas.items()):
    u = unary_union(ls); g = linemerge(u) if u.geom_type == "MultiLineString" else u
    for l in (g.geoms if hasattr(g, 'geoms') else [g]):
        s = l.simplify(TOL)
        if s.length * 111000 < 150: continue
        out_l.append([n, 1 if rio[n] or n.startswith(('Río', 'Paraná')) else 2, [[round(y, 5), round(x, 5)] for x, y in s.coords]])

out_p = []
for e in el:
    t = e.get('tags', {}); n = t.get('name')
    if not n or n in FUERA or (t.get('natural') != 'water' and 'water' not in t): continue
    n = CARTA.get(n, n)
    if not n.startswith(('Río', 'Arroyo', 'Canal', 'Paraná')): continue  # solo cauces (no marinas, lagunas ni barrios)
    if e['type'] == 'way':
        c = [(p['lon'], p['lat']) for p in e.get('geometry', []) if p]
        polys = [Polygon(c)] if len(c) > 3 else []
    else:  # relación: unir los "outer"
        segs = [LineString([(p['lon'], p['lat']) for p in m.get('geometry', []) if p]) for m in e.get('members', [])
                if m.get('role') == 'outer' and len(m.get('geometry', [])) > 1]
        polys = list(polygonize(unary_union(segs))) if segs else []
    for pg in polys:
        if not pg.is_valid or pg.area * 111000 ** 2 < 2000: continue
        s = pg.simplify(TOL)
        out_p.append([n, [[round(y, 5), round(x, 5)] for x, y in s.exterior.coords]])

json.dump({'fuente': 'OpenStreetMap (ODbL) · grafía H-118', 'l': out_l, 'p': out_p},
          open(R / 'docs/datos/cauces.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(out_l), 'ejes de', len(lineas), 'cauces ·', len(out_p), 'espejos con nombre ·', (R / 'docs/datos/cauces.json').stat().st_size // 1024, 'KB')
