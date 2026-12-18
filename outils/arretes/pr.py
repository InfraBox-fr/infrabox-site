"""Rattachement par PR, brique commune aux routes nationales, départementales et concédées.

Ce module enrobe `rattacher.py` (référencement linéaire sur la BD TOPO) pour tout gestionnaire d'un département :
  - `referentiel(dep, cache)` : PR et sections de PR de la BD TOPO (WFS de la Géoplateforme, toutes les pages, tous
    gestionnaires : DIR, département, sociétés concessionnaires), gardés en cache ;
  - `analyser(texte)` : lit une localisation écrite (« D238 du PR 0+250 au PR 0+780 », « N94 (DIR Méditerranée) du
    PR 96+0 (côté U) au PR 97+0 (côté U) », « Route Départementale n° 27 du PR 23+0100 au PR 22+0200 », « 72_D0019 :
    Du 21+985 au 22+431 », « A7 du PR 274+200 au PR 282 ») ;
  - `placer(reseau, texte)` : la géométrie (ligne, ou point si début = fin) sur la bonne chaussée ;
  - `valider(reseau)` : la mesure « un PR retiré » (chaque PR replacé sans lui-même, à partir du précédent), par
    famille de gestionnaire ;
  - `confronter(...)` : écart entre notre placement et un tracé indépendant (les emprises dessinées dans DiaLog).

Usage :
  pr.py placer --dep 13 "D238 du PR 0+250 au PR 0+780"
  pr.py valider --dep 13 --dep 84 [--sortie validation.json] [--cache DOSSIER]
  pr.py confronter --dep 22 --siret 22220001600327 --csv outils/arretes/travail/reseaux/dialog/dialog_temporaryRegulation_<date>.csv ... [--cache DOSSIER]
  (cache de la BD TOPO : outils/arretes/travail/reseaux/bdtopo par défaut, ignoré par git)
Réseau : client poli (`poli.py`), une requête par 1,2 s au plus, `User-Agent: client-generique/1.0`.
"""
import argparse
import csv
import json
import math
import os
import re
import statistics
import sys
import urllib.parse

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
from rattacher import Reseau, dist, projeter  # noqa: E402

WFS = ('https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&OUTPUTFORMAT=application/json'
       '&SORTBY=cleabs&COUNT=5000')
CACHE = os.path.join(ICI, 'travail', 'reseaux', 'bdtopo')  # ignoré par git


def _wfs_tout(couche, filtre, obtenir):
    feats, debut = [], 0
    while True:
        url = WFS + '&TYPENAMES=BDTOPO_V3:%s&STARTINDEX=%d&CQL_FILTER=%s' % (couche, debut, urllib.parse.quote(filtre))
        d = json.loads(obtenir(url)[0])
        lot = d.get('features') or []
        feats += lot
        if len(lot) < 5000:
            break
        debut += 5000
    return {'type': 'FeatureCollection', 'features': feats}


def referentiel(dep, cache=CACHE, gestionnaire=None, obtenir=None):
    """Réseau (rattacher.Reseau) des PR d'un département, tous gestionnaires (ou ceux dont le nom commence par
    `gestionnaire`). Les fichiers bruts sont gardés dans `cache` : une seule lecture du WFS par département."""
    os.makedirs(cache, exist_ok=True)
    out = {}
    for couche in ('point_de_repere', 'section_de_points_de_repere'):
        f = os.path.join(cache, '%s_%s_tout.json' % (couche, dep))
        if not os.path.exists(f):
            if obtenir is None:
                from poli import obtenir as obtenir_poli
                obtenir = obtenir_poli
            d = _wfs_tout(couche, "code_insee_du_departement='%s'" % dep, obtenir)
            json.dump(d, open(f, 'w'))
        out[couche] = json.load(open(f))
    if gestionnaire:
        for k in out:
            out[k] = {'type': 'FeatureCollection', 'features': [x for x in out[k]['features']
                                                                if (x['properties'].get('gestionnaire') or '').startswith(gestionnaire)]}
    r = Reseau(out['point_de_repere'], out['section_de_points_de_repere'])
    r.pr_geojson = out['point_de_repere']
    r.gestionnaires = {f['properties']['identifiant_de_section']: f['properties'].get('gestionnaire') or ''
                       for f in out['section_de_points_de_repere']['features']}
    return r


