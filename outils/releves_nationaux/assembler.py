"""Écrit site/donnees/communes/<dep>.json et resume.json à partir des comptes OSM et de la couverture Panoramax.

Comptes OSM d'une commune : ceux de l'extrait qui en donne le plus (les extraits régionaux de Geofabrik débordent
de leur région ; une commune entière n'est complète que dans l'extrait de sa région). Une commune d'une région
comptée sans aucun objet reçoit des zéros.
"""
import argparse
import json
import os
import time
from collections import Counter, defaultdict

from communs import REGION_DU_DEP, charger_contours, dep_de, ecrire_json, journal

MENTIONS = ["© contributeurs OpenStreetMap, ODbL 1.0", "Panoramax (IGN et contributeurs)"]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--travail", required=True)
    p.add_argument("--site", required=True, help="dossier site/ du dépôt infrabox-site")
    a = p.parse_args()
    codes, _, _, nom_contours = charger_contours(a.travail)
    d_osm = os.path.join(a.travail, "osm")
    regions = {}
    for f in sorted(os.listdir(d_osm)) if os.path.isdir(d_osm) else []:
        if f.endswith(".json"):
            r = json.load(open(os.path.join(d_osm, f)))
            regions[r["region"]] = r
    objets = next(iter(regions.values()))["objets"] if regions else []
    meilleur = {}
    for nom, r in regions.items():
        for code, v in r["comptes"].items():
            if code not in meilleur or sum(v) > sum(meilleur[code][1]):
                meilleur[code] = (nom, v)
    pano_chemin = os.path.join(a.travail, "couverture.json")
    pano = json.load(open(pano_chemin)) if os.path.exists(pano_chemin) else {"communes": {}, "releve": {}}
    date_pano = (pano["releve"].get("fin") or "")[:10] or None

    par_dep = defaultdict(dict)
    regions_du_dep = defaultdict(set)
    for code in codes:
        dep = dep_de(code)
        e = {}
        if code in meilleur:
            nom, v = meilleur[code]
            e["osm"] = dict(zip(objets, v))
            regions_du_dep[dep].add(nom)
        elif REGION_DU_DEP.get(dep) in regions:
            e["osm"] = {o: 0 for o in objets}
            regions_du_dep[dep].add(REGION_DU_DEP[dep])
        if code in pano["communes"]:
            e["pano"] = pano["communes"][code]
        if e:
            par_dep[dep][code] = e

    dossier = os.path.join(a.site, "donnees", "communes")
    os.makedirs(dossier, exist_ok=True)
    genere = time.strftime("%Y-%m-%d")
    tailles = {}
    for dep, communes in sorted(par_dep.items()):
        reg = REGION_DU_DEP.get(dep)
        meta = {
            "genere": genere,
            "osm": {"date": regions[reg]["date"] if reg in regions else None,
                    "regions": {n: regions[n]["date"] for n in sorted(regions_du_dep[dep])},
                    "source": "extraits régionaux Geofabrik, rattachement par point dans polygone (contours Etalab " + nom_contours + ")"},
            "pano": {"date": date_pano, "source": "grille publique api.panoramax.xyz, zoom 11"},
            "mentions": MENTIONS,
        }
        chemin = os.path.join(dossier, f"{dep}.json")
        ecrire_json(chemin, {"_meta": meta, **communes})
        tailles[dep] = os.path.getsize(chemin)

    niveaux = Counter()
    tot_pano = Counter()
    for code, c in pano["communes"].items():
        if code in ARRONDISSEMENTS:
            continue
        niveaux[c["niveau"]] += 1
        for k in ("photos", "photos360", "cases", "cases360"):
            tot_pano[k] += c[k]
    tot_osm = Counter()
    n_osm = 0
    for dep, communes in par_dep.items():
        for code, e in communes.items():
            if "osm" in e and code not in ARRONDISSEMENTS:
                n_osm += 1
                tot_osm.update(e["osm"])
    resume = {
        "genere": genere,
        "communes": sum(1 for c in codes if c not in ARRONDISSEMENTS),
        "communes_osm": n_osm,
        "communes_pano": sum(1 for c in pano["communes"] if c not in ARRONDISSEMENTS),
        "osm": {"dates": {n: r["date"] for n, r in sorted(regions.items())}, "totaux": dict(tot_osm)},
        "pano": {"date": date_pano, "niveaux": {"insuffisante": niveaux[0], "partielle": niveaux[1], "bonne": niveaux[2],
                                                 "très bonne": niveaux[3]}, "totaux": dict(tot_pano)},
        "note": "Les arrondissements municipaux de Paris, Lyon et Marseille figurent aussi, en plus de leur commune ; "
                "ils sont exclus des totaux.",
        "mentions": MENTIONS,
    }
    ecrire_json(os.path.join(dossier, "resume.json"), resume)
    journal(f"{len(par_dep)} fichiers départementaux, {sum(tailles.values()) / 1e6:.1f} Mo en tout, "
            f"plus gros : {max(tailles.items(), key=lambda x: x[1]) if tailles else None}")


ARRONDISSEMENTS = {f"751{k:02d}" for k in range(1, 21)} | {f"6938{k}" for k in range(1, 10)} | {f"132{k:02d}" for k in range(1, 17)}

if __name__ == "__main__":
    main()
