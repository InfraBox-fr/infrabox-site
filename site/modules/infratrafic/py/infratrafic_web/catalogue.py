"""BOUCHON (module InfraTrafic du site) : le catalogue des stations, sans base de données.

L'original lit les tables donnees_* (SQLite ou PostgreSQL). Ici, la page charge le
relevé précalculé (index national et fichiers départementaux) et le confie à
site_infratrafic.charger_releve(), qui remplit ce module. stations.py (copié tel
quel) n'appelle que les quatre fonctions ci-dessous, avec la même forme de réponse
que l'original :

    stations_dans(zone)                       stations dans la boîte englobante
    dernieres_mesures(ids, grandeur[, avec_extra])   {id: (année, valeur[, extra])}
    profils(ids)                              {id: {type_jour: profil}}
    station(id)                               une station, ou None
"""

_STATIONS: dict = {}     # id → station (forme de catalogue._COLONNES_STATION)
_MESURES: dict = {}      # (id, grandeur) → (année, valeur, extra)
_PROFILS: dict = {}      # id → {type_jour: profil}


def vider() -> None:
    _STATIONS.clear()
    _MESURES.clear()
    _PROFILS.clear()


def ajouter(station: dict, mesures: dict, profils_station: dict) -> None:
    """station : forme de catalogue._COLONNES_STATION ; mesures : {grandeur: (année, valeur, extra)}."""
    _STATIONS[station["id"]] = station
    for grandeur, valeur in mesures.items():
        _MESURES[(station["id"], grandeur)] = valeur
    if profils_station:
        _PROFILS[station["id"]] = profils_station


def stations_dans(zone) -> list[dict]:
    return [dict(st) for st in _STATIONS.values()
            if st["latitude"] is not None
            and zone.sud <= st["latitude"] <= zone.nord and zone.ouest <= st["longitude"] <= zone.est]


def station(station_id):
    st = _STATIONS.get(station_id)
    return dict(st) if st else None


def dernieres_mesures(station_ids, grandeur: str, avec_extra: bool = False) -> dict:
    resultat = {}
    for i in station_ids:
        m = _MESURES.get((i, grandeur))
        if m is None:
            continue
        resultat[i] = m if avec_extra else m[:2]
    return resultat


def profils(station_ids) -> dict:
    return {i: _PROFILS[i] for i in station_ids if i in _PROFILS}
