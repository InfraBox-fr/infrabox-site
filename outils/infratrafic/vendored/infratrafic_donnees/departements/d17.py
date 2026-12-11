"""
d17 — Charente-Maritime : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Aucun jeu du Département au recensement ; la DREAL Nouvelle-Aquitaine
reprend ses comptages dans son observatoire des trafics.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 88 points de
comptage, 86 avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("17", "Département de la Charente-Maritime", "CD17",
                       code="cd17-comptages-dreal",
                       couverture="Charente-Maritime, routes départementales : 88 points de "
                                  "comptage (dernier TMJA de 2019 à 2024)"),
)
