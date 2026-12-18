"""Tests de rss_shn.py con copias guardadas de los RSS (18/12/2026): no usan la red.
Correr:  python3 _scripts/test_rss_shn.py
Si el SHN cambia el formato, guardar una copia nueva en _scripts/fixtures/ y agregar el caso acá."""
import datetime, pathlib, sys, unittest
from unittest import mock

AQUI = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import rss_shn as r

FX = AQUI / "fixtures"
PM = (FX / "PMrss_2026-12-18.xml").read_text(encoding="utf-8")
PO = (FX / "POrss_2026-12-18.xml").read_text(encoding="utf-8")
CAP_NO = (FX / "CapRP_sin_alerta_2026-12-18.xml").read_text(encoding="utf-8")
# Alerta inventada según el estándar CAP 1.2 (todavía no se vio una real del SHN)
CAP_SI = """<?xml version="1.0" encoding="UTF-8"?><cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">
<cap:msgType>Alert</cap:msgType><cap:info><cap:event>Bajante</cap:event><cap:severity>Moderate</cap:severity>
<cap:headline>ALERTA DE BAJANTE</cap:headline><cap:description>Se esperan alturas de 0,30 m por debajo del cero.</cap:description>
<cap:onset>2026-12-20T03:00:00-03:00</cap:onset><cap:expires>2026-12-20T15:00:00-03:00</cap:expires></cap:info></cap:alert>"""
AR = r.AR


class Lectores(unittest.TestCase):
    def test_pronostico(self):
        p = r.leer_pronostico(PM)
        self.assertEqual(p["pronostico_valido"], "Válido desde el 18/12/2026 07:00hs hasta el 18/12/2026 19:00hs")
        self.assertEqual(p["pronostico_interior"], "VEINTE CENTÍMETROS SOBRE LOS VALORES INDICADOS EN LAS TABLAS DE MAREA")
        self.assertEqual(sorted(p["pleamar_bajamar"]), ["Buenos Aires", "La Plata", "San Fernando"])
        self.assertEqual(p["pleamar_bajamar"]["San Fernando"][1],
                         {"estado": "pleamar", "fecha": "18/12/2026", "hora": "14:30", "altura": 1.7})
        self.assertEqual(p["perspectiva"]["fecha"], "19 DE DICIEMBRE DE 2026")
        self.assertTrue(p["perspectiva"]["texto"].startswith("DIEZ CENTIMETROS"))

    def test_olas(self):
        o = r.leer_olas(PO)
        self.assertEqual([d["fecha"] for d in o["olas_rdp"]], ["18-12-26", "19-12-26"])
        self.assertEqual(len(o["olas_rdp"][0]["zonas"]), 10)
        self.assertEqual(o["olas_costanero_km17"][1]["manana"], {"alt": 1.3, "per": 6, "dir": "E"})
        self.assertEqual(o["actualizado_shn"], "17/12/2026")

    def test_alertas(self):
        self.assertEqual(r.leer_alertas(CAP_NO), [])
        a = r.leer_alertas(CAP_SI)
        self.assertEqual(len(a), 1)
        self.assertEqual(a[0]["evento"], "Bajante")
        self.assertEqual(a[0]["hasta"], "2026-12-20T15:00:00-03:00")

    def test_formato_roto_avisa(self):
        with self.assertRaises(Exception):
            r.leer_pronostico(PM.replace("VALIDO DESDE", "VIGENTE"))
        with self.assertRaises(Exception):
            r.leer_olas("<rss><channel><item><description>nada</description></item></channel></rss>")


class Economia(unittest.TestCase):
    def t(self, s):
        return datetime.datetime.fromisoformat(s).replace(tzinfo=AR)

    def test_ultima_emision(self):
        self.assertEqual(r.ultima_emision(self.t("2026-12-18T13:00")), self.t("2026-12-18T07:10"))
        self.assertEqual(r.ultima_emision(self.t("2026-12-18T07:05")), self.t("2026-12-17T23:10"))
        self.assertEqual(r.ultima_emision(self.t("2026-12-19T01:00")), self.t("2026-12-18T23:10"))

    def test_vencido(self):
        p = r.leer_pronostico(PM)
        self.assertFalse(r.vencido(p, self.t("2026-12-18T18:59")))
        self.assertTrue(r.vencido(p, self.t("2026-12-18T19:01")))

    def _correr(self, previo, ahora):
        pedidos = []
        def falso(ruta, *a, **k):
            pedidos.append(ruta)
            return {"RSS/PMrss.asp": PM, "RSS/POrss.asp": PO, "cap/CapRP.asp": CAP_NO}[ruta]
        with mock.patch.object(r, "bajar", falso):
            res = r.pronostico_y_olas(previo, self.t(ahora))
        return res, pedidos

    def test_primera_vez_baja_todo(self):
        res, ped = self._correr(None, "2026-12-18T13:00")
        self.assertEqual(ped, ["RSS/PMrss.asp", "RSS/POrss.asp", "cap/CapRP.asp"])

    def test_misma_emision_solo_alertas(self):
        res, _ = self._correr(None, "2026-12-18T13:00")
        _, ped = self._correr(res, "2026-12-18T13:20")
        self.assertEqual(ped, ["cap/CapRP.asp"])

    def test_emision_nueva_baja_pronostico(self):
        res, _ = self._correr(None, "2026-12-18T13:00")
        _, ped = self._correr(res, "2026-12-18T15:20")
        self.assertIn("RSS/PMrss.asp", ped)

    def test_olas_cada_6_horas(self):
        res, _ = self._correr(None, "2026-12-18T13:00")
        _, ped = self._correr(res, "2026-12-18T18:00")
        self.assertNotIn("RSS/POrss.asp", ped)
        _, ped = self._correr(res, "2026-12-18T19:00")
        self.assertIn("RSS/POrss.asp", ped)

    def test_falla_conserva_lo_anterior(self):
        res, _ = self._correr(None, "2026-12-18T13:00")
        def cae(ruta, *a, **k): raise RuntimeError("sin red")
        with mock.patch.object(r, "bajar", cae):
            res2 = r.pronostico_y_olas(res, self.t("2026-12-18T13:20"))
        self.assertEqual(res2["olas_rdp"], res["olas_rdp"])
        self.assertEqual(res2["pleamar_bajamar"], res["pleamar_bajamar"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
