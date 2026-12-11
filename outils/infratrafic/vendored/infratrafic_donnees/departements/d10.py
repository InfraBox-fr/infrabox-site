"""
d10 — Aube : comptages du Département, par la DREAL Grand Est.

Démarche CoMPTAGE, millésime 2025 (compilations.py), vérifiée le 10 décembre
2026 : 16 stations permanentes seulement, avec route, PR, TMJA PL, et le TMJA
de 2024. Le Département ne publie pas ses comptages lui-même.
"""

from infratrafic_donnees.departements.compilations import grand_est

SOURCES = (
    grand_est("10", "Département de l'Aube", "CD10", code="cd10-comptages-dreal",
              couverture="Aube, routes départementales : 16 stations permanentes (2024-2025)"),
)
