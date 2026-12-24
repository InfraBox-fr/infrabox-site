#!/usr/bin/env python3
"""Précalcul des propriétaires personnes morales, par commune, pour le module de débroussaillement.

Source : DGFiP, « Fichiers des locaux et des parcelles des personnes morales » (data.economie.gouv.fr, repris sur
data.gouv.fr), Licence Ouverte 2.0, un millésime par an (situation au 1er janvier). Le fichier des parcelles est
servi en trois archives ZIP (environ 130 à 150 Mo chacune), un CSV « ; » en UTF-8 par département
(PM_<aa>_NB_<dep>0.csv), une ligne par subdivision fiscale et par droit. Le serveur ne sert pas ces pièces jointes
avec CORS : la page ne peut pas les lire elle-même, d'où ce précalcul.

Aucune archive n'est téléchargée en entier : le répertoire central du ZIP est lu par requête partielle (Range),
puis seuls les CSV des départements demandés sont téléchargés et décompressés au fil de l'eau, sans rien écrire
de brut sur le disque.

Sortie : <sortie>/<dep>/<insee>.json, un fichier par commune :
    {"millesime": 2026, "insee": "13040",
     "proprietaires": [[dénomination, siren, forme, groupe], …],
     "parcelles": {"13040000AB0012": [3, [7, "G"]], …}}
Chaque parcelle renvoie à ses titulaires par leur rang dans « proprietaires » : un entier seul pour le droit
« P » (propriétaire), [rang, code du droit] sinon. Le dictionnaire divise la taille par trois (une commune ou un
département possèdent des milliers de parcelles).
(groupe de personne de la DGFiP : 0 non remarquable, 1 État, 2 région, 3 département, 4 commune, 5 office HLM,
6 SEM, 7 copropriétaires, 8 associés, 9 établissement public ; il sert à reconnaître les personnes publiques)
et <sortie>/index.json (millésime, source, départements traités, tailles).
Marseille, Lyon et Paris : les arrondissements sont regroupés sous le code INSEE de la commune (13055, 69123,
75056), comme le fait le Parcellaire Express de l'IGN (l'identifiant de parcelle garde le code d'arrondissement).

Usage (à relancer chaque année, après la publication du nouveau millésime) :
    python3 -I outils/personnes_morales.py --departements 13 84
    python3 -I outils/personnes_morales.py --tout                  # toute la France (≈ voir --estimer)
    python3 -I outils/personnes_morales.py --estimer               # taille estimée pour la France, sans rien écrire
Options : --annee 2026 (sinon le plus récent), --sortie DOSSIER (défaut : donnees/personnes-morales du module).
Bibliothèque standard seule.
"""

import argparse
import csv
import json
import os
import re
import shutil
import struct
import sys
import time
import urllib.error
import urllib.request
import zlib
from datetime import date

ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE_DEFAUT = os.path.join(ICI, '..', 'donnees', 'personnes-morales')
JEU = 'fichiers-des-locaux-et-des-parcelles-des-personnes-morales'
API = f'https://data.economie.gouv.fr/api/v2/catalog/datasets/{JEU}/attachments'
PAGE = f'https://data.economie.gouv.fr/explore/dataset/{JEU}/'
ENTETES = {'User-Agent': 'client-generique/1.0'}
ARRONDISSEMENTS = {'13': (201, 216, '13055'), '69': (381, 389, '69123'), '75': (101, 120, '75056')}


ECART_S = 2.1     # entre deux requêtes au portail, une seule à la fois
_derniere = [0.0]


def requete(url, debut=None, fin=None, essais=3):
    h = dict(ENTETES)
    if debut is not None:
        h['Range'] = f'bytes={debut}-{"" if fin is None else fin}'
    for k in range(essais):
        time.sleep(max(0.0, ECART_S - (time.time() - _derniere[0])))
        _derniere[0] = time.time()
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=120)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429):   # refus du portail : on s'arrête, sans insister
                raise SystemExit(f'Refus du portail ({e.code}) : arrêt.')
            if k == essais - 1:
                raise
            print(f'  nouvel essai après : {e}', file=sys.stderr)
            time.sleep(3 ** k)
        except Exception as e:  # noqa: BLE001 — réseau : trois essais espacés
            if k == essais - 1:
                raise
            print(f'  nouvel essai après : {e}', file=sys.stderr)
            time.sleep(3 ** k)


