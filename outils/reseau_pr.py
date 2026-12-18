"""Référentiel des PR (points de repère) du réseau routier national non concédé, pour le plan d'un arrêté de l'État.

Source : BD TOPO de l'IGN (Licence Ouverte 2.0), par le WFS de la Géoplateforme (data.geopf.fr), couches
`point_de_repere` et `section_de_points_de_repere` (source DGITM). Seules les sections dont le gestionnaire est une
DIR (direction interdépartementale des routes) sont gardées.

Sortie : `site/modules/publication-arretes/donnees/reseau-pr.json` (format `infrabox-reseau-pr/1`), compact :
  { format, source, licence, extrait_le, departements, sections: [
      { id, route, cote, c: [[lon, lat], ...]  (simplifiée à ~3 m, 5 décimales),
        pr: [[numero, abscisse, cote, lon, lat], ...] } ] }
La page le lit à la demande (arrêté de l'État seulement) ; la méthode de placement est celle de
`vision/donnees/equipe/arretes-voirie/reseaux/outils/rattacher.py` (dépôt patrimoine-territorial), portée en
JavaScript dans `js/reseau-pr.mjs`.

Réseau poli : `User-Agent: client-generique/1.0`, robots.txt lu (absent sur data.geopf.fr le 18/12/2026), une requête
toutes les 1,5 s. Aucune donnée envoyée.

Usage (depuis la racine du dépôt) :  python3 -I outils/reseau_pr.py 13 84
"""
import json, math, os, sys, time, urllib.parse, urllib.request, urllib.robotparser, datetime

ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE = os.path.join(ICI, '..', 'site', 'modules', 'publication-arretes', 'donnees', 'reseau-pr.json')
WFS = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&OUTPUTFORMAT=application/json&COUNT=5000'
UA = 'client-generique/1.0'
_dernier = [0.0]


def obtenir(url):
    rp = urllib.robotparser.RobotFileParser()
    try:
        req = urllib.request.Request('https://data.geopf.fr/robots.txt', headers={'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            if r.status == 200 and 'text/plain' in r.headers.get('Content-Type', ''):
                rp.parse(r.read().decode('utf-8', 'replace').splitlines())
                if not rp.can_fetch(UA, url):
                    raise SystemExit('robots.txt refuse : ' + url)
    except urllib.error.HTTPError:
        pass  # pas de robots.txt : aucune restriction déclarée
    attente = 1.5 - (time.time() - _dernier[0])
    if attente > 0:
        time.sleep(attente)
    _dernier[0] = time.time()
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def couche(nom, dep):
    filtre = urllib.parse.quote("code_insee_du_departement='%s' AND gestionnaire LIKE 'DIR%%'" % dep)
    d = obtenir(WFS + '&TYPENAMES=BDTOPO_V3:%s&CQL_FILTER=%s' % (nom, filtre))
    if len(d.get('features', [])) >= 5000:
        raise SystemExit('plus de 5 000 objets : paginer (%s, %s)' % (nom, dep))
    return d['features']


def dist(a, b):
    lat = math.radians((a[1] + b[1]) / 2)
    return math.hypot(math.radians(b[0] - a[0]) * math.cos(lat) * 6371000, math.radians(b[1] - a[1]) * 6371000)


def simplifier(pts, tol=3.0):
    """Douglas-Peucker (tolérance en mètres, projection locale)."""
    if len(pts) < 3:
        return pts
    lat0 = math.radians(pts[0][1])
    xy = [(math.radians(p[0]) * math.cos(lat0) * 6371000, math.radians(p[1]) * 6371000) for p in pts]
    garde = [False] * len(pts)
    garde[0] = garde[-1] = True
    pile = [(0, len(pts) - 1)]
    while pile:
        i, j = pile.pop()
        (ax, ay), (bx, by) = xy[i], xy[j]
        L = math.hypot(bx - ax, by - ay) or 1e-9
        meil, k = -1, -1
        for m in range(i + 1, j):
            px, py = xy[m]
            d = abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / L
            if d > meil:
                meil, k = d, m
        if meil > tol:
            garde[k] = True
            pile += [(i, k), (k, j)]
    return [p for p, g in zip(pts, garde) if g]


def principal(deps):
    sections = {}
    for dep in deps:
        for f in couche('section_de_points_de_repere', dep):
            p, g = f['properties'], f['geometry']
            if not g:
                continue
            lignes = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']
            coords = [pt[:2] for l in lignes for pt in l]
            sections[p['identifiant_de_section']] = {'id': p['identifiant_de_section'], 'route': p['numero_de_route'], 'cote': p['cote'],
                                                     'c': [[round(x, 5), round(y, 5)] for x, y in simplifier(coords)], 'pr': []}
        for f in couche('point_de_repere', dep):
            p, g = f['properties'], f['geometry']
            s = sections.get(p['identifiant_de_section'])
            if s is None or not g or p['type_de_pr'] not in ('PR', 'PR0') or p['abscisse'] is None:
                continue
            try:
                n = int(p['numero'])
            except (TypeError, ValueError):
                continue
            s['pr'].append([n, round(float(p['abscisse']), 1), p['cote'], round(g['coordinates'][0], 6), round(g['coordinates'][1], 6)])
    for s in sections.values():
        s['pr'].sort(key=lambda x: (x[1], x[0]))
    sortie = {
        'format': 'infrabox-reseau-pr/1',
        'source': 'BD TOPO (IGN), couches point_de_repere et section_de_points_de_repere (source DGITM), WFS de la Géoplateforme ; sections gérées par une DIR',
        'licence': 'Licence Ouverte 2.0 (Etalab) — © IGN',
        'extrait_le': datetime.date.today().isoformat(),
        'departements': deps,
        'sections': sorted(sections.values(), key=lambda s: (s['route'], s['id'])),
    }
    os.makedirs(os.path.dirname(SORTIE), exist_ok=True)
    with open(SORTIE, 'w', encoding='utf-8') as f:
        json.dump(sortie, f, ensure_ascii=False, separators=(',', ':'))
    n_pr = sum(len(s['pr']) for s in sections.values())
    n_pts = sum(len(s['c']) for s in sections.values())
    print('%d sections, %d PR, %d sommets, %d octets -> %s' % (len(sections), n_pr, n_pts, os.path.getsize(SORTIE), os.path.normpath(SORTIE)))


if __name__ == '__main__':
    principal(sys.argv[1:] or ['13', '84'])
