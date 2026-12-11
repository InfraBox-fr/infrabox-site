"""
d30.py — Gard : trafics moyens journaliers annuels du réseau départemental.

Jeu 698c9659cd1bc7f482b9e0bd de data.gouv.fr (Licence Ouverte 2.0), le même
contenu en CSV, GeoJSON, GeoPackage et SQL : on lit le CSV (une ligne par poste
et par année, 2021-2025, postes permanents et tournants, latitude et longitude
en WGS84).

Vérifié le 10 décembre 2026 (fichier du 5 décembre 2026). Détail, pièges et
chiffres : documentation/04_donnees/departements_fichiers.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd30-comptages",
        nom="Trafics moyens journaliers annuels (Gard)",
        fournisseur="Département du Gard",
        adaptateur="fichier",
        parametres={
            "fichiers": [{"datagouv": "698c9659cd1bc7f482b9e0bd", "ressource": {"format": "csv"}}],
            "champs": {
                "identifiant": "{numero_route}-PR{pr}+{abs:03d}",
                "position": {"latitude": "latitude", "longitude": "longitude"},
                "axe": "numero_route",
                "pr": "{pr}+{abs:03d}",
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "tmja_tous_vehicules",
                "tmja_pl": "tmja_poids_lourds",
                "pct_pl": "pourcentage_tmja_poids_lourds",
                "commune": "communes",
                "departement": {"constante": "30"},
                "gestionnaire": {"constante": "Département du Gard"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"type_comptage": "type_comptage"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture="Gard, routes départementales : 194 postes de comptage, 2021-2025",
        territoire="D30",
        fiabilite="A",
        page="https://www.data.gouv.fr/datasets/698c9659cd1bc7f482b9e0bd/",
        frequence="annuelle",
        recensement="DEP-041|DG-698c9659cd1bc7f482b9e0bd",
        remarques=("TMJA tous véhicules et PL, deux sens, par poste et par année ; part de PL "
                   "publiée ; type de comptage (permanent, tournant) dans extra."),
    ),
)
