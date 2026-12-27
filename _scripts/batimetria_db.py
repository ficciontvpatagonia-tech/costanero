#!/usr/bin/env python3
"""Base de datos de batimetrías del Río de la Plata interior (local, NO se publica).

Arma batimetria/batimetria.sqlite desde cero cada vez (idempotente) con:
  · fuentes      catálogo: organismo, fecha, cero (datum), diferencia al cero H-118, uso (dato / solo comparar), estado
  · puntos       sondajes de todas las fuentes, con la profundidad al cero de su fuente Y convertida al cero H-118
  · zonas        tramos con profundidad publicada (corredor Costanero UNEN, canales UNEN), anillo GeoJSON
  · ecosonda     mediciones crudas de Marto (lectura, hora UTC, altura del río usada, referencia de la sonda)
  · comparacion  cada medición de ecosonda contra la grilla H-118 y el sondaje SHN más cercano
y exporta batimetria/puntos.csv, batimetria/comparacion.csv y batimetria/CATALOGO.md.

Para agregar una fuente nueva: sumarla a FUENTES (estado 'cargada') y su lector en cargar_puntos().
Mediciones de ecosonda: las anotadas en la app entran solas desde batimetria/ecosonda.json; las sueltas se suman a ECOSONDA.
Uso: .venv/bin/python _scripts/batimetria_db.py
"""
import base64, csv, datetime as dt, json, math, pathlib, sqlite3

R = pathlib.Path(__file__).resolve().parent.parent
OUT = R / "batimetria"; OUT.mkdir(exist_ok=True)
DB = OUT / "batimetria.sqlite"
DIF_PRS = 0.12  # m: alturas SHN desde 1/1/2026 (PRS unificado) − 0,12 = altura sobre el cero de la H-118 (2016)

