"""Débroussaillement d'un réseau, étape 1 : l'axe de chaque route, repéré par ses PR.

Entrées (données publiques, Licence Ouverte 2.0) :
  - les tronçons de route du gestionnaire, BD TOPO de l'IGN, en GeoJSON (liste d'objets, champ « cpx_numero ») ;
  - la table de repérage du ministère chargé des transports (PR, abscisse cumulée, coordonnées Lambert-93, côté), en CSV.
Sortie : { route: { "bornes": [[abscisse, "PR", "département"], …], "axes": [[côté, [[x, y, abscisse], …]], …] } }, en Lambert-93.
« côté » : D ou G (chaussées séparées, sens des PR croissants), I (une seule chaussée).

Usage : python reperage.py <troncons.json> <bornage.csv> <sortie.json>          (numpy)
"""
import collections, csv, heapq, json, math, os, re, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from reseaux_gestionnaires import lambert93

PAS = 10                                       # m entre deux sommets de l'axe


def norme(numero):
    m = re.fullmatch(r'([AN])0*(\d+)([A-Z]*)', numero)
    return m and m[1] + m[2] + m[3]


class Graphe:
    """Les tronçons d'une route, densifiés, sommets fusionnés au quart de mètre."""
    def __init__(self):
        self.ids, self.xy, self.voisins = {}, [], []

    def noeud(self, x, y):
        k = (round(x * 5), round(y * 5))
        if k not in self.ids:
            self.ids[k] = len(self.xy); self.xy.append((x, y)); self.voisins.append([])
        return self.ids[k]

    def ajouter(self, pts):
        for a, b in zip(pts, pts[1:]):
            d = math.hypot(*(b - a)); n = max(1, math.ceil(d / PAS)); avant = self.noeud(*a)
            for k in range(1, n + 1):
                c = self.noeud(*(a + (b - a) * k / n))
                if c != avant:
                    self.voisins[avant].append((c, d / n)); self.voisins[c].append((avant, d / n))
                avant = c

    def figer(self):
        self.P = np.array(self.xy); return self

    def proches(self, x, y, rayon):
        d = np.hypot(self.P[:, 0] - x, self.P[:, 1] - y); i = np.argsort(d)[:48]
        return [(int(j), float(d[j])) for j in i if d[j] <= rayon]

    def chemin(self, dep, arr, maxi):
        """Plus court chemin d'un des sommets de dep à un de arr, [(sommet, pénalité)] : (longueur, sommets) ou None."""
        arr, cout, pred, tas = dict(arr), {}, {}, []
        for s, p in dep:
            if p < cout.get(s, 1e18): cout[s] = p; heapq.heappush(tas, (p, s, 0.0))
        meilleur, fin = 1e18, None
        while tas:
            c, s, L = heapq.heappop(tas)
            if c > cout[s] + 1e-9: continue
            if c >= meilleur or L > maxi: break
            if s in arr and c + arr[s] < meilleur: meilleur, fin = c + arr[s], s
            for t, d in self.voisins[s]:
                if c + d < cout.get(t, 1e18) - 1e-9: cout[t] = c + d; pred[t] = (s, d); heapq.heappush(tas, (c + d, t, L + d))
        if fin is None: return None
        som, L = [fin], 0.0
        while som[-1] in pred: s, d = pred[som[-1]]; som.append(s); L += d
        return L, som[::-1]


