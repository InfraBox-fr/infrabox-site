"""
d54 — Meurthe-et-Moselle : comptages du Département, par la DREAL Grand Est.

Démarche CoMPTAGE, millésime 2025 (compilations.py), vérifiée le 10 décembre
2026 : 564 points (44 permanents), TMJA PL et PL des jours ouvrés pour tous,
TMJA 2024 pour 190.

- Routes écrites sur quatre chiffres (« D0603 ») : lues D603.
- 8 points sur des voies communales (« VC_344515 »), gardés.
- 11 points tombent hors du département (routes frontalières) : gardés, le
  gestionnaire est le Département.
- Un point compté deux fois (D90, PR 19+050, mêmes coordonnées) : les deux
  valeurs sont moyennées, avec un avertissement à la collecte.
"""

from infratrafic_donnees.departements.compilations import grand_est

SOURCES = (
    grand_est("54", "Département de Meurthe-et-Moselle", "CD54", code="cd54-comptages-dreal",
              couverture="Meurthe-et-Moselle, routes départementales : 564 points de comptage "
                         "(2024-2025)"),
)
