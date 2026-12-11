"""
d14.py — Calvados : comptages routiers du Département, en GeoJSON.

Un fichier unique, régénéré par le Département (data.calvados.fr, référencé
sur data.gouv.fr), Licence Ouverte 2.0 : 14 621 comptages de 1991 à 2025, un
par ligne, repérés par route et PR (« plod », « absd »), points en WGS84. Un
poste compté plusieurs fois la même année a plusieurs lignes (dates
différentes) : elles sont moyennées.

Vérifié le 10 décembre 2026 (fichier du 8 décembre 2026). Détail, pièges et
chiffres : documentation/04_donnees/departements_fichiers.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd14-comptages",
        nom="Comptages routiers TMJA (Calvados)",
        fournisseur="Département du Calvados",
        adaptateur="fichier",
        parametres={
            "fichiers": [{"datagouv": "61976bb4e5cfa23a245506d2",
                          "ressource": {"format": "geojson"}}],
            "filtre": {
                # Routes départementales seules (le fichier compte aussi des
                # bretelles « B_… », des nationales et des autoroutes).
                "axe": r"^D\d",
                # 52 comptages ne portent que sur un sens (l'autre vaut 0 ou
                # rien) : leur total sous-estime le trafic de la route, ils sont
                # écartés. Les 98 comptages anciens sans détail par sens (les
                # deux à 0, total renseigné) restent.
                "{comptage1}|{comptage2}": r"^([1-9][\d.]*\|[1-9][\d.]*|0?\|0?)?$",
                "plod": r"^\d",                 # 9 lignes sans PR ni position
            },
            "champs": {
                "identifiant": "{axe}-PR{plod}+{absd:03d}",
                "axe": "axe",
                "pr": "{plod}+{absd:03d}",
                "sens": {"constante": "deux_sens"},
                # « annee » est vide sur deux lignes récentes : la date du
                # comptage (« 18/02/2025 ») la donne alors.
                "annee": "{annee} {datecomp}",
                "tmja": "totcompt",
                "tmja_pl": "totpl",
                "pct_pl": "totpourcpl",
                "departement": {"constante": "14"},
                "gestionnaire": {"constante": "Département du Calvados"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"date_comptage": "datecomp", "tmja_sens_1": "comptage1",
                             "tmja_sens_2": "comptage2", "classe_trafic": "classe_trafic"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Calvados, routes départementales : environ 10 900 postes de comptage, "
                    "1991-2025"),
        territoire="D14",
        fiabilite="A",
        page="https://www.data.gouv.fr/datasets/61976bb4e5cfa23a245506d2/",
        frequence="fichier régénéré par le Département (plusieurs fois par mois)",
        recensement="DEP-018|DG-61976bb4e5cfa23a245506d2",
        remarques=("Un comptage par ligne, deux sens cumulés ; part de PL publiée. Plusieurs "
                   "comptages d'un poste la même année : moyenne (détail dans extra). "
                   "Comptages d'un seul sens écartés. Points en WGS84."),
    ),
)
