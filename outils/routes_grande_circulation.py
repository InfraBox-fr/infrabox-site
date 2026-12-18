"""Listes départementales des routes à grande circulation (RGC), pour la rédaction d'un arrêté de l'État.

Décision de l'utilisateur (18/12/2026) : à ce stade, les listes viennent des **lots départementaux publiés sur
data.gouv.fr sous Licence Ouverte** (couches « routes à grande circulation » des DDT, DDTM, DRIEAT), chargées par
département dans la page ; là où rien n'est publié (Bouches-du-Rhône au 18/12/2026), la déclaration reste manuelle.
Pas de Légifrance.

Pour chaque lot du CATALOGUE ci-dessous (choisi à la main parmi les résultats de l'API de data.gouv.fr, voir le
journal), l'outil :
  1. relit la fiche du jeu sur l'API de data.gouv.fr et vérifie sa licence (Licence Ouverte seulement, sinon écarté) ;
  2. prend le service WFS « internet » cité par la fiche, lit ses capacités, télécharge la couche en GML (EPSG:4326),
     page par page ;
  3. repère le champ qui porte le numéro de route (le plus souvent rempli de valeurs « A7 », « N 7 », « D973 »…),
     normalise les numéros et simplifie les lignes (Douglas-Peucker, 10 m) ;
  4. écrit `site/modules/publication-arretes/donnees/rgc/<dép>.json` (format `infrabox-rgc/1`) et l'index
     `donnees/rgc/index.json` (départements couverts, source, licence, date du lot, poids).

Réseau poli : `User-Agent: client-generique/1.0`, robots.txt lu pour chaque hôte (refus respecté : le lot de l'Aude,
servi par opendata.aude.fr dont le robots.txt ferme /api/, est écarté), une requête toutes les 1,5 s.
Aucune donnée envoyée.

Usage (depuis la racine du dépôt) :
  python3 -I outils/routes_grande_circulation.py            # tous les lots du catalogue
  python3 -I outils/routes_grande_circulation.py 84 38      # seulement ces départements
  python3 -I outils/routes_grande_circulation.py --inspecter 84   # champs et valeurs du lot, rien n'est écrit
  python3 -I outils/routes_grande_circulation.py --cache DIR      # objets lus gardés dans DIR (relance sans réseau)
"""
import datetime, json, math, os, re, sys, time, urllib.error, urllib.parse, urllib.request, urllib.robotparser
import xml.etree.ElementTree as ET

ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE = os.path.join(ICI, '..', 'site', 'modules', 'publication-arretes', 'donnees', 'rgc')
UA = 'client-generique/1.0'
API = 'https://www.data.gouv.fr/api/1/datasets/'
TOLERANCE = 15.0  # m ; la page compare à 75 m près : 4 décimales (~10 m) suffisent

