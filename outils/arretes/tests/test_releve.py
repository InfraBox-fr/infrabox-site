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


# ---- Relecture des natures (15/12/2026) : cas lus un par un (vision/donnees/equipe/arretes-voirie/module/analyse/)
# 26.DST.982 de Pertuis, réduit à ce qui compte (sans le nom de la demanderesse) : avenant d'un arrêté de marché.
TEXTE_982 = """AUTORISATION D'OCCUPATION
DU DOMAINE PUBLIC
N°26.DST.982
OBJET : Réglementation temporaire du stationnement et d'occupation du domaine public – Avenant à l'arrêté
n°25.DST.370 – Prolongation des horaires des marchés paysans du 19 et 26 décembre 2026 jusqu'à 17h00.
Le Maire de la commune de PERTUIS,
VU l'arrêté n°26.DGS.854 du 15 septembre 2026 donnant délégation de fonction et de signature ;
CONSIDÉRANT qu'il y a lieu, à cet effet, de réglementer temporairement le stationnement et la circulation ;
ARRÊTE
ARTICLE 1 : L'association est autorisée à prolonger les horaires des marchés des samedis 19 et 26 décembre 2026, jusqu'à 17h00.
ARTICLE 2 : Le stationnement et la circulation sont interdits sur la partie de la place Garcin, réservée au marché
paysan, les samedis 19 et 26 décembre 2026 de 7h00 à 17h00.
ARTICLE 3 : Pendant la période définie à l'article 1, les dispositions de l'arrêté n°25.DST.370 demeurent applicables.
Fait à PERTUIS, le 4 novembre 2026
"""


def test_26_dst_982_marche_jours_cites():
    r = X.extraire(TEXTE_982)
    assert r["numero"] == "26.DST.982" and r["type"] == "temporaire"
    assert r["mesures"] == ["interdiction de stationner", "circulation interdite / fermeture"]
    assert (r["debut"], r["fin"]) == ("2026-12-19", "2026-12-26")     # la fin est le dernier jour cité
    assert r["jours"] == ["2026-12-19", "2026-12-26"]
    assert r["cadre"] == "événement" and r["abroge"] == [] and r["voirie"] is True
    assert {X.cle(v) for v in r["voies"]} == {"place garcin"}


def test_jours_cites_en_liste_et_plages_elliptiques():
    j = lambda s: X.dates_et_jours(X.normaliser(s))
    assert j("les samedis 19 et 26 décembre 2026 de 7h00 à 17h00") == ("2026-12-19", "2026-12-26", "jours", ["2026-12-19", "2026-12-26"])
    assert j("les 5, 12 et 19 décembre 2026")[3] == ["2026-12-05", "2026-12-12", "2026-12-19"]
    assert j("le lundi 7 décembre, le lundi 14 décembre et le mercredi 16 décembre 2026")[3] == ["2026-12-07", "2026-12-14", "2026-12-16"]
    assert j("les 28 novembre et 5 décembre 2026")[:2] == ("2026-11-28", "2026-12-05")
    assert j("le 19 décembre 2026 et le 26 décembre 2026")[2:] == ("jours", ["2026-12-19", "2026-12-26"])
    assert j("Du 09 au 11 septembre 2022 inclus")[:3] == ("2022-09-09", "2022-09-11", "plage")
    assert j("du lundi 7 au vendredi 11 décembre 2026")[:2] == ("2026-12-07", "2026-12-11")
    assert j("du 28 décembre au 3 janvier 2027")[:2] == ("2026-12-28", "2027-01-03")
    assert j("du 07/12 au 11/12/2026")[:2] == ("2026-12-07", "2026-12-11")
    assert j("entre le 12/10/2026 et le 16/10/2026")[2] == "plage"            # « entre … et le … » : une plage
    assert j("Articles 1 et 2 du code") == (None, None, None, [])               # sans mois ni année : rien
    assert X.dates(X.normaliser("Requ en préfecture le 25/02/2025")) == (None, None, None)  # « Reçu » mal lu par l'OCR


def test_sujet_coordonne_et_vocabulaire():
    assert X.mesures("La circulation et le stationnement seront interdits rue X") == ["interdiction de stationner", "circulation interdite / fermeture"]
    assert X.mesures("La circulation est règlementée le samedi") == ["rétrécissement / restriction"]
    assert X.mesures("La voie est considérée comme « Voie interdite à la circulation » sauf riverains") == ["circulation interdite / fermeture"]
    assert X.mesures("stationner sur des places dites « zones bleues »") == ["stationnement réglementé"]
    assert "stationnement réglementé" in X.mesures("autorisée à occuper la place comme suit : 30 places de stationnement pour les partenaires")