# ---------- Catálogo ----------
# dif_h118: lo que hay que SUMAR a una profundidad al cero de la fuente para llevarla al cero H-118 (null = desconocido)
FUENTES = [
    dict(id="shn_h118", nombre="Carta SHN H-118 · Río de la Plata superior", organismo="SHN (Argentina)", tipo="carta",
         fecha="2016-04-28", cero="Cero de la carta H-118 (LAT; nivel medio 0,79 m SF/BA/LP)", dif_h118=0.0, escala="1:100.000",
         uso="dato", estado="cargada", archivo="docs/datos/sondajes.json (shn) · docs/datos/profundidad*.json",
         notas="Sondajes leídos automáticamente del RNC (control 97,7 % en la parte este). Base de la app. Boca del Luján vieja (0,1–0,8 m)."),
    dict(id="sohma_52", nombre="Carta SOHMA 52 · Colonia", organismo="SOHMA (Uruguay)", tipo="carta",
         fecha="2019", cero="Plano de reducción de Colonia", dif_h118=None, escala="",
         uso="dato", estado="cargada", archivo="docs/datos/sondajes.json (sohma) · docs/datos/profundidad_colonia.json",
         notas="Cero distinto al de la H-118; la app la usa con la altura de Colonia. Diferencia al cero H-118 sin determinar."),
    dict(id="unen", nombre="UNEN · balizamiento y determinantes", organismo="UNEN (Unión de Entidades Náuticas)", tipo="canal_publicado",
         fecha="2026", cero="Cero SHN 2026 (PRS unificado) — corregido en enero 2026 según A. Kalfayan", dif_h118=DIF_PRS, escala="",
         uso="dato", estado="cargada", archivo="docs/datos/boyas.json (unen.org.ar/data.js)",
         notas="Costanero Km 24→19,3: determinante 1,20 m (CVPB oct-2026). Manda sobre la carta."),
    dict(id="rivademar_2020", nombre="Aguaje Rivademar · relevamiento", organismo="Barcos Magazine / A. Kalfayan", tipo="relevamiento",
         fecha="2020-10", cero="Cero nuevo SHN 2026 (convención UNEN/Marto, 29/11/2026)", dif_h118=DIF_PRS, escala="",
         uso="dato", estado="cargada", archivo="app.js armarCanales()", notas="Km 23 → Rivademar 1-2-3 → viga San Antonio: 1 m. UNEN hizo batimetría nueva (novedad 12/9/2025), resultado no publicado: pedirlo."),
    dict(id="cvpb", nombre="CVPB · derroteros y estado de canales", organismo="Club de Veleros Barlovento", tipo="canal_publicado",
         fecha="2026-11", cero="", dif_h118=None, escala="", uso="dato", estado="cargada", archivo="",
         notas="Río Luján >3 m (nov-2026). Alternativa Sur a Colonia v2.17."),
    dict(id="ecosonda_ms", nombre="Ecosonda del velero de Marto", organismo="Martín Subirá", tipo="ecosonda",
         fecha="2026-11-29", cero="Superficie del agua en el momento (se convierte con la altura SHN medida)", dif_h118=None, escala="",
         uso="dato", estado="cargada", archivo="tabla ecosonda",
         notas="Prueba 29/11: 3 waypoints. Falta confirmar si mide desde la superficie o desde el transductor."),
    # --- por conseguir ---
    dict(id="shn_ed2026", nombre="Ediciones SHN posteriores a 2016 (H-118, H-116, H-117, H-155, H-157)", organismo="SHN", tipo="carta",
         fecha="", cero="PRS unificado 2026", dif_h118=None, escala="", uso="dato", estado="por_conseguir", archivo="",
         notas="Buscar si hay reedición con el cero nuevo. Si se carga, NO aplicar DIF_PRS a esa zona."),
    dict(id="ina", nombre="INA · relevamientos del frente del Delta y boca del Luján", organismo="Instituto Nacional del Agua", tipo="relevamiento",
         fecha="", cero="", dif_h118=None, escala="", uso="dato", estado="por_conseguir", archivo="", notas="La zona que más cambia."),
    dict(id="carp_freplata", nombre="CARP / FREPLATA · batimetría del Río de la Plata", organismo="Comisión Administradora del Río de la Plata", tipo="relevamiento",
         fecha="", cero="", dif_h118=None, escala="", uso="dato", estado="por_conseguir", archivo="", notas="Cobertura amplia, resolución gruesa."),
    dict(id="dragado", nombre="Relevamientos de canales dragados (Mitre, Acceso, Emilio Mitre)", organismo="Vía navegable / dragado", tipo="relevamiento",
         fecha="", cero="", dif_h118=None, escala="", uso="dato", estado="por_conseguir", archivo="", notas="Precisos pero solo en los canales."),
    dict(id="unen_extra", nombre="UNEN · relevamientos fuera de los canales", organismo="UNEN", tipo="relevamiento",
         fecha="", cero="", dif_h118=None, escala="", uso="dato", estado="por_conseguir", archivo="", notas="Preguntarle a A. Kalfayan."),
    dict(id="shn_2022_costanero", nombre="SHN · batimetría ex Canal Costanero (sep-2022)", organismo="SHN", tipo="relevamiento",
         fecha="2022-09", cero="", dif_h118=None, escala="", uso="dato", estado="por_conseguir", archivo="",
         notas="CONFIRMADO en informe nacional AR ante la OHI (CHAtSO17, 2023), campaña 2211_CBT_V4. La fuente más valiosa: pedírsela al SHN."),
    dict(id="shn_h118_2020", nombre="SHN H-118 10ª edición (2020)", organismo="SHN", tipo="carta",
         fecha="2020", cero="Cero de la carta (pre-PRS 2026)", dif_h118=None, escala="1:100.000", uso="dato", estado="por_conseguir", archivo="",
         notas="Listada en informe OHI 2021. Solo papel / ENC (IC-ENC, o-charts cifradas para OpenCPN); el RNC gratis archivado (2022) sigue siendo la ed. 2016."),
    dict(id="unen_rivademar_2025", nombre="UNEN · batimetría Aguaje Rivademar (2025)", organismo="UNEN", tipo="relevamiento",
         fecha="2025-09", cero="Cero nuevo SHN 2026", dif_h118=DIF_PRS, escala="", uso="dato", estado="por_conseguir", archivo="",
         notas="Novedad UNEN 12/9/2025: se realizó; resultado no publicado. Pedir a A. Kalfayan."),
    dict(id="ina_delta", nombre="INA Proyecto DELTA · base topobatimétrica (2017)", organismo="INA", tipo="relevamiento",
         fecha="2005–2016", cero="", dif_h118=None, escala="", uso="dato", estado="por_conseguir", archivo="",
         notas="XYZ canal Martín García 2015-16 (CARP/Servimagnus: San Juan, Farallón, Canal del Este) + SHN 2005 frente del Delta al O de 58°45'. A pedido (INA-DELTA Info 01). Fuera del Costanero."),
    dict(id="dcdb_csb", nombre="IHO DCDB · batimetría colaborativa (CSB)", organismo="IHO / NOAA NCEI", tipo="relevamiento",
         fecha="", cero="Sin reducir (crudo)", dif_h118=None, escala="", uso="dato", estado="por_conseguir", archivo="",
         notas="CC0, CSV/GeoJSON desde el IHO DCDB Viewer. Cobertura en el RdlP sin confirmar (2020: 5 relevamientos AR)."),
    dict(id="freplata_isobatas", nombre="FREPLATA · isobatas (2003)", organismo="DINACEA (Uruguay)", tipo="relevamiento",
         fecha="2003", cero="", dif_h118=None, escala="regional", uso="solo_comparar", estado="por_conseguir", archivo="",
         notas="Uso libre citando DINACEA; polígonos, demasiado gruesos para el Costanero."),
    dict(id="navionics_cmap", nombre="Navionics / C-MAP (B&G) · capturas de Marto", organismo="Comercial", tipo="referencia",
         fecha="", cero="", dif_h118=None, escala="", uso="solo_comparar", estado="cargada", archivo="capturas",
         notas="Solo para comparar y chequear, nunca copiar datos (licencia). Excepción ya hecha: borde de 2 bancos del Luján."),
]

