"""Couverture Panoramax de chaque commune, calculée sur les tuiles en cache, exactement comme le site.

Le décodage reprend invLireGrille (site/index.html) : centre d'une case = moyenne des sommets de son premier anneau.
Comme invCouverturePanoramax, une commune ne lit que les tuiles de son emprise et garde les cases dont le centre
est dans son contour ; le niveau suit invNiveauCouverture. Résultat : <travail>/couverture.json.
"""
import argparse
import json
import math
import os
import struct

import numpy as np

from communs import charger_contours, ecrire_json, journal, rattacher
from tuiles_panoramax import Z, chemin_tuile, tx, ty


def varint(b, p):
    r, s = 0, 1
    while True:
        x = b[p[0]]
        p[0] += 1
        r += (x & 0x7F) * s
        s *= 128
        if x < 128:
            return r


def champs(b, debut, fin, rappel):
    p = [debut]
    while p[0] < fin:
        k = varint(b, p)
        f, t = k // 8, k & 7
        if t == 0:
            rappel(f, varint(b, p))
        elif t == 2:
            l = varint(b, p)
            rappel(f, (p[0], p[0] + l))
            p[0] += l
        elif t == 1:
            rappel(f, (p[0], p[0] + 8))
            p[0] += 8
        elif t == 5:
            rappel(f, (p[0], p[0] + 4))
            p[0] += 4
        else:
            return


def zz(v):
    return -(v + 1) / 2 if v % 2 else v / 2


def lire_grille(b):
    """Port de invLireGrille : liste de (props, cx, cy) en fraction de tuile."""
    cases = []

    def couche(f, v):
        if f != 3:
            return
        etat = {"nom": "", "ext": 4096}
        cles, vals, objets = [], [], []

        def c2(f2, v2):
            if f2 == 1:
                etat["nom"] = bytes(b[v2[0]:v2[1]]).decode("utf-8", "replace")
            elif f2 == 2:
                objets.append(v2)
            elif f2 == 3:
                cles.append(bytes(b[v2[0]:v2[1]]).decode("utf-8", "replace"))
            elif f2 == 4:
                val = [None]

                def c3(f3, v3):
                    if f3 == 1:
                        val[0] = bytes(b[v3[0]:v3[1]]).decode("utf-8", "replace")
                    elif f3 == 2:
                        val[0] = struct.unpack_from("<f", b, v3[0])[0]
                    elif f3 == 3:
                        val[0] = struct.unpack_from("<d", b, v3[0])[0]
                    elif f3 in (4, 5):
                        val[0] = v3
                    elif f3 == 6:
                        val[0] = zz(v3)
                    elif f3 == 7:
                        val[0] = bool(v3)
                champs(b, v2[0], v2[1], c3)
                vals.append(val[0])
            elif f2 == 5:
                etat["ext"] = v2
        champs(b, v[0], v[1], c2)
        if etat["nom"] != "grid":
            return
        ext = etat["ext"]
        for o in objets:
            props, geom = {}, []

            def c4(f4, v4):
                if f4 == 2:
                    q, t = [v4[0]], []
                    while q[0] < v4[1]:
                        t.append(varint(b, q))
                    for k in range(0, len(t) - 1, 2):
                        props[cles[t[k]]] = vals[t[k + 1]]
                elif f4 == 4:
                    q = [v4[0]]
                    while q[0] < v4[1]:
                        geom.append(varint(b, q))
            champs(b, o[0], o[1], c4)
            x = y = sx = sy = 0.0
            n = 0
            k = 0
            while k < len(geom):
                cmd, cnt = geom[k] & 7, geom[k] >> 3
                k += 1
                if cmd == 7:
                    break
                for _ in range(cnt):
                    if k + 1 >= len(geom):  # géométrie tronquée (le site obtiendrait NaN et écarterait la case)
                        break
                    dx, dy = geom[k], geom[k + 1]
                    k += 2
                    x += zz(dx)
                    y += zz(dy)
                    sx += x
                    sy += y
                    n += 1
            if n:
                cases.append((props, sx / n / ext, sy / n / ext))

    champs(b, 0, len(b), couche)
    return cases


