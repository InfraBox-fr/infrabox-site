"""
d77 — Seine-et-Marne : comptages du Département, par la DRIEAT Île-de-France.

Le Département publie ses comptages sans licence (recensement DEP-103) ; la
DRIEAT les republie sous Licence Ouverte 2.0 dans sa compilation des
comptages 2022 à 2024 (compilations.py), vérifiée le 10 décembre 2026.

- 277 lignes sur les routes du Département (gvo « CD77 ») : 273 postes du
  Département comptés en 2023, par sens, et 4 de la DRIEAT en 2024.
- Une station par poste et par sens, avec le libellé du sens (« Vers A4 ») ;
  TMJA, TMJO, TMJA PL et part de PL.
"""

from infratrafic_donnees.departements.compilations import ile_de_france

SOURCES = (
    ile_de_france("77", "Département de Seine-et-Marne", "CD77", code="cd77-comptages-drieat",
                  couverture="Seine-et-Marne, routes départementales : 277 postes et sens de "
                             "comptage (2023-2024)"),
)
