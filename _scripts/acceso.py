#!/usr/bin/env python3
"""Links de acceso provisorios a Costanero (pedido de Marto 30/11/2026).

Cada navegante recibe un link personal  https://ficciontvpatagonia-tech.github.io/costanero/?acceso=TOKEN
En el repo PÚBLICO (docs/datos/acceso.json) solo va la huella SHA-256 del token, un id (L01…) y la fecha de vencimiento.
Los nombres y los tokens quedan en _privado/acceso.json (en .gitignore: nunca se publica).

Uso (.venv/bin/python _scripts/acceso.py …):
  nuevo "Nombre" [--dias 90]     crea un link y lo muestra
  desactivar L03 | "Nombre"       el link deja de servir (al abrir la app con señal, se bloquea)
  activar L03 | "Nombre"          lo vuelve a habilitar
  renovar L03 | "Nombre" [--dias 90]
  lista                           todos los links con su estado
  apagar | prender                la app entera, para todos
Después de cambiar algo: commit + push de docs/datos/acceso.json (como cualquier publicación).
"""
import datetime, hashlib, json, pathlib, secrets, sys

R = pathlib.Path(__file__).resolve().parent.parent
PUB = R / 'docs/datos/acceso.json'
PRIV = R / '_privado/acceso.json'
URL = 'https://ficciontvpatagonia-tech.github.io/costanero/?acceso='
ALFA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'  # sin 0/O ni 1/I: se dicta sin confusiones

def cargar():
    pub = json.loads(PUB.read_text()) if PUB.exists() else {'activa': True, 'links': []}
    priv = json.loads(PRIV.read_text()) if PRIV.exists() else []
    return pub, priv

def guardar(pub, priv):
    PUB.write_text(json.dumps(pub, ensure_ascii=False, indent=1) + '\n')
    PRIV.parent.mkdir(exist_ok=True); PRIV.write_text(json.dumps(priv, ensure_ascii=False, indent=1) + '\n')

def buscar(priv, clave):
    for p in priv:
        if p['id'].upper() == clave.upper() or p['nombre'].lower() == clave.lower(): return p
    sys.exit(f'No encuentro "{clave}". Probá: lista')

def dias(args, d=90):
    return int(args[args.index('--dias') + 1]) if '--dias' in args else d

def main(a):
    if not a: sys.exit(__doc__)
    pub, priv, cmd = *cargar(), a[0]
    hoy = datetime.date.today()
    if cmd == 'nuevo':
        nombre = a[1]; token = ''.join(secrets.choice(ALFA) for _ in range(8))
        n = max([int(p['id'][1:]) for p in priv] + [0]) + 1; lid = f'L{n:02d}'
        hasta = (hoy + datetime.timedelta(days=dias(a))).isoformat()
        pub['links'].append({'id': lid, 'h': hashlib.sha256(token.encode()).hexdigest(), 'hasta': hasta, 'activo': True})
        priv.append({'id': lid, 'nombre': nombre, 'token': token, 'creado': hoy.isoformat(), 'hasta': hasta})
        guardar(pub, priv); print(f'{lid} · {nombre} · vence {hasta}\n{URL}{token}')
    elif cmd in ('desactivar', 'activar', 'renovar'):
        p = buscar(priv, a[1]); l = next(x for x in pub['links'] if x['id'] == p['id'])
        l['activo'] = cmd != 'desactivar'
        if cmd == 'renovar': l['hasta'] = p['hasta'] = (hoy + datetime.timedelta(days=dias(a))).isoformat()
        guardar(pub, priv); print(f"{p['id']} · {p['nombre']} · {'ACTIVO' if l['activo'] else 'DESACTIVADO'} · vence {l['hasta']}")
    elif cmd == 'lista':
        print('App', 'PRENDIDA' if pub.get('activa', True) else 'APAGADA para todos')
        for p in priv:
            l = next((x for x in pub['links'] if x['id'] == p['id']), {})
            est = 'activo' if l.get('activo') and l.get('hasta', '') >= hoy.isoformat() else 'vencido' if l.get('activo') else 'DESACTIVADO'
            print(f"{p['id']} · {p['nombre']:<20} · {est:<11} · vence {l.get('hasta')} · {URL}{p['token']}")
    elif cmd in ('apagar', 'prender'):
        pub['activa'] = cmd == 'prender'; guardar(pub, priv); print('App', 'PRENDIDA' if pub['activa'] else 'APAGADA para todos')
    else: sys.exit(__doc__)

main(sys.argv[1:])
