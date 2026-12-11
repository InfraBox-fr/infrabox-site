"""
d53 — Mayenne : compteurs de trafic des routes départementales.

Jeu « Compteurs de trafic routier sur les routes départementales »,
data.lamayenne.fr (Opendatasoft), Licence Ouverte v2.0, vérifié le
10 décembre 2026 (fiche, export entier, filtres côté serveur). Détail :
documentation/04_donnees/departements_ods2.md.

- Un enregistrement par compteur, avec son DERNIER comptage seulement
  (com_an, com_mjatv…) : l'historique se constitue dans la base, d'une
  collecte à l'autre. Le jeu « Sections de routes départementales selon le
  trafic » porte les mêmes valeurs sur des tronçons : le compteur, ponctuel,
  est préféré.
- Le jeu mêle au réseau départemental 13 compteurs de la N12 et 3 de l'A81
  (concédée) : le filtre côté serveur ne garde que les axes « 53_D… », pour
  que le type de réseau soit juste.
- « webtraffic » (identifiant du logiciel de comptage) vaut 0 pour un
  compteur : la station est le compteur repéré par sa route et son PR.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd53-comptages",
        nom="Compteurs de trafic routier sur les routes départementales (Mayenne)",
        fournisseur="Département de la Mayenne",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "data.lamayenne.fr",
            "jeu": "225300011_compteurs-trafic-routier-routes-departementales",
            # Routes départementales seulement : la N12 et l'A81 sont écartées.
            # ODSQL : « axe like '53_D%' » rendrait zéro ligne, sans erreur.
            "filtre": "startswith(axe, '53_D')",
            "champs": {
                # Pas de « nom » : l'assemblage le compose de l'axe et du PR.
                "identifiant": "{axe}-PR{plod}+{absd}",
                "position": "geo_point_2d",
                # « 53_D962 » : lu « D962 » (opendatasoft.axe_lisible).
                "axe": "axe",
                "pr": "{plod}+{absd:03d}",
                "sens": {"constante": "deux_sens"},
                "annee": "com_an",
                "tmja": "com_mjatv",
                "tmja_pl": "com_nbrepl",
                "pct_pl": "com_pl",                   # en %, 0 : PL non comptés
                "departement": {"constante": "53"},
                "gestionnaire": {"constante": "Département de la Mayenne"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"type_comptage": "com_type", "section": "com_sect01",
                             "id_webtrafic": "webtraffic"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Mayenne, routes départementales : 633 compteurs, dernier comptage de "
                    "chacun, 2011-2024"),
        territoire="D53",
        fiabilite="A",
        page="https://data.lamayenne.fr/explore/dataset/"
             "225300011_compteurs-trafic-routier-routes-departementales/",
        frequence=("annuelle : permanents chaque année, tournants tous les 2 ans, "
                   "temporaires tous les 3 à 6 ans"),
        recensement="DG-68817ce873d265ae219787a6|DEP-072",
        remarques=("Dernier comptage de chaque compteur seulement : l'historique s'accumule "
                   "dans la base à chaque collecte. N12 et A81 écartées par le filtre. "
                   "14 compteurs sans année (dont 9 à TMJA nul) ignorés ; part de PL nulle : "
                   "PL non comptés. Axe au format « 53_D962 »."),
    ),
)
