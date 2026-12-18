"""Pronóstico mareológico, olas y alertas del Río de la Plata desde los canales RSS/CAP públicos (18/12/2026).

Son XML livianos (www.hidro.gob.ar/rss/rss.asp los lista): no hace falta navegador, a diferencia de las páginas, que
desde el rediseño cargan los datos con JavaScript. Solo biblioteca estándar.
  RSS/PMrss.asp  pronóstico mareológico (3 por día: 07, 15 y 23 h)
  RSS/POrss.asp  pronóstico de olas (1 por día)
  cap/CapRP.asp  alertas de bajante y crecida (formato CAP 1.2)
Ojo: desde GitHub el sitio no contesta; ahí corre de respaldo la Mac mini (mac_pronostico.sh).

Los lectores (leer_*) reciben el texto y no tocan la red → se prueban con copias guardadas: _scripts/test_rss_shn.py.
"""
import html, re, time, urllib.request, xml.etree.ElementTree as ET

BASE = "https://www.hidro.gob.ar/"
UA = {"User-Agent": "Mozilla/5.0 (compatible; Costanero/1.68; +https://ficciontvpatagonia-tech.github.io/costanero/)"}
_ultimo = [0.0]


def bajar(ruta, intentos=3, timeout=20):
    """GET con pausa mínima de 1,2 s entre pedidos y reintentos con espera creciente (2, 4 s)."""
    error = None
    for i in range(intentos):
        espera = _ultimo[0] + 1.2 - time.time()
        if espera > 0: time.sleep(espera)
        try:
            with urllib.request.urlopen(urllib.request.Request(BASE + ruta, headers=UA), timeout=timeout) as r:
                return r.read().decode("utf-8", errors="replace")
        except Exception as e:
            error = e
            if i < intentos - 1: time.sleep(2 * (i + 1))
        finally:
            _ultimo[0] = time.time()
    raise RuntimeError(f"{ruta}: {error}")


def _descripcion(xml):
    d = ET.fromstring(xml.encode("utf-8")).find("channel/item/description")
    if d is None or not d.text: raise ValueError("RSS sin contenido")
    return html.unescape(d.text)  # los acentos vienen como &#225; etc.


def _txt(h):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h))).strip()


def _filas(tabla):
    return [[_txt(c) for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", tr, re.S)] for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", tabla, re.S)]


NOMBRES = {"puerto la plata": "La Plata", "puerto de buenos aires": "Buenos Aires", "san fernando": "San Fernando",
           "isla martín garcía": "Martín García"}


def leer_pronostico(xml):
    """Mismo formato que daba el lector de radioavisos: pronostico_valido, pronostico_interior, pleamar_bajamar, perspectiva."""
    d = _descripcion(xml)
    res = {"observaciones": ""}
    v = re.search(r"V[AÁ]LIDO DESDE LAS\s*(?:<[^>]+>)*\s*(\d\d:\d\d)\s*(?:<[^>]+>)*\s*Hs DE ([\d/]+) HASTA LAS\s*(?:<[^>]+>)*\s*(\d\d:\d\d)\s*(?:<[^>]+>)*\s*Hs DE ([\d/]+)", d, re.I)
    res["pronostico_valido"] = f"Válido desde el {v[2]} {v[1]}hs hasta el {v[4]} {v[3]}hs" if v else ""
    interior = re.split(r"RIO DE LA PLATA EXTERIOR", d, flags=re.I)[0]
    c = re.search(r"Isla Mart[ií]n Garc[ií]a\.\s*</p>\s*<p>(.*?)</p>", interior, re.S | re.I)
    res["pronostico_interior"] = _txt(c.group(1)).strip(" .-") if c else ""
    puertos, actual = {}, None
    t = re.search(r"<table.*?</table>", interior, re.S)
    for f in _filas(t.group(0)) if t else []:
        if len(f) != 5: continue
        lugar = f[0].lower()
        if lugar:
            actual = next((n for k, n in NOMBRES.items() if lugar.startswith(k)), None)
        if actual and re.fullmatch(r"PLEAMAR|BAJAMAR", f[1], re.I) and re.fullmatch(r"\d\d:\d\d", f[2]) and re.fullmatch(r"-?[\d.]+", f[3]):
            puertos.setdefault(actual, []).append({"estado": f[1].lower(), "fecha": f[4], "hora": f[2], "altura": float(f[3])})
    res["pleamar_bajamar"] = puertos
    p = re.search(r"PERSPECTIVAS V[AÁ]LIDAS PARA EL D[IÍ]A (.*?):.*?Interior\s*</h4>\s*<p>(.*?)</p>", d, re.S | re.I)
    if p: res["perspectiva"] = {"fecha": _txt(p.group(1)), "texto": _txt(p.group(2)).strip(" .-")}
    if not res["pronostico_valido"] or not puertos: raise ValueError("pronóstico con formato inesperado")
    return res


