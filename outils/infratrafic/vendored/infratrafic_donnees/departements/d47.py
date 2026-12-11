"""
d47 — Lot-et-Garonne : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Aucun jeu du Département au recensement ; la DREAL Nouvelle-Aquitaine
reprend ses comptages dans son observatoire des trafics.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 43 points de
comptage, 42 avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("47", "Département de Lot-et-Garonne", "CD47", code="cd47-comptages-dreal",
                       couverture="Lot-et-Garonne, routes départementales : 43 points de comptage "
                                  "(dernier TMJA de 2019 à 2024)"),
)
