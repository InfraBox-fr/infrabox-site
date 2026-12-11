"""
d51 — Marne : comptages routiers sur les routes départementales.

Couche « Comptages RD Marne » du service WFS du Département sur DataGrandEst
(GeoServer), vérifiée le 10 décembre 2026. Fiche de métadonnées
FR-225100015-COMPTAGES : « Licence Ouverte / Open License Etalab Version 2.0 ».
Détail : documentation/04_donnees/departements_wfs.md.

- 686 sections de comptage (multilignes) : la station est le milieu de la
  section ; route, PR et abscisse de début (le PR de fin est dans extra).
- Dernier comptage de chaque section : année (en texte), TMJA (mja), TMJA PL
  (mjapl), type (Temporaire ou Permanent).
- 65 sections ont l'année « 0 » (souvent 200 véhicules et 10 PL, des valeurs
  forfaitaires) : écartées comme sans année lisible ; restent 621 sections.
- Deux sens cumulés : le sens n'est pas dit, mais les 148 points de la Marne
  que reprend la démarche CoMPTAGE de la DREAL Grand Est (TMJA tous sens
  confondus) ont tous la valeur de leur section (vérifié le 10/12/2026).
  Seule la source du Département, plus complète, est branchée.
- Le service rend du GeoJSON, plus léger que le GML pour ces lignes.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd51-comptages",
        nom="Comptages routiers sur les routes départementales (Marne)",
        fournisseur="Département de la Marne",
        adaptateur="wfs",
        parametres={
            "service": "https://www.datagrandest.fr/geoserver/cd51/wfs",
            "couche": "cd51:Comptages RD Marne",
            "format": "geojson",
            "tri": "id",
            "champs": {
                "identifiant": "id",
                "annee": "annee",
                "tmja": "mja",
                "tmja_pl": "mjapl",
                "axe": "ROUTE",                      # « D008 » : D8
                "pr": "{PRD}+{ABD:03.0f}",
                "sens": {"constante": "deux_sens"},
                "departement": {"constante": "51"},
                "gestionnaire": {"constante": "Département de la Marne"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {
                "pr_fin": "{PRF}+{ABF:03.0f}", "type_comptage": "type",
                "cumul_debut_m": "CUMULD", "cumul_fin_m": "CUMULF",
            },
        },
        licence="Licence Ouverte 2.0 (Etalab)",
        couverture=("Marne, routes départementales : 621 sections de comptage datées, dernier "
                    "comptage (2021-2025 pour la plupart)"),
        territoire="D51",
        fiabilite="A",
        page="https://dev.datagrandest.fr/geonetwork/srv/api/records/FR-225100015-COMPTAGES",
        frequence="inconnue (dernier comptage de chaque section)",
        recensement="DEP-070",
        remarques=("Une station par section de comptage, au milieu de la section. Dernier "
                   "comptage de chaque section ; type de comptage et PR de fin dans extra."),
    ),
)
