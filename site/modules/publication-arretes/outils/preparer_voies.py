#!/usr/bin/env python3
"""Prépare les voies sélectionnables de la maquette (donnees/voies-<insee>.json), sans réseau.

Entrées, toutes déjà sur le disque (aucun téléchargement) :
  --troncons  tronçons de route BD TOPO (GeoJSON, WGS84) d'un cache de l'équipe ;
  --contour   contour de la commune (GeoJSON Polygon/MultiPolygon, ou liste qui en contient un, API Géo) ;
  --releve    relevé des arrêtés de la commune (format infrabox-arretes/1, copie du module des arrêtés).

Sortie : un tronçon par entrée (id court, voie, sens BD TOPO, géométrie à 5 décimales simplifiée à ~1 m), et un
index des voies (nom, classement, part en agglomération, clés du relevé qui les désignent). Seuls les tronçons
nommés, carrossables (ni sentier, ni escalier, ni « physiquement impossible »), non privés, dont le milieu est dans
la commune, sont gardés.

Usage (depuis site/modules/publication-arretes) :
  python3 outils/preparer_voies.py --troncons <reseau/troncons-84089.json> --contour <contour-84089.json> \
      --releve ../arretes/donnees/84089.json --insee 84089 --nom Pertuis --date-cache 2026-11-13
"""
import argparse
import json
import math
import re
import unicodedata

# Même clé de voie que le module des arrêtés (js/regles.mjs, cleVoie).
ABREV = {"av": "avenue", "bd": "boulevard", "ch": "chemin", "che": "chemin", "r": "rue", "rle": "ruelle", "rpt": "rondpoint",
         "imp": "impasse", "pl": "place", "rte": "route", "all": "allee", "trav": "traverse", "crs": "cours", "fg": "faubourg",
         "sq": "square", "mte": "montee", "rd": "route departementale"}
MOTS_VIDES = {"de", "du", "des", "la", "le", "les", "l", "d", "st", "saint", "ste", "sainte"}


def cle_voie(v):
    k = unicodedata.normalize("NFKD", str(v or "").lower())
    k = "".join(c for c in k if not unicodedata.combining(c))
    k = k.encode("ascii", "ignore").decode()
    k = re.sub(r"rond[- ]point", "rondpoint", k)
    k = re.sub(r"[^a-z0-9 ]", " ", k)
    mots = [ABREV.get(x, x) for x in k.split()]
    return " ".join(x for x in mots if x not in MOTS_VIDES)


