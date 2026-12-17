#!/usr/bin/env python3
"""Balizamiento uruguayo → docs/datos/boyas_uy.json
Fuente: SOHMA, Publicación N° 5 «Lista de Faros y Señales Marítimas» (páginas corregidas que salen en los folletos mensuales,
2019–2026), extraída en _trabajo/sohma_faros/lf.json (lf.py: última versión de cada número), + estado de los avisos vigentes
(https://sohma.armada.mil.uy → Avisos a los Navegantes → «Avisos Vigentes», PDF diario → pdftotext -layout → vig.txt).
Para refrescar el estado: bajar el PDF nuevo, pasarlo a vig.txt y correr este script."""
import json, re, pathlib
R = pathlib.Path(__file__).resolve().parent.parent; T = R / '_trabajo/sohma_faros'
lf = json.loads((T / 'lf.json').read_text()); vig = (T / 'vig.txt').read_text()
d, m, a = re.search(r'ACTUALIZADA AL (\d+) DE (\w+) DE (\d{4})', vig).groups()
MES = 'ENERO FEBRERO MARZO ABRIL MAYO JUNIO JULIO AGOSTO SETIEMBRE OCTUBRE NOVIEMBRE DICIEMBRE'.split()
fecha = f"{int(d):02d}/{MES.index(m.replace('SEPT', 'SET')) + 1:02d}/{a}"
estado = {}
for n, t in re.findall(r'(?m)N[°º] ?(\d{4}(?:\.\d)?) ?[-–] ?(BOY.+|BALIZA.+)$', vig):
    e = [x for k, x in (('FALTA', 'FALTA'), ('APAGADA', 'apagada'), ('AVERIADA', 'averiada'), ('LUZ NO CONFIABLE', 'luz no confiable')) if k in t]
    c = re.search(r'CORRIDA (\d+) MTS AL (\w+)', t)
    if c: e.append(f'corrida {c[1]} m al {c[2]}')
    if e: estado[n] = ', '.join(e)
LUZ = {'4115': 'Des(4)R. 12s', '4125': 'Des(2)R. 6s', '4131': 'Des(3)R. 9s'}  # aviso definitivo 51/2024 (antes amarillas)
ZONA = [(1700, 1731, 'Juan Lacaze'), (1735, 1740, ''), (1745, 1760, 'Riachuelo'), (1762, 1800, 'Colonia'), (1805, 1807, 'Canal San Gabriel'), (1810, 1810, ''),
        (1815, 1825, 'Canal San Gabriel'), (1830, 1835, ''), (1837, 1850, 'Canal de López'), (1855, 1890, 'Río San Juan'), (1895, 1910, 'Conchillas'),
        (2095, 2115, 'Carmelo'), (2120, 2210, 'Canal Camacho'), (4055, 4650, 'Canal Martín García'), (8060, 8170, '')]
NOMBRE = {'1700': 'Piedras del Sauce', '1705': 'Baliza Escollera', '1710': 'Baliza Escollera de Cierre', '1720': 'Emisario', '1725': 'Emisario N° 1', '1730': 'Emisario N° 2',
 '1735': 'Punta Artilleros', '1740': 'Piedra Las Pipas', '1745': 'Recalada Riachuelo', '1750': 'Escollera Este', '1755': 'Escollera Oeste', '1760': 'Baliza Eje del Canal',
 '1762': 'Emisario Colonia', '1765': 'Escollera Oeste', '1770': 'Escollera Este', '1775': 'Puerto Franco', '1780': 'Boyarín Piedra', '1785': 'Faro Colonia', '1790': 'Baliza Santa Rita',
 '1795': 'Cachalote I', '1800': 'Faro Farallón', '1810': 'Bajo Garnet', '1830': 'Roca Anita', '1835': 'Los Muleques', '1837': 'Recalada Canal de López', '1855': 'Eje San Juan', '1890': 'Baliza Río San Juan',
 '1895': 'Muelle Conchillas', '2095': 'Escollera Sur', '2100': 'Escollera Norte', '2105': 'Paso de la Casilla', '2110': 'Toma de Agua', '2115': 'Boyarín Toma de Agua', '4135': 'Lambaré Norte', '4140': 'Lambaré',
 '4175': 'Roca Beaumanoir', '4220': 'Piedra Diamante', '4265': 'Río Batel', '4440': 'Roberto y Nélida', '4505': 'Muelle Martín García', '4630': 'Ciudad de Encarnación', '4645': 'Ciudad de Buenos Aires',
 '8060': 'Chata Paraná', '8065': 'Doña María Este', '8070': 'Doña María Oeste', '8075': 'Arenorte N° 6', '8080': 'Plutus', '8082': 'Draga Classic III', '8085': 'Apipé', '8090': 'Apipé', '8105': 'Concorde',
 '8110': 'Areferro 21', '8115': 'La Madrugada', '8120': 'Intramar V', '8125': 'Tung', '8150': 'Viena', '8155': 'Santa María Magdalena'}
