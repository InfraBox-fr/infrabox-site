"""Essais légers du relevé, sans réseau :  python3 -m pytest outils/arretes/tests  (depuis la racine du dépôt)."""
import os
import subprocess
import sys

import pytest

ICI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ICI)

import extraction as X  # noqa: E402
import ocr  # noqa: E402
import personnes  # noqa: E402
import sources as S  # noqa: E402

TEXTE = """COMMUNE DE PERTUIS
ARRÊTÉ N° 26.DST.887
OBJET : Réglementation permanente du stationnement avenue de Verdun

Le Maire de la Commune de Pertuis,
VU le Code général des collectivités territoriales,
VU l'arrêté n° 26.DST.843 du 3 mars 2026 portant réglementation,
ARRÊTE :
Article 1 : À compter du 1er avril 2026, le stationnement est interdit Avenue de Verdun, entre le n° 4 et le n° 12.
Article 2 : La vitesse est limitée à 30 km/h Rue de la Tour. La circulation est mise en sens unique.
Article 3 : L'arrêté n° 26.DST.843 est abrogé.
Fait à Pertuis, le 25 mars 2026
"""


def test_extraction_arrete_permanent():
    r = X.extraire(TEXTE)
    assert r["numero"] == "26.DST.887"
    assert r["type"] == "permanent"
    assert r["debut"] == "2026-04-01" and r["fin"] is None
    assert "interdiction de stationner" in r["mesures"] and "limitation de vitesse" in r["mesures"]
    assert r["valeurs"] == {"vitesse_kmh": [30], "sens": ["unique"]}
    assert {X.cle(v) for v in r["voies"]} == {"avenue verdun", "rue tour"}
    assert r["troncons"] == [] and r["portee"] == "portion"  # aucun n° de maison publié
    assert r["abroge"] == ["26.DST.843"]  # le « VU » qui cite le même n° n'est pas une abrogation à lui seul
    assert r["voirie"] is True
    assert not any(k in r for k in ("titre", "objet", "considerants"))


def test_temporaire_et_valeurs():
    t = "ARRÊTE\nArticle 1 : du 9 novembre 2026 au 24 novembre 2026, la circulation sera alternée par feux tricolores " \
        "Chemin de la Diane. Les véhicules de plus de 3,5 tonnes sont interdits. La rue sera mise à double sens."
    r = X.extraire(t)
    assert (r["debut"], r["fin"], r["type"]) == ("2026-11-09", "2026-11-24", "temporaire")
    assert r["valeurs"]["tonnage_t"] == [3.5] and r["valeurs"]["sens"] == ["double"]


def test_hors_voirie():
    assert X.extraire("ARRÊTE\nArticle 1 : Délégation de fonction est donnée à l'adjoint aux finances.")["voirie"] is False


def test_ocr_no_devient_numero():
    assert X.numero(X.normaliser("ARRETE No 1268-2026 portant")) == "1268-2026"


def test_route_code_de_la_route_n_est_pas_une_voie():
    assert X.voies("conformément à la route L325-1 du code, Route de Peyrolles") == ["Route de Peyrolles"]


def test_personnes_nettoyer():
    retraits = []
    o = personnes.nettoyer({"titre": "Emménagement de Madame X", "voies": {"a": {"nom": "Rue de Madame Dupont"}, "b": {"nom": "Avenue Madame Sévigné"}},
                            "n": "26.DST.1"}, exemptes=frozenset({"Avenue Madame Sévigné"}), retraits=retraits)
    assert "titre" not in o and o["voies"]["a"]["nom"] is None and o["voies"]["b"]["nom"] == "Avenue Madame Sévigné"
    assert len(retraits) == 2


