"""Réseau poli et lecteurs de liste des arrêtés publiés, un par éditeur ou par source.

  dialog      DiaLog (DGITM), base nationale de la réglementation de circulation : export CSV public, Licence Ouverte
              2.0. Filtré par la GÉOMÉTRIE de la commune (contour de l'API Géo) : le filtre `inseeCode` de l'API ne
              retient que les emprises « voie nommée » ou « ville entière » et rend 0 pour la plupart des collectivités
              (SOURCES.md, § 2).
  docman      Joomla + DOCman (Pertuis) : pages de 20 documents, n° et date de publication dans la page.
  pagepdf     une page HTML qui liste des PDF (Meyreuil, Rousset). Le nom du fichier sert au contrôle du n° ; il n'est
              jamais écrit (il cite souvent l'entreprise ou le demandeur).
  litteralis  portail public Litteralis (Sogelink). ÉTEINT : ses conditions de réutilisation ne sont pas claires
              (voir LISEZ-MOI.md, « Litteralis ») ; il ne tourne qu'avec --litteralis-essai et n'écrit alors rien dans
              le dossier publié.

Règles réseau : `User-Agent: client-generique/1.0`, robots.txt lu et respecté, 2 s au moins entre deux requêtes vers
un même site de mairie. Un refus (robots.txt, 401, 403) ne se contourne pas : le document est compté en erreur.
"""
import csv
import hashlib
import html
import http.cookiejar
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser

UA = "client-generique/1.0"
VERBEUX = False


class Reseau:
    def __init__(self, pas=2.0):
        self.pas, self.dernier, self.robots, self.requetes = pas, {}, {}, 0
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def _attendre(self, hote, pas):
        r = self.dernier.get(hote, 0) + pas - time.time()
        if r > 0:
            time.sleep(r)
        self.dernier[hote] = time.time()

    def permis(self, url):
        p = urllib.parse.urlparse(url)
        base = f"{p.scheme}://{p.netloc}"
        if base not in self.robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                self._attendre(p.netloc, self.pas)
                with self.op.open(urllib.request.Request(base + "/robots.txt", headers={"User-Agent": UA}), timeout=30) as r:
                    rp.parse(r.read().decode("utf-8", "replace").splitlines())
            except urllib.error.HTTPError as e:
                rp.parse([])
                rp.disallow_all = e.code in (401, 403)
            except Exception:
                rp.parse([])
            self.robots[base] = rp
        return self.robots[base].can_fetch(UA, url)

    def get(self, url, pas=None, accept=None, timeout=60):
        if "api-adresse.data.gouv.fr" in url:
            raise PermissionError("api-adresse.data.gouv.fr interdit tout robot (robots.txt) : passer par data.geopf.fr/geocodage")
        if not self.permis(url):
            raise PermissionError("robots.txt : " + url)
        self._attendre(urllib.parse.urlparse(url).netloc, self.pas if pas is None else pas)
        h = {"User-Agent": UA}
        if accept:
            h["Accept"] = accept
        if VERBEUX:
            print("  GET", url[:140], file=sys.stderr, flush=True)
        self.requetes += 1
        with self.op.open(urllib.request.Request(url, headers=h), timeout=timeout) as r:
            return r.read()


# ---------------------------------------------------------------- éditeurs de sites de mairie
def lire_docman(net, base, categories):
    """Pertuis : <time datetime> + bouton de téléchargement (href, data-title, data-id)."""
    out = []
    for cat_depuis in categories:
        cat, _, depuis = cat_depuis.partition(":")
        start = 0
        while True:
            t = net.get(f"{base}{cat}?limit=20&limitstart={start}").decode("utf-8", "replace")
            items = re.findall(r'<time itemprop="datePublished" datetime="([^"]+)".*?href="([^"]+)"\s+data-title="([^"]*)"\s+data-id="(\d+)"', t, re.S)
            fini = False
            for dt, href, titre, did in items:
                if depuis and dt[:10] < depuis:
                    fini = True
                    break
                out.append({"source": "docman", "categorie": cat, "date_pub": dt[:10], "id_doc": did,
                            "pdf": urllib.parse.urljoin(base, html.unescape(href)),
                            "lien": f"{base}{cat}/{did}/file",  # lien stable, sans le titre (qui peut nommer un particulier)
                            "lien_page": True,  # le lien mène au PDF : « #page=N » y est permis
                            "_titre": html.unescape(titre)})
            if fini or len(items) < 20:
                break
            start += 20
    return out


def lire_pagepdf(net, url, motif):
    """Une page HTML qui liste des PDF. Le lien publié est celui de la rubrique : le nom du PDF peut citer un demandeur."""
    t = net.get(url).decode("utf-8", "replace")
    out, vus = [], set()
    b = re.search(r'<base\s+href=["\']([^"\']+)["\']', t, re.I)
    base = urllib.parse.urljoin(url, b.group(1)) if b else url
    for h in re.findall(r'href=["\']([^"\']+\.pdf)["\']', t, re.I):
        u = urllib.parse.urljoin(base, html.unescape(h))
        if u in vus or not re.search(motif, u):
            continue
        vus.add(u)
        nomf = urllib.parse.unquote(u.rsplit("/", 1)[1])[:-4]
        out.append({"source": "pagepdf", "categorie": "", "date_pub": None, "id_doc": hashlib.sha1(u.encode()).hexdigest()[:12],
                    "pdf": u, "lien": url, "lien_page": False, "_titre": re.sub(r"[-_]+", " ", nomf)})
    return out


