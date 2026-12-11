"""
d23 — Creuse : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Aucun jeu du Département au recensement ; la DREAL Nouvelle-Aquitaine
reprend ses comptages dans son observatoire des trafics.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 55 points de
comptage, tous avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("23", "Département de la Creuse", "CD23", code="cd23-comptages-dreal",
                       couverture="Creuse, routes départementales : 55 points de comptage "
                                  "(TMJA 2024)"),
)
