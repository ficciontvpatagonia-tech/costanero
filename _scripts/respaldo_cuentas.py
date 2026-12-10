"""Respaldo de la base de cuentas de MS_Costanero (Supabase) → _privado/respaldos/ (NUNCA al repo: .gitignore).
Pedido de Marto 10/12/2026: guardar cada tanto la base para poder comunicar NOVEDADES REALES de la app
(avisos de verdad, nada de marketing). Hace un respaldo si el último tiene más de 7 días (o siempre con --ya).
Deja: cuentas_AAAA-MM-DD.json (perfiles + uso + datos compartidos) y contactos_AAAA-MM-DD.csv (nombre, mail, barco).
Uso: python3 _scripts/respaldo_cuentas.py [--ya]"""
import csv, datetime as dt, json, pathlib, sys, urllib.request

RAIZ = pathlib.Path(__file__).resolve().parent.parent
K = (RAIZ / '_privado/supabase_secret.txt').read_text().strip()
U = 'https://kaehfvumgpfwpljbxawd.supabase.co'
DIR = RAIZ / '_privado/respaldos'
DIR.mkdir(parents=True, exist_ok=True)
hoy = dt.date.today().isoformat()

previos = sorted(DIR.glob('cuentas_*.json'))
if previos and '--ya' not in sys.argv:
    ult = dt.date.fromisoformat(previos[-1].stem.split('_')[1])
    if (dt.date.today() - ult).days < 7:
        print(f"respaldo al día (último {ult}); para forzar: --ya")
        sys.exit(0)


def get(ruta):
    r = urllib.request.Request(U + ruta, headers={'apikey': K, 'Authorization': 'Bearer ' + K})
    return json.load(urllib.request.urlopen(r, timeout=60))


perfiles = get('/rest/v1/perfiles?select=*&order=creado')
uso = get('/rest/v1/uso?select=*')
datos = get('/rest/v1/datos?select=*&order=subido')
(DIR / f'cuentas_{hoy}.json').write_text(json.dumps(
    {'respaldado': dt.datetime.now().isoformat(timespec='minutes'), 'perfiles': perfiles, 'uso': uso, 'datos': datos},
    ensure_ascii=False, indent=1), encoding='utf-8')
with open(DIR / f'contactos_{hoy}.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.writer(f)
    w.writerow(['nombre', 'mail', 'barco', 'calado', 'comparte', 'alta', 'suspendido'])
    for p in perfiles:
        w.writerow([p['nombre'], p['mail'], p.get('barco') or '', p.get('calado') or '', p['comparte'], p['creado'][:10], p['bloqueado']])
print(f"respaldo {hoy}: {len(perfiles)} cuentas · {len(datos)} datos compartidos → {DIR}")
