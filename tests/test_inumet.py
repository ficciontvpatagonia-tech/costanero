"""Advertencias INUMET (cartel "Hoy"). Usa CAP reales guardados del feed (9–10/12/2026). Correr: python3 -m unittest discover tests"""
import sys, pathlib, datetime, unittest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "_scripts"))
from actualizar_situacion import departamentos_inumet, leer_cap_inumet, inumet_vigentes

D = pathlib.Path(__file__).resolve().parent / "datos" / "inumet"
UY = datetime.timezone(datetime.timedelta(hours=-3))
CAPS = [{**leer_cap_inumet(f.read_text(encoding="utf-8")), "link": f.name} for f in sorted(D.glob("cap_*.xml"))]


def en(dia, h, m=0):
    return inumet_vigentes(CAPS, datetime.datetime(2026, 12, dia, h, m, tzinfo=UY))


class Inumet(unittest.TestCase):
    def test_departamentos(self):
        self.assertEqual(departamentos_inumet("Colonia(Todo el departamento), Flores : Ismael Cortinas.San José : Libertad."),
                         ["Colonia", "Flores", "San José"])
        self.assertEqual(departamentos_inumet("Maldonado : Punta del Este, San Carlos.Rocha : Chuy, La Paloma."),
                         ["Maldonado", "Rocha"])

    def test_lee_cap(self):
        c = next(c for c in CAPS if c["link"] == "cap_2026_12_09_20_31_46_3.xml")
        self.assertEqual((c["tipo"], c["evento"]), ("Alert", "Vientos fuertes"))
        self.assertIn("Montevideo", c["deptos"]); self.assertIn("San José", c["deptos"]); self.assertIn("Colonia", c["deptos"])

    def test_noche_del_9(self):   # 22 h: lluvias (Update) y vientos (Alert) en pie; las tormentas de Colonia ya canceladas
        v = en(9, 22)
        zona = sorted(a["titulo"] for a in v if a["zona"])
        self.assertEqual(zona, ["Lluvias abundantes", "Vientos fuertes"])
        self.assertTrue(all(a["fuente"] == "INUMET" for a in v))
        self.assertTrue(all(set(a["deptos"]) <= {"Colonia", "San José", "Montevideo"} for a in v if a["zona"]))
        self.assertFalse(any("Tormentas muy fuertes" in a["titulo"] and a["zona"] for a in v))   # cancelada 20:31

    def test_mediodia_del_10(self):   # vientos fuertes para Montevideo y San José (versión de las 11:56)
        z = [a for a in en(10, 12) if a["zona"]]
        self.assertEqual([a["titulo"] for a in z], ["Vientos fuertes"])
        self.assertEqual(sorted(z[0]["deptos"]), ["Montevideo", "San José"])

    def test_solo_este_no_pasa(self):   # 10/12 17:30: solo quedaba Maldonado/Rocha → fuera de zona
        v = en(10, 17, 30)
        self.assertTrue(v); self.assertFalse(any(a["zona"] for a in v))

    def test_todo_cancelado(self):   # 11/12: no queda nada vigente
        self.assertEqual(en(11, 10), [])


if __name__ == "__main__":
    unittest.main()
