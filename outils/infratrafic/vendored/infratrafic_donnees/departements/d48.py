"""
d48.py — Lozère : trafic moyen journalier annuel aux points de comptage.

Jeu 698b5194fa9d856a5ac25211 de data.gouv.fr (Licence Ouverte 2.0) : deux
GeoPackage (tronçons et points, les mêmes 405 enregistrements) et une notice
PDF. On lit les points (« trafic_points_cd48.gpkg », Lambert-93) : le dernier
comptage de chaque poste, de 2010 à 2025, sur les routes départementales,
nationales et l'A75 ; seules les départementales sont gardées.

La notice décrit « tmjatv » comme le trafic « tous véhicules (hors pl) », mais
part_pl = tmjapl / tmjatv sur les 396 postes qui ont les deux : tmjatv est lu
comme le trafic total. Vérifié le 10 décembre 2026. Détail, pièges et
chiffres : documentation/04_donnees/departements_fichiers.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd48-comptages",
        nom="Trafic moyen journalier annuel aux points de comptage (Lozère)",
        fournisseur="Département de la Lozère",
        adaptateur="fichier",
        parametres={
            "fichiers": [{"datagouv": "698b5194fa9d856a5ac25211",
                          "ressource": {"titre": "points", "format": "gpkg"}}],
            "filtre": {"catadmin": r"^D$"},           # A75 et nationales écartées
            "champs": {
                "identifiant": "{route}-PR{pr}+{abs:03d}",
                "axe": "route",                         # « 48D0806 » → « D806 »
                "pr": "{pr}+{abs:03d}",
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "tmjatv",
                "tmja_pl": "tmjapl",
                "departement": {"constante": "48"},
                "gestionnaire": {"constante": "Département de la Lozère"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"type_comptage": "type", "identifiant_poste": "id"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Lozère, routes départementales : environ 390 postes de comptage, dernier "
                    "comptage de chacun (2010-2025, surtout 2021-2025)"),
        territoire="D48",
        fiabilite="A",
        page="https://www.data.gouv.fr/datasets/698b5194fa9d856a5ac25211/",
        frequence="annuelle",
        recensement="DEP-065|DG-698b5194fa9d856a5ac25211",
        remarques=("Une valeur par poste : son dernier comptage (SIREDO permanent ou tournant, "
                   "dans extra). TMJA tous véhicules lu comme total (la notice dit « hors pl », "
                   "les données disent le contraire). Points en Lambert-93."),
    ),
)