# ---------------------------------------------------------------------------------------------- lecture du texte
_ROUTE = re.compile(
    r"(?:\b(?:route\s+d[ée]partementale|RD|CD)\s*(?:n\s*°\s*)?(?P<d>\d{1,4}\s?[A-Z]?\d?)\b"
    r"|\b(?:route\s+nationale|RN)\s*(?:n\s*°\s*)?(?P<n>\d{1,4}[A-Z]?)\b"
    r"|\bautoroute\s+A?\s?(?P<a>\d{1,3})\b"
    r"|\b(?:\d{2,3}_)?(?P<l>[ADN])\s?0*(?P<num>\d{1,4}(?:[A-Z]\d{0,2})?)\b)", re.I)
_PR = re.compile(
    r"(?:du\s+)?(?:PR|PK)\s*(?P<p1>\d{1,4})(?:\s*\+\s*(?P<d1>\d{1,5}))?(?:\s*\(c[ôo]t[ée]\s*(?P<c1>[UDG])\))?"
    r"\s*(?:au|à|a|-|=>|jusqu'au)\s*(?:PR|PK)?\s*(?P<p2>\d{1,4})(?:\s*\+\s*(?P<d2>\d{1,5}))?(?:\s*\(c[ôo]t[ée]\s*(?P<c2>[UDG])\))?", re.I)
# « Du 21+985 au 22+431 » (sans « PR », Sarthe) : le « + » est alors exigé des deux côtés
_PR_NU = re.compile(r"\bdu\s+(?P<p1>\d{1,4})\s*\+\s*(?P<d1>\d{1,5})\s+au\s+(?P<p2>\d{1,4})\s*\+\s*(?P<d2>\d{1,5})", re.I)
_PR_SEUL = re.compile(r"(?:PR|PK)\s*(?P<p1>\d{1,4})(?:\s*\+\s*(?P<d1>\d{1,5}))?", re.I)


def route_de(texte):
    """« Route Départementale n° 27 » → « D27 » ; « RN 568 » → « N568 » ; « 72_D0019 » → « D19 » ; « A7 » → « A7 »."""
    m = _ROUTE.search(texte or '')
    if not m:
        return None
    if m.group('d'):
        return 'D' + m.group('d').replace(' ', '').upper()
    if m.group('n'):
        return 'N' + m.group('n').upper()
    if m.group('a'):
        return 'A' + m.group('a')
    return m.group('l').upper() + m.group('num').upper()


def analyser(texte):
    """Localisation lue → {route, debut: [pr, d], fin: [pr, d], cote} ; None si route ou PR manquent."""
    t = ' '.join(str(texte or '').split())
    # « D2  7 du PR 1+1127 … » (Côtes-d'Armor, 16 emprises de DiaLog) : D2, D27 ou autre ? Le tracé de DiaLog est sur
    # d'autres routes : illisible plutôt que deviné.
    if re.match(r'(?i)^[ADN]\s?\d+[A-Z]?\s+\d+\s+(?:du|au)\s', t):
        return None
    route = route_de(t)
    if not route:
        return None
    m = _PR.search(t) or _PR_NU.search(t)
    if m:
        g = m.groupdict()
        debut, fin = [int(g['p1']), int(g['d1'] or 0)], [int(g['p2']), int(g['d2'] or 0)]
        cotes = {g.get('c1'), g.get('c2')} - {None}
        cote = cotes.pop().upper() if len(cotes) == 1 else None
    else:
        m = _PR_SEUL.search(t)
        if not m:
            return None
        debut = fin = [int(m.group('p1')), int(m.group('d1') or 0)]
        cote = None
    return {'route': route, 'debut': debut, 'fin': fin, 'cote': cote}


