"""
d55 — Meuse : comptages du Département, par la DREAL Grand Est.

Le Département publie ses comptages sans licence (recensement DEP-074) ; la
DREAL Grand Est les republie sous Licence Ouverte 2.0 dans la démarche
CoMPTAGE (compilations.py), millésime 2025, vérifiée le 10 décembre 2026.

- 56 points de comptage temporaires, avec TMJA PL ; pas de TMJA 2024.
- Aucun PR : la station est repérée par sa route et les coordonnées du
  compteur (uniques), et nommée par sa route et sa commune.
"""

from infratrafic_donnees.departements.compilations import grand_est

SOURCES = (
    grand_est("55", "Département de la Meuse", "CD55", code="cd55-comptages-dreal",
              identifiant="{ROUTE} {X_CPT} {Y_CPT}", nom="{ROUTE} {NOM_COM_M}",
              couverture="Meuse, routes départementales : 56 points de comptage (2025)",
              remarques="Pas de PR : station repérée par la route et les coordonnées du compteur."),
)
