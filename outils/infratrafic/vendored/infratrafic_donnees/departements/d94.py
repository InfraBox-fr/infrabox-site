"""
d94 — Val-de-Marne : comptages du Département, par la DRIEAT Île-de-France.

Compilation de la DRIEAT, comptages 2022 à 2024 (compilations.py), vérifiée
le 10 décembre 2026 : 286 lignes sur les routes du Département (gvo
« CD94 ») : 280 du Département (capteurs permanents et campagne de 2023) et 6
de la DRIEAT en 2024.

- Quatre postes sont comptés la même année par un capteur permanent et par
  la campagne : la valeur du permanent est retenue (priorité par campagne).
- Deux lignes n'ont que le TMJO (poste S0037) : TMJO seul, pas de TMJA.
"""

from infratrafic_donnees.departements.compilations import ile_de_france

SOURCES = (
    ile_de_france("94", "Département du Val-de-Marne", "CD94", code="cd94-comptages-drieat",
                  couverture="Val-de-Marne, routes départementales : 286 postes et sens de "
                             "comptage (2023-2024)"),
)
