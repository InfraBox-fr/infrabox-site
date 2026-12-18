"""Récupération polie : UA générique, robots.txt, 2 s entre deux requêtes par hôte."""
import sys, time, json, os, hashlib, urllib.request, urllib.parse, urllib.robotparser
UA = "client-generique/1.0"
_DERNIER = {}
_ROBOTS = {}
# Heure de la dernière requête par hôte, partagée entre deux passes : dans outils/arretes/travail/ (ignoré par git).
TRAVAIL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "travail", "reseaux")
ETAT = os.path.join(TRAVAIL, ".dernier.json")

def _attendre(hote, pas):
    try:
        d = json.load(open(ETAT))
    except Exception:
        d = {}
    t = max(_DERNIER.get(hote, 0), d.get(hote, 0))
    reste = t + pas - time.time()
    if reste > 0:
        time.sleep(reste)
    _DERNIER[hote] = time.time()
    d[hote] = _DERNIER[hote]
    os.makedirs(os.path.dirname(ETAT), exist_ok=True)
    json.dump(d, open(ETAT, "w"))

def permis(url):
    p = urllib.parse.urlparse(url)
    base = f"{p.scheme}://{p.netloc}"
    if base not in _ROBOTS:
        rp = urllib.robotparser.RobotFileParser()
        try:
            _attendre(p.netloc, 1.2)
            req = urllib.request.Request(base + "/robots.txt", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as r:
                rp.parse(r.read().decode("utf-8", "replace").splitlines())
        except urllib.error.HTTPError as e:
            rp.parse([] if e.code >= 400 else [])
            if e.code in (401, 403):
                rp.disallow_all = True
        except Exception:
            rp.parse([])
        _ROBOTS[base] = rp
    return _ROBOTS[base].can_fetch(UA, url)

def obtenir(url, pas=1.2, robots=True):
    if robots and not permis(url):
        raise PermissionError("robots.txt interdit : " + url)
    p = urllib.parse.urlparse(url)
    _attendre(p.netloc, pas)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read(), r.headers.get("Content-Type", ""), r.geturl()

if __name__ == "__main__":
    url = sys.argv[1]
    sortie = sys.argv[2] if len(sys.argv) > 2 else None
    try:
        b, ct, final = obtenir(url)
    except Exception as e:
        print("ERREUR", type(e).__name__, e); sys.exit(1)
    if sortie:
        open(sortie, "wb").write(b); print(ct, final, len(b))
    else:
        sys.stdout.write(b.decode("utf-8", "replace"))
