"""Outils partagés des relevés nationaux : contours communaux, départements, régions Geofabrik."""
import gzip
import json
import os
import sys
import time

CONTOURS_URL = "https://etalab-datasets.geo.data.gouv.fr/contours-administratifs/{annee}/geojson/communes-50m.geojson.gz"
UA_GENERIQUE = "client-generique/1.0"

# Régions des extraits Geofabrik (anciennes régions) et leurs départements.
REGIONS = {
    "alsace": ["67", "68"],
    "aquitaine": ["24", "33", "40", "47", "64"],
    "auvergne": ["03", "15", "43", "63"],
    "basse-normandie": ["14", "50", "61"],
    "bourgogne": ["21", "58", "71", "89"],
    "bretagne": ["22", "29", "35", "56"],
    "centre": ["18", "28", "36", "37", "41", "45"],
    "champagne-ardenne": ["08", "10", "51", "52"],
    "corse": ["2A", "2B"],
    "franche-comte": ["25", "39", "70", "90"],
    "haute-normandie": ["27", "76"],
    "ile-de-france": ["75", "77", "78", "91", "92", "93", "94", "95"],
    "languedoc-roussillon": ["11", "30", "34", "48", "66"],
    "limousin": ["19", "23", "87"],
    "lorraine": ["54", "55", "57", "88"],
    "midi-pyrenees": ["09", "12", "31", "32", "46", "65", "81", "82"],
    "nord-pas-de-calais": ["59", "62"],
    "pays-de-la-loire": ["44", "49", "53", "72", "85"],
    "picardie": ["02", "60", "80"],
    "poitou-charentes": ["16", "17", "79", "86"],
    "provence-alpes-cote-d-azur": ["04", "05", "06", "13", "83", "84"],
    "rhone-alpes": ["01", "07", "26", "38", "42", "69", "73", "74"],
    "guadeloupe": ["971"],
    "martinique": ["972"],
    "guyane": ["973"],
    "reunion": ["974"],
    "mayotte": ["976"],
}
REGION_DU_DEP = {d: r for r, ds in REGIONS.items() for d in ds}


def dep_de(insee):
    """Département d'un code INSEE : deux caractères, trois pour l'outre-mer (97x, 98x)."""
    return insee[:3] if insee.startswith("97") or insee.startswith("98") else insee[:2]


def journal(msg):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)


def ecrire_json(chemin, donnees):
    tmp = chemin + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(donnees, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, chemin)


def charger_contours(travail):
    """Contours Etalab simplifiés (50 m) : renvoie (codes, géométries shapely, noms)."""
    import shapely
    from shapely.geometry import shape
    chemins = sorted(f for f in os.listdir(os.path.join(travail, "contours")) if f.startswith("communes-50m") and f.endswith(".geojson.gz"))
    if not chemins:
        sys.exit("Contours absents : lancer d'abord « contours.py ».")
    with gzip.open(os.path.join(travail, "contours", chemins[-1])) as f:
        d = json.load(f)
    codes, geoms, noms = [], [], []
    for ft in d["features"]:
        if not ft.get("geometry") or dep_de(ft["properties"]["code"]) not in REGION_DU_DEP:
            continue  # métropole et DOM seulement (ni Saint-Pierre, ni Saint-Martin, ni Saint-Barthélemy, ni 98x)
        codes.append(ft["properties"]["code"])
        noms.append(ft["properties"].get("nom", ""))
        geoms.append(shape(ft["geometry"]))
    geoms = [g if g.is_valid else shapely.make_valid(g) for g in geoms]
    return codes, geoms, noms, chemins[-1]


def rattacher(geoms, lon, lat):
    """Point dans polygone : renvoie (indices des points, indices des communes) des paires qui se recoupent."""
    import numpy as np
    import shapely
    arbre = shapely.STRtree(geoms)
    pts = shapely.points(np.asarray(lon, dtype=float), np.asarray(lat, dtype=float))
    paires = arbre.query(pts, predicate="intersects")
    return paires[0], paires[1]
