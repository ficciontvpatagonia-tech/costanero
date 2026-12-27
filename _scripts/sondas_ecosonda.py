#!/usr/bin/env python3
"""Sondas de ecosonda de Marto → profundidad al cero de la carta H-118.

Marto anota la ecosonda como waypoints en la app con el número como nombre ("2.4", "2.4 coincide", ",3.1").
Con su cuenta y «Compartir mis datos» se suben solos a Supabase (tabla datos). Este script:
  1. toma el último respaldo de _privado/respaldos (correr antes `_scripts/respaldo_cuentas.py --ya`)
  2. se queda con los waypoints de las cuentas de CONFIANZA cuyo nombre empieza con un número
  3. busca la altura MEDIDA del río a esa hora (San Fernando y Buenos Aires, interpolada por latitud como la app)
     en el historial git de docs/datos/situacion.json
  4. al cero H-118 = lectura + CORR_SONDA − (altura SHN − DIF_PRS)
Salida: batimetria/ecosonda.json (se rearma entero cada vez; lo usan aplicar_sondas.py y batimetria_db.py)
Uso: .venv/bin/python _scripts/sondas_ecosonda.py
"""
import datetime as dt, glob, json, pathlib, re, subprocess

R = pathlib.Path(__file__).resolve().parent.parent
CONFIANZA = {'Patagonia TV'}   # nombre del perfil de Marto en la app (solo sus sondas corrigen la carta)
CORR_SONDA = 0.10              # su ecosonda marcaba 10 cm de menos: se suma SOLO a sondas anteriores a CORR_HASTA
CORR_HASTA = '2026-12-13'      # Marto la corrigió después de la salida del 12/12/2026
DIF_PRS = 0.12
LAT_SF, LAT_BA = -34.44, -34.58
DESCARTADAS = {1798299517101}   # 26/12/2026 12:38, SO de Don Alejandro, «2 m»: mal cargada (Marto 27/12/2026)
NUM = re.compile(r'^[,\s]*(\d+(?:[.,]\d+)?)')

resp = sorted(glob.glob(str(R / '_privado/respaldos/cuentas_*.json')))[-1]
d = json.load(open(resp))
per = {p['id']: p['nombre'] for p in d['perfiles']}
wps = []
for x in d['datos']:
    if x['tipo'] != 'waypoint' or per.get(x['user_id']) not in CONFIANZA: continue
    w = x['contenido']; m = NUM.match(w.get('n', ''))
    if w.get('t') in DESCARTADAS: continue
    if w.get('sonda') is None and not m: continue
    v = float(w['sonda']) if w.get('sonda') is not None else float(m.group(1).replace(',', '.'))  # botón «sonda» (v1.43) o nombre numérico
    if not 0.3 <= v <= 15: continue
    wps.append(dict(n=w['n'], lat=w['lat'], lon=w['lon'], t=w['t'], lectura=v))

# Historial de situacion.json: un commit por hora alcanza (cada archivo trae ~las últimas 24 h medidas)
cache = {}
def serie(t_ms):
    hora = dt.datetime.fromtimestamp(t_ms / 1000, dt.timezone.utc) + dt.timedelta(hours=2)  # un commit posterior a la medición
    clave = hora.strftime('%Y-%m-%d %H')
    if clave not in cache:
        h = subprocess.run(['git', '-C', str(R), 'log', '-1', '--format=%H', f'--until={hora.isoformat()}', '--', 'docs/datos/situacion.json'],
                           capture_output=True, text=True).stdout.strip()
        s = json.loads(subprocess.run(['git', '-C', str(R), 'show', f'{h}:docs/datos/situacion.json'], capture_output=True, text=True).stdout)['mareografos']
        cache[clave] = {c: [(dt.datetime.fromisoformat(a), b) for a, b in s[c]['observada']] for c in ('SFER', 'BSAS') if c in s}
    return cache[clave]

def interp(s, t):
    for (t0, h0), (t1, h1) in zip(s, s[1:]):
        if t0 <= t <= t1: return h0 + (h1 - h0) * ((t - t0) / (t1 - t0) if t1 > t0 else 0)
    return None

out, sin = [], []
for w in sorted(wps, key=lambda w: w['t']):
    t = dt.datetime.fromtimestamp(w['t'] / 1000)  # hora local AR (la Mac está en hora AR, igual que las series)
    s = serie(w['t']); hs, hb = interp(s.get('SFER', []), t), interp(s.get('BSAS', []), t)
    if hs is None and hb is None: sin.append(w); continue
    hs = hs if hs is not None else hb; hb = hb if hb is not None else hs
    f = min(max((w['lat'] - LAT_SF) / (LAT_BA - LAT_SF), 0), 1)
    rio = hs + (hb - hs) * f - DIF_PRS
    cs = CORR_SONDA if t.strftime('%Y-%m-%d') < CORR_HASTA else 0.0
    out.append(dict(w, hora=t.strftime('%Y-%m-%d %H:%M'), rio_h118=round(rio, 3), corr_sonda=cs,
                    prof_h118=round(w['lectura'] + cs - rio, 2)))

(R / 'batimetria').mkdir(exist_ok=True)
(R / 'batimetria/ecosonda.json').write_text(json.dumps({'generado': dt.datetime.now().isoformat(timespec='minutes'), 'respaldo': pathlib.Path(resp).name,
    'regla': 'prof_h118 = lectura + corr_sonda − rio_h118 (altura SHN medida SF↔BA por latitud − 0,12 PRS)', 'sondas': out}, ensure_ascii=False, indent=1))
print(f'{len(out)} sondas al cero H-118 → batimetria/ecosonda.json' + (f'; {len(sin)} sin altura del río (quedan afuera)' if sin else ''))
