"""
d38 — Isère : jeu « Trafics routiers sur la voirie départementale de l'Isère »
du portail OpenDataSoft du Département (opendata.isere.fr).

Vérifié sur le service le 10 décembre 2026. Le jeu réunit les cartes des
trafics publiées de 2009 à 2022 (« Carte 2009 »… « Carte 2022 », ni 2020 ni
2021) : 6 928 sections, dont des autoroutes, des routes nationales et des routes
des départements voisins. Une carte reprend pour chaque section la dernière
mesure disponible, souvent ancienne ; l'année de la mesure n'est publiée
(annee_ref_tv) que dans les cartes 2019 et 2022. On ne lit donc que ces
mesures datées, sur les routes départementales de l'Isère (filtre côté
serveur) : la mesure prend son année réelle, la carte va dans extra.
Détail et pièges : documentation/04_donnees/departements_ods1.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd38-comptages",
        nom="Trafics routiers sur la voirie départementale de l'Isère",
        fournisseur="Département de l'Isère",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "opendata.isere.fr",
            "jeu": "d38_reseau_routier_trafic",
            # Mesures datées seulement, et routes « D… » seulement (ni A, ni N,
            # ni « 26_D518 » et autres routes des départements voisins).
            "filtre": "annee_ref_tv is not null and startswith(route, 'D')",
            "champs": {
                # « id » change à chaque carte : la station est la section,
                # route et PR de début et de fin (identiques d'une carte à
                # l'autre, même géométrie).
                "identifiant": "{route}-PR{prd}+{abd:03.0f}-PR{prf}+{abf:03.0f}",
                "nom": "{route} du PR {prd}+{abd:03.0f} au PR {prf}+{abf:03.0f}",
                "position": "geo_point_2d",          # centre de la section
                "axe": "route",
                "pr": "{prd}+{abd:03.0f}",
                "sens": {"constante": "deux_sens"},  # « tous sens confondus » (fiche)
                "annee": "annee_ref_tv",              # année de la mesure, pas de la carte
                "tmja": "tmja_tv",
                "tmja_pl": "tmj_pl",
                "pct_pl": "pourc_pl",                 # en %
                "departement": {"constante": "38"},
                "gestionnaire": {"constante": "Département de l'Isère"},
                "type_reseau": {"constante": "departemental"},
            },
            # La part de PL a sa propre année de mesure (annee_ref_pl), parfois
            # antérieure d'un à deux ans à celle du TMJA : gardée dans extra.
            "champs_extra": {"carte": "carte_trafic", "annee_mesure_pl": "annee_ref_pl",
                             "origine": "source", "station_permanente": "id_station_permanente",
                             "enquete_ponctuelle": "id_enquete_ponctuelle"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Isère, routes départementales : 866 sections, mesures 2010-2023 "
                    "(cartes des trafics 2019 et 2022)"),
        territoire="D38",
        fiabilite="B",
        page="https://opendata.isere.fr/explore/dataset/d38_reseau_routier_trafic/",
        frequence="carte des trafics, irrégulière (dernière : 2022)",
        recensement="DEP-058|DG-652494df37fdfb8e4c6e33b0",
        remarques=("Section de route, TMJA presque toujours arrondi à la centaine (valeur de "
                   "carte) et part de PL quand elle est publiée (283 lignes sur 1 398). Une "
                   "mesure reprise par les deux cartes est regroupée (valeurs égales, une seule "
                   "paire diffère). Cartes 2009 à 2018 non lues : mesures sans année. 139 "
                   "sections comptées par la métropole de Grenoble (extra « origine » : METRO)."),
    ),
)
