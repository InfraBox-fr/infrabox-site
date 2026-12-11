"""
d65 — Hautes-Pyrénées : comptages routiers sur routes départementales.

Jeu « Comptages routiers sur Routes Départementales dans les Hautes-Pyrénées »,
opendata.ha-py.fr (Opendatasoft), Licence Ouverte v2.0, vérifié le
10 décembre 2026. Détail : documentation/04_donnees/departements_ods2.md.

- Une ligne par point de mesure et par année, sur une fenêtre glissante de
  cinq ans (2021-2025 au relevé) : les années qui sortent du portail restent
  dans la base.
- id_pme (« D8_PR14+338 ») est stable d'une année à l'autre ; la position d'un
  même point varie de moins d'un mètre (arrondis).
- Ni sens ni commune : TMJA tous véhicules et part de PL en %.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd65-comptages",
        nom="Comptages routiers sur routes départementales (Hautes-Pyrénées)",
        fournisseur="Département des Hautes-Pyrénées",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "opendata.ha-py.fr",
            "jeu": "departementdeshautespyrenees_comptages_routiers",
            "champs": {
                "identifiant": "id_pme",
                "nom": "{route} PR {prd}+{abd:03d}",
                "position": "geo_point_2d",
                "axe": "route",
                "pr": "{prd}+{abd:03d}",
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "mja_tv",
                "pct_pl": "mja_pl",                   # en %
                "departement": {"constante": "65"},
                "gestionnaire": {"constante": "Département des Hautes-Pyrénées"},
                "type_reseau": {"constante": "departemental"},
            },
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture="Hautes-Pyrénées, routes départementales : 49 points de mesure, 2021-2025",
        territoire="D65",
        fiabilite="A",
        page="https://opendata.ha-py.fr/explore/dataset/"
             "departementdeshautespyrenees_comptages_routiers/",
        frequence="annuelle (fenêtre glissante des cinq dernières années)",
        recensement="DG-5c4aebce9ce2e72cbf275b79|DEP-085",
        remarques=("Points de comptage du réseau structurant (21 routes). Le portail ne garde "
                   "que cinq années : collecter chaque année pour ne rien perdre."),
    ),
)
