"""Découpage d'un relevé « réseau » du module arretes (décision du 18/12/2026 : découper par tronçon, chargé à la demande ;
arrêtés échus masqués par défaut, affichables sur demande).

Un réseau de département pèse jusqu'à 2,4 Mo (Aveyron : 2 329 tronçons), au-delà de la cible de la grille mobile pour un
écran de terrain (M9, 1 Mo). Au-delà de SEUIL_KO, le relevé est écrit en trois parts :

  donnees/reseau-<SIRET>.json          la TÊTE, chargée au choix du réseau : les arrêtés qui ne sont pas échus à la date du
                                        relevé, et tous les tronçons qu'ils citent, avec leur nom et un APERÇU du tracé
                                        (simplifié à APERCU_M mètres, coordonnées à 4 décimales) ; `releve.decoupe` décrit
                                        le reste ;
  donnees/reseau-<SIRET>/t-NN.json      les PAQUETS de tracés exacts (ceux du relevé, simplifiés à 3 m), un par zone de
                                        CASE_DEG degrés (au plus PAQUET_KO par fichier) : chaque tronçon est dans un seul
                                        paquet ; la page charge les paquets de la zone affichée quand on zoome (dès le zoom
                                        11, cadrage sur une fiche compris) et ceux qui entourent la position (« Autour de moi ») ;
  donnees/reseau-<SIRET>/echus.json     les arrêtés ÉCHUS à la date du relevé (temporaires dont la fin, donnée structurée,
                                        est dépassée : « échu constaté » dans la page, à cette date comme à toute date
                                        postérieure) et les tronçons qu'eux seuls citent ; chargé quand l'agent demande à
                                        voir les échus, ou quand un lien partagé ou un avis gardé en cite un.

Un tronçon dont le tracé exact n'est pas plus lourd que son aperçu reste exact dans la tête (pas de paquet). Rien n'est
retiré ni changé : la page, en réunissant la tête, les paquets et les échus, retrouve le relevé entier, et `reassembler`
fait de même ici (essai : découper puis réassembler rend le relevé à l'identique).

Usage (sans réseau, sur les fichiers déjà écrits par releve_reseaux_dialog.py) :
  python3 -I outils/arretes/decoupe_reseau.py --donnees site/modules/arretes/donnees [--siret …]
"""
import argparse
import json
import math
import os
import re
import sys

SEUIL_KO = 300          # en dessous : un seul fichier, comme avant
APERCU_M = 100          # tolérance de l'aperçu (m) : sous le pixel jusqu'au zoom 10 ; la page charge l'exact à partir du zoom 11
CASE_DEG = 0.25         # côté d'une zone de paquet (degrés), environ 20 × 28 km
PAQUET_KO = 150         # taille au plus d'un paquet (une zone plus lourde est coupée en plusieurs)
FIABLES = ('donnée structurée', 'texte natif')
FORMAT_PAQUET = 'infrabox-arretes-troncons/1'
FORMAT_ECHUS = 'infrabox-arretes-echus/1'
_NOM_FICHIER = re.compile(r'^(?:t-\d{2,4}|echus)\.json$')


def _json(x):
    return json.dumps(x, ensure_ascii=False, separators=(',', ':'))


def _dp(c, tol):
    """Douglas-Peucker, tolérance en mètres (approximation locale)."""
    if len(c) < 3:
        return c
    lat = math.radians(c[0][1]); kx = math.cos(lat) * 111320; ky = 110540
    pts = [(x * kx, y * ky) for x, y in c]
    garde = [False] * len(c); garde[0] = garde[-1] = True
    pile = [(0, len(c) - 1)]
    while pile:
        i, j = pile.pop()
        (x1, y1), (x2, y2) = pts[i], pts[j]
        dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy) or 1e-9
        k, dmax = None, tol
        for m in range(i + 1, j):
            d = abs(dy * (pts[m][0] - x1) - dx * (pts[m][1] - y1)) / L
            if d > dmax:
                k, dmax = m, d
        if k is not None:
            garde[k] = True
            pile += [(i, k), (k, j)]
    return [p for p, g in zip(c, garde) if g]