def num_du_nom(titre):
    """N° porté par le nom du fichier (Meyreuil « AR-058-… », Rousset « AR-1261-2026-… ») ; None sinon."""
    m = re.match(r"(?i)AR\s?(\d{1,4})(?:\s(20\d{2}))?\b", titre or "")
    if not m:
        return None
    return m.group(1) + ("-" + m.group(2) if m.group(2) else "")


# ---------------------------------------------------------------- DiaLog
DIALOG_CSV = "https://dialog.beta.gouv.fr/api/regulations/csv?status=all"
DIALOG_MESURES = {  # type_restriction de DiaLog → famille de mesure du module
    "Circulation interdite": "circulation interdite / fermeture",
    "Limitation de vitesse": "limitation de vitesse",
    "Stationnement interdit": "interdiction de stationner",
    "Circulation alternée": "circulation alternée",
    "Interdiction de dépasser": "interdiction de dépasser",
    "Sens unique": "sens unique / sens interdit",
}


def contour_commune(net, insee, cache):
    f = os.path.join(cache, f"contour_{insee}.json")
    if not os.path.exists(f):
        d = json.loads(net.get(f"https://geo.api.gouv.fr/communes/{insee}?format=geojson&geometry=contour", pas=0.2))
        json.dump(d, open(f, "w"))
    return json.load(open(f))["geometry"]


def _dans(geom, x, y):
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    for poly in polys:
        ring, c = poly[0], False
        for i in range(len(ring)):
            (x1, y1), (x2, y2) = ring[i - 1][:2], ring[i][:2]
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                c = not c
        if c:
            return True
    return False


def points(geo):
    if not geo:
        return
    if "geometries" in geo:
        for s in geo["geometries"]:
            yield from points(s)
        return

    def rec(c):
        if not c:
            return
        if isinstance(c[0], (int, float)):
            yield c
        else:
            for z in c:
                yield from rec(z)
    yield from rec(geo.get("coordinates") or [])


def lire_dialog(net, insee, cache, max_age_h=20):
    """Arrêtés DiaLog dont la majorité des points des emprises est dans la commune. L'export (≈ 70 Mo) est gardé dans le
    cache de travail le temps d'une journée, puis retéléchargé : une seule requête par passe."""
    f = os.path.join(cache, "dialog_status_all.csv")
    if not os.path.exists(f) or time.time() - os.path.getmtime(f) > max_age_h * 3600:
        octets = net.get(DIALOG_CSV, pas=1.0, timeout=300)
        open(f, "wb").write(octets)
    contour = contour_commune(net, insee, cache)
    xs = [q[0] for q in points(contour)]
    ys = [q[1] for q in points(contour)]
    x0, x1, y0, y1 = min(xs) - 0.05, max(xs) + 0.05, min(ys) - 0.05, max(ys) + 0.05
    premier = re.compile(r"\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)")
    csv.field_size_limit(10 ** 9)
    arretes = {}
    for r in csv.DictReader(open(f, encoding="utf-8-sig"), delimiter=";"):
        if r.get("arrete_statut") != "Publié" or not r.get("geometrie"):
            continue
        m = premier.search(r["geometrie"])  # tri rapide sur l'emprise de la commune avant de lire la géométrie
        if not m or not (x0 <= float(m.group(1)) <= x1 and y0 <= float(m.group(2)) <= y1):
            continue
        geo = json.loads(r["geometrie"])
        p = list(points(geo))
        if not p or sum(_dans(contour, q[0], q[1]) for q in p) < max(1, len(p) // 2):
            continue
        arretes.setdefault(r["arrete_uuid"], []).append(dict(r, _geo=geo))
    return arretes, time.strftime("%Y-%m-%d", time.localtime(os.path.getmtime(f)))


# ---------------------------------------------------------------- Litteralis (éteint)
def lire_litteralis(net, agence):
    """Portail public Litteralis. NE SERT QU'À L'ESSAI : voir LISEZ-MOI.md (conditions de réutilisation non claires)."""
    B = "https://apps.sogelink.fr/litteralis-services/rest/public/arrete"
    net.get("https://apps.sogelink.fr/litteralis-publication/")  # passerelle CAS anonyme : pose le cookie
    out, page = [], 0
    while True:
        d = json.loads(net.get(f"{B}?idAgences={agence}&pagination=index:{page};taillePage:500;"))
        for e in d.get("elements", []):
            out.append({"source": "litteralis", "date_pub": (e.get("datePublication") or "")[:10], "id_doc": str(e["idArrete"]),
                        "pdf": f"{B}/{e['idArrete']}/document", "lien": f"{B}/{e['idArrete']}/document", "_meta": e})
        if len(d.get("elements", [])) < 500:
            break
        page += 1
    return out
