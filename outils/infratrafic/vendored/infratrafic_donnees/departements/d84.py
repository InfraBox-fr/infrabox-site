"""
d84.py — Vaucluse : comptages permanents du réseau départemental depuis 1996.

Jeu 6604055954e02689088c8f69 de data.gouv.fr (fichiers hébergés par DataSud,
Licence Ouverte 2.0) : ressource GeoJSON « Comptages_permanents_reseau_routier_
departement_Vaucluse_depuis_1996 », une ligne par station et par année (3 098,
110 stations, 1996-2025), points en Lambert-93, latitude et longitude en WGS84
dans les attributs.

Les comptages ponctuels du Département (jeu 66040565a9c6e5d0db8c8f78) ne sont
publiés qu'en shapefile : non branchés. Vérifié le 10 décembre 2026 (fichier
du 11 mars 2026). Détail, pièges et chiffres :
documentation/04_donnees/departements_fichiers.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd84-comptages",
        nom="Comptages permanents du réseau départemental (Vaucluse)",
        fournisseur="Département de Vaucluse",
        adaptateur="fichier",
        parametres={
            "fichiers": [{"datagouv": "6604055954e02689088c8f69",
                          "ressource": {"format": "geojson"}}],
            # Routes départementales (« 84_D0975 », et une station sur la D99 des
            # Bouches-du-Rhône) ; les voies communales n'ont pas de code de station.
            "filtre": {"identifian": r"^\d\d_D"},
            "champs": {
                "identifiant": "section_co",               # « 084.1975.01 »
                "nom": "{nom_route_} station {section_co}",
                "position": {"latitude": "latitude", "longitude": "longitude"},
                "axe": "nom_route_",
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "mja_tv",
                "tmja_pl": "debit_pl",
                "pct_pl": "taux_pl",
                "departement": {"constante": "84"},
                "gestionnaire": {"constante": "Département de Vaucluse"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"classe": "classe"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Vaucluse, routes départementales : environ 110 stations de comptage "
                    "permanent, 1996-2025"),
        territoire="D84",
        fiabilite="A",
        page="https://www.data.gouv.fr/datasets/6604055954e02689088c8f69/",
        frequence="annuelle",
        recensement="DEP-106|DG-6604055954e02689088c8f69",
        remarques=("Une ligne par station et par année : TMJA deux sens, PL par jour et part "
                   "de PL quand ils sont publiés. Position en WGS84 (attributs latitude et "
                   "longitude)."),
    ),
)
