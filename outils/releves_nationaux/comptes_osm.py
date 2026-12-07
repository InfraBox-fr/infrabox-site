"""Compte, commune par commune, les objets d'OpenStreetMap du parcours « Les objets de ma commune ».

Source : les extraits régionaux de Geofabrik (jamais Overpass). Une région à la fois : télécharger, compter, effacer.
Les sélecteurs reproduisent INV_OBJETS de site/index.html (types d'éléments compris) ; un élément compte une fois
par objet, comme l'union d'Overpass. Une way est placée au barycentre de ses nœuds, une relation au barycentre de
ses membres ; le rattachement se fait par point dans polygone sur les contours communaux d'Etalab.
Résultat : <travail>/osm/<région>.json (reprise : une région déjà comptée est sautée).
"""
import argparse
import hashlib
import json
import os
import shutil
import time
import urllib.request

import numpy as np
import osmium

from communs import REGIONS, UA_GENERIQUE, charger_contours, ecrire_json, journal, rattacher

URL = "https://download.geofabrik.de/europe/france/{r}-latest.osm.pbf"
OBJETS = ["panneaux", "candelabres", "passages", "arbres", "feux", "ralentisseurs", "bancs", "ponts",
          "incendie", "avaloirs", "panneaux_carrefours"]
I = {o: k for k, o in enumerate(OBJETS)}
CLES_NOEUDS = ("traffic_sign", "highway", "man_made", "natural", "traffic_calming", "amenity", "emergency", "manhole")
CLES_WAYS = ("traffic_calming", "amenity", "bridge", "man_made", "emergency")
CLES_RELATIONS = ("traffic_calming", "amenity", "man_made", "emergency")
MARGE_DISQUE_GO = 8.0


def objets_noeud(t):
    r = []
    hw, mm = t.get("highway"), t.get("man_made")
    panneau = "traffic_sign" in t
    if panneau or hw in ("stop", "give_way"):
        r.append(I["panneaux"])
    if hw in ("stop", "give_way") and not panneau:
        r.append(I["panneaux_carrefours"])
    if hw == "street_lamp" or mm == "street_lamp":
        r.append(I["candelabres"])
    if hw == "crossing":
        r.append(I["passages"])
    if t.get("natural") == "tree":
        r.append(I["arbres"])
    if hw == "traffic_signals":
        r.append(I["feux"])
    r += objets_communs(t, mm)
    if mm in ("manhole", "storm_drain") or "manhole" in t:
        r.append(I["avaloirs"])
    return r


def objets_communs(t, mm):
    """Sélecteurs nwr (hors avaloirs, que chaque type traite)."""
    r = []
    if "traffic_calming" in t:
        r.append(I["ralentisseurs"])
    if t.get("amenity") in ("bench", "waste_basket"):
        r.append(I["bancs"])
    if mm == "bridge":
        r.append(I["ponts"])
    if t.get("emergency") == "fire_hydrant":
        r.append(I["incendie"])
    return r


def objets_way(t):
    mm = t.get("man_made")
    r = objets_communs(t, mm)
    b = t.get("bridge")
    if b is not None and b != "no" and ("highway" in t or "railway" in t) and I["ponts"] not in r:
        r.append(I["ponts"])
    if mm in ("manhole", "storm_drain"):
        r.append(I["avaloirs"])
    return r


def objets_relation(t):
    mm = t.get("man_made")
    r = objets_communs(t, mm)
    if mm in ("manhole", "storm_drain"):
        r.append(I["avaloirs"])
    return r


def compter_fichier(pbf, geoms):
    """Renvoie (matrice communes × objets, date de l'en-tête, détails)."""
    t0 = time.time()
    hdr = osmium.io.Reader(pbf, osmium.osm.NOTHING).header()
    date = hdr.get("osmosis_replication_timestamp") or hdr.get("timestamp") or ""

    # 1. relations retenues et leurs membres
    rels = []
    ways_membres = set()
    for o in osmium.FileProcessor(pbf, osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter(*CLES_RELATIONS)):
        objs = objets_relation(o.tags)
        if objs:
            mn = [m.ref for m in o.members if m.type == "n"]
            mw = [m.ref for m in o.members if m.type == "w"]
            rels.append((objs, mn, mw))
            ways_membres.update(mw)
    # 2. ways retenues
    ways = []
    noeuds_voulus = set()
    for o in osmium.FileProcessor(pbf, osmium.osm.WAY).with_filter(osmium.filter.KeyFilter(*CLES_WAYS)):
        objs = objets_way(o.tags)
        if objs:
            refs = [n.ref for n in o.nodes]
            ways.append((o.id, objs, refs))
            noeuds_voulus.update(refs)
    # 3. ways membres des relations (sans étiquette utile elles-mêmes)
    refs_membres = {}
    if ways_membres:
        for o in osmium.FileProcessor(pbf, osmium.osm.WAY).with_filter(osmium.filter.IdFilter(ways_membres)):
            refs_membres[o.id] = [n.ref for n in o.nodes]
            noeuds_voulus.update(refs_membres[o.id])
    for _, mn, _ in rels:
        noeuds_voulus.update(mn)
    # 4. nœuds retenus
    obj_l, lon_l, lat_l = [], [], []
    for o in osmium.FileProcessor(pbf, osmium.osm.NODE).with_filter(osmium.filter.KeyFilter(*CLES_NOEUDS)):
        objs = objets_noeud(o.tags)
        if objs and o.location.valid():
            lo, la = o.location.lon, o.location.lat
            for k in objs:
                obj_l.append(k); lon_l.append(lo); lat_l.append(la)
    n_noeuds = len(obj_l)
    # 5. positions des nœuds des ways et relations
    pos = {}
    if noeuds_voulus:
        for o in osmium.FileProcessor(pbf, osmium.osm.NODE).with_filter(osmium.filter.IdFilter(noeuds_voulus)):
            if o.location.valid():
                pos[o.id] = (o.location.lon, o.location.lat)

    def barycentre(points):
        points = [p for p in points if p is not None]
        if not points:
            return None
        return (sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points))

    centre_way = {}
    sans_position = 0
    for wid, objs, refs in ways:
        c = barycentre([pos.get(r) for r in refs])
        centre_way[wid] = c
        if c is None:
            sans_position += 1
            continue
        for k in objs:
            obj_l.append(k); lon_l.append(c[0]); lat_l.append(c[1])
    for wid, refs in refs_membres.items():
        if wid not in centre_way:
            centre_way[wid] = barycentre([pos.get(r) for r in refs])
    for objs, mn, mw in rels:
        c = barycentre([pos.get(r) for r in mn] + [centre_way.get(w) for w in mw])
        if c is None:
            sans_position += 1
            continue
        for k in objs:
            obj_l.append(k); lon_l.append(c[0]); lat_l.append(c[1])

    # 6. rattachement aux communes
    m = np.zeros((len(geoms), len(OBJETS)), dtype=np.int64)
    if obj_l:
        ip, ic = rattacher(geoms, lon_l, lat_l)
        np.add.at(m, (ic, np.asarray(obj_l)[ip]), 1)
    details = {"noeuds": n_noeuds, "ways": len(ways), "relations": len(rels), "sans_position": sans_position,
               "secondes": round(time.time() - t0)}
    return m, date, details


