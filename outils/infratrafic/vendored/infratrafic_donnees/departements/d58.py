"""
d58.py — Nièvre : trafic routier du réseau départemental, par section.

Jeu 65269e9cead0a742fa6f4170 de data.gouv.fr (Licence Ouverte 2.0) : chaque
trimestre, un nouvel export CSV (et JSON) s'ajoute au jeu, sous un titre
souvent identique (« cd58-trafic-routier-2026.csv ») ; on prend le CSV le plus
récent. Windows-1252, « ; », une ligne par section (663), géométrie en WKB
hexadécimal (EWKB, Lambert-93), dernier comptage de chaque section (2016-2023).

« trafic_vl » est lu comme le trafic total et « trafic_pl » comme la part de
PL en pour cent (valeurs de 0 à 34) : le jeu ne le dit pas. Vérifié le 10
décembre 2026. Détail, pièges et chiffres :
documentation/04_donnees/departements_fichiers.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd58-comptages",
        nom="Trafic routier par section (Nièvre)",
        fournisseur="Département de la Nièvre",
        adaptateur="fichier",
        parametres={
            "fichiers": [{"datagouv": "65269e9cead0a742fa6f4170", "ressource": {"format": "csv"}}],
            "geometrie": "geom",                        # milieu de la section
            "champs": {
                "identifiant": "id",
                "nom": "nom_segment",
                "axe": "route",
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "trafic_vl",
                "pct_pl": "trafic_pl",
                "departement": {"constante": "58"},
                "gestionnaire": {"constante": "Département de la Nièvre"},
                "type_reseau": {"constante": "departemental"},
            },
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Nièvre, routes départementales : 660 sections, dernier comptage de "
                    "chacune (2016-2023, surtout 2021-2023)"),
        territoire="D58",
        fiabilite="A",
        page="https://www.data.gouv.fr/datasets/65269e9cead0a742fa6f4170/",
        frequence="trimestrielle (nouvel export à chaque trimestre)",
        recensement="DEP-077|DG-65269e9cead0a742fa6f4170",
        remarques=("Une valeur par section, son dernier comptage. « trafic_vl » lu comme TMJA "
                   "tous véhicules, « trafic_pl » comme part de PL en % (à confirmer auprès du "
                   "Département). Position au milieu de la section."),
    ),
)
