#!/usr/bin/env python3
"""Piedras, naufragios, obstrucciones y restingas de Colonia → docs/datos/peligros.json (17/12/2026, pedido de Marto).
Leídos a ojo en la carta SOHMA 52 (ed. 2019, incluidos los planos A y B) en píxeles de _trabajo/sohma52/c52.jpg y pasados a
posición con georef.json. Reemplaza lo que ya hubiera con la marca «SOHMA 52» y deja igual el resto. Se puede correr de nuevo."""
import json, math, pathlib
R = pathlib.Path(__file__).resolve().parent.parent; F = 'SOHMA 52 (ed. 2019)'
g = json.loads((R / '_trabajo/sohma52/georef.json').read_text()); a, b = g['a'], g['b']
def ll(x, y):
    m = b[0] + b[1] * x + b[2] * y
    return round(math.degrees(2 * math.atan(math.exp(m)) - math.pi / 2), 5), round(math.degrees(a[0] + a[1] * x + a[2] * y), 5)
A = lambda x, y: (round(-34 - 28 / 60 - (y - 460) / 26.5 / 3600, 5), round(-57 - 51 / 60 + (x - 2728) / 21.83 / 3600, 5))       # plano A, puerto deportivo
B = lambda x, y: (round(-34 - 28.5 / 60 - (y - 452) / 26.5 / 3600, 5), round(-57 - 51 / 60 + (x - 3771) / 21.9 / 3600, 5))     # plano B, puerto comercial
NAU, OBS, PIE, PAF = 'naufragio', 'obstruccion', 'piedra', 'piedra_aflora'
P = [  # naufragios
 (NAU, 'Cruz del Sur · 1969 (asoma)', ll(857, 411)), (NAU, 'Helios · 1923 (asoma)', ll(1332, 1214)), (NAU, 'La Caldera · 1989 (asoma)', ll(1931, 1622)),
 (NAU, 'Martín Fierro · 1982', ll(1443, 1695)), (NAU, 'Ventarrón III · 1986', ll(1208, 1530)), (NAU, 'Pontón S.B.7 · 1988 (posición aproximada)', ll(1284, 1888)),
 (NAU, 'Scott', ll(950, 1761)), (NAU, 'Chantón', ll(966, 1866)), (NAU, 'Naufragio sin nombre', ll(1100, 1959)), (NAU, 'Lesbury · 1902 · 3 m', ll(544, 1771)),
 (NAU, 'Lambaré · 1994 (asoma)', ll(258, 2113)), (NAU, 'Viena · 1937', ll(1099, 2163)), (NAU, 'Ñata Gaucha · 1993', ll(1175, 2975)),
 (NAU, 'Ostrillón · 1971 (posición aproximada)', ll(1166, 3114)), (NAU, 'Guaraní · 1952 (posición dudosa)', ll(2356, 3062)), (NAU, 'La Madrugada · 1934', ll(2324, 3068)),
 (NAU, 'Ganadera · 1939 (posición aproximada)', ll(2868, 3110)), (NAU, 'Hilsa Mirta C · 1967', ll(4219, 1523)), (NAU, 'Aníbal Alberto · 1976', ll(3047, 1634)),
 (NAU, 'Cachalote I · 2005', A(2689, 477)), (NAU, 'Swift Shore', A(2649, 524)), (NAU, 'Chata Constitución', B(4542, 340)), (NAU, 'Chata Gallareta (asoma)', B(4485, 355)),
 (NAU, 'Evaristo L · 1929 (posición dudosa)', (-34.48312, -57.87782)), (NAU, 'Intramar V · 1969', (-34.49922, -57.86941)), (NAU, 'Traverso 16 · 1971 (posición aproximada)', (-34.50177, -57.8684)),
 # obstrucciones
 (OBS, 'Obstrucción · 1,5 m', (-34.48881, -57.8695)), (OBS, 'Obstrucción · 2,3 m', ll(912, 1615)), (OBS, 'Obstrucción · 2,7 m', ll(2585, 1760)), (OBS, 'Obstrucción · 3,4 m', ll(2562, 1822)),
 (OBS, 'Obstrucción · 0,8 m, junto a la boca del Riachuelo', ll(4585, 1274)), (OBS, 'Obstrucción · 1,1 m, junto a la boca del Riachuelo', ll(4588, 1293)), (OBS, 'Fondo sucio', ll(1930, 1551)),
 # piedras sumergidas aisladas
 (PIE, 'Piedra Cerdeña · 1,5 m', ll(1084, 927)), (PIE, 'Piedra · 1,1 m, al oeste de Hornos', ll(843, 395)), (PIE, 'Piedra Chata · 1,6 m', ll(1121, 558)), (PIE, 'Piedra · 2,8 m', ll(1165, 1677)),
 (PIE, 'Piedra al norte de Farallón', ll(956, 1827)), (PIE, 'Piedra · 1,1 m', ll(1061, 1975)), (PIE, 'Piedra · 4,6 m', ll(534, 1993)), (PIE, 'Roca Anita', ll(2018, 1628)),
 (PIE, 'Piedra · 2,5 m', B(3757, 590)), (PIE, 'Piedra · 2,5 m', B(3841, 594)),
 # piedras que afloran (se tapan y se destapan con el río)
 (PAF, 'Piedra Redonda', ll(1332, 528)), (PAF, 'Piedra junto a la playa', B(4700, 322)), (PAF, 'Piedra · Punta del Islote', ll(4008, 1546)), (PAF, 'Piedra · Punta Angostura', ll(4760, 1346)),
 (PAF, 'Piedra · Punta Angostura', ll(4745, 1355)), (PAF, 'Piedra · Punta Angostura', ll(4750, 1366)), (PAF, 'Piedra · Punta Angostura', ll(4773, 1389)), (PAF, 'Piedra · Riachuelo', ll(4686, 1263))]