# ---------- Mediciones de ecosonda ----------
# lectura = lo que marcó la sonda; hora_utc (aprox si 'hora_aprox'); altura_shn = altura SHN medida a esa hora (cero 2026)
ECOSONDA = [
    dict(wp="WP 2.6", lat=-(34 + 28.684 / 60), lon=-(58 + 27.213 / 60), lectura=2.6),
    dict(wp="WP 2.4", lat=-(34 + 28.591 / 60), lon=-(58 + 26.921 / 60), lectura=2.4),
    dict(wp="WP 2.2", lat=-(34 + 28.543 / 60), lon=-(58 + 26.776 / 60), lectura=2.2),
]
for e in ECOSONDA:  # prueba del 29/11/2026: hora aproximada ~15:00 AR; SFER medido 0,88 (14:45) → 0,79 (15:45)
    e.update(hora_utc="2026-11-29T18:00:00Z", hora_aprox=1, mareografo="SFER", altura_shn=0.8575,
             referencia_sonda="desde la superficie (Marto 27/12/2026)", offset_m=0.0, sesion="test 29/11/2026")

# Sondas anotadas en la app (sondas_ecosonda.py → batimetria/ecosonda.json); rio_h118 ya tiene descontados los 0,12 m
_eco = OUT / "ecosonda.json"
if _eco.exists():
    for w in json.loads(_eco.read_text())["sondas"]:
        ECOSONDA.append(dict(wp=w["n"], lat=w["lat"], lon=w["lon"], lectura=w["lectura"], hora_aprox=0, mareografo="SFER+BSAS",
            hora_utc=dt.datetime.fromtimestamp(w["t"] / 1000, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            altura_shn=round(w["rio_h118"] + DIF_PRS, 3), offset_m=w["corr_sonda"],
            referencia_sonda="desde la superficie (Marto 27/12/2026)", sesion="app " + w["hora"][:10]))

# ---------- Utilidades ----------
def grilla(path):
    d = json.loads(path.read_text()); q = base64.b64decode(d["b64"])
    d["q"] = [b - 256 if b > 127 else b for b in q]; return d

def prof_grilla(d, lat, lon):  # misma bilineal que profEn() en app.js
    if not (d["w"] <= lon <= d["e"] and d["s"] <= lat <= d["n"]): return None
    fx = (lon - d["w"]) / (d["e"] - d["w"]) * d["cols"] - .5; fy = (d["n"] - lat) / (d["n"] - d["s"]) * d["rows"] - .5
    x0, y0 = math.floor(fx), math.floor(fy)
    if x0 < 0 or y0 < 0 or x0 + 1 >= d["cols"] or y0 + 1 >= d["rows"]: return None
    tx, ty = fx - x0, fy - y0; c = d["cols"]
    v = [d["q"][y0 * c + x0], d["q"][y0 * c + x0 + 1], d["q"][(y0 + 1) * c + x0], d["q"][(y0 + 1) * c + x0 + 1]]
    w = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty]
    s = sum(a * b for a, b in zip(v, w) if a != -128); p = sum(b for a, b in zip(v, w) if a != -128)
    return round(s / p / 10, 2) if p >= .5 else None

