"""Rattachement au réseau par PR (référencement linéaire), sans dépendance.

Référentiel : BD TOPO de l'IGN, couches `point_de_repere` et `section_de_points_de_repere`
(source DGITM, la même que le jeu « Bornage du réseau routier national »). Dans une section,
l'attribut `abscisse` d'un PR est sa distance en mètres depuis le début de la section : un
point « PR n + d » est donc à `abscisse(PR n) + d` le long de la ligne de la section.

Choix de la chaussée :
- section unique (« U ») si elle porte les deux PR ;
- sinon, PR croissants → côté « D » (sens des PR croissants), décroissants → côté « G » ;
- « dans les deux sens » → les deux côtés ;
- un seul PR → point.

Usage : rattacher.py <pr.json> <sections.json> <restrictions.json> <sortie.geojson>
Les restrictions sont celles de `planning.py` (champ `pr` = [[pr, d], [pr, d]]).
"""
import json, math, sys, re


def dist(a, b):
    """Distance en mètres entre deux points (lon, lat), approximation équirectangulaire."""
    lat = math.radians((a[1] + b[1]) / 2)
    dx = math.radians(b[0] - a[0]) * math.cos(lat) * 6371000
    dy = math.radians(b[1] - a[1]) * 6371000
    return math.hypot(dx, dy)


def lignes(geom):
    if geom['type'] == 'LineString':
        return [geom['coordinates']]
    return geom['coordinates']


def projeter(coords, cum, pt):
    """Mesure (m depuis le début de la ligne) du point de la ligne le plus proche de pt."""
    meil, mesure = float('inf'), 0.0
    lat = math.radians(pt[1]); kx = math.cos(lat)
    for i in range(1, len(coords)):
        a, b = coords[i - 1], coords[i]
        ax, ay, bx, by = a[0] * kx, a[1], b[0] * kx, b[1]
        px, py = pt[0] * kx, pt[1]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
        q = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
        d = dist(q, pt)
        if d < meil:
            meil, mesure = d, cum[i - 1] + t * (cum[i] - cum[i - 1])
    return mesure, meil


