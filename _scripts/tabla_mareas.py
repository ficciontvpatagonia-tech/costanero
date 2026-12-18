"""Predicción de marea (docs/datos/prediccion.json) leída de la pantalla de las Tablas de Marea públicas del SHN.

18/12/2026: el SHN rediseñó su sitio y borró la API vieja (api/v1/AlturasHorarias) de donde salía la astronómica
horaria. La página pública tabla-mareas.asp arma la tabla en el navegador, así que se abre con un navegador sin
ventana (Playwright) y se lee lo que muestra, igual que cualquier persona. Información pública de un organismo del
Estado (Marto pidió el acceso formal por la Ley 27.275; mientras tanto la app no nombra la fuente).

- San Fernando, Buenos Aires, Martín García y La Plata: la tabla da pleamares y bajamares → curva horaria por
  interpolación coseno (comparada con la horaria del SHN del 1 al 19/12: diferencia media 1,5 cm, máx. 10 cm).
- Pilote Norden: la tabla ya es horaria.
Un pedido por puerto y mes (mes actual y el siguiente), una vez cada 12 h.
"""
import json, math, re, datetime, pathlib, sys

R = pathlib.Path(__file__).resolve().parent.parent
PREDICCION = R / "docs" / "datos" / "prediccion.json"
AR = datetime.timezone(datetime.timedelta(hours=-3))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
BASE = "https://www.hidro.gob.ar/oceanografia/Tmareas/tabla-mareas.asp?op=1"
PUERTOS = {"SFER": "SANF", "BSAS": "BSAS", "MAGA": "MAGA", "LPLA": "LPLA", "PNOR": "NORD"}  # código de la app → de la tabla
ANTES_H, DESPUES_D = 24, 10  # cuánto se publica: desde ayer hasta +10 días