def dist_m(la1, lo1, la2, lo2):
    return math.hypot((la1 - la2) * 111120, (lo1 - lo2) * 111120 * math.cos(math.radians(la1)))

def pasillo(eje, m):  # igual que pasillo() en app.js: eje [[lat, lon]] → anillo [[lon, lat]] de ±m metros
    izq, der = [], []
    for i, p in enumerate(eje):
        a, b = eje[max(i - 1, 0)], eje[min(i + 1, len(eje) - 1)]
        kx, ky = 111320 * math.cos(math.radians(p[0])), 110540
        dx, dy = (b[1] - a[1]) * kx, (b[0] - a[0]) * ky; L = math.hypot(dx, dy) or 1; dx, dy = dx / L, dy / L
        izq.append([p[1] - dy * m / kx, p[0] + dx * m / ky]); der.append([p[1] + dy * m / kx, p[0] - dx * m / ky])
    return izq + der[::-1]

# ---------- Armar ----------
DB.unlink(missing_ok=True)
con = sqlite3.connect(DB); cur = con.cursor()
cur.executescript("""
CREATE TABLE fuentes (id TEXT PRIMARY KEY, nombre TEXT, organismo TEXT, tipo TEXT, fecha TEXT, cero TEXT,
  dif_h118 REAL, escala TEXT, uso TEXT, estado TEXT, archivo TEXT, notas TEXT);
CREATE TABLE puntos (id INTEGER PRIMARY KEY, fuente TEXT REFERENCES fuentes(id), lat REAL, lon REAL,
  prof_fuente_m REAL, prof_h118_m REAL, fecha TEXT, metodo TEXT, confianza INTEGER, notas TEXT);
CREATE INDEX puntos_pos ON puntos(lat, lon);
CREATE TABLE zonas (id INTEGER PRIMARY KEY, fuente TEXT REFERENCES fuentes(id), nombre TEXT, prof_min_m REAL,
  prof_min_h118_m REAL, anillo_geojson TEXT, notas TEXT);
CREATE TABLE ecosonda (id INTEGER PRIMARY KEY, sesion TEXT, wp TEXT, lat REAL, lon REAL, lectura_m REAL,
  referencia_sonda TEXT, offset_m REAL, hora_utc TEXT, hora_aprox INTEGER, mareografo TEXT, altura_shn_m REAL,
  altura_h118_m REAL, prof_h118_m REAL);
CREATE TABLE comparacion (ecosonda_id INTEGER REFERENCES ecosonda(id), wp TEXT, prof_h118_ecosonda REAL,
  prof_h118_grilla REAL, dif_m REAL, sondaje_shn_mas_cerca REAL, dist_sondaje_m INTEGER, agua_esperada_m REAL, lectura_m REAL);
""")
for f in FUENTES:
    cur.execute("INSERT INTO fuentes VALUES (:id,:nombre,:organismo,:tipo,:fecha,:cero,:dif_h118,:escala,:uso,:estado,:archivo,:notas)", f)

