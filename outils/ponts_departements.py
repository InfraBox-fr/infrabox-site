"""Ponts qui portent les routes de chaque département : la carte et le nombre que l'accueil affiche.

Écrit `site/accueil/donnees/ponts-departements/<code>.json` (au format de `reseaux_carte.py`, sans tracé : la carte de
fond montre les routes) et, dans `site/donnees/reseaux.json`, `ponts` : { code du département: nombre }.

Source : BD TOPO de l'IGN, Licence Ouverte 2.0. Rien d'OpenStreetMap.

  python -B outils/ponts_departements.py --travail TRAVAIL --date-ign 2026-12-24 [--etapes telecharger,ponts,ecrire]

La règle :
  - une section de route classée « Départementale », en service, notée sur un ouvrage (au-dessus du sol) ;
  - les sections mises bout à bout font un tablier ; deux tabliers côte à côte font un pont (même règle que reseaux_carte.py) ;
  - le département est le gestionnaire que note la BD TOPO : une route confiée à une métropole n'est pas comptée ; un pont en
    limite, noté à deux départements, est compté chez chacun ;
  - point de repère : celui du département dans la BD TOPO, sur la même route, à 30 m au plus ; vide sinon. La distance suit le tracé.
"""
import argparse
import collections
import glob
import json
import os
import re
import urllib.parse

import numpy as np
import shapely

import reseaux_carte as rc
import reseaux_gestionnaires as rg

PAGE = 5000
FICHES = os.path.join(rc.SITE, "donnees", "reseaux.json")
SORTIE = os.path.join(rc.SITE, "accueil", "donnees", "ponts-departements")
SECTION = re.compile(r"^(\w+)-(.+)-([A-Z])-\d+$")                   # « 02-D74-U-6 » : département, route, côté, rang
SECTIONS = "cpx_classement_administratif LIKE '%Départementale%' AND position_par_rapport_au_sol IN ('1','2','3','4')"
ATTRIBUTS = "nature,position_par_rapport_au_sol,etat_de_l_objet,cpx_numero,cpx_gestionnaire,cpx_classement_administratif,insee_commune_droite,insee_commune_gauche"
# nom du fichier → couche, attributs, filtre
COUCHES = {
    "ponts": ("troncon_de_route", ATTRIBUTS, SECTIONS),
    "axes": ("section_de_points_de_repere", "identifiant_de_section,gestionnaire", "numero_de_route LIKE 'D%'"),
    "bornes": ("point_de_repere", "identifiant_de_section,numero,abscisse,type_de_pr", "route LIKE 'D%'"),
    "noms-lignes": ("construction_lineaire", "toponyme", "nature='Pont' AND toponyme IS NOT NULL"),
    "noms-surfaces": ("construction_surfacique", "toponyme", "nature='Pont' AND toponyme IS NOT NULL"),
}


