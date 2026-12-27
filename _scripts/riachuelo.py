#!/usr/bin/env python3
"""Arroyo Riachuelo (Colonia): forma del arroyo y escolleras (OSM, controladas con imagen satelital) + veriles de la carta SOHMA 52.
Partir de la carta_colonia recién generada: correr DESPUÉS de sohma52_vector / sohma52_revision / sohma52_manchas y costa_uy_osm.
Entrada: _trabajo/riachuelo/osm.json, _trabajo/sohma52/. Salida: carta_colonia.geojson, costa_uy.geojson, profundidad_riachuelo.json,
sondajes.json (el 6 de la curva), clubes.json, peligros.json (línea de entrada).
Profundidad: borde celeste/blanco del arroyo = 3 m, orilla = 0; el blanco vale 3 (lo mínimo de su franja). Entre las escolleras la carta no
trae sondaje: vale 1,1, lo más bajo que marca al lado (afuera, sobre la enfilación, hay 1,6). Aguas arriba del recuadro B la carta tapa el arroyo: sin número.
Después: subir_protegido.py carta_colonia.geojson profundidad_riachuelo.json sondajes.json"""
import base64, json, math, pathlib
import numpy as np
from PIL import Image
from scipy import ndimage
from shapely import contains_xy
from shapely.affinity import scale
from shapely.geometry import LineString, Point, Polygon, box, shape, mapping
from shapely.ops import polygonize, unary_union
R = pathlib.Path(__file__).resolve().parent.parent; A = R / 'docs/datos'
E = {e['id']: [(p['lon'], p['lat']) for p in e.get('geometry', [])] for e in json.load(open(R / '_trabajo/riachuelo/osm.json'))['elements']}
KX, KY = 111320 * math.cos(math.radians(-34.45)), 110540
m = lambda g: scale(g, KX, KY, origin=(0, 0)); gr = lambda g: scale(g, 1 / KX, 1 / KY, origin=(0, 0))
arroyo = Polygon(E[147023113]).buffer(0)
escolleras = [Polygon(E[i]).buffer(0) for i in (147023114, 147023115)]
arriba = unary_union([gr(m(LineString(E[i])).buffer(6)) for i in (691615749, 691615748)])  # tramo angosto aguas arriba
este, oeste = sorted(escolleras, key=lambda p: -p.centroid.x)
# canal entre las escolleras: hasta la punta de la más corta
boca = unary_union(escolleras).convex_hull.intersection(Polygon([(-57.735, -34.4580), (-57.731, -34.4580), (-57.731, -34.4560), (-57.735, -34.4560)])).difference(unary_union(escolleras))
# línea de entrada: entre la obstrucción de 1,1 y la escollera Este, y después por el medio (coincide con el recorrido real de la ruta Colonia–Riachuelo)
ENTRADA = [(-57.735, -34.4655), (-57.73378, -34.4592), (-57.73342, -34.4579), (-57.73306, -34.4566), (-57.7328, -34.4553)]
pasillo = gr(m(LineString([(-57.73386, -34.4596)] + ENTRADA[1:3])).buffer(22, cap_style=2)).difference(unary_union(escolleras).buffer(0.00003))
agua = unary_union([arroyo, arriba, boca]).difference(unary_union(escolleras)).buffer(0)
muelle = gr(LineString([(-57.728572 * KX, -34.445500 * KY), (-57.728545 * KX, -34.445590 * KY)]).buffer(5, cap_style=2))
# playa a los costados de la boca: costa de OSM en lugar de la escalonada de la carta
CAJA = box(-57.7415, -34.4612, -57.7258, -34.4545); costa = [LineString(v) for i, v in E.items() if 448187000 < i < 448188000 and len(v) > 1]
izq = []
for l in costa:
    for (x1, y1), (x2, y2) in zip(l.coords, l.coords[1:]):
        n_ = math.hypot(x2 - x1, y2 - y1) or 1; izq.append(Point((x1 + x2) / 2 - (y2 - y1) / n_ * 1e-5, (y1 + y2) / 2 + (x2 - x1) / n_ * 1e-5))
caras = [c for c in polygonize(unary_union(costa + [CAJA.exterior])) if c.representative_point().within(CAJA)]
playa = unary_union([c for c in caras if any(c.contains(p) for p in izq)]).difference(agua); print('caras', len(caras), 'playa m²', round(m(playa).area))
FU = 'OSM Riachuelo (arroyo y escolleras)'
def partes(g): return [p for p in (g.geoms if hasattr(g, 'geoms') else [g]) if p.geom_type == 'Polygon' and p.area > 1e-10]
def red(g): return json.loads(json.dumps(mapping(g)), parse_float=lambda x: round(float(x), 6))
for f, propias in (('carta_colonia.geojson', True), ('costa_uy.geojson', False)):
    C = json.loads((A / f).read_text()); F = []; k = 0; saca = unary_union([agua, CAJA]) if propias else agua
    for x in C['features']:
        if x['properties'].get('fuente') == FU: continue
        s = shape(x['geometry']).buffer(0)
        if x['properties']['z'] in ('tierra', 'seca') and s.intersects(saca):
            k += 1; F += [{**x, 'geometry': red(p)} for p in partes(s.difference(saca))]
        else: F.append(x)
    if propias:
        F += [{'type': 'Feature', 'properties': {'z': 'tierra', 'fuente': FU}, 'geometry': red(p)} for p in partes(playa) + escolleras + [muelle]]
    C['features'] = F; (A / f).write_text(json.dumps(C, ensure_ascii=False, separators=(',', ':'))); print(f, 'tierras recortadas', k)

