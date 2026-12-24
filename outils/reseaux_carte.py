"""Objets le long des routes de chaque DIR, région et société d'autoroute : la carte et les nombres du réseau.

Écrit `site/accueil/donnees/reseaux-carte/<id>.json` (tracé simplifié et objets) et, dans `site/donnees/reseaux.json`,
les nombres que l'accueil affiche (`objets`, `peu`, `objetsDate`). Les nombres sont comptés dans les fichiers de la carte.

Sources : BD TOPO de l'IGN (tracé, ponts) et tables du ministère chargé des transports (gestionnaires, points de repère),
Licence Ouverte 2.0 ; OpenStreetMap (panneaux, feux, candélabres, passages piétons, ralentisseurs), ODbL 1.0.
Une seule source par famille, jamais l'addition des deux.

À lancer après `outils/reseaux_gestionnaires.py` (dossier TRAVAIL/reseaux/) et `outils/releves_nationaux/objets_osm.py`
(dossier OBJETS : une région par dossier). Python avec numpy et shapely ; 1,2 Go de mémoire, 5 minutes hors téléchargement.

  python -B outils/reseaux_carte.py --travail TRAVAIL --objets OBJETS --date-osm 2026-12-16 --date-ign 2026-12-24 \
      [--etapes telecharger,trace,osm,voisines,ponts,ecrire] [--sortie DOSSIER]

La règle :
  - tracé : sections de la BD TOPO classées Autoroute ou Nationale, les deux chaussées, et les bretelles. Le gestionnaire est
    celui de la table du ministère : tronçon officiel de la même route (800 m au plus) ou, pour une bretelle, corde de bretelle
    officielle à moins de 40 m. Outre-mer : le gestionnaire de la BD TOPO ;
  - au bord (panneaux, candélabres) : demi-largeur de chaussée + 5 m, ou + 15 m si les chaussées sont séparées ;
  - sur la chaussée (feux, passages, ralentisseurs) : demi-largeur + 2 m ;
  - écarté : objet plus proche d'une départementale ou d'une métropolitaine, ou dont la section la plus proche est souterraine ;
  - écarté aussi : un bout de tracé de moins de 300 m à plus de 5 km de tout le reste du réseau, avec ses objets ;
  - pont : il « porte la route » si une section du réseau y est notée sur un ouvrage ; deux tabliers côte à côte font un pont.
    S'il passe seulement au-dessus, il est sur la carte, pas dans le nombre : il appartient en principe à la voie qu'il porte ;
  - panneaux et candélabres : pas de nombre en dessous d'un objet par kilomètre de route (`peu`).
"""
import argparse
import collections
import glob
import json
import math
import os
import re
import sys
import urllib.parse

import numpy as np
import shapely

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import reseaux_gestionnaires as rg  # noqa: E402

SITE = os.path.join(ICI, "..", "site")
PAGE = 5000
A_OU_N = "(cpx_classement_administratif LIKE '%Autoroute%' OR cpx_classement_administratif LIKE '%Nationale%')"
ATTRIBUTS = "nature,position_par_rapport_au_sol,etat_de_l_objet,cpx_numero,cpx_gestionnaire,cpx_classement_administratif,nombre_de_voies,largeur_de_chaussee,sens_de_circulation,insee_commune_droite"
SECTIONS = {"routes": A_OU_N, "bretelles": "nature='Bretelle' AND NOT " + A_OU_N}
PONTS = {"ponts-lignes": "construction_lineaire", "ponts-surfaces": "construction_surfacique"}
OUTRE_MER = {"Région Réunion": "REG974", "Conseil régional de la Guadeloupe": "REG971", "DGTM Guyane": "DEAL973", "DEALM Mayotte": "DEAL976"}
FAMILLES_OSM = ("candelabres", "panneaux", "signalisation_horizontale")
RALENTISSEURS = {"hump", "table", "cushion", "bump", "mini_bumps", "rumble_strip"}
AU_BORD = ("panneaux", "candelabres")
ORDRE = ("ponts", "panneaux", "feux", "candelabres", "passages", "ralentisseurs")
LICENCES = {"ign": "BD TOPO® de l’IGN, Licence Ouverte 2.0", "osm": "© les contributeurs d’OpenStreetMap, ODbL 1.0"}


