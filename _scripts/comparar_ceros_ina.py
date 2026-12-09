import json,urllib.request,statistics,sys
from datetime import datetime,timedelta,timezone
def serie(i):
    u=f"https://alerta.ina.gob.ar/a5/obs/puntual/series/{i}/observaciones?timestart=2026-11-09T00:00:00Z&timeend=2026-12-10T00:00:00Z&format=json"
    l=json.load(urllib.request.urlopen(u,timeout=90))
    return {datetime.fromisoformat(x['timestart'].replace('Z','+00:00')).replace(second=0):x['valor'] for x in l if x['valor'] is not None}
ref={'SF':serie(52),'BA':serie(85)}
def near(d,t):
    for m in (0,1,-1,2,-2,5,-5):
        v=d.get(t+timedelta(minutes=m))
        if v is not None: return v
for nom,i,r in [('Tigre',49,'SF'),('San Isidro',53,'SF'),('Olivos',54,'BA'),('Carapachay',3279,'SF'),('Canal Seoane',149,'SF'),('Quilmes',44198,'BA'),('Dique Lujan',50,'SF'),('Chana Mini',51,'SF'),('Escobar',42,'SF'),('Carabelas',26206,'SF'),('INTA Delta',31866,'SF')]:
    try: s=serie(i)
    except Exception as e: print(nom,'error',e); continue
    difs=[v-near(ref[r],t) for t,v in s.items() if near(ref[r],t) is not None]
    if len(difs)>3: print(f"{nom:12s} vs {r}: n={len(difs):4d} media={statistics.mean(difs):+.2f} desvío={statistics.pstdev(difs):.2f} min={min(difs):+.2f} max={max(difs):+.2f}")
    else: print(nom,'pocos datos',len(difs))
