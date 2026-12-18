#!/usr/bin/env python3
"""Diagnóstico de fuentes de datos de MS_Costanero: qué tan frescas están, en VIVO (lo que ve el celular).
Correr al empezar cada sesión de trabajo (pedido de Marto 10/12/2026):  python3 _scripts/diagnostico.py
Solo lee: no publica ni cambia nada. Un pedido por fuente."""
import datetime, json, pathlib, re, subprocess, sys, urllib.request

VIGILAR = "--vigilar" in sys.argv  # modo del Action: sin tabla; avisa con un issue de GitHub si algo dejó de andar

AR = datetime.timezone(datetime.timedelta(hours=-3))
AHORA = datetime.datetime.now(AR)
SITIO = "https://ficciontvpatagonia-tech.github.io/costanero/"
filas = []


def bajar(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": "MS_Costanero-diagnostico"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def edad(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=AR)
    return (AHORA - dt).total_seconds() / 3600


def fila(area, fuente, dt=None, max_h=None, nota="", estado=None):
    h = edad(dt)
    if estado is None:
        estado = "❌" if dt is None else ("✅" if max_h is None or h <= max_h else "⚠️")
    cuando = "—" if dt is None else dt.astimezone(AR).strftime("%d/%m %H:%M") + f" (hace {h:.1f} h)"
    filas.append((estado, area, fuente, cuando, nota))


def iso(s):
    return datetime.datetime.fromisoformat(s)


def dia_ar(s, fmt):
    return datetime.datetime.strptime(s, fmt).replace(tzinfo=AR)


de_dia = 7 <= AHORA.hour < 20
MAX_SIT = 1.0 if de_dia else 4.0  # de día se actualiza cada 20 min; de noche 22, 1 y 4 h

# 1) situacion.json publicado (Action): SMN, Prefectura, radioavisos, alturas SHN/INA
try:
    s = json.loads(bajar(SITIO + "datos/situacion.json"))
    fila("Programa automático", "situacion.json (GitHub Action)", iso(s["generado"]), MAX_SIT,
         "errores: " + (", ".join(s.get("errores") or []) or "ninguno"))
    fila("Alertas", f"SMN avisos ({len(s.get('smn') or [])}, de la zona: {sum(1 for a in s.get('smn') or [] if a.get('zona'))})",
         iso(s["smn_ok"]) if s.get("smn_ok") else None, MAX_SIT)
    fila("Alertas", f"INUMET advertencias ({len(s.get('inumet') or [])}, de la zona: {sum(1 for a in s.get('inumet') or [] if a.get('zona'))})",
         iso(s["inumet_ok"]) if s.get("inumet_ok") else None, MAX_SIT)
    for nom, p in (s.get("prefectura") or {}).items():
        try:
            dt = dia_ar(p["fecha"].title(), "%d/%b/%y - %H%M")
        except Exception:
            dt = None
        # 15/12 (auditoría): Prefectura no responde desde GitHub desde el 09/12 y la app no la usa para calcular →
        # solo informativa (➖), así el issue no queda abierto para siempre y los avisos importantes no se pierden.
        viejo = dt is None or edad(dt) > 30
        fila("Marea", f"Prefectura {nom}: {p.get('altura')} m", dt, 30, "publica 1–2 veces por día · informativa" + (" (vieja: no se vigila)" if viejo else ""),
             estado="➖" if viejo else None)
    ra = s.get("radioavisos") or {}
    fila("Marea", "SHN radioavisos (pronóstico)", iso(s["radioavisos_ok"]) if s.get("radioavisos_ok") else None, MAX_SIT,
         ra.get("pronostico_valido", "")[:70])
    olas = ra.get("olas_rdp") or []
    ult = olas[-1]["fecha"] if olas else None
    dt = dia_ar(ult, "%d-%m-%y") if ult else None
    fila("Olas", f"SHN olas RdlP: último día {ult or 'ninguno'}", dt,
         estado="✅" if dt and dt.date() >= AHORA.date() else "⚠️", nota="vigente si es hoy o mañana")
    for cod, m in (s.get("mareografos") or {}).items():
        ob = m.get("observada") or []
        dt = iso(ob[-1][0]) if ob else None
        fila("Marea", f"Medida {cod} {m.get('nombre','')}" + (f": {ob[-1][1]} m" if ob else ""), dt, 2.0,  # INA sube cada ~1 h: con 1,0 titilaba
             m.get("nota") or ("sin medición (solo predicción)" if not ob else ""), estado=None if ob else "➖")
except Exception as e:
    fila("Programa automático", "situacion.json", nota=f"no se pudo leer: {e}")

# 2) INA en vivo (lo que el celular lee directo): San Fernando 52, Buenos Aires 85
for nom, sid in (("San Fernando", 52), ("Buenos Aires", 85)):
    try:
        t0 = (AHORA - datetime.timedelta(hours=12)).strftime("%Y-%m-%dT%H:%M:%S-03:00")
        t1 = (AHORA + datetime.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%S-03:00")
        u = f"https://alerta.ina.gob.ar/a5/obs/puntual/series/{sid}/observaciones?timestart={t0}&timeend={t1}&format=json"
        ob = json.loads(bajar(u))
        ob = ob if isinstance(ob, list) else ob.get("observaciones", ob.get("rows", []))
        o = max(ob, key=lambda x: x["timestart"]) if ob else None
        fila("Marea", f"INA (en vivo) {nom}" + (f": {o['valor']} m" if o else ""), iso(o["timestart"]) if o else None, 1.0,
             "medición SHN publicada por el INA")
    except Exception as e:
        fila("Marea", f"INA {nom}", nota=f"error: {e}")

try:  # respaldo de la predicción del SHN en San Fernando
    c = json.loads(bajar("https://alerta.ina.gob.ar/a5/sim/calibrados/432/corridas/last"))
    fin = iso(c["series"][0]["end_date"].replace("Z", "+00:00")).astimezone(AR)
    fila("Marea", "INA pronóstico San Fernando (respaldo)", iso(c["forecast_date"].replace("Z", "+00:00")), 36, f"llega hasta el {fin:%d/%m %H:%M}")
except Exception as e:
    fila("Marea", "INA pronóstico San Fernando (respaldo)", nota=f"error: {e}")

# 3) Open-Meteo (viento, ráfagas, temperatura, lluvia, tormentas): el celular lo pide directo
try:
    d = json.loads(bajar("https://api.open-meteo.com/v1/forecast?latitude=-34.46&longitude=-58.48&current=temperature_2m,"
                         "wind_speed_10m,wind_gusts_10m,precipitation,weather_code&wind_speed_unit=kn"
                         "&timezone=America%2FArgentina%2FBuenos_Aires&models=ecmwf_ifs025,gfs_seamless"))
    c = d["current"]
    v = {k.split("_ecmwf")[0].split("_gfs")[0]: c[k] for k in c if k not in ("time", "interval")}
    fila("Viento/tiempo", "Open-Meteo (San Isidro)", iso(c["time"]), 1.5,
         f"viento {v.get('wind_speed_10m')} kn, ráf. {v.get('wind_gusts_10m')}, {v.get('temperature_2m')} °C, lluvia {v.get('precipitation')} mm")
except Exception as e:
    fila("Viento/tiempo", "Open-Meteo", nota=f"error: {e}")

# 4) Archivos de predicción publicados
for arch, area, max_h in (("prediccion.json", "Marea", 30), ("corrientes.json", "Corriente", 30)):
    try:
        g = json.loads(bajar(SITIO + "datos/" + arch)).get("generado")
        fila(area, f"{arch} (SHN predicción)", iso(g) if g else None, max_h)
    except Exception as e:
        fila(area, arch, nota=f"error: {e}")
# Mac mini: lee pronóstico, olas y avisos de las páginas públicas 5 veces por día (desde GitHub no contestan, 18/12/2026)
try:
    m = pathlib.Path(__file__).resolve().parent.parent / "datos" / "pronostico_mac.json"
    g = json.loads(m.read_text(encoding="utf-8"))["generado"]
    try:
        origen = json.loads(bajar(SITIO + "datos/situacion.json")).get("radioavisos_origen")
    except Exception:
        origen = None
    if origen == "directo":  # la fuente directa anda desde GitHub: la Mac solo es respaldo y no sube nada
        fila("Programa automático", "Mac mini (respaldo del pronóstico)", iso(g), None,
             "en reserva: GitHub lee la fuente directa", estado="➖")
    else:
        fila("Programa automático", "Mac mini (respaldo del pronóstico)", iso(g), 9,
             f"en uso (la directa no contesta) · despierta 07:20 15:20 23:20 · log ~/Library/Logs/costanero_pronostico.log")
except Exception as e:
    fila("Programa automático", "Mac mini (pronóstico, olas, avisos)", nota=f"sin datos: {e}")
try:
    b = json.loads(bajar(SITIO + "datos/boyas.json"))
    fila("Boyas", "UNEN (posiciones)", dia_ar(b["archivo_modificado"], "%Y-%m-%d"), 24 * 60,
         f"descargado {b.get('descargado')}; UNEN cambia pocas veces al año")
except Exception as e:
    fila("Boyas", "UNEN", nota=f"error: {e}")

try:
    b = json.loads(bajar(SITIO + "datos/boyas_uy.json"))
    fila("Boyas", "SOHMA estado (Uruguay, semanal)", iso(b["revisado"]), 10 * 24,
         f"avisos al {b['estado_al']}; {sum('est' in x for x in b['boyas'])} con novedad")
except Exception as e:
    fila("Boyas", "SOHMA estado (Uruguay)", nota=f"error: {e}")

# 5) Corridas del Action (¿GitHub lo está corriendo?)
try:
    if VIGILAR:
        raise RuntimeError("se omite en modo vigilar")
    r = subprocess.run(["gh", "run", "list", "-R", "ficciontvpatagonia-tech/costanero", "-w", "actualizar.yml", "-L", "6",
                        "--json", "createdAt,conclusion,status"], capture_output=True, text=True, timeout=30)
    runs = json.loads(r.stdout or "[]")
    for x in runs[:3]:
        dt = iso(x["createdAt"].replace("Z", "+00:00"))
        fila("Programa automático", f"corrida GitHub: {x['status']}/{x.get('conclusion') or '…'}", dt,
             estado="✅" if x.get("conclusion") in ("success", None, "") else "⚠️")
except Exception as e:
    fila("Programa automático", "gh run list", nota=f"no disponible: {e}")

# 6) Suscriptos (pedido de Marto 18/12/2026): total y altas de los últimos 7 días. Solo números, sin nombres.
#    Usa la clave secreta de _privado/ (solo en la Mac, nunca en el repo) → en el Action no existe y se saltea.
SECRETO = pathlib.Path(__file__).resolve().parent.parent / "_privado" / "supabase_secret.txt"
if not VIGILAR and SECRETO.exists():
    try:
        k = SECRETO.read_text().strip()
        req = urllib.request.Request("https://kaehfvumgpfwpljbxawd.supabase.co/rest/v1/uso?select=creado",
                                     headers={"apikey": k, "Authorization": "Bearer " + k})
        altas = [iso(u["creado"]) for u in json.load(urllib.request.urlopen(req, timeout=30)) if u.get("creado")]
        nuevos = sorted(a for a in altas if AHORA - a <= datetime.timedelta(days=7))
        fila("Usuarios", f"Suscriptos: {len(altas)} · nuevos en 7 días: {len(nuevos)}",
             max(altas) if altas else None, None,
             ("altas: " + ", ".join(a.astimezone(AR).strftime("%d/%m") for a in nuevos)) if nuevos else "sin altas en la semana",
             estado="👥")
    except Exception as e:
        fila("Usuarios", "Suscriptos", nota=f"no se pudo leer: {e}", estado="➖")



def vigilar():
    """Problemas = filas ⚠️/❌ (salvo las del propio Action). Para no avisar por un tropiezo, solo se avisa si el mismo
    problema se repite en 2 chequeos seguidos (estado en datos/vigilancia.json). Un issue abierto por vez; se cierra solo."""
    probs = sorted(f"{e} {a} · {f} · {c} {n}".strip() for e, a, f, c, n in filas
                   if e in ("⚠️", "❌") and not f.startswith("corrida GitHub") and not f.startswith("gh run"))
    # la clave sin la altura ("San Fernando: 1.4 m" → "San Fernando"): si no, cada lectura nueva parecía otro problema
    claves = sorted({re.sub(r":\s*-?[\d.]+ m\b", "", p.split(" · ")[0] + " · " + p.split(" · ")[1]) for p in probs})
    est_f = pathlib.Path(__file__).resolve().parent.parent / "datos" / "vigilancia.json"
    antes = json.loads(est_f.read_text()) if est_f.exists() else {"claves": []}
    persistentes = sorted(set(claves) & set(antes.get("claves", [])))
    # ¿GitHub dejó de correr el programa? Se nota al volver: hueco desde el chequeo anterior (de día cada 20 min).
    if antes.get("revisado"):
        hueco = edad(iso(antes["revisado"]))
        if hueco > 1.5 and 8 <= AHORA.hour < 20:
            p = f"⚠️ Programa automático · estuvo parado {hueco:.1f} h (último chequeo {iso(antes['revisado']):%d/%m %H:%M})"
            probs.append(p); persistentes.append(p)
    est_f.write_text(json.dumps({"revisado": AHORA.isoformat(timespec="minutes"), "claves": claves}, ensure_ascii=False, indent=1))
    titulo = "⚠️ MS_Costanero: una fuente de datos dejó de andar"
    gh = lambda *a: subprocess.run(["gh", *a], capture_output=True, text=True, timeout=60)
    abiertos = json.loads(gh("issue", "list", "--state", "open", "--search", "in:title MS_Costanero fuente", "--json", "number,body").stdout or "[]")
    if persistentes:
        cuerpo = ("Detectado automáticamente (se repitió en 2 chequeos seguidos):\n\n" + "\n".join(f"- {p}" for p in probs)
                  + f"\n\nRevisado {AHORA:%d/%m %H:%M}. Se cierra solo cuando vuelva a andar.")
        if not abiertos:
            print(gh("issue", "create", "--title", titulo, "--body", cuerpo).stdout)
        elif any(k not in (abiertos[0].get("body") or "") for k in persistentes):  # comentar solo si apareció un problema nuevo
            gh("issue", "edit", str(abiertos[0]["number"]), "--body", cuerpo)
            gh("issue", "comment", str(abiertos[0]["number"]), "--body", "Cambió el problema:\n\n" + "\n".join(f"- {p}" for p in probs))
    elif abiertos and not claves:
        gh("issue", "close", str(abiertos[0]["number"]), "--comment", f"✅ Todo volvió a andar ({AHORA:%d/%m %H:%M}).")
    print("vigilancia:", "OK" if not claves else probs)


if VIGILAR:
    vigilar()
    sys.exit(0)

print(f"\nDiagnóstico MS_Costanero · {AHORA:%d/%m/%Y %H:%M} ({'de día' if de_dia else 'de noche'})\n")
for est, area, fuente, cuando, nota in filas:
    print(f"{est}  {area:<20} {fuente:<48} {cuando:<26} {nota}")
print("\n✅ al día · ⚠️ vieja · ❌ no responde · ➖ la fuente no publica medición")
