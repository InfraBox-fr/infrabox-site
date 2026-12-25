"""Relevé de TOUT ce que DiaLog publie, pour la page « Arrêtés de voirie sur une carte » : une seule commande.

    ~/Developer/infrabox-releves/venv/bin/python outils/arretes/releve_dialog.py --site . --travail DOSSIER

Trois requêtes à DiaLog (deux exports CSV, un export DATEX II ; si DATEX n'arrive pas en entier, l'export JSON page par page)
et une à l'API géographique de l'État, puis :
  site/modules/arretes/donnees/dialog/index.json            toutes les organisations et toutes les communes, avec leurs nombres
  site/modules/arretes/donnees/dialog/commune-<INSEE>.json   tous les arrêtés dont une emprise touche la commune, quel que soit
                                                             leur auteur (commune, métropole, département, préfecture…)
  site/modules/arretes/donnees/dialog/reseau-<SIRET>.json    les arrêtés d'une organisation qui n'est pas une commune
  … et, à côté des plus gros, un dossier de même nom : tracés exacts par zone, arrêtés échus (decoupe_reseau.py).
Ces fichiers ne vont PAS dans Git (plus de 8 Mo) : `--archive FICHIER.tar.gz` les emballe et écrit l'empreinte à reporter dans
outils/build/arretes-dialog.source ; la construction du site les remet en place (recuperer_arretes_dialog.sh).

Ce qui est publié d'un arrêté : son n° (s'il a l'air d'un n°), son type, ses dates, ses mesures (listes fermées), ses voies, sa
portion si elle est bornée par des PR ou des noms de voie, l'emprise tracée par DiaLog, l'organisation, le lien vers l'acte si
DiaLog le donne. Jamais : le titre, l'objet, un texte libre, un n° de maison (dialog_noms.py, personnes.py).

Format des fichiers : `infrabox-arretes/1` allégé (`releve.allege`), que la page remet en forme (js/dialog.mjs, completer) :
  arrêté  u uuid dans DiaLog · n n° (absent : pas de n° lisible) · t type (p permanent, t temporaire) · d début · f fin · m mesures
          (une lettre chacune, CODES) · x valeurs · l lien vers l'acte · q portée (e emplacement, p portion ; absente : voie) ·
          r portions · h 1 si l'arrêté continue hors de la commune · o rang de l'organisation · v rangs des voies ·
          z détail par mesure, s'il dit plus que m et x : [{m, k km/h, x véhicules visés, s sauf, p périodes, v rangs dans v}]
  voie    nom · geom {L lignes, P points} encodés (« polyline », 5 décimales) · g groupe des tracés d'une même voie qui se touchent
Contours des communes : --contours, dossier de outils/releves_nationaux/contours.py. Python avec shapely et numpy.
"""
import argparse
import collections
import datetime
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tarfile
import time
import urllib.parse

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import decoupe_reseau as D  # noqa: E402
import dialog_lecture as L  # noqa: E402
import dialog_noms as N  # noqa: E402
import dialog_territoires as T  # noqa: E402
import personnes  # noqa: E402
from releve_reseaux_dialog import SOURCE_DIALOG, echantillon, geometrie_voie, regrouper  # noqa: E402

FORMAT = 'infrabox-arretes/1'
FORMAT_INDEX = 'infrabox-dialog-index/1'
SEUIL_COMMUNE_KO = 40          # au-delà, les échus sont à part, chargés sur demande
SEUIL_RESEAU_KO = 100
TETE_KO = 300                  # au-delà, la tête n'a que des aperçus ; les tracés exacts viennent par zone
POINTS_REUNIS = 8000           # au-delà, les tracés sans nom d'un arrêté échu sont réunis
REUNIS = set()                 # arrêtés concernés, dits en fin de relevé
ECHUS_KO = 500                 # au-delà, plusieurs fichiers d'échus
PAQUET_KO = 400                # taille d'un paquet avant encodage (environ 100 ko écrits)
MESURE = {'interdite': 'circulation interdite / fermeture', 'vitesse': 'limitation de vitesse', 'stationnement': 'interdiction de stationner',
          'alternee': 'circulation alternée', 'depasser': 'interdiction de dépasser', 'sens': 'sens unique / sens interdit'}
GABARIT = 'gabarit (hauteur, largeur, longueur)'
TONNAGE = 'poids lourds / tonnage'
_ESSAI = re.compile(r"^\s*(?:tests?|essais?)\b(?!\s+(?:de|d['’]|sur|en)\b)|ne pas tenir compte", re.I)


def fr(x):
    return ('%g' % x).replace('.', ',')


