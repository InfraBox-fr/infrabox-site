"""
d49 — Maine-et-Loire : jeu « Compteurs routier en Maine-et-Loire » du portail
OpenDataSoft du Département (data.maine-et-loire.fr).

Vérifié sur le service le 10 décembre 2026 : 696 compteurs, un enregistrement
chacun, son dernier comptage (2023 à 2025) ; 48 compteurs sans comptage.
L'historique se construit au fil des collectes (identifiant de compteur
stable). Le jeu voisin « Niveau de trafic des routes départementales » ne donne
que des classes de trafic (« 1 000 à 1 500 »), pas de valeur : non branché.
Détail et pièges : documentation/04_donnees/departements_ods1.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd49-comptages",
        nom="Compteurs routiers en Maine-et-Loire",
        fournisseur="Département de Maine-et-Loire",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "data.maine-et-loire.fr",
            "jeu": "224900019_compteurs-routier-en-maine-et-loire",
            "champs": {
                "identifiant": "id_compteur",
                # « plod » vaut « PR 11 » : il ne peut pas servir de PR (l'écran
                # afficherait « PR PR 11+000 ») ; il passe dans le nom.
                "nom": "{commune} ({plod}+{absd:0>3})",
                "position": "geo_point_2d",
                "axe": "axe",                         # « 49 D0007 » → D7
                "sens": {"constante": "deux_sens"},
                "annee": "annee_comptage",            # texte
                "tmja": "moyenne",                    # texte, entier
                "pct_pl": "pourcentage_pl",           # texte, en %
                "commune": "commune",
                "departement": {"constante": "49"},
                "gestionnaire": {"constante": "Département de Maine-et-Loire"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"nature_comptage": "nature_comptage",
                             "type_compteur": "type_compteur"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Maine-et-Loire, routes départementales : 648 compteurs, dernier comptage "
                    "de chaque compteur (2023-2025)"),
        territoire="D49",
        fiabilite="A",
        page="https://data.maine-et-loire.fr/explore/dataset/"
             "224900019_compteurs-routier-en-maine-et-loire/",
        frequence="annuelle (dernier comptage de chaque compteur)",
        recensement="DEP-066|DG-64890388aa02295bf91c70c8",
        remarques=("Un enregistrement par compteur, son dernier comptage. 57 stations "
                   "permanentes (2025), compteurs à tubes ou à boucles. « Comptage actualisé » "
                   "(238 compteurs, tous datés 2023, la fiche ne le définit pas) : sans doute "
                   "un comptage antérieur recalé sur 2023 ; la nature reste dans extra. Part "
                   "de PL « 0 » : non comptés (46, presque tous « actualisés »)."),
    ),
)
