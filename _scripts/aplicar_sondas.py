#!/usr/bin/env python3
"""Corrige la grilla de la carta H-118 con las sondas de ecosonda de Marto (batimetria/ecosonda.json).

Entrada: datos/profundidad_carta.json (la carta sola, de crear_grilla.py) + batimetria/ecosonda.json (sondas_ecosonda.py)
⚠ Marto 14/12: las sondas de usuarios son SOLO CONTROL; NO modifican la batimetría. Si hay discrepancias fuertes se evalúan a mano.
Salida:  _privado/control_sondas_grilla.json (grilla de prueba, solo para comparar; NUNCA va a la app)

Reglas (Marto 14/12/2026: "el error de olas y escora es mínimo; 50 cm o más es algo a corregir"):
  · sondas a menos de JUNTAR m entre sí = un solo lugar → manda la MÁS BAJA (no se promedia: el promedio esconde el bajo)
  · dif = sonda − carta en ese punto
      dif ≤ −BAJO_MIN  → la carta se BAJA a lo medido (seguridad: aunque sea menos de 50 cm)
      dif ≥ +HONDO_MIN → la carta se SUBE a lo medido
      en el medio      → no se toca (diferencia chica: error de escora, ola, altura del río)
  · la corrección se reparte alrededor de cada sonda con una campana de radio RADIO m (se desvanece a ~2,5×RADIO)
  · NO se sube la carta dentro ni cerca (CERCA_UNEN m) del corredor Costanero y los canales UNEN: ahí manda UNEN,
    y el borde de un canal dragado no dice nada del banco de al lado
  · donde hay una sonda más baja cerca, gana la más baja
  · sondas de más de VENCE días pesan cada vez menos (a los 2×VENCE ya no cuentan): el fondo cambia
"""
import base64, datetime as dt, json, math, pathlib
import numpy as np
from shapely.geometry import Point, Polygon

R = pathlib.Path(__file__).resolve().parent.parent
BAJO_MIN, HONDO_MIN = 0.20, 0.50
RADIO, JUNTAR, CERCA_UNEN, VENCE = 250, 60, 150, 365

base = json.loads((R / 'datos/profundidad_carta.json').read_text())
C, F = base['cols'], base['rows']
q = np.frombuffer(base64.b64decode(base['b64']), np.int8).reshape(F, C).astype(float)
z = np.where(q == -128, np.nan, q / 10)

def carta(lat, lon):  # misma bilineal que profEn() de la app
    fx = (lon - base['w']) / (base['e'] - base['w']) * C - .5; fy = (base['n'] - lat) / (base['n'] - base['s']) * F - .5
    x0, y0 = math.floor(fx), math.floor(fy); tx, ty = fx - x0, fy - y0
    v = [z[y0, x0], z[y0, x0 + 1], z[y0 + 1, x0], z[y0 + 1, x0 + 1]]; w = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty]
    p = sum(b for a, b in zip(v, w) if not np.isnan(a))
    return None if p < .5 else sum(a * b for a, b in zip(v, w) if not np.isnan(a)) / p

# Zonas UNEN (mismas que la app)
B = {b['name']: (b['lat'], b['lon']) for b in json.loads((R / 'docs/datos/boyas.json').read_text())['boyas']}
def pasillo(eje, m):
    izq, der = [], []
    for i, p in enumerate(eje):
        a, b = eje[max(i - 1, 0)], eje[min(i + 1, len(eje) - 1)]; kx, ky = 111320 * math.cos(math.radians(p[0])), 110540
        dx, dy = (b[1] - a[1]) * kx, (b[0] - a[0]) * ky; L = math.hypot(dx, dy) or 1; dx, dy = dx / L, dy / L
        izq.append((p[1] - dy * m / kx, p[0] + dx * m / ky)); der.append((p[1] + dy * m / kx, p[0] - dx * m / ky))
    return Polygon(izq + der[::-1])