def codes_par_reseau():
    c = {x[0]: x[3] for x in rg.DIR + rg.REGIONS}
    c.update({x[0]: x[4] for x in rg.SOCIETES})
    c.update({"region-reunion": ["REG974"], "region-guadeloupe": ["REG971"], "etat-guyane": ["DEAL973"], "etat-mayotte": ["DEAL976"]})
    return c


def plan(lon, lat):
    """Mètres : Lambert 93 en métropole, plan local outre-mer (les territoires ne se recouvrent pas)."""
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    m = (lat > 40) & (lon > -10)
    x, y = lon * np.cos(np.radians(np.round(lat))) * 111194.93, lat * 111194.93
    if m.any():
        x, y = x.copy(), y.copy()
        x[m], y[m] = rg.lambert93(lon[m], lat[m])
    return x, y


def degres(x, y):
    """L'inverse de plan(), par la méthode de Newton en métropole."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    lat = y / 111194.93
    lon = x / (np.cos(np.radians(np.round(lat))) * 111194.93)
    m = y > 6e6
    if m.any():
        X, Y = x[m], y[m]
        lo, la = 3 + (X - 700000) / 80000, 46.5 + (Y - 6600000) / 111000
        for _ in range(8):
            (x0, y0), (x1, y1), (x2, y2) = rg.lambert93(lo, la), rg.lambert93(lo + 1e-4, la), rg.lambert93(lo, la + 1e-4)
            a, b, c, d = (x1 - x0) / 1e-4, (x2 - x0) / 1e-4, (y1 - y0) / 1e-4, (y2 - y0) / 1e-4
            det = a * d - b * c
            lo, la = lo + (d * (X - x0) - b * (Y - y0)) / det, la + (a * (Y - y0) - c * (X - x0)) / det
        lon, lat = lon.copy(), lat.copy()
        lon[m], lat[m] = lo, la
    return lon, lat


def groupes(n, paires):
    p = list(range(n))

    def racine(i):
        while p[i] != i:
            p[i] = p[p[i]]
            i = p[i]
        return i

    for i, j in paires:
        p[racine(i)] = racine(j)
    par = collections.defaultdict(list)
    for i in range(n):
        par[racine(i)].append(i)
    return list(par.values())


# ── 1. Téléchargement (WFS de la Géoplateforme, une requête à la fois ; reprend où il s'est arrêté)
def telecharger(d):
    os.makedirs(os.path.join(d, "bdtopo"), exist_ok=True)
    os.makedirs(os.path.join(d, "objets"), exist_ok=True)

    def pages(nom, ext, couche, attributs, cql, ecrire, compter):
        i = 0
        while True:
            f = os.path.join(d, "bdtopo" if ext == "npz" else "objets", f"{nom}-{i:06d}.{ext}")
            if os.path.exists(f):
                n = compter(f)
            else:
                o = json.loads(rg.obtenir(rg.WFS + f"{couche}&COUNT={PAGE}&STARTINDEX={i}&PROPERTYNAME=cleabs,{attributs},geometrie&CQL_FILTER=" + urllib.parse.quote(cql)))["features"]
                n = len(o)
                ecrire(f, o)
                print(nom, i, n, flush=True)
            if n < PAGE:
                return
            i += PAGE

    def sections(f, o):
        pts, lon, obj, meta = [np.zeros((0, 2), np.int32)], [], [], []
        for j, x in enumerate(o):
            p, g = x["properties"], x["geometry"]
            meta.append([str(p.get(a) if p.get(a) is not None else "") for a in ["cleabs"] + ATTRIBUTS.split(",")])
            for l in [] if not g else g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]:
                pts.append(np.round(np.array([c[:2] for c in l]) * 1e6).astype(np.int32))
                lon.append(len(l))
                obj.append(j)
        np.savez_compressed(f, n=len(o), pts=np.concatenate(pts), longueurs=np.array(lon, np.int32), objet=np.array(obj, np.int32), meta=np.array(meta))

    def ponts(f, o):
        r = [[x["properties"].get(k) for k in ("nature_detaillee", "toponyme")] + [None, shapely.to_wkt(shapely.force_2d(shapely.geometry.shape(x["geometry"])), rounding_precision=6)] for x in o]
        with open(f, "w", encoding="utf-8") as fh:
            json.dump(r, fh, ensure_ascii=False)

    for nom, cql in SECTIONS.items():
        pages(nom, "npz", "troncon_de_route", ATTRIBUTS, cql, sections, lambda f: int(np.load(f)["n"]))
    for nom, couche in PONTS.items():
        pages(nom, "json", couche, "nature_detaillee,toponyme", "nature='Pont' AND etat_de_l_objet='En service'", ponts, lambda f: len(json.load(open(f, encoding="utf-8"))))


# ── 2. Tracé de chaque gestionnaire, en morceaux de 25 m au plus
def cordes(d):
    """Tronçons officiels d'un point de repère au suivant : ceux des routes, par route, et ceux des bretelles.
    Chacun : (gestionnaire, x1, y1, x2, y2, point de repère de départ, département, longueur)."""
    import csv
    parts, bornes = collections.defaultdict(list), collections.defaultdict(set)
    with open(os.path.join(d, f"gestionnaires-rrn-{rg.MILLESIME}.csv"), encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            parts[r["route"]].append((float(r["cumulD"]), float(r["cumulF"]), r["Gestionnaire"]))
    for c in "CN":
        with open(os.path.join(d, f"bornage-rrn-{rg.MILLESIME}-{c}.csv"), encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                if r["Route"] in parts and r["X"] and r["Y"]:
                    bornes[(r["Route"], r["Coté"])].add((float(r["Abs cumulée"]), float(r["X"]), float(r["Y"]), r["PR"], r["Département PR"]))
    axes, bretelles = collections.defaultdict(list), []
    for (route, _), b in bornes.items():
        b, n = sorted(b), rg.norme(route)
        for p, q in zip(b, b[1:]):
            m = (p[0] + q[0]) / 2
            g = next((g for a, z, g in parts[route] if a <= m <= z), None)
            if g and 0 < q[0] - p[0] <= 3000:
                (axes[n] if n else bretelles).append((g, p[1], p[2], q[1], q[2], p[3], p[4], q[0] - p[0]))
    return axes, bretelles


def segments(c):
    return shapely.STRtree(shapely.linestrings([[(z[1], z[2]), (z[3], z[4])] for z in c]))


def tracer(d):
    axes, bretelles = cordes(d)
    A, B, demi, double, pos, num, gest, ligne = [[] for _ in range(8)]
    nl = 0
    for nom in SECTIONS:
        for f in sorted(glob.glob(os.path.join(d, "bdtopo", f"{nom}-*.npz"))):
            q = np.load(f)
            pts, meta, deb = q["pts"] * 1e-6, q["meta"], 0
            for fin, o in zip(np.cumsum(q["longueurs"]), q["objet"]):
                m, l, deb = meta[o], pts[deb:fin], fin
                if m[3] != "En service" or len(l) < 2:
                    continue
                p = np.stack(plan(l[:, 0], l[:, 1]), 1)
                a, b = p[:-1], p[1:]
                long = np.hypot(*(b - a).T)
                a, b, long = a[long > 0.01], b[long > 0.01], long[long > 0.01]
                if not len(long):
                    continue
                n = np.maximum(1, np.ceil(long / 25).astype(int))
                i = np.repeat(np.arange(len(long)), n)
                rang = np.arange(len(i)) - np.repeat(np.cumsum(n) - n, n)
                A.append(a[i] + (b[i] - a[i]) * (rang / n[i])[:, None])
                B.append(a[i] + (b[i] - a[i]) * ((rang + 1) / n[i])[:, None])
                k = len(i)
                demi.append(np.full(k, max(float(m[8]) / 2 if re.fullmatch(r"[\d.]+", m[8]) else 3.0, 2.5), np.float32))
                double.append(np.full(k, m[1] in ("Type autoroutier", "Route à 2 chaussées")))
                pos.append(np.full(k, int(m[2]) if re.fullmatch(r"-?\d+", m[2]) else 0, np.int8))
                num.append(str(m[4]))
                gest.append(str(m[5]))
                ligne.append(np.full(k, nl, np.int32))
                nl += 1
    A, B, demi, double, pos, ligne = map(np.concatenate, (A, B, demi, double, pos, ligne))
    # Numéro et gestionnaire sont écrits une fois par section ; codes et routes trouvés, en petits entiers (0 : aucun)
    metro, codes, noms_routes = A[:, 1] > 6e6, [""] + sorted({z[0] for l in [*axes.values(), bretelles] for z in l} | set(OUTRE_MER.values())), [""]
    rang_code = {c: i for i, c in enumerate(codes)}
    g, route = np.zeros(len(A), np.int16), np.zeros(len(A), np.int16)
    milieu = lambda i: shapely.points((A[i] + B[i]) / 2)  # noqa: E731
    numeros, num = np.unique(num, return_inverse=True)
    num = num.astype(np.int32)[ligne]
    tri = np.argsort(num, kind="stable")
    debuts = np.searchsorted(num[tri], np.arange(len(numeros) + 1))
    del num

    def rang_route(r):
        if r not in noms_routes:
            noms_routes.append(r)
        return noms_routes.index(r)

    for u, n in enumerate(numeros):
        ici = tri[debuts[u]:debuts[u + 1]]
        ici = ici[metro[ici]]
        for r in [x for x in (rg.norme(z.strip()) for z in re.split(r"[/,]", n)) if x]:
            reste = ici[g[ici] == 0]
            if axes.get(r) and len(reste):
                ou, pr = segments(axes[r]).query_nearest(milieu(reste), max_distance=800, all_matches=False)
                g[reste[ou]], route[reste[ou]] = np.array([rang_code[z[0]] for z in axes[r]])[pr], rang_route(r)
    reste = np.nonzero((g == 0) & metro)[0]
    ou, pr = segments(bretelles).query_nearest(milieu(reste), max_distance=40, all_matches=False)
    g[reste[ou]] = np.array([rang_code[z[0]] for z in bretelles])[pr]
    gest = np.array([rang_code.get(OUTRE_MER.get(x), 0) for x in gest], np.int16)[ligne]
    s = np.nonzero((gest > 0) & ~metro)[0]
    g[s] = gest[s]
    for u, n in enumerate(numeros):
        ici = np.intersect1d(tri[debuts[u]:debuts[u + 1]], s)
        if len(ici):
            route[ici] = rang_route(rg.norme(n.split("/")[0]) or "")
    k = g != 0
    np.savez_compressed(os.path.join(d, "carte-trace.npz"), a=A[k], b=B[k], demi=demi[k], double=double[k], pos=pos[k], ligne=ligne[k], gest=g[k].astype(np.int8), gests=np.array(codes), route=route[k], routes=np.array(noms_routes))
    print("tracé :", int(k.sum()), "morceaux,", round(float(np.hypot(*(B[k] - A[k]).T).sum() / 1000)), "km de chaussées ;", round(float(np.hypot(*(B[~k] - A[~k]).T).sum() / 1000)), "km sans gestionnaire national")


# ── 3. Objets d'OpenStreetMap à moins de 40 m, département par département
def sorte(famille, forme, t):
    if famille == "signalisation_horizontale":
        if forme == "n" and t.get("highway") == "crossing":
            return "passages"
        return "ralentisseurs" if set(t.get("traffic_calming", "").split(";")) & RALENTISSEURS else None
    if famille == "panneaux":
        return "feux" if t.get("highway") == "traffic_signals" else "panneaux" if "traffic_sign" in t else None
    return "candelabres" if "street_lamp" in (t.get("highway"), t.get("man_made")) else None


def centre(e):
    g = e[4]
    if e[1] == "n":
        return g
    if isinstance(g, list):
        return np.cumsum(g[0::2]).mean(), np.cumsum(g[1::2]).mean()
    return (g["b"][0] + g["b"][2]) / 2, (g["b"][1] + g["b"][3]) / 2


def lire_osm(d, objets):
    t = np.load(os.path.join(d, "carte-trace.npz"))
    a, b = t["a"], t["b"]
    mx, my = ((a + b) / 2).T
    dossier, plus = {}, {}
    for f in sorted(glob.glob(os.path.join(objets, "*.json"))):       # une commune de bordure est dans deux régions : la plus complète
        with open(f, encoding="utf-8") as fh:
            r = json.load(fh)
        for c, v in r["comptes"].items():
            if sum(v.values()) > plus.get(c, -1):
                plus[c], dossier[c] = sum(v.values()), r["region"]
    par = collections.defaultdict(list)
    for c in dossier:
        par[c[:3] if c[:2] in ("97", "98") else c[:2]].append(c)
    with open(os.path.join(d, "carte-osm.jsonl"), "w", encoding="utf-8") as sortie:
        for dep in sorted(par):
            l = []
            for c in par[dep]:
                with open(os.path.join(objets, dossier[c], c + ".json"), encoding="utf-8") as fh:
                    familles = json.load(fh)["familles"]
                for f in FAMILLES_OSM:
                    for e in familles.get(f, ()):
                        s = sorte(f, e[1], e[3])
                        if s:
                            x, y = centre(e)
                            l.append((s, e[1] + str(e[2]), x / 1e7, y / 1e7, e[3].get("traffic_sign", "") if s == "panneaux" else e[3].get("traffic_calming", "") if s == "ralentisseurs" else ""))
            if not l:
                continue
            x, y = plan([o[2] for o in l], [o[3] for o in l])
            k = np.nonzero((mx > x.min() - 100) & (mx < x.max() + 100) & (my > y.min() - 100) & (my < y.max() + 100))[0]
            if not len(k):
                continue
            (o, m), dist = shapely.STRtree(shapely.linestrings(np.stack([a[k], b[k]], 1))).query_nearest(shapely.points(x, y), max_distance=40, all_matches=False, return_distance=True)
            for i, j, z in zip(o, m, dist):
                sortie.write(json.dumps([*l[i][:2], round(l[i][2], 6), round(l[i][3], 6), l[i][4][:60], int(k[j]), round(float(z), 1)], ensure_ascii=False) + "\n")


def voisines(d):
    """Distance de chaque objet à la départementale ou à la métropolitaine la plus proche."""
    with open(os.path.join(d, "carte-osm.jsonl"), encoding="utf-8") as fh:
        l = [json.loads(x)[2:4] for x in fh]
    p = shapely.points(np.stack(plan([x[0] for x in l], [x[1] for x in l]), 1))
    dist = np.full(len(p), 99.0)
    for f in sorted(glob.glob(os.path.join(d, "geo", "[23]-*.npz"))):
        q = np.load(f)
        c = np.stack(plan(q["pts"][:, 0] * 1e-6, q["pts"][:, 1] * 1e-6), 1)
        i = np.repeat(np.arange(len(q["longueurs"])), q["longueurs"])
        k = (q["longueurs"] >= 2)[i]
        lignes = shapely.linestrings(c[k], indices=np.unique(i[k], return_inverse=True)[1])
        (o, _), z = shapely.STRtree(lignes).query_nearest(p, max_distance=40, all_matches=False, return_distance=True)
        dist[o] = np.minimum(dist[o], z)
    np.save(os.path.join(d, "carte-voisines.npy"), dist.astype(np.float32))


# ── 4. Ponts de la BD TOPO
def reunir(A, B, a_qui):
    """Les morceaux de route notés sur un ouvrage : mis bout à bout en tabliers, puis les tabliers côte à côte réunis en ponts,
    pour un même gestionnaire. Rend une liste de ponts : [(morceaux du tablier, sa forme), …]."""
    V = (B - A) / np.maximum(np.hypot(*(B - A).T), 1e-6)[:, None]
    g = shapely.linestrings(np.stack([A, B], 1))
    i, j = shapely.STRtree(g).query(g, predicate="dwithin", distance=1.0)
    k = (i < j) & (a_qui[i] == a_qui[j]) & (np.abs((V[i] * V[j]).sum(1)) > 0.8)
    tabliers = groupes(len(A), zip(i[k], j[k]))
    formes = np.array([shapely.MultiLineString(g[m].tolist()) for m in tabliers], dtype=object)
    un = np.array([m[0] for m in tabliers])

    def emprise(q, u):
        p = shapely.get_coordinates(formes[q]) @ u
        return p.min() - 5, p.max() + 5

    paires = []
    for x, y in zip(*shapely.STRtree(formes).query(formes, predicate="dwithin", distance=45)):
        if x < y and a_qui[un[x]] == a_qui[un[y]] and abs(V[un[x]] @ V[un[y]]) > 0.9:
            (a0, a1), (b0, b1) = emprise(x, V[un[x]]), emprise(y, V[un[x]])
            if min(a1, b1) - max(a0, b0) >= 0.5 * min(a1 - a0, b1 - b0):
                paires.append((x, y))
    return [[(tabliers[q], formes[q]) for q in l] for l in groupes(len(tabliers), paires)]


def ponts(d):
    t = np.load(os.path.join(d, "carte-trace.npz"))
    A, B, G, noms, pos = t["a"], t["b"], t["gest"], t["gests"], t["pos"]
    V = (B - A) / np.maximum(np.hypot(*(B - A).T), 1e-6)[:, None]
    # Les ouvrages près du réseau, et les morceaux qu'ils touchent
    cle = lambda q: q[:, 0] * 1000003 + q[:, 1]  # noqa: E731
    carres = np.unique(np.floor((A + B) / 600).astype(np.int64), axis=0)
    pres = np.unique(np.concatenate([cle(carres + [u, w]) for u in (-1, 0, 1) for w in (-1, 0, 1)]))
    nom, geo = [], []
    for f in sorted(glob.glob(os.path.join(d, "objets", "ponts-*.json"))):
        with open(f, encoding="utf-8") as fh:
            j = json.load(fh)
        w = shapely.transform(shapely.from_wkt([x[3] for x in j]), lambda p: np.stack(plan(p[:, 0], p[:, 1]), 1))
        k = np.isin(cle(np.floor(shapely.get_coordinates(shapely.centroid(w)) / 300).astype(np.int64)), pres)
        nom += [j[z][1] for z in np.nonzero(k)[0]]
        geo += w[k].tolist()
    geo = np.array(geo, dtype=object)
    touche, cx, mx = collections.defaultdict(list), shapely.get_x(shapely.centroid(geo)), (A[:, 0] + B[:, 0]) / 2
    bords = np.sort(mx)[::200000].tolist() + [np.inf]                 # par bandes, pour la mémoire
    bords[0] = -np.inf
    for u, w in zip(bords, bords[1:]):
        q, z = np.nonzero((cx >= u) & (cx < w))[0], np.nonzero((mx >= u - 2000) & (mx < w + 2000))[0]
        if len(q):
            for x, y in zip(*shapely.STRtree(shapely.linestrings(np.stack([A[z], B[z]], 1))).query(geo[q], predicate="dwithin", distance=3.0)):
                touche[int(q[x])].append(int(z[y]))
    nom_du_morceau = {m: nom[q] for q, l in touche.items() if nom[q] for m in l if pos[m] > 0}
    # Ceux qui portent la route : morceaux « sur ouvrage » mis bout à bout, puis tabliers jumeaux réunis
    s = np.nonzero(pos > 0)[0]
    r = []
    for l in reunir(A[s], B[s], G[s]):
        morceaux, forme = max(l, key=lambda x: x[1].length)
        c = shapely.get_coordinates(forme).mean(0)
        nu = [nom_du_morceau[int(s[m])] for x, _ in l for m in x if int(s[m]) in nom_du_morceau]
        r.append([str(noms[G[s[morceaux[0]]]]), float(c[0]), float(c[1]), 1, max(1, round(float(forme.length))), len(l), nu[0] if nu else "", int(s[morceaux[0]])])
    # Ceux qui passent au-dessus : l'ouvrage touche le tracé, aucune section du réseau n'y est notée sur un ouvrage
    dessus = []
    for q, l in touche.items():
        l = np.array(l)
        if (pos[l] > 0).any() or (pos[l] < 0).all():
            continue
        c = shapely.get_coordinates(shapely.minimum_rotated_rectangle(geo[q]))
        u, w = (c[1] - c[0], c[2] - c[1]) if len(c) >= 4 else (c[-1] - c[0], np.zeros(2))
        u, w = (u, w) if np.hypot(*u) >= np.hypot(*w) else (w, u)
        if np.abs(V[l] @ (u / max(np.hypot(*u), 1e-6))).min() > 0.8 and np.hypot(*u) > 1.3 * np.hypot(*w):
            continue                                                  # le long de la route : ni l'un ni l'autre, on ne sait pas
        o = geo[q].centroid
        dessus.append([str(noms[collections.Counter(G[l].tolist()).most_common(1)[0][0]]), o.x, o.y, 0, max(1, round(float(np.hypot(*u)))), 1, nom[q] or "", int(l[0])])
    p = shapely.points([x[1:3] for x in dessus])
    i, j = shapely.STRtree(p).query(p, predicate="dwithin", distance=25)
    r += [dessus[l[0]] for l in groupes(len(dessus), [(x, y) for x, y in zip(i, j) if x < y and dessus[x][0] == dessus[y][0]])]
    with open(os.path.join(d, "carte-ponts.json"), "w", encoding="utf-8") as fh:
        json.dump(r, fh, ensure_ascii=False)


# ── 5. Un fichier par réseau
def retenus(d):
    """Les objets d'OpenStreetMap que la règle donne à un gestionnaire : (code, sorte, id, lon, lat, étiquette, morceau)."""
    t = np.load(os.path.join(d, "carte-trace.npz"))
    demi, double, pos, gest, dist = t["demi"], t["double"], t["pos"], t["gests"][t["gest"]], np.load(os.path.join(d, "carte-voisines.npy"))
    with open(os.path.join(d, "carte-osm.jsonl"), encoding="utf-8") as fh:
        for k, ligne in enumerate(fh):
            s, ident, lon, lat, tag, m, z = json.loads(ligne)
            marge = (15 if double[m] else 5) if s in AU_BORD else 2
            if z <= demi[m] + marge and pos[m] >= 0 and not dist[k] < z:
                yield str(gest[m]), s, ident, lon, lat, tag, m


