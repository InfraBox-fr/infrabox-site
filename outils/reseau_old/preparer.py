"""Débroussaillement d'un réseau, étape 2 : les fichiers de l'écran « tout mon réseau ».

Entrées :
  synthese.json     surfaces soumises par tranche de 100 m : « profil » = [[route, bretelle 0/1, département, côté D/G/?, hectomètre (-1 : sans PR),
                    m², _, m² sur des parcelles riveraines, commune], …] et « communes » = { insee: nom } ;
  bandes.geojson.gz contours des bandes (route, bretelles, departement, cote, morceau), WGS 84 ;
  reperage.json     sortie de reperage.py ;
  fiche.json        ce qui est propre au gestionnaire : id, nom, dates, largeurs, sources, villes (voir dir-mediterranee.json) ;
  --retraits f      facultatif : ce qui n'est pas compté, bâti compris (sortie de retraits.py), ôté des contours dessinés ;
  --vegetation f    facultatif : ce que montrent les photos aériennes, tranche par tranche, dans l'ordre de « profil » :
                    { photos: [dates], colonnes: [bati_ou_revetu, rien_de_visible, sol_nu_garde, herbe, broussaille, arbres, agricole, photo],
                    tranches: [[sept parts en %, rang de la photo] ou 0 (pas encore mesurée), …] }.
Sorties, dans site/modules/debroussaillement/reseau/donnees/ :
  <id>.json         tout ce que la page affiche d'abord (format infracarto-old-reseau/1, décrit dans reseau/LISEZ-MOI.md) ;
  <id>/<route>.json contours des bandes, lus seulement en agrandissant la carte ou pour Google Earth.
Et site/modules/debroussaillement/js/reseaux-calcules.js : les communes de chaque réseau, pour le lien de l'outil par commune vers cet écran.

Usage : python preparer.py <fiche.json> <synthese.json> <bandes.geojson.gz> <reperage.json> [--vegetation v.json] [--retraits r.geojson.gz] [--sortie dossier]   (numpy, shapely)
"""
import argparse, collections, gzip, json, math, os, sys
import numpy as np
import shapely
ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ICI, '..'))
from reseaux_gestionnaires import lambert93

E2, N, C, XS, YS = 0.0818191910428158, 0.7256077650532670, 11754255.4261, 700000.0, 12655612.0499


def l93(a):
    a = np.asarray(a, float); return np.stack(lambert93(a[:, 0], a[:, 1]), 1)


def wgs84(a):
    """Lambert-93 → longitude, latitude (formules de l'IGN)."""
    a = np.asarray(a, float); dx, dy = a[:, 0] - XS, YS - a[:, 1]
    iso = -np.log(np.hypot(dx, dy) / C) / N; f = 2 * np.arctan(np.exp(iso)) - np.pi / 2
    for _ in range(8): f = 2 * np.arctan(np.exp(iso) * ((1 + E2 * np.sin(f)) / (1 - E2 * np.sin(f))) ** (E2 / 2)) - np.pi / 2
    return np.stack([np.degrees(np.arctan2(dx, dy) / N) + 3, np.degrees(f)], 1)


def deltas(colonnes):
    """Colonnes d'entiers → liste à plat des écarts : x0, y0, a0, dx, dy, da, …"""
    q = np.stack([np.round(c).astype(int) for c in colonnes], 1); return np.vstack([q[:1], np.diff(q, axis=0)]).ravel().tolist()


def ecrire(chemin, objet):
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin, 'w', encoding='utf-8') as f: json.dump(objet, f, ensure_ascii=False, separators=(',', ':'))
    return os.path.getsize(chemin)


COLONNES = ['bati_ou_revetu', 'rien_de_visible', 'agricole', 'herbe', 'broussaille', 'sol_nu_garde', 'arbres']


def vegetation(chemin, profil):
    """Les parts en % → des m² entiers dont la somme fait la surface de la tranche : [rang de la photo, sept surfaces], ou None."""
    V = json.load(open(chemin, encoding='utf-8')); rang = [V['colonnes'].index(c) for c in COLONNES]; photo = V['colonnes'].index('photo'); r = []
    if len(V['tranches']) != len(profil): sys.exit('La végétation ne suit pas les tranches de la synthèse : même calcul ?')
    vues = sorted({V['photos'][t[photo]] for t in V['tranches'] if t})
    for t, q in zip(V['tranches'], profil):
        if not t: r.append(None); continue
        m2 = round(q[5]); parts = [t[k] for k in rang]; x = [m2 * p / (sum(parts) or 1) for p in parts]; e = [math.floor(v) for v in x]
        for k in sorted(range(7), key=lambda k: e[k] - x[k])[:m2 - sum(e)]: e[k] += 1
        assert sum(e) == m2, (t, q); r.append([vues.index(V['photos'][t[photo]]), *e])
    return vues, r


