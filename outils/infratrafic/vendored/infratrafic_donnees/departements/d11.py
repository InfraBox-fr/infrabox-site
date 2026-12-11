"""
d11 — Aude : deux jeux du portail OpenDataSoft du Département (opendata.aude.fr).

Vérifiés sur le service le 10 décembre 2026 (fiche, champs, licence, export
complet). Les deux jeux se complètent :
- sections de comptage : 109 sections du réseau structurant (41 routes), une
  mesure par année de 2014 à 2025 (millésime 2018 partiel : 43 sections) ;
- comptages ponctuels : 1 035 points de comptage temporaire sur 205 routes,
  presque tous comptés une seule fois entre 2015 et 2025 ; 347 d'entre eux
  tombent dans une section comptée.
Détail et pièges : documentation/04_donnees/departements_ods1.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

_MOIS = ("janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout",
         "septembre", "octobre", "novembre", "decembre")

SOURCES = (
    SourceParametree(
        code="cd11-comptages-sections",
        nom="Comptages routiers sur section de voirie départementale de l'Aude",
        fournisseur="Département de l'Aude",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "opendata.aude.fr",
            "jeu": "cd11_comptage_sections",
            "champs": {
                # Numéro de section du Département : le même de 2014 à 2025,
                # pour la même route et les mêmes PR.
                "identifiant": "section_indice",
                "nom": "{route}, PR {prd}+{abd:03.0f} à {prf}+{abf:03.0f}",
                "position": "geo_point_2d",          # centre de la section
                "axe": "route",                       # « 11 D6113 » → D6113
                "pr": "{prd}+{abd:03.0f}",
                "sens": "sens",                       # « 3 » partout : les deux sens
                "annee": "annee_comptage",
                "tmja": "mja",
                "pct_pl": "poids_lourds",             # en %
                "departement": {"constante": "11"},
                "gestionnaire": {"constante": "Département de l'Aude"},
                "type_reseau": {"constante": "departemental"},
            },
            # Moyennes mensuelles : pas de grandeur du pivot pour elles. Un mois
            # à 0 n'a pas été compté : les douze pour 17 sections chaque année,
            # quelques-uns pour 91 sections en 2019, 2021, 2022 et 2024.
            "champs_extra": {f"mja_{m}": m for m in _MOIS},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture="Aude, routes départementales : 109 sections, 2014-2025",
        territoire="D11",
        fiabilite="A",
        page="https://opendata.aude.fr/explore/dataset/cd11_comptage_sections/",
        frequence="annuelle",
        recensement="DEP-014|DG-60e8541f9ebfcf3bc8decb07|DG-6a1cccf369cdf0c82687dac8",
        remarques=("Section de route (numéro du Département), TMJA deux sens et part de PL ; "
                   "position au centre de la section. Moyennes mensuelles dans extra (0 = mois "
                   "non compté). Millésime 2018 partiel (43 sections sur 109). Export lourd "
                   "(21 Mo, géométries des sections)."),
    ),
    SourceParametree(
        code="cd11-comptages-ponctuels",
        nom="Comptages routiers ponctuels sur la voirie départementale de l'Aude",
        fournisseur="Département de l'Aude",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "opendata.aude.fr",
            "jeu": "cd11_comptages_routiers_ponctuels",
            "champs": {
                # Pas d'identifiant de point. Route et PR (prd/abd) : un même
                # point garde la même position (23 m au plus) d'une campagne à
                # l'autre. Le doublet prv/abv, lui, met à 0+000 deux points de
                # la D4 distants de 880 m.
                "identifiant": "{route}-PR{prd}+{abd:03.0f}",
                "nom": "nom_station",
                "position": "geo_point_2d",
                "axe": "route",
                "pr": "{prd}+{abd:03.0f}",
                "sens": {"constante": "deux_sens"},
                "annee": "annee_comptage",
                "tmja": "mja",
                "pct_pl": "poids_lourds",             # en %
                "departement": {"constante": "11"},
                "gestionnaire": {"constante": "Département de l'Aude"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"type_station": "type_station"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Aude, routes départementales : 1 035 points de comptage temporaire, "
                    "2015-2025"),
        territoire="D11",
        fiabilite="A",
        page="https://opendata.aude.fr/explore/dataset/cd11_comptages_routiers_ponctuels/",
        frequence="annuelle",
        recensement="DEP-015|DG-60e8541e9ebfcf3bc8decb06|DG-6a1ccce069cdf0c82687dac7",
        remarques=("Comptages temporaires (« Tmp »), le plus souvent une seule campagne par "
                   "point. 15 points comptés deux fois la même année, parfois du simple au "
                   "double sur le littoral (campagnes d'été et d'hiver, sans date dans le "
                   "jeu) : moyennés, valeurs dans extra. Sens non publié : TMJA lus deux "
                   "sens confondus."),
    ),
)
