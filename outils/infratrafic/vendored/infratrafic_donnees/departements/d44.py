"""
d44 — Loire-Atlantique : jeu « Trafic des routes départementales de
Loire-Atlantique » du portail OpenDataSoft du Département
(data.loire-atlantique.fr).

Vérifié sur le service le 10 décembre 2026 : 1 921 lignes, une par section et
par année, de 2013 à 2025 (2020 absente) ; de 32 à 43 stations permanentes et de
106 à 155 points tournants par an. TMJA et TMJO (jours ouvrés), tous véhicules et PL,
à l'année et par trimestre.
Détail et pièges : documentation/04_donnees/departements_ods1.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd44-comptages",
        nom="Trafic des routes départementales de Loire-Atlantique",
        fournisseur="Département de Loire-Atlantique",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "data.loire-atlantique.fr",
            "jeu": "224400028_trafic-routes-departementales-de-loire-atlantique",
            # « 442137.0 » est l'année 2016 de la station permanente « 44 2137.0 »
            # (Saint-Brevin), l'espace en moins : lue telle quelle, elle ferait une
            # seconde station au même point. Écartée ; si le producteur corrige
            # l'identifiant, l'enregistrement revient sous le bon.
            "filtre": "id != '442137.0'",
            "champs": {
                # « id » : identifiant de la section comptée, stable d'une année
                # à l'autre. Le compteur, lui, se déplace dans la section d'une
                # campagne à l'autre : la position est celle de l'année la plus
                # récente.
                "identifiant": "id",
                "nom": "{section}, PR {prd}+{abd:0>3} à {prf}+{abf:0>3}",
                "position": "localisation",
                "axe": "route",                       # « 44 D0723 » → D723
                "pr": "{pr_p:.0f}+{abs_p:03.0f}",     # PR de pose du compteur
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "tmja_tv",
                "tmjo": "tmjo_tv",
                "tmja_pl": "tmja_pl",
                "pct_pl": "p_pl_ja",                  # fraction (0,0468)
                "commune": "commune",
                "departement": {"constante": "44"},
                "gestionnaire": {"constante": "Département de Loire-Atlantique"},
                "type_reseau": {"constante": "departemental"},
            },
            "unite_pct_pl": "fraction",
            # Une section a, une année, un comptage permanent et un tournant.
            "priorite": {"champ": "types_comptages", "ordre": ["PERMANENTS", "TOURNANTS"]},
            # Pas de grandeur trimestrielle ni de TMJO PL dans le pivot.
            "champs_extra": {"type_comptage": "types_comptages", "section": "section",
                             "tmja_t1": "tmja_tv_t1", "tmja_t2": "tmja_tv_t2",
                             "tmja_t3": "tmja_tv_t3", "tmja_t4": "tmja_tv_t4",
                             "tmjo_pl": "tmjo_pl"},
        },
        # « Licence Ouverte-LO » sur la fiche, avec un lien vers la Licence
        # Ouverte v2.0 d'Etalab.
        licence="Licence Ouverte-LO",
        couverture=("Loire-Atlantique, routes départementales : 530 sections, 2013-2025 "
                    "(2020 absente)"),
        territoire="D44",
        fiabilite="A",
        page="https://data.loire-atlantique.fr/explore/dataset/"
             "224400028_trafic-routes-departementales-de-loire-atlantique/",
        frequence="annuelle (l'année précédente, mise à jour au printemps)",
        recensement="DEP-060|DG-5e6866ea9ce2e71987f4c8b2",
        remarques=("Section comptée, position du compteur de l'année la plus récente (il "
                   "change de place dans la section d'une campagne à l'autre). TMJA, TMJO et "
                   "PL ; trimestres dans extra. Une station permanente et des points tournants "
                   "sur la même section ont des identifiants distincts. 2020 absente. "
                   "Enregistrement « 442137.0 » (2016, identifiant mal saisi) écarté."),
    ),
)