# piedras de la costa, sin nombre en la carta
P += [(PIE, 'Piedra de costa', ll(x, y)) for x, y in ((2262, 1647), (2517, 1629), (2523, 1629), (2548, 1643), (2552, 1652), (2562, 1651), (2610, 1638), (2615, 1650), (2641, 1638), (2662, 1642), (2669, 1633), (2682, 1640),
      (2708, 1675), (2716, 1674), (2780, 1679), (2790, 1678), (2791, 1687), (2816, 1680), (2827, 1679), (2819, 1668), (2843, 1671), (2854, 1654), (4622, 1255), (4627, 1247), (4653, 1247), (4688, 1252), (4696, 1255), (4755, 1305), (4755, 1312))]
P += [(PAF, 'Piedra de costa', ll(x, y)) for x, y in ((2631, 1642), (2651, 1637))]
def elipse(x0, y0, x1, y1): return [((x0 + x1) / 2 + (x1 - x0) / 2 * math.cos(t * math.pi / 8), (y0 + y1) / 2 + (y1 - y0) / 2 * math.sin(t * math.pi / 8)) for t in range(16)]
Z = [('Piedras · Hornos del Oeste', [(862, 405), (880, 392), (915, 381), (950, 375), (968, 382), (969, 395), (950, 405), (910, 413), (880, 413)]),
 ('Piedras · Hornos del Medio', elipse(1003, 368, 1062, 416)),
 ('Piedras · Hornos del Este', [(1129, 400), (1133, 385), (1145, 373), (1165, 365), (1200, 361), (1240, 366), (1290, 374), (1306, 386), (1303, 408), (1285, 414), (1240, 410), (1210, 421), (1175, 425), (1145, 413)]),
 ('Bajo Relámpago · 1,1 m', elipse(1149, 1100, 1196, 1151)),
 ('Piedras · Islote de López', [(1275, 1106), (1290, 1102), (1313, 1110), (1318, 1130), (1318, 1148), (1298, 1153), (1282, 1146), (1277, 1125)]),
 ('Restinga López del W', [(1360, 1062), (1400, 1046), (1450, 1037), (1487, 1038), (1480, 1070), (1480, 1099), (1440, 1103), (1415, 1120), (1415, 1165), (1432, 1178), (1436, 1198), (1462, 1199), (1469, 1209), (1458, 1219), (1395, 1222), (1384, 1205), (1370, 1180), (1344, 1166), (1347, 1130), (1360, 1105)]),
 ('Piedras · López del E', [(1625, 1112), (1638, 1090), (1665, 1081), (1700, 1079), (1730, 1072), (1746, 1088), (1748, 1115), (1735, 1134), (1705, 1136), (1660, 1131), (1630, 1122)]),
 ('Los Muleques', elipse(1872, 1193, 1938, 1231)), ('Piedras que afloran', elipse(1524, 1234, 1545, 1266)),
 ('Restinga de Farallón', [(992, 1745), (1003, 1720), (1012, 1715), (1021, 1726), (1019, 1752), (1008, 1767), (997, 1760)]),
 ('Piedras · Isla Farallón', [(920, 1900), (930, 1870), (943, 1858), (965, 1872), (985, 1885), (1010, 1894), (1018, 1905), (1005, 1919), (980, 1927), (955, 1926), (935, 1919)]),
 ('Piedras que afloran', [(1009, 1938), (1028, 1934), (1052, 1930), (1057, 1938), (1046, 1956), (1037, 1960)]),
 ('Piedras · Isla San Gabriel', [(1378, 1560), (1450, 1556), (1560, 1564), (1640, 1579), (1665, 1600), (1656, 1626), (1622, 1645), (1612, 1670), (1600, 1692), (1550, 1698), (1480, 1699), (1420, 1689), (1370, 1681), (1349, 1660), (1364, 1640), (1383, 1625), (1370, 1600), (1362, 1580)]),
 ('Piedras · La Caldera', elipse(1937, 1608, 1964, 1624)), ('Piedras que afloran · Punta del Islote', elipse(4129, 1532, 4149, 1561)), ('Piedras que afloran · Punta Negra', elipse(3841, 1586, 3859, 1611)),
 ('Piedras · Riachuelo', elipse(4697, 1367, 4721, 1385)), ('Piedras · costa al este de Ferrando', [(2990, 1600), (3060, 1598), (3108, 1612), (3150, 1625), (3185, 1620), (3180, 1645), (3140, 1648), (3080, 1640), (3010, 1622)])]