S = json.loads((R / "docs/datos/sondajes.json").read_text())
for la, lo, z in S["shn"]:
    cur.execute("INSERT INTO puntos (fuente,lat,lon,prof_fuente_m,prof_h118_m,fecha,metodo,confianza,notas) VALUES (?,?,?,?,?,?,?,?,?)",
                ("shn_h118", la, lo, z, z, "2016", "sondaje de carta (lectura automática)", 3, None))
for la, lo, z in S["sohma"]:
    cur.execute("INSERT INTO puntos (fuente,lat,lon,prof_fuente_m,prof_h118_m,fecha,metodo,confianza,notas) VALUES (?,?,?,?,?,?,?,?,?)",
                ("sohma_52", la, lo, z, None, "2019", "sondaje de carta (lectura automática)", 3, "cero de Colonia"))

# Zonas UNEN (mismas definiciones que la app)
B = {b["name"]: [b["lat"], b["lon"]] for b in json.loads((R / "docs/datos/boyas.json").read_text())["boyas"]}
medio = lambda a, b: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] if a and b else None
rojas = [B.get(n) for n in ['KM 24 (Roja)', 'KM 23', 'KM 22 ROJA', 'KM 21 ROJO', 'KM 20.2 ROJA', 'KM 19.3 EX C1']]
verdes = [B.get(n) for n in ['KM 24 (Verde)', 'KM 23 VERDE', 'KM 22 VERDE', 'KM 21 VERDE', 'KM 20.2 VERDE EX C2', 'KM 19.3 EX C1']]
zonas = []
if all(rojas) and all(verdes):
    zonas.append(("unen", "Corredor Canal Costanero (Km 24 → 19,3)", 1.20, [[p[1], p[0]] for p in rojas + verdes[::-1]], "Determinante CVPB oct-2026, cero 2026"))
eje_lujan = [B.get('KM 23'), medio(B.get('KM 24 (Roja)'), B.get('KM 24 (Verde)')), medio(B.get('Puerto San Isidro (Roja)'), B.get('Puerto San Isidro (Verde)')), B.get('Las Heras')]
if all(eje_lujan): zonas.append(("unen", "Boca del Río Luján (Km 23 → Las Heras, ±90 m)", 1.20, pasillo(eje_lujan, 90), "Sigue al ex Canal Costanero"))
eje_riv = [B.get(n) for n in ['KM 23', 'RIVADEMAR 1', 'RIVADEMAR 2', 'RIVADEMAR 3', 'RIVADEMAR VIGA SAN ANTONIO']]
if all(eje_riv): zonas.append(("rivademar_2020", "Aguaje Rivademar (±60 m)", 1.0, pasillo(eje_riv, 60), "Relevamiento oct-2020"))
for fu, n, pm, anillo, nota in zonas:
    dif = next(f["dif_h118"] for f in FUENTES if f["id"] == fu)
    cur.execute("INSERT INTO zonas (fuente,nombre,prof_min_m,prof_min_h118_m,anillo_geojson,notas) VALUES (?,?,?,?,?,?)",
                (fu, n, pm, round(pm + dif, 2), json.dumps({"type": "Polygon", "coordinates": [anillo + [anillo[0]]]}), nota))

