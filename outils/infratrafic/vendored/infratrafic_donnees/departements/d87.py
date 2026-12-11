"""
d87 — Haute-Vienne : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Aucun jeu du Département au recensement ; la DREAL Nouvelle-Aquitaine
reprend ses comptages dans son observatoire des trafics. Les comptages de
Limoges Métropole (voies communales) n'y sont pas retenus.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 25 points de
comptage, 22 avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("87", "Département de la Haute-Vienne", "CD87", code="cd87-comptages-dreal",
                       couverture="Haute-Vienne, routes départementales : 25 points de comptage "
                                  "(dernier TMJA de 2019 à 2024)"),
)
