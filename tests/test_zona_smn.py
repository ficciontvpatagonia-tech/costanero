"""Filtro de zona de los avisos del SMN (cartel "Hoy"). Correr: python3 -m unittest discover tests"""
import sys, pathlib, unittest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "_scripts"))
from actualizar_situacion import en_zona_smn, lugares_smn

PRE = "Afectando parcialmente los siguientes Partidos y Departamentos: "


class ZonaSMN(unittest.TestCase):
    def test_no_pasan_homonimos_de_otras_provincias(self):
        # el caso real del 11/12: Santiago del Estero tiene un departamento "Avellaneda"
        self.assertFalse(en_zona_smn(PRE + "SANTIAGO DEL ESTERO: Avellaneda - Banda - Figueroa - Guasayan - Jimenez - "
                                     "Juan F. Ibarra - Moreno - Rio Hondo - Robles - San Martin - Sarmiento - Sgo del Estero - Silipica."))
        self.assertFalse(en_zona_smn(PRE + "CATAMARCA: San Fernando del Valle de Catamarca - Capayan."))
        self.assertFalse(en_zona_smn(PRE + "CATAMARCA: Capital - San Fernando."))
        self.assertFalse(en_zona_smn(PRE + "CHACO: San Fernando - Primero de Mayo."))
        self.assertFalse(en_zona_smn(PRE + "SANTA FE: San Isidro - Gral Obligado."))   # inventado: mismo nombre, otra prov.

    def test_pasan_partidos_de_la_zona(self):
        self.assertTrue(en_zona_smn(PRE + "BUENOS AIRES: Tigre - San Fernando - Escobar."))
        self.assertTrue(en_zona_smn(PRE + "BUENOS AIRES: Vicente López."))
        self.assertTrue(en_zona_smn(PRE + "BUENOS AIRES: Vte Lopez - Gral San Martin."))
        self.assertTrue(en_zona_smn(PRE + "BUENOS AIRES: Zárate - Campana."))
        self.assertTrue(en_zona_smn(PRE + "BUENOS AIRES: Lanus - Avellaneda - Quilmes."))
        self.assertTrue(en_zona_smn(PRE + "ENTRE RIOS: Gualeguay - Islas del Ibicuy."))

    def test_caba_entera(self):
        self.assertTrue(en_zona_smn(PRE + "CIUDAD AUTONOMA DE BUENOS AIRES: Ciudad de Buenos Aires."))
        self.assertTrue(en_zona_smn(PRE + "CIUDAD AUTÓNOMA DE BUENOS AIRES: Comuna 1 - Comuna 14."))
        self.assertTrue(en_zona_smn(PRE + "CAPITAL FEDERAL: Capital Federal."))

    def test_misma_provincia_otro_partido_no_pasa(self):
        self.assertFalse(en_zona_smn(PRE + "BUENOS AIRES: Brandsen - Castelli - Chascomus - La Plata - Magdalena."))
        self.assertFalse(en_zona_smn(PRE + "ENTRE RIOS: Gualeguaychu - Islas."))   # "Islas" suelto ya no alcanza
        self.assertFalse(en_zona_smn(PRE + "BUENOS AIRES: Bahia Blanca - Coronel Rosales."))

    def test_varias_provincias_en_un_aviso(self):
        self.assertTrue(en_zona_smn(PRE + "SANTIAGO DEL ESTERO: Avellaneda.BUENOS AIRES: San Isidro - Tigre."))
        self.assertTrue(en_zona_smn(PRE + "SANTA FE: Rosario.ENTRE RIOS: Islas del Ibicuy.BUENOS AIRES: Ramallo."))
        self.assertFalse(en_zona_smn(PRE + "SALTA: Rivadavia.FORMOSA: Bermejo - Matacos - Ramon Lista."))

    def test_parseo(self):
        self.assertEqual(lugares_smn(PRE + "SALTA: Rivadavia.FORMOSA: Bermejo - Ramon Lista."),
                         [("salta", ["rivadavia"]), ("formosa", ["bermejo", "ramon lista"])])
        self.assertEqual(lugares_smn(PRE + "TUCUMAN: S. M. de Tucuman - Leales."),
                         [("tucuman", ["s m de tucuman", "leales"])])

    def test_sin_lista_no_pasa(self):
        # sin "PROVINCIA: partidos" no hay cómo ubicarlo: el nombre suelto en el texto ya no alcanza
        self.assertFalse(en_zona_smn("Tormentas fuertes sobre el Río de la Plata y el Delta."))


if __name__ == "__main__":
    unittest.main()