def leer_olas(xml):
    """olas_rdp (todas las zonas por día), olas_costanero_km17 y actualizado_shn, como antes."""
    d = _descripcion(xml)
    olas, olas_rdp = [], []
    for dd, mm, aa, bloque in re.findall(r"V[aá]lido para el \w+ (\d\d)/(\d\d)/\d\d(\d\d)</h3>(.*?)</table>", d, re.S):
        fecha, zonas = f"{dd}-{mm}-{aa}", []
        for f in _filas(bloque):
            if len(f) != 7 or not re.fullmatch(r"[\d.]+", f[1]): continue
            z = {"zona": f[0], "manana": {"alt": float(f[1]), "per": int(float(f[2])), "dir": f[3]},
                 "tarde": {"alt": float(f[4]), "per": int(float(f[5])), "dir": f[6]}}
            zonas.append(z)
            if re.search(r"costanero", z["zona"], re.I): olas.append({"fecha": fecha, "manana": z["manana"], "tarde": z["tarde"]})
        if zonas: olas_rdp.append({"fecha": fecha, "zonas": zonas})
    if not olas_rdp: raise ValueError("olas con formato inesperado")
    e = re.search(r"Emitido el ([\d/]+)", d)
    return {"olas_costanero_km17": olas, "olas_rdp": olas_rdp, "actualizado_shn": e.group(1) if e else ""}


CAP = {"cap": "urn:oasis:names:tc:emergency:cap:1.2"}


def leer_alertas(xml):
    """Alertas de bajante/crecida del Río de la Plata (CAP 1.2). Lista vacía si no hay ninguna vigente.
    Supuesto a confirmar: solo se vio el caso sin alerta (msgType Cancel, 'NO HAY NINGUN AVISO...'); con una alerta
    activa se espera msgType Alert/Update con event/headline/description/expires según el estándar CAP."""
    raiz = ET.fromstring(xml.encode("utf-8"))
    tipo = (raiz.findtext("cap:msgType", "", CAP) or "").strip()
    out = []
    for info in raiz.findall("cap:info", CAP):
        desc = re.sub(r"\s+", " ", info.findtext("cap:description", "", CAP) or "").strip()
        if tipo.lower() == "cancel" or re.search(r"NO HAY NING[UÚ]N", desc, re.I): continue
        out.append({"evento": (info.findtext("cap:event", "", CAP) or "").strip(),
                    "titulo": (info.findtext("cap:headline", "", CAP) or "").strip(), "texto": desc,
                    "severidad": (info.findtext("cap:severity", "", CAP) or "").strip(),
                    "desde": (info.findtext("cap:onset", "", CAP) or info.findtext("cap:effective", "", CAP) or "").strip(),
                    "hasta": (info.findtext("cap:expires", "", CAP) or "").strip(), "tipo": tipo})
    return out


import datetime
AR = datetime.timezone(datetime.timedelta(hours=-3))
EMISIONES = (7, 15, 23)  # el pronóstico mareológico se emite a estas horas (metadatos de Datos Abiertos, DA/MProno.asp)
MARGEN = datetime.timedelta(minutes=10)
OLAS_CADA = datetime.timedelta(hours=6)  # las olas se emiten 1 vez por día


def ultima_emision(ahora):
    """Hora de la última emisión del pronóstico (+10 min de margen) antes de 'ahora'."""
    for d in (0, 1):
        dia = (ahora - datetime.timedelta(days=d)).replace(minute=0, second=0, microsecond=0)
        for h in sorted(EMISIONES, reverse=True):
            t = dia.replace(hour=h) + MARGEN
            if t <= ahora: return t
    return ahora - datetime.timedelta(hours=8)


def vencido(previo, ahora):
    """True si el pronóstico guardado ya no vale ("... hasta el 18/12/2026 19:00hs" pasó): si el sitio publicó con atraso,
    se vuelve a pedir en cada vuelta hasta que llegue el nuevo."""
    m = re.search(r"hasta el ([\d/]+) (\d\d:\d\d)", previo.get("pronostico_valido") or "")
    if not m: return True
    return datetime.datetime.strptime(f"{m[1]} {m[2]}", "%d/%m/%Y %H:%M").replace(tzinfo=AR) <= ahora


def _cuando(previo, clave):
    try: return datetime.datetime.fromisoformat(previo[clave])
    except Exception: return None


def pronostico_y_olas(previo=None, ahora=None):
    """Lo que la app guarda en situacion.json → radioavisos (sin los avisos de balizamiento, que van aparte).
    Economía: el pronóstico se baja solo si hubo una emisión nueva desde la última bajada; las olas, cada 6 h;
    las alertas (seguridad, <2 KB) siempre. Lo que no se baja se conserva de 'previo'."""
    previo, ahora = previo or {}, ahora or datetime.datetime.now(AR)
    res = dict(previo)
    pm = _cuando(previo, "pm_bajado")
    if not pm or pm < ultima_emision(ahora) or vencido(previo, ahora) or not previo.get("pleamar_bajamar"):
        res.update(leer_pronostico(bajar("RSS/PMrss.asp")))
        res["pm_bajado"] = ahora.isoformat(timespec="minutes")
    po = _cuando(previo, "po_bajado")
    if not po or ahora - po >= OLAS_CADA or not previo.get("olas_rdp"):
        try:
            res.update(leer_olas(bajar("RSS/POrss.asp")))
            res["po_bajado"] = ahora.isoformat(timespec="minutes")
        except Exception as e:
            print("olas:", e)
    try:
        res["alertas_marea"] = leer_alertas(bajar("cap/CapRP.asp"))
        res["alertas_bajado"] = ahora.isoformat(timespec="minutes")
    except Exception as e:
        print("alertas CAP:", e)
    return res


if __name__ == "__main__":
    import json
    print(json.dumps(pronostico_y_olas(), ensure_ascii=False, indent=1))
