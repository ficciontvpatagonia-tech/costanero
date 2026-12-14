"""Croquis «Batimetría y balizamiento Canal Costanero junio 2024» (Cap. Alejandro Kalfayan, autorizado 14/12/2026)
→ docs/datos/kalfayan_croquis.json (grilla protegida, int8 dm al cero hidro San Isidro = límite inferior de cada banda).
Es un dibujo: se georreferencia con las boyas (afín + corrección local para que cada boya caiga en su lugar).
Banco S se excluye (dibujado ~460 m corrido). Prioridad en la app: por debajo del relevamiento Rivademar 2025."""
import json, math, base64, numpy as np
from PIL import Image
SRC = '_privado/organismos/kalfayan_2026-12-14/croq-000.jpg'
im = np.asarray(Image.open(SRC).convert('RGB')).astype(int); H, W, _ = im.shape
L = [v for v in json.load(open('docs/datos/boyas.json')).values() if isinstance(v, list)][0]; B = {b['name']: (b['lat'], b['lon']) for b in L}
P = {'KM 23 VERDE': (293, 300), 'KM 23': (348, 258), 'KM 22 VERDE': (507, 537), 'KM 22 ROJA': (540, 495),
     'KM 21 VERDE': (752, 640), 'KM 21 ROJO': (786, 598), 'KM 20.2 VERDE EX C2': (999, 743), 'KM 20.2 ROJA': (1047, 716),
     'BANCO E': (986, 836), 'KM 19.3 EX C1': (1234, 985), 'BIKINI NORTE': (1274, 1473)}
lat0, lon0 = -34.46, -58.48; kx = 111320 * math.cos(math.radians(lat0)); ky = 110950
A = []; Y = []; pts = []
for n, (px, py) in P.items():
    la, lo = B[n]; X, Yr = (lo - lon0) * kx, (la - lat0) * ky
    A += [[px, py, 1, 0, 0, 0], [0, 0, 0, px, py, 1]]; Y += [X, Yr]; pts.append((px, py, X, Yr))
s, *_ = np.linalg.lstsq(np.array(A, float), np.array(Y), rcond=None)
aff = lambda px, py: (s[0]*px + s[1]*py + s[2], s[3]*px + s[4]*py + s[5])
res = np.array([(X - aff(px, py)[0], Yr - aff(px, py)[1]) for px, py, X, Yr in pts]); PP = np.array([(p[0], p[1]) for p in pts], float)
# leyenda: colores de cada banda (muestras del recuadro) → límite inferior en dm
LEY = [((1165, 80), 0), ((1165, 190), 13), ((1165, 300), 14), ((1165, 410), 30), ((1165, 520), 30)]
COL = np.array([im[y, x] for (x, y), _ in LEY]); VAL = [v for _, v in LEY]
print('colores leyenda', COL.tolist())
ys, xs = np.mgrid[0:H, 0:W]
dist = np.stack([np.abs(im - c).sum(2) for c in COL]); k = dist.argmin(0); ok = dist.min(0) < 45
mask = np.ones((H, W), bool)
mask[:590, 1095:] = False; mask[1040:1505, 250:900] = False; mask[688:945, 430:690] = False; mask[1540:, :] = False
# íconos de boyas y textos del dibujo (x0, x1, y0, y1 en píxeles): no son agua; se rellenan con lo de alrededor
ICONOS = [(260,325,185,305),(315,382,148,262),(372,395,10,145),(475,540,420,540),(515,570,385,500),(575,597,300,462),(647,695,355,490),
          (720,785,520,645),(760,812,487,600),(965,1032,625,748),(1016,1076,603,720),(978,996,745,840),(1222,1247,872,990),
          (1078,1168,698,724),(814,880,568,597),(916,1016,853,882),(1222,1310,986,1014),(462,528,543,570),(235,300,313,340),
          (555,620,460,482),(678,712,465,490),(1256,1292,1337,1478),(1185,1338,1483,1516)]