# ------------------------------------------------------------------------------------------------- véhicules
def vehicules(texte):
    """« 3.5 tonnes, 9 mètres de long, véhicules de livraison » → (maxima, textes) ; maxima = {'tonnage_t': [3.5], …}."""
    maxi, libres = {}, []
    for x in re.split(r'\s*,\s*', texte or ''):
        m = re.fullmatch(r'(\d+(?:[.,]\d+)?)\s*(tonnes?|m[èe]tres? de (long|haut|large)\w*)', x.strip(), re.I)
        if m:
            k = 'tonnage_t' if m.group(2).lower().startswith('tonne') else {'long': 'longueur_m', 'haut': 'hauteur_m', 'large': 'largeur_m'}[m.group(3).lower()]
            maxi.setdefault(k, [])
            v = float(m.group(1).replace(',', '.'))
            if v not in maxi[k]:
                maxi[k].append(v)
        elif x.strip():
            libres.append(x.strip())
    return maxi, libres


_RESTREINTS = [(r'mati[èe]res? dangereuses|explosi|inflammab', 'transport de matières dangereuses'), (r'v[ée]hicules? l[ée]gers', 'véhicules légers'), (r'poids lourds?', 'poids lourds'),
               (r'remorque|caravane', 'remorques et caravanes'), (r'camping', 'camping-cars'), (r'livraison', 'véhicules de livraison'), (r'autocar|\bbus\b|\bcars?\b', 'bus et cars'),
               (r'pi[ée]ton', 'piétons'), (r'motoris|moteur|quad|moto|cyclomoteur', 'véhicules à moteur'), (r'cycle|v[ée]lo|trottinette', 'cycles')]


def vises(maxi, libres):
    """Les véhicules visés, en clair et sans texte libre."""
    b = ['de plus de %s t' % ' et '.join(fr(v) for v in maxi['tonnage_t'])] if maxi.get('tonnage_t') else []
    b += ['de plus de %s m de %s' % (' et '.join(fr(v) for v in maxi[k]), q) for k, q in (('hauteur_m', 'haut'), ('largeur_m', 'large'), ('longueur_m', 'long')) if maxi.get(k)]
    out = ['véhicules ' + ' ou '.join(b)] if b else []
    for x in libres:
        t = [f for m, f in _RESTREINTS if re.search(m, x, re.I)]
        out += t[:1] or ['certains véhicules (voir l’arrêté)']
    return list(dict.fromkeys(out))


# ------------------------------------------------------------------------------------------------- un arrêté
_LIEN_OPAQUE = re.compile(r'^https://dl\.sogelink\.fr/\?[A-Za-z0-9]{4,20}$')
_MOTS_LIEN = {'arrete', 'arretes', 'arret', 'municipal', 'permanent', 'temporaire', 'signe', 'tampon', 'scan', 'circulation', 'circulations', 'stationnement', 'vitesse', 'tonnage', 'limitation',
              'interdiction', 'acte', 'reglementation', 'reglementant', 'portant', 'rue', 'route', 'avenue', 'place', 'chemin', 'impasse', 'zone', 'agglomeration', 'document', 'poids', 'lourds', 'prefectoral'}


def lien_acte(url):
    """Le lien vers l'acte donné par DiaLog, si son adresse ne dit rien d'une personne : adresse opaque de Sogelink, ou nom
    de fichier fait de chiffres et de mots ordinaires. Sinon None : la page de l'arrêté dans DiaLog y mène."""
    u = (url or '').strip()
    if _LIEN_OPAQUE.match(u):
        return u
    p = urllib.parse.urlparse(u)
    if p.scheme != 'https' or p.query or p.username or not p.netloc:
        return None
    chemin = N.sans_accents(urllib.parse.unquote(p.path if 'outscale' not in p.netloc else os.path.basename(p.path)))
    if re.search(r"[\s<>\"'\\]", u):
        u = urllib.parse.quote(u, safe=':/%?=&-_.~')
    mots = [m.lower() for m in re.findall(r'[A-Za-z]{4,}', re.sub(r'\.(pdf|docx?|jpe?g|png)$', '', chemin, flags=re.I))]
    if personnes.contient_personne(urllib.parse.unquote(p.path)) or any(m not in _MOTS_LIEN for m in mots):
        return None
    return u