class Reseau:
    def __init__(self, pr_geojson, sections_geojson):
        self.sections = {}
        for f in sections_geojson['features']:
            p = f['properties']
            coords = [pt for l in lignes(f['geometry']) for pt in l]
            cum = [0.0]
            for a, b in zip(coords, coords[1:]):
                cum.append(cum[-1] + dist(a, b))
            self.sections[p['identifiant_de_section']] = {
                'route': p['numero_de_route'], 'cote': p['cote'], 'coords': coords, 'cum': cum, 'pr': {}}
        for f in pr_geojson['features']:
            p = f['properties']
            s = self.sections.get(p['identifiant_de_section'])
            if s is None or p['type_de_pr'] not in ('PR', 'PR0') or p['abscisse'] is None:
                continue
            try:
                n = int(p['numero'])
            except (TypeError, ValueError):
                continue
            # un PR peut figurer pour les deux côtés dans une section « D » (PR 254 G et D) :
            # on garde celui du côté de la section, sinon le premier
            if n not in s['pr'] or p['cote'] == s['cote']:
                s['pr'][n] = p['abscisse']
        # orientation : l'abscisse se compte depuis l'origine des PR ; la ligne peut être
        # numérisée dans l'autre sens (chaussée « G » surtout). On compare la position du PR
        # de plus petite abscisse aux deux bouts de la ligne et on retourne la ligne au besoin.
        pts = {}
        for f in pr_geojson['features']:
            p = f['properties']
            if p['type_de_pr'] in ('PR', 'PR0') and p['abscisse'] is not None:
                pts.setdefault(p['identifiant_de_section'], []).append((p['abscisse'], f['geometry']['coordinates']))
        self.retournees = 0
        for sid, s in self.sections.items():
            l = sorted(pts.get(sid, []))
            if len(l) < 2:
                continue
            premier, dernier = l[0][1], l[-1][1]
            c = s['coords']
            direct = dist(premier, c[0]) + dist(dernier, c[-1])
            inverse = dist(premier, c[-1]) + dist(dernier, c[0])
            if inverse < direct:
                c.reverse()
                cum = [0.0]
                for a, b in zip(c, c[1:]):
                    cum.append(cum[-1] + dist(a, b))
                s['cum'] = cum
                self.retournees += 1
        # calage : la section de la BD TOPO peut être coupée à la limite du département alors
        # que l'abscisse se compte depuis l'origine nationale. On projette chaque PR sur la ligne
        # et on interpole l'abscisse vers la mesure géométrique (table croissante).
        for sid, s in self.sections.items():
            table = []
            for absc, pt in sorted(pts.get(sid, [])):
                g, ecart = projeter(s['coords'], s['cum'], pt)
                if ecart < 60 and (not table or g > table[-1][1]):
                    table.append((absc, g))
            s['calage'] = table
        for s in self.sections.values():
            # une section qui commence au PR 1 sans PR 0 écrit : le PR 0 est son origine
            if s['pr'] and 0 not in s['pr'] and min(s['pr']) == 1:
                s['pr'][0] = 0

    def mesure(self, s, pr, d, table=None):
        """Mesure géométrique (m depuis le début de la ligne) du point « PR pr + d ». `table` remplace la table de
        calage de la section (validation « un PR retiré »)."""
        if pr not in s['pr']:
            return None
        a = s['pr'][pr] + d
        t = (s.get('calage') or []) if table is None else table
        if not t:
            return a
        if len(t) == 1:
            # un seul PR calé : translation (l'abscisse peut partir de l'origine de la route, la section non)
            return t[0][1] + (a - t[0][0])
        if a <= t[0][0]:
            return t[0][1] - (t[0][0] - a)
        for (a0, g0), (a1, g1) in zip(t, t[1:]):
            if a <= a1:
                return g0 + (a - a0) * (g1 - g0) / (a1 - a0 or 1)
        return t[-1][1] + (a - t[-1][0])

    MARGE_DEBORD_M = 250

    def dans_section(self, s, m):
        """La mesure tombe-t-elle sur la ligne de la section (à MARGE_DEBORD_M près ; au-delà de la ligne mais dans la
        marge, le point est mis au bout) ? Un « PR n + d » qui en sort franchement est sur une AUTRE section de la route :
        dans un référentiel morcelé (Côtes-d'Armor, Savoie : des milliers de sections, la plupart avec un PR ou aucun), le
        mettre au bout de celle du PR n le plaçait à des kilomètres (mesure du 18/12/2026). La marge garde les fins de
        réseau du planning de la DIRMED (« A501 du PR 0 au PR 2+600 », section de 2 457 m)."""
        return m is not None and -self.MARGE_DEBORD_M <= m <= s['cum'][-1] + self.MARGE_DEBORD_M

    def point(self, s, m):
        cum, c = s['cum'], s['coords']
        m = max(0.0, min(m, cum[-1]))
        for i in range(1, len(cum)):
            if cum[i] >= m:
                t = 0 if cum[i] == cum[i - 1] else (m - cum[i - 1]) / (cum[i] - cum[i - 1])
                return [c[i - 1][0] + t * (c[i][0] - c[i - 1][0]), c[i - 1][1] + t * (c[i][1] - c[i - 1][1])]
        return c[-1]

    def troncon(self, s, m1, m2):
        a, b = sorted((m1, m2))
        cum, c = s['cum'], s['coords']
        pts = [self.point(s, a)] + [c[i] for i in range(len(c)) if a < cum[i] < b] + [self.point(s, b)]
        return pts

    def candidats(self, route, pr1, pr2, cotes):
        out = []
        for sid, s in self.sections.items():
            if s['route'] != route or s['cote'] not in cotes:
                continue
            if pr1 in s['pr'] and pr2 in s['pr']:
                out.append((sid, s))
        return out

    def placer(self, route, debut, fin, deux_sens=False):
        """debut, fin = [pr, d]. Rend (liste de (section, géométrie GeoJSON), motif)."""
        (p1, d1), (p2, d2) = debut, fin
        if deux_sens:
            cotes_voulus = [('D', 'U'), ('G', 'U')]
        elif (p1, d1) == (p2, d2):
            cotes_voulus = [('U', 'D', 'G')]
        elif (p1, d1) < (p2, d2):
            cotes_voulus = [('U', 'D')]
        else:
            cotes_voulus = [('U', 'G')]
        res, vus, debord = [], set(), False
        for cotes in cotes_voulus:
            cands = self.candidats(route, p1, p2, cotes)
            # préférence : le côté exact (D/G) avant « U » quand les deux existent
            cands.sort(key=lambda x: 0 if x[1]['cote'] == cotes[-1] else 1)
            if not cands:
                continue
            sid, s = cands[0]
            if sid in vus:
                continue
            vus.add(sid)
            m1, m2 = self.mesure(s, p1, d1), self.mesure(s, p2, d2)
            if m1 is None or m2 is None:
                continue
            if not (self.dans_section(s, m1) and self.dans_section(s, m2)):
                debord = True
                continue
            if abs(m1 - m2) < 1:
                geom = {'type': 'Point', 'coordinates': self.point(s, m1)}
            else:
                geom = {'type': 'LineString', 'coordinates': self.troncon(s, m1, m2)}
            res.append((sid, s['cote'], geom, abs(m2 - m1)))
        if not res and not deux_sens:
            # repli : l'autre chaussée porte les deux PR (chaussées parallèles) ; signalé
            cands = self.candidats(route, p1, p2, ('U', 'D', 'G'))
            if cands:
                sid, s = cands[0]
                m1, m2 = self.mesure(s, p1, d1), self.mesure(s, p2, d2)
                if self.dans_section(s, m1) and self.dans_section(s, m2):
                    geom = ({'type': 'Point', 'coordinates': self.point(s, m1)} if abs(m1 - m2) < 1 else
                            {'type': 'LineString', 'coordinates': self.troncon(s, m1, m2)})
                    return [(sid, s['cote'], geom, abs(m2 - m1))], 'placé sur l\'autre chaussée'
                debord = True
        if not res and debord:
            return [], 'PR + distance hors de la section du PR (référentiel morcelé)'
        if not res:
            routes = {s['route'] for s in self.sections.values()}
            return [], ('route absente du référentiel' if route not in routes else 'PR absent de la section')
        return res, 'placé'


