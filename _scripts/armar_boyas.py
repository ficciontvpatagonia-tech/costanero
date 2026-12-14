#!/usr/bin/env python3
"""datos/boyas_unen.json (UNEN) + datos/correcciones_boyas.json → docs/datos/boyas.json (lo que usa la app).
Una corrección se aplica solo si UNEN sigue publicando la posición vieja (a <5 m de unen_lat/unen_lon)."""
import json, math, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
d = json.loads((R / 'datos/boyas_unen.json').read_text(encoding='utf-8'))
cor = {c['name']: c for c in json.loads((R / 'datos/correcciones_boyas.json').read_text(encoding='utf-8'))['correcciones']}
m = lambda a, b, c, e: math.hypot((a - c) * 110540, (b - e) * 92000)
for b in d['boyas']:
    c = cor.get(b['name'])
    if c and m(b['lat'], b['lon'], c['unen_lat'], c['unen_lon']) < 5:
        b['lat'], b['lon'], b['correccion'] = c['lat'], c['lon'], c['fuente']
        print('corregida', b['name'])
(R / 'docs/datos/boyas.json').write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding='utf-8')
