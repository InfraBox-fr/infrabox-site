"""
calendrier.py — types de jour : jours ouvrés, samedis, dimanches et fériés.

Les rapports des postes de comptage distinguent ces trois types de jour
(références méthodologiques, § 3.1). Jours fériés de la métropole (Code du
travail, art. L3133-1) ; l'Alsace-Moselle et l'outre-mer en ont d'autres, non
traités ici.
"""

from datetime import date, timedelta
from functools import lru_cache


def paques(annee: int) -> date:
    """Dimanche de Pâques (algorithme de Meeus, calendrier grégorien)."""
    a, b, c = annee % 19, annee // 100, annee % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    mois = (h + l_ - 7 * m + 114) // 31
    jour = (h + l_ - 7 * m + 114) % 31 + 1
    return date(annee, mois, jour)


@lru_cache(maxsize=64)
def jours_feries(annee: int) -> frozenset[date]:
    p = paques(annee)
    return frozenset({
        date(annee, 1, 1), date(annee, 5, 1), date(annee, 5, 8), date(annee, 7, 14),
        date(annee, 8, 15), date(annee, 11, 1), date(annee, 11, 11), date(annee, 12, 25),
        p + timedelta(days=1),     # lundi de Pâques
        p + timedelta(days=39),    # Ascension
        p + timedelta(days=50),    # lundi de Pentecôte
    })


def type_jour(jour: date) -> str:
    """« jo » (lundi à vendredi hors fériés), « sa », ou « di » (dimanches et fériés)."""
    if jour in jours_feries(jour.year) or jour.weekday() == 6:
        return "di"
    if jour.weekday() == 5:
        return "sa"
    return "jo"
