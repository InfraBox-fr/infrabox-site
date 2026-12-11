"""
d93 — Seine-Saint-Denis : comptages du Département, par la DRIEAT Île-de-France.

Compilation de la DRIEAT, comptages 2022 à 2024 (compilations.py), vérifiée
le 10 décembre 2026 : 145 lignes sur les routes du Département (gvo
« CD93 ») : 137 postes du Département comptés en 2023, par sens, et 8 de la
DRIEAT en 2024.
"""

from infratrafic_donnees.departements.compilations import ile_de_france

SOURCES = (
    ile_de_france("93", "Département de la Seine-Saint-Denis", "CD93", code="cd93-comptages-drieat",
                  couverture="Seine-Saint-Denis, routes départementales : 145 postes et sens de "
                             "comptage (2023-2024)"),
)
