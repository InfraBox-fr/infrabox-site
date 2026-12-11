"""
d52 — Haute-Marne : données trafic du réseau routier départemental.

Couche CD52_TRAFIC_ROUTIER du service ArcGIS du Département (MapServer,
interrogeable, pagination, 1 000 objets par page, Lambert-93) : celle que
publient aussi les fichiers (CSV, Shapefile, GeoJSON, KML) et le WFS décrits
sur DataGrandEst. Vérifiée le 10 décembre 2026.
Détail : documentation/04_donnees/departements_ods2.md.

- Licence : explicite, contrairement à ce que dit le recensement. La fiche
  ISO 19139 de DataGrandEst (FR-225200013-RO_XY_TRAFIC52) donne « Licence
  etalab / Licence ouverte / open licence version 2.0 (Avril 2017) » ; la
  description de la couche, « Licence Ouverte (Etalab) ».
- La couche est découpée en SECTIONS (ID_SOURCE « 0520-10 ») et chaque
  section porte les valeurs du compteur qui la représente : 1 497 objets pour
  943 compteurs, jusqu'à 40 sections pour le compteur permanent de la D520 au
  PR 52+744. La station est le compteur (ROUTEBD, PR_CPT), qui désigne
  toujours une seule position et une seule valeur : les copies sont
  regroupées sans changer la valeur.
- ROUTE est la route de la section, ROUTEBD celle du compteur (une section de
  la D141 est représentée par un compteur de la D122).
- Dernier comptage de chaque compteur seulement (TYP_CPTGE : P permanent,
  T temporaire) ; NAPL (PL par jour) absent pour deux compteurs sur trois.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd52-comptages",
        nom="Données trafic sur le réseau routier départemental (Haute-Marne)",
        fournisseur="Département de la Haute-Marne",
        adaptateur="arcgis",
        parametres={
            "couche": "https://sig.haute-marne.fr/arcgis/rest/services/Portal/"
                      "FR_225200013_SP2/MapServer/0",
            "champs": {
                # Position : la géométrie du point (le compteur), reprojetée en
                # WGS84 par le serveur ; X_CPT et Y_CPT en sont la copie en Lambert-93.
                "identifiant": "{ROUTEBD}-PR{PR_CPT}",
                "nom": "{ROUTEBD} PR {PR_CPT}",
                "axe": "ROUTEBD",
                "pr": "PR_CPT",
                "sens": {"constante": "deux_sens"},  # « tous sens confondus » (couche)
                "annee": "ANNEE",
                "tmja": "TMJA",                       # champ texte, lu comme un nombre
                "tmja_pl": "NAPL",
                "commune": "NOM_COM_M",
                "departement": {"constante": "52"},
                "gestionnaire": {"constante": "Département de la Haute-Marne"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"type_comptage": "TYP_CPTGE", "importance": "IMPORTANCE",
                             "qualite": "QUALITE"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",       # fiche ISO de DataGrandEst
        couverture=("Haute-Marne, routes départementales : 943 compteurs, dernier comptage "
                    "de chacun, 1994-2025"),
        territoire="D52",
        fiabilite="A",
        page="https://www.datagrandest.fr/geonetwork/srv/api/records/FR-225200013-RO_XY_TRAFIC52",
        frequence="annuelle (données de l'année précédente intégrées chaque janvier)",
        recensement="DEP-071",
        remarques=("Une ligne par section, aux valeurs de son compteur : regroupées par "
                   "compteur (route et PR du compteur). TMJA tous sens ; PL par jour pour "
                   "302 compteurs sur 943, part de PL déduite. Codes IMPORTANCE et QUALITE "
                   "non documentés, recopiés dans extra."),
    ),
)
