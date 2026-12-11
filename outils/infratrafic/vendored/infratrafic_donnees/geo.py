"""
geo.py — distances et projections, sans bibliothèque externe.

- distance_km : grand cercle (formule de haversine), largement assez précise
  pour classer des stations de comptage autour d'un chantier.
- Lambert-93 ↔ WGS84 : projection conique conforme de Lambert sur
  l'ellipsoïde IAG GRS 1980 (RGF93), algorithmes de l'IGN (notes ALG0001 à
  ALG0004). RGF93 et WGS84 coïncident au mètre près, ce qui suffit ici.
"""

from math import asin, atan, atan2, cos, exp, log, pi, radians, sin, sqrt, tan, degrees

RAYON_TERRE_KM = 6371.0088

# Lambert-93 (EPSG:2154)
_N = 0.7256077650532670
_C = 11754255.4261
_XS = 700000.0
_YS = 12655612.0499
_E = 0.0818191910428158
_LAMBDA0 = radians(3.0)


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = radians(lat1), radians(lat2)
    dp, dl = p2 - p1, radians(lon2 - lon1)
    a = sin(dp / 2) ** 2 + cos(p1) * cos(p2) * sin(dl / 2) ** 2
    return 2 * RAYON_TERRE_KM * asin(min(1.0, sqrt(a)))


def _latitude_isometrique(phi: float) -> float:
    return log(tan(pi / 4 + phi / 2) * ((1 - _E * sin(phi)) / (1 + _E * sin(phi))) ** (_E / 2))


def wgs84_vers_lambert93(latitude: float, longitude: float) -> tuple[float, float]:
    """(latitude, longitude) en degrés → (x, y) en mètres, Lambert-93."""
    lat_iso = _latitude_isometrique(radians(latitude))
    rayon = _C * exp(-_N * lat_iso)
    gamma = _N * (radians(longitude) - _LAMBDA0)
    return _XS + rayon * sin(gamma), _YS - rayon * cos(gamma)


def lambert93_vers_wgs84(x: float, y: float) -> tuple[float, float]:
    """(x, y) en mètres, Lambert-93 → (latitude, longitude) en degrés."""
    dx, dy = x - _XS, y - _YS
    rayon = sqrt(dx * dx + dy * dy)
    gamma = atan2(dx, -dy)
    longitude = _LAMBDA0 + gamma / _N
    lat_iso = -log(abs(rayon / _C)) / _N
    phi = 2 * atan(exp(lat_iso)) - pi / 2
    for _ in range(20):
        suivant = 2 * atan(((1 + _E * sin(phi)) / (1 - _E * sin(phi))) ** (_E / 2)
                           * exp(lat_iso)) - pi / 2
        if abs(suivant - phi) < 1e-12:
            phi = suivant
            break
        phi = suivant
    return degrees(phi), degrees(longitude)


def dans_la_france(latitude: float, longitude: float) -> bool:
    """Grossièrement : métropole, Corse et outre-mer (contrôle de vraisemblance)."""
    metropole = 41.0 <= latitude <= 51.6 and -5.8 <= longitude <= 10.0
    outre_mer = (
        (15.8 <= latitude <= 16.6 and -61.9 <= longitude <= -60.9)      # Guadeloupe
        or (14.3 <= latitude <= 14.95 and -61.3 <= longitude <= -60.75)  # Martinique
        or (2.0 <= latitude <= 5.9 and -54.7 <= longitude <= -51.5)      # Guyane
        or (-21.5 <= latitude <= -20.8 and 55.1 <= longitude <= 55.9)    # La Réunion
        or (-13.1 <= latitude <= -12.6 and 44.9 <= longitude <= 45.4)    # Mayotte
    )
    return metropole or outre_mer
