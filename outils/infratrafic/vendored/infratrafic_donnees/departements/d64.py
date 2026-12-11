"""
d64 — Pyrénées-Atlantiques : comptages du Département, par la DREAL Nouvelle-Aquitaine.

Le Département publie aussi le dernier comptage de chaque point sous Licence
Ouverte (recensement DEP-083, comptages de 2012 à 2022), non branché :
l'observatoire des trafics de la DREAL Nouvelle-Aquitaine est plus récent.
Observatoire vérifié le 10 décembre 2026 (compilations.py) : 67 points de
comptage, 63 avec un TMJA 2024.
"""

from infratrafic_donnees.departements.compilations import nouvelle_aquitaine

SOURCES = (
    nouvelle_aquitaine("64", "Département des Pyrénées-Atlantiques", "CD64",
                       code="cd64-comptages-dreal",
                       couverture="Pyrénées-Atlantiques, routes départementales : 67 points de "
                                  "comptage (dernier TMJA de 2019 à 2024)"),
)