def mesures_de(lignes, complement):
    """Les mesures d'un arrêté : [{'t', 'emprises': [lignes], 'v', 'p', 'maxi', 'vises', 'sauf', 'sens'}]. La vitesse et les
    périodes viennent de DATEX, reliées par le genre de mesure et les emprises (à défaut, si une seule mesure de ce genre)."""
    par = collections.OrderedDict()
    for r in lignes:
        par.setdefault(r['mesure_uuid'], []).append(r)
    libres = list((complement or {}).get('mesures') or [])
    out = []
    for ls in par.values():
        t = L.MESURES.get(ls[0]['type_restriction'], 'autre')
        e = {x['_e'] for x in ls if x['_e']}
        c = next((m for m in libres if m['t'] == t and m['e'] == e), None)
        if c is None:
            memes = [m for m in libres if m['t'] == t]
            c = memes[0] if len(memes) == 1 else None
        if c is not None:
            libres.remove(c)
        maxi, autres = vehicules(ls[0]['types_vehicules'])
        out.append({'t': t, 'lignes': ls, 'v': c['v'] if c else None, 'p': c['p'] if c else None, 'maxi': maxi, 'vises': vises(maxi, autres),
                    'sauf': N.exceptions(re.split(r'\s*,\s*', ls[0]['exceptions'] or ''))})
    return out


def periodes_utiles(ps, debut, fin):
    """Périodes sans ce que les dates de l'arrêté disent déjà ; [] si la mesure s'applique tout le temps."""
    out = []
    for p in ps or []:
        o = {k: v for k, v in p.items() if not (k == 'd' and v == debut) and not (k == 'f' and v == fin)}
        out.append(o)
    return [] if not out or any(not o for o in out) else out


def lire_arrete(uuid, lignes, complement, communes_noms, org):
    r0 = lignes[0]
    c = complement or {}
    titre = r0.get('arrete_titre') or ''    # jamais écrit ; sert au n° et à la vitesse des échus
    num = N.numero(c.get('n'), communes_noms)
    if not num and not c:
        t = re.sub(r'\s*\(URL : [^)]*\)\s*$', '', titre).strip()
        num = N.numero(t, communes_noms) if len(t) <= 40 else None
        if not num:
            m = re.search(r"n\s*[°º]\s*([A-Z0-9][\w/.-]{2,25})", t, re.I)
            num = N.numero(m.group(1), communes_noms) if m else None
    typ = {'Réglementation permanente': 'permanent', 'Réglementation temporaire': 'temporaire'}.get(r0['arrete_categorie'], 'inconnu')
    debut = c.get('debut') or r0['date_debut'] or None
    fin = (c.get('fin') if c else None) or r0['date_fin'] or None
    ms = mesures_de(lignes, complement)
    mesures, valeurs = [], {}

    def ajouter(k, v):
        valeurs.setdefault(k, [])
        if v not in valeurs[k]:
            valeurs[k].append(v)
    for m in ms:
        f = MESURE.get(m['t'], '(autre mesure)')
        if m['t'] == 'interdite':
            f = TONNAGE if m['maxi'].get('tonnage_t') else GABARIT if m['maxi'] else f
        if f not in mesures:
            mesures.append(f)
        for k, vs in m['maxi'].items():
            for v in vs:
                ajouter(k, v)
        if m['t'] == 'vitesse':
            if m['v'] is None and not c:
                lues = {int(v) for v in re.findall(r'\b(\d{2,3})\s*km\s*/?\s*h', titre, re.I)}
                m['v'] = float(lues.pop()) if len(lues) == 1 else None
            if m['v'] is not None:
                ajouter('vitesse_kmh', int(m['v']))
        if m['t'] == 'sens':
            valeurs['sens'] = ['unique']
    return {'uuid': uuid, 'numero': num or 'DiaLog-' + uuid.replace('-', '')[-10:], 'type': typ, 'debut': debut, 'fin': fin, 'mesures': mesures, 'valeurs': valeurs,
            'ms': ms, 'lien': lien_acte(r0['lien_pdf']), 'org': org, 'exact': bool(c)}


def est(a, jour):
    """L'état à la date du relevé, comme la page (js/regles.mjs) : 'v' en vigueur, 'a' à venir, 'e' échu, 'i' inconnu."""
    if a['type'] == 'temporaire' and not a['fin']:
        return 'i'
    if a['type'] == 'temporaire' and a['fin'] < jour:
        return 'e'
    if a['type'] == 'permanent' and a['fin'] and a['fin'] < jour:
        return 'e'
    if not a['debut']:
        return 'i'
    return 'a' if a['debut'] > jour else 'v'


# ------------------------------------------------------------------------------------------------- un document
CODES = {'interdite': 'i', 'vitesse': 'v', 'stationnement': 's', 'alternee': 'a', 'depasser': 'd', 'sens': 'u', 'autre': 'x'}
CODE_MESURE = {**{MESURE[k]: c for k, c in CODES.items() if k in MESURE}, TONNAGE: 't', GABARIT: 'g', '(autre mesure)': 'x'}


def encoder(points):
    """Tracé [[lon, lat], …] → texte court (algorithme « polyline », 5 décimales : 1 m) ; décodé par la page."""
    out, x0, y0 = [], 0, 0
    for p in points:
        x, y = round(p[0] * 1e5), round(p[1] * 1e5)
        for v in (y - y0, x - x0):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1f)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        x0, y0 = x, y
    return ''.join(out)