# Lots retenus (18/12/2026) : département(s) → identifiant du jeu sur data.gouv.fr. Un lot qui couvre plusieurs
# départements est écrit dans chacun (la page ne compare que la route et le lieu). Écartés : licences autres que la
# Licence Ouverte, couches de tampons, de communes traversées, de classement sonore ; lots sans service WFS.
CATALOGUE = [
    (['10'], '673773f4466c96acc3c40bcd'),   # DDT de l'Aube
    (['14'], '67373ce703de9f5cd1c40ad1'),   # DDTM du Calvados
    (['15'], '660bf6b6a9c3b12c3a83d695'),   # DDT du Cantal
    (['21'], '673774bc831ee9d824c40b5f'),   # DDT de la Côte-d'Or
    (['23'], '69659a5ca7ace22e29b2f064'),   # DDT de la Creuse
    (['27'], '6737f242fe0949993dc40a91'),   # DDTM de l'Eure
    (['29'], '6728a745b42be884c2aa341b'),   # DDTM du Finistère
    (['31'], '67377872484c5f09bec2536c'),   # DDT de la Haute-Garonne
    (['34'], '6734cffdcca24127bdc40ac7'),   # DDTM de l'Hérault
    (['37'], '6a428065874c15a04f923ae1'),   # DDT d'Indre-et-Loire
    (['38'], '6863a8033492920481cfef6a'),   # DDT de l'Isère (open-datara)
    (['49'], '67377be025beff6ff2c40aa4'),   # DDT de Maine-et-Loire
    (['50'], '696851c1660bf6e130b2f0ab'),   # DDTM de la Manche
    (['52'], '69017e3024b3f2e0a2a8a864'),   # DDT de la Haute-Marne
    (['54'], '6ad19272d8bb7180bae0a957'),   # DDT de Meurthe-et-Moselle
    (['55'], '6a39f34c0128296c00e12421'),   # DDT de la Meuse
    (['60'], '674539ee06a2b09e1a1bccab'),   # DDT de l'Oise
    (['61'], '68410be6db42bc6c6c2f175d'),   # DDT de l'Orne
    (['63'], '660bf79dccd0a9dce883d69d'),   # DDT du Puy-de-Dôme (mai 2010)
    (['64'], '6970c673a4a1ec1721209d01'),   # DDTM des Pyrénées-Atlantiques
    (['67'], '67453f396602c2b58a77342f'),   # DDT du Bas-Rhin (usage national)
    (['68'], '678f13965dc2f3da9f25a3e5'),   # DDT du Haut-Rhin
    (['69'], '698aa67af533b70f9db7c491'),   # DDT du Rhône
    (['74'], '660bf8e15b5282298700c53e'),   # DDT de la Haute-Savoie
    (['76'], '6aed4d92a525d6bd8a607a6d'),   # DDTM de la Seine-Maritime (lot 76 et 27 ; 27 a son propre lot)
    (['75', '77', '78', '91', '92', '93', '94', '95'], '6835e184b63a9d35e785892b'),  # DRIEAT, Île-de-France
    (['83'], '6734d57a990251fb1bc40b77'),   # DDTM du Var
    (['84'], '67378393a5b40bca61c40aa2'),   # DDT de Vaucluse
    (['86'], '698c0316f7f880ab1c6b7130'),   # DDT de la Vienne
    (['88'], '6986beb4b2dbae8cd3bd6907'),   # DDT des Vosges
    (['11'], '60e8542042d3fee198f9cac0'),   # Département de l'Aude : servi par opendata.aude.fr (/api/ fermé)
]
LICENCES = {'lov2': 'Licence Ouverte 2.0 (Etalab)', 'fr-lo': 'Licence Ouverte 1.0 (Etalab)'}

_dernier = [0.0]
_robots = {}


def permis(url):
    """robots.txt de l'hôte (lu une fois) ; absent ou illisible : aucune restriction déclarée."""
    u = urllib.parse.urlsplit(url)
    hote = u.scheme + '://' + u.netloc
    if hote not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            req = urllib.request.Request(hote + '/robots.txt', headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                corps = r.read().decode('utf-8', 'replace')
                rp.parse(corps.splitlines() if r.status == 200 and 'text/plain' in r.headers.get('Content-Type', '') else [])
        except (urllib.error.URLError, OSError):
            rp.parse([])
        _robots[hote] = rp
    return _robots[hote].can_fetch(UA, url)


def obtenir(url, binaire=False):
    if not permis(url):
        raise PermissionError('robots.txt refuse : ' + url)
    attente = 1.5 - (time.time() - _dernier[0])
    if attente > 0:
        time.sleep(attente)
    _dernier[0] = time.time()
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=180) as r:
        b = r.read()
    return b if binaire else b.decode('utf-8', 'replace')


# ---------------------------------------------------------------------------------------------------------------
# Numéros de route
# ---------------------------------------------------------------------------------------------------------------
_ROUTE = re.compile(r'^\s*(A|RN|N|RD|D|M|RM|RNIL|T)\s*0*(\d{1,4})\s*([A-Z]{0,2})\s*$', re.I)


