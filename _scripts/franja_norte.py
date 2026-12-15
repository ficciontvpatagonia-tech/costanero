#!/usr/bin/env python3
"""Franja sin profundidad entre la grilla H-118 (hasta 34°06′ S) y la de Carmelo (H-1101, desde 34°04′ S) y la costa uruguaya
al E de la H-1101 (Pta. Piedras, Canal Santo Domingo). Pedido de Marto 15/12/2026: «¿no se puede completar con la carta?».

Entradas: datos/carta/h118_norte.geojson (vectorizar_carta.py H11801.KAP -58.45 -34.105 -58.18 -33.99)
          datos/sondajes_h118_norte.json (33 sondajes H-118 leídos a ojo, _trabajo/franja/) + vecinos para empalmar:
          sondajes H-1101 al S de 34°03′ y H-118 al N de 34°08′
Salidas:  docs/datos/profundidad_franja.json (ref 'shn', prio 1.5: debajo de Carmelo y de la grilla H-118)
          docs/datos/carta_franja.geojson (solo fuera de la H-1101 y al N de 34°06′; tierra incluida)"""
import json, base64, pathlib
import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import griddata
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import shape, box, mapping
from shapely.ops import unary_union

R = pathlib.Path(__file__).resolve().parent.parent
W, S, E, N = -58.45, -34.105, -58.18, -33.99
CEL = 0.0008
cols, rows = int(round((E - W) / CEL)), int(round((N - S) / CEL))
H1101 = box(-58.4320, -34.0662, -58.2708, -33.9770)
carta = json.load(open(R / "datos/carta/h118_norte.geojson"))["features"]
son = json.load(open(R / "datos/sondajes_h118_norte.json"))["sondajes"]
son += [s for s in json.load(open(R / "datos/sondajes_h1101.json"))["sondajes"] if s["z"] is not None and s["lat"] < -34.05]
son += [s for s in json.load(open(R / "datos/sondajes_h118.json"))["sondajes"] if s["lat"] > -34.13 and s["lon"] > W]
son += [s for s in json.load(open(R / "datos/sondajes_h118_este.json"))["sondajes"] if s["lat"] > -34.13 and s["lon"] < E]

G = {z: unary_union([shape(f["geometry"]).buffer(0) for f in carta if f["properties"].get("z") == z]) for z in ("tierra", "seca", "agua", "profunda")}
ij = lambda lon, lat: ((lon - W) / CEL, (N - lat) / CEL)
def masc(g):
    im = Image.new("L", (cols, rows), 0); d = ImageDraw.Draw(im)
    for p in ([g] if g.geom_type == "Polygon" else getattr(g, "geoms", [])):
        if p.geom_type != "Polygon": continue
        d.polygon([ij(*c) for c in p.exterior.coords], fill=1)
        for h in p.interiors: d.polygon([ij(*c) for c in h.coords], fill=0)
    return np.array(im, bool)
seca, prof, tierra = masc(G["seca"]), masc(G["profunda"]), masc(G["tierra"])
agua = masc(G["agua"]) | prof
pts = [(ij(s["lon"], s["lat"]), s["z"]) for s in son]
borde = seca & ~ndimage.binary_erosion(seca); ys, xs = np.nonzero(borde)
pts += [((x, y), 0.0) for y, x in zip(ys[::2], xs[::2])]
P = np.array([p[0] for p in pts]); Z = np.array([p[1] for p in pts])
gy, gx = np.mgrid[0:rows, 0:cols]
z = griddata(P, Z, (gx + 0.5, gy + 0.5), method="linear")
dist, _ = cKDTree(np.array([ij(s["lon"], s["lat"]) for s in son])).query(np.c_[(gx + 0.5).ravel(), (gy + 0.5).ravel()])
z[(dist.reshape(rows, cols) * CEL * 111000) > 2500] = np.nan  # 1:100.000: sondajes cada ~1–2 km
z[seca] = -0.1
z[prof] = np.where(np.isnan(z[prof]), 5.0, np.maximum(z[prof], 5.0))
z[tierra & ~seca] = np.nan
z[~(agua | seca)] = np.nan
val = ~np.isnan(z); zz = np.where(val, z, 0)
zs = ndimage.gaussian_filter(zz, 1.0) / np.maximum(ndimage.gaussian_filter(val.astype(float), 1.0), 1e-6)
z = np.where(val, np.minimum(zs, np.where(seca, -0.1, 99)), np.nan)
for (x, y), v in pts:
    c, r = int(x), int(y)
    if 0 <= r < rows and 0 <= c < cols and not np.isnan(z[r, c]): z[r, c] = min(z[r, c], v)
q = np.where(np.isnan(z), -128, np.clip(np.round(z * 10), -127, 127)).astype(np.int8)
sal = R / "docs/datos/profundidad_franja.json"
sal.write_text(json.dumps({"w": W, "s": S, "e": E, "n": N, "cols": cols, "rows": rows, "ref": "shn",
                           "unidad": "decimetros al cero de la carta, -128 sin dato",
                           "fuente": "Sondajes SHN H-118 (ed. 2016), franja Carmelo–Martín García, interpolados; aproximado",
                           "b64": base64.b64encode(q.tobytes()).decode()}), encoding="utf-8")
v = q[q > -128] / 10
print(f"grilla franja {cols}x{rows}; con dato {v.size}; <1 m: {(v < 1).mean():.0%}; {sal.stat().st_size // 1024} KB")

# carta: fuera de la H-1101 y al N de 34°06′ (al S ya están carta.geojson / carta_este.geojson); al E de 58°12′ está costa_uy (OSM)
zona = box(W, -34.1005, -58.20, N).difference(H1101.buffer(-0.0003))
feats = []
for zc in ("agua", "profunda", "seca", "tierra"):
    g = G[zc].intersection(zona).simplify(0.0001, preserve_topology=True)
    for p in ([g] if g.geom_type == "Polygon" else getattr(g, "geoms", [])):
        if p.geom_type != "Polygon" or p.area < 2e-7: continue
        feats.append({"type": "Feature", "properties": {"z": zc, "fuente": "SHN H-118 (franja norte)"},
                      "geometry": json.loads(json.dumps(mapping(p)), parse_float=lambda x: round(float(x), 6))})
(R / "docs/datos/carta_franja.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":")), encoding="utf-8")
print("carta franja", len(feats), "polígonos", (R / "docs/datos/carta_franja.geojson").stat().st_size // 1024, "KB")
img = np.zeros((rows, cols, 3), np.uint8); img[:] = (200, 200, 200); dd = np.where(q > -128, q / 10, np.nan)
img[dd < 1] = (20, 20, 20); img[(dd >= 1) & (dd < 2)] = (120, 190, 235); img[(dd >= 2) & (dd < 4)] = (190, 225, 245); img[dd >= 4] = (240, 248, 253)
img[np.isnan(dd) & tierra] = (242, 223, 107)
Image.fromarray(img).resize((cols * 3, rows * 3), Image.NEAREST).save(R / "_trabajo/franja/control_grilla.png")
