"""Vue « par réseau » du module arretes : un fichier par organisation de DiaLog (DIR, département, DDT, préfecture).

Pour chaque organisation retenue, écrit `site/modules/arretes/donnees/reseau-<siret>.json` au format
`infrabox-arretes/1` (le même que les communes, avec `reseau` à la place de `commune`) et sa ligne dans la liste
`reseaux` de `donnees/index.json`. La page y applique les mêmes états et les mêmes règles R1 à R14.

Choix (BILAN-REALISATION.md) :
  - SÉLECTION par le SIRET de l'organisation qui a publié dans DiaLog (pas par la géométrie) : DIR (« Direction
    Interdepartementale Des Routes »), départements (SIRET 22…), préfectures et DDT (« (préfecture) », « territoires »,
    « DDT ») ; au moins `--min` arrêtés, sauf les DIR, toujours gardées ;
  - une « voie » du module = un TRONÇON de réseau : les emprises d'une même route dont les intervalles de PR se
    recouvrent (ou, sans PR lisible, dont les tracés se touchent à 15 m près) sont réunies ; deux arrêtés ne sont donc
    comparés (R3 à R6, R9, R14) que s'ils visent des portions qui se recouvrent, jamais deux chantiers à 20 km l'un de
    l'autre sur la même départementale ;
  - le tronçon exact de chaque arrêté (« du PR 27+089 au PR 27+1101 ») est publié dans `troncons` : les règles des
    paires exigent les mêmes tronçons pour parler de doublon ;
  - classement et part en agglomération ne sont PAS renseignés : R10 et R11 restent muettes (leur message cite la BD
    TOPO, qui n'a pas été interrogée ici) ;
  - le titre de DiaLog n'est jamais publié (il peut nommer un demandeur) ; le n° en est tiré comme pour les communes
    (`outils/arretes/releve.py`, depuis_dialog, importé tel quel).

Source : DiaLog (DGITM), Licence Ouverte 2.0, export CSV public par catégorie (l'export « status=all » sans catégorie
est vide depuis le 15/12/2026). « Donnée structurée (DiaLog) ; seul l'arrêté fait foi. »

Usage : releve_reseaux_dialog.py --site ~/Developer/infrabox-site-reseaux [--min 10] [--siret …] [--exclure SIRET] [--brut DOSSIER des exports DiaLog]
"""
import argparse
import collections
import csv
import datetime
import json
import math
import os
import re
import sys
import time

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
from poli import obtenir  # noqa: E402
import pr as P  # noqa: E402
import decoupe_reseau  # noqa: E402 : au-delà de 300 ko, tête + paquets de tracés + échus (décision du 18/12/2026)

DIALOG = 'https://dialog.beta.gouv.fr/api/regulations/csv?status=all&category='
CATEGORIES = ('temporaryRegulation', 'permanentRegulation')
AUJOURDHUI = datetime.date.today().isoformat()
SOURCE_DIALOG = {'nom': 'DiaLog — base nationale de la réglementation de circulation (DGITM)', 'url': 'https://dialog.beta.gouv.fr/',
                 'licence': 'Licence Ouverte 2.0',
                 'mention': "Donnée structurée (DiaLog, DGITM, Licence Ouverte 2.0) ; seul l'arrêté fait foi. Les restrictions de DiaLog n'ont pas de valeur juridique."}


# ----------------------------------------------------------------------------------------------- organisations
def genre(nom, siret):
    if re.search(r'interd[ée]partementale\s+des\s+routes', nom, re.I):
        return 'DIR'
    if re.search(r'\bDDT\b|territoires', nom, re.I):
        return 'DDT'
    if re.search(r'pr[ée]fecture', nom, re.I):
        return 'préfecture'
    if siret.startswith('22'):
        return 'département'
    return None


def nom_affiche(nom, g):
    n = re.sub(r'\s*\((?:dir|département)\)\s*$', '', nom, flags=re.I).strip()
    if g == 'DIR':
        n = re.sub(r'(?i)direction interdepartementale des routes', 'Direction interdépartementale des routes', n)
        n = n.replace('Mediterranee', 'Méditerranée')
        return n
    if g == 'département':
        return n if re.match(r'(?i)d[ée]partement', n) else 'Département : ' + n
    return n