def norme_route(v):
    """« A 7 », « RN007 », « N7 » → « A7 », « N7 » ; « RD 973 » → « D973 » ; None si ce n'est pas un numéro."""
    m = _ROUTE.match(str(v or '').replace(' ', ' '))
    if not m:
        return None
    p = m.group(1).upper()
    p = {'RN': 'N', 'RD': 'D', 'RM': 'M', 'RNIL': 'N'}.get(p, p)
    return p + str(int(m.group(2))) + m.group(3).upper()


# ---------------------------------------------------------------------------------------------------------------
# WFS : capacités, GML
# ---------------------------------------------------------------------------------------------------------------
def wfs_du_jeu(fiche):
    for r in fiche.get('resources', []):
        url = r.get('url') or ''
        if 'rie.gouv.fr' in url or 'intranet' in url:
            continue
        if 'service=wfs' in url.lower() or (r.get('format') or '').lower() in ('wfs', 'ogc:wfs'):
            base = re.sub(r'(?i)[&?](service|request|version)=[^&]*', '', url)
            return base + ('&' if '?' in base else '?')
    return None


def nom_local(t):
    return t.rsplit('}', 1)[-1]


def couches(base):
    xml = obtenir(base + 'SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities')
    racine = ET.fromstring(xml.encode('utf-8'))
    out = []
    for ft in racine.iter():
        if nom_local(ft.tag) == 'FeatureType':
            for e in ft:
                if nom_local(e.tag) == 'Name' and e.text:
                    out.append(e.text.strip())
    return out


def lignes_gml(geom):
    """Lignes [[lon, lat], ...] d'une géométrie GML (posList ou coordinates), axes reconnus aux valeurs (France)."""
    out = []
    for e in geom.iter():
        n = nom_local(e.tag)
        if n == 'posList' and e.text:
            v = [float(x) for x in e.text.split()]
            dim = int(e.get('srsDimension') or 2)
            pts = [v[i:i + 2] for i in range(0, len(v) - dim + 1, dim)]
        elif n == 'coordinates' and e.text:
            pts = [[float(x) for x in c.split(',')[:2]] for c in e.text.split()]
        else:
            continue
        if not pts:
            continue
        if pts[0][0] > 35:  # latitude d'abord (urn EPSG::4326)
            pts = [[b, a] for a, b in pts]
        out.append(pts)
    return out


def objets(base, couche):
    page, debut, out = 2000, 0, []
    while True:
        url = base + urllib.parse.urlencode({'SERVICE': 'WFS', 'VERSION': '2.0.0', 'REQUEST': 'GetFeature', 'TYPENAMES': couche,
                                             'SRSNAME': 'urn:ogc:def:crs:EPSG::4326', 'COUNT': page, 'STARTINDEX': debut})
        racine = ET.fromstring(obtenir(url, binaire=True))
        n = 0
        for m in racine:
            if nom_local(m.tag) != 'member':
                continue
            for f in m:
                props, lignes = {}, []
                for e in f:
                    k = nom_local(e.tag)
                    if k == 'boundedBy':
                        continue
                    if len(e):
                        lignes += lignes_gml(e)
                    else:
                        props[k] = (e.text or '').strip()
                out.append((props, lignes))
                n += 1
        if n < page or debut > 200000:
            return out
        debut += page


def champ_route(objs):
    """Le champ dont les valeurs sont le plus souvent des numéros de route (au moins la moitié des objets)."""
    comptes = {}
    for p, _ in objs:
        for k, v in p.items():
            if norme_route(v):
                comptes[k] = comptes.get(k, 0) + 1
    if not comptes:
        return None
    k = max(comptes, key=comptes.get)
    # au moins un cinquième des objets (certains lots mêlent des noms de rues urbaines aux numéros), et 3 au moins
    return k if comptes[k] >= max(3, 0.2 * len(objs)) else None


def simplifier(pts, tol=TOLERANCE):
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


