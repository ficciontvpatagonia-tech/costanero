#!/usr/bin/env python3
"""Arma web/datos/situacion.json con la situación del río (lo corre el Action cada 30 min).

Fuentes oficiales:
  - SHN API alturas horarias: observada (últimas 12 h) + astronómica (hasta +8 h) por mareógrafo
  - SHN radioavisos Río de la Plata: pronóstico mareológico (pleamar/bajamar corregidas), olas Canal Costanero,
    novedades de balizamiento Canal Costanero
  - Prefectura Naval: alturas en Tigre, San Fernando, San Isidro, Buenos Aires (crece/baja, alerta, evacuación)
  - SMN (Argentina) e INUMET (Uruguay: Colonia, San José, Montevideo): avisos y advertencias meteorológicas (CAP)

Si una fuente falla, se conserva lo último que se tenía de esa fuente (con su fecha) y se sigue con las demás.
"""
import json, re, html, datetime, pathlib, urllib.request, urllib.parse

R = pathlib.Path(__file__).resolve().parent.parent
SALIDA = R / "docs" / "datos" / "situacion.json"
UA = {"User-Agent": "Mozilla/5.0 (app-nautica-rdp)"}
AR = datetime.timezone(datetime.timedelta(hours=-3))

ESTACIONES = {  # código SHN → nombre
    "PNOR": "Pilote Norden", "SFER": "San Fernando", "BSAS": "Buenos Aires", "MAGA": "Martín García", "LPLA": "La Plata",
}


def bajar(url, enc="utf-8"):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read().decode(enc, errors="replace")


SHN_VIVO = True  # se decide en main() con una sola prueba rápida


def shn_responde():
    """Una consulta corta al SHN. Si no contesta (15-16/12/2026: su DNS y servidor caídos), las partes del SHN se
    saltean en esa vuelta: antes cada consulta esperaba 40 s con reintentos y una vuelta tardaba ~3 h, frenando los
    avisos del SMN y las mediciones del INA."""
    # 18/12/2026: antes se probaba la API vieja (api/v1/AlturasHorarias), que el SHN borró → daba "caído" siempre
    # y salteaba pronóstico y olas aunque el sitio anduviera. Ahora se prueba una página de Datos Abiertos.
    try:
        req = urllib.request.Request("https://www.hidro.gob.ar/cap/CapRP.asp", headers=UA)  # 2 KB
        with urllib.request.urlopen(req, timeout=15) as r:
            r.read()
        return True
    except Exception as e:
        print("SHN no responde:", e)
        return False


def texto(h):
    h = re.sub(r"<br[^>]*>|</p>|</tr>|</div>", "\n", h, flags=re.I)
    return html.unescape(re.sub(r"<[^>]+>", " ", h))