# ---- profundidad (celdas de ~7 m)
W, S_, E_, N = -57.7415, -34.4600, -57.7230, -34.4486
cols, rows = int((E_ - W) * KX / 7), int((N - S_) * KY / 7)
lo = W + (np.arange(cols) + .5) * (E_ - W) / cols; la = N - (np.arange(rows) + .5) * (N - S_) / rows; LO, LA = np.meshgrid(lo, la)
geo = json.load(open(R / '_trabajo/sohma52/georef.json')); a, b = np.array(geo['a']), np.array(geo['b'])
Mi = np.linalg.inv([[a[1], a[2]], [b[1], b[2]]]); u = np.radians(LO) - a[0]; v = np.log(np.tan(np.pi / 4 + np.radians(LA) / 2)) - b[0]
px = Mi[0, 0] * u + Mi[0, 1] * v + 2; py = Mi[1, 0] * u + Mi[1, 1] * v + 3  # corrimiento carta/OSM medido: 2 y 3 px (~14 m)
im = np.asarray(Image.open(R / '_trabajo/sohma52/c52.jpg').convert('RGB')).astype(float)
suave = ndimage.median_filter(im, size=(3, 3, 1)); xi, yi = px.round().astype(int), py.round().astype(int)
rojo = suave[yi, xi, 0]; azul = suave[yi, xi, 2]
en = contains_xy(unary_union([arroyo, boca, pasillo]), LO, LA) & ~contains_xy(unary_union(escolleras), LO, LA) & (py > 1040)
hondo = en & (rojo > 226) & (azul > 225)
hondo = ndimage.binary_opening(ndimage.binary_closing(hondo, iterations=2) & en, iterations=1)
# tramos donde el rótulo «3» o lo fino de la franja cortan el blanco: eje repasado a ojo, en píxeles de la carta
for eje, medio in (([(4631, 1125), (4633, 1135), (4634, 1147)], 2.5), ([(4638, 1110), (4655, 1099), (4677, 1093), (4696, 1097), (4710, 1101), (4720, 1105.5)], 2.2),
                   ([(4727.5, 1110.6), (4735, 1115.6), (4746, 1118)], 1.8)):
    hondo |= en & contains_xy(LineString(eje).buffer(medio), px, py)
do = ndimage.distance_transform_edt(en) ; dh = ndimage.distance_transform_edt(~hondo)
z = np.where(hondo, 3.0, 3.0 * do / (do + dh)); z = np.where(en & ~hondo, np.minimum(z, 2.5), z)
z = np.where(en & (LA < -34.4567), np.where(do >= 2, 1.1, 0.8), z)
q = np.where(en, np.round(z * 10), -128).astype(np.int8)
# orilla de la playa sin número en la grilla gruesa de Colonia: 0,2 m
G = json.loads((A / 'profundidad_colonia.json').read_text()); gq = np.frombuffer(base64.b64decode(G['b64']), np.int8).reshape(G['rows'], G['cols'])
gc = ((LO - G['w']) / (G['e'] - G['w']) * G['cols']).astype(int).clip(0, G['cols'] - 1); gf = ((G['n'] - LA) / (G['n'] - G['s']) * G['rows']).astype(int)
orilla = ~en & contains_xy(CAJA, LO, LA) & ~contains_xy(playa, LO, LA) & (ndimage.binary_dilation(gq < 0)[gf, gc])
q[orilla & (q == -128)] = 2
(A / 'profundidad_riachuelo.json').write_text(json.dumps({'w': W, 's': S_, 'e': E_, 'n': N, 'cols': cols, 'rows': rows, 'ref': 'colonia',
    'unidad': 'decimetros al plano de reduccion de Colonia (SOHMA), -128 sin dato', 'fuente': 'SOHMA carta 52 (ed. 2019): veriles del arroyo Riachuelo', 'b64': base64.b64encode(q.tobytes()).decode()}))
print('grilla', cols, rows, 'celdas con agua', int(en.sum()), 'de 3 m', int(hondo.sum()))
Image.fromarray(np.uint8(np.where(en, 60 + z * 60, 0))).resize((cols * 6, rows * 6), 0).save(R / '_trabajo/riachuelo/grilla.png')
# ---- el 6 de la curva: píxel (4748,1116) de la carta
def ll(x, y): return math.degrees(2 * math.atan(math.exp(b @ [1, x, y])) - math.pi / 2), math.degrees(a @ [1, x, y])
la6, lo6 = ll(4746.5 - 2, 1116.5 - 3); p6 = [round(la6, 5), round(lo6, 5), 6.0]
D = json.loads((A / 'sondajes.json').read_text()); D['sohma'] = [x for x in D['sohma'] if not (x[2] == 6 and abs(x[0] - la6) < 1e-3 and abs(x[1] - lo6) < 1e-3)] + [p6]
(A / 'sondajes.json').write_text(json.dumps(D, ensure_ascii=False, separators=(',', ':'))); print('sondaje', p6)
# ---- embarcadero y línea de entrada
t = (A / 'clubes.json').read_text(); viejo = '"lat": -34.44541,\n"lon": -57.72852,\n"tipo": "amarra"\n'
if viejo in t:
    t = t.replace(viejo, viejo[:-1] + ',\n"nota": "156 amarras a borneo · muelle de hormigón con agua potable (30 min) · rampa · duchas · VHF 16 · +598 4520 2026"\n'); (A / 'clubes.json').write_text(t)
D = json.loads((A / 'peligros.json').read_text())
D['lineas'] = [x for x in D['lineas'] if x['t'] != 'entrada'] + [{'t': 'entrada', 'n': 'Entrada a Riachuelo', 'nota': 'De la boya de recalada al medio de las escolleras.',
    'f': '', 'puntos': [[y, x] for x, y in ENTRADA]}]
(A / 'peligros.json').write_text(json.dumps(D, ensure_ascii=False, separators=(',', ':')))