def placer(reseau, texte, deux_sens=None):
    """Texte → (géométries [(section, côté, géométrie, longueur_m)], motif). `deux_sens` : forcé, sinon déduit du
    côté lu (« côté U » : chaussée unique) ou du texte (« dans les deux sens »)."""
    a = analyser(texte)
    if not a:
        return [], 'localisation non lue'
    if deux_sens is None:
        deux_sens = bool(re.search(r'deux\s+sens', texte or '', re.I))
    if a['cote'] in ('D', 'G'):
        # côté écrit : on le respecte (le sens des PR ne suffit pas toujours, p. ex. PR décroissants côté D)
        cands = [(sid, s) for sid, s in reseau.candidats(a['route'], a['debut'][0], a['fin'][0], (a['cote'],))]
        if cands:
            sid, s = cands[0]
            m1, m2 = reseau.mesure(s, *a['debut']), reseau.mesure(s, *a['fin'])
            if m1 is not None and m2 is not None and not (reseau.dans_section(s, m1) and reseau.dans_section(s, m2)):
                return [], 'PR + distance hors de la section du PR (référentiel morcelé)'
            if m1 is not None and m2 is not None:
                g = ({'type': 'Point', 'coordinates': reseau.point(s, m1)} if abs(m1 - m2) < 1 else
                     {'type': 'LineString', 'coordinates': reseau.troncon(s, m1, m2)})
                return [(sid, s['cote'], g, abs(m2 - m1))], 'placé'
    return reseau.placer(a['route'], a['debut'], a['fin'], deux_sens)


# ---------------------------------------------------------------------------------------------- mesures
def famille(gestionnaire, route):
    g = gestionnaire or ''
    if g.startswith('DIR'):
        return 'route nationale (DIR)'
    if route.startswith('D'):
        return 'route départementale'
    return 'autoroute concédée'


def _centiles(l):
    l = sorted(l)
    if not l:
        return None
    q = lambda p: l[min(len(l) - 1, int(p * len(l)))]
    return {'n': len(l), 'mediane_m': round(statistics.median(l), 1), 'p90_m': round(q(0.9), 1),
            'p99_m': round(q(0.99), 1), 'max_m': round(l[-1], 1)}


def valider(reseau):
    """« Un PR retiré » : pour chaque PR n dont le PR n-1 existe dans la même section, n est retiré de la table de calage
    puis replacé à « PR n-1 + (abscisse(n) − abscisse(n-1)) » ; l'écart au vrai PR est mesuré. Par famille."""
    vrais = {}
    for f in reseau.pr_geojson['features']:
        p = f['properties']
        if p['type_de_pr'] in ('PR', 'PR0') and p['abscisse'] is not None:
            try:
                n = int(p['numero'])
            except (TypeError, ValueError):
                continue
            s = reseau.sections.get(p['identifiant_de_section'])
            if s and s['pr'].get(n) == p['abscisse']:
                vrais[(p['identifiant_de_section'], n)] = f['geometry']['coordinates']
    ecarts = {}
    for (sid, n), vrai in vrais.items():
        s = reseau.sections[sid]
        if n - 1 not in s['pr']:
            continue
        table = [x for x in (s.get('calage') or []) if x[0] != s['pr'][n]]
        m = reseau.mesure(s, n - 1, s['pr'][n] - s['pr'][n - 1], table=table)
        if m is None:
            continue
        e = dist(reseau.point(s, m), vrai)
        ecarts.setdefault(famille(reseau.gestionnaires.get(sid), s['route']), []).append(e)
    return {k: _centiles(v) for k, v in sorted(ecarts.items())}


