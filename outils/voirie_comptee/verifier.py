#!/usr/bin/env python3
"""Relit à la source, en direct, 30 communes tirées au sort et les compare aux fichiers livrés avec le site.

    python3 outils/voirie_comptee/verifier.py [--graine 20261226] [--nombre 30]

Le chiffre du site doit être celui de la source, au mètre, pour les deux années. Une commune dont l'année d'avant est écartée
(SANS_ANNEE_D_AVANT) est signalée à part. Code de sortie 1 au premier écart.
"""
import argparse
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from preparer import JEU, SANS_ANNEE_D_AVANT, SITE, VARIABLE, demander  # noqa: E402

p = argparse.ArgumentParser()
p.add_argument("--graine", type=int, default=20261226)
p.add_argument("--nombre", type=int, default=30)
a = p.parse_args()
livres, annees = {}, None
for f in (SITE / "accueil" / "donnees" / "voirie").glob("*.json"):
    j = json.loads(f.read_text(encoding="utf-8"))
    annees = j.pop("_meta")["annees"]
    livres.update(j)
tirees = random.Random(a.graine).sample(sorted(livres), a.nombre)
codes = ",".join(f'"{c}"' for c in tirees)
source = {}
for an in annees:
    r = demander(JEU + "/records", {"where": f"variable=\"{VARIABLE}\" and exercice=date'{an}' and code_insee in ({codes})",
                                    "select": "code_insee,commune,valeur", "limit": 100})
    source[an] = {x["code_insee"]: x for x in r["results"]}
faux = 0
for c in tirees:
    officiel = [source[an].get(c, {}).get("valeur") for an in annees]
    if c in SANS_ANNEE_D_AVANT.get(annees[0], ()):
        officiel[0] = None
    juste = livres[c][:2] == officiel
    faux += not juste
    print("ok  " if juste else "FAUX", c, source[annees[1]].get(c, {}).get("commune"), "site", livres[c][:2], "source", officiel)
print(f"{a.nombre - faux} sur {a.nombre} identiques, années {annees[0]} et {annees[1]}")
sys.exit(1 if faux else 0)
