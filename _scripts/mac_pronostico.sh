#!/bin/zsh
# MS_Costanero · tarea de la Mac mini (18/12/2026)
# El sitio de mareas no contesta desde GitHub (sí desde Argentina). La Mac mini despierta 5 veces por día
# (07:20 15:20 23:20, después de cada emisión del pronóstico), lee pronóstico por viento, olas, avisos del Costanero, predicción y corrientes,
# los sube al repo y, si nadie la está usando, vuelve a dormir.
# Trabaja en un clon aparte (~/Library/Application Support/Costanero/repo) para no mezclar con la carpeta de trabajo.
# La lanza launchd: ~/Library/LaunchAgents/com.costanero.pronostico.plist, que corre una COPIA de este archivo en
# ~/Library/Application Support/Costanero/ (si se cambia acá, volver a copiarlo allá).
set -u
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
CLON="$HOME/Library/Application Support/Costanero/repo"
PY="$HOME/Library/Application Support/Costanero/venv/bin/python"   # fuera del Escritorio: launchd no tiene permiso ahí
HORAS=(07:20 15:20 23:20)  # justo después de cada emisión del pronóstico (07, 15 y 23 h); launchd corre además a las 06:30
                           # (despertar fijo de respaldo de pmset repeat) para rearmar la cadena si se cortó
echo "=== $(date '+%d/%m %H:%M:%S') ==="

caffeinate -i -w $$ &   # que no se duerma mientras trabaja

# 1) Próximo despertar (primero, así la cadena sigue aunque algo falle). Necesita la regla de sudoers de una vez.
prox=""
for d in 0 1; do
  for h in $HORAS; do
    t=$(date -v+${d}d -j -f "%H:%M" "$h" +%s 2>/dev/null)
    if [ $t -gt $(( $(date +%s) + 300 )) ]; then prox=$t; break 2; fi
  done
done
if [ -n "$prox" ]; then
  f=$(date -r $prox "+%m/%d/%y %H:%M:00")
  sudo -n /usr/bin/pmset schedule wake "$f" && echo "próximo despertar: $f" || echo "⚠️ no pude programar el despertar (falta la regla de sudoers)"
fi

# 2) Esperar la red (al despertar puede tardar unos segundos)
for i in {1..30}; do
  c=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 8 https://www.hidro.gob.ar/cap/CapRP.asp 2>&1); [ "$c" = 200 ] && break
  [ $i = 1 ] && echo "red/sitio todavía no: $c"; sleep 3
done

# 3) Leer y subir
[ -d "$CLON/.git" ] || git clone -q https://github.com/ficciontvpatagonia-tech/costanero.git "$CLON"
cd "$CLON" || exit 1
git config user.name "ficciontvpatagonia-tech"
git config user.email "270214905+ficciontvpatagonia-tech@users.noreply.github.com"
git fetch -q origin main && git reset -q --hard origin/main
"$PY" - <<'EOF'
import json, sys, datetime
sys.path.insert(0, "_scripts")
import tabla_mareas as t
AR = datetime.timezone(datetime.timedelta(hours=-3))
for n, f in (("predicción", t.prediccion), ("corrientes", t.corrientes)):
    try: print(n + ":", f())
    except Exception as e: print(n + ": no se pudo,", e)
try:
    # La Mac es RESPALDO: si en la última vuelta GitHub leyó la fuente directa (hace < 2 h), no hace falta nada.
    s = json.loads((t.R / "docs" / "datos" / "situacion.json").read_text(encoding="utf-8"))
    ok = s.get("radioavisos_ok")
    if s.get("radioavisos_origen") == "directo" and ok and \
            datetime.datetime.now(AR) - datetime.datetime.fromisoformat(ok) < datetime.timedelta(hours=2):
        raise SystemExit("pronóstico/olas: la fuente directa anda desde GitHub; la Mac queda en reserva")
    import rss_shn, time
    mac = t.R / "datos" / "pronostico_mac.json"
    previo = json.loads(mac.read_text(encoding="utf-8")).get("radioavisos") if mac.exists() else None
    for intento in range(3):  # si el sitio todavía no publicó el pronóstico nuevo, reintenta a los 10 y 20 min
        r = t.radioavisos(previo)
        if not rss_shn.vencido(r, datetime.datetime.now(AR)): break
        print("pronóstico todavía sin renovar; reintento en 10 min"); previo = r; time.sleep(600)
    (t.R / "datos" / "pronostico_mac.json").write_text(json.dumps(
        {"generado": datetime.datetime.now(AR).isoformat(timespec="minutes"), "radioavisos": r},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("pronóstico/olas:", r.get("pronostico_valido"), "· olas", [o["fecha"] for o in r.get("olas_costanero_km17", [])])
except Exception as e:
    print("pronóstico/olas: no se pudo,", e)
EOF
git add datos/pronostico_mac.json docs/datos/prediccion.json docs/datos/corrientes.json
if ! git diff --cached --quiet; then
  git commit -q -m "Pronóstico y olas desde la Mac mini $(date '+%d/%m %H:%M')"
  for i in 1 2 3; do git push -q origin HEAD:main && { echo "subido"; break; }; git pull -q --rebase origin main; done
fi

# 4) Volver a dormir solo si nadie la usa: 10 min sin teclado/mouse y sin otro programa que la mantenga despierta
#    (encodes, sesiones de Claude, etc. usan caffeinate o similares)
idle=$(( $(ioreg -c IOHIDSystem | awk '/HIDIdleTime/ {print $NF; exit}') / 1000000000 ))
otros=$(pmset -g assertions | grep -E "PreventUserIdleSystemSleep|PreventSystemSleep" | grep -E "^ +pid" | grep -v "powerd" | grep -v "pid $!(" | wc -l | tr -d ' ')
kill $! 2>/dev/null
if [ $idle -ge 600 ] && [ "$otros" -eq 0 ]; then
  echo "a dormir (sin uso hace $((idle/60)) min)"; sleep 5; pmset sleepnow
else
  echo "queda despierta (sin uso hace $((idle/60)) min; otros programas activos: $otros)"
fi