# ----------------------------------------------------------------------------------------------- géométrie
def _m(a, b):
    lat = math.radians((a[1] + b[1]) / 2)
    return math.hypot(math.radians(b[0] - a[0]) * math.cos(lat) * 6371000, math.radians(b[1] - a[1]) * 6371000)


def _dp(c, tol):
    """Douglas-Peucker, tolérance en mètres (approximation locale). La distance se prend au SEGMENT, pas à la droite : sinon une
    voie en boucle (bouts confondus) ou en aller-retour perd tout ce qui dépasse (défaut trouvé le 25/12/2026, jusqu'à 494 m)."""
    if len(c) < 3:
        return c
    lat = math.radians(c[0][1]); kx = math.cos(lat) * 111320; ky = 110540
    pts = [(x * kx, y * ky) for x, y in c]
    garde = [False] * len(c); garde[0] = garde[-1] = True
    pile = [(0, len(c) - 1)]
    while pile:
        i, j = pile.pop()
        (x1, y1), (x2, y2) = pts[i], pts[j]
        dx, dy = x2 - x1, y2 - y1; L2 = dx * dx + dy * dy
        k, dmax = None, tol
        for m in range(i + 1, j):
            u = max(0.0, min(1.0, ((pts[m][0] - x1) * dx + (pts[m][1] - y1) * dy) / L2)) if L2 else 0.0
            d = math.hypot(pts[m][0] - x1 - u * dx, pts[m][1] - y1 - u * dy)
            if d > dmax:
                k, dmax = m, d
        if k is not None:
            garde[k] = True
            pile += [(i, k), (k, j)]
    return [p for p, g in zip(c, garde) if g]


def lignes_de(g):
    t = (g or {}).get('type')
    if t == 'LineString':
        return [g['coordinates']], []
    if t == 'MultiLineString':
        return list(g['coordinates']), []
    if t == 'Point':
        return [], [g['coordinates']]
    if t == 'MultiPoint':
        return [], list(g['coordinates'])
    if t == 'Polygon':
        return list(g['coordinates']), []
    if t == 'MultiPolygon':
        return [r for p in g['coordinates'] for r in p], []
    if t == 'GeometryCollection':
        L, Pt = [], []
        for x in g.get('geometries') or []:
            a, b = lignes_de(x); L += a; Pt += b
        return L, Pt
    return [], []


def fusionner(lignes):
    """Enchaîne les lignes qui se suivent (bout commun, sommet de degré 2) : un tracé fait de milliers de segments de
    deux points (parcours d'épreuve à Paris) devient quelques polylignes, que la simplification peut alors alléger."""
    cle = lambda p: (round(p[0], 6), round(p[1], 6))
    bouts = collections.defaultdict(list)
    for i, l in enumerate(lignes):
        bouts[cle(l[0])].append(i)
        bouts[cle(l[-1])].append(i)
    pris, out = [False] * len(lignes), []

    def prolonger(chaine):
        while True:
            k = cle(chaine[-1])
            libres = [j for j in bouts[k] if not pris[j]]
            if len(bouts[k]) != 2 or len(libres) != 1:
                return chaine
            j = libres[0]
            pris[j] = True
            lj = lignes[j] if cle(lignes[j][0]) == k else lignes[j][::-1]
            chaine = chaine + lj[1:]

    for i, l in enumerate(lignes):
        if pris[i]:
            continue
        pris[i] = True
        out.append(prolonger(prolonger(list(l))[::-1]))
    return out


