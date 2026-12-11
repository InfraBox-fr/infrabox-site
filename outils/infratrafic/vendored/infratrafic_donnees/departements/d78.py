"""
d78 — Yvelines : comptages de l'EPI 78-92, par la DRIEAT Île-de-France.

Les routes départementales des Yvelines et des Hauts-de-Seine sont gérées par
l'établissement public interdépartemental Yvelines – Hauts-de-Seine (EPI
78-92). Compilation de la DRIEAT, comptages 2022 à 2024 (compilations.py),
vérifiée le 10 décembre 2026 : 350 lignes dans les Yvelines (gvo
« EPI78-92 »), dont des postes comptés par le Département des Hauts-de-Seine
(RD 186 à Chatou) et 8 par la DRIEAT.

- La route manque pour 287 lignes : l'identifiant de poste de l'EPI la
  porte (« RD_007_PR_0_300 »), d'où l'axe lu sur la route, sinon sur cet
  identifiant (D7), et un nom qui le reprend.
- Les Hauts-de-Seine gardent leur propre source (d92.py) ; leurs lignes de la
  compilation ne sont pas reprises.
"""

from infratrafic_donnees.departements.compilations import ile_de_france

SOURCES = (
    ile_de_france("78", "EPI Yvelines – Hauts-de-Seine", "EPI78-92", code="epi78-comptages-drieat",
                  axe="{route_ou_r} {id_court}", nom="{route_ou_r} {id_court} {commune}",
                  couverture="Yvelines, routes départementales : 350 postes et sens de comptage "
                             "(2022-2024)",
                  remarques="Axe tiré de l'identifiant de poste de l'EPI quand la route manque."),
)
