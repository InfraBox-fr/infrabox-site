"""Page d'accueil : communes traversées par chaque réseau, dans site/accueil/donnees/reseaux/<id>.json ({ insee: nom }).

L'agent d'une DIR, d'une région ou d'une société d'autoroute touche une ligne de « Données » : l'accueil lui propose ces communes-là.
Un fichier par réseau, lu seulement quand son encart s'ouvre.

À lancer après outils/reseaux_gestionnaires.py, avec le même dossier de travail : même tracé (`trace-rrn.npz`), même règle
(« traversée » : au moins 100 m du réseau y passent). Le nombre de communes doit être celui de donnees/reseaux.json, sinon rien
n'est écrit. Les arrondissements de Marseille, Lyon et Paris sont ramenés à leur commune. Les noms sont ceux du site
(accueil/donnees/territoires/). Aucun appel réseau. Python 3.10 ou plus, avec numpy et shapely.
Une autoroute pas encore ouverte n'a pas de fichier.

  python outils/accueil/communes_des_reseaux.py --travail $TRAVAIL [--reseaux site/donnees/reseaux.json]     # moins d'une minute
"""
import argparse
import collections
import json
import os
import re
import shutil
import sys

ICI = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(ICI, "..", "..", "site")
sys.path.insert(0, os.path.join(ICI, ".."))
import numpy as np  # noqa: E402
import reseaux_gestionnaires as rg  # noqa: E402


def dep_de(insee):
    return insee[:3] if insee[:2] in ("97", "98") else insee[:2]


def commune_de(insee):
    """Un arrondissement n'est pas une commune : 13211 → 13055."""
    return "13055" if re.fullmatch(r"132(0[1-9]|1[0-6])", insee) else "69123" if re.fullmatch(r"6938[1-9]", insee) else "75056" if re.fullmatch(r"751(0[1-9]|1\d|20)", insee) else insee


def reseau_national(dossier):
    """Métropole : {id: [insee]}, d'après le tracé où chaque morceau porte déjà sa commune et son gestionnaire."""
    t = np.load(os.path.join(dossier, "trace-rrn.npz"))
    longueur, (codes, com), (gestionnaires, gest) = t["l"] * t["poids"], np.unique(t["commune"], return_inverse=True), np.unique(t["gestionnaire"], return_inverse=True)
    r = {}
    for id_, codes_table in [(x[0], x[3]) for x in rg.DIR + rg.REGIONS] + [(x[0], x[4]) for x in rg.SOCIETES]:
        garder = np.isin(gest, np.nonzero(np.isin(gestionnaires, codes_table))[0])
        par = np.bincount(com[garder], weights=longueur[garder], minlength=len(codes))
        r[id_] = [str(codes[i]) for i in np.nonzero(par >= 100)[0] if codes[i]]
    return r


def outre_mer(travail, dossier):
    """Outre-mer : routes nationales de la région ou des services de l'État, d'après la BD TOPO."""
    import shapely
    from communs import charger_contours
    voulus, lignes = {g: x[1] for x in rg.OUTRE_MER for g in x[6]}, collections.defaultdict(list)
    for f in sorted(os.listdir(os.path.join(dossier, "geo"))):
        d = np.load(os.path.join(dossier, "geo", f))
        meta, objet = d["meta"], d["objet"]
        if not any(str(m[1]) in voulus for m in meta):
            continue
        pts, fins = d["pts"], np.cumsum(d["longueurs"])
        for k, o in enumerate(objet):
            numero, gest, ty, _ = meta[o]
            if str(gest) in voulus:
                lignes[voulus[str(gest)]].append((str(numero), str(ty), pts[fins[k - 1] if k else 0:fins[k]]))
    codes, geoms, _, _ = charger_contours(travail)
    arbre, r = shapely.STRtree(geoms), {}
    for _, id_, _, _, _, deps, _ in rg.OUTRE_MER:
        t = rg.troncons(lignes[id_])
        r[id_] = [c for c in rg.resume_communes(t, rg.par_commune(t, geoms, arbre), codes) if dep_de(c) in deps]
    return r


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--travail", required=True)
    p.add_argument("--reseaux", default=os.path.join(SITE, "donnees", "reseaux.json"))
    a = p.parse_args()
    dossier = os.path.join(a.travail, "reseaux")
    with open(a.reseaux, encoding="utf-8") as fh:
        attendus = {r["id"]: r["communes"] for r in json.load(fh)["reseaux"] if r["type"] in ("dir", "region", "autoroute") and r["km"]}
    brutes = {k: v for k, v in {**reseau_national(dossier), **outre_mer(a.travail, dossier)}.items() if v}
    listes = {k: sorted({commune_de(c) for c in v}) for k, v in brutes.items()}
    noms = {}
    for f in os.listdir(os.path.join(SITE, "accueil", "donnees", "territoires")):
        with open(os.path.join(SITE, "accueil", "donnees", "territoires", f), encoding="utf-8") as fh:
            noms.update(json.load(fh)["communes"])
    ecarts = [f"{i} : {len(listes.get(i, []))} communes, {attendus.get(i)} attendues" for i in sorted({*attendus, *listes})
              if attendus.get(i) not in (len(listes.get(i, [])), len(brutes.get(i, [])))]
    ecarts += [f"{i} : {c} sans nom sur le site" for i, l in listes.items() for c in l if c not in noms]
    if ecarts:
        sys.exit("Rien n'est écrit.\n" + "\n".join(ecarts))
    sortie = os.path.join(SITE, "accueil", "donnees", "reseaux")
    shutil.rmtree(sortie, ignore_errors=True)
    os.makedirs(sortie)
    total = 0
    for i, l in listes.items():
        with open(os.path.join(sortie, i + ".json"), "w", encoding="utf-8") as fh:
            total += fh.write(json.dumps({c: noms[c] for c in l}, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(listes)} réseaux, {sum(map(len, listes.values()))} communes, {total // 1024} Ko")