def _lignes(geom):
    t = geom.get('type')
    if t == 'GeometryCollection':
        return [l for g in geom.get('geometries') or [] for l in _lignes(g)]
    if t == 'LineString':
        return [geom['coordinates']]
    if t == 'MultiLineString':
        return geom['coordinates']
    if t == 'Point':
        return [[geom['coordinates']]]
    if t == 'MultiPoint':
        return [[c] for c in geom['coordinates']]
    if t in ('Polygon', 'MultiPolygon'):
        return [r for p in (geom['coordinates'] if t == 'MultiPolygon' else [geom['coordinates']]) for r in p]
    return []


def _dist_ligne(pt, geom):
    best = float('inf')
    lignes = _lignes(geom)
    for c in lignes:
        if len(c) == 1:
            best = min(best, dist(pt, c[0]))
            continue
        cum = [0.0]
        for a, b in zip(c, c[1:]):
            cum.append(cum[-1] + dist(a, b))
        best = min(best, projeter(c, cum, pt)[1])
    return best


def confronter(reseau, emprises):
    """emprises : [(libellé, géométrie DiaLog)]. Pour chaque libellé lu et placé, écart des deux bouts de notre tronçon au
    tracé de DiaLog (le plus grand des deux). Rend (centiles, compte par motif)."""
    ecarts, motifs = [], {}
    for lib, geom in emprises:
        if not geom:
            continue
        places, motif = placer(reseau, lib)
        motifs[motif] = motifs.get(motif, 0) + 1
        if not places:
            continue
        g = places[0][2]
        bouts = [g['coordinates']] if g['type'] == 'Point' else [g['coordinates'][0], g['coordinates'][-1]]
        ecarts.append(max(_dist_ligne(b, geom) for b in bouts))
    return _centiles(ecarts), motifs


def emprises_dialog(csvs, siret):
    csv.field_size_limit(10 ** 9)
    out = []
    for f in csvs:
        for r in csv.DictReader(open(f, encoding='utf-8-sig'), delimiter=';'):
            if r['organisation_siret'] == siret and r['geometrie']:
                try:
                    out.append((r['emprise_libelle'], json.loads(r['geometrie'])))
                except ValueError:
                    pass
    return out


def principal():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('placer'); p.add_argument('--dep', required=True); p.add_argument('texte')
    v = sp.add_parser('valider'); v.add_argument('--dep', action='append', required=True); v.add_argument('--sortie')
    c = sp.add_parser('confronter'); c.add_argument('--dep', required=True); c.add_argument('--siret', required=True)
    c.add_argument('--csv', action='append', required=True); c.add_argument('--sortie')
    for x in (p, v, c):
        x.add_argument('--cache', default=CACHE, help='cache de la BD TOPO (une lecture du WFS par département)')
    a = ap.parse_args()
    if a.cmd == 'placer':
        r = referentiel(a.dep, cache=a.cache)
        print(json.dumps({'lu': analyser(a.texte), 'placement': placer(r, a.texte)}, ensure_ascii=False))
    elif a.cmd == 'valider':
        res = {}
        for d in a.dep:
            r = referentiel(d, cache=a.cache)
            res[d] = {'sections': len(r.sections), 'sections_retournees': r.retournees, 'ecarts': valider(r)}
            print(d, json.dumps(res[d], ensure_ascii=False), flush=True)
        if a.sortie:
            json.dump(res, open(a.sortie, 'w'), ensure_ascii=False, indent=1)
    else:
        r = referentiel(a.dep, cache=a.cache)
        cent, motifs = confronter(r, emprises_dialog(a.csv, a.siret))
        res = {'dep': a.dep, 'siret': a.siret, 'motifs': motifs, 'ecart_bouts': cent}
        print(json.dumps(res, ensure_ascii=False))
        if a.sortie:
            json.dump(res, open(a.sortie, 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    principal()
