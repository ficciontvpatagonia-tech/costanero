"""Quién usa Costanero: lee la vista `uso` de Supabase con la clave secreta de _privado/supabase_secret.txt (nunca al repo).
Uso: .venv/bin/python _scripts/uso.py   (o python3)"""
import json, urllib.request, pathlib, datetime as dt
RAIZ = pathlib.Path(__file__).resolve().parent.parent
K = (RAIZ / '_privado/supabase_secret.txt').read_text().strip()
U = 'https://kaehfvumgpfwpljbxawd.supabase.co'
def get(ruta):
    r = urllib.request.Request(U + ruta, headers={'apikey': K, 'Authorization': 'Bearer ' + K})
    return json.load(urllib.request.urlopen(r, timeout=30))
AR = dt.timezone(dt.timedelta(hours=-3))
f = lambda s: dt.datetime.fromisoformat(s).astimezone(AR).strftime('%d/%m %H:%M') if s else '—'
uso = get('/rest/v1/uso?select=*')
datos = get('/rest/v1/datos?select=tipo')
print(f"{len(uso)} usuarios · comparten {sum(u['comparte'] for u in uso)} · recorridos {sum(d['tipo']=='recorrido' for d in datos)} · waypoints {sum(d['tipo']=='waypoint' for d in datos)}\n")
for u in uso:
    print(f"{u['nombre'][:24]:24} {u['mail'][:34]:34} {(u['barco'] or '—')[:14]:14} {u['calado'] or '—':>5} {'comparte' if u['comparte'] else '        '} alta {f(u['creado'])} · abrió {u['aperturas']:>3} · última {f(u['ultima_vez'])}{' · SUSPENDIDO' if u['bloqueado'] else ''}")