def leer_pantalla(meses):
    from playwright.sync_api import sync_playwright
    ext, hor = {}, {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(user_agent=UA)
        for cod, cod_t in PUERTOS.items():
            for a, m in meses:
                filas = []
                for intento in range(3):  # a veces la página dice "no disponible en este momento"
                    try:
                        pg.goto(f"{BASE}&anio={a}&puerto={cod_t}&mes={m}", wait_until="networkidle", timeout=90000)
                        pg.wait_for_timeout(1500)
                        filas = pg.eval_on_selector_all("table tr", "t=>t.map(r=>[...r.cells].map(c=>c.innerText.trim()))")
                    except Exception as e:
                        print("tabla", cod, a, m, e)
                    if any(f and f[0].isdigit() for f in filas): break
                    pg.wait_for_timeout(5000)
                for f in filas:
                    if not f or not f[0].isdigit(): continue
                    d = int(f[0])
                    if len(f) >= 25 and all(re.fullmatch(r"-?\d+,\d+", x) for x in f[1:25]):  # tabla horaria (Norden)
                        for h, x in enumerate(f[1:25]):
                            hor.setdefault(cod, {})[f"{a}-{m:02d}-{d:02d}T{h:02d}:00:00"] = float(x.replace(",", "."))
                        continue
                    for cel in f[2:]:
                        x = re.search(r"(Pleamar|Bajamar)\s+(\d\d):(\d\d)\s+(-?\d+,\d+)", cel)
                        if x: ext.setdefault(cod, []).append((datetime.datetime(a, m, d, int(x[2]), int(x[3])), float(x[4].replace(",", "."))))
                pg.wait_for_timeout(800)
        b.close()
    return ext, hor


def curva(extremos, desde, hasta):
    """Horaria entre pleamares y bajamares con media onda coseno."""
    e, out, t = sorted(extremos), {}, desde
    while t <= hasta:
        for (ta, ha), (tb, hb) in zip(e, e[1:]):
            if ta <= t <= tb:
                f = (t - ta) / (tb - ta)
                out[t.strftime("%Y-%m-%dT%H:%M:%S")] = round(ha + (hb - ha) * (1 - math.cos(math.pi * f)) / 2, 2)
                break
        t += datetime.timedelta(hours=1)
    return out


def prediccion(forzar=False):
    if PREDICCION.exists() and not forzar:
        viejo = json.loads(PREDICCION.read_text(encoding="utf-8"))
        if datetime.datetime.now(AR) - datetime.datetime.fromisoformat(viejo["generado"]) < datetime.timedelta(hours=12):
            return "al día"
    ahora = datetime.datetime.now(AR).replace(tzinfo=None, minute=0, second=0, microsecond=0)
    desde, hasta = ahora - datetime.timedelta(hours=ANTES_H), ahora + datetime.timedelta(days=DESPUES_D)
    meses = sorted({(x.year, x.month) for x in (desde, ahora, hasta)})
    ext, hor = leer_pantalla(meses)
    est = {}
    for cod in PUERTOS:
        if cod in hor:
            s = {k: v for k, v in hor[cod].items() if desde <= datetime.datetime.fromisoformat(k) <= hasta}
        elif cod in ext:
            s = curva(ext[cod], desde, hasta)
        else:
            continue
        if len(s) > 48: est[cod] = sorted(s.items())
    if len(est) < 3:
        raise RuntimeError(f"tabla de mareas incompleta ({len(est)} puertos)")
    PREDICCION.write_text(json.dumps({"generado": datetime.datetime.now(AR).isoformat(timespec="minutes"),
                                      "fuente": "Tablas de marea (predicción astronómica)", "estaciones": est},
                                     ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return f"{len(est)} puertos, {sum(len(v) for v in est.values())} horas"


def _texto_pagina(url):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(user_agent=UA)
        pg.goto(url, wait_until="networkidle", timeout=90000)
        pg.wait_for_timeout(2500)
        t = pg.inner_text("body")
        b.close()
    return t


def radioavisos():
    """Pronóstico mareológico (corrección por viento, 3 por día) y pronóstico de olas del RdlP, leídos de pantalla
    (Datos Abiertos del SHN: Pronostico.asp y Pronolas.asp). Mismo formato que daba el lector de radioavisos, que dejó de
    andar el 15/12/2026 cuando esa página pasó a armarse en el navegador."""
    res = {}
    t = _texto_pagina("https://www.hidro.gob.ar/Oceanografia/Pronostico.asp")
    v = re.search(r"V[AÁ]LIDO DESDE LAS (\d\d:\d\d) Hs DE ([\d/]+) HASTA LAS (\d\d:\d\d) Hs DE ([\d/]+)", t, re.I)
    res["pronostico_valido"] = f"Válido desde el {v[2]} {v[1]}hs hasta el {v[4]} {v[3]}hs" if v else ""
    interior = re.split(r"RIO DE LA PLATA EXTERIOR", t, flags=re.I)[0]
    c = re.search(r"Isla Mart[ií]n Garc[ií]a\.\s*(.*?)\s*Valores corregidos", interior, re.S | re.I)
    res["pronostico_interior"] = re.sub(r"\s+", " ", c.group(1)).strip(" .-") if c else ""
    res["observaciones"] = ""
    nombres = {"puerto la plata": "La Plata", "puerto de buenos aires": "Buenos Aires", "san fernando": "San Fernando",
               "isla martín garcía": "Martín García"}
    puertos, actual = {}, None
    for linea in interior.split("\n"):
        cel = [x.strip() for x in linea.split("\t")]
        if len(cel) < 5: continue
        lugar = cel[0].lower()
        for k, n in nombres.items():
            if lugar.startswith(k): actual = n
        if not lugar.startswith(tuple(nombres)) and lugar: continue
        m = re.fullmatch(r"(PLEAMAR|BAJAMAR)", cel[1], re.I)
        if actual and m and re.fullmatch(r"\d\d:\d\d", cel[2]) and re.fullmatch(r"-?[\d.]+", cel[3]):
            puertos.setdefault(actual, []).append({"estado": cel[1].lower(), "fecha": cel[4], "hora": cel[2], "altura": float(cel[3])})
    res["pleamar_bajamar"] = puertos
    p = re.search(r"PERSPECTIVAS V[AÁ]LIDAS PARA EL D[IÍ]A (.*?):\s*RIO DE LA PLATA INTERIOR\s*(.*?)RIO DE LA PLATA EXTERIOR", t, re.S | re.I)
    if p: res["perspectiva"] = {"fecha": p.group(1).strip(), "texto": re.sub(r"\s+", " ", p.group(2)).strip(" .-")}
    # Olas
    t = _texto_pagina("https://www.hidro.gob.ar/Oceanografia/Pronolas.asp")
    olas, olas_rdp = [], []
    for d, mm, a, bloque in re.findall(r"V[aá]lido para el \w+ (\d\d)/(\d\d)/\d\d(\d\d)(.*?)(?=V[aá]lido para el|Altura significativa \(|$)", t, re.S):
        fecha, zonas = f"{d}-{mm}-{a}", []
        for linea in bloque.split("\n"):
            cel = [x.strip() for x in linea.split("\t")]
            if len(cel) != 7 or not re.fullmatch(r"[\d.]+", cel[1]): continue
            z = {"zona": cel[0], "manana": {"alt": float(cel[1]), "per": int(float(cel[2])), "dir": cel[3]},
                 "tarde": {"alt": float(cel[4]), "per": int(float(cel[5])), "dir": cel[6]}}
            zonas.append(z)
            if re.search(r"costanero", z["zona"], re.I): olas.append({"fecha": fecha, "manana": z["manana"], "tarde": z["tarde"]})
        if zonas: olas_rdp.append({"fecha": fecha, "zonas": zonas})
    res["olas_costanero_km17"], res["olas_rdp"] = olas, olas_rdp
    e = re.search(r"Emitido el ([\d/]+)", t)
    res["actualizado_shn"] = e.group(1) if e else ""
    # Avisos de balizamiento UNEN del Canal Costanero: la página de radioavisos se arma en el navegador desde el
    # 15/12/2026 → se lee de pantalla (mismo bloque «**BALIZAMIENTO UNEN - CANAL COSTANERO…**» de siempre).
    try:
        t = _texto_pagina("https://www.hidro.gob.ar/nautica/RadioavisosNauticos.asp?op=10")
        b = re.search(r"\*\*BALIZAMIENTO UNEN - CANAL COSTANERO[^\n]*\n(.*?)\*\*", t, re.S)
        if b: res["avisos_costanero"] = [re.sub(r"\s+", " ", x).strip() for x in b.group(1).split("\n") if x.strip()]
        u = re.search(r"Actualizado:\s*([\d/]+)", t)
        if u: res["avisos_actualizado"] = u.group(1)
    except Exception as e:
        print("radioavisos (balizamiento):", e)
    if not puertos and not olas_rdp: raise RuntimeError("pronóstico y olas vacíos")
    return res


CORRIENTES = R / "docs" / "datos" / "corrientes.json"
EST_CORR = {"PALE": "Palermo", "BERN": "Toma Bernal", "NORD": "Torre Norden", "INTE": "Canal Intermedio",
            "NORT": "Canal del Norte", "ORTI": "Quebrada del Banco Ortiz", "HOND": "Playa Honda", "MAGD": "Canal de la Magdalena"}


def corrientes(forzar=False):
    """Estoas y máximas de corriente (tabla-corrientes.asp, Datos Abiertos) del mes actual y el siguiente, leídas de
    pantalla. Una vez cada 20 h. Las posiciones de las estaciones se conservan del archivo anterior (no cambian)."""
    viejo = json.loads(CORRIENTES.read_text(encoding="utf-8")) if CORRIENTES.exists() else {}
    if viejo and not forzar and datetime.datetime.now(AR) - datetime.datetime.fromisoformat(viejo["generado"]) < datetime.timedelta(hours=20):
        return "al día"
    from playwright.sync_api import sync_playwright
    hoy = datetime.datetime.now(AR)
    meses = [(hoy.year, hoy.month), (hoy.year + (hoy.month == 12), hoy.month % 12 + 1)]
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(user_agent=UA)
        for cod, nombre in EST_CORR.items():
            ev = []
            for anio, mes in meses:
                filas = []
                for intento in range(3):
                    try:
                        pg.goto(f"https://www.hidro.gob.ar/oceanografia/Tmareas/tabla-corrientes.asp?op=1&anio={anio}&puerto={cod}&mes={mes}",
                                wait_until="networkidle", timeout=90000)
                        pg.wait_for_timeout(1500)
                        filas = pg.eval_on_selector_all("table tr", "t=>t.map(r=>[...r.cells].map(c=>c.innerText.trim()))")
                    except Exception as e:
                        print("corrientes", cod, mes, e)
                    if any(f and f[0].isdigit() for f in filas): break
                    pg.wait_for_timeout(5000)
                dia = None
                for c in filas:
                    if len(c) == 6 and c[0].isdigit(): dia, c = int(c[0]), c[2:]
                    if len(c) != 4 or dia is None: continue
                    f = f"{anio:04d}-{mes:02d}-{dia:02d}"
                    if re.fullmatch(r"\d\d:\d\d", c[0]): ev.append([f"{f}T{c[0]}", "e"])
                    if re.fullmatch(r"\d\d:\d\d", c[1]) and re.fullmatch(r"[\d,]+", c[2]):
                        ev.append([f"{f}T{c[1]}", "m", float(c[2].replace(",", ".")), int(c[3]) if c[3].isdigit() else 0])
                pg.wait_for_timeout(800)
            if ev:
                pos = (viejo.get("estaciones", {}).get(cod) or {}).get("pos")
                out[cod] = {"nombre": nombre, "pos": pos, "eventos": sorted(ev)}
        b.close()
    if len(out) < 4:
        raise RuntimeError(f"corrientes incompletas ({len(out)} estaciones)")
    CORRIENTES.write_text(json.dumps({"generado": hoy.isoformat(timespec="minutes"), "fuente": "Predicción de corrientes de marea",
                                      "estaciones": out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return f"{len(out)} estaciones"


if __name__ == "__main__":
    if "--corrientes" in sys.argv:
        print("corrientes:", corrientes(forzar=True)); sys.exit()
    if "--radioavisos" in sys.argv:
        print(json.dumps(radioavisos(), ensure_ascii=False, indent=1))
    else:
        print("predicción:", prediccion(forzar="--forzar" in sys.argv))
