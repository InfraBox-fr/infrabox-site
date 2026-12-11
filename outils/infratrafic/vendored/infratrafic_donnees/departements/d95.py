"""
d95 — Val-d'Oise : comptages du Département, par la DRIEAT Île-de-France.

Compilation de la DRIEAT, comptages 2022 à 2024 (compilations.py), vérifiée
le 10 décembre 2026 : 275 lignes sur les routes du Département (gvo
« CD95 ») : 267 postes du Département comptés en 2023, par sens, et 8 de la
DRIEAT en 2024.
"""

from infratrafic_donnees.departements.compilations import ile_de_france

SOURCES = (
    ile_de_france("95", "Département du Val-d'Oise", "CD95", code="cd95-comptages-drieat",
                  couverture="Val-d'Oise, routes départementales : 275 postes et sens de comptage "
                             "(2023-2024)"),
)
