#!/usr/bin/env python3
"""Colonia del Sacramento: costa del casco histórico, Puerto de Yates, escollera y muelles con OpenStreetMap
(pedido de Marto 30/11/2026: "¿podrías dibujar mejor el puerto deportivo de Colonia?").

La carta SOHMA 52 vectorizada dibuja esa zona en cuadritos: el espejo del Puerto de Yates salía como "se seca" (verde),
faltaban la escollera de protección y el muelle, y la costa salía escalonada. Acá, dentro de la caja PUERTO:
  · la tierra pasa a ser la de OSM (costa "natural=coastline", tierra a la izquierda del sentido de la línea)
  · escollera y muelles (man_made=breakwater/pier/groyne) como tierra fina
  · lo que la carta marca "se seca" se conserva (costa de piedra), salvo dentro del puerto y sobre la tierra nueva
  · el espejo del Puerto de Yates (leisure=marina) lo toma darsenas_osm.py: ahí no se pinta profundidad ni rayado
Entrada: datos/osm_colonia_puerto.json · respaldo: datos/carta_colonia_antes_puerto.geojson (SIEMPRE se parte del respaldo)
Salida:  docs/datos/carta_colonia.geojson  → después correr darsenas_osm.py
"""
import json, math, pathlib, shutil
from shapely.geometry import LineString, Point, Polygon, box, mapping, shape
from shapely.ops import polygonize, unary_union, linemerge

R = pathlib.Path(__file__).resolve().parent.parent
CARTA, RESP = R / 'docs/datos/carta_colonia.geojson', R / 'datos/carta_colonia_antes_puerto.geojson'
if not RESP.exists(): shutil.copy(CARTA, RESP)
W, S, E, N = -57.866, -34.490, -57.832, -34.458  # casco histórico + puerto + escollera
PUERTO = box(W, S, E, N)
M = 1 / 111000  # ~1 m en grados

el = json.load(open(R / 'datos/osm_colonia_puerto.json'))['elements']
lin = lambda g: LineString([(p['lon'], p['lat']) for p in g])
costa = [lin(e['geometry']) for e in el if e['type'] == 'way' and e.get('tags', {}).get('natural') == 'coastline' and len(e.get('geometry', [])) > 1]
obras = [(lin(e['geometry']), e['tags']['man_made']) for e in el if e['type'] == 'way' and e.get('tags', {}).get('man_made') in ('breakwater', 'pier', 'groyne') and len(e.get('geometry', [])) > 1]
marinas = []
for e in el:
    if e['type'] == 'relation' and e.get('tags', {}).get('leisure') == 'marina':
        ls = [lin(m['geometry']) for m in e['members'] if m.get('role') == 'outer' and m.get('geometry')]
        marinas += [p.buffer(0) for p in polygonize(linemerge(ls))]
marina = unary_union(marinas) if marinas else Polygon()

# tierra OSM: caras de (costa + borde de la caja) con puntos "a la izquierda" de la costa
caras = [c for c in polygonize(unary_union(costa + [PUERTO.exterior])) if c.representative_point().within(PUERTO)]
izq = []
for l in costa:
    cs = list(l.coords)
    for (x1, y1), (x2, y2) in zip(cs, cs[1:]):
        dx, dy = x2 - x1, y2 - y1; n = math.hypot(dx, dy) or 1
        p = Point((x1 + x2) / 2 - dy / n * 2 * M, (y1 + y2) / 2 + dx / n * 2 * M)
        if p.within(PUERTO): izq.append(p)
tierra = unary_union([c for c in caras if sum(c.contains(p) for p in izq) > 0])
# obras: escollera ~8 m de ancho, muelles ~4 m (OSM las traza como línea)
# si la obra viene como figura cerrada (la escollera del puerto), se rellena; si es una línea, se engorda
obra = lambda l, t: (Polygon(l.coords).buffer(1 * M) if l.is_closed and len(l.coords) > 3 else l.buffer((4 if t == 'breakwater' else 2) * M, cap_style=2))
tierra = unary_union([tierra] + [obra(l, t) for l, t in obras]).intersection(PUERTO).buffer(0)

gj = json.load(open(RESP))
feats = []
for f in gj['features']:
    z, g = f['properties'].get('z'), shape(f['geometry'])
    if z == 'tierra' and g.intersects(PUERTO): g = g.difference(PUERTO)                     # la tierra de la caja la pone OSM
    elif z == 'seca' and g.intersects(PUERTO): g = g.difference(tierra).difference(marina)   # costa de piedra sí; dentro del puerto no
    if g.is_empty: continue
    f = dict(f); f['geometry'] = json.loads(json.dumps(mapping(g.buffer(0))), parse_float=lambda x: round(float(x), 6)); feats.append(f)
for g in ([tierra] if tierra.geom_type == 'Polygon' else list(tierra.geoms)):
    if g.area > 1e-9:
        feats.append({'type': 'Feature', 'properties': {'z': 'tierra', 'fuente': 'OSM Colonia (costa, puerto y escollera)'},
                      'geometry': json.loads(json.dumps(mapping(g.simplify(0.000005))), parse_float=lambda x: round(float(x), 6))})
gj['features'] = feats
CARTA.write_text(json.dumps(gj, separators=(',', ':')), encoding='utf-8')
print('obras', len(obras), '· marina', round(marina.area / M / M), 'm² · tierra OSM', round(tierra.area / M / M / 1e6, 2), 'km² ·', CARTA.stat().st_size // 1024, 'KB')