# Ecosonda → cero H-118 y comparación
G = grilla(R / "docs/datos/profundidad.json")
for e in ECOSONDA:
    alt_h118 = round(e["altura_shn"] - DIF_PRS, 3)
    p_h118 = round(e["lectura"] + e["offset_m"] - alt_h118, 2)
    cur.execute("""INSERT INTO ecosonda (sesion,wp,lat,lon,lectura_m,referencia_sonda,offset_m,hora_utc,hora_aprox,mareografo,
      altura_shn_m,altura_h118_m,prof_h118_m) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (e["sesion"], e["wp"], e["lat"], e["lon"], e["lectura"], e["referencia_sonda"], e["offset_m"], e["hora_utc"],
                 e["hora_aprox"], e["mareografo"], e["altura_shn"], alt_h118, p_h118))
    eid = cur.lastrowid
    cur.execute("INSERT INTO puntos (fuente,lat,lon,prof_fuente_m,prof_h118_m,fecha,metodo,confianza,notas) VALUES (?,?,?,?,?,?,?,?,?)",
                ("ecosonda_ms", e["lat"], e["lon"], e["lectura"], p_h118, e["hora_utc"], "ecosonda + altura SHN medida", 2,
                 f"{e['wp']} · {e['referencia_sonda']}" + (" · hora aproximada" if e["hora_aprox"] else "")))
    g = prof_grilla(G, e["lat"], e["lon"])
    near = min(S["shn"], key=lambda s: dist_m(e["lat"], e["lon"], s[0], s[1]))
    cur.execute("INSERT INTO comparacion VALUES (?,?,?,?,?,?,?,?,?)",
                (eid, e["wp"], p_h118, g, None if g is None else round(p_h118 - g, 2), near[2],
                 round(dist_m(e["lat"], e["lon"], near[0], near[1])), None if g is None else round(g + alt_h118, 2), e["lectura"]))
con.commit()

# ---------- Exportar ----------
def a_csv(sql, nombre):
    rows = cur.execute(sql); cols = [c[0] for c in rows.description]
    with open(OUT / nombre, "w", newline="") as fh: w = csv.writer(fh); w.writerow(cols); w.writerows(rows)
a_csv("SELECT * FROM puntos", "puntos.csv")
a_csv("SELECT * FROM comparacion", "comparacion.csv")

n = dict(cur.execute("SELECT fuente, COUNT(*) FROM puntos GROUP BY fuente").fetchall())
md = ["# Base de batimetrías · Río de la Plata interior", "",
      "Generado por `_scripts/batimetria_db.py` (no editar a mano). Base: `batimetria.sqlite`. Todo se compara al **cero de la carta H-118 (2016)**.",
      "", "## Fuentes", "", "| Estado | Fuente | Organismo | Fecha | Cero | Uso | Puntos |", "|---|---|---|---|---|---|---|"]
for f in FUENTES:
    md.append(f"| {'✅' if f['estado'] == 'cargada' else '🔎'} {f['estado']} | {f['nombre']} | {f['organismo']} | {f['fecha']} | {f['cero']} | {f['uso']} | {n.get(f['id'], '')} |")
md += ["", "## Zonas con profundidad publicada", "", "| Zona | Fuente | Mínima | Al cero H-118 |", "|---|---|---|---|"]
for z in cur.execute("SELECT nombre, fuente, prof_min_m, prof_min_h118_m FROM zonas"):
    md.append(f"| {z[0]} | {z[1]} | {z[2]:.2f} m | {z[3]:.2f} m |")
md += ["", "## Ecosonda vs carta H-118", "", "| WP | Lectura | Al cero H-118 | Grilla H-118 | Diferencia | Sondaje SHN más cerca |", "|---|---|---|---|---|---|"]
for c in cur.execute("SELECT wp, lectura_m, prof_h118_ecosonda, prof_h118_grilla, dif_m, sondaje_shn_mas_cerca, dist_sondaje_m FROM comparacion"):
    md.append(f"| {c[0]} | {c[1]:.1f} m | {c[2]:.2f} m | {"—" if c[3] is None else f"{c[3]:.2f} m"} | {"—" if c[4] is None else f"{c[4]:+.2f} m"} | {c[5]:.1f} m a {c[6]} m |")
md += ["", "Notas: la ecosonda se pasa al cero H-118 con la altura SHN medida a esa hora − 0,12 m (PRS 2026). "
       "Si la sonda mide desde el transductor, sumar su profundidad (`offset_m`) y volver a correr."]
(OUT / "CATALOGO.md").write_text("\n".join(md) + "\n")
print(f"OK {DB.relative_to(R)}: {sum(n.values())} puntos, {len(zonas)} zonas, {len(ECOSONDA)} mediciones de ecosonda")