def reseaux_calcules(dossier):
    """Le petit fichier que lit l'outil par commune : { id: { nom, communes: [codes INSEE] } }, pour tous les réseaux préparés."""
    R = {}
    for f in sorted(os.listdir(dossier)):
        if f.endswith('.json'): x = json.load(open(os.path.join(dossier, f), encoding='utf-8')); R[x['id']] = {'nom': x['nom'], 'communes': sorted(x['communes'])}
    corps = ',\n'.join(f"  {json.dumps(i)}: {json.dumps(x, ensure_ascii=False)}" for i, x in R.items())
    with open(os.path.join(dossier, '../../js/reseaux-calcules.js'), 'w', encoding='utf-8') as f:
        f.write('// Écrit par outils/reseau_old/preparer.py : les réseaux déjà calculés en entier, avec les communes où ils ont de la surface soumise.\n'
                "// L'outil par commune s'en sert pour proposer l'écran « tout le réseau ». Ne pas modifier à la main.\n"
                f'export const RESEAUX_CALCULES = {{\n{corps},\n}};\n')


def intervalles(l, marge=0):
    r = []
    for a, b in sorted(l):
        if r and a <= r[-1][1] + marge: r[-1][1] = max(r[-1][1], b)
        else: r.append([a, b])
    return r