def encoder_geom(g):
    if not g:
        return None
    L_, P_ = [], []

    def lire(x):
        t = x['type']
        if t == 'LineString':
            L_.append(encoder(x['coordinates']))
        elif t == 'MultiLineString':
            L_.extend(encoder(c) for c in x['coordinates'])
        elif t == 'Point':
            P_.append(x['coordinates'])
        elif t == 'MultiPoint':
            P_.extend(x['coordinates'])
        elif t == 'GeometryCollection':
            for y in x['geometries']:
                lire(y)
    lire(g)
    return {**({'L': L_} if L_ else {}), **({'P': encoder(P_)} if P_ else {})} or None


def alleger(o):
    """Un arrêté, en clés courtes (voir l'en-tête du module)."""
    p = {'u': o['id'][7:]}
    if not o['numero'].startswith('DiaLog-'):
        p['n'] = o['numero']
    p['t'] = {'permanent': 'p', 'temporaire': 't'}.get(o['type'], '?')
    for k, c in (('debut', 'd'), ('fin', 'f'), ('valeurs', 'x'), ('lien', 'l'), ('troncons', 'r'), ('prolonge', 'h'), ('detail', 'z')):
        if o.get(k):
            p[c] = o[k]
    p['m'] = ''.join(CODE_MESURE.get(m, 'x') for m in o['mesures'])
    if o['portee'] != 'voie':
        p['q'] = o['portee'][0]
    p['o'] = o['org']
    p['v'] = [int(v['cle']) for v in o['voies']]
    return p


def alleger_document(d):
    """Tête, paquet de tracés ou échus : arrêtés en clés courtes, tracés encodés."""
    d = dict(d)
    if 'arretes' in d:
        d['arretes'] = [alleger(a) for a in d['arretes']]
        d['voies'] = {k: {**{c: x for c, x in v.items() if c != 'geom'}, **({'geom': encoder_geom(v['geom'])} if v.get('geom') else {})} for k, v in d['voies'].items()}
    else:
        d['voies'] = {k: encoder_geom(g) for k, g in d['voies'].items()}
    return d


def reunir_traces(publies, voies, jour):
    """Un arrêté ÉCHU fait de dizaines de tracés sans nom qui repassent sur les mêmes rues (courses des Jeux de 2024, 1 800 km
    de tracés) : un seul tracé, chaque rue une fois, à 5 m près. Les voies nommées restent telles quelles. Rend les arrêtés concernés."""
    usages = collections.Counter(v['cle'] for o in publies for v in o['voies'])
    faits = []
    for o in publies:
        ks = [v['cle'] for v in o['voies'] if voies[v['cle']]['nom'] == N.SANS_NOM and usages[v['cle']] == 1 and voies[v['cle']]['geom']]
        if len(ks) < 2 or est(o, jour) != 'e' or any('v' in d for d in o['detail']):
            continue
        import shapely
        gs = shapely.from_geojson([json.dumps(voies[k]['geom']) for k in ks])
        if shapely.get_num_coordinates(gs).sum() < POINTS_REUNIS:
            continue
        lignes = shapely.get_parts(shapely.get_parts(gs))
        lignes = lignes[shapely.get_type_id(lignes) == 1]
        g = shapely.simplify(shapely.line_merge(shapely.unary_union(shapely.set_precision(lignes, 1e-5))), 5e-5)
        voies[ks[0]] = {'nom': N.SANS_NOM, 'geom': json.loads(shapely.to_geojson(g))}
        for k in ks[1:]:
            del voies[k]
        o['voies'] = [v for v in o['voies'] if v['cle'] in voies]
        faits.append(o['id'])
    return faits


