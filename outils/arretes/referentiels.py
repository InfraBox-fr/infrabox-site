"""Rattachement des voies lues aux référentiels : BD TOPO (lignes, WFS de l'IGN), puis BAN par le géocodeur de la
Géoplateforme (`data.geopf.fr/geocodage`, un point). Jamais `api-adresse.data.gouv.fr` : son robots.txt interdit tout
robot (le réseau du relevé refuse cette adresse)."""
import collections
import difflib
import json
import os
import re
import time
import urllib.parse

from extraction import cle

PROPRIETES = ("geometrie,nom_collaboratif_gauche,nom_collaboratif_droite,nom_voie_ban_gauche,nom_voie_ban_droite,"
              "cpx_numero,cpx_classement_administratif,urbain")


class BDTopo:
    """Tronçons de route de la commune, mis en cache ; index nom → {nom, lignes, classement, urbain}."""

    def __init__(self, net, insee, cache):
        f = os.path.join(cache, f"bdtopo_{insee}.json")
        if not os.path.exists(f):
            feats, start = [], 0
            while True:
                q = urllib.parse.urlencode({"service": "WFS", "version": "2.0.0", "request": "GetFeature",
                                            "typeNames": "BDTOPO_V3:troncon_de_route", "outputFormat": "application/json",
                                            "srsName": "EPSG:4326", "propertyName": PROPRIETES,
                                            "CQL_FILTER": f"insee_commune_gauche='{insee}'", "count": 5000,
                                            "startIndex": start, "SORTBY": "cleabs"})
                d = json.loads(net.get("https://data.geopf.fr/wfs/ows?" + q, pas=1.0, timeout=300))
                feats += d["features"]
                if len(d["features"]) < 5000:
                    break
                start += 5000
            json.dump(feats, open(f, "w"))
        self.index = {}
        classes = collections.defaultdict(collections.Counter)
        for ft in json.load(open(f)):
            p, g = ft["properties"], ft["geometry"]
            noms = [p.get(k) for k in ("nom_collaboratif_gauche", "nom_collaboratif_droite", "nom_voie_ban_gauche", "nom_voie_ban_droite")]
            num = p.get("cpx_numero") or ""
            m = re.match(r"^([DN])(\d+\w?)$", num)
            if m:  # « D556 » → « RD 556 »
                noms.append(("RD " if m.group(1) == "D" else "RN ") + m.group(2))
            for nom in noms:
                if not nom:
                    continue
                k = cle(nom).replace(" ", "")
                e = self.index.setdefault(k, {"nom": nom, "lignes": [], "urbain": 0, "n": 0})
                if e["nom"].isupper() and not nom.isupper():
                    e["nom"] = nom  # préférer « Rue de la Tour » à « R DE LA TOUR »
                if g and g not in e["lignes"]:
                    e["lignes"].append(g)
                    e["n"] += 1
                    e["urbain"] += 1 if p.get("urbain") else 0
                classes[k][p.get("cpx_classement_administratif") or "Sans objet"] += 1
        for k, e in self.index.items():
            e["classement"] = classes[k].most_common(1)[0][0]

    def chercher(self, v):
        k = cle(v).replace(" ", "")
        if not k or not self.index:
            return None
        if k in self.index:
            return dict(self.index[k], sim=1.0)
        best = max(self.index, key=lambda n: difflib.SequenceMatcher(None, n, k).ratio())
        s = difflib.SequenceMatcher(None, best, k).ratio()
        return dict(self.index[best], sim=round(s, 2)) if s >= 0.9 else None


class Geocodeur:
    """BAN par le géocodeur de la Géoplateforme ; un point par voie, statut « sûr » ou « ambigu »."""

    def __init__(self, net, cache):
        self.net, self.f = net, os.path.join(cache, "geocodage.json")
        self.c = json.load(open(self.f)) if os.path.exists(self.f) else {}

    def chercher(self, v, insee):
        k = f"{insee}|{v.lower()}"
        if k not in self.c:
            q = re.sub(r"\b(?i:av)\b\.?", "avenue", re.sub(r"\b(?i:bd)\b\.?", "boulevard", v))
            url = "https://data.geopf.fr/geocodage/search?" + urllib.parse.urlencode({"q": q, "citycode": insee, "type": "street", "limit": 5})
            d = None
            for _ in range(3):
                try:
                    d = json.loads(self.net.get(url, pas=1.05))
                    break
                except PermissionError:
                    break  # robots.txt refuse : on n'insiste pas
                except Exception:
                    time.sleep(3)
            if d is None:
                return None
            self.c[k] = [{"nom": f["properties"]["name"], "score": f["properties"]["score"], "xy": f["geometry"]["coordinates"]}
                         for f in d.get("features", [])]
            json.dump(self.c, open(self.f, "w"), ensure_ascii=False)
        r = self.c[k]
        if not r:
            return None
        a = r[0]
        ecart = a["score"] - (r[1]["score"] if len(r) > 1 else 0)
        sim = difflib.SequenceMatcher(None, cle(a["nom"]).replace(" ", ""), cle(v).replace(" ", "")).ratio()
        cont = cle(v) and (cle(v) in cle(a["nom"]) or cle(a["nom"]) in cle(v))
        if sim >= 0.9 or (a["score"] >= 0.75 and ecart >= 0.1 and cont):
            return {"nom": a["nom"], "xy": a["xy"], "sim": round(sim, 2), "statut": "sûr"}
        if a["score"] >= 0.6:
            return {"nom": a["nom"], "xy": a["xy"], "sim": round(sim, 2), "statut": "ambigu"}
        return None