def libre_go(chemin):
    return shutil.disk_usage(chemin).free / 1e9


def telecharger(region, dest):
    url = URL.format(r=region)
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA_GENERIQUE})
    with urllib.request.urlopen(req, timeout=60) as r:
        taille = int(r.headers.get("Content-Length", 0))
    libre = libre_go(os.path.dirname(dest))
    if libre - taille / 1e9 < MARGE_DISQUE_GO:
        raise SystemExit(f"ARRÊT disque : {libre:.1f} Go libres, l'extrait {region} fait {taille / 1e9:.2f} Go, "
                         f"il en resterait moins de {MARGE_DISQUE_GO} Go")
    req = urllib.request.Request(url + ".md5", headers={"User-Agent": UA_GENERIQUE})
    with urllib.request.urlopen(req, timeout=60) as r:
        md5_attendu = r.read().decode().split()[0]
    h = hashlib.md5()
    req = urllib.request.Request(url, headers={"User-Agent": UA_GENERIQUE})
    with urllib.request.urlopen(req, timeout=600) as r, open(dest + ".part", "wb") as f:
        while True:
            bloc = r.read(1 << 20)
            if not bloc:
                break
            h.update(bloc)
            f.write(bloc)
    if h.hexdigest() != md5_attendu:
        os.remove(dest + ".part")
        raise RuntimeError(f"somme md5 fausse pour {region}")
    os.replace(dest + ".part", dest)
    return taille


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--travail", required=True)
    p.add_argument("--regions", nargs="*", default=None, help="régions à traiter (toutes par défaut)")
    p.add_argument("--refaire", action="store_true", help="recompter même les régions déjà comptées")
    p.add_argument("--garder", action="store_true", help="ne pas effacer l'extrait après comptage")
    a = p.parse_args()
    codes, geoms, _, nom_contours = charger_contours(a.travail)
    d_ext = os.path.join(a.travail, "extraits")
    d_osm = os.path.join(a.travail, "osm")
    os.makedirs(d_ext, exist_ok=True)
    os.makedirs(d_osm, exist_ok=True)
    regions = a.regions or list(REGIONS)
    erreurs = []
    for region in regions:
        sortie = os.path.join(d_osm, f"{region}.json")
        if os.path.exists(sortie) and not a.refaire:
            journal(f"{region} : déjà compté, sauté")
            continue
        pbf = os.path.join(d_ext, f"{region}-latest.osm.pbf")
        for essai in range(3):
            try:
                if not os.path.exists(pbf):
                    journal(f"{region} : téléchargement ({libre_go(d_ext):.1f} Go libres)")
                    taille = telecharger(region, pbf)
                    journal(f"{region} : {taille / 1e6:.0f} Mo téléchargés")
                m, date, det = compter_fichier(pbf, geoms)
                break
            except (OSError, RuntimeError) as e:
                journal(f"{region} : échec {e!r}, essai {essai + 1}")
                time.sleep(30 * (essai + 1))
        else:
            erreurs.append(region)
            continue
        comptes = {codes[i]: [int(x) for x in m[i]] for i in np.nonzero(m.sum(axis=1))[0]}
        ecrire_json(sortie, {"region": region, "date": date, "objets": OBJETS, "contours": nom_contours,
                             "fichier": os.path.basename(pbf), "taille": os.path.getsize(pbf), "details": det,
                             "comptes": comptes})
        journal(f"{region} : {len(comptes)} communes avec au moins un objet, données du {date}, {det}")
        if not a.garder:
            os.remove(pbf)
    if erreurs:
        journal(f"régions en échec : {erreurs}")
        raise SystemExit(1)
    journal("toutes les régions sont comptées")


if __name__ == "__main__":
    main()