def _ligne(l, tol):
    out = []
    for x, y in _dp([p[:2] for p in l], tol):
        p = [round(x, 4), round(y, 4)]
        if not out or p != out[-1]:
            out.append(p)
    return out if len(out) >= 2 else None


def apercu(g, tol=APERCU_M):
    """Aperçu d'un tracé : lignes simplifiées à `tol` mètres, coordonnées à 4 décimales (~10 m) ; une ligne réduite à un
    point disparaît, sauf s'il n'en reste aucune (le tronçon garde alors son premier point)."""
    if not g:
        return None
    t = g.get('type')
    if t == 'Point':
        return {'type': 'Point', 'coordinates': [round(g['coordinates'][0], 4), round(g['coordinates'][1], 4)]}
    if t == 'LineString':
        l = _ligne(g['coordinates'], tol)
        return {'type': 'LineString', 'coordinates': l} if l else {'type': 'Point', 'coordinates': [round(v, 4) for v in g['coordinates'][0][:2]]}
    if t == 'MultiLineString':
        ls = [x for x in (_ligne(l, tol) for l in g['coordinates']) if x]
        if not ls:
            return {'type': 'Point', 'coordinates': [round(v, 4) for v in g['coordinates'][0][0][:2]]}
        return {'type': 'MultiLineString', 'coordinates': ls} if len(ls) > 1 else {'type': 'LineString', 'coordinates': ls[0]}
    if t == 'MultiPoint':
        return {'type': 'MultiPoint', 'coordinates': [[round(p[0], 4), round(p[1], 4)] for p in g['coordinates']]}
    if t == 'GeometryCollection':
        gs = [x for x in (apercu(y, tol) for y in g.get('geometries') or []) if x]
        return {'type': 'GeometryCollection', 'geometries': gs}
    return g


def _points(g):
    if not g:
        return
    t = g.get('type')
    if t == 'Point':
        yield g['coordinates']
    elif t in ('LineString', 'MultiPoint'):
        yield from g['coordinates']
    elif t in ('MultiLineString', 'Polygon'):
        for l in g['coordinates']:
            yield from l
    elif t == 'MultiPolygon':
        for p in g['coordinates']:
            for l in p:
                yield from l
    elif t == 'GeometryCollection':
        for x in g.get('geometries') or []:
            yield from _points(x)


def bbox(g):
    pts = list(_points(g))
    if not pts:
        return None
    return [min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)]


def cases(g, pas=CASE_DEG):
    """Cases de la grille (côté `pas` degrés) que le tracé traverse : [[i, j], …] avec i = ⌊lon / pas⌋, j = ⌊lat / pas⌋.
    Un long tronçon (route qui traverse le département) touche plusieurs cases : la page ne charge son paquet que si la
    zone affichée touche l'une d'elles, pas toute l'emprise du paquet."""
    out = set()
    for l in ([[p] for p in _points(g)] if g.get('type') in ('Point', 'MultiPoint') else _lignes_brutes(g)):
        for a, b in zip(l, l[1:] or l):
            n = max(1, int(max(abs(b[0] - a[0]), abs(b[1] - a[1])) / (pas / 4)) + 1)
            for i in range(n + 1):
                x, y = a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n
                out.add((math.floor(x / pas), math.floor(y / pas)))
    return out


def _lignes_brutes(g):
    t = g.get('type')
    if t == 'LineString':
        return [g['coordinates']]
    if t in ('MultiLineString', 'Polygon'):
        return list(g['coordinates'])
    if t == 'MultiPolygon':
        return [l for p in g['coordinates'] for l in p]
    if t == 'GeometryCollection':
        return [l for x in g.get('geometries') or [] for l in (_lignes_brutes(x) if x.get('type') not in ('Point', 'MultiPoint') else [[p] for p in _points(x)])]
    return [[p] for p in _points(g)]


def est_echu(a, jour):
    """Échu à la date `jour` sans rien à confirmer : temporaire dont la fin est dépassée, fin et type fiables (même
    critère que l'état « échu constaté » de la page, regles.mjs). Il le reste à toute date postérieure."""
    f = a.get('fiabilite') or {}
    return (a.get('type') == 'temporaire' and bool(a.get('fin')) and a['fin'] < jour
            and (f.get('fin') or {}).get('niveau') in FIABLES and (f.get('type') or {}).get('niveau') in FIABLES)


