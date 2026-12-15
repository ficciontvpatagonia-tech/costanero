#!/usr/bin/env python3
"""Simplifica docs/datos/carta.geojson para que el celular la procese y dibuje más rápido (Marto 15/12/2026: "que maneje todos
los datos bien en cualquier dispositivo"). La carta vectorizada de los rásters SHN trae escalones de píxel: 146 mil vértices.
Douglas-Peucker 3 m con mapshaper (respeta los bordes compartidos entre zonas: no abre huecos ni solapes) → ~70 mil vértices,
área de cada zona ±0,01 % (los bajos no se achican). 3 m es invisible frente a la precisión de una carta 1:100.000.
Marca 'simplificada' en el archivo para no repetir; respaldo del original en _privado/cartas_originales/.
Lo llama subir_protegido.py antes de subir. Uso suelto: python3 _scripts/simplificar_carta.py"""
import json, pathlib, shutil, subprocess, datetime, tempfile
R = pathlib.Path(__file__).resolve().parent.parent
F = R / 'docs/datos/carta.geojson'
TOL = 3
def main():
    d = json.loads(F.read_text())
    if d.get('simplificada') == TOL: return print('carta ya simplificada')
    resp = R / '_privado/cartas_originales'; resp.mkdir(parents=True, exist_ok=True)
    shutil.copy(F, resp / f'carta_{datetime.date.today():%Y%m%d}.geojson')
    with tempfile.TemporaryDirectory() as t:
        sal = pathlib.Path(t) / 'c.geojson'
        subprocess.run(['npx', '-y', 'mapshaper@0.6', str(F), '-simplify', 'dp', f'interval={TOL}', 'keep-shapes',
                        '-o', str(sal), 'precision=0.00001', 'force'], check=True, capture_output=True)
        s = json.loads(sal.read_text())
    if len(s['features']) != len(d['features']) or any(f['geometry'] is None for f in s['features']):
        raise SystemExit('simplificación con features perdidas: no se toca la carta')
    otros = {k: v for k, v in d.items() if k not in ('type', 'features')}
    F.write_text(json.dumps({'type': 'FeatureCollection', **otros, 'simplificada': TOL, 'features': s['features']}, separators=(',', ':'), ensure_ascii=False))
    print(f'carta simplificada a {TOL} m: {F.stat().st_size // 1024} KB')
if __name__ == '__main__': main()
