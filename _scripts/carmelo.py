#!/usr/bin/env python3
"""Zona Carmelo (pedido de Marto 15/12/2026): carta y profundidad desde la SHN H-1101 (ed. 2016, 1:25.000,
«Canales Martín García de Km 127,2 a Km 137,3 · Río Paraná Guazú de Km 122,0 a Km 128,2»).

Cubre Carmelo, el Canal Camacho (acceso balizado No.1–No.10), Isla Sola, el Canal Sur Isla Sola, el arranque del Canal
Santo Domingo, el Canal Principal (Martín García) y la desembocadura del Paraná Guazú.

Entradas: datos/carta/h1101.geojson  (vectorizar_carta.py sobre H110101.KAP, caja = extensión REAL del raster:
            -58.4320 -34.0662 -58.2708 -33.9770; con la caja del PLY salen franjas falsas en los bordes)
          datos/sondajes_h1101.json  (391 sondajes leídos a ojo sobre la posición exacta de cada número, ver
            _trabajo/carmelo/: tokens → hojas numeradas → lecturas.txt; control visual en control1/2.png)
Cero: la H-1101 refiere al hidrómetro Guazú-Desembocadura (Km 131,7). Comparada con los sondajes de la H-118 en la misma
      zona la diferencia media es ≈ 0 (mismos relevamientos SOHMA/CARP) → se trata como el cero de la H-118.
Salidas: docs/datos/carta_carmelo.geojson · docs/datos/profundidad_carmelo.json (ref 'carmelo': la app usa la altura de
         Martín García) → después: relleno_h116.py, darsenas_osm.py y subir_protegido.py"""
import json, base64, pathlib
import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import griddata
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import shape, box, mapping, Polygon
from shapely.ops import unary_union

R = pathlib.Path(__file__).resolve().parent.parent
W, S, E, N = -58.4320, -34.0662, -58.2708, -33.9770
CEL = 0.0004  # ~40 m (la carta es 1:25.000)
cols, rows = int(round((E - W) / CEL)), int(round((N - S) / CEL))
LEYENDA = box(-58.4140, -34.0662, -58.3915, -34.0455)  # «Diagrama de origen de documentos» sobre tierra argentina

carta = json.load(open(R / "datos/carta/h1101.geojson"))["features"]
son = [s for s in json.load(open(R / "datos/sondajes_h1101.json"))["sondajes"] if s["z"] is not None]

def union(z):
    return unary_union([shape(f["geometry"]).buffer(0) for f in carta if f["properties"].get("z") == z])
G = {z: union(z) for z in ("tierra", "seca", "agua", "profunda")}
# escolleras del puerto (OpenStreetMap, trazadas de imagen satelital): tierra. La parte de la Escollera Norte que queda bajo
# el agua (H-1101: «se cubre con 0,3 m») no se ve en la imagen → va aparte como línea de peligro (peligros.json → lineas)
osm = json.load(open(R / "datos/osm_carmelo.json"))["elements"]
ESCOLLERAS = unary_union([Polygon([(p["lon"], p["lat"]) for p in e["geometry"]]).buffer(0.00002) for e in osm
                          if e["type"] == "way" and e["tags"].get("man_made") in ("breakwater", "groyne") and len(e.get("geometry", [])) > 3])
G["tierra"] = G["tierra"].union(LEYENDA).union(ESCOLLERAS)
for z in ("seca", "agua", "profunda"): G[z] = G[z].difference(LEYENDA).difference(ESCOLLERAS)

ij = lambda lon, lat: ((lon - W) / CEL, (N - lat) / CEL)
def mascara_geom(g):
    im = Image.new("L", (cols, rows), 0); d = ImageDraw.Draw(im)
    for p in ([g] if g.geom_type == "Polygon" else getattr(g, "geoms", [])):
        if p.geom_type != "Polygon": continue
        d.polygon([ij(*c) for c in p.exterior.coords], fill=1)
        for h in p.interiors: d.polygon([ij(*c) for c in h.coords], fill=0)
    return np.array(im, bool)

seca, prof, tierra = mascara_geom(G["seca"]), mascara_geom(G["profunda"]), mascara_geom(G["tierra"])
agua = mascara_geom(G["agua"]) | prof