def geometrie_voie(geoms, tol=3.0, tol_max=25.0):
    """Réunion des emprises d'un tronçon, simplifiée à `tol` mètres ; un tracé très long (parcours d'une épreuve
    sportive à Paris : plus de 3 000 sommets) est simplifié davantage (10 puis 25 m) pour que le fichier reste léger."""
    L, Pt, vus = [], [], set()
    for g in geoms:
        a, b = lignes_de(g)
        if len(a) > 50:
            a = fusionner([[c[:2] for c in l] for l in a if l])
        for l in a:
            l2 = [[round(x, 5), round(y, 5)] for x, y in _dp([c[:2] for c in l], tol)]
            k = json.dumps(l2)
            if len(l2) >= 2 and k not in vus:
                vus.add(k); L.append(l2)
        for p in b:
            p2 = [round(p[0], 5), round(p[1], 5)]
            if json.dumps(p2) not in vus:
                vus.add(json.dumps(p2)); Pt.append(p2)
    if tol < tol_max and sum(len(l) for l in L) > 3000:
        return geometrie_voie(geoms, min(tol_max, 10.0 if tol < 10 else 25.0), tol_max)
    if L and all(p == l[0] for l in L for p in l):     # moins d'un mètre : une ligne de longueur nulle ne se voit pas, un point si
        Pt, L = Pt + [l[0] for l in L if l[0] not in Pt], []
    if L and not Pt:
        return {'type': 'MultiLineString', 'coordinates': L} if len(L) > 1 else {'type': 'LineString', 'coordinates': L[0]}
    if Pt and not L:
        return {'type': 'Point', 'coordinates': Pt[0]} if len(Pt) == 1 else {
            'type': 'GeometryCollection', 'geometries': [{'type': 'Point', 'coordinates': p} for p in Pt]}
    if not L and not Pt:
        return None
    return {'type': 'GeometryCollection', 'geometries': [{'type': 'MultiLineString', 'coordinates': L}] + [{'type': 'Point', 'coordinates': p} for p in Pt]}


