"""
d86 — Vienne : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Le Département a publié un TMJA 2019 sans licence (recensement DEP-108) ; la
DREAL Nouvelle-Aquitaine reprend ses comptages dans son observatoire des
trafics.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 53 points de
comptage, tous avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("86", "Département de la Vienne", "CD86", code="cd86-comptages-dreal",
                       couverture="Vienne, routes départementales : 53 points de comptage "
                                  "(TMJA 2024)"),
)
