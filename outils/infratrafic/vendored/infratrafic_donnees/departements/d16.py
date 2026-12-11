"""
d16 — Charente : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Le Département publie ses comptages sans licence (recensement DEP-021) ; la DREAL
Nouvelle-Aquitaine les reprend dans son observatoire des trafics.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 63 points de
comptage, tous avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("16", "Département de la Charente", "CD16", code="cd16-comptages-dreal",
                       couverture="Charente, routes départementales : 63 points de comptage "
                                  "(TMJA 2024)"),
)