def decouper(doc, siret, dossier=None, apercus=True, paquet_ko=PAQUET_KO):
    """Relevé entier → (tête, {nom de fichier: contenu}) ; les noms sont relatifs au dossier `reseau-<SIRET>/`, ou à
    `dossier` s'il est donné (releve_dialog.py : `dialog/commune-<INSEE>`). Sans `apercus`, les tracés exacts restent dans la
    tête et seuls les échus sont mis à part (une commune : la carte s'ouvre déjà au zoom des tracés exacts)."""
    jour = doc['releve']['date']
    vivants = [a for a in doc['arretes'] if not est_echu(a, jour)]
    echus = [a for a in doc['arretes'] if est_echu(a, jour)]
    cles_vivants = {v['cle'] for a in vivants for v in a.get('voies') or []}
    cles_echus = {v['cle'] for a in echus for v in a.get('voies') or []} - cles_vivants
    # les tronçons cités par aucun arrêté (il n'y en a pas d'ordinaire) restent dans la tête
    cles_tete = set(doc['voies']) - cles_echus

    # paquets : par zone (centre de l'emprise du tronçon), puis par taille
    zones = {}
    legers = {}
    for k, v in doc['voies'].items():
        g = v.get('geom')
        if not g or not apercus:
            continue
        ap = apercu(g)
        if len(_json(g)) <= len(_json(ap)) + 40:
            legers[k] = g          # l'exact n'est pas plus lourd que l'aperçu : gardé tel quel, sans paquet
            continue
        b = bbox(g)
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        zones.setdefault((math.floor(cx / CASE_DEG), math.floor(cy / CASE_DEG)), []).append((k, g, b, ap))
    paquets, fichiers, num_de = [], {}, {}
    for zone in sorted(zones):
        lot, taille = [], 0
        for item in sorted(zones[zone], key=lambda x: x[0]) + [None]:
            if item is not None:
                t = len(_json(item[1])) + len(item[0]) + 4
            if item is None or (lot and taille + t > paquet_ko * 1024):
                if lot:
                    n = len(paquets) + 1
                    nom = 't-%02d.json' % n
                    contenu = {'format': FORMAT_PAQUET, 'reseau': siret, 'releve': jour, 'voies': {k: g for k, g, _, _ in lot}}
                    bb = [min(x[2][0] for x in lot), min(x[2][1] for x in lot), max(x[2][2] for x in lot), max(x[2][3] for x in lot)]
                    fichiers[nom] = contenu
                    cs = set()
                    for _, g, _, _ in lot:
                        cs |= cases(g)
                    paquets.append({'f': nom, 'bbox': [round(bb[0], 4), round(bb[1], 4), round(bb[2], 4), round(bb[3], 4)],
                                    'cases': sorted([list(c) for c in cs]), 'voies': len(lot), 'ko': round(len(_json(contenu)) / 1024)})
                    for k, _, _, _ in lot:
                        num_de[k] = n
                lot, taille = [], 0
            if item is not None:
                lot.append(item); taille += t

    def voie_allegee(k):
        v = dict(doc['voies'][k])
        if k in num_de:
            v['geom'] = apercu(v['geom'])
            v['p'] = num_de[k]
        return v

    dossier = dossier or 'reseau-%s' % siret
    tete = dict(doc)
    tete['releve'] = dict(doc['releve'])
    tete['voies'] = {k: voie_allegee(k) for k in doc['voies'] if k in cles_tete}
    tete['arretes'] = vivants
    tete['releve']['decoupe'] = {
        'dossier': dossier, 'apercu_m': APERCU_M, 'case_deg': CASE_DEG, 'paquets': paquets,
        'echus': {'f': 'echus.json', 'arretes': len(echus), 'voies': len(cles_echus), 'au': jour} if echus else None,
        'note': "Tracés exacts par paquets (zone de %s°), chargés à la demande ; arrêtés échus au %s dans echus.json, "
                "chargés sur demande. Le relevé entier = tête + paquets + échus." % (str(CASE_DEG).replace('.', ','), jour)}
    if echus:
        fichiers['echus.json'] = {'format': FORMAT_ECHUS, 'reseau': siret, 'releve': jour,
                                  'arretes': echus, 'voies': {k: voie_allegee(k) for k in doc['voies'] if k in cles_echus}}
    return tete, fichiers