def test_tesseract_tsv():
    tsv = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n" \
          "4\t1\t1\t1\t1\t0\t10\t10\t300\t20\t-1\t\n" \
          "5\t1\t1\t1\t1\t1\t10\t10\t80\t20\t96.5\tARRETE\n" \
          "5\t1\t1\t1\t1\t2\t100\t11\t120\t19\t71.0\tN°2025/ST/AR/058\n"
    fr = ocr.lire_tsv(tsv)
    assert [f["t"] for f in fr] == ["ARRETE", "N°2025/ST/AR/058"]
    assert fr[1]["c"] == pytest.approx(0.71) and fr[1]["b"] == [100, 11, 220, 30]
    lignes = ocr.en_lignes(fr)
    assert len(lignes) == 1 and lignes[0]["t"] == "ARRETE N°2025/ST/AR/058" and lignes[0]["c"] == pytest.approx(0.71)
    assert lignes[0]["b"] == [10, 10, 220, 30]


def test_api_adresse_refusee():
    with pytest.raises(PermissionError):
        S.Reseau().get("https://api-adresse.data.gouv.fr/search/?q=rue")


def test_litteralis_eteint():
    p = subprocess.run([sys.executable, os.path.join(ICI, "releve.py"), "--commune", "84007", "--nom", "Avignon", "--lecteur", "litteralis",
                        "--agence", "86177", "--cache", "/nonexistent-arretes-cache"], capture_output=True, text=True)
    assert p.returncode != 0 and "éteint" in (p.stderr + p.stdout)


def test_num_du_nom():
    assert S.num_du_nom("AR 058 Entreprise chemin") == "058"
    assert S.num_du_nom("AR 1261 2026 X") == "1261-2026"
    assert S.num_du_nom("Scan 2026") is None


def test_mentions_administratives_ne_sont_pas_des_dates_d_effet():
    assert X.dates(X.normaliser("Envoyé en préfecture le 04/06/2026\nLe stationnement est interdit Rue X.")) == (None, None, None)
    assert X.dates(X.normaliser("Fait à Pertuis, le 3 juin 2026")) == (None, None, None)
    assert X.dates(X.normaliser("Reçu en préfecture le 2 juin 2026. La rue sera fermée le 12 juin 2026."))[:2] == ("2026-06-12", "2026-06-12")


def test_aucun_numero_de_maison():
    r = X.extraire("ARRÊTE\nArticle 1 : Un emplacement réservé aux personnes à mobilité réduite est créé au droit du n° 24 Rue des Sauvans.")
    assert r["troncons"] == [] and r["portee"] == "emplacement"
    assert "24" not in " ".join(r["voies"])
    assert X.couper_numero("Boulevard Jules Ferry 1 Saint Domingue 8") == "Boulevard Jules Ferry"
    assert X.couper_numero("Avenue du 8 Mai 1945") == "Avenue du 8 Mai 1945"
    assert X.sans_numero_de_maison("du n° 12 au n° 40") is None
    assert X.sans_numero_de_maison("au 15 rue X") is None
    assert X.sans_numero_de_maison("de l'avenue Thiers au rond-point de la Babiole")


def test_abrogations_liste_longue_et_annule_et_remplace():
    d = ("Article 4 : Les arrêtés n° 24.DST.431 du 3 mai 2024,\n22.DST.796 en date du 17 novembre 2022, 21.DST 334 du 2 mars 2021 "
         "et 24.DST.2024 sont abrogés.\nArticle 5 : Le Directeur est chargé de l’exécution du présent arrêté.")
    assert X.abroges(d) == ["24.DST.431", "22.DST.796", "21.DST.334", "24.DST.2024"]
    assert X.abroges("ARTICLE 1 : Le présent arrêté annule et remplace l’arrêté 21.DST.685 du 4 janvier 2021.") == ["21.DST.685"]
    assert X.abroges("L'arrêté 22.DST.796 en date du 17 novembre 2022\nest abrogé.") == ["22.DST.796"]
    assert X.abroges("Article 2 : Le stationnement est interdit. L'arrêté n° 20.DST.100 reste applicable.") == []


def test_date_de_l_acte_est_la_signature():
    import releve
    t = "Publié sur le site de la commune le 24 novembre 2026\nFait à Meyreuil, le 13 octobre 2026"
    assert releve.date_acte(t) == ("2026-10-13", "2026-11-24")
    assert releve.date_acte("Publié sur le site de la commune le 24 novembre 2026") == (None, "2026-11-24")