def reperes(d, morceaux, x, y, t):
    """« PR 12+300 (13) » de chaque point, d'après le bornage du ministère ; vide sur une bretelle et outre-mer."""
    axes, _ = cordes(d)
    routes, r = t["routes"][t["route"][morceaux]], np.full(len(morceaux), "", "U20")
    for n in np.unique(routes):
        k = np.nonzero(routes == n)[0]
        c = axes.get(str(n))
        if not n or not c:
            continue
        ou, q = segments(c).query_nearest(shapely.points(x[k], y[k]), max_distance=800, all_matches=False)
        for i, j in zip(k[ou], q):
            _, x1, y1, x2, y2, pr, dep, long = c[j]
            u = ((x[i] - x1) * (x2 - x1) + (y[i] - y1) * (y2 - y1)) / max((x2 - x1) ** 2 + (y2 - y1) ** 2, 1e-6)
            r[i] = f"{pr}+{int(round(min(max(u, 0), 1) * long, -1)):03d} ({dep.zfill(2)})"
    return routes, r


def enregistrer(fichier, doc):
    """site/donnees/reseaux.json : une fiche par ligne."""
    with open(fichier, "w", encoding="utf-8") as fh:
        ecrit = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))  # noqa: E731
        fh.write(ecrit({k: v for k, v in doc.items() if k != "reseaux"})[:-1] + ',"reseaux":[\n' + ",\n".join(ecrit(r) for r in doc["reseaux"]) + "\n]}\n")


