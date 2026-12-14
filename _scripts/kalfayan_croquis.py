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
ok &= mask
# píxel → metros (afín + corrección IDW de los residuos en las boyas)
px = xs[ok].astype(float); py = ys[ok].astype(float); band = np.array(VAL)[k[ok]]
X = s[0]*px + s[1]*py + s[2]; Yv = s[3]*px + s[4]*py + s[5]
d2 = (px[:, None] - PP[None, :, 0])**2 + (py[:, None] - PP[None, :, 1])**2 + 1; w = 1 / d2**1.5; w /= w.sum(1, keepdims=True)
X += w @ res[:, 0]; Yv += w @ res[:, 1]
lat = lat0 + Yv / ky; lon = lon0 + X / kx
DLAT, DLON = 0.00009, 0.00011  # ~10 m
s_, n_, w_, e_ = lat.min(), lat.max(), lon.min(), lon.max()
R = int((n_ - s_) / DLAT) + 1; C = int((e_ - w_) / DLON) + 1
g = np.full((R, C), 127, int)
r = ((n_ - lat) / DLAT).astype(int); c = ((lon - w_) / DLON).astype(int)
np.minimum.at(g, (r, c), band)
g[g == 127] = -128
# huecos (íconos de boyas, textos): rellenar con el mínimo de los vecinos, hasta 4 pasadas
for _ in range(4):
    h = g == -128; G = np.where(h, 999, g); m = np.full_like(G, 999)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1): m = np.minimum(m, np.roll(np.roll(G, dy, 0), dx, 1))
    cuenta = sum((np.roll(np.roll(~h, dy, 0), dx, 1)).astype(int) for dy in (-1, 0, 1) for dx in (-1, 0, 1))
    g = np.where(h & (cuenta >= 4) & (m < 999), m, g)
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