def echantillon(g, pas=25.0):
    """Points tous les `pas` mètres le long des lignes (et les points isolés)."""
    L, Pt = lignes_de(g)
    out = list(Pt)
    for l in L:
        for a, b in zip(l, l[1:]):
            n = max(1, int(_m(a, b) // pas))
            out += [[a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n] for i in range(n)]
        if l:
            out.append(l[-1])
    return out


def se_touchent(e1, e2, seuil=15.0):
    b1, b2 = e1['_bbox'], e2['_bbox']
    marge = 0.0003
    if b1[0] > b2[2] + marge or b2[0] > b1[2] + marge or b1[1] > b2[3] + marge or b2[1] > b1[3] + marge:
        return False
    grille = collections.defaultdict(list)
    for p in e1['_pts']:
        grille[(int(p[0] / 0.0002), int(p[1] / 0.0002))].append(p)
    for q in e2['_pts']:
        gx, gy = int(q[0] / 0.0002), int(q[1] / 0.0002)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for p in grille.get((gx + dx, gy + dy), ()):
                    if _m(p, q) <= seuil:
                        return True
    return False


# ----------------------------------------------------------------------------------------------- tronçons
def pr_txt(p):
    return '%d+%03d' % tuple(p)


def lire_emprise(r, geo):
    lib = ' '.join((r.get('emprise_libelle') or '').split())
    a = P.analyser(lib)
    e = {'lib': lib, 'geo': geo, 'route': None, 'iv': None, 'cote': None}
    if a and not re.search(r'\bD[ée]but\s*\+', lib):
        e['route'] = a['route']
        x1, x2 = a['debut'][0] * 1000 + a['debut'][1], a['fin'][0] * 1000 + a['fin'][1]
        if a['fin'][0] < 900:  # « PR 999+0 » : borne de fin de route, pas un PR
            e['iv'] = (min(x1, x2), max(x1, x2))
            e['troncon'] = 'du PR %s au PR %s%s' % (pr_txt(a['debut']), pr_txt(a['fin']), ' (côté %s)' % a['cote'] if a['cote'] in ('D', 'G') else '')
            e['pr_min'] = a['debut'] if x1 <= x2 else a['fin']
            e['pr_max'] = a['fin'] if x1 <= x2 else a['debut']
    if not e['route']:
        # nom de voie : avant « : » (Sarthe), sans la commune entre parenthèses ni « situés … agglomération »
        n = re.split(r'\s:\s', lib)[0]
        n = re.sub(r'\s*\([^)]*\)', '', n)
        n = re.sub(r'\s+situ[ée]s?\s.*$', '', n, flags=re.I).strip(' ,;')
        e['nom'] = n[:90] or 'emprise sans nom'
    pts = echantillon(geo) if geo else []
    e['_pts'] = pts
    e['_bbox'] = (min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)) if pts else (0, 0, -1, -1)
    return e


def regrouper(emprises):
    """Union des emprises qui visent la même portion : même route et intervalles de PR qui se recouvrent, ou même nom
    et tracés qui se touchent. Rend {indice: groupe}."""
    parent = list(range(len(emprises)))

    def racine(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]; i = parent[i]
        return i

    par_groupe = collections.defaultdict(list)
    for i, e in enumerate(emprises):
        par_groupe[e['route'] or 'nom:' + e['nom'].lower()].append(i)
    for idx in par_groupe.values():
        for a in range(len(idx)):
            for b in range(a + 1, len(idx)):
                i, j = idx[a], idx[b]
                if racine(i) == racine(j):
                    continue
                ei, ej = emprises[i], emprises[j]
                if ei['iv'] and ej['iv']:
                    (a1, b1), (a2, b2) = ei['iv'], ej['iv']
                    lie = max(a1, a2) < min(b1, b2) or (a1 == b1 and a2 <= a1 <= b2) or (a2 == b2 and a1 <= a2 <= b1)
                else:
                    lie = se_touchent(ei, ej)
                if lie:
                    parent[racine(i)] = racine(j)
    return [racine(i) for i in range(len(emprises))]


# ----------------------------------------------------------------------------------------------- programme
def charger_csv(dossier):
    os.makedirs(dossier, exist_ok=True)
    fichiers = []
    for cat in CATEGORIES:
        f = os.path.join(dossier, 'dialog_%s_%s.csv' % (cat, AUJOURDHUI))
        if not os.path.exists(f):
            octets = obtenir(DIALOG + cat)[0]
            if len(octets) < 1000:
                raise SystemExit('export DiaLog vide pour %s (%d octets) : rien n’est écrit' % (cat, len(octets)))
            open(f + '.tmp', 'wb').write(octets); os.replace(f + '.tmp', f)
        fichiers.append(f)
    return fichiers


def principal():
    ap = argparse.ArgumentParser(description='Fichiers « réseau » du module arretes, depuis DiaLog')
    ap.add_argument('--site', required=True, help='racine du dépôt du site')
    ap.add_argument('--min', type=int, default=10, help="nombre d'arrêtés au moins (les DIR sont toujours gardées)")
    ap.add_argument('--siret', action='append', help='seulement ces organisations')
    ap.add_argument('--exclure', action='append', default=[], help="organisations écartées (SIRET) ; leur fichier est retiré")
    ap.add_argument('--brut', default=os.path.join(ICI, 'travail', 'reseaux', 'dialog'), help='exports DiaLog du jour (ignoré par git)')
    a = ap.parse_args()
    t0 = time.time()
    site = os.path.abspath(os.path.expanduser(a.site))
    sys.path.insert(0, os.path.join(site, 'outils', 'arretes'))
    import personnes  # noqa: E402 : la garde du module, même motif que la page
    from releve import depuis_dialog  # noqa: E402 : même lecture d'un arrêté DiaLog que pour les communes
    from extraction import cle as cle_voie  # noqa: E402
    donnees = os.path.join(site, 'site', 'modules', 'arretes', 'donnees')

    csv.field_size_limit(10 ** 9)
    fichiers = charger_csv(os.path.abspath(a.brut))
    collecte = AUJOURDHUI
    par_org = collections.defaultdict(lambda: collections.defaultdict(list))
    noms = {}
    for f in fichiers:
        for r in csv.DictReader(open(f, encoding='utf-8-sig'), delimiter=';'):
            if r.get('arrete_statut') != 'Publié':
                continue
            s = r['organisation_siret']
            g = genre(r['organisation'], s)
            if not g or (a.siret and s not in a.siret):
                continue
            noms[s] = (r['organisation'], g)
            try:
                r['_geo'] = json.loads(r['geometrie']) if r.get('geometrie') else None
            except ValueError:
                r['_geo'] = None
            par_org[s][r['arrete_uuid']].append(r)

    fi = os.path.join(donnees, 'index.json')
    index = json.load(open(fi))
    index.setdefault('reseaux', [])
    resume = []
    for siret, groupes in sorted(par_org.items(), key=lambda x: -len(x[1])):
        nom_org, g = noms[siret]
        if siret in a.exclure:
            index['reseaux'] = [x for x in index['reseaux'] if x['siret'] != siret]
            if os.path.exists(os.path.join(donnees, 'reseau-%s.json' % siret)):
                os.remove(os.path.join(donnees, 'reseau-%s.json' % siret))
            dossier = os.path.join(donnees, 'reseau-%s' % siret)
            if os.path.isdir(dossier):
                for x in os.listdir(dossier):
                    os.remove(os.path.join(dossier, x))
                os.rmdir(dossier)
            print('%-60s écartée (--exclure)' % nom_org)
            continue
        if g != 'DIR' and len(groupes) < a.min:
            continue
        # 1. emprises → tronçons
        emprises, de_arrete = [], []
        for uuid, lignes in groupes.items():
            vus = set()
            for L in lignes:
                k = (L.get('emprise_libelle'), L.get('geometrie'))
                if k in vus:
                    continue
                vus.add(k)
                emprises.append(lire_emprise(L, L['_geo']))
                de_arrete.append(uuid)
        racines = regrouper(emprises)
        membres = collections.defaultdict(list)
        for i, rc in enumerate(racines):
            membres[rc].append(i)
        voies, cle_de, exemptes = {}, {}, set()
        for rc, idx in sorted(membres.items(), key=lambda x: min(x[1])):
            es = [emprises[i] for i in idx]
            if es[0]['route'] and all(e.get('iv') for e in es):
                lo = min((e['pr_min'] for e in es), key=lambda p: p[0] * 1000 + p[1])
                hi = max((e['pr_max'] for e in es), key=lambda p: p[0] * 1000 + p[1])
                nom = '%s, PR %s à %s' % (es[0]['route'], pr_txt(lo), pr_txt(hi)) if lo != hi else '%s, PR %s' % (es[0]['route'], pr_txt(lo))
            elif es[0]['route']:
                nom = es[0]['route']
            else:
                nom = es[0]['nom']
            base = cle_voie(nom) or 'emprise'
            k, n = base, 1
            while k in voies:
                n += 1
                k = '%s %d' % (base, n)
            voies[k] = {'nom': nom if n == 1 else '%s (tronçon %d)' % (nom, n), 'rattachement': 'DiaLog',
                        'geom': geometrie_voie([e['geo'] for e in es if e['geo']])}
            exemptes.add(voies[k]['nom'])
            for i in idx:
                cle_de[i] = k
        # 2. arrêtés
        publies, ids = [], set()
        par_uuid = collections.defaultdict(list)
        for i, uuid in enumerate(de_arrete):
            par_uuid[uuid].append(i)
        for uuid, lignes in groupes.items():
            r = depuis_dialog(uuid, lignes, None)
            if r['numero'].startswith('DiaLog-'):
                # sans n° lisible, depuis_dialog prend les 8 premiers signes de l'uuid : ceux d'un UUID v7 sont l'heure de
                # saisie, communs à tout un lot (Sarthe : 88 arrêtés « DiaLog-01a24180 »), et la page les tiendrait pour
                # un même acte publié deux fois. La fin de l'uuid (aléatoire) les distingue.
                r['numero'] = 'DiaLog-' + uuid.replace('-', '')[-10:]
            ident = 'dialog-' + r['id_doc']
            if ident in ids:
                continue
            ids.add(ident)
            refs, troncons = [], []
            for i in par_uuid[uuid]:
                if not any(x['cle'] == cle_de[i] for x in refs):
                    refs.append({'cle': cle_de[i], 'fiabilite': 'donnée structurée'})
                t = emprises[i].get('troncon')
                if t and t not in troncons:
                    troncons.append(t)
            if len(troncons) > 20:  # acte à très nombreuses sections (Aveyron : 1 033) : pas de liste
                troncons = []
            exemptes.update(troncons)
            o = {'id': ident, 'numero': r['numero'], 'date': r.get('date'), 'date_publication': None, 'type': r['type'],
                 'mesures': r['mesures'], 'valeurs': r['valeurs'], 'debut': r['debut'], 'fin': r['fin'], 'voies': refs,
                 'troncons': troncons, 'portee': 'voie', 'abroge': [], 'voirie': True, 'lien': r['lien'],
                 'lien_page': r['lien_page'], 'source': 'dialog', 'lecture': 'DiaLog', 'fiabilite': r['fiabilite'],
                 'pages': {}, 'extraits': {}, 'organisation': nom_org}
            if o['lien'] and not o['lien'].startswith('https://'):
                o['lien'] = None
            publies.append(o)
        publies.sort(key=lambda o: (o['debut'] or '', o['id']), reverse=True)
        retraits = []
        doc = personnes.nettoyer({
            'format': 'infrabox-arretes/1',
            'reseau': {'siret': siret, 'nom': nom_affiche(nom_org, g), 'genre': g, 'organisation_dialog': nom_org},
            'releve': {'date': AUJOURDHUI, 'perimetre': "Arrêtés publiés dans DiaLog par l'organisation (tous statuts, toutes emprises)",
                       'lecteurs': ['dialog'], 'ocr': None, 'sources': [dict(SOURCE_DIALOG, collecte=collecte)],
                       'stats': {'documents': len(publies), 'DiaLog': len(publies), 'emprises': len(emprises), 'troncons': len(voies)},
                       'duree_s': None, 'requetes': None},
            'voies': voies, 'arretes': publies}, exemptes=frozenset(exemptes), retraits=retraits)
        retirees = {k for k, v in doc['voies'].items() if not v.get('nom')}
        for k in retirees:
            del doc['voies'][k]
        for o in doc['arretes']:
            o['voies'] = [v for v in o['voies'] if v.get('cle') not in retirees]
        doc['releve']['retraits_donnees_personnelles'] = len(retraits)
        doc['releve']['duree_s'] = round(time.time() - t0)
        fichier = 'reseau-%s.json' % siret
        tete_ko, total_ko, _ = decoupe_reseau.ecrire(doc, donnees, siret)
        ligne = {'siret': siret, 'nom': doc['reseau']['nom'], 'genre': g, 'fichier': fichier, 'releve': AUJOURDHUI,
                 'perimetre': doc['releve']['perimetre'], 'arretes': len(doc['arretes']), 'lecteurs': ['dialog'],
                 'troncons': len(doc['voies']), 'taille_ko': tete_ko, 'taille_totale_ko': total_ko}
        ancien = next((x for x in index['reseaux'] if x['siret'] == siret), {})
        for k in ('restrictions', 'restrictions_n', 'restrictions_releve'):  # couche du planning (archiver_planning.py), gardée
            if k in ancien:
                ligne[k] = ancien[k]
        index['reseaux'] = [x for x in index['reseaux'] if x['siret'] != siret] + [ligne]
        resume.append((ligne['nom'], g, ligne['arretes'], len(emprises), len(doc['voies']), ligne['taille_ko'], len(retraits)))
        print('%-60s %-12s %5d arrêtés %5d emprises %5d tronçons %6d ko (tête) retraits %d' % resume[-1], flush=True)
    ordre = {'DIR': 0, 'département': 1, 'préfecture': 2, 'DDT': 3}
    index['reseaux'].sort(key=lambda x: (ordre.get(x['genre'], 9), x['nom']))
    json.dump(index, open(fi, 'w'), ensure_ascii=False, indent=1)
    print('durée %.0f s' % (time.time() - t0))


if __name__ == '__main__':
    principal()