def principal():
    p = argparse.ArgumentParser(); p.add_argument('fiche'); p.add_argument('synthese'); p.add_argument('bandes'); p.add_argument('reperage')
    p.add_argument('--vegetation'); p.add_argument('--retraits'); p.add_argument('--sortie', default=os.path.join(ICI, '../../site/modules/debroussaillement/reseau/donnees')); o = p.parse_args()
    F, S, R = (json.load(open(x, encoding='utf-8')) for x in (o.fiche, o.synthese, o.reperage))
    photos, V = vegetation(o.vegetation, S['profil']) if o.vegetation else ([], [None] * len(S['profil']))
    ROUTES = {}
    # 1. Les tranches de 100 m, rangées par (route, bretelle, département, côté, commune, photo)
    groupes = collections.defaultdict(lambda: collections.defaultdict(lambda: [0] * 9))
    for i, (r, br, dep, cote, hm, m2, _, riv, com) in enumerate(S['profil']):
        v = V[i]
        t = groupes[r, br, dep, cote, com, v[0] if v else -1][hm]; t[0] += round(m2); t[1] += round(riv)
        for k in range(7 if v else 0): t[2 + k] += v[1 + k]
    for (r, br, dep, cote, com, photo), t in sorted(groupes.items()):
        s, veg, avant = [], [], 0
        for hm in sorted(t): x = t[hm]; s += [hm - avant, x[0], x[1]]; avant = hm; veg += x[2:8]    # les arbres sont le reste : m² − les six autres
        ROUTES.setdefault(r, []).append([br, dep, cote, com, photo, s] + ([veg] if photo >= 0 else []))
    # 2. Les axes, les PR et l'étendue de chaque route chez ce gestionnaire
    routes, points = [], {}
    for nom, x in R.items():
        axes, cou, pts = [], [], []
        for cote, l in x['axes']:
            sit = l[0][2] is not None; a = np.array([[q[0], q[1], q[2] or 0] for q in l], float)
            if sit: cou.append([a[:, 2].min(), a[:, 2].max()]); pts.append(a)
            s = np.array(shapely.simplify(shapely.LineString(a), 4).coords); ll = wgs84(s[:, :2]) * 1e5
            axes.append([cote if sit else '?', deltas([ll[:, 0], ll[:, 1]] + ([s[:, 2]] if sit else []))])
        hms = [h for (r, *_), t in groupes.items() if r == nom for h in t if h >= 0]
        cou = intervalles(cou + [[h * 100, h * 100 + 100] for h in hms], 60)
        # Hors des départements de la fiche (route poursuivie par un autre gestionnaire, département non calculé) : ni PR ni étendue
        mien = lambda dep: dep in F['departements']; dedans = lambda c, l: any(c[0] - 60 <= k < c[1] - 100 for k in l)
        cou = [c for c in cou if dedans(c, [k for k, _, d in x['bornes'] if mien(d)]) or not dedans(c, [k for k, _, d in x['bornes'] if not mien(d)])]
        pr = collections.defaultdict(list)
        for k, n, dep in x['bornes']:
            if not mien(dep) or not any(a - 60 <= k <= b + 60 for a, b in cou): continue
            if int(n) in pr[dep][::2]: print('  PR en double', nom, dep, n); continue
            pr[dep] += [int(n), round(k)]
        routes.append({'nom': nom, 'pr': [[d, *l] for d, l in sorted(pr.items(), key=lambda q: q[1][1]) if l], 'etendue': [[round(a), round(b)] for a, b in cou], 'axes': axes, 't': ROUTES.get(nom, [])})
        if pts: points[nom] = np.vstack(pts)
    # 3. Les contours, un fichier par route : morceaux réunis, allégés à 40 cm, avec les abscisses qu'ils couvrent
    dossier, poids, aire = os.path.join(o.sortie, F['id']), {}, collections.Counter()
    tas = collections.defaultdict(list)
    for f in json.load(gzip.open(o.bandes) if o.bandes.endswith('.gz') else open(o.bandes))['features']:
        q = f['properties']; g = shapely.Polygon(l93(f['geometry']['coordinates'][0]), [l93(t) for t in f['geometry']['coordinates'][1:]])
        tas[q['route'], int(q['bretelles']), q['departement'], {'droite': 'D', 'gauche': 'G'}.get(q['cote'], '?'), q['morceau']].append(g if g.is_valid else g.buffer(0))
    fichiers, reel = collections.defaultdict(list), collections.Counter()
    otes = np.array([shapely.Polygon(l93(c[0]), [l93(t) for t in c[1:]]).buffer(0) for c in (f['geometry']['coordinates'] for f in json.load(gzip.open(o.retraits))['features'])]) if o.retraits else np.array([])
    proche = shapely.STRtree(otes)
    for (r, br, dep, cote, _), l in sorted(tas.items()):
        u = shapely.union_all(l, grid_size=0.01); u = shapely.make_valid(shapely.buffer(shapely.buffer(u, 0.15, join_style='mitre'), -0.15, join_style='mitre'))  # referme les fentes sans largeur, là où le bord de l'enrobé change
        arbre = shapely.STRtree(shapely.points(points[r][:, :2]))
        k = proche.query(u, predicate='intersects'); u = shapely.difference(u, shapely.union_all(otes[k])) if len(k) else u
        for g in shapely.get_parts(shapely.simplify(u, 0.4)):
            if g.geom_type != 'Polygon' or g.area < 2: continue
            a = points[r][arbre.nearest(shapely.points(np.array(g.exterior.coords))), 2]
            fichiers[r].append([br, dep, cote, round(a.min()), round(a.max()), [deltas((wgs84(np.array(c.coords)[:-1]) * 1e6).T) for c in [g.exterior, *g.interiors]]]); reel[r] += g.area
    for r, l in fichiers.items(): poids[r] = ecrire(os.path.join(dossier, r + '.json'), {'route': r, 'bandes': l})
    for f in os.listdir(dossier) if os.path.isdir(dossier) else []:
        if f[:-5] not in fichiers: os.remove(os.path.join(dossier, f))
    # 4. Le fichier principal
    codes = {g[3] for x in routes for g in x['t']}; deps = {g[1] for x in routes for g in x['t']}
    sortie = {'format': 'infracarto-old-reseau/1', **F, 'communes': {i: n for i, n in sorted(S['communes'].items()) if i in codes},
              'photos': photos, 'contours': sorted(fichiers), 'routes': routes}
    manque = deps - set(F['departements'])
    if manque: sys.exit(f'Départements absents de la fiche : {manque}')
    n = ecrire(os.path.join(o.sortie, F['id'] + '.json'), sortie)
    tot = sum(q[5] for q in S['profil']) / 1e4; des = sum(reel.values()) / 1e4
    print(f"{F['id']}.json : {n / 1024:.0f} Ko ({len(gzip.compress(open(os.path.join(o.sortie, F['id'] + '.json'), 'rb').read())) / 1024:.0f} Ko compressé) ; {len(routes)} routes, {tot:.2f} ha")
    print(f"contours : {sum(poids.values()) / 1024:.0f} Ko en {len(poids)} fichiers, le plus lourd {max(poids.values()) / 1024:.0f} Ko ; {des:.1f} ha dessinés")
    if o.sortie == p.get_default('sortie'): reseaux_calcules(o.sortie)
    if photos: print('végétation :', round(sum(q[5] for q, v in zip(S['profil'], V) if v) / 1e4, 1), 'ha mesurés, photos', photos)


if __name__ == '__main__': principal()
