#!/usr/bin/env python3
"""Estado de las boyas uruguayas UNA VEZ POR SEMANA (Marto 17/12/2026). Lo llama el Action en cada vuelta: si pasaron menos de 7 días
no hace nada. Baja el PDF «Avisos Vigentes» del SOHMA (2 pedidos en total) y cambia SOLO el campo «est» de docs/datos/boyas_uy.json.
Si el PDF no se entiende, no toca nada y reintenta recién a las 12 h.   --ya = forzar"""
import datetime, json, pathlib, re, shutil, subprocess, sys, tempfile, urllib.parse, urllib.request
R = pathlib.Path(__file__).resolve().parent.parent
PAG = 'https://sohma.armada.mil.uy/index.php/servicios/avisos-a-los-navegantes'
MES = 'ENERO FEBRERO MARZO ABRIL MAYO JUNIO JULIO AGOSTO SETIEMBRE OCTUBRE NOVIEMBRE DICIEMBRE'.split()

def estados(txt):
    """texto del PDF → (fecha dd/mm/aaaa, {número de la Lista de Faros: estado})"""
    d, m, a = re.search(r'ACTUALIZADA AL (\d+) DE (\w+) DE (\d{4})', txt).groups()
    fecha = f"{int(d):02d}/{MES.index(m.replace('SEPT', 'SET')) + 1:02d}/{a}"; out = {}
    for n, t in re.findall(r'(?m)N[°º] ?(\d{4}(?:\.\d)?) ?[-–] ?(BOY.+|BALIZA.+|FARO.+|ESPEQUE.+)$', txt):
        e = [x for k, x in (('FALTA', 'FALTA'), ('RETIRADA', 'FALTA (retirada)'), ('APAGADA', 'apagada'), ('AVERIADA', 'averiada'),
                            ('PARCIALMENTE SUMERGIDA', 'medio hundida'), ('LUZ NO CONFIABLE', 'luz no confiable')) if k in t]
        c = re.search(r'CORRIDA (\d+) MTS AL (\w+)', t); p = re.search(r'ENCONTR[AÁ]NDOSE EN (\d.+?W)', t)
        if c: e.append(f'corrida {c[1]} m al {c[2]}')
        elif p: e.append(f'corrida: está en {p[1]}')
        if e: out[n] = ', '.join(e)
    return fecha, out

def bajar(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 (MS_Costanero)'}), timeout=60) as r: return r.read()

def main():
    ahora = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))); f = R / 'docs/datos/boyas_uy.json'; reg = R / 'datos/boyas_uy_revision.json'
    d = json.loads(f.read_text()); v = json.loads(reg.read_text()) if reg.exists() else {}
    h = lambda s: (ahora - datetime.datetime.fromisoformat(s)).total_seconds() / 3600 if s else 1e9
    if '--ya' not in sys.argv and (h(d.get('revisado')) < 7 * 24 or h(v.get('intento')) < 12): return
    v['intento'] = ahora.isoformat(timespec='minutes'); reg.write_text(json.dumps(v))
    if not shutil.which('pdftotext'): subprocess.run('sudo apt-get update -qq; sudo apt-get install -y -qq poppler-utils', shell=True, capture_output=True, timeout=240)
    html = bajar(PAG).decode('utf-8', 'replace')
    u = re.search(r'href="([^"]+\.pdf)"[^>]*>(?:\s|<[^>]+>)*Avisos Vigentes', html)[1]
    with tempfile.TemporaryDirectory() as t:
        p = pathlib.Path(t) / 'a.pdf'; p.write_bytes(bajar(urllib.parse.urljoin(PAG, urllib.parse.quote(u, safe='/:%'))))
        txt = subprocess.run(['pdftotext', '-layout', str(p), '-'], capture_output=True, text=True, timeout=60).stdout
    fecha, est = estados(txt)
    if len(est) < 10: raise SystemExit(f'SOHMA: solo {len(est)} novedades leídas; no toco nada')  # normal: ~60
    antes = {b['id']: b.get('est') for b in d['boyas']}
    for b in d['boyas']:
        b.pop('est', None)
        if b['id'] in est: b['est'] = est[b['id']]
    cambios = [f"{b['n']} {b['z']}: {antes[b['id']] or 'bien'} → {b.get('est') or 'bien'}" for b in d['boyas'] if antes[b['id']] != b.get('est')]
    d['estado_al'] = fecha; d['revisado'] = ahora.isoformat(timespec='minutes')
    f.write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')))
    print(f'Boyas uruguayas al {fecha}: {sum("est" in b for b in d["boyas"])} con novedad; cambios: {cambios or "ninguno"}')
if __name__ == '__main__': main()
