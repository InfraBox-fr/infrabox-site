"""
agregation.py — des relevés horaires aux profils horaires types.

Commun au connecteur AVATAR et à l'import des comptages d'une collectivité :
une suite de relevés (heure, véhicules, PL) devient, pour chaque type de jour,
24 débits horaires moyens et la part de PL de chaque heure.

Règles :
- valeurs négatives ou au-delà de 10 000 véh/h écartées (capteur en défaut) ;
- un jour n'est retenu que s'il a au moins HEURES_MIN_PAR_JOUR heures
  valides : un jour tronqué fausserait le profil ;
- chaque heure est la moyenne des jours retenus qui l'ont observée ;
- la part de PL d'une heure n'est donnée que si les PL ont été comptés.
"""

from collections import defaultdict
from datetime import date, datetime
from typing import Iterable

from infratrafic_donnees.calendrier import type_jour
from infratrafic_donnees.pivot import ProfilHoraire

DEBIT_MAX = 10000.0
HEURES_MIN_PAR_JOUR = 20


def profils_depuis_horaires(
    station: str,
    releves: Iterable[tuple[datetime, float | None, float | None]],
    sens: str = "",
    types: tuple[str, ...] = ("jo", "sa", "di", "tous"),
) -> list[ProfilHoraire]:
    """
    releves : (début de l'heure, véhicules de l'heure, dont PL ou None).
    Plusieurs relevés pour la même heure (sous-périodes de 6 ou 15 min déjà
    sommées, ou doublons) : le dernier l'emporte.
    """
    par_jour: dict[date, dict[int, tuple[float, float | None]]] = defaultdict(dict)
    for instant, vehicules, pl in releves:
        if vehicules is None or not 0 <= vehicules <= DEBIT_MAX:
            continue
        if pl is not None and not 0 <= pl <= vehicules:
            pl = None
        par_jour[instant.date()][instant.hour] = (float(vehicules), pl)

    jours_retenus = {j: h for j, h in par_jour.items() if len(h) >= HEURES_MIN_PAR_JOUR}
    profils = []
    for t in types:
        jours = sorted(j for j in jours_retenus if t == "tous" or type_jour(j) == t)
        if not jours:
            continue
        debits, parts_pl = [], []
        for h in range(24):
            valeurs = [jours_retenus[j][h] for j in jours if h in jours_retenus[j]]
            if not valeurs:
                debits.append(0.0)
                parts_pl.append(None)
                continue
            debits.append(round(sum(v for v, _ in valeurs) / len(valeurs), 1))
            avec_pl = [(v, p) for v, p in valeurs if p is not None]
            total = sum(v for v, _ in avec_pl)
            parts_pl.append(round(sum(p for _, p in avec_pl) / total, 4)
                            if avec_pl and total > 0 else None)
        profils.append(ProfilHoraire(
            station=station, type_jour=t, debut=jours[0].isoformat(),
            fin=jours[-1].isoformat(), debits=debits, pl=parts_pl, jours=len(jours), sens=sens,
        ))
    return profils