def axe(route, traces, bornes):
    """[(côté, points, abscisses)] : entre deux PR voisins, le chemin le long de la route ; aux bouts, on prolonge."""
    G, S, pris, departs = Graphe(), [], set(), {}
    for t in traces: G.ajouter(t)
    G.figer(); I = bornes.get((route, 'I'), {})

    def poser(som, a0, L, cote):
        P = G.P[som]; s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
        S.append((cote, P, a0 + s / s[-1] * L)); pris.update(som)

    for cote in 'DGI':
        b = {**I, **bornes.get((route, cote), {})}; ks = sorted(b)
        if len(ks) == 1:
            a = G.proches(*b[ks[0]][2:], 40)
            if a: departs.setdefault(('fin', cote, ks[0]), a)
        for c0, c1 in zip(ks, ks[1:]):
            L = c1 - c0
            if cote != 'I' and c0 in I and c1 in I: continue                     # une seule chaussée ici
            if cote == 'I' and any(c0 < x < c1 for x in bornes.get((route, 'D'), {})): continue
            if not 1 <= L <= 3000: continue
            a, z = G.proches(*b[c0][2:], 30), G.proches(*b[c1][2:], 30)
            if a: departs.setdefault(('fin', cote, c0), a)
            if z: departs.setdefault(('debut', cote, c1), z)
            if not a or not z: continue
            ch = G.chemin([(i, 2 * d) for i, d in a], [(i, 2 * d) for i, d in z], 1.4 * L + 100)
            if not ch or not 0.8 * L - 40 <= ch[0] <= 1.2 * L + 40 or len(ch[1]) < 2: continue
            poser(ch[1], c0, L, cote)
            departs['fin', cote, c0] = departs['debut', cote, c1] = None
            departs.setdefault(('fin', cote, c1), z); departs.setdefault(('debut', cote, c0), a)
    for (sens, cote, c0), pres in departs.items():
        if not pres: continue
        s0 = min(pres, key=lambda q: q[1])[0]; dist, pred, tas = {s0: 0.0}, {}, [(0.0, s0)]
        while tas:
            d0, u = heapq.heappop(tas)
            if d0 > dist[u] or d0 > (1500 if S else 2500): continue
            for v, d in G.voisins[u]:
                if v not in pris and d0 + d < dist.get(v, 1e18): dist[v] = d0 + d; pred[v] = u; heapq.heappush(tas, (d0 + d, v))
        f = max(dist, key=dist.get)
        if dist[f] < 30: continue
        som = [f]
        while som[-1] in pred: som.append(pred[som[-1]])
        poser(som[::-1], c0, dist[f] if sens == 'fin' else -dist[f], cote)
    return S


def recoller(S):
    """Met bout à bout les morceaux d'un même côté qui se suivent, dans le sens des PR croissants."""
    sortie = []
    for cote in 'DGI':
        for P, A in sorted(((P, A) if A[-1] >= A[0] else (P[::-1], A[::-1]) for c, P, A in S if c == cote), key=lambda x: x[1][0]):
            q = sortie[-1] if sortie and sortie[-1][0] == cote else None
            if q and abs(q[2][-1] - A[0]) < 1 and np.hypot(*(q[1][-1] - P[0])) < 60: q[1], q[2] = np.vstack([q[1], P]), np.concatenate([q[2], A])
            else: sortie.append([cote, P, A])
    return sortie


def principal(troncons, bornage, sortie):
    bornes, par_route = collections.defaultdict(dict), collections.defaultdict(list)
    with open(bornage, encoding='utf-8') as f:
        for r in csv.DictReader(f):
            n = norme(r['Route'])
            if n and r['X'] and r['Coté'] in 'DGI':
                bornes[n, r['Coté']][float(r['Abs cumulée'])] = (r['PR'], r['Département PR'].zfill(2), float(r['X']), float(r['Y']))
    for f in json.load(open(troncons)):
        p, g = f['properties'], f['geometry']
        if p.get('etat_de_l_objet') != 'En service': continue
        for l in [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']:
            a = np.asarray([c[:2] for c in l], float); par_route[p['cpx_numero']].append(np.stack(lambert93(a[:, 0], a[:, 1]), 1))
    r = {}
    for route, traces in sorted(par_route.items()):
        b = {**bornes.get((route, 'I'), {}), **(bornes.get((route, 'D')) or bornes.get((route, 'G')) or {})}
        S = recoller(axe(route, traces, bornes))
        if not S: S = [['?', t, np.full(len(t), np.nan)] for t in traces]          # aucun PR situé : le tracé seul
        r[route] = {'bornes': [[round(k), b[k][0], b[k][1]] for k in sorted(b)],
                    'axes': [[c, [[round(float(x), 1), round(float(y), 1), None if math.isnan(q) else round(float(q), 1)] for (x, y), q in zip(P, A)]] for c, P, A in S]}
    json.dump(r, open(sortie, 'w'))
    print(len(r), 'routes ;', sum(len(x['axes']) for x in r.values()), 'suites ;', [k for k, x in r.items() if not x['bornes']], 'sans PR')


if __name__ == '__main__': principal(*sys.argv[1:4])