def archives(annee=None):
    """Pièces jointes « parcelles » (ZIP) du millésime demandé, ou du plus récent."""
    att = json.load(requete(API))['attachments']
    par_an = {}
    for a in att:
        t = a['metas']['title']
        m = re.search(r'situation (20\d\d)', t)
        if m and 'parcelles' in t.lower() and t.lower().endswith('zip'):
            par_an.setdefault(int(m.group(1)), []).append((t, a['href']))
    an = annee or max(par_an)
    if an not in par_an:
        raise SystemExit(f'Millésime {an} introuvable ; disponibles : {sorted(par_an)}')
    return an, par_an[an]


def repertoire(url):
    """Membres du ZIP distant : nom, méthode, tailles, position de l'en-tête local (requêtes partielles)."""
    r = requete(url, 0, 0)
    total = int(r.headers['Content-Range'].split('/')[-1])
    r.close()
    q = requete(url, max(0, total - 65557), total - 1).read()
    i = q.rfind(b'PK\x05\x06')
    if i < 0:
        raise RuntimeError('fin de répertoire ZIP introuvable')
    _, _, _, _, n, taille_cd, debut_cd, _ = struct.unpack('<4s4H2LH', q[i:i + 22])
    if debut_cd == 0xFFFFFFFF:
        raise RuntimeError('ZIP64 non pris en charge')
    cd = requete(url, debut_cd, debut_cd + taille_cd - 1).read()
    membres, p = [], 0
    for _ in range(n):
        (_, _, _, fl, meth, _, _, _, cs, us, nl, el, cl, _, _, _, off) = struct.unpack('<4s6H3L5H2L', cd[p:p + 46])
        nom = cd[p + 46:p + 46 + nl].decode('utf-8' if fl & 0x800 else 'cp437')
        membres.append({'nom': nom, 'methode': meth, 'compresse': cs, 'taille': us, 'offset': off})
        p += 46 + nl + el + cl
    return membres


def dep_du_membre(nom):
    m = re.search(r'PM_\d\d_NB_([0-9AB]{3})\.csv$', nom)
    if not m:
        return None
    c = m.group(1)
    return c if c.startswith('97') else c[:2]


def lignes_du_membre(url, m):
    """Lignes texte du CSV, décompressé au fil du téléchargement."""
    entete = requete(url, m['offset'], m['offset'] + 29).read()
    nl, el = struct.unpack('<2H', entete[26:30])
    debut = m['offset'] + 30 + nl + el
    flux = requete(url, debut, debut + m['compresse'] - 1)
    dec = zlib.decompressobj(-15) if m['methode'] == 8 else None
    reste, recus = b'', 0
    while True:
        bloc = flux.read(1 << 20)
        if not bloc:
            break
        clair = dec.decompress(bloc) if dec else bloc
        recus += len(clair)
        reste += clair
        *pleines, reste = reste.split(b'\n')
        for b in pleines:
            yield texte(b)
    if dec:
        fin = dec.flush()
        recus += len(fin)
        reste += fin
    if recus != m['taille']:   # connexion coupée : mieux vaut s'arrêter que d'écrire un fichier incomplet
        raise RuntimeError(f"{m['nom']} : {recus} octets reçus sur {m['taille']}")
    if reste.strip():
        yield texte(reste)


def texte(b):
    try:
        return b.decode('utf-8').rstrip('\r')
    except UnicodeDecodeError:
        return b.decode('latin-1').rstrip('\r')


def idu_de(dep, com, prefixe, section, plan):
    """Identifiant de parcelle au format du Parcellaire Express (14 caractères) :
    département (2) + commune (3) + préfixe (3, « 000 » si vide) + section (2, complétée par « 0 ») + numéro (4)."""
    pre = (prefixe or '').strip().replace(' ', '0').rjust(3, '0') or '000'
    sec = (section or '').strip().replace(' ', '0').upper().rjust(2, '0')
    num = (plan or '').strip().rjust(4, '0')
    return f'{dep[:2]}{com.strip().rjust(3, "0")}{pre}{sec}{num}'


def insee_de(dep, com):
    dep2, c = dep[:2], com.strip().rjust(3, '0')
    a = ARRONDISSEMENTS.get(dep2)
    if a and c.isdigit() and a[0] <= int(c) <= a[1]:
        return a[2]
    return dep2 + c if len(dep) <= 2 else dep[:2] + c


