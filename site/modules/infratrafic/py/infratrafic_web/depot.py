"""BOUCHON (module InfraTrafic du site) : pas de base de données ; seul l'horodatage du calcul sert."""
from datetime import datetime


def maintenant() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