def telecharger(d):
    """WFS de la Géoplateforme, une requête à la fois ; reprend où il s'est arrêté."""
    for nom, (couche, attributs, cql) in COUCHES.items():
        i = 0
        while True:
            f = os.path.join(d, f"{nom}-{i:06d}.npz")
            if os.path.exists(f):
                n = int(np.load(f)["n"])
            else:
                o = json.loads(rg.obtenir(rg.WFS + f"{couche}&COUNT={PAGE}&STARTINDEX={i}&PROPERTYNAME=cleabs,{attributs},geometrie&CQL_FILTER=" + urllib.parse.quote(cql)))["features"]
                n, pts, lon, obj = len(o), [np.zeros((0, 2), np.int32)], [], []
                for j, x in enumerate(o):
                    g = x["geometry"]
                    if not g:
                        continue
                    for l in {"Point": lambda c: [[c]], "LineString": lambda c: [c], "MultiLineString": lambda c: c, "Polygon": lambda c: c[:1], "MultiPolygon": lambda c: [q[0] for q in c]}[g["type"]](g["coordinates"]):
                        l = np.array([c[:2] for c in l])
                        if nom == "axes":                               # à 1 m près : trois fois moins de points
                            l = shapely.get_coordinates(shapely.simplify(shapely.linestrings(l), 1e-5))
                        pts.append(np.round(l * 1e6).astype(np.int32))
                        lon.append(len(l))
                        obj.append(j)
                meta = np.array([[str(x["properties"].get(a) if x["properties"].get(a) is not None else "") for a in attributs.split(",")] for x in o])
                np.savez_compressed(f, n=n, pts=np.concatenate(pts), longueurs=np.array(lon, np.int32), objet=np.array(obj, np.int32), meta=meta)
                print(nom, i, n, os.path.getsize(f) // 1024, "Ko", flush=True)
            if n < PAGE:
                break
            i += PAGE


def lire(d, nom):
    """Page par page : les attributs, les points en mètres, le numéro de ligne de chaque point et l'objet de chaque ligne."""
    for f in sorted(glob.glob(os.path.join(d, nom + "-[0-9]*.npz"))):
        q = np.load(f)
        yield q["meta"], np.stack(rc.plan(*(q["pts"].T * 1e-6)), 1), np.repeat(np.arange(len(q["longueurs"])), q["longueurs"]), q["objet"]


def lignes(d, nom):
    """Chaque ligne d'une couche : (attributs de son objet, points)."""
    for m, p, ligne, objet in lire(d, nom):
        bouts = np.searchsorted(ligne, np.arange(len(objet) + 1))
        for k, (a, b) in enumerate(zip(bouts, bouts[1:])):
            if b - a:
                yield m[objet[k]], p[a:b]


# Noms de gestionnaire de la BD TOPO qui ne sont pas celui du département
AUTRES_NOMS = {"Collectivité territoriale de Martinique": "972", "Collectivité territoriale de Guyane": "973", "Réunion": "974"}
DES_BORNES = {"67": "6AE", "68": "6AE"}                                # le code de l'Alsace dans les points de repère
ALSACE = "Collectivité européenne d'Alsace"                            # ses ponts vont au Bas-Rhin ou au Haut-Rhin, selon la commune


def codes_des_gestionnaires():
    """Nom du département → son code."""
    with open(FICHES, encoding="utf-8") as fh:
        c = {x["nom"]: x["departements"][0] for x in json.load(fh)["reseaux"] if x["type"] == "departement" and len(x["departements"]) == 1}
    return {**c, "Corse-du-Sud": "2A", "Haute-Corse": "2B", "Bas-Rhin": "67", "Haut-Rhin": "68"}


class Reperes:
    """« 12+340 » d'un point d'une route : le dernier point de repère avant lui, et la distance le long de la route."""

    def __init__(self, d, utiles):
        """« utiles » : les (département, route) qui ont un pont."""
        self.par = collections.defaultdict(list)                       # (département, route) → [(section, axe, ligne)]
        for m, p in lignes(d, "axes"):
            q = SECTION.match(str(m[0]))
            if q and (q[1], q[2]) in utiles and len(p) > 1:
                self.par[q[1], q[2]].append((q[0], (q[1], q[2], q[3]), shapely.simplify(shapely.linestrings(p), 1.0)))
        self.sections, self.routes = collections.defaultdict(list), collections.defaultdict(set)
        for (section, numero, abscisse, sorte), (xy,) in lignes(d, "bornes"):
            q = SECTION.match(str(section))
            # « PRF », la fin de la route, n'est pas une borne : son numéro est 999, ou celui du dernier point de repère
            if q and (q[1], q[2]) in utiles and sorte != "PRF" and numero.isdigit() and numero != "999" and abscisse not in ("", "None"):
                self.sections[q[0]].append((xy, int(numero), float(abscisse)))
                self.routes[q[1], q[2], q[3]].add((int(numero), float(abscisse)))
        # Abscisse depuis le début de la route : sûre seulement si elle croît avec le numéro (certains départements la laissent à zéro)
        self.routes = {k: sorted(v) for k, v in self.routes.items()}
        self.croit = {k: len(v) > 1 and all(a[0] < b[0] and a[1] < b[1] for a, b in zip(v, v[1:])) for k, v in self.routes.items()}

    def __call__(self, dep, route, x, y):
        o = shapely.Point(x, y)
        proches = min(((l.distance(o), k) for k, (_, _, l) in enumerate(self.par.get((dep, route), ()))), default=(99, 0))
        if proches[0] > 30:
            return ""
        section, axe, l = self.par[dep, route][proches[1]]
        ici = l.project(o)
        b = sorted((float(l.project(p)), n, a) for p, n, a in ((shapely.Point(xy), n, a) for xy, n, a in self.sections.get(section, ())) if l.distance(p) < 30)
        if not b:
            return ""
        sens = 1 if b[-1][1] >= b[0][1] else -1
        # Le point de repère qui précède, sur la même section
        avant = [(sens * (ici - m), n) for m, n, _ in b if sens * (ici - m) >= -1]
        if not avant and self.croit.get(axe):                           # il est sur la section d'avant : par l'abscisse
            m, _, a = min(b, key=lambda v: abs(v[0] - ici))
            a += sens * (ici - m)
            avant = [(a - v, n) for n, v in self.routes[axe] if v <= a + 1]
        reste, n = min(avant, default=(9999, 0))
        return f"{n}+{10 * round(max(reste, 0) / 10):03d}" if reste <= 2000 else ""   # plus loin, une borne manque : on ne dit rien


def ponts(d):
    codes, meta, A, B, sec, n = codes_des_gestionnaires(), [], [], [], [], 0
    for m, p, ligne, objet in lire(d, "ponts"):
        k = np.nonzero(np.diff(ligne) == 0)[0]                          # segments de deux points d'une même ligne
        A, B, sec, meta, n = A + [p[k]], B + [p[k + 1]], sec + [objet[ligne[k]] + n], meta + [m], n + len(m)
    meta, A, B, sec = (np.concatenate(v) for v in (meta, A, B, sec))
    plein = np.hypot(*(B - A).T) > 0.01
    A, B, sec = A[plein], B[plein], sec[plein]
    service = (meta[:, 2] == "En service") & ~np.isin(meta[:, 0], ["Sentier", "Chemin"])
    qui = {**codes, **AUTRES_NOMS}
    a_qui = [{qui[g.strip()] for g in str(m[4]).split("/") if g.strip() in qui} | ({str(m[6] or m[7])[:2]} & {"67", "68"} if ALSACE in m[4] else set()) for m in meta]
    inconnus = collections.Counter(g.strip() for x in meta[service, 4] for g in str(x).split("/") if g.strip() not in qui and g.strip() != ALSACE)
    print("sections en service", int(service.sum()), "| sans département reconnu :", dict(inconnus.most_common(20)), flush=True)
    numero = [str(m[3]).split("/")[0] for m in meta]
    reperes = Reperes(d, {(DES_BORNES.get(c, c), numero[i]) for i in range(len(meta)) for c in a_qui[i]})
    noms = [(str(m[0]), shapely.linestrings(p)) for m, p in lignes(d, "noms-lignes") if len(p) > 1] + [(str(m[0]), shapely.polygons(p)) for m, p in lignes(d, "noms-surfaces") if len(p) > 3]
    arbre, r = shapely.STRtree([g for _, g in noms]), {}
    for code in sorted(set(codes.values())):
        k = np.nonzero(service[sec] & np.array([code in a_qui[i] for i in range(len(meta))])[sec])[0]
        if not len(k):
            continue
        l = []
        for pont in rc.reunir(A[k], B[k], np.zeros(len(k), int)):
            morceaux, forme = max(pont, key=lambda x: x[1].length)
            x, y = shapely.get_coordinates(forme).mean(0)
            routes = collections.Counter(numero[sec[k[m]]] for t, _ in pont for m in t)
            route = max(sorted(routes), key=routes.get)
            nom = [noms[i][0] for i in arbre.query(forme, predicate="dwithin", distance=3.0)]
            l.append([float(x), float(y), route, reperes(DES_BORNES.get(code, code), route, x, y), max(1, round(float(forme.length))), len(pont), nom[0] if nom else ""])
        r[code] = l
    with open(os.path.join(d, "ponts.json"), "w", encoding="utf-8") as fh:
        json.dump(r, fh, ensure_ascii=False)
    print(len(r), "départements,", sum(map(len, r.values())), "ponts,", sum(1 for l in r.values() for x in l if x[3]), "avec un point de repère,", sum(1 for l in r.values() for x in l if x[6]), "nommés")


def ecrire(d, date_ign):
    with open(os.path.join(d, "ponts.json"), encoding="utf-8") as fh:
        par = json.load(fh)
    with open(FICHES, encoding="utf-8") as fh:
        doc = json.load(fh)
    os.makedirs(SORTIE, exist_ok=True)
    for f in glob.glob(os.path.join(SORTIE, "*.json")):
        os.remove(f)
    noms = {c: n for n, c in codes_des_gestionnaires().items()}
    for code, l in par.items():
        lon, lat = rc.degres([x[0] for x in l], [x[1] for x in l])
        routes = sorted({x[2] for x in l}, key=lambda r: (re.sub(r"\d.*", "", r), int((re.findall(r"\d+", r) or [0])[0]), r))
        points = sorted([round(float(u) * 1e6), round(float(v) * 1e6), routes.index(x[2]), x[3], 1, x[4], x[5], x[6]] for x, u, v in zip(l, lon, lat))
        with open(os.path.join(SORTIE, code + ".json"), "w", encoding="utf-8") as fh:
            json.dump({"id": "departement-" + code, "nom": noms[code], "dates": {"ign": date_ign}, "sources": {"ign": rc.LICENCES["ign"]}, "routes": routes, "trace": [], "objets": {"ponts": points}}, fh, ensure_ascii=False, separators=(",", ":"))
    for x in doc["reseaux"]:
        if x["type"] == "departement":
            x.pop("ponts", None)
            n = {c: len(par[c]) for c in x["departements"] if c in par}
            if n:
                x["ponts"] = n
    rc.enregistrer(FICHES, doc)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--travail", required=True)
    p.add_argument("--date-ign", required=True)
    p.add_argument("--etapes", default="telecharger,ponts,ecrire")
    a = p.parse_args()
    for e in a.etapes.split(","):
        {"telecharger": lambda: telecharger(a.travail), "ponts": lambda: ponts(a.travail), "ecrire": lambda: ecrire(a.travail, a.date_ign)}[e]()
        print("étape faite :", e, flush=True)
