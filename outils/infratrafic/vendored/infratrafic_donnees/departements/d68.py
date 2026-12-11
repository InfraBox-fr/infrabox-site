"""
d68 — Haut-Rhin : comptages de la Collectivité européenne d'Alsace, par la
DREAL Grand Est.

Démarche CoMPTAGE, millésime 2025 (compilations.py), vérifiée le 10 décembre
2026 : 239 des 495 points de la CeA sont dans le Haut-Rhin (filtre sur le
code INSEE de la commune) ; voir d67.py. Un point de la CeA situé dans les
Vosges (D424, PR 0+89) n'est retenu par aucun des deux départements.
"""

from infratrafic_donnees.departements.compilations import grand_est

SOURCES = (
    grand_est("68", "Collectivité européenne d'Alsace", "CEA", insee="68",
              code="cea68-comptages-dreal",
              couverture="Haut-Rhin, routes de la Collectivité européenne d'Alsace : 239 points "
                         "de comptage (2024-2025)"),
)
