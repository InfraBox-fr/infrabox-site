"""Télécharge les contours communaux simplifiés d'Etalab (Licence Ouverte), ceux que sert geo.api.gouv.fr."""
import argparse
import os
import time
import urllib.request

from communs import CONTOURS_URL, UA_GENERIQUE, journal

p = argparse.ArgumentParser()
p.add_argument("--travail", required=True, help="dossier de travail (téléchargements, cache)")
p.add_argument("--annee", default=time.strftime("%Y"))
a = p.parse_args()
os.makedirs(os.path.join(a.travail, "contours"), exist_ok=True)
dest = os.path.join(a.travail, "contours", f"communes-50m-{a.annee}.geojson.gz")
if os.path.exists(dest):
    journal(f"déjà là : {dest}")
else:
    req = urllib.request.Request(CONTOURS_URL.format(annee=a.annee), headers={"User-Agent": UA_GENERIQUE})
    with urllib.request.urlopen(req, timeout=300) as r, open(dest + ".part", "wb") as f:
        f.write(r.read())
    os.replace(dest + ".part", dest)
    journal(f"contours téléchargés : {dest}")
