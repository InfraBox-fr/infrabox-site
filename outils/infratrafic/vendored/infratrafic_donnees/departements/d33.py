"""
d33 — Gironde : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Le Département publie ses comptages sans licence (recensement DEP-045 à
DEP-049) ; la DREAL Nouvelle-Aquitaine les reprend dans son observatoire des
trafics. Les comptages de Bordeaux Métropole (voies communales) n'y sont pas
retenus.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 76 points de
comptage, tous avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("33", "Département de la Gironde", "CD33", code="cd33-comptages-dreal",
                       couverture="Gironde, routes départementales : 76 points de comptage "
                                  "(TMJA 2024)"),
)
