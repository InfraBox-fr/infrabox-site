"""
d45.py — Loiret : trafic des routes départementales, édition 2025.

Service ArcGIS Online du Département (compte « Observatoire de la Route ») :
« Le trafic routier 2025_BDR GEOSIR_Vues », trois couches qui portent les
mêmes 615 enregistrements (même id_trafic, mêmes valeurs) :
- 1 : les 118 points de comptage permanent ;
- 2 : les 497 points de comptage temporaire ;
- 3 : les 615 sections homogènes (polylignes, 4,1 Mo).
On lit les points (1 et 2) : position du compteur, PR du compteur, 0,2 Mo en
tout ; la section ne donnerait que le milieu de la polyligne.

Le serveur ArcGIS du Département, celui que distribue la fiche data.gouv.fr,
porte les mêmes 615 points (mêmes champs, mêmes valeurs ; seul cumuld, non
lu, diffère sur 12 points), permanents et temporaires dans une seule
couche, avec les éditions 2018 à 2025 (une couche de points et une de
sections par année) :
https://geoloiret.loiret-numerique.fr/ags25/rest/services/BDD_GEOSIR/TRAFIC_ROUTIER/MapServer
(points 2025 : couche 27 ; 2024 : 23 ; 2023 : 17…). C'est la voie vers
l'historique, le jour où l'adaptateur lira plusieurs couches par source.

Vérifié sur les deux services le 10 décembre 2026 (fiches des couches,
lecture complète). Licence : aucune sur les items ArcGIS ni sur le serveur
du Département ; Licence Ouverte 2.0 (« lov2 ») sur la fiche data.gouv.fr
de l'édition, dont la ressource est ce serveur. Détail, pièges et chiffres :
documentation/04_donnees/departements_arcgis.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

_SERVICE = ("https://services2.arcgis.com/IEzPuQhCEVCtkVvT/arcgis/rest/services/"
            "Le_trafic_routier_2025_BDR_GEOSIR_Vues/FeatureServer")
_PAGE = ("https://www.data.gouv.fr/datasets/"
         "trafic-routier-points-de-comptage-departement-du-loiret-2025")
# L'édition 2025 figure quatre fois au recensement, chaque fois avec les
# permanents et les temporaires : les points (DEP-062, couche 1 qui cite la
# couche 2 ; DG-…cb4c9, fiche data.gouv.fr) et les sections (DEP-061,
# couche 3 ; DG-…cb4c8). Les sections portant les mêmes enregistrements et
# les mêmes valeurs que les points, elles sont couvertes par les deux
# sources, et le catalogue ne les propose pas comme un jeu de plus à brancher.
# Les éditions 2023 et 2024 restent recensées à part.
_RECENSEMENT = ("DEP-062|DG-68f9746546f42706c79cb4c9|"
                "DEP-061|DG-68f9746546f42706c79cb4c8")


def _parametres(couche: int) -> dict:
    return {
        "couche": f"{_SERVICE}/{couche}",
        "champs": {
            # id_trafic (« IDT_001_2025 ») change à chaque édition ; le PR du
            # compteur reste : les 497 points temporaires de 2024 et de 2025
            # ont les mêmes route, PR et abscisse.
            "identifiant": "{route}-PR{prd}+{abd}",
            "nom": "nom_site",                    # « D0002_PR001+0792_Meung-sur-Loire »
            "axe": "route",                       # « 45 D0002 » → D2
            "pr": "{prd}+{abd:03d}",
            "sens": {"constante": "deux_sens"},   # TMJA tous sens confondus
            "annee": "cptge_year",
            "tmja": "mja_tv",
            "tmja_pl": "mja_pl",
            "pct_pl": "p_pl",
            "departement": {"constante": "45"},
            "gestionnaire": {"constante": "Département du Loiret"},
            "type_reseau": {"constante": "departemental"},
        },
        # value_type : « Comptée » ou « Estimée » (TMJA de l'édition estimé,
        # le point n'ayant pas été compté cette année-là).
        "champs_extra": {"type_poste": "type", "nature_valeur": "value_type",
                         "categorie": "categorie", "id_trafic": "id_trafic"},
    }


SOURCES = (
    SourceParametree(
        code="cd45-comptages-permanents",
        nom="Trafic routier 2025 du Loiret — points de comptage permanent",
        fournisseur="Département du Loiret",
        adaptateur="arcgis",
        parametres=_parametres(1),
        licence="Licence Ouverte v2.0 (Etalab)",       # « lov2 » sur data.gouv.fr
        couverture="Loiret, routes départementales : 118 points de comptage permanent, 2025",
        territoire="D45",
        fiabilite="A",
        page=_PAGE,
        frequence="annuelle (une édition par an, dans un nouveau service)",
        recensement=_RECENSEMENT,
        remarques=("TMJA tous véhicules et PL, deux sens cumulés, édition 2025 (2 TMJA "
                   "estimés sur 118). Chaque édition est un nouveau service : pour la "
                   "suivante, changer l'adresse de la couche ; les stations, identifiées "
                   "par route et PR, gardent leur historique."),
    ),
    SourceParametree(
        code="cd45-comptages-temporaires",
        nom="Trafic routier 2025 du Loiret — points de comptage temporaire",
        fournisseur="Département du Loiret",
        adaptateur="arcgis",
        parametres=_parametres(2),
        licence="Licence Ouverte v2.0 (Etalab)",       # « lov2 » sur data.gouv.fr
        couverture=("Loiret, routes départementales : 497 points de comptage temporaire, "
                    "2025 (316 TMJA estimés)"),
        territoire="D45",
        fiabilite="A",
        page=_PAGE,
        frequence="annuelle (une édition par an, dans un nouveau service)",
        recensement=_RECENSEMENT,
        remarques=("Chaque point a un TMJA 2025, compté (181) ou estimé par le Département "
                   "(316) : la nature est dans extra (« nature_valeur »). Chaque édition est "
                   "un nouveau service : pour la suivante, changer l'adresse de la couche."),
    ),
)
