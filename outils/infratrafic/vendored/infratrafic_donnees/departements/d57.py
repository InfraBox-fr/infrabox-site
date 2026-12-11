"""
d57 — Moselle : comptages du Département, par la DREAL Grand Est.

Démarche CoMPTAGE, millésime 2025 (compilations.py), vérifiée le 10 décembre
2026 : 1 004 points de comptage temporaires, avec route, PR et TMJA PL ; TMJA
2024 pour 997.

- Routes à chaussées séparées (45 points) : chaque chaussée est comptée comme
  une route, « D14 » et « G14 » (gauche) au même PR, « A320D » et « A320G » ;
  la station n'a qu'un sens (sens 1). La chaussée « G… » ne passe pas pour
  la même route que la « D… » dans la recherche par axe.
- Valeurs reconduites : le Département reprend d'année en année le dernier
  comptage connu d'un point. 747 TMJA 2025 sont identiques au TMJA 2024 : la
  valeur 2025 est écartée (règle des valeurs reportées). Et l'année 2024
  n'est pas toujours celle du comptage : 555 de ces valeurs figuraient déjà
  au millésime 2023 de la démarche, 425 dès 2022 (comparaison du
  10/12/2026). L'année affichée est donc celle du comptage au plus tard.
- Les comptages de la ville de Metz (240 postes, par sens, sens écrit dans le
  nom de la rue) ne sont pas branchés : documentation/04_donnees/departements_wfs.md.
"""

from infratrafic_donnees.departements.compilations import grand_est

SOURCES = (
    grand_est("57", "Département de la Moselle", "CD57", code="cd57-comptages-dreal",
              couverture="Moselle, routes départementales : 1 004 points de comptage (2024-2025)",
              remarques=("Chaussées séparées : une station par chaussée, à un sens. Le "
                         "Département reconduit le dernier comptage connu d'un point : "
                         "l'année d'une mesure est celle du comptage au plus tard.")),
)