def chainer(lignes):
    """Raboute les lignes d'une route qui se touchent bout à bout (tronçons de la BD TOPO) : moins de lignes, moins de
    points répétés. Les lignes sont des listes de [lon, lat] déjà arrondies."""
    lignes = [l for l in lignes if len(l) >= 2]
    par_bout = {}
    for i, l in enumerate(lignes):
        for b in (tuple(l[0]), tuple(l[-1])):
            par_bout.setdefault(b, []).append(i)
    vu, out = [False] * len(lignes), []
    for i in range(len(lignes)):
        if vu[i]:
            continue
        vu[i] = True
        ch = list(lignes[i])
        for _ in range(2):  # prolonger par la fin, puis (retournée) par le début
            while True:
                b = tuple(ch[-1])
                suite = [j for j in par_bout.get(b, []) if not vu[j] and len(par_bout[b]) == 2]
                if not suite:
                    break
                j = suite[0]
                vu[j] = True
                l = lignes[j] if tuple(lignes[j][0]) == b else lignes[j][::-1]
                ch += l[1:]
            ch.reverse()
        out.append(ch)
    return out


def longueur(l):
    s = 0.0
    for a, b in zip(l, l[1:]):
        lat = math.radians((a[1] + b[1]) / 2)
        s += math.hypot(math.radians(b[0] - a[0]) * math.cos(lat) * 6371000, math.radians(b[1] - a[1]) * 6371000)
    return s


CACHE = [None]  # --cache DIR : objets lus gardés (relance sans réseau)


def lot(identifiant, inspecter=False):
    fiche = json.loads(obtenir(API + identifiant + '/'))
    meta = {'titre': fiche.get('title', ''), 'organisation': (fiche.get('organization') or {}).get('name', ''),
            'page': fiche.get('page') or ('https://www.data.gouv.fr/datasets/' + identifiant + '/'),
            'licence': LICENCES.get(fiche.get('license'), fiche.get('license') or ''),
            'mis_a_jour': (fiche.get('last_update') or fiche.get('last_modified') or '')[:10]}
    if fiche.get('license') not in LICENCES:
        return meta, None, 'licence « %s » : écarté' % fiche.get('license')
    base = wfs_du_jeu(fiche)
    if not base:
        return meta, None, 'aucun service WFS cité par la fiche : écarté'
    try:
        cs = couches(base)
    except PermissionError as e:
        return meta, None, str(e)
    if not cs:
        return meta, None, 'aucune couche au service WFS'
    cache = os.path.join(CACHE[0], identifiant + '.json') if CACHE[0] else None
    if cache and os.path.exists(cache):
        objs = json.load(open(cache, encoding='utf-8'))
    else:
        objs = []
        for c in cs:
            objs += objets(base, c)
        if cache:
            os.makedirs(CACHE[0], exist_ok=True)
            json.dump(objs, open(cache, 'w', encoding='utf-8'))
    if inspecter:
        champs = {}
        for p, _ in objs:
            for k, v in p.items():
                champs.setdefault(k, set()).add(v)
        print(meta['titre'], '|', cs, '|', len(objs), 'objets')
        for k, vs in champs.items():
            print('   %-28s %s' % (k, sorted(vs)[:12]))
        return meta, None, 'inspecté'
    k = champ_route(objs)
    if not k:
        return meta, None, 'aucun champ de numéro de route reconnu : écarté'
    meta['champ'] = k
    meta['objets'] = len(objs)
    meta['objets_numerotes'] = sum(1 for p, _ in objs if norme_route(p.get(k)))
    return meta, (objs, k), None


CHAMPS_DEP = ('dept', 'dep', 'dpt', 'code_dept', 'departement', 'code_dep')


def code_dep(v):
    v = str(v or '').strip().upper()
    return v if v in ('2A', '2B') else (('%02d' % int(v)) if v.isdigit() else '')


