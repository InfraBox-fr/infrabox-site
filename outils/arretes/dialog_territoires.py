"""À qui rattacher un arrêté de DiaLog ?

  1. L'organisation qui l'a publié → une collectivité de notre liste, par son SIREN (les 9 premiers chiffres du SIRET) :
     commune, intercommunalité, département ; sinon son genre est lu dans son nom (DIR, préfecture, DDT, région).
  2. Les communes où il s'applique → par la GÉOMÉTRIE de ses emprises, posée sur les contours des communes (Etalab,
     simplifiés à 50 m) ; le code INSEE de DiaLog n'est pas employé (il en oublie). Une emprise compte pour une commune si elle
     y court sur 100 m au moins, ou pour 20 % au moins de sa longueur : le contour simplifié à 50 m ne suffit pas à décider
     pour une route qui longe la limite. Une commune qui publie elle-même garde toujours ses propres arrêtés.
"""
import os
import re
import sys

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
sys.path.insert(0, os.path.join(os.path.dirname(ICI), 'releves_nationaux'))

LONGUEUR_MIN_M = 100.0
PART_MIN = 0.20
MARGE_M = 300.0        # un tracé qui sort de la commune y est coupé 300 m après la limite
GENRES = ('commune', 'intercommunalité', 'département', 'DIR', 'préfecture', 'DDT', 'région', 'autre')


def siren(siret):
    return re.sub(r'\D', '', siret or '')[:9]


def communes_par_siren(fichier, telecharge=True):
    """{SIREN: code INSEE} de toutes les communes (API géographique de l'État, une requête, gardée dans `fichier`)."""
    import json
    if not os.path.exists(fichier):
        if not telecharge:
            raise SystemExit('table absente : ' + fichier)
        from dialog_lecture import telecharger
        os.makedirs(os.path.dirname(fichier) or '.', exist_ok=True)
        telecharger('https://geo.api.gouv.fr/communes?fields=code,nom,siren', fichier)
    with open(fichier, encoding='utf-8') as f:
        return {str(c['siren']): c['code'] for c in json.load(f) if c.get('siren')}


def genre(nom, siret, communes_siren, intercos):
    """(genre, code) d'une organisation ; code = INSEE d'une commune, SIREN d'une intercommunalité, n° d'un département."""
    s = siren(siret)
    if s in communes_siren:
        return 'commune', communes_siren[s]
    if s in intercos:
        return 'intercommunalité', s
    if re.search(r'interd[ée]partementale\s+des\s+routes', nom, re.I):
        return 'DIR', None
    if re.search(r'\bDDTM?\b|d[ée]partementale\s+des\s+territoires', nom, re.I):
        return 'DDT', None
    if re.search(r'pr[ée]fecture', nom, re.I):
        return 'préfecture', None
    if siret.startswith('22') and not siret.startswith('2297'):
        return 'département', siret[2:4]
    if siret.startswith('2297'):
        return 'département', siret[2:5]
    if re.search(r'\(r[ée]gion\)|conseil r[ée]gional', nom, re.I) or siret.startswith('23'):
        return 'région', None
    if siret.startswith('24'):
        return 'intercommunalité', s
    return 'autre', None


def nom_affiche(nom, siret, g, code, noms_communes, intercos):
    if g == 'commune':
        return noms_communes.get(code) or nom
    if g == 'intercommunalité' and code in intercos:
        return intercos[code]
    n = re.sub(r'<[^>]*>?', '', nom)       # une organisation de DiaLog portait une balise HTML dans son nom (25/12/2026)
    n = re.sub(r"[^\w\s().,'’&/-]", '', n)
    n = re.sub(r'\s*\((?:dir|département|region|région)\)\s*$', '', n, flags=re.I).strip()
    if g == 'autre' and siret.startswith('21'):
        return n + ' (ancienne commune)'
    if g == 'DDT' and not re.search(r'\(', n) and siret[:2] == '17':
        return '%s (%s)' % (n, siret[2:4])
    if g == 'DIR':
        n = re.sub(r'(?i)direction interd[ée]partementale des routes', 'Direction interdépartementale des routes', n)
        return n.replace('Mediterranee', 'Méditerranée')
    if g == 'département':
        return n if re.match(r'(?i)d[ée]partement', n) else 'Département : ' + n
    if g == 'région':
        return n if re.match(r'(?i)r[ée]gion', n) else 'Région : ' + n
    return n


class Communes:
    """Contours des communes et rattachement des emprises, par la longueur."""

    def __init__(self, travail):
        import numpy as np
        import shapely
        from communs import charger_contours
        self.sh, self.np = shapely, np
        self.codes, self.geoms, noms, self.source = charger_contours(travail)
        self.noms = dict(zip(self.codes, noms))
        self.rang = {c: i for i, c in enumerate(self.codes)}
        self.arbre = shapely.STRtree(self.geoms)
        self._larges = {}

    def _metres(self, g):
        """Longueur en mètres d'une ligne en degrés (échelle locale, suffisante pour un seuil)."""
        if g.is_empty:
            return 0.0
        y = self.np.radians((g.bounds[1] + g.bounds[3]) / 2)
        return self.sh.transform(g, lambda c: c * self.np.array([111320 * self.np.cos(y), 110540])).length

    def des_emprises(self, geos):
        """[géométrie GeoJSON] → [liste de codes INSEE] (vide si elle est hors de toute commune ou illisible)."""
        import json
        sh = self.sh
        g = []
        for x in geos:
            try:
                y = sh.from_geojson(json.dumps(x)) if x else None
                g.append(y if y is None or y.is_valid else sh.make_valid(y))
            except Exception:  # géométrie illisible : l'arrêté reste chez son auteur
                g.append(None)
        i_e, i_c = self.arbre.query(self.np.array(g, dtype=object), predicate='intersects')
        out = [[] for _ in g]
        par = {}
        for a, b in zip(i_e.tolist(), i_c.tolist()):
            par.setdefault(a, []).append(b)
        for a, cs in par.items():
            if len(cs) == 1:
                out[a] = [self.codes[cs[0]]]
                continue
            total = self._metres(g[a])
            if total < 1:                              # un point sur une limite
                out[a] = [self.codes[c] for c in cs]
                continue
            parts = [(self._metres(sh.intersection(g[a], self.geoms[c])), c) for c in cs]
            gardes = [c for lg, c in parts if lg >= LONGUEUR_MIN_M or lg >= PART_MIN * total]
            out[a] = [self.codes[c] for c in (gardes or [max(parts)[1]])]
        return out

    def couper(self, geo, insee):
        """Le tracé gardé dans la commune et 300 m autour ; (géométrie, a-t-il été coupé ?)."""
        import json
        sh = self.sh
        if insee not in self.rang or not geo:
            return geo, False
        if insee not in self._larges:
            c = self.geoms[self.rang[insee]]
            self._larges[insee] = sh.buffer(sh.simplify(c, 0.0005), MARGE_M / 95000)
            sh.prepare(self._larges[insee])
        large = self._larges[insee]
        g = sh.from_geojson(json.dumps(geo))
        if sh.covers(large, g):
            return geo, False
        x = sh.intersection(g if g.is_valid else sh.make_valid(g), large)
        if x.is_empty:
            return geo, False
        return json.loads(sh.to_geojson(sh.line_merge(x) if x.geom_type == 'MultiLineString' else x)), True