pts = [(ij(s["lon"], s["lat"]), s["z"]) for s in son]
borde = seca & ~ndimage.binary_erosion(seca)  # el borde de lo que se seca vale 0
ys, xs = np.nonzero(borde)
pts += [((x, y), 0.0) for y, x in zip(ys[::3], xs[::3])]
P = np.array([p[0] for p in pts]); Z = np.array([p[1] for p in pts])
gy, gx = np.mgrid[0:rows, 0:cols]
z = griddata(P, Z, (gx + 0.5, gy + 0.5), method="linear")
arbol = cKDTree(np.array([ij(s_["lon"], s_["lat"]) for s_ in son]))
dist, _ = arbol.query(np.c_[(gx + 0.5).ravel(), (gy + 0.5).ravel()])
z[(dist.reshape(rows, cols) * CEL * 111000) > 1200] = np.nan  # lejos de todo sondaje: sin dato (no inventar)
z[seca] = -0.1
z[prof] = np.where(np.isnan(z[prof]), 5.0, np.maximum(z[prof], 5.0))  # blanco de la carta = canal profundo
z[tierra & ~seca] = np.nan
z[~(agua | seca)] = np.nan
val = ~np.isnan(z)
zz = np.where(val, z, 0); ww = val.astype(float)
zs = ndimage.gaussian_filter(zz, 1.0) / np.maximum(ndimage.gaussian_filter(ww, 1.0), 1e-6)
z = np.where(val, np.minimum(zs, np.where(seca, -0.1, 99)), np.nan)
# el suavizado no puede hacer más hondo un sondaje medido: en la celda de cada sondaje manda el menor
for (x, y), v in pts:
    c, r = int(x), int(y)
    if 0 <= r < rows and 0 <= c < cols and not np.isnan(z[r, c]): z[r, c] = min(z[r, c], v)
q = np.where(np.isnan(z), -128, np.clip(np.round(z * 10), -127, 127)).astype(np.int8)
sal = R / "docs/datos/profundidad_carmelo.json"
sal.write_text(json.dumps({"w": W, "s": S, "e": E, "n": N, "cols": cols, "rows": rows, "ref": "carmelo",
                           "unidad": "decimetros al cero de la carta (H-1101 ≈ H-118), -128 sin dato",
                           "fuente": "Sondajes SHN H-1101 (ed. 2016, 1:25.000), interpolados; aproximado",
                           "b64": base64.b64encode(q.tobytes()).decode()}), encoding="utf-8")
v = q[q > -128] / 10
print(f"grilla carmelo {cols}x{rows}; con dato {v.size} celdas; <1 m: {(v < 1).mean():.0%}; {sal.stat().st_size // 1024} KB")

# carta para el mapa (tierra incluida: fuera de las cartas de detalle solo estaba la H-116)
feats = []
for zc in ("agua", "profunda", "seca", "tierra"):
    g = G[zc]
    if zc == "seca": g = g.difference(G["tierra"].buffer(-0.00005))
    g = g.simplify(0.00006, preserve_topology=True)
    for p in ([g] if g.geom_type == "Polygon" else getattr(g, "geoms", [])):
        if p.geom_type != "Polygon" or p.area < 1e-7: continue
        feats.append({"type": "Feature", "properties": {"z": zc, "fuente": "SHN H-1101"},
                      "geometry": json.loads(json.dumps(mapping(p)), parse_float=lambda x: round(float(x), 6))})
(R / "docs/datos/carta_carmelo.geojson").write_text(json.dumps({"type": "FeatureCollection", "caja": {"w": W, "s": S, "e": E, "n": N},
    "fuente": "SHN H-1101 (ed. 2016), redibujada", "features": feats}, separators=(",", ":")), encoding="utf-8")
print("carta carmelo", len(feats), "polígonos", (R / "docs/datos/carta_carmelo.geojson").stat().st_size // 1024, "KB")

# control
img = np.zeros((rows, cols, 3), np.uint8); img[:] = (200, 200, 200)
dd = np.where(q > -128, q / 10, np.nan)
img[dd < 1] = (20, 20, 20); img[(dd >= 1) & (dd < 2)] = (120, 190, 235); img[(dd >= 2) & (dd < 4)] = (190, 225, 245); img[dd >= 4] = (240, 248, 253)
img[np.isnan(dd) & tierra] = (242, 223, 107)
Image.fromarray(img).resize((cols * 3, rows * 3), Image.NEAREST).save(R / "_trabajo/carmelo/control_grilla.png")

# sondajes para mostrar en el mapa (capa de números): clave propia 'h1101' dentro de sondajes.json
sj = R / "docs/datos/sondajes.json"; d = json.load(open(sj))
d["h1101"] = [[round(s_["lat"], 5), round(s_["lon"], 5), s_["z"]] for s_ in son]
if "H-1101" not in d["fuente"]: d["fuente"] += " · SHN H-1101 (ed. 2016, Carmelo; cero ≈ H-118)"
sj.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("sondajes.json: h1101", len(d["h1101"]))
