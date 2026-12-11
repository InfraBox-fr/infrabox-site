"""BOUCHON (module InfraTrafic du site) : pas de collecte à la demande depuis la page.

Les comptages viennent du relevé mensuel précalculé (donnees/ du module) ; aucune
source n'est appelée depuis le navigateur. stations.py demande seulement si une
source sait fournir un profil horaire à la demande : la réponse est toujours non.
"""


def profils_a_la_demande(code_adaptateur: str) -> bool:
    return False
