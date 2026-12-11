"""
d67 — Bas-Rhin : comptages de la Collectivité européenne d'Alsace, par la
DREAL Grand Est.

La CeA gère les routes des deux départements alsaciens depuis 2021, autoroutes
non concédées A35 et A36 comprises. Démarche CoMPTAGE, millésime 2025
(compilations.py), vérifiée le 10 décembre 2026 : 495 points pour la CeA, dont
255 dans le Bas-Rhin (filtre sur le code INSEE de la commune). Les jeux du
Bas-Rhin d'avant la CeA (millésimes 2014 à 2019 sur data.gouv.fr) ne sont pas
branchés : trop anciens.
"""

from infratrafic_donnees.departements.compilations import grand_est

SOURCES = (
    grand_est("67", "Collectivité européenne d'Alsace", "CEA", insee="67",
              code="cea67-comptages-dreal",
              couverture="Bas-Rhin, routes de la Collectivité européenne d'Alsace : 255 points "
                         "de comptage (2024-2025)"),
)