def document(entete, arretes, emprises, jour, orgs, garder=None, couper=None):
    """Un relevé : `arretes` (lire_arrete), leurs emprises (index dans `emprises`), l'en-tête (commune ou réseau).
    garder(i) : l'emprise i est-elle dans le document ? couper(i) → (géométrie, coupée ?)."""
    # 1. les emprises du document, une voie par tracé réel et par nom
    idx = [i for a in arretes for m in a['ms'] for i in m['i'] if garder is None or garder(i)]
    idx = list(dict.fromkeys(idx))
    par_trace = collections.OrderedDict()
    for i in idx:
        e = emprises[i]
        par_trace.setdefault((e['nom'], e['e'] or 'sans-%d' % i), []).append(i)
    voies, cle_de, coupee = collections.OrderedDict(), {}, {}
    reps = []
    for (nom, _), li in par_trace.items():
        k = str(len(voies))
        geo, c = (couper(li[0]) if couper else (emprises[li[0]]['geo'], False))
        voies[k] = {'nom': nom, 'geom': geometrie_voie([geo], tol_max=8.0) if geo else None}
        for i in li:
            cle_de[i], coupee[i] = k, c
        reps.append((k, li[0]))
    # 2. les tracés d'une même voie qui se recouvrent : même groupe, pour comparer les arrêtés entre eux
    groupes = collections.defaultdict(list)
    for (k, i), rc in zip(reps, regrouper([emprises[i] for _, i in reps])):
        groupes[rc].append(k)
    n = 0
    for l in groupes.values():
        if len(l) > 1:
            n += 1
            for k in l:
                voies[k]['g'] = n
    # 3. les arrêtés
    publies, exemptes = [], {v['nom'] for v in voies.values()}
    rang_org = {}
    for a in arretes:
        cles, troncons, portees, detail, prolonge = [], [], [], [], False
        for m in a['ms']:
            ici = [i for i in m['i'] if i in cle_de]
            if not ici and m['i'] and garder is not None:
                continue                       # cette mesure ne touche pas la commune
            for i in ici:
                if cle_de[i] not in cles:
                    cles.append(cle_de[i])
                if emprises[i]['portion'] and emprises[i]['portion'] not in troncons:
                    troncons.append(emprises[i]['portion'])
                portees.append(emprises[i]['portee'])
                prolonge = prolonge or coupee[i]
            if garder is not None and len(ici) < len(m['i']):
                prolonge = True
            d = {'m': CODES[m['t']]}
            if m['v'] is not None:
                d['k'] = int(m['v'])
            if m['vises']:
                d['x'] = m['vises']
            if m['sauf']:
                d['s'] = m['sauf']
            p = periodes_utiles(m['p'], a['debut'], a['fin'])
            if p:
                d['p'] = p[:12]
                if len(p) > 12:
                    d['pn'] = len(p)          # la fiche dit combien il y en a, et renvoie à l'arrêté
            d['_v'] = list(dict.fromkeys(cle_de[i] for i in ici))
            detail.append(d)
        # mesures identiques sur des voies différentes : réunies ; les voies ne sont dites que si elles diffèrent d'une mesure à l'autre
        uniques = collections.OrderedDict()
        for d in detail:
            v = d.pop('_v')
            u = uniques.setdefault(json.dumps(d, sort_keys=True, ensure_ascii=False), (d, []))
            u[1].extend(k for k in v if k not in u[1])
        detail = []
        for d, v in uniques.values():
            if set(v) != set(cles):
                d['v'] = sorted(cles.index(k) for k in v)
            detail.append(d)
        if all(set(d) <= {'m', 'k'} for d in detail) and len({d.get('k') for d in detail if d['m'] == 'v'}) < 2:
            detail = []                        # rien de plus que les mesures et les valeurs de l'arrêté
        if len(troncons) > 20:
            troncons = []
        portee = 'emplacement' if 'emplacement' in portees or (troncons == [] and 'portion' in portees) else 'portion' if 'portion' in portees else 'voie'
        exemptes.update(troncons)
        o = {'id': 'dialog-' + a['uuid'], 'numero': a['numero'], 'type': a['type'], 'debut': a['debut'], 'fin': a['fin'], 'mesures': a['mesures'], 'valeurs': a['valeurs'],
             'voies': [{'cle': k} for k in cles], 'troncons': troncons, 'portee': portee, 'lien': a['lien'], 'detail': detail, 'org': rang_org.setdefault(a['org'], len(rang_org)),
             'fiabilite': {'fin': {'niveau': 'donnée structurée'}, 'type': {'niveau': 'donnée structurée'}}}
        if prolonge:
            o['prolonge'] = 1
        publies.append(o)
    publies.sort(key=lambda o: (o['debut'] or '', o['id']), reverse=True)
    REUNIS.update(reunir_traces(publies, voies, jour))
    retraits = []
    doc = {'format': FORMAT, **entete,
           'releve': {'date': jour, 'allege': 1, 'lecteurs': ['dialog'], 'sources': [dict(SOURCE_DIALOG, collecte=jour)],
                      'stats': {'documents': len(publies), 'DiaLog': len(publies), 'emprises': len(idx), 'troncons': len(voies)}},
           'organisations': [{k: orgs[s][k] for k in ('siret', 'nom', 'genre')} for s in rang_org], 'voies': dict(voies), 'arretes': publies}
    doc = personnes.nettoyer(doc, exemptes=frozenset(exemptes | {o['nom'] for o in orgs.values()}), retraits=retraits)
    return doc, retraits


