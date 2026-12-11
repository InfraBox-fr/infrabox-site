"""
d40 — Landes : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Aucun jeu du Département au recensement ; la DREAL Nouvelle-Aquitaine
reprend ses comptages dans son observatoire des trafics.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 53 points de
comptage, 49 avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("40", "Département des Landes", "CD40", code="cd40-comptages-dreal",
                       couverture="Landes, routes départementales : 53 points de comptage "
                                  "(dernier TMJA de 2019 à 2024)"),
)
