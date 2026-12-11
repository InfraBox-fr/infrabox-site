"""
d88 — Vosges : comptages du Département, par la DREAL Grand Est.

Le Département publie ses comptages sans licence (recensement DEP-109 et
DEP-110) ; la DREAL Grand Est les republie sous Licence Ouverte 2.0 dans la
démarche CoMPTAGE (compilations.py), millésime 2025, vérifiée le 10 décembre
2026.

- 354 points (26 permanents), avec TMJA PL ; TMJA 2024 pour 340.
- Aucun PR. Cinq paires de points partagent les coordonnées déclarées du
  compteur, avec des TMJA différents (D266 à Mattaincourt : 902 et 5 130) :
  la station est repérée par sa route et la position recalée par la DREAL
  sur la BD TOPO (X_BD, Y_BD), unique ; nommée par sa route et sa commune.
"""

from infratrafic_donnees.departements.compilations import grand_est

SOURCES = (
    grand_est("88", "Département des Vosges", "CD88", code="cd88-comptages-dreal",
              identifiant="{ROUTE} {X_BD} {Y_BD}", nom="{ROUTE} {NOM_COM_M}",
              couverture="Vosges, routes départementales : 354 points de comptage (2024-2025)",
              remarques="Pas de PR : station repérée par la route et sa position recalée."),
)
