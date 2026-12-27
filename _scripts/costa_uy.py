#!/usr/bin/env python3
"""Tierra uruguaya de una sola pieza (OSM), de Carmelo a Juan Lacaze + arroyo Conchillas, río San Juan, muelles y puerto de Juan Lacaze.
Reemplaza a costa_uy_osm.py (27/12/2026).
 - Al este de -58,10 y fuera de la carta de Colonia: toda la tierra. Al oeste mandan las cartas (ahí la costa de OSM NO sirve: cruza el río):
   solo se tapan los huecos encerrados entre las tierras de las cartas (el «lago» al NE de Martín García que vio Marto).
Entrada: _trabajo/costa_uy/*.json. Salida: costa_uy.geojson, carta_este.geojson y carta_h116.geojson (protegidos), clubes.json, peligros.json"""
import json, math, pathlib
from shapely.affinity import scale
from shapely.geometry import LineString, Point, Polygon, box, mapping, shape
from shapely.ops import linemerge, polygonize, unary_union
R = pathlib.Path(__file__).resolve().parent.parent; A = R / 'docs/datos'; T = R / '_trabajo/costa_uy'
KX, KY = 111320 * math.cos(math.radians(-34.3)), 110540
ancho = lambda g, d: scale(scale(g, KX, KY, origin=(0, 0)).buffer(d), 1 / KX, 1 / KY, origin=(0, 0))
el = lambda f: {e['id']: e for e in json.load(open(T / f))['elements']}
pts = lambda e: [(p['lon'], p['lat']) for p in e['geometry']]
W, S, E, N = -58.45, -34.60, -57.34, -33.93; caja = box(W, S, E, N)
costa, rios, con, jl = el('costa.json'), el('rios.json'), el('conchillas.json'), el('lacaze.json')
def rel(i): return unary_union(list(polygonize(unary_union([LineString(pts(m)) for m in rios[i]['members'] if m.get('geometry')]))))
caras = polygonize(unary_union([LineString(pts(e)) for e in costa.values() if len(e['geometry']) > 1] + [caja.exterior]))
tierra = next(c for c in caras if c.contains(Point(-58.0, -34.15)))  # continente uruguayo
conchillas = unary_union([rel(2722294), ancho(LineString(pts(con[216867898])), 9)])
ria = {e['id']: e for e in json.load(open(R / '_trabajo/riachuelo/osm.json'))['elements']}  # mismo recorte que riachuelo.py
riachuelo = unary_union([Polygon(pts(ria[147023113])).buffer(0)] + [ancho(LineString(pts(ria[i])), 6) for i in (691615749, 691615748)])
# boca del arroyo Conchillas: orilla real según imagen satelital (la costa de OSM pasa por el agua, encima de las boyas 1 y 2)
PX = [(700, 690), (640, 595), (560, 515), (485, 415), (440, 325), (340, 285), (280, 205), (200, 115), (90, 10), (0, 0), (0, 30), (180, 145), (440, 485), (540, 625), (590, 618), (650, 650)]
def sat(x, y, z=17, n=-34.1880, w=-58.0800, k=1864 / 1737):
    c = 256 * 2 ** z; y0 = (1 - math.log(math.tan(math.radians(n)) + 1 / math.cos(math.radians(n))) / math.pi) / 2 * c
    return w + x * k / c * 360, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y0 + y * k) / c))))
