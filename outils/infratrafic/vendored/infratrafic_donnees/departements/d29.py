"""
d29.py — Finistère : trafics routiers des routes départementales.

Couche « cd29:trafic_routier_29 » du GeoServer de GeoBretagne, lue en GeoJSON
par une requête WFS GetFeature (un seul fichier, 563 sections, lignes en
Lambert-93). Fiche GeoBretagne 00eee565-21c5-4a8a-bdba-d8358e3f067f : « Licence
ouverte v2.0 », mention « Source : Département du Finistère - année » ; le jeu
5bfd56e39ce2e72188bea59b de data.gouv.fr (« lov2 ») la reprend.

Les colonnes de trafic sont relatives : MJATV_N (année N), MJATV_N1… MJATV_N5.
N n'est écrit nulle part ; c'est l'année de comptage la plus récente du
fichier (2025 au 10 décembre 2026). ANNEE_COMP dit quand la section a été
comptée ; une section non comptée (ANNEE_COMP vide ou 0) est écartée.

Vérifié le 10 décembre 2026. Détail, pièges et chiffres :
documentation/04_donnees/departements_fichiers.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

_WFS = ("https://geobretagne.fr/geoserver/cd29/wfs?service=WFS&version=2.0.0&request=GetFeature"
        "&typeNames=cd29:trafic_routier_29&outputFormat=application/json")

SOURCES = (
    SourceParametree(
        code="cd29-comptages",
        nom="Trafics routiers des routes départementales (Finistère)",
        fournisseur="Département du Finistère",
        adaptateur="fichier",
        parametres={
            # Le jeu de data.gouv.fr ne sert qu'à relever la licence.
            "fichiers": [{"url": _WFS, "datagouv": "5bfd56e39ce2e72188bea59b",
                          "format": "geojson"}],
            "annee_reference": "ANNEE_COMP",
            "filtre": {"ANNEE_COMP": r"^(19|20)\d\d$"},
            "champs": {
                # Début et fin de la section : 562 couples (route, PR de début)
                # distincts pour 563 sections.
                "identifiant": "{AXE} PR{PLOD}+{ABSD:03d}-PR{PLOF}+{ABSF:03d}",
                "nom": "LIBELLE",
                "axe": "AXE",                          # « 29_D0002 » → « D2 »
                "pr": "{PR_C}+{ABS_C:03d}",            # PR du point de comptage
                "sens": {"constante": "deux_sens"},
                "annee": "annee_reference",
                "tmja": "MJATV_N",
                "tmja_pl": "MJAPL_N",
                "pct_pl": "POURC_PL",
                "commune": "COMMUNE",
                "departement": {"constante": "29"},
                "gestionnaire": {"constante": "Département du Finistère"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"annee_comptage": "ANNEE_COMP", "tmja_n_moins_1": "MJATV_N1",
                             "evolution": "EVOL", "classe": "CLASSE"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Finistère, routes départementales : environ 400 sections comptées "
                    "de 2017 à 2025, trafic de l'année la plus récente"),
        territoire="D29",
        fiabilite="A",
        page="https://geobretagne.fr/datahub/dataset/00eee565-21c5-4a8a-bdba-d8358e3f067f",
        frequence="annuelle (couche mise à jour en place)",
        recensement="DEP-040|DG-5bfd56e39ce2e72188bea59b|DG-66993cb3b3f8a63fd98e70b0",
        remarques=("Une valeur par section : le TMJA de l'année N (la plus récente des années "
                   "de comptage), l'année où la section a été comptée dans extra ; les années "
                   "N-1 à N-5, non datées, ne sont pas reprises. Position au milieu de la "
                   "section. Mention obligatoire : « Source : Département du Finistère - "
                   "année »."),
    ),
)
