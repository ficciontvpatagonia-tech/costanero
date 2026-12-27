#!/usr/bin/env python3
"""Compara las sondas de ecosonda (batimetria/ecosonda.json) con LO QUE MUESTRA LA APP (mismo orden que aguaEn():
Kalfayan Rivademar 2025 → Kalfayan Costanero 2024 → carta H-118 con mínimos UNEN). Todo al cero H-118.
SOLO CONTROL (Marto 14/12): no cambia la batimetría.
Antes: respaldo_cuentas.py --ya && .venv/bin/python _scripts/sondas_ecosonda.py
Uso: .venv/bin/python _scripts/comparar_sondas.py [AAAA-MM-DD]"""
import base64, json, math, pathlib, sys
import numpy as np
from shapely.geometry import Point, Polygon
R = pathlib.Path(__file__).resolve().parent.parent
DIF, DETER = 0.12, 1.20

def grilla(f, suma=0):
    d = json.loads((R / 'docs/datos' / f).read_text())
    q = np.frombuffer(base64.b64decode(d['b64']), np.int8).reshape(d['rows'], d['cols']).astype(float)
    d['z'] = np.where(q == -128, np.nan, q / 10 + suma); return d

def prof(d, lat, lon):
    if not (d['w'] <= lon <= d['e'] and d['s'] <= lat <= d['n']): return None
    fx = (lon - d['w']) / (d['e'] - d['w']) * d['cols'] - .5; fy = (d['n'] - lat) / (d['n'] - d['s']) * d['rows'] - .5
    x, y = math.floor(fx), math.floor(fy)
    if x < 0 or y < 0 or x + 1 >= d['cols'] or y + 1 >= d['rows']: return None
    tx, ty = fx - x, fy - y; z = d['z']
    v = [z[y, x], z[y, x+1], z[y+1, x], z[y+1, x+1]]; w = [(1-tx)*(1-ty), tx*(1-ty), (1-tx)*ty, tx*ty]
    p = sum(b for a, b in zip(v, w) if not np.isnan(a))
    return None if p < .5 else sum(a*b for a, b in zip(v, w) if not np.isnan(a)) / p

B = {b['name']: (b['lat'], b['lon']) for b in json.loads((R / 'docs/datos/boyas.json').read_text())['boyas']}
med = lambda a, b: ((B[a][0]+B[b][0])/2, (B[a][1]+B[b][1])/2)
def pasillo(eje, m):
    iz, de = [], []
    for i, p in enumerate(eje):
        a, b = eje[max(i-1, 0)], eje[min(i+1, len(eje)-1)]; kx, ky = 111320*math.cos(math.radians(p[0])), 110540
        dx, dy = (b[1]-a[1])*kx, (b[0]-a[0])*ky; L = math.hypot(dx, dy) or 1; dx, dy = dx/L, dy/L
        iz.append((p[1]-dy*m/kx, p[0]+dx*m/ky)); de.append((p[1]+dy*m/kx, p[0]-dx*m/ky))
    return Polygon(iz + de[::-1])
ro = ['KM 24 (Roja)', 'KM 23', 'KM 22 ROJA', 'KM 21 ROJO', 'KM 20.2 ROJA', 'KM 19.3 EX C1']
ve = ['KM 24 (Verde)', 'KM 23 VERDE', 'KM 22 VERDE', 'KM 21 VERDE', 'KM 20.2 VERDE EX C2', 'KM 19.3 EX C1']
ZONAS = [('Costanero', DETER, Polygon([(B[n][1], B[n][0]) for n in ro + ve[::-1]])),
         ('Boca Luján', DETER, pasillo([B['KM 23'], med('KM 24 (Roja)', 'KM 24 (Verde)'), med('Puerto San Isidro (Roja)', 'Puerto San Isidro (Verde)'), B['Las Heras']], 90)),
         ('Rivademar', 1.0, pasillo([B[n] for n in ['KM 23', 'RIVADEMAR 1', 'RIVADEMAR 2', 'RIVADEMAR 3', 'RIVADEMAR VIGA SAN ANTONIO']], 60))]
KAL = [('Kalfayan 2025', grilla('kalfayan_rivademar.json', .1)), ('Kalfayan 2024', grilla('kalfayan_croquis.json', .1))]
H118 = grilla('profundidad.json')

def app(lat, lon):
    zona = next((z for z in ZONAS if z[2].contains(Point(lon, lat))), None); nz = zona[0] if zona else ''
    for n, g in KAL:
        v = prof(g, lat, lon)
        if v is not None: return v, n, nz
    v = prof(H118, lat, lon)
    if v is None: return None, '-', nz
    if zona and v < zona[1] + DIF: return zona[1] + DIF, 'UNEN', nz
    return v, 'carta', nz

if __name__ == '__main__':
    dia = sys.argv[1] if len(sys.argv) > 1 else ''; ds = []
    for s in json.loads((R / 'batimetria/ecosonda.json').read_text())['sondas']:
        if not s['hora'].startswith(dia): continue
        v, f, z = app(s['lat'], s['lon']); d = None if v is None else s['prof_h118'] - v
        if d is not None: ds.append(d)
        m = '' if d is None else '<<< MENOS AGUA' if d <= -.2 else '>> más agua' if d >= .5 else ''
        print(f"{s['hora']} {s['lat']:.5f} {s['lon']:.5f} lect {s['lectura']:.1f} río {s['rio_h118']:.2f} medido {s['prof_h118']:5.2f} app {'  -- ' if v is None else f'{v:5.2f}'} {'  --' if d is None else f'{d:+.2f}'} {f:13} {z:10} {m}")
    ds.sort()
    print(f"{len(ds)} comparables · mediana {ds[len(ds)//2]:+.2f} · menos agua (≤ −0,20): {sum(d <= -.2 for d in ds)} · más agua (≥ +0,50): {sum(d >= .5 for d in ds)}")