med = lambda a, b: ((B[a][0] + B[b][0]) / 2, (B[a][1] + B[b][1]) / 2)
rojas = ['KM 24 (Roja)', 'KM 23', 'KM 22 ROJA', 'KM 21 ROJO', 'KM 20.2 ROJA', 'KM 19.3 EX C1']
verdes = ['KM 24 (Verde)', 'KM 23 VERDE', 'KM 22 VERDE', 'KM 21 VERDE', 'KM 20.2 VERDE EX C2', 'KM 19.3 EX C1']
UNEN = [Polygon([(B[n][1], B[n][0]) for n in rojas + verdes[::-1]]),
        pasillo([B['KM 23'], med('KM 24 (Roja)', 'KM 24 (Verde)'), med('Puerto San Isidro (Roja)', 'Puerto San Isidro (Verde)'), B['Las Heras']], 90),
        pasillo([B[n] for n in ['KM 23', 'RIVADEMAR 1', 'RIVADEMAR 2', 'RIVADEMAR 3', 'RIVADEMAR VIGA SAN ANTONIO']], 60)]
def cerca_unen(lat, lon):
    p = Point(lon, lat); k = 111320 * math.cos(math.radians(lat))
    return any(u.distance(p) * k < CERCA_UNEN for u in UNEN)

def dist(a, b): return math.hypot((a['lat'] - b['lat']) * 110540, (a['lon'] - b['lon']) * 111320 * math.cos(math.radians(a['lat'])))

sondas = json.loads((R / 'batimetria/ecosonda.json').read_text())['sondas']
hoy = dt.datetime.now()
lugares = []  # agrupar: manda la más baja
for s in sorted(sondas, key=lambda s: s['prof_h118']):
    if any(dist(s, l) < JUNTAR for l in lugares): continue
    lugares.append(s)

kx, ky = 111320 * math.cos(math.radians((base['n'] + base['s']) / 2)), 110540
lon_c = base['w'] + (np.arange(C) + .5) * (base['e'] - base['w']) / C
lat_c = base['n'] - (np.arange(F) + .5) * (base['n'] - base['s']) / F
sube_n, sube_w, baja = np.zeros((F, C)), np.zeros((F, C)), np.zeros((F, C))  # baja: corrección más negativa
informe = []
for s in lugares:
    c = carta(s['lat'], s['lon'])
    if c is None: informe.append((s, None, 'sin carta')); continue
    d = s['prof_h118'] - c
    dias = (hoy - dt.datetime.strptime(s['hora'], '%Y-%m-%d %H:%M')).days
    peso_t = 1 if dias <= VENCE else max(0, 2 - dias / VENCE)
    if d <= -BAJO_MIN: accion = 'baja'
    elif d >= HONDO_MIN: accion = 'sube' if not cerca_unen(s['lat'], s['lon']) else 'UNEN manda'
    else: accion = 'igual'
    informe.append((s, c, accion))
    if accion not in ('baja', 'sube') or not peso_t: continue
    x = (lon_c[None, :] - s['lon']) * kx; y = (lat_c[:, None] - s['lat']) * ky
    w = np.exp(-(x * x + y * y) / RADIO ** 2) * peso_t; w[w < 0.01] = 0
    if accion == 'baja': baja = np.minimum(baja, d * w)
    else: sube_n += d * w; sube_w += w

sube = np.where(sube_w > 0, sube_n / np.maximum(sube_w, 1e-9) * np.minimum(sube_w, 1), 0)
nueva = z + sube
nueva = np.where(baja < 0, np.minimum(nueva, z + baja), nueva)
nq = np.where(np.isnan(nueva), -128, np.clip(np.round(nueva * 10), -127, 127)).astype(np.int8)

out = {k: v for k, v in base.items() if k != 'b64'}
out['fuente'] = base['fuente'] + f' + {len(lugares)} sondas de ecosonda (M. Subirá, al {hoy:%d/%m/%Y})'
out['b64'] = base64.b64encode(nq.tobytes()).decode()
(R / '_privado/control_sondas_grilla.json').write_text(json.dumps(out), encoding='utf-8')  # solo control, no se publica
cambio = np.abs(nq.astype(int) - np.where(np.isnan(z), -128, np.round(z * 10)).astype(int))
print(f'{len(sondas)} sondas → {len(lugares)} lugares · celdas cambiadas {int((cambio > 0).sum())} · máx {cambio.max() / 10:.1f} m')
for s, c, a in informe:
    print(f"  {s['hora']}  {s['lat']:.4f} {s['lon']:.4f}  medido {s['prof_h118']:5.2f}  carta {'  —  ' if c is None else f'{c:5.2f}'}  {a}")
