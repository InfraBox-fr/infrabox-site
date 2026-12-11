"""
d24 — Dordogne : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Le service ArcGIS du Département (Licence Ouverte, recensement DEP-032) ne
répond plus depuis une migration ; la DREAL Nouvelle-Aquitaine reprend ses
comptages dans son observatoire des trafics.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 72 points de
comptage, 70 avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("24", "Département de la Dordogne", "CD24", code="cd24-comptages-dreal",
                       couverture="Dordogne, routes départementales : 72 points de comptage "
                                  "(dernier TMJA de 2019 à 2024)"),
)