FUERA = {'4135', '4140', '8130', '8135', '8140', '8145', '8160', '8165', '8170'}  # ya están en senales_vnt.json (Argentina)
TIPO = [('Peligro Aislado', 'peligro'), ('Cardinal', 'card'), ('Aguas Seguras', 'segura'), ('Especial', 'especial'), ('Bifurcación', 'bif'), ('Lateral Babor', 'verde'), ('Lateral Estribor', 'roja')]
out = []
for n in sorted(lf, key=float):
    f, la, lo, t = lf[n][-1]; z = next((z for i, s, z in ZONA if i <= float(n) <= s), None)
    if z is None or n in FUERA or lo > -57.42 or la < -34.62: continue
    u = re.sub(r"3[345]º\s?\d\d\.\d+[’']|5[78]º\s?\d\d\.\d+[’']", '', t); u = re.sub(r'\s+', ' ', u)
    if n == '8150': la, lo = -34.496333, -57.910167
    k = 'faro' if n in ('1785', '1800', '1760', '4220', '4505') else next((v for p, v in TIPO if p in u), None)
    if not k: k = 'verde' if 'Torre Verde' in u or 'Casco Verde' in u or 'Cónico Verde' in u or re.search(r'Des\.? ?V\.', u) else 'roja' if 'Roj' in u else 'especial'
    if n == '4125' or n == '4115': k = 'roja'
    if n == '2105': k = 'verde'
    if n == '1795': k = 'peligro'
    if n in ('4175', '4220'): z = ''
    luz = LUZ.get(n) or next(iter(re.findall(r'(?:Des|Q|Iso|V\.?Q)\.?(?:\([\d+]+\))?\.?\s?(?:\+Des)?\.?(?:L\.)?\s?(?:Amb|Am|B\.L|B|R|V)\. ?\d*\.?\d*s', u)), '')
    nom = NOMBRE.get(n)
    if not nom:
        km = re.search(r'Km\.? ?(\d+(?:\.\d)?)', u); nr = re.search(r'N[º°] ?(\d+)', u)
        nom = f"Km {km[1].replace('.', ',')}" if km and float(n) > 4000 else f'N° {nr[1]}'
    b = {'n': nom, 'z': z, 'k': k, 'lat': la, 'lon': lo, 'id': n}
    if k == 'card': b['d'] = re.search(r'Cardinal (Norte|Sur|Este|Oeste)', u)[1][0].replace('O', 'W')
    if luz: b['luz'] = re.sub(r'\s+', ' ', luz)
    if n in estado: b['est'] = estado[n]
    out.append(b)
out.append({'n': 'Carpe Diem', 'z': 'embarcación hundida', 'k': 'peligro', 'lat': round(-(34 + 29.95 / 60), 6), 'lon': round(-(57 + 53.15 / 60), 6), 'id': 'aviso 26/2024(T)', 'luz': 'Des(2)B. 10s'})
# Zona que el Cap. Kalfayan (práctico de Colonia) marca como «bajo ningún concepto navegar»: mapa de su derrotero, nov. 2026 (±40 m)
ZONAS = [{'n': 'Zona de exclusión', 'nota': 'Piedras y bajos entre San Gabriel y Roca Anita. «Bajo ningún concepto navegar»: Cap. A. Kalfayan, práctico de Colonia (nov. 2026).', 'c': [[-34.47155, -57.88431], [-34.47114, -57.87802], [-34.47114, -57.86999], [-34.4717, -57.86399], [-34.47244, -57.8632], [-34.47338, -57.86274], [-34.47462, -57.8631], [-34.47562, -57.86406], [-34.47591, -57.8657], [-34.47597, -57.8757], [-34.47641, -57.8832], [-34.47624, -57.88677]]}]
(R / 'docs/datos/boyas_uy.json').write_text(json.dumps({'zonas': ZONAS, 'fuente': 'SOHMA (Uruguay), Lista de Faros y avisos a los navegantes', 'estado_al': fecha, 'boyas': out}, ensure_ascii=False, separators=(',', ':')))
for b in out: print(b['id'], b['k'], b.get('d', ''), b['n'], '|', b['z'], '|', b.get('luz', '-'), '|', b.get('est', ''), b['lat'], b['lon'])
print(len(out), fecha)
