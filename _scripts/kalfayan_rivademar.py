#!/usr/bin/env python3
"""Relevamiento batimétrico aguaje Rivademar (Cap. A. Kalfayan, 12/9/2025; cero hidro San Isidro ≈ cero nuevo UNEN)
→ docs/datos/kalfayan_rivademar.json (PROTEGIDO: solo Supabase con sesión; subir con subir_protegido.py).
Fuente: PDF vectorial con grilla Gauss-Krüger (los números corresponden a faja 6, MC -57°). Colores → profundidad
(cota INFERIOR de cada banda, conservador). Celdas ~5 m; en cada celda se toma la banda más baja."""
import math, json, base64, pathlib, subprocess
from PIL import Image
R = pathlib.Path(__file__).resolve().parent.parent
PDF = R / '_privado/organismos/kalfayan_2026-12-14/RELEVAMIENTO BATIMETRICO A RIVADEMAR ISOBATAS.pdf'
PNG = R / '_privado/kalfayan/riv20.png'
DPI = 20
if not PNG.exists(): subprocess.run(['pdftoppm', '-r', str(DPI), '-png', '-singlefile', str(PDF), str(PNG)[:-4]], check=True)
a=6378137.0; f=1/298.257222101; e2=f*(2-f); ep2=e2/(1-e2)
def M(phi):
    e4=e2*e2; e6=e4*e2
    return a*((1-e2/4-3*e4/64-5*e6/256)*phi-(3*e2/8+3*e4/32+45*e6/1024)*math.sin(2*phi)+(15*e4/256+45*e6/1024)*math.sin(4*phi)-(35*e6/3072)*math.sin(6*phi))
M90 = M(math.radians(-90))
def inv(E, N, lon0=-57, FE=6500000):
    Mp = N + M90; e1=(1-math.sqrt(1-e2))/(1+math.sqrt(1-e2)); mu=Mp/(a*(1-e2/4-3*e2**2/64-5*e2**3/256))
    p1=mu+(3*e1/2-27*e1**3/32)*math.sin(2*mu)+(21*e1**2/16-55*e1**4/32)*math.sin(4*mu)+(151*e1**3/96)*math.sin(6*mu)+(1097*e1**4/512)*math.sin(8*mu)
    C1=ep2*math.cos(p1)**2; T1=math.tan(p1)**2; N1=a/math.sqrt(1-e2*math.sin(p1)**2); R1=a*(1-e2)/(1-e2*math.sin(p1)**2)**1.5; D=(E-FE)/N1
    lat=p1-(N1*math.tan(p1)/R1)*(D*D/2-(5+3*T1+10*C1-4*C1*C1-9*ep2)*D**4/24+(61+90*T1+298*C1+45*T1*T1-252*ep2-3*C1*C1)*D**6/720)
    lon=(D-(1+2*T1+C1)*D**3/6+(5-2*C1+28*T1-3*C1*C1+8*ep2+24*T1*T1)*D**5/120)/math.cos(p1)
    return math.degrees(lat), lon0+math.degrees(lon)
# georreferencia del PDF (pt): rótulos de grilla cada 100 m = 567 pt
xc = lambda x: 6362100 + (x - 2714.355) / 5.67
yc = lambda y: 6188900 - (y - 456.118) / 5.67
RAMPA = [(255,42,0),(255,99,23),(255,145,46),(255,191,88),(255,226,134),(255,248,183),(229,255,229),(183,247,255),(137,227,255),(88,191,255),(46,145,255)]
COTA  = [-0.1, 0.0, 0.5, 1.0, 1.75, 2.0, 2.75, 3.0, 3.5, 4.0, 4.5]   # m, cota inferior de cada color (calibrada con los rótulos de isobatas)
im = Image.open(PNG).convert('RGB'); W, H = im.size; px = im.load(); k = 72 / DPI
DLAT, DLON = 0.000045, 0.000055   # ~5 m
celdas = {}
for j in range(0, H):
    for i in range(0, W):
        c = px[i, j]
        if c not in RAMPA: continue
        lat, lon = inv(xc(i * k), yc(j * k))
        key = (round(lat / DLAT), round(lon / DLON)); v = COTA[RAMPA.index(c)]
        if key not in celdas or v < celdas[key]: celdas[key] = v
ys = [k_[0] for k_ in celdas]; xs = [k_[1] for k_ in celdas]
y0, y1, x0, x1 = min(ys), max(ys), min(xs), max(xs); rows, cols = y1 - y0 + 1, x1 - x0 + 1
q = bytearray([128] * (rows * cols))  # -128 sin dato
for (y, x), v in celdas.items(): q[(y1 - y) * cols + (x - x0)] = int(round(v * 10)) & 0xff
# rellenar huecos de 1 celda (rótulos, líneas) con el mínimo de los vecinos
qq = bytes(q)
def val(b): return b - 256 if b > 127 else b
for r in range(1, rows - 1):
    for c in range(1, cols - 1):
        if val(qq[r * cols + c]) != -128: continue
        vec = [val(qq[(r + dr) * cols + c + dc]) for dr in (-1, 0, 1) for dc in (-1, 0, 1) if (dr or dc)]
        vec = [v for v in vec if v != -128]
        if len(vec) >= 5: q[r * cols + c] = min(vec) & 0xff
# motas de 1 celda (puntos/rótulos del PDF leídos como otra banda): si TODAS las vecinas están por encima, toma la menor de ellas
for _ in range(2):
    qq = bytes(q)
    for r in range(1, rows - 1):
        for c in range(1, cols - 1):
            v0 = val(qq[r * cols + c])
            vec = [val(qq[(r + dr) * cols + c + dc]) for dr in (-1, 0, 1) for dc in (-1, 0, 1) if (dr or dc)]
            vec = [v for v in vec if v != -128]
            if len(vec) >= 6 and (v0 == -128 or all(v > v0 for v in vec)): q[r * cols + c] = min(vec) & 0xff
out = {'ref': 'kalfayan', 'anio': '2025', 'w': (x0 - 0.5) * DLON, 'e': (x1 + 0.5) * DLON, 's': (y0 - 0.5) * DLAT, 'n': (y1 + 0.5) * DLAT, 'cols': cols, 'rows': rows,
       'unidad': 'decimetros al cero hidro San Isidro (≈ cero nuevo UNEN), -128 sin dato',
       'fuente': 'Relevamiento batimétrico aguaje Rivademar · Cap. Alejandro Kalfayan · 12/9/2025 · publicado con autorización',
       'b64': base64.b64encode(bytes(q)).decode()}
(R / 'docs/datos/kalfayan_rivademar.json').write_text(json.dumps(out), encoding='utf-8')
print(f'{cols}x{rows} celdas, {len(celdas)} con dato, caja', round(out["s"],5), round(out["n"],5), round(out["w"],5), round(out["e"],5))