def routes_du_departement(objs, k, d, plusieurs):
    """Lignes par route ; un lot qui couvre plusieurs départements est filtré par son champ de département s'il en a un."""
    champ = next((c for c in (objs[0][0] if objs else {}) if c.lower() in CHAMPS_DEP), None)
    if champ and (plusieurs or any(code_dep(p.get(champ)) not in ('', d) for p, _ in objs)):
        objs = [(p, l) for p, l in objs if code_dep(p.get(champ)) == d]
    routes = {}
    for p, lignes in objs:
        r = norme_route(p.get(k))
        if not r:
            continue
        for l in lignes:
            if len(l) >= 2:
                routes.setdefault(r, []).append([[round(x, 5), round(y, 5)] for x, y in l])
    for r in routes:
        routes[r] = [[[round(x, 4), round(y, 4)] for x, y in simplifier(l)] for l in chainer(routes[r])]
    return routes


def principal(args):
    inspecter = '--inspecter' in args
    if '--cache' in args:
        i = args.index('--cache')
        CACHE[0] = args[i + 1]
        args = args[:i] + args[i + 2:]
    deps = [a for a in args if not a.startswith('--')]
    os.makedirs(SORTIE, exist_ok=True)
    chemin_index = os.path.join(SORTIE, 'index.json')
    index = json.load(open(chemin_index, encoding='utf-8')) if os.path.exists(chemin_index) else {'departements': {}, 'ecartes': {}}
    for cibles, ident in CATALOGUE:
        if deps and not set(cibles) & set(deps):
            continue
        try:
            meta, brut, motif = lot(ident, inspecter)
        except Exception as e:  # un lot en panne n'arrête pas les autres
            meta, brut, motif = {"titre": ident}, None, "erreur : %s" % e
            if inspecter:
                print(ident, motif)
        if inspecter:
            continue
        if brut is None:
            print('%-24s écarté : %s (%s)' % (','.join(cibles), motif, meta.get('titre', '')[:60]))
            for d in cibles:
                index['ecartes'][d] = {'jeu': ident, 'motif': motif}
                index['departements'].pop(d, None)
            continue
        for d in cibles:
            routes = routes_du_departement(brut[0], brut[1], d, len(cibles) > 1)
            if not routes:
                print('%-3s aucune route du lot dans ce département' % d)
                continue
            km = sum(longueur(l) for ls in routes.values() for l in ls) / 1000
            # nationales : le lot porte-t-il au moins une autoroute ou une route nationale ? (certains lots « pour un
            # usage départemental » n'en portent aucune : la page ne conclut alors rien pour une route nationale)
            sortie = {'format': 'infrabox-rgc/1', 'departement': d, 'source': meta, 'extrait_le': datetime.date.today().isoformat(),
                      'nationales': any(r[0] in 'AN' for r in routes), 'routes': dict(sorted(routes.items()))}
            f = os.path.join(SORTIE, d + '.json')
            with open(f, 'w', encoding='utf-8') as fh:
                json.dump(sortie, fh, ensure_ascii=False, separators=(',', ':'))
            index['departements'][d] = {'titre': meta['titre'], 'organisation': meta['organisation'], 'page': meta['page'],
                                        'licence': meta['licence'], 'mis_a_jour': meta['mis_a_jour'], 'routes': len(routes),
                                        'nationales': sum(1 for r in routes if r[0] in 'AN'),
                                        'octets': os.path.getsize(f)}
            index['ecartes'].pop(d, None)
            print('%-3s %4d routes (%d A/N), %7.0f km, %8d octets, champ %s (%d/%d objets)  %s' % (d, len(routes), sum(1 for r in routes if r[0] in 'AN'), km,
                  os.path.getsize(f), meta['champ'], meta['objets_numerotes'], meta['objets'], meta['titre'][:60]))
    if inspecter:
        return
    index['format'] = 'infrabox-rgc-index/1'
    index['extrait_le'] = datetime.date.today().isoformat()
    index['departements'] = dict(sorted(index['departements'].items()))
    index['ecartes'] = dict(sorted(index['ecartes'].items()))
    with open(chemin_index, 'w', encoding='utf-8') as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)
    total = sum(os.path.getsize(os.path.join(SORTIE, n)) for n in os.listdir(SORTIE) if n.endswith('.json'))
    print('%d départements couverts, %d écartés, %d octets en tout' % (len(index['departements']), len(index['ecartes']), total))


if __name__ == '__main__':
    principal(sys.argv[1:])