f = R / 'docs/datos/peligros.json'; d = json.loads(f.read_text()); EXTRA = ('SOHMA 52', 'lista SOHMA')
otros = [p for p in d['peligros'] if not any(e in p.get('f', '') for e in EXTRA)]
nuevos = [{'t': t, 'n': n, 'lat': q[0], 'lon': q[1], 'f': F} for t, n, q in P]
for p in nuevos:  # sin rótulo: las que no tienen nombre y los cascos que ya llevan el de su boya
    if p['n'].split(' · ')[0] in ('Piedra', 'Piedra de costa', 'Piedra junto a la playa', 'Naufragio sin nombre', 'Cachalote I', 'Viena', 'Lambaré', 'Intramar V', 'Roca Anita', 'Obstrucción'): p['sr'] = 1
nuevos += [{'t': 'peligro', 'n': 'Tiida · casco a pique', 'lat': -34.526, 'lon': -58.4145, 'f': 'señal argentina, lista SOHMA 2025'},
           {'t': 'peligro', 'n': 'Azimut III · casco a pique', 'lat': -34.541167, 'lon': -58.359667, 'luz': 'Des(2)B. 10s', 'f': 'señal argentina, lista SOHMA 2023'}]
d['peligros'] = otros + nuevos; d['zonas'] = [{'n': n, 'c': [ll(*p) for p in c], 'f': F} for n, c in Z]
f.write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')))
if __name__ == '__main__':
    for p in nuevos: print(p['t'], '|', p['n'], p['lat'], p['lon'])
    print(len(otros), '+', len(nuevos), 'y', len(Z), 'zonas')
