"""
d72 — Sarthe : trafic moyen journalier annuel des routes départementales.

Jeu « Le trafic moyen journalier annuel en Sarthe », data.sarthe.fr
(Opendatasoft), Licence Ouverte v2.0, vérifié le 10 décembre 2026. Détail :
documentation/04_donnees/departements_ods2.md.

- Un enregistrement par point de comptage, avec son DERNIER comptage
  (annee, tv_last, pl_last, part_pl_la) : l'historique se constitue dans la
  base, d'une collecte à l'autre.
- part_pl_la est une FRACTION (0,031), alors que part_pl (colonnes « 2016 »)
  est en % : réglage unite_pct_pl.
- Pas d'identifiant : loc_txt (« 72_D0012 : Au 12+701 », route et PR) est
  unique et sert d'identifiant comme de nom. Pas de PR à part.
- tv_2016, pl_2016 : valeurs de 2016 publiées à côté du dernier comptage ; sur
  les 86 points comptés en 2016, elles diffèrent du comptage de cette année-là
  pour 39 : sens non documenté, gardées dans extra sans interprétation.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd72-comptages",
        nom="Trafic moyen journalier annuel en Sarthe",
        fournisseur="Département de la Sarthe",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "data.sarthe.fr",
            "jeu": "227200029_trafic-moyen-journalier-annuel",
            "champs": {
                "identifiant": "loc_txt",
                "nom": "loc_txt",
                "position": "geo_point_2d",
                # « 72_D0323 » : lu « D323 » (opendatasoft.axe_lisible).
                "axe": "rd",
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "tv_last",
                "tmja_pl": "pl_last",
                "pct_pl": "part_pl_la",               # fraction
                "departement": {"constante": "72"},
                "gestionnaire": {"constante": "Département de la Sarthe"},
                "type_reseau": {"constante": "departemental"},
            },
            "unite_pct_pl": "fraction",
            "champs_extra": {"type_comptage": "comptage", "tv_2016": "tv_2016",
                             "pl_2016": "pl_2016"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Sarthe, routes départementales : 1 441 points, dernier comptage de "
                    "chacun, 1991-2025"),
        territoire="D72",
        fiabilite="A",
        page="https://data.sarthe.fr/explore/dataset/227200029_trafic-moyen-journalier-annuel/",
        frequence="annuelle",
        recensement="DG-68d6684e372546ccfac0bcdc|DEP-090",
        remarques=("Dernier comptage de chaque point seulement (ponctuels, tournants, "
                   "permanents) : l'historique s'accumule dans la base à chaque collecte. "
                   "26 points sans route renseignée (elle reste lisible dans le nom). "
                   "Axe au format « 72_D0323 »."),
    ),
)
