"""Boyado de las áreas de refulado del Canal Emilio Mitre (aviso que pasó Marto el 30/12/2026).
Reemplaza las 6 boyas especiales viejas por A1–A6, agrega B1–B9 e Y1–Y3, corrige los polígonos de puerto.json
y saca el área de tuberías S1–S4 (retirada). Se puede correr más de una vez."""
import json, pathlib
D = pathlib.Path(__file__).resolve().parent.parent / 'docs/datos'
g = lambda m: round(-(34 + m / 60), 6)
h = lambda m: round(-(58 + m / 60), 6)
L3, L5 = 'Amarilla, 3 destellos cada 15 s', 'Amarilla, 5 destellos cada 20 s'
P = {'A1': (30.12, 17.45), 'A2': (33.63, 13.13), 'A3': (31.87, 15.30), 'A4': (34.72, 15.56), 'A5': (32.09, 18.77), 'A6': (31.00, 18.52),
     'B1': (27.98, 16.62), 'B2': (29.42, 18.30), 'B3': (30.18, 19.33), 'B4': (31.10, 20.40), 'B5': (28.72, 22.87), 'B6': (24.60, 25.78),
     'B7': (23.53, 24.53), 'B8': (22.05, 21.48), 'B9': (25.02, 19.05),
     'Y1': (34.05, 21.56), 'Y2': (34.29, 21.09), 'Y3': (34.48, 21.27)}
LUZ = {'A': L3, 'Y': L5}  # el aviso no da la luz de las B
def leer(n): return json.loads((D / n).read_text(encoding='utf-8'))
def escribir(n, d): (D / n).write_text(json.dumps(d, ensure_ascii=False), encoding='utf-8')
anillo = lambda orden: [[g(P[k][0]), h(P[k][1])] for k in orden + orden[:1]]

s = leer('senales_vnt.json')
s['senales'] = [x for x in s['senales'] if x['sec'] != 'ESPECIALES']
for k, (a, b) in P.items():
    x = {'km': k, 's': 'BAmL', 'f': 'ESPECIAL', 't': 'Boya', 'c': ['#D9B300'], 'lum': True, 'sec': 'ESPECIALES', 'lat': g(a), 'lon': h(b)}
    if k[0] in LUZ: x['luz'] = LUZ[k[0]]
    s['senales'].append(x)
escribir('senales_vnt.json', s)

p = leer('puerto.json')
F = 'Aviso de boyado, 12/2026'
p['areas'] = [a for a in p['areas'] if a['n'] == 'Zona de vertido (refulado)'] + [
    {'n': 'Área de refulado (B)', 'c': anillo(['B%d' % i for i in range(1, 10)]), 'fuente': F},
    {'n': 'Área de refulado (A)', 'c': anillo(['A1', 'A3', 'A2', 'A4', 'A5', 'A6']), 'fuente': F},
    {'n': 'Depósito de cañerías (temporal)', 'c': anillo(['Y1', 'Y2', 'Y3']), 'fuente': F}]
p['boyas'] = [b for b in p['boyas'] if (b['lat'], b['lon']) not in ((-34.557007, -58.283329), (-34.560046, -58.287299))]  # S4 y S3, retiradas
escribir('puerto.json', p)

q = leer('peligros.json')
q['peligros'] = [x for x in q['peligros'] if not str(x.get('n', '')).startswith('Tuberías sumergidas · Fl(3)Y')]
escribir('peligros.json', q)
print(len(s['senales']), 'señales ·', len(p['areas']), 'áreas ·', len(q['peligros']), 'peligros')
