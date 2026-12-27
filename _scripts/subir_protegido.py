#!/usr/bin/env python3
"""Sube a Supabase Storage (bucket privado «protegido») los datos que solo ven usuarios con sesión:
carta, profundidades y sondajes. Ya NO van al repo público (están en .gitignore).
Correr después de aplicar_sondas.py / armar_carta.py / crear_grilla*.py.  Uso: python3 _scripts/subir_protegido.py"""
import json, pathlib, urllib.request, urllib.error
R = pathlib.Path(__file__).resolve().parent.parent
K = (R / '_privado/supabase_secret.txt').read_text().strip()
U = 'https://kaehfvumgpfwpljbxawd.supabase.co'
PROT = ['carta.geojson', 'carta_h116.geojson', 'carta_colonia.geojson', 'carta_este.geojson', 'carta_carmelo.geojson', 'carta_franja.geojson',
        'profundidad.json', 'profundidad_carmelo.json', 'profundidad_franja.json', 'profundidad_colonia.json', 'profundidad_colonia_anp.json', 'profundidad_riachuelo.json', 'profundidad_este.json', 'sondajes.json', 'kalfayan_rivademar.json', 'kalfayan_croquis.json', 'profundidad_medida.json', 'profundidad_medida_costanero.json']
H = {'apikey': K, 'Authorization': 'Bearer ' + K}
def pedir(ruta, metodo='GET', cuerpo=None, extra={}):
    r = urllib.request.Request(U + ruta, data=cuerpo, method=metodo, headers={**H, **extra})
    try: return urllib.request.urlopen(r, timeout=120).read()
    except urllib.error.HTTPError as e: return e.read()
print(pedir('/storage/v1/bucket', 'POST', json.dumps({'id': 'protegido', 'name': 'protegido', 'public': False}).encode(), {'Content-Type': 'application/json'})[:120])
import subprocess, sys
if sys.argv[1:]: PROT = [n for n in PROT if n in sys.argv[1:]]  # solo los nombrados
subprocess.run([sys.executable, str(R / '_scripts/simplificar_carta.py')], check=True)  # carta liviana para celulares (15/12)
for n in PROT:
    b = (R / 'docs/datos' / n).read_bytes()
    t = 'application/geo+json' if n.endswith('geojson') else 'application/json'
    out = pedir(f'/storage/v1/object/protegido/{n}', 'POST', b, {'Content-Type': t, 'x-upsert': 'true', 'cache-control': 'max-age=60'})
    print(n, len(b), out[:90])