def ecrire(d, sortie, date_osm, date_ign):
    t = np.load(os.path.join(d, "carte-trace.npz"))
    A, B, ligne, gest = t["a"], t["b"], t["ligne"], t["gests"][t["gest"]]
    par = collections.defaultdict(lambda: collections.defaultdict(list))
    for c, s, ident, lon, lat, tag, m in retenus(d):
        par[c][s].append([lon, lat, m, ident, tag])
    with open(os.path.join(d, "carte-ponts.json"), encoding="utf-8") as fh:
        l = json.load(fh)
    lon, lat = degres([p[1] for p in l], [p[2] for p in l])
    for p, u, w in zip(l, lon, lat):
        par[p[0]]["ponts"].append([float(u), float(w), p[7], p[3], p[4], p[5], p[6]])
    fichier = os.path.join(SITE, "donnees", "reseaux.json")
    with open(fichier, encoding="utf-8") as fh:
        doc = json.load(fh)
    fiches = {x["id"]: x for x in doc["reseaux"]}
    os.makedirs(sortie, exist_ok=True)
    for rid, codes in codes_par_reseau().items():
        f = fiches[rid]
        for k in ("objets", "peu", "objetsDate"):
            f.pop(k, None)
        if not f["km"]:
            continue
        k = np.nonzero(np.isin(gest, codes))[0]
        fins = np.nonzero((np.diff(ligne[k]) != 0) | (np.diff(k) != 1) | (np.hypot(*(A[k][1:] - B[k][:-1]).T) > 0.5))[0] + 1
        lignes = [shapely.linestrings(np.vstack([A[p], B[p[-1:]]])) for p in np.split(k, fins)]
        lignes = shapely.simplify(shapely.get_parts(shapely.line_merge(shapely.multilinestrings(lignes))), 8)
        # Un bout de moins de 300 m à plus de 5 km de tout le reste est un accroc de rapprochement : retiré, avec ses objets
        blocs = groupes(len(lignes), zip(*shapely.STRtree(lignes).query(lignes, predicate="dwithin", distance=5000)))
        lignes = lignes[[i for l in blocs if sum(lignes[i].length for i in l) >= 300 for i in l]]
        trace = []
        for x in sorted(lignes, key=lambda x: -x.length):
            c = np.stack(degres(*shapely.get_coordinates(x).T), 1)
            c = np.round(c * 1e5).astype(int)
            trace.append(np.vstack([c[:1], np.diff(c, axis=0)]).ravel().tolist())
        objets = {s: [o for c in codes for o in par[c].get(s, ())] for s in ORDRE}
        arbre = shapely.STRtree(lignes)
        for s, l in objets.items():
            if l:
                pres = arbre.query(shapely.points(np.stack(plan([o[0] for o in l], [o[1] for o in l]), 1)), predicate="dwithin", distance=100)[0]
                objets[s] = [l[i] for i in np.unique(pres)]
        tous = [o for s in ORDRE for o in objets[s]]
        x, y = plan([o[0] for o in tous], [o[1] for o in tous]) if tous else (np.zeros(0), np.zeros(0))
        routes, pr = reperes(d, np.array([o[2] for o in tous], int), x, y, t) if tous else ([], [])
        noms = sorted({str(r) for r in routes}, key=lambda r: rg.cle_route(r) if r else (0,)) if tous else []
        i, familles = 0, {}
        for s in ORDRE:
            lot = []
            for o in objets[s]:
                lot.append([round(o[0] * 1e6), round(o[1] * 1e6), noms.index(str(routes[i])), str(pr[i])] + o[3:])
                i += 1
            familles[s] = sorted(lot, key=lambda o: (o[2], o[0], o[1]))
        with open(os.path.join(sortie, rid + ".json"), "w", encoding="utf-8") as fh:
            json.dump({"id": rid, "nom": f["nom"], "km": f["km"], "dates": {"ign": date_ign, "osm": date_osm}, "sources": LICENCES, "routes": noms, "trace": trace, "objets": familles}, fh, ensure_ascii=False, separators=(",", ":"))
        nombre = {s: len(l) for s, l in familles.items()}
        nombre["ponts"] = sum(p[4] for p in familles["ponts"])
        f["objets"] = {s: nombre[s] for s in ORDRE if s != "ralentisseurs" and (s not in AU_BORD or nombre[s] >= f["km"])}
        f["peu"] = {s: nombre[s] for s in AU_BORD if s not in f["objets"]}
        f["objetsDate"] = date_osm
        print(rid.ljust(30), f["km"], nombre, "| sans nombre :", ", ".join(f["peu"]) or "-")
    enregistrer(fichier, doc)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--travail", required=True)
    p.add_argument("--objets", required=True)
    p.add_argument("--date-osm", required=True)
    p.add_argument("--date-ign", required=True)
    p.add_argument("--etapes", default="telecharger,trace,osm,voisines,ponts,ecrire")
    p.add_argument("--sortie", default=os.path.join(SITE, "accueil", "donnees", "reseaux-carte"))
    a = p.parse_args()
    d = os.path.join(a.travail, "reseaux")
    for e in a.etapes.split(","):
        {"telecharger": lambda: telecharger(d), "trace": lambda: tracer(d), "osm": lambda: lire_osm(d, a.objets), "voisines": lambda: voisines(d), "ponts": lambda: ponts(d),
         "ecrire": lambda: ecrire(d, a.sortie, a.date_osm, a.date_ign)}[e]()
        print("étape faite :", e, flush=True)
