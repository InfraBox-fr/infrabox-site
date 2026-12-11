"""
d19 — Corrèze : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Aucun jeu du Département au recensement ; la DREAL Nouvelle-Aquitaine
reprend ses comptages dans son observatoire des trafics.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 53 points de
comptage, 33 avec un TMJA 2024, 20 avec un TMJA 2023.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("19", "Département de la Corrèze", "CD19", code="cd19-comptages-dreal",
                       couverture="Corrèze, routes départementales : 53 points de comptage "
                                  "(dernier TMJA de 2019 à 2024)"),
)
