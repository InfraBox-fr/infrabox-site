"""
d08 — Ardennes : comptages du Département, par la DREAL Grand Est.

Démarche CoMPTAGE, millésime 2025 (compilations.py), vérifiée le 10 décembre
2026 : 182 points de comptage temporaires, tous avec route, PR et TMJA PL ;
pas de TMJA 2024. Le Département ne publie pas ses comptages lui-même.
"""

from infratrafic_donnees.departements.compilations import grand_est

SOURCES = (
    grand_est("08", "Département des Ardennes", "CD08", code="cd08-comptages-dreal",
              couverture="Ardennes, routes départementales : 182 points de comptage (2025)"),
)
