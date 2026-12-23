"""Lit la grille publique de Panoramax (tuiles vectorielles, zoom 11) sur l'emprise de toutes les communes.

Une requête par seconde au plus, avec l'en-tête User-Agent d'InfraCarto. Les tuiles sont gardées sur le disque :
une relance reprend où l'on s'était arrêté (option --plus-vieux-que pour rafraîchir le mois suivant).
"""
import argparse
import math
import os
import time
import urllib.error
import urllib.request

from communs import charger_contours, ecrire_json, journal

URL = "https://api.panoramax.xyz/api/map/2/{z}/{x}/{y}.mvt"
UA = "infrabox-vision/0.1 (+inventaire patrimonial)"
Z = 11


def tx(lon, n):
    return int(math.floor((lon + 180) / 360 * n))


def ty(lat, n):
    return int(math.floor((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n))


def tuiles_des_communes(geoms):
    n = 2 ** Z
    tuiles = set()
    for g in geoms:
        x0, y0, x1, y1 = g.bounds
        for x in range(tx(x0, n), tx(x1, n) + 1):
            for y in range(ty(y1, n), ty(y0, n) + 1):
                tuiles.add((x, y))
    return sorted(tuiles)


def chemin_tuile(travail, x, y):
    return os.path.join(travail, "tuiles", str(Z), str(x), f"{y}.mvt")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--travail", required=True)
    p.add_argument("--plus-vieux-que", type=float, default=None, help="relire les tuiles en cache plus vieilles que N jours")
    p.add_argument("--max", type=int, default=None, help="nombre maximal de tuiles à lire (essai)")
    a = p.parse_args()
    _, geoms, _, _ = charger_contours(a.travail)
    tuiles = tuiles_des_communes(geoms)
    limite = time.time() - a.plus_vieux_que * 86400 if a.plus_vieux_que is not None else None
    a_lire = []
    for x, y in tuiles:
        c = chemin_tuile(a.travail, x, y)
        if not os.path.exists(c) or (limite and os.path.getmtime(c) < limite):
            a_lire.append((x, y))
    journal(f"{len(tuiles)} tuiles sur l'emprise des communes, {len(a_lire)} à lire")
    if a.max:
        a_lire = a_lire[: a.max]
    etat_chemin = os.path.join(a.travail, "tuiles", "releve.json")
    os.makedirs(os.path.dirname(etat_chemin), exist_ok=True)
    debut = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    dernier = 0.0
    lues = echecs = 0
    for i, (x, y) in enumerate(a_lire):
        for essai in range(6):
            attente = 1.0 - (time.time() - dernier)
            if attente > 0:
                time.sleep(attente)
            dernier = time.time()
            try:
                req = urllib.request.Request(URL.format(z=Z, x=x, y=y), headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=60) as r:
                    corps = r.read() if r.status == 200 else b""
                break
            except urllib.error.HTTPError as e:
                if e.code in (204, 404):
                    corps = b""
                    break
                journal(f"tuile {x}/{y} : HTTP {e.code}, essai {essai + 1}")
            except Exception as e:  # réseau
                journal(f"tuile {x}/{y} : {e!r}, essai {essai + 1}")
            time.sleep(min(60, 5 * 2 ** essai))
        else:
            echecs += 1
            continue
        c = chemin_tuile(a.travail, x, y)
        os.makedirs(os.path.dirname(c), exist_ok=True)
        with open(c + ".part", "wb") as f:
            f.write(corps)
        os.replace(c + ".part", c)
        lues += 1
        if (i + 1) % 200 == 0:
            journal(f"{i + 1}/{len(a_lire)} tuiles lues")
    fin = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    etat = {"debut": debut, "fin": fin, "tuiles": len(tuiles), "lues": lues, "echecs": echecs}
    if os.path.exists(etat_chemin):
        import json
        ancien = json.load(open(etat_chemin))
        etat["premier_debut"] = ancien.get("premier_debut", ancien.get("debut"))
    else:
        etat["premier_debut"] = debut
    ecrire_json(etat_chemin, etat)
    journal(f"fini : {lues} lues, {echecs} en échec")
    raise SystemExit(1 if echecs else 0)


if __name__ == "__main__":
    main()