def principal(pr_f, sec_f, restr_f, sortie):
    reseau = Reseau(json.load(open(pr_f)), json.load(open(sec_f)))
    restrictions = json.load(open(restr_f))
    feats, bilan = [], {}
    for r in restrictions:
        if not r.get('pr'):
            bilan['sans PR lu'] = bilan.get('sans PR lu', 0) + 1
            continue
        deux = bool(re.search(r'deux sens', r.get('sens', ''), re.I))
        places, motif = reseau.placer(r['route'], r['pr'][0], r['pr'][1], deux)
        bilan[motif] = bilan.get(motif, 0) + 1
        for sid, cote, geom, longueur in places:
            props = {k: r.get(k) for k in ('route', 'sens', 'restriction', 'localisation', 'horaires',
                                            'autorisation', 'periode', 'motif', 'source')}
            props.update({'section': sid, 'cote': cote, 'longueur_m': round(longueur),
                          'pr_debut': '%d+%03d' % tuple(r['pr'][0]), 'pr_fin': '%d+%03d' % tuple(r['pr'][1])})
            feats.append({'type': 'Feature', 'geometry': geom, 'properties': props})
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(sortie, 'w'), ensure_ascii=False)
    return bilan, len(feats)


if __name__ == '__main__':
    print(principal(*sys.argv[1:5]))