def test_articles_avant_l_en_tete():
    t = ("ARRETE DU MAIRE\nARTICLE 1 : Le stationnement est interdit impasse X.\nARTICLE 2 : Effet à la pose des panneaux.\n"
         "N°25.DST.446\nOBJET : Réglementation du stationnement\nLe Maire de la commune,\nVU le Code de la Route,\nARRETE\n\n"
         "En effet, le silence gardé vaut rejet.\nFait à PERTUIS, le 06 Mai 2025")
    assert X.extraire(t)["mesures"] == ["interdiction de stationner"]


def test_hors_voirie_par_l_objet_et_arrets_temporaires():
    assert X.voirie("Article 3 : Délégation est donnée en matière de sécurité, circulation, travaux.", "Délégation de fonction aux Adjoints") is False
    assert X.voirie("Tout chien circulant sur la voie publique est tenu en laisse.", "Circulation des animaux domestiques") is False
    assert X.voirie("Le stationnement est interdit.", "Réglementation du stationnement") is True
    assert X.extraire("OBJET : réglementation de la zone piétonne\n\nARRÊTE\nArticle 1 : Toute circulation est interdite. "
                      "Les arrêts temporaires sont autorisés.")["type"] != "temporaire"


def test_cadre_evenement():
    assert X.cadre("Marché de Noël – du 4 au 20 décembre 2026", "") == "événement"
    assert X.cadre("Règlementation de la circulation", "Article 1 : le défilé passe rue X") == "événement"
    assert X.cadre("Travaux réalisés pour le compte de la commune", "dans le cadre du marché de Noël") is None
    assert X.cadre("Dérogation de tonnage pour livraison", "le vendredi jour de marché") is None
    assert X.cadre("Travaux", "") is None and X.cadre("marché public de travaux n° 12", "") is None
    assert X.cadre("Livraison", "une marche arrière") is None


def test_meyreuil_dates_et_vocabulaire():
    j = lambda s: X.dates_et_jours(X.normaliser(s))[:2]
    # heure après un premier jour sans année ; jour collé au mois par l'OCR
    assert j("à compter du mardi 2 septembre à 8h30 jusqu'au vendredi 5 septembre 2025 à 16h00") == ("2025-09-02", "2025-09-05")
    assert j("à compter du lundi 13 avril 2026 à 7h30 jusqu'au vendredi 17avril 2026 à 17h00") == ("2026-04-13", "2026-04-17")
    assert j("le 2026mai") == (None, None)
    # durée comptée en jours (le premier jour compte) ; « au plus tard le »
    assert j("La durée d'occupation ne pourra excéder 26 jours à compter du 17 mars 2025.") == ("2025-03-17", "2025-04-11")
    assert j("à compter du 25 mai 2026 et sera démontée au plus tard le 25 juin 2026") == ("2026-05-25", "2026-06-25")
    assert X.mesures("Le stationnement des véhicules sera interdit aux abords") == ["interdiction de stationner"]
    assert X.mesures("Aucun stationnement ne sera autorisé sur l'emprise des travaux") == ["interdiction de stationner"]
    assert X.mesures("ne devront apporter aucune gêne à la circulation piétonne") == []
    assert X.mesures("création d'une aire piétonne") == ["piétonnisation / aire piétonne"]


def test_cadre_permission_de_voirie():
    t = ("ARRETE DU MAIRE N°2025/ST/AR/116\nPortant occupation du domaine public\nChemin X\nCommune MEYREUIL\nLe Maire,\nARRETE\n"
         "Article 1 - OBJET ET REGLEMENTATION Le pétitionnaire est autorisé à occuper le domaine public.\n"
         "Article 2 - DELAIS La présente autorisation sera périmée de plein droit s'il n'en est pas fait usage avant un an.\n"
         "Article 3 - OBLIGATIONS L'entreprise chargée des travaux devra obtenir un arrêté de circulation.\n")
    r = X.extraire(t)
    assert r["cadre"] == "permission de voirie" and r["mesures"] == [] and r["voirie"] is True
    assert X.cadre("Marché de Noël – occupation du domaine public", "") == "événement"            # l'événement d'abord
    assert X.cadre("Réglementation de la circulation", "Article 1 : le stationnement est interdit") is None


def test_manifestations_revendicatives_pas_un_evenement():
    # 22.DAJC.458 de Pertuis : l'objet interdit les manifestations revendicatives ; le dispositif parle de « déclaration de
    # manifestation » : ce n'est pas une fête
    assert X.cadre("Arrêté portant interdiction de passage de toutes manifestations revendicatives sur la place X",
                   "ARTICLE 2 : Toute déclaration préalable en mairie de manifestation ou rassemblement doit tenir compte") is None


def test_entre_le_et_est_une_plage():
    j = lambda s: X.dates_et_jours(X.normaliser(s))
    assert j("reprises par la Commune entre le 15 et 19 décembre 2025") == ("2025-12-15", "2025-12-19", "plage", [])
    assert j("entre le 8 et le 22 décembre 2026")[:3] == ("2026-12-08", "2026-12-22", "plage")
    assert j("Prolongation des horaires des marchés du 19 et 26 décembre 2026")[2:] == ("jours", ["2026-12-19", "2026-12-26"])