def mareografos(previo=None):
    # El SHN reemplazó alturashorarias.asp por AlturasMareas.asp (nueva API api.shn.gob.ar, cerrada a terceros) el 30/11/2026:
    # ya no hay data-fecha en la página → la fecha es "ahora" en hora argentina. La API vieja sigue dando la astronómica;
    # las lecturas medidas vienen vacías desde el 30/11 (si vuelven, se usan solas).
    fecha = datetime.datetime.now(AR).strftime("%Y%m%d%H%M")
    out = {}
    for cod, nombre in ESTACIONES.items():
        try:
            raise RuntimeError("API vieja del SHN borrada (18/12/2026): la astronómica sale de prediccion.json")
        except Exception as e:  # sin SHN: conservar la astronómica anterior y seguir con el INA
            print("SHN", cod, e)
            if previo and cod in previo: out[cod] = previo[cod]
            continue
        out[cod] = {
            "nombre": nombre,
            "observada": [[x["fecha"], round(x["altura"], 2)] for x in d.get("lecturas", []) if x.get("altura") is not None],
            "astronomica": [[x["fecha"], round(x["altura"], 2)] for x in d.get("astronomica", []) if x.get("altura") is not None],
            "nota": d.get("observaciones", ""),
        }
    # Mediciones vía INA (alerta.ina.gob.ar/a5, API pública): mismas lecturas SHN de San Fernando y Buenos Aires (= Palermo)
    utc = datetime.timezone.utc
    t0 = (datetime.datetime.now(utc) - datetime.timedelta(hours=26)).strftime("%Y-%m-%dT%H:%M:%SZ")
    t1 = (datetime.datetime.now(utc) + datetime.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    for cod, sid in (("SFER", 52), ("BSAS", 85), ("PNOR", 3345)):  # PNOR: 18/12/2026 = SHN exacto (1,31 m 12:48)
        try:
            l = json.loads(bajar(f"https://alerta.ina.gob.ar/a5/obs/puntual/series/{sid}/observaciones?timestart={t0}&timeend={t1}&format=json"))
            obs = sorted((datetime.datetime.fromisoformat(x["timestart"].replace("Z", "+00:00")), round(float(x["valor"]), 2)) for x in l if x.get("valor") is not None)
            fil = [(t, v) for i, (t, v) in enumerate(obs) if t.minute % 15 == 0 or i == len(obs) - 1]
            if fil and cod in out:
                out[cod]["observada"] = [[(t - datetime.timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M:%S"), v] for t, v in fil]
                out[cod]["nota"] = "Medición oficial"
        except Exception as e:
            print("INA", cod, e)
    return out


def pronostico_ina(previo=None):
    """Respaldo cuando el SHN no responde: pronóstico del INA para San Fernando (marea + viento, mismo cero, una corrida por
    día y ~4 días adelante). Calibrado 432 'regre_sfer', API pública. Solo se baja entero si hay una corrida nueva.
    16/12/2026: error medio 0,10 m contra la medición (la astronómica sola: 0,23 m)."""
    base = "https://alerta.ina.gob.ar/a5/sim/calibrados/432/corridas/last"
    cab = json.loads(bajar(base))
    if previo and previo.get("id") == cab["id"] and previo.get("serie"): return previo
    d = json.loads(bajar(base + "?includeProno=true"))
    ar = lambda s: datetime.datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(AR)
    desde, pts = ar(d["forecast_date"]) - datetime.timedelta(hours=24), {}
    for s in d["series"]:
        if s.get("series_id") != 26202: continue  # San Fernando, altura, simulado
        for x in s["pronosticos"]:
            t = ar(x["timestart"])
            if x["qualifier"] == "main" and t >= desde and x["valor"] is not None: pts[t.strftime("%Y-%m-%dT%H:%M:%S")] = round(float(x["valor"]), 2)
    if len(pts) < 24: raise RuntimeError("pronóstico INA vacío")
    return {"id": d["id"], "emitido": ar(d["forecast_date"]).isoformat(timespec="minutes"), "serie": sorted(pts.items())}


def radioavisos():
    t = texto(bajar("https://www.hidro.gob.ar/nautica/RadioavisosNauticos.asp?op=10"))
    t = re.sub(r"[ \t]+", " ", t)
    res = {}
    # Pronóstico mareológico (el SHN cambia mayúsculas y tabulado entre boletines: parseo tolerante)
    m = re.search(r"PRON[OÓ]STICO MAREOL[OÓ]GICO(.*?)(?=RIO DE LA PLATA - \d|PERSPECTIVAS|$)", t, re.S | re.I)
    if m:
        sec = m.group(1)
        v = re.search(r"V[aá]lido desde[^\n]*", sec, re.I)
        res["pronostico_valido"] = v.group(0).strip() if v else ""
        txt = re.search(r"RIO DE LA PLATA INTERIOR:\s*(.*?)(?:Observaciones|Correcci)", sec, re.S | re.I)
        res["pronostico_interior"] = re.sub(r"\s+", " ", txt.group(1)).strip(" .-") if txt else ""
        ob = re.search(r"Observaciones\s*(.*?)Correcci", sec, re.S | re.I)
        res["observaciones"] = re.sub(r"\s+", " ", ob.group(1)).strip(" .-") if ob else ""
        interior = re.split(r"RIO DE LA PLATA EXTERIOR", sec, flags=re.I)[0]
        puertos, actual = {}, None
        nombres = {"PUERTO LA PLATA": "La Plata", "PUERTO DE BUENOS AIRES": "Buenos Aires", "SAN FERNANDO": "San Fernando"}
        for tok in re.finditer(r"(PUERTO LA PLATA|PUERTO DE BUENOS AIRES|SAN FERNANDO)|(PLEAMAR|BAJAMAR)\s+(\d\d/\d\d/\d{4})\s+(\d\d:\d\d)\s+([\d.]+)", interior, re.I):
            if tok.group(1):
                actual = nombres[tok.group(1).upper()]
            elif actual:
                puertos.setdefault(actual, []).append({"estado": tok.group(2).lower(), "fecha": tok.group(3), "hora": tok.group(4), "altura": float(tok.group(5))})
        res["pleamar_bajamar"] = puertos
    p = re.search(r"PERSPECTIVAS V[AÁ]LIDAS PARA EL ([\d/]+)\s*RIO DE LA PLATA INTERIOR:\s*(.*?)RIO DE LA PLATA EXTERIOR", t, re.S | re.I)
    if p:
        res["perspectiva"] = {"fecha": p.group(1), "texto": re.sub(r"\s+", " ", p.group(2)).strip(" .-")}
    # Pronóstico de olas del RdlP, todas las zonas (hoy y mañana). El SHN cambió a minúsculas/zonas en 2 renglones (dic-2026):
    # el parseo viejo (solo "CANAL COSTANERO KM.17" en mayúsculas) quedó vacío sin avisar → se parsea por bloques entre asteriscos.
    olas, olas_rdp = [], []
    for fecha, bloque in re.findall(r"PRONOSTICO DE OLAS PARA EL RDP VALIDO PARA EL ([\d-]+)(.*?)(?=PRONOSTICO DE OLAS|ALTURA SIG|$)", t, re.S | re.I):
        zonas = []
        for seg in re.split(r"\*{5,}", bloque):
            seg = " ".join(seg.split())
            m = re.match(r"(.+?)\s+([\d.]+)\s+(\d+)\.?\s+([A-Z]{1,3})\s+([\d.]+)\s+(\d+)\.?\s+([A-Z]{1,3})$", seg)
            if not m or "Alt.sig" in seg: continue
            z = {"zona": m.group(1).strip(), "manana": {"alt": float(m.group(2)), "per": int(m.group(3)), "dir": m.group(4)},
                 "tarde": {"alt": float(m.group(5)), "per": int(m.group(6)), "dir": m.group(7)}}
            zonas.append(z)
            if re.search(r"costanero", z["zona"], re.I):
                olas.append({"fecha": fecha, "manana": z["manana"], "tarde": z["tarde"]})
        if zonas: olas_rdp.append({"fecha": fecha, "zonas": zonas})
    res["olas_costanero_km17"] = olas
    res["olas_rdp"] = olas_rdp
    # Novedades de balizamiento del Canal Costanero (UNEN)
    b = re.search(r"\*\*BALIZAMIENTO UNEN - CANAL COSTANERO[^\n]*\n(.*?)\*\*", t, re.S)
    if b:
        res["avisos_costanero"] = [re.sub(r"\s+", " ", x).strip() for x in b.group(1).split("\n") if x.strip()]
    res["actualizado_shn"] = (re.search(r"Actualizado:\s*([\d/]+)", t) or [None, ""])[1]
    return res


def prefectura():
    h = bajar("https://contenidosweb.prefecturanaval.gob.ar/alturas/")
    out = {}
    for fila in re.findall(r"<tr.*?</tr>", h, re.S | re.I):
        c = [html.unescape(re.sub(r"<[^>]+>|\s+", " ", x)).strip() for x in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", fila, re.S | re.I)]
        if len(c) >= 12 and c[0] in ("TIGRE", "SAN FERNANDO", "SAN ISIDRO", "BUENOS AIRES"):
            num = lambda v: float(v) if re.fullmatch(r"-?[\d.]+", v) else None
            out[c[0].title()] = {"altura": num(c[2]), "variacion": num(c[3]), "fecha": c[5], "estado": c[6].lower(),
                                 "anterior": num(c[8]), "alerta": num(c[10]), "evacuacion": num(c[11])}
    return out


import unicodedata


def _norm(s):
    """minúsculas, sin tildes ni puntos, espacios simples: 'Vicente López' → 'vicente lopez'."""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[.]", " ", s)).strip()


# Zona del cartel "Hoy": el aviso tiene que nombrar el PAR provincia + partido (no nombres sueltos: Santiago del Estero
# tiene "Avellaneda", Catamarca y Chaco tienen "San Fernando"). None = la provincia entera.
CABA = {"ciudad autonoma de buenos aires", "ciudad de buenos aires", "capital federal", "caba", "c a b a"}
ZONA_SMN = {
    **{p: None for p in CABA},
    "buenos aires": {"tigre", "san fernando", "san isidro", "vicente lopez", "vte lopez", "v lopez", "escobar",
                     "belen de escobar", "campana", "zarate", "avellaneda", "quilmes"},
    "entre rios": {"islas del ibicuy", "islas de ibicuy", "ibicuy"},
}


def lugares_smn(texto):
    """'SANTIAGO DEL ESTERO: Avellaneda - Banda.FORMOSA: Patino.' → [('santiago del estero', ['avellaneda', 'banda']), ...]
    La provincia va en MAYÚSCULAS seguida de ':'; los partidos separados por ' - '."""
    partes = re.split(r"([A-ZÁÉÍÓÚÑÜ][A-ZÁÉÍÓÚÑÜ .]{2,}[A-ZÁÉÍÓÚÑÜ.]):", texto)
    out = []
    for prov, lista in zip(partes[1::2], partes[2::2]):
        partidos = [_norm(x).rstrip() for x in lista.strip().rstrip(".").split(" - ")]
        out.append((_norm(prov), [x for x in partidos if x]))
    return out


def en_zona_smn(texto):
    """True si el aviso nombra (provincia, partido) de nuestra zona; la CABA cuenta entera aunque no liste barrios."""
    for prov, partidos in lugares_smn(texto):
        if prov not in ZONA_SMN:
            continue
        validos = ZONA_SMN[prov]
        if validos is None or any(p in validos for p in partidos):
            return True
    return False


def smn_avisos():
    """Avisos meteorológicos a muy corto plazo del SMN (CAP/RSS, CC BY 4.0). Solo los que nombran nuestra zona."""
    # avisos a muy corto plazo + feed general de avisos/alertas del SMN (CAP/AR.php: tormentas, lluvias, viento, etc.)
    t = bajar("https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/rss_acpCAP.xml")
    try:
        t += bajar("https://ssl.smn.gob.ar/CAP/AR.php")
    except Exception as e:
        print("SMN AR.php", e)
    out, vistos = [], set()
    for item in re.findall(r"<item>(.*?)</item>", t, re.S):
        g = lambda tag: html.unescape(re.sub(r"<!\[CDATA\[|\]\]>", "", (re.search(rf"<{tag}>(.*?)</{tag}>", item, re.S) or [None, ""])[1])).strip()
        titulo, desc = g("title"), re.sub(r"<[^>]+>", " ", g("description"))
        if "NO SE HAN EMITIDO" in desc.upper():
            continue
        if (titulo, desc) in vistos: continue
        vistos.add((titulo, desc))
        out.append({"titulo": titulo, "texto": re.sub(r"\s+", " ", desc).strip()[:400], "fecha": g("pubDate"),
                    "link": g("link"), "zona": en_zona_smn(desc)})
        if not lugares_smn(desc):
            print("SMN: aviso sin lista PROVINCIA: partidos, no se puede ubicar →", titulo[:80])
    return out


INUMET_RSS = "https://www.inumet.gub.uy/reportes/riesgo/rss.xml"   # advertencias CAP (OMM) de INUMET, dominio público
INUMET_CACHE = R / "datos" / "inumet_caps.json"   # los CAP no cambian una vez publicados: se bajan una sola vez
ZONA_INUMET = {"colonia", "san jose", "montevideo"}


def _sin_tildes(s):
    import unicodedata
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().strip()


def departamentos_inumet(area):
    """'Colonia(Todo el departamento), Flores : Ismael Cortinas.Rocha : Chuy.' → ['Colonia', 'Flores', 'Rocha']
    (departamento entero con '(Todo el departamento)', o parcial con ' : localidades.')."""
    deps = re.findall(r"([A-ZÁÉÍÓÚÑ][^.,:()]*?)\s*\(Todo el departamento\)", area)
    deps += re.findall(r"([A-ZÁÉÍÓÚÑ][^.,:()]*?)\s*:", area)
    out = []
    for d in deps:
        d = d.strip()
        if d and d not in out: out.append(d)
    return out


def leer_cap_inumet(xml):
    g = lambda t: html.unescape((re.search(rf"<cap:{t}>(.*?)</cap:{t}>", xml, re.S) or [None, ""])[1]).strip()
    deps = []
    for a in re.findall(r"<cap:areaDesc>(.*?)</cap:areaDesc>", xml, re.S):
        deps += [d for d in departamentos_inumet(html.unescape(a)) if d not in deps]
    refs = [r.split(",")[1] for r in g("references").split() if r.count(",") >= 2]   # "sender,identificador,fecha" …
    return {"id": g("identifier"), "tipo": g("msgType"), "refs": refs, "evento": g("event") or g("headline"),
            "texto": re.sub(r"\s+", " ", g("description")), "severidad": g("severity"), "enviado": g("sent"),
            "desde": g("onset") or g("effective"), "hasta": g("expires"), "deptos": deps}


def inumet_vigentes(caps, ahora):
    """De todos los CAP del feed, los que siguen en pie: no cancelados, no reemplazados por un Update/Cancel
    posterior (que los nombra en <references>) y sin vencer. Marca zona si toca Colonia, San José o Montevideo."""
    caps = [c for c in caps if not c["enviado"] or datetime.datetime.fromisoformat(c["enviado"]) <= ahora]
    reemplazados = {r for c in caps for r in c["refs"]}
    out = []
    for c in sorted(caps, key=lambda c: c["enviado"]):
        if c["tipo"] == "Cancel" or c["id"] in reemplazados:
            continue
        try:
            if datetime.datetime.fromisoformat(c["hasta"]) <= ahora: continue
        except ValueError:
            pass
        zona = [d for d in c["deptos"] if _sin_tildes(d) in ZONA_INUMET]
        out.append({"titulo": c["evento"], "texto": c["texto"][:400], "fecha": c["enviado"], "desde": c["desde"],
                    "hasta": c["hasta"], "severidad": c["severidad"], "deptos": zona or c["deptos"],
                    "zona": bool(zona), "fuente": "INUMET", "link": c["link"]})
    return out


def inumet_avisos():
    """Advertencias de INUMET (Uruguay). Cada CAP se baja una vez y se guarda; el RSS dice cuáles siguen publicados."""
    rss = bajar(INUMET_RSS)
    links = re.findall(r"<link>(https://www\.inumet\.gub\.uy/reportes/riesgo/cap_[^<]+\.xml)</link>", rss)
    cache = json.loads(INUMET_CACHE.read_text(encoding="utf-8")) if INUMET_CACHE.exists() else {}
    cache = {u: c for u, c in cache.items() if u in links}   # olvidar los que salieron del feed
    for u in links:
        if u not in cache:
            try:
                cache[u] = {**leer_cap_inumet(bajar(u)), "link": u}
            except Exception as e:
                print("INUMET", u, e)
    INUMET_CACHE.parent.mkdir(parents=True, exist_ok=True)
    INUMET_CACHE.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return inumet_vigentes(list(cache.values()), datetime.datetime.now(AR))


PREDICCION = R / "docs" / "datos" / "prediccion.json"


def prediccion_larga():
    """Marea astronómica SHN de hoy a +4 días por mareógrafo (la API la da en ventanas de ~20 h según la fecha pedida).
    Es la misma para todos: se baja acá y no desde cada celular (el SHN corta con 429 si le llegan muchos pedidos).
    Solo si el archivo tiene más de 12 h; de a un pedido por segundo."""
    import time
    if PREDICCION.exists():
        viejo = json.loads(PREDICCION.read_text(encoding="utf-8"))
        hace = datetime.datetime.now(AR) - datetime.datetime.fromisoformat(viejo["generado"])
        if hace < datetime.timedelta(hours=12):
            return "al día"
    est = {}
    for cod in ESTACIONES:
        serie = {}
        for desp in (0, 20, 40, 60, 80, 100):
            fecha = (datetime.datetime.now(AR) + datetime.timedelta(hours=desp)).strftime("%Y%m%d%H%M")
            for intento in range(3):
                try:
                    d = json.loads(bajar(f"https://www.hidro.gob.ar/api/v1/AlturasHorarias/{cod}/{fecha}"))
                    for x in d.get("astronomica", []):
                        if x.get("altura") is not None: serie[x["fecha"]] = round(x["altura"], 2)
                    break
                except Exception:
                    time.sleep(20)
            time.sleep(1)
        if serie: est[cod] = sorted(serie.items())
    if not est:
        raise RuntimeError("sin datos de predicción")
    PREDICCION.write_text(json.dumps({"generado": datetime.datetime.now(AR).isoformat(timespec="minutes"),
                                      "fuente": "SHN, marea astronómica (alturas horarias)", "estaciones": est},
                                     ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return f"{sum(len(v) for v in est.values())} horas"


CORRIENTES = R / "docs" / "datos" / "corrientes.json"
EST_CORR = {"PALE": "Palermo", "BERN": "Toma Bernal", "NORD": "Torre Norden", "INTE": "Canal Intermedio",
            "NORT": "Canal del Norte", "ORTI": "Quebrada del Banco Ortiz", "HOND": "Playa Honda", "MAGD": "Canal de la Magdalena"}


def corrientes():
    """Predicción de corrientes de marea SHN (Datos Abiertos: Oceanografia/Tmareas/Form_Tcorrientes.asp), mes actual y
    siguiente, estaciones del Río de la Plata. Una vez por día. Formato por estación: eventos [hora AR, 'e'] (estoa) y
    [hora AR, 'm', nudos, rumbo hacia] (máxima)."""
    import time, http.cookiejar
    if CORRIENTES.exists():
        viejo = json.loads(CORRIENTES.read_text(encoding="utf-8"))
        if datetime.datetime.now(AR) - datetime.datetime.fromisoformat(viejo["generado"]) < datetime.timedelta(hours=20):
            return "al día"
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    op.addheaders = list(UA.items())
    hoy = datetime.datetime.now(AR)
    meses = [(hoy.year, hoy.month), (hoy.year + (hoy.month == 12), hoy.month % 12 + 1)]
    out = {}
    for cod, nombre in EST_CORR.items():
        ev, pos = [], None
        for anio, mes in meses:
            try:
                form = op.open("https://www.hidro.gob.ar/Oceanografia/Tmareas/Form_Tcorrientes.asp", timeout=40).read().decode("utf-8", "replace")
                tok = re.search(r'name="CSRFToken" value="([^"]*)"', form).group(1)
                datos = urllib.parse.urlencode({"CSRFToken": tok, "LocalidadC": cod, "mes": str(mes), "anio": str(anio)}).encode()
                t = op.open("https://www.hidro.gob.ar/Oceanografia/Tmareas/RE_corrientes.asp", data=datos, timeout=40).read().decode("utf-8", "replace")
            except Exception as e:
                print("corrientes", cod, mes, e); continue
            if pos is None:
                m = re.search(r"LATITUD:\s*(\d+)\D+([\d.]+)'\s*S.*?LONGITUD:\s*(\d+)\D+([\d.]+)'\s*W", texto(t), re.S)
                if m: pos = [-round(int(m.group(1)) + float(m.group(2)) / 60, 4), -round(int(m.group(3)) + float(m.group(4)) / 60, 4)]
            dia = None
            for fila in re.findall(r"<tr>(.*?)</tr>", t, re.S):
                c = [html.unescape(re.sub(r"<[^>]+>", "", x)).strip() for x in re.findall(r"<td[^>]*>(.*?)</td>", fila, re.S)]
                if len(c) != 5: continue
                if c[0].isdigit(): dia = int(c[0])
                if dia is None: continue
                f = f"{anio:04d}-{mes:02d}-{dia:02d}"
                if re.match(r"\d\d:\d\d$", c[1]): ev.append([f"{f}T{c[1]}", "e"])
                if re.match(r"\d\d:\d\d$", c[2]) and c[3]:
                    ev.append([f"{f}T{c[2]}", "m", float(c[3].replace(",", ".")), int(c[4] or 0)])
            time.sleep(1)
        if ev: out[cod] = {"nombre": nombre, "pos": pos, "eventos": sorted(ev)}
    if not out:
        raise RuntimeError("sin datos de corrientes")
    CORRIENTES.write_text(json.dumps({"generado": hoy.isoformat(timespec="minutes"), "fuente": "SHN, predicción de corrientes de marea (Datos Abiertos)",
                                      "estaciones": out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return f"{len(out)} estaciones"


def main():
    global SHN_VIVO
    SHN_VIVO = shn_responde()
    if not SHN_VIVO:
        print("corrientes / predicción / radioavisos: se saltean en esta vuelta (SHN caído)")
    try:
        if not SHN_VIVO: raise RuntimeError("SHN no responde")
        import tabla_mareas  # tabla-corrientes.asp leída de pantalla (el formulario viejo se mudó el 18/12/2026)
        print("corrientes:", tabla_mareas.corrientes())
    except Exception as e:
        print("corrientes: no se pudo,", e)
    try:
        if not SHN_VIVO: raise RuntimeError("SHN no responde")
        import tabla_mareas  # tabla pública leída de pantalla (la API vieja ya no existe)
        print("predicción:", tabla_mareas.prediccion())
    except Exception as e:
        print("predicción: no se pudo,", e)
    previo = json.loads(SALIDA.read_text(encoding="utf-8")) if SALIDA.exists() else {}
    sit = {"generado": datetime.datetime.now(AR).isoformat(timespec="minutes"), "errores": []}
    def radio():
        # 1º la fuente directa: Pronostico.asp + Pronolas.asp leídas de pantalla (la página de radioavisos ya no trae texto)
        directo = "SHN no responde"
        if SHN_VIVO:
            try:
                import tabla_mareas  # RSS/CAP + balizamiento cada 6 h; lo no renovado se conserva
                r = tabla_mareas.radioavisos(previo.get("radioavisos") if previo.get("radioavisos_origen") == "directo" else None)
                sit["radioavisos_origen"] = "directo"
                return r
            except Exception as e:
                directo = str(e)
        # 2º respaldo (18/12/2026): el sitio no contesta desde GitHub (sí desde Argentina). La Mac mini lo lee 5 veces
        # por día SOLO si la directa falló (_scripts/mac_pronostico.sh) y sube datos/pronostico_mac.json (<8 h).
        mac = R / "datos" / "pronostico_mac.json"
        if mac.exists():
            d = json.loads(mac.read_text(encoding="utf-8"))
            if datetime.datetime.now(AR) - datetime.datetime.fromisoformat(d["generado"]) < datetime.timedelta(hours=8):
                sit["radioavisos_origen"] = "mac"
                sit["errores"].append(f"radioavisos directo: {directo} (se usa el respaldo de la Mac mini)")
                return d["radioavisos"]
        raise RuntimeError(f"{directo}; y el respaldo de la Mac mini es viejo o no está")
    for clave, fn in (("mareografos", lambda: mareografos(previo.get("mareografos"))), ("pronostico_ina", lambda: pronostico_ina(previo.get("pronostico_ina"))), ("radioavisos", radio), ("prefectura", prefectura), ("smn", smn_avisos),
                       ("inumet", inumet_avisos)):
        try:
            sit[clave] = fn()
            sit[clave + "_ok"] = sit["generado"]
        except Exception as e:  # conservar lo anterior de esa fuente
            sit["errores"].append(f"{clave}: {e}")
            sit[clave] = previo.get(clave)
            sit[clave + "_ok"] = previo.get(clave + "_ok")
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(json.dumps(sit, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("situacion.json listo;", "errores:", sit["errores"] or "ninguno")


if __name__ == "__main__":
    main()