def partager_echus(tete, fichiers, poids):
    """Des échus trop lourds : plusieurs fichiers (`suite`), les plus récents d'abord, chacun avec ses voies."""
    e = fichiers['echus.json']
    if poids(e) <= ECHUS_KO * 1024:
        return

    def fichier(l):
        cles = {v['cle'] for a in l for v in a['voies']}
        return dict(e, arretes=l, voies={k: v for k, v in e['voies'].items() if k in cles})
    lots, somme = [[]], 0
    for a in sorted(e['arretes'], key=lambda a: (a['fin'] or '', a['id']), reverse=True):
        p = poids(fichier([a]))                # au poids, pas au nombre : un seul arrêté peut peser plus que tous les autres
        if lots[-1] and somme + p > ECHUS_KO * 1024:
            lots.append([])
            somme = 0
        lots[-1].append(a)
        somme += p
    suite = []
    for i, l in enumerate(lots):
        nom = 'echus-%d.json' % (i + 1) if i else 'echus.json'
        fichiers[nom] = fichier(l)
        if i:
            suite.append(nom)
    if suite:
        tete['releve']['decoupe']['echus']['suite'] = suite


def ecrire_document(doc, dossier, nom, commune):
    """Écrit `<nom>.json` et, si besoin, son dossier ; rend (ko de la tête, ko en tout, fichiers)."""
    def json_de(x):
        return json.dumps(x, ensure_ascii=False, separators=(',', ':'))
    entier = json_de(alleger_document(doc))
    fichiers, tete = {}, None
    if len(entier.encode()) > (SEUIL_COMMUNE_KO if commune else SEUIL_RESEAU_KO) * 1024:
        tete, fichiers = D.decouper(doc, nom, dossier='dialog/' + nom, apercus=False)
        if len(json_de(alleger_document(tete)).encode()) > TETE_KO * 1024:
            tete, fichiers = D.decouper(doc, nom, dossier='dialog/' + nom, apercus=True, paquet_ko=PAQUET_KO)
    if 'echus.json' in fichiers:
        partager_echus(tete, fichiers, lambda x: len(json_de(alleger_document(x)).encode()))
    texte = json_de(alleger_document(tete)) if tete else entier
    with open(os.path.join(dossier, nom + '.json'), 'w', encoding='utf-8') as f:
        f.write(texte)
    total = len(texte.encode())
    if fichiers:
        os.makedirs(os.path.join(dossier, nom), exist_ok=True)
        for k, v in fichiers.items():
            t = json_de(alleger_document(v))
            total += len(t.encode())
            with open(os.path.join(dossier, nom, k), 'w', encoding='utf-8') as f:
                f.write(t)
    return round(len(texte.encode()) / 1024, 1), round(total / 1024, 1), 1 + len(fichiers)


