# app/models/temps.py
# Utilitaires de manipulation des plages horaires en minutes depuis minuit.
# Centralise la gestion du passage de minuit pour les restrictions
# et les créneaux de trafic.

from datetime import time as dt_time


def heure_en_minutes(heure: dt_time) -> int:
    """Convertit un objet time en minutes depuis minuit."""
    return heure.hour * 60 + heure.minute


def plage_contient(debut_min: int, fin_min: int, t_minutes: int) -> bool:
    """
    Retourne True si t_minutes (0–1439) appartient à la plage
    [debut_min, fin_min).

    Gère le passage de minuit : une plage 22:00 → 06:00 contient
    aussi bien 23:00 que 02:00. Une plage dont le début égale la fin
    couvre les 24 heures.
    """
    if fin_min <= debut_min:
        return t_minutes >= debut_min or t_minutes < fin_min
    return debut_min <= t_minutes < fin_min


def duree_plage_minutes(debut_min: int, fin_min: int) -> int:
    """Durée de la plage [debut, fin) en minutes, passage de minuit inclus."""
    if fin_min <= debut_min:
        fin_min += 24 * 60
    return fin_min - debut_min
