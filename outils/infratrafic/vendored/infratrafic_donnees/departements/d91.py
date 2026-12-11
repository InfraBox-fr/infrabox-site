"""
d91 — Essonne : comptages du Département, par la DRIEAT Île-de-France.

Compilation de la DRIEAT, comptages 2022 à 2024 (compilations.py), vérifiée
le 10 décembre 2026 : 373 lignes sur les routes du Département (gvo
« CD91 »), comptées en 2023, par sens. Le Département écrit le PR du poste
dans le champ adresse (« 1+500 ») : c'est le PR de la station. La commune et
le PR manquent pour 68 lignes : le nom de la station se réduit alors à sa
route.
"""

from infratrafic_donnees.departements.compilations import ile_de_france

SOURCES = (
    ile_de_france("91", "Département de l'Essonne", "CD91", code="cd91-comptages-drieat",
                  pr="adresse",
                  couverture="Essonne, routes départementales : 373 postes et sens de comptage "
                             "(2023)"),
)