def archiver(dossier, fichier):
    """Archive reproductible (mêmes données, même empreinte) ; rend son sha256."""
    noms = sorted(os.path.relpath(os.path.join(b, f), dossier) for b, _, fs in os.walk(dossier) for f in fs if f.endswith('.json'))
    os.makedirs(os.path.dirname(os.path.abspath(fichier)), exist_ok=True)
    with open(fichier + '.tmp', 'wb') as brut, gzip.GzipFile(filename='', mode='wb', fileobj=brut, mtime=0, compresslevel=9) as z, tarfile.open(fileobj=z, mode='w', format=tarfile.PAX_FORMAT) as t:
        for n in noms:
            with open(os.path.join(dossier, n), 'rb') as f:
                b = f.read()
            i = tarfile.TarInfo(n)
            i.size, i.mtime, i.mode = len(b), 0, 0o644
            t.addfile(i, io.BytesIO(b))
    os.replace(fichier + '.tmp', fichier)
    with open(fichier, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest(), len(noms)


# ------------------------------------------------------------------------------------------------- programme
def principal():
    ap = argparse.ArgumentParser(description='Relevé complet de DiaLog pour la page « Arrêtés de voirie sur une carte »')
    ap.add_argument('--site', required=True, help='racine du dépôt du site')
    ap.add_argument('--travail', required=True, help='dossier de travail (exports du jour, table des communes) ; hors de Git')
    ap.add_argument('--contours', default=os.path.expanduser('~/Developer/infrabox-releves/travail'), help='dossier qui contient contours/communes-50m-*.geojson.gz')
    ap.add_argument('--jour', default=datetime.datetime.now(L.PARIS).date().isoformat(), help='date des exports à lire (AAAA-MM-JJ)')
    ap.add_argument('--sans-telechargement', action='store_true', help='refaire les fichiers depuis les exports déjà présents')
    ap.add_argument('--detail', choices=['datex', 'json'], default='datex', help='export lu pour le n°, la vitesse et les périodes ; json : page par page')
    ap.add_argument('--archive', help='écrire aussi l’archive .tar.gz et son empreinte')
    a = ap.parse_args()
    t0 = time.time()
    site = os.path.abspath(os.path.expanduser(a.site))
    fichiers = L.exports(a.travail, a.jour, not a.sans_telechargement)
    complement = L.detail(a.travail, a.jour, not a.sans_telechargement, a.detail)
    lignes = L.lire_csv([fichiers['temporaires'], fichiers['permanents']])
    print('%d arrêtés lus dans le CSV, %d dans l’export détaillé (%.0f s)' % (len(lignes), len(complement), time.time() - t0), flush=True)

    # 1. organisations
    communes = T.Communes(a.contours)
    par_siren = T.communes_par_siren(os.path.join(a.travail, 'communes-siren.json'), not a.sans_telechargement)
    intercos = {}
    with open(os.path.join(site, 'site', 'accueil', 'donnees', 'collectivites.txt'), encoding='utf-8') as f:
        for x in f:
            c = x.rstrip('\n').split('\t')
            if len(c) > 2 and c[0] == 'epci':
                intercos[c[1]] = c[2]
    noms_norm = frozenset(re.sub(r'[^a-z]+', ' ', N.sans_accents(n).lower()).strip() for n in communes.noms.values())
    orgs, principal_de, exclus = {}, {}, collections.Counter()
    volume = collections.Counter(ls[0]['organisation_siret'] for ls in lignes.values())
    for s, _ in volume.most_common():
        nom = next(ls[0]['organisation'] for ls in lignes.values() if ls[0]['organisation_siret'] == s)
        if not re.fullmatch(r'\d{14}', s or ''):
            continue
        g, code = T.genre(nom, s, par_siren, intercos)
        p = next((q for q in orgs if T.siren(q) == T.siren(s)), s)   # une même collectivité peut avoir deux SIRET
        principal_de[s] = p
        if p == s:
            orgs[s] = {'siret': s, 'nom': T.nom_affiche(nom, s, g, code, communes.noms, intercos), 'genre': g, 'code': code, 'alias': []}
        else:
            orgs[p]['alias'].append(s)
            if g == 'département' and re.match(r'(?i)d[ée]partement de', orgs[p]['nom']):
                orgs[p]['nom'] = T.nom_affiche(nom, s, g, code, communes.noms, intercos)

    # 2. arrêtés et emprises
    arretes, emprises, rang = [], [], {}
    for uuid, ls in lignes.items():
        s = ls[0]['organisation_siret']
        if s not in principal_de:
            exclus['organisation sans SIRET'] += 1
            continue
        if _ESSAI.search(ls[0]['arrete_titre'] or ''):
            exclus['essai signalé dans le titre'] += 1
            continue
        x = lire_arrete(uuid, ls, complement.get(uuid), noms_norm, principal_de[s])
        for m in x['ms']:
            m['i'] = []
            for r in m.pop('lignes'):
                k = (r['emprise_type'], r['emprise_libelle'], r['emprise_debut'], r['emprise_fin'], r['_e'])
                if k not in rang:
                    e = N.lire_emprise(r)
                    pts = echantillon(r['_geo']) if r['_geo'] else []
                    e.update(geo=r['_geo'], e=r['_e'], iv=e.get('iv'), _pts=pts,
                             _bbox=(min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)) if pts else (0, 0, -1, -1))
                    if e['nom'] in (N.SANS_NOM, N.ZONE_SANS_NOM):
                        e['route'] = None
                    rang[k] = len(emprises)
                    emprises.append(e)
                if rang[k] not in m['i']:
                    m['i'].append(rang[k])
        x['etat'] = est(x, a.jour)
        arretes.append(x)
    print('%d arrêtés gardés, %d emprises, écartés : %s (%.0f s)' % (len(arretes), len(emprises), dict(exclus) or 'aucun', time.time() - t0), flush=True)

    # 3. communes touchées
    communes_de = communes.des_emprises([e['geo'] for e in emprises])
    par_commune, par_org = collections.defaultdict(list), collections.defaultdict(list)
    for x in arretes:
        x['communes'] = {c for m in x['ms'] for i in m['i'] for c in communes_de[i]}
        o = orgs[x['org']]
        if o['genre'] == 'commune':
            x['communes'].add(o['code'])
        else:
            par_org[x['org']].append(x)
        for c in x['communes']:
            par_commune[c].append(x)
    sans_place = sum(1 for x in arretes if not x['communes'])
    print('%d communes touchées, %d arrêtés sans commune (%.0f s)' % (len(par_commune), sans_place, time.time() - t0), flush=True)

    # 4. fichiers
    dest = os.path.join(site, 'site', 'modules', 'arretes', 'donnees', 'dialog')
    neuf = dest + '.nouveau'
    shutil.rmtree(neuf, ignore_errors=True)
    os.makedirs(neuf)
    index = {'format': FORMAT_INDEX, 'releve': a.jour, 'source': dict(SOURCE_DIALOG, collecte=a.jour), 'contours': communes.source, 'organisations': [], 'communes': {}}
    retraits, plus_gros = [], []

    def nombres(l):
        c = collections.Counter(x['etat'] for x in l)
        return [c['v'], c['a'] + c['i'], c['e']]
    for insee, l in sorted(par_commune.items()):
        propre = {i for x in l if orgs[x['org']]['code'] == insee and orgs[x['org']]['genre'] == 'commune' for m in x['ms'] for i in m['i']}
        doc, rt = document({'commune': {'insee': insee, 'nom': communes.noms.get(insee, insee)}}, l, emprises, a.jour, orgs,
                           garder=lambda i: insee in communes_de[i] or i in propre, couper=lambda i: communes.couper(emprises[i]['geo'], insee))
        retraits += rt
        ko = ecrire_document(doc, neuf, 'commune-' + insee, True)
        plus_gros.append((ko[0], 'commune-' + insee, ko[1], ko[2]))
        index['communes'][insee] = nombres(l)
    for s, l in sorted(par_org.items()):
        o = orgs[s]
        doc, rt = document({'reseau': {'siret': s, 'nom': o['nom'], 'genre': o['genre']}}, l, emprises, a.jour, orgs)
        retraits += rt
        ko = ecrire_document(doc, neuf, 'reseau-' + s, False)
        plus_gros.append((ko[0], 'reseau-' + s, ko[1], ko[2]))
    compte_org = collections.defaultdict(list)
    for x in arretes:
        compte_org[x['org']].append(x)
    for s, o in orgs.items():
        if not compte_org[s]:
            continue
        v, av, e = nombres(compte_org[s])
        ligne = {'siret': s, 'nom': o['nom'], 'genre': o['genre'], 'n': [v, av, e]}
        if o['code']:
            ligne['code'] = o['code']
        if o['alias']:
            ligne['alias'] = o['alias']
        if o['genre'] != 'commune':
            ligne['communes'] = len({c for x in compte_org[s] for c in x['communes']})
        index['organisations'].append(ligne)
    index['organisations'].sort(key=lambda o: (T.GENRES.index(o['genre']), N.sans_accents(o['nom']).lower()))
    n = nombres(arretes)
    index['totaux'] = {'organisations': len(index['organisations']), 'arretes': len(arretes), 'en_vigueur': n[0], 'a_venir': n[1], 'echus': n[2], 'communes': len(index['communes']),
                       'communes_en_vigueur': sum(1 for c in index['communes'].values() if c[0]), 'ecartes': dict(exclus), 'sans_commune': sans_place}
    with open(os.path.join(neuf, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
    nb = sum(len(fs) for _, _, fs in os.walk(neuf))
    with open(os.path.join(neuf, '_archive.json'), 'w', encoding='utf-8') as f:
        json.dump({'contenu': 'arrêtés de voirie publiés dans DiaLog', 'date': a.jour, 'fichiers': nb, 'licence': 'Licence Ouverte 2.0'}, f, ensure_ascii=False)
    # remplacement d'un seul coup : la page n'a jamais un relevé à moitié écrit
    if os.path.isdir(dest):
        shutil.rmtree(dest + '.ancien', ignore_errors=True)
        os.rename(dest, dest + '.ancien')
    os.rename(neuf, dest)
    shutil.rmtree(dest + '.ancien', ignore_errors=True)

    taille = sum(os.path.getsize(os.path.join(b, f)) for b, _, fs in os.walk(dest) for f in fs)
    print(json.dumps(index['totaux'], ensure_ascii=False))
    print('%d fichiers, %.1f Mo ; retraits par la garde des noms : %d %s' % (nb + 1, taille / 1e6, len(retraits), retraits[:8]))
    if REUNIS:
        print('tracés réunis (échus très étendus) : %d arrêté(s) %s' % (len(REUNIS), sorted(REUNIS)))
    for x in sorted(plus_gros, reverse=True)[:12]:
        print('  tête %7.1f ko, en tout %8.1f ko, %3d fichier(s) : %s' % (x[0], x[2], x[3], x[1]))
    if a.archive:
        sha, k = archiver(dest, os.path.expanduser(a.archive))
        print('archive : %s, %.1f Mo, %d fichiers\nSHA256=%s' % (a.archive, os.path.getsize(os.path.expanduser(a.archive)) / 1e6, k, sha))
    print('durée %.0f s' % (time.time() - t0))


if __name__ == '__main__':
    principal()