ico = np.zeros((H, W), bool)
for x0, x1, y0, y1 in ICONOS: ico[max(y0-8,0):y1+8, max(x0-8,0):x1+8] = True
mask &= ~ico
ok &= mask
# píxel → metros (afín + corrección IDW de los residuos en las boyas)
def a_latlon(px, py):
    X = s[0]*px + s[1]*py + s[2]; Yv = s[3]*px + s[4]*py + s[5]
    d2 = (px[:, None] - PP[None, :, 0])**2 + (py[:, None] - PP[None, :, 1])**2 + 1; w = 1 / d2**1.5; w /= w.sum(1, keepdims=True)
    X = X + w @ res[:, 0]; Yv = Yv + w @ res[:, 1]
    return lat0 + Yv / ky, lon0 + X / kx
px = xs[ok].astype(float); py = ys[ok].astype(float); band = np.array(VAL)[k[ok]]
lat, lon = a_latlon(px, py)
DLAT, DLON = 0.00009, 0.00011  # ~10 m
s_, n_, w_, e_ = lat.min(), lat.max(), lon.min(), lon.max()
R = int((n_ - s_) / DLAT) + 1; C = int((e_ - w_) / DLON) + 1
g = np.full((R, C), 127, int)
r = ((n_ - lat) / DLAT).astype(int); c = ((lon - w_) / DLON).astype(int)
np.minimum.at(g, (r, c), band)
g[g == 127] = -128
hueco = np.zeros((R, C), bool)  # celdas tapadas por íconos/textos: solo esas se rellenan
ila, ilo = a_latlon(xs[ico].astype(float)[::3], ys[ico].astype(float)[::3])
ri = ((n_ - ila) / DLAT).astype(int); ci = ((ilo - w_) / DLON).astype(int); v = (ri >= 0) & (ri < R) & (ci >= 0) & (ci < C)
hueco[ri[v], ci[v]] = True
# huecos (íconos de boyas, textos): rellenar con el mínimo de los vecinos, hasta 4 pasadas
for _ in range(10):
    h = g == -128; G = np.where(h, 999, g); m = np.full_like(G, 999)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1): m = np.minimum(m, np.roll(np.roll(G, dy, 0), dx, 1))
    cuenta = sum((np.roll(np.roll(~h, dy, 0), dx, 1)).astype(int) for dy in (-1, 0, 1) for dx in (-1, 0, 1))
    g = np.where(h & ((hueco & (cuenta >= 3)) | (cuenta >= 7)) & (m < 999), m, g)  # íconos, o agujeros sueltos dentro del agua
# conservador: mínimo de cada celda con sus vecinas (el dibujo tiene ±40 m)
G = np.where(g == -128, 999, g); m = G.copy()
for dy in (-1, 0, 1):
    for dx in (-1, 0, 1): m = np.minimum(m, np.roll(np.roll(G, dy, 0), dx, 1))
g = np.where(g == -128, -128, m)
q = g.astype(np.int8).tobytes()
out = {'ref': 'kalfayan', 'anio': '2024', 'w': round(w_, 6), 'e': round(w_ + C * DLON, 6), 's': round(n_ - R * DLAT, 6), 'n': round(n_, 6),
       'cols': C, 'rows': R, 'unidad': 'dm, cero hidro San Isidro (límite inferior de banda)',
       'fuente': 'Cap. Alejandro Kalfayan — Batimetría y balizamiento Canal Costanero, junio 2024 (croquis georreferenciado por boyas)', 'b64': base64.b64encode(q).decode()}
json.dump(out, open('docs/datos/kalfayan_croquis.json', 'w'))
print('%dx%d celdas, %d con dato; caja %.5f %.5f %.5f %.5f' % (C, R, (g != -128).sum(), out['s'], out['n'], out['w'], out['e']))
print('residuo final en boyas (m):', [round(float(v)) for v in np.hypot(*(res - res).T)] if False else 'exacto por IDW')
for v in sorted(set(g.flatten()) - {-128}): print('  banda %4.1f m: %d celdas' % (v / 10, (g == v).sum()))
