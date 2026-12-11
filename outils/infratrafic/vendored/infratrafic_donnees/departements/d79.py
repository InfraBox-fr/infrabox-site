"""
d79 — Deux-Sèvres : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Aucun jeu du Département au recensement ; la DREAL Nouvelle-Aquitaine
reprend ses comptages dans son observatoire des trafics. Le Département compte
la plupart de ses points par roulement, d'où la couche 2019-2023 (dernier
comptage en 2022 pour 53 points, en 2021 pour 62, en 2019 pour 51). 59 points
de la couche 2024 n'ont aucune valeur, ni en 2024 ni avant ; 51 points ne sont
que dans la couche 2019-2023 ; 2 points hors convention sont écartés.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 205 points de
comptage, 38 avec un TMJA 2024, un avec un TMJA 2023.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("79", "Département des Deux-Sèvres", "CD79", code="cd79-comptages-dreal",
                       couverture="Deux-Sèvres, routes départementales : 205 points de comptage "
                                  "(dernier TMJA de 2019 à 2024)"),
)
