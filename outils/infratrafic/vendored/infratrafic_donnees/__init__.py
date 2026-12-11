"""
infratrafic_donnees — collecte des données de trafic ouvertes (lot 4).

Python pur, sans dépendance web : comme le moteur de calcul, ce paquet passe
d'une pile à l'autre. Il reprend le principe de la plateforme d'agrégation
patrimoniale (cahier des charges, § 4.1) :

- contrat.py   le contrat des adaptateurs (describe, licence, fetch, normalize),
               les licences à trois états, le registre, l'erreur de source ;
- pivot.py     le format pivot : stations, mesures, profils horaires ;
- http.py      un client HTTP poli : User-Agent, quota par hôte, reprises ;
- archive.py   l'archivage du brut avant normalisation ;
- geo.py       distances, zones, projection Lambert-93 → WGS84 ;
- adaptateurs/ un module par source ou par portail ; chacun s'inscrit au
               registre à l'import.
"""
