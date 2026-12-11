"""
d22.py — Côtes-d'Armor : points de comptage du réseau départemental, un jeu
par année (2023, 2024, 2025).

Plateforme Datarmor du Département (data-fair), référencée sur data.gouv.fr
sous la licence « fr-lo » (Licence Ouverte 1.0). Chaque année est un jeu à
part, dont la ressource « Fichier geojson » est l'export de la plateforme :
points en Lambert-93, TMJA et PL des deux sens et de chaque sens. Le nom de
section (« D768.04_Andel ») est stable d'une année à l'autre : il sert
d'identifiant de station.

Les millésimes 2019-2022 (intérêt B, sections sans point) et 2010-2015 ne sont
pas branchés. Vérifié le 10 décembre 2026. Détail, pièges et chiffres :
documentation/04_donnees/departements_fichiers.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

# Jeu de data.gouv.fr de chaque année.
_JEUX = {2023: "6a4cb95b903c92a776615980", 2024: "6a4cacb87de45c46c79ec4c0",
         2025: "6a4bac376d6a3c5bb053be4b"}

SOURCES = (
    SourceParametree(
        code="cd22-comptages",
        nom="Trafic routier aux points de comptage (Côtes-d'Armor)",
        fournisseur="Département des Côtes-d'Armor",
        adaptateur="fichier",
        parametres={
            "fichiers": [{"datagouv": jeu, "ressource": {"format": "geojson"}, "annee": annee}
                         for annee, jeu in sorted(_JEUX.items())],
            # Routes départementales : les voies communales (« VC… ») et les
            # bretelles d'échangeur (« E222-10D »…, un seul sens) sont écartées.
            "filtre": {"axe": r"^D\d"},
            "champs": {
                "identifiant": "nom_section",
                "nom": "nom_section",
                "axe": "axe",
                "pr": "{plod}+{absd:03d}",          # 2025 seulement
                "sens": {"constante": "deux_sens"},
                "annee": "annee_trafic",
                "tmja": "TMJA",
                "tmja_pl": "TMJA_pl",
                "pct_pl": "pc_pl",
                "commune": "commune",
                "departement": {"constante": "22"},
                "gestionnaire": {"constante": "Département des Côtes-d'Armor"},
                "type_reseau": {"constante": "departemental"},
            },
            # Un poste permanent l'emporte sur un comptage tournant, lui-même
            # sur un comptage exceptionnel, la même année.
            "priorite": {"champ": "type_compteur", "ordre": ["Permanent", "Tournant",
                                                            "Exceptionnel"]},
            "champs_extra": {"type_compteur": "type_compteur",
                             "tmja_sens_1": "tmja_tv_sens_1", "tmja_sens_2": "tmja_tv_sens_2",
                             "tmja_pl_sens_1": "tmja_pl_sens_1",
                             "tmja_pl_sens_2": "tmja_pl_sens_2"},
        },
        licence="Licence Ouverte v1.0 (Etalab, « fr-lo » sur data.gouv.fr)",
        couverture=("Côtes-d'Armor, routes départementales : environ 230 à 250 points de "
                    "comptage par an, 2023-2025"),
        territoire="D22",
        fiabilite="A",
        page="https://www.data.gouv.fr/datasets/6a4bac376d6a3c5bb053be4b/",
        frequence="annuelle (un jeu par année)",
        recensement=("DEP-028|DG-6a4cb95b903c92a776615980|DG-6a4cacb87de45c46c79ec4c0|"
                     "DG-6a4bac376d6a3c5bb053be4b"),
        remarques=("Trois jeux annuels lus ensemble. TMJA et PL deux sens, part de PL "
                   "publiée ; valeurs de chaque sens dans extra. Comptage permanent prioritaire "
                   "sur le tournant puis l'exceptionnel la même année. Voies communales et "
                   "bretelles d'échangeur écartées. Points en Lambert-93. Un nouveau millésime "
                   "est un jeu à ajouter à la liste."),
    ),
)
