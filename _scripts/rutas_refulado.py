# /// script
# dependencies=["shapely","numpy"]
# ///
"""Corrige las rutas que cruzan las áreas de refulado del Mitre (Marto 30/12/2026: «las rutas deben respetar las áreas»).
Cruza el canal en perpendicular entre Km 25,2 y Km 23, pasa entre A y B y sigue al punto original.
Camino más corto que deja 250 m a las áreas y 150 m a peligros y boyas, con la menor cantidad de quiebres. Parte SIEMPRE del respaldo."""
import json, heapq, math, pathlib
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union
from shapely.prepared import prep
R = pathlib.Path(__file__).resolve().parent.parent; D = R / 'docs/datos'
lee = lambda n: json.loads((D / n).read_text(encoding='utf-8'))
K, M = 91750, 111320
xy = lambda p: (p[1] * K, p[0] * M); geo = lambda q: [round(q[1] / M, 6), round(q[0] / K, 6)]
areas = {a['n']: Polygon([xy(p) for p in a['c']]) for a in lee('puerto.json')['areas']}
refu = [v for k, v in areas.items() if 'refulado' in k.lower()]
sen = lee('senales_vnt.json')['senales']
pel = [xy((p['lat'], p['lon'])) for p in lee('peligros.json')['peligros'] if 'lat' in p]
pel += [xy((s['lat'], s['lon'])) for s in sen if s['f'] == 'PELIGRO']
zona = Polygon([xy(p) for p in [(-34.60, -58.47), (-34.60, -58.12), (-34.24, -58.12), (-34.24, -58.47)]])
pel = [p for p in pel if zona.contains(Point(p))]
boy = [xy((b['lat'], b['lon'])) for b in lee('boyas.json')['boyas'] + [x for x in lee('puerto.json')['boyas'] if x.get('k') == 'especial']] + [xy((s['lat'], s['lon'])) for s in sen if s['f'] == 'ESPECIAL']
boy = [p for p in boy if zona.contains(Point(p))]
# la salida del Costanero está junto a una boya: el punto de partida no cuenta como obstáculo
inicio = [xy(r['p'][0]) for r in lee('rutas.json')['rutas']]
pel, boy = ([p for p in l if all(math.dist(p, i) > 400 for i in inicio)] for l in (pel, boy))
def capa(ma, mp, mb, q): return unary_union([a.buffer(ma, join_style=2, mitre_limit=2) for a in refu] + [Point(p).buffer(mp, quad_segs=q) for p in pel] + [Point(p).buffer(mb, quad_segs=q) for p in boy])
NODOS, MURO = capa(265, 175, 175, 2), prep(capa(250, 150, 150, 6))
nodos = [c for g in getattr(NODOS, 'geoms', [NODOS]) for c in g.exterior.coords[:-1]]
nodos = [n for n in nodos if not MURO.contains(Point(n))]
CACHE = {}
def corto(a, b):
    if (a, b) not in CACHE: CACHE[a, b] = corto_(a, b)
    return CACHE[a, b]
def corto_(a, b):
    d, prev, cola, N = {a: 0}, {}, [(0, a)], [n for n in nodos if n != a] + [b]
    while cola:
        c, u = heapq.heappop(cola)
        if u == b: break
        if c > d[u]: continue
        for v in N:
            w = c + math.dist(u, v) + 400  # 400 m de «multa» por quiebre
            if w < d.get(v, 1e18) and not MURO.intersects(LineString([u, v])): d[v] = w; prev[v] = u; heapq.heappush(cola, (w, v))
    if b not in prev: return None
    r = [b]
    while r[-1] != a: r.append(prev[r[-1]])
    return d[b], r[::-1]
bm = lambda km, s: next(xy((x['lat'], x['lon'])) for x in sen if x['sec'] == 'MITRE' and str(x['km']) == str(km) and x['s'] == s)
COMUN = []
def arreglar(pts):
    q = [xy(p) for p in pts]
    malos = [i for i in range(len(q) - 1) if any(LineString(q[i:i + 2]).intersection(a).length > 1 for a in refu)]
    if not malos: return None
    # el último punto antes de cruzar el canal (~Km 25) se reemplaza por el cruce nuevo; los puntos dentro/junto a las áreas salen
    can = next(i for i, p in enumerate(pts) if abs(p[0] + 34.518) < .003 and abs(p[1] + 58.3507) < .002)
    fin = next(i for i in range(can + 1, len(q)) if not any(a.distance(Point(q[i])) < 1500 for a in refu))
    r0, r1, v0, v1 = bm(25.2, 'BRL'), bm(23, 'BRL'), bm(25.2, 'BVL'), bm(23, 'BVL')
    for com, t in COMUN: # se prefiere un cruce ya usado por otra ruta, si queda libre
        n = pts[:1] + com + pts[fin:]
        if not MURO.intersects(LineString([xy(p) for p in n[1:len(com) + 2]])): return n, t
    mejor = None
    for k in range(0, 11):
        t = k / 10; r = [r0[i] + t * (r1[i] - r0[i]) for i in (0, 1)]
        ux, uy = r1[0] - r0[0], r1[1] - r0[1]; n = math.hypot(ux, uy); nx, ny = -uy / n, ux / n
        if nx * (v0[0] - r0[0]) + ny * (v0[1] - r0[1]) > 0: nx, ny = -nx, -ny   # normal hacia el lado de las rojas (río afuera)
        ancho = abs(nx * (v0[0] - r0[0]) + ny * (v0[1] - r0[1]))
        e = (r[0] - nx * (ancho + 150), r[1] - ny * (ancho + 150)); s = (r[0] + nx * 150, r[1] + ny * 150)
        if MURO.intersects(LineString([e, s])): continue
        x, y = corto(q[can - 1], e), corto(s, q[fin])
        if x and y and (mejor is None or x[0] + y[0] < mejor[0]): mejor = (x[0] + y[0], x[1] + y[1], t)
    if not mejor: raise SystemExit('sin camino')
    COMUN.append((pts[1:can] + [geo(p) for p in mejor[1][1:-1]], mejor[2]))
    return pts[:can - 1] + [geo(p) for p in mejor[1]] + pts[fin + 1:], mejor[2]
largo = lambda p: sum(math.dist(xy(a), xy(b)) for a, b in zip(p, p[1:])) / 1852
if __name__ == '__main__':
    d = json.loads((R / '_privado/respaldos/refulado_2026-12-30/rutas.json').read_text(encoding='utf-8'))
    for r in d['rutas']:
        s = arreglar(r['p'])
        if s:
            print(r['id'], round(largo(r['p']), 1), '→', round(largo(s[0]), 1), 'MN · cruce', round(25.2 - 2.2 * s[1], 1), [p for p in s[0] if p not in r['p']]); r['p'] = s[0]
        L = LineString([xy(p) for p in r['p']])
        print('  ', r['id'], {k: (round(L.intersection(a).length), round(L.distance(a))) for k, a in areas.items() if L.distance(a) < 3000})
    (D / 'rutas.json').write_text(json.dumps(d, ensure_ascii=False), encoding='utf-8')