def traiter(url, m, dep, sortie, millesime):
    communes = {}
    entete, lignes = None, 0
    for ligne in lignes_du_membre(url, m):
        if not ligne:
            continue
        champs = next(csv.reader([ligne], delimiter=';'))
        if entete is None:
            entete = champs
            continue
        if len(champs) < 24:
            continue
        lignes += 1
        d, com, pre, sec, plan = champs[0], champs[2], champs[4], champs[5], champs[6]
        droit = champs[17].strip()[:1]
        siren, forme, denom = champs[19].strip(), champs[22].strip(), re.sub(r'\s+', ' ', champs[23]).strip()
        groupe = champs[20].strip()[:1]
        idu = idu_de(d, com, pre, sec, plan)
        p = communes.setdefault(insee_de(d, com), {}).setdefault(idu, [])
        e = (denom, siren, forme, groupe, droit)
        if e not in p:
            p.append(e)
    dossier = os.path.join(sortie, dep)
    if os.path.isdir(dossier):
        shutil.rmtree(dossier)
    os.makedirs(dossier)
    octets = 0
    for insee, parcelles in sorted(communes.items()):
        f = os.path.join(dossier, f'{insee}.json')
        props, rang, par = [], {}, {}
        for idu, titulaires in sorted(parcelles.items()):
            liste = []
            for denom, siren, forme, groupe, droit in titulaires:
                k = (denom, siren, forme, groupe)
                if k not in rang:
                    rang[k] = len(props)
                    props.append(list(k))
                liste.append(rang[k] if droit == 'P' else [rang[k], droit])
            par[idu] = liste
        with open(f + '.tmp', 'w', encoding='utf-8') as s:
            json.dump({'millesime': millesime, 'insee': insee, 'proprietaires': props, 'parcelles': par}, s,
                      ensure_ascii=False, separators=(',', ':'))
        os.replace(f + '.tmp', f)
        octets += os.path.getsize(f)
    return {'communes': len(communes), 'parcelles': sum(len(p) for p in communes.values()), 'lignes': lignes,
            'octets': octets, 'csv_octets': m['taille']}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--departements', nargs='*', default=[])
    ap.add_argument('--tout', action='store_true')
    ap.add_argument('--estimer', action='store_true')
    ap.add_argument('--annee', type=int)
    ap.add_argument('--sortie', default=SORTIE_DEFAUT)
    a = ap.parse_args()
    millesime, zips = archives(a.annee)
    print(f'Millésime {millesime} : {len(zips)} archive(s)')
    sortie = os.path.abspath(a.sortie)
    voulus = {d.upper().rjust(2, '0') for d in a.departements}
    index_f = os.path.join(sortie, 'index.json')
    index = json.load(open(index_f, encoding='utf-8')) if os.path.exists(index_f) else {}
    if index.get('millesime') != millesime:
        index = {'departements': {}}
    total_csv = 0
    for titre, url in zips:
        for m in repertoire(url):
            dep = dep_du_membre(m['nom'])
            if not dep:
                continue
            total_csv += m['taille']
            if a.estimer or not (a.tout or dep in voulus):
                continue
            t0 = time.time()
            r = traiter(url, m, dep, sortie, millesime)
            index['departements'][dep] = r
            print(f'  {dep} : {r["communes"]} communes, {r["parcelles"]} parcelles, {r["octets"] / 1e6:.1f} Mo '
                  f'(CSV {r["csv_octets"] / 1e6:.1f} Mo) en {time.time() - t0:.0f} s')
    faits = index['departements']
    if faits:
        ratio = sum(r['octets'] for r in faits.values()) / sum(r['csv_octets'] for r in faits.values())
        print(f'Taille estimée pour la France : {total_csv * ratio / 1e6:.0f} Mo '
              f'(CSV {total_csv / 1e6:.0f} Mo × {ratio:.3f}, rapport mesuré sur {", ".join(sorted(faits))})')
    else:
        print(f'CSV de la France : {total_csv / 1e6:.0f} Mo (traitez un département pour estimer la sortie)')
    if a.estimer:
        return
    index.update({'millesime': millesime, 'extrait_le': date.today().isoformat(), 'source': (
        'DGFiP, Fichiers des locaux et des parcelles des personnes morales (fichier des parcelles), '
        f'situation au 1er janvier {millesime}'), 'page': PAGE, 'licence': 'Licence Ouverte 2.0 (Etalab)',
        'format': 'proprietaires : [[dénomination, SIREN, forme juridique abrégée, groupe de personne]] ; '
                  'parcelles : idu → [rang (droit P) ou [rang, code du droit]]'})
    os.makedirs(sortie, exist_ok=True)
    with open(index_f, 'w', encoding='utf-8') as s:
        json.dump(index, s, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