def dans_anneau(x, y, anneau):
    dedans = False
    j = len(anneau) - 1
    for i in range(len(anneau)):
        xi, yi = anneau[i][0], anneau[i][1]
        xj, yj = anneau[j][0], anneau[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            dedans = not dedans
        j = i
    return dedans


def dans_contour(x, y, polygones):
    for poly in polygones:
        if dans_anneau(x, y, poly[0]) and not any(dans_anneau(x, y, trou) for trou in poly[1:]):
            return True
    return False


def simplifier(points, tol_m=1.0):
    """Douglas-Peucker en mètres (approximation locale), extrémités gardées."""
    if len(points) < 3:
        return points
    lat0 = math.radians(points[0][1])
    kx, ky = 111320 * math.cos(lat0), 110540

    def dist(p, a, b):
        ax, ay, bx, by, px, py = a[0] * kx, a[1] * ky, b[0] * kx, b[1] * ky, p[0] * kx, p[1] * ky
        dx, dy = bx - ax, by - ay
        if dx == dy == 0:
            return math.hypot(px - ax, py - ay)
        t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        return math.hypot(px - (ax + t * dx), py - (ay + t * dy))

    garder = [False] * len(points)
    garder[0] = garder[-1] = True
    pile = [(0, len(points) - 1)]
    while pile:
        i, j = pile.pop()
        dmax, kmax = 0, None
        for k in range(i + 1, j):
            d = dist(points[k], points[i], points[j])
            if d > dmax:
                dmax, kmax = d, k
        if kmax is not None and dmax > tol_m:
            garder[kmax] = True
            pile += [(i, kmax), (kmax, j)]
    return [p for p, g in zip(points, garder) if g]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--troncons", required=True)
    ap.add_argument("--contour", required=True)
    ap.add_argument("--releve", required=True)
    ap.add_argument("--insee", required=True)
    ap.add_argument("--nom", required=True)
    ap.add_argument("--date-cache", required=True)
    ap.add_argument("--sortie")
    a = ap.parse_args()

    c = json.load(open(a.contour))
    if isinstance(c, list):
        c = c[0]
    c = c.get("contour", c)
    polygones = c["coordinates"] if c["type"] == "MultiPolygon" else [c["coordinates"]]

    releve = json.load(open(a.releve))
    # Nom BD TOPO retenu par le relevé → clés du relevé (le relevé rattache par nom, parfois approché à 0,9 près).
    alias = {}
    for k, v in releve.get("voies", {}).items():
        if v.get("rattachement") == "BD TOPO":
            alias.setdefault(cle_voie(v["nom"]), set()).add(k)

    exclus = {"Sentier", "Escalier", "Type autoroutier"}
    sens = {"Double sens": "double", "Sens direct": "direct", "Sens inverse": "inverse"}
    voies, troncons = {}, {}
    for f in json.load(open(a.troncons))["features"]:
        p, g = f["properties"], f["geometry"]
        if not g or g["type"] != "LineString" or p.get("fictif") or p.get("prive"):
            continue
        if p.get("nature") in exclus or p.get("acces_vehicule_leger") == "Physiquement impossible":
            continue
        nom = p.get("nom_voie_ban_gauche") or p.get("nom_collaboratif_gauche")
        if not nom:
            continue
        pts = [[round(x, 5), round(y, 5)] for x, y, *_ in g["coordinates"]]
        mx, my = pts[len(pts) // 2]
        if not dans_contour(mx, my, polygones):
            continue
        k = cle_voie(nom)
        if not k:
            continue
        tid = str(p.get("cleabs", "")).replace("TRONROUT", "") or f"t{len(troncons)}"
        pts = simplifier(pts)
        dedup = [pts[0]] + [q for i, q in enumerate(pts[1:], 1) if q != pts[i - 1]]
        troncons[tid] = {"v": k, "s": sens.get(p.get("sens_de_circulation"), "inconnu"), "c": dedup}
        e = voies.setdefault(k, {"nom": nom, "classement": {}, "urbain": [0, 0], "numero": None, "troncons": []})
        if e["nom"].isupper() and not nom.isupper():
            e["nom"] = nom
        cl = p.get("cpx_classement_administratif") or "Sans objet"
        e["classement"][cl] = e["classement"].get(cl, 0) + 1
        e["urbain"][0] += 1 if p.get("urbain") else 0
        e["urbain"][1] += 1
        if p.get("cpx_numero") and not e["numero"]:
            e["numero"] = p["cpx_numero"]
        e["troncons"].append(tid)
        # Clés du relevé : par chacun des quatre noms du tronçon, et par le n° de route (« D956 » → « RD 956 »).
        autres = [p.get(x) for x in ("nom_collaboratif_gauche", "nom_collaboratif_droite", "nom_voie_ban_gauche", "nom_voie_ban_droite")]
        m = re.match(r"^([DN])(\d+\w?)$", p.get("cpx_numero") or "")
        if m:
            autres.append(("RD " if m.group(1) == "D" else "RN ") + m.group(2))
        for n in autres:
            for kr in alias.get(cle_voie(n), ()) if n else ():
                e.setdefault("alias", set()).add(kr)

    sortie = {}
    for k in sorted(voies):
        e = voies[k]
        sortie[k] = {"nom": e["nom"], "classement": max(e["classement"], key=e["classement"].get),
                     "urbain": round(e["urbain"][0] / e["urbain"][1], 2), "troncons": e["troncons"]}
        if e["numero"]:
            sortie[k]["numero"] = e["numero"]
        if e.get("alias"):
            sortie[k]["cles_releve"] = sorted(e["alias"])

    doc = {
        "format": "infrabox-voies/0.1 (provisoire, maquette)",
        "commune": {"insee": a.insee, "nom": a.nom},
        "source": {"nom": "BD TOPO (IGN), tronçons de route", "licence": "Licence Ouverte 2.0",
                   "mention": "© IGN — BD TOPO, Licence Ouverte 2.0",
                   "collecte": a.date_cache,
                   "note": "Extrait d'un cache de l'équipe ; tronçons nommés, carrossables, non privés, milieu dans le contour "
                           "de la commune (API Géo) ; géométrie simplifiée à environ 1 m."},
        "voies": sortie,
        "troncons": troncons,
    }
    chemin = a.sortie or f"donnees/voies-{a.insee}.json"
    with open(chemin, "w") as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"{chemin} : {len(sortie)} voies, {len(troncons)} tronçons, "
          f"{sum(1 for v in sortie.values() if 'cles_releve' in v)} voies reliées au relevé")


if __name__ == "__main__":
    main()