boca = Polygon([sat(*p) for p in PX]).buffer(0).difference(ancho(Point(sat(470, 510)), 30))
saca = unary_union([conchillas, boca, riachuelo, rel(6575245), rel(2643870)]).buffer(0)
caja_de = lambda f: (lambda c: box(c['w'], c['s'], c['e'], c['n']))(json.load(open(A / f))['caja'])
colonia = caja_de('carta_colonia.geojson').buffer(-0.0005, join_style=2)
este = tierra.intersection(box(-58.10, S, E, N)).difference(colonia)
zona = box(-58.215, -34.17, -58.05, -34.02)  # tierra adentro, unión de H-118 / H-116 / costa
cartas = [shape(x['geometry']).buffer(0) for f in ('carta.geojson', 'carta_h116.geojson', 'carta_franja.geojson', 'carta_este.geojson') for x in json.loads((A / f).read_text())['features'] if x['properties'].get('z') in ('tierra', 'seca')]
u = unary_union([c for c in cartas if c.intersects(zona)] + [este])
huecos = [Polygon(h) for g in (u.geoms if hasattr(u, 'geoms') else [u]) for h in g.interiors if zona.contains(Polygon(h))]
oeste = unary_union([ancho(unary_union(huecos), 30), box(-58.2187, -34.1030, -58.1800, -34.0970)]);  # la caja tapa la rendija que sale a la costa
print('huecos tapados', [tuple(round(v, 4) for v in h.bounds) for h in huecos])
rompeolas = [Polygon(pts(jl[145524392])).buffer(0), rel(7916803)]
muelles = [Polygon(pts(con[i])).buffer(0) for i in (216873235, 298787138)] + [Polygon(pts(jl[554312272])).buffer(0)]
total = unary_union([unary_union([este, oeste]).difference(saca)] + rompeolas + muelles).simplify(0.00002).buffer(0)
partes = [p for p in (total.geoms if hasattr(total, 'geoms') else [total]) if p.area > 1e-9]
red = lambda g: json.loads(json.dumps(mapping(g)), parse_float=lambda x: round(float(x), 6))
(A / 'costa_uy.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': [{'type': 'Feature', 'properties': {'z': 'tierra', 'fuente': 'OSM'}, 'geometry': red(p)} for p in partes]}, separators=(',', ':')))
print('piezas', len(partes), 'KB', (A / 'costa_uy.geojson').stat().st_size // 1024)
for f in ('carta_este.geojson', 'carta_h116.geojson'):
    C = json.loads((A / f).read_text()); F = []; k = 0
    for x in C['features']:
        s = shape(x['geometry']).buffer(0)
        if x['properties']['z'] in ('tierra', 'seca') and s.intersects(saca):
            d = s.difference(saca); k += 1; F += [{**x, 'geometry': red(p)} for p in (d.geoms if hasattr(d, 'geoms') else [d]) if p.geom_type == 'Polygon' and p.area > 1e-10]
        else: F.append(x)
    C['features'] = F; (A / f).write_text(json.dumps(C, ensure_ascii=False, separators=(',', ':'))); print(f, 'recortadas', k)
# ---- puertos
CL = [{'n': 'Puerto Juan Lacaze', 'lat': -34.43905, 'lon': -57.44265, 'tipo': 'amarra', 'nota': '62 amarras · agua · luz · rampa · travelift 30 t · duchas · VHF 16 · +598 4586 2559'},
      {'n': 'Arroyo Conchillas · Puerto Inglés', 'lat': -34.20115, 'lon': -58.0640, 'tipo': 'amarra'}]
t = (A / 'clubes.json').read_text()
nuevos = [c for c in CL if f'"{c["n"]}"' not in t]
if nuevos:
    i = t.rindex('}\n]'); t = t[:i + 1] + ',\n' + ',\n'.join(json.dumps(c, ensure_ascii=False, indent=0) for c in nuevos) + t[i + 1:]; json.loads(t); (A / 'clubes.json').write_text(t)
# ---- cascos y piedra junto a Punta Conchillas (H-118; los cascos también en OSM)
P = [{'t': 'naufragio', 'n': 'Casco hundido · Conchillas', 'lat': -34.20408, 'lon': -58.07219, 'f': 'Carta H-118 / OpenStreetMap'},
     {'t': 'naufragio', 'n': 'Casco hundido · Conchillas', 'lat': -34.20501, 'lon': -58.07807, 'f': 'Carta H-118 / OpenStreetMap'},
     {'t': 'piedra', 'n': 'Piedra · Punta Conchillas', 'lat': -34.2087, 'lon': -58.0767, 'f': 'Carta H-118 (ed. 2016)'}]
D = json.loads((A / 'peligros.json').read_text())
D['peligros'] += [p for p in P if not any(abs(x['lat'] - p['lat']) < 6e-4 and abs(x['lon'] - p['lon']) < 6e-4 for x in D['peligros'])]
(A / 'peligros.json').write_text(json.dumps(D, ensure_ascii=False, separators=(',', ':'))); print('peligros', len(D['peligros']))