def reassembler(tete, lire):
    """Tête + paquets + échus → relevé entier. `lire(nom relatif au dossier du réseau)` rend le contenu d'un fichier."""
    d = tete['releve'].get('decoupe')
    if not d:
        return tete
    doc = dict(tete)
    doc['releve'] = {k: v for k, v in tete['releve'].items() if k != 'decoupe'}
    voies = {k: dict(v) for k, v in tete['voies'].items()}
    arretes = list(tete['arretes'])
    if d.get('echus'):
        e = lire(d['echus']['f'])
        arretes += e['arretes']
        voies.update({k: dict(v) for k, v in e['voies'].items()})
    for p in d['paquets']:
        for k, g in lire(p['f'])['voies'].items():
            voies[k]['geom'] = g
    for v in voies.values():
        v.pop('p', None)
    doc['voies'] = voies
    doc['arretes'] = arretes
    return doc


def ecrire(doc, donnees, siret, seuil_ko=SEUIL_KO):
    """Écrit le relevé d'un réseau : un seul fichier sous `seuil_ko`, sinon tête + dossier. Les fichiers d'un ancien
    découpage qui ne servent plus sont retirés. Rend (taille de la tête en ko, taille totale en ko, nombre de fichiers)."""
    f = os.path.join(donnees, 'reseau-%s.json' % siret)
    dossier = os.path.join(donnees, 'reseau-%s' % siret)
    entier = _json(doc)
    fichiers = {}
    if len(entier.encode()) > seuil_ko * 1024:
        tete, fichiers = decouper(doc, siret)
        texte_tete = _json(tete)
    else:
        texte_tete = entier
    if os.path.isdir(dossier):
        for x in os.listdir(dossier):
            if _NOM_FICHIER.match(x) and x not in fichiers:
                os.remove(os.path.join(dossier, x))
    if fichiers:
        os.makedirs(dossier, exist_ok=True)
        for nom, contenu in fichiers.items():
            tmp = os.path.join(dossier, nom + '.tmp')
            open(tmp, 'w').write(_json(contenu))
            os.replace(tmp, os.path.join(dossier, nom))
    elif os.path.isdir(dossier) and not os.listdir(dossier):
        os.rmdir(dossier)
    open(f + '.tmp', 'w').write(texte_tete)
    os.replace(f + '.tmp', f)
    total = len(texte_tete.encode()) + sum(len(_json(c).encode()) for c in fichiers.values())
    return round(len(texte_tete.encode()) / 1024), round(total / 1024), 1 + len(fichiers)


def lire_entier(donnees, siret):
    """Le relevé entier d'un réseau, qu'il soit déjà découpé ou non."""
    tete = json.load(open(os.path.join(donnees, 'reseau-%s.json' % siret)))
    dossier = os.path.join(donnees, 'reseau-%s' % siret)
    return reassembler(tete, lambda nom: json.load(open(os.path.join(dossier, nom))))


def principal():
    ap = argparse.ArgumentParser(description='Découpe les relevés « réseau » du module arretes (tête, paquets de tracés, échus)')
    ap.add_argument('--donnees', required=True, help='dossier donnees/ du module arretes')
    ap.add_argument('--siret', action='append', help='seulement ces réseaux (sinon tous ceux de index.json)')
    ap.add_argument('--seuil-ko', type=int, default=SEUIL_KO)
    a = ap.parse_args()
    fi = os.path.join(a.donnees, 'index.json')
    index = json.load(open(fi))
    for ligne in index.get('reseaux', []):
        if a.siret and ligne['siret'] not in a.siret:
            continue
        doc = lire_entier(a.donnees, ligne['siret'])
        tete_ko, total_ko, n = ecrire(doc, a.donnees, ligne['siret'], a.seuil_ko)
        ligne['taille_ko'], ligne['taille_totale_ko'] = tete_ko, total_ko
        print('%-60s tête %5d ko, en tout %5d ko, %3d fichier(s)' % (ligne['nom'][:60], tete_ko, total_ko, n), flush=True)
    json.dump(index, open(fi, 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    sys.exit(principal())
