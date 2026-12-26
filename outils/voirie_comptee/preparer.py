#!/usr/bin/env python3
"""Voirie communale comptée par l'État : fabrique site/accueil/donnees/voirie/<dep>.json (une fois par an).

Source : « Dotations des communes - montants et critères », producteur DGCL, publié par l'OFGL (data.ofgl.fr),
variable « Longueur de voirie en mètres ». Le chiffre est recopié tel quel, en mètres ; rien n'est calculé ici.
Centres des communes (pour ouvrir la carte officielle au bon endroit) : geo.api.gouv.fr, Licence Ouverte 2.0.

    python3 outils/voirie_comptee/preparer.py --travail DOSSIER [--annees 2025,2026] [--relire]

DOSSIER, hors du dépôt, garde les réponses reçues ; --relire les redemande. Sans dépendance, Python 3.9 ou plus.
Réseau poli : `User-Agent: client-generique/1.0`, une requête toutes les 2 s, arrêt sur un refus (401, 403, 429).
"""
import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

UA = "client-generique/1.0"
SITE = Path(__file__).resolve().parents[2] / "site"
JEU = "https://data.ofgl.fr/api/explore/v2.1/catalog/datasets/dotations-communes"
VARIABLE = "Longueur de voirie en mètres"
INSEE = re.compile(r"^(\d{5}|2[AB]\d{3})$")
# Communes dont le premier des deux chiffres ne vaut pas pour leur territoire d'aujourd'hui : il n'est pas montré.
# Neussargues en Pinatelle (Cantal) a été défaite en cinq communes le 1er janvier 2025.
SANS_ANNEE_D_AVANT = {2025: {"15031", "15035", "15047", "15141", "15171"}}


def demander(url, params=None):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    time.sleep(2)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=240) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        sys.exit(f"{url.split('?')[0]} : refus ou erreur {e.code}, arrêt.")


def garder(fichier, relire, fabrique):
    if relire or not fichier.exists():
        fichier.write_text(json.dumps(fabrique(), ensure_ascii=False), encoding="utf-8")
    return json.loads(fichier.read_text(encoding="utf-8"))


def longueurs(lignes, annee):
    """{ insee: mètres } ; s'arrête si la source n'a plus la forme attendue."""
    sortie = {}
    for r in lignes:
        code, v = r["code_insee"], r["valeur"]
        assert INSEE.match(code or ""), f"{annee} : code {code}"
        assert str(r["exercice"])[:4] == str(annee) and r["unite"] == "metres", f"{annee} {code} : année ou unité"
        assert code not in sortie, f"{annee} {code} : en double"
        if v is None or v <= 0:
            continue                                                    # inconnu : pas de ligne sur le site, jamais zéro
        assert v == int(v) and v < 5_000_000, f"{annee} {code} : {v}"
        sortie[code] = int(v)
    assert len(sortie) > 34_000, f"{annee} : {len(sortie)} communes seulement"
    return sortie


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--travail", type=Path, required=True)
    p.add_argument("--annees", default="2025,2026", help="deux années qui se suivent")
    p.add_argument("--relire", action="store_true")
    a = p.parse_args()
    avant, apres = (int(x) for x in a.annees.split(","))
    assert apres == avant + 1, "deux années qui se suivent"
    a.travail.mkdir(parents=True, exist_ok=True)

    fiche = garder(a.travail / "fiche.json", a.relire, lambda: demander(JEU))
    recues = {}
    for an in (avant, apres):
        recues[an] = longueurs(garder(a.travail / f"voirie-{an}.json", a.relire, lambda: demander(JEU + "/exports/json", {
            "where": f"variable=\"{VARIABLE}\" and exercice=date'{an}'",
            "select": "exercice,code_insee,commune,unite,valeur"})), an)
    centres = {c["code"]: c["centre"]["coordinates"] for c in garder(a.travail / "centres.json", a.relire, lambda: demander(
        "https://geo.api.gouv.fr/communes", {"fields": "code,centre", "format": "json"})) if c.get("centre")}

    meta = {"source": "DGCL, critères de répartition des dotations, publiés par l’OFGL", "annees": [avant, apres],
            "maj": fiche["metas"]["default"]["modified"][:10], "releve": date.today().isoformat()}
    ecartees, total, sans = SANS_ANNEE_D_AVANT.get(avant, set()), 0, []
    dossier = SITE / "accueil" / "donnees" / "voirie"
    dossier.mkdir(parents=True, exist_ok=True)
    attendus = set()
    for f in sorted((SITE / "accueil" / "donnees" / "territoires").glob("*.json")):
        communes, sortie = json.loads(f.read_text(encoding="utf-8"))["communes"], {}
        for code in sorted(communes):
            if f.stem != (code[:3] if code[:2] in ("97", "98") else code[:2]):
                continue                                                # territoire qui déborde sur le département voisin
            v = recues[apres].get(code)
            if not v:
                sans.append(code)
                continue
            lon, lat = centres[code]
            sortie[code] = [None if code in ecartees else recues[avant].get(code), v, round(lon, 3), round(lat, 3)]
        if sortie:
            attendus.add(f.name)
            total += len(sortie)
            (dossier / f.name).write_text(json.dumps({"_meta": meta, **sortie}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for f in dossier.glob("*.json"):
        if f.name not in attendus:
            f.unlink()
    gros = sum(1 for c, v in recues[apres].items() if recues[avant].get(c) and 100 * abs(v - recues[avant][c]) >= 10 * recues[avant][c])
    print(f"{total} communes dans {len(attendus)} fichiers ; {len(sans)} sans chiffre, dont "
          f"{sum(c.startswith('97') for c in sans)} outre-mer ; {len(recues[apres].keys() - set(centres))} inconnues du site ; "
          f"{gros} changent de 10 % ou plus")
    print("Sans chiffre, en métropole :", " ".join(c for c in sans if not c.startswith("97")))


if __name__ == "__main__":
    main()
