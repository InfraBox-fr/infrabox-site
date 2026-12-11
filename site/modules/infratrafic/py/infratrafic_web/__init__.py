"""Paquet web d'InfraTrafic, réduit au calcul pour le site InfraBox.

BOUCHON (module InfraTrafic du site) : l'original assemble l'application Flask
(comptes, base de données). Ici, seuls les modules de calcul sont livrés :
calcul, scenario, profils, stations, export_csv, note_pdf (copiés tels quels),
plus les bouchons config, depot, catalogue, collecte. Voir ../../LISEZ-MOI.md.
"""