def nombre(v):
    try:
        x = float(v)
        return 0 if math.isnan(x) else x
    except (TypeError, ValueError):
        return 0


def niveau(c):
    """Port de invNiveauCouverture."""
    if not c or c["photos360"] < 150 or c["cases360"] < 25:
        return 0
    if c["cases360"] < 120:
        return 1
    if c["cases360"] >= 300 and c["photos360"] / c["cases360"] >= 25:
        return 3
    return 2


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--travail", required=True)
    a = p.parse_args()
    codes, geoms, _, _ = charger_contours(a.travail)
    n = 2 ** Z
    # tuiles de l'emprise de chaque commune (comme le site)
    emprise = np.array([[tx(g.bounds[0], n), tx(g.bounds[2], n), ty(g.bounds[3], n), ty(g.bounds[1], n)] for g in geoms])
    manquantes = set()
    for i in range(len(geoms)):
        for x in range(emprise[i, 0], emprise[i, 1] + 1):
            for y in range(emprise[i, 2], emprise[i, 3] + 1):
                if not os.path.exists(chemin_tuile(a.travail, x, y)):
                    manquantes.add((x, y))
    tuiles = sorted({(x, y) for i in range(len(geoms)) for x in range(emprise[i, 0], emprise[i, 1] + 1)
                     for y in range(emprise[i, 2], emprise[i, 3] + 1)} - manquantes)
    journal(f"{len(tuiles)} tuiles en cache, {len(manquantes)} manquantes")
    lon, lat, txs, tys, photos, p360, dates, ids = [], [], [], [], [], [], [], []
    for x, y in tuiles:
        with open(chemin_tuile(a.travail, x, y), "rb") as f:
            b = f.read()
        if not b:
            continue
        for props, cx, cy in lire_grille(b):
            lon.append((x + cx) / n * 360 - 180)
            lat.append(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + cy) / n)))))
            txs.append(x); tys.append(y)
            photos.append(nombre(props.get("nb_pictures")))
            p360.append(nombre(props.get("nb_360_pictures")))
            dates.append(props.get("date"))
            ids.append(props.get("id"))
    journal(f"{len(lon)} cases lues ({len(set(ids))} identifiants distincts)")
    ip, ic = rattacher(geoms, lon, lat)
    txs, tys = np.asarray(txs), np.asarray(tys)
    garde = ((txs[ip] >= emprise[ic, 0]) & (txs[ip] <= emprise[ic, 1]) & (tys[ip] >= emprise[ic, 2]) & (tys[ip] <= emprise[ic, 3]))
    ip, ic = ip[garde], ic[garde]
    res = [{"photos": 0, "photos360": 0, "cases": 0, "cases360": 0, "recente": None} for _ in geoms]
    for i, c in zip(ip.tolist(), ic.tolist()):
        r = res[c]
        r["photos"] += photos[i]
        r["photos360"] += p360[i]
        r["cases"] += 1
        if p360[i] > 0:
            r["cases360"] += 1
        d = dates[i]
        if d and (not r["recente"] or d > r["recente"]):
            r["recente"] = d
    sortie = {}
    incompletes = 0
    for k, code in enumerate(codes):
        if any((x, y) in manquantes for x in range(emprise[k, 0], emprise[k, 1] + 1) for y in range(emprise[k, 2], emprise[k, 3] + 1)):
            incompletes += 1
            continue
        r = res[k]
        r["photos"], r["photos360"] = int(r["photos"]), int(r["photos360"])
        r["niveau"] = niveau(r)
        sortie[code] = r
    releve = json.load(open(os.path.join(a.travail, "tuiles", "releve.json")))
    ecrire_json(os.path.join(a.travail, "couverture.json"), {"releve": releve, "communes": sortie,
                                                              "incompletes": incompletes})
    journal(f"{len(sortie)} communes mesurées, {incompletes} laissées de côté (tuiles manquantes)")


if __name__ == "__main__":
    main()
