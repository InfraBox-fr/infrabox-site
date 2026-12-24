#!/usr/bin/env python3
"""Parcelles au nom de l'État ou d'une société d'autoroute, un petit fichier par département.

Source : le fichier des parcelles des personnes morales de la DGFiP (voir personnes_morales.py), Licence Ouverte 2.0.
De ce fichier, on ne garde que des numéros de parcelles : aucun autre propriétaire, aucune dénomination.

Sortie : <sortie>/<dep>.json
    {"source", "millesime", "dep", "mentions": {"etat": …, "societe": …},
     "etat": {"005": {"000AB": [12, 13, …]}},       commune (3 chiffres) → préfixe et section → numéros de parcelles
     "societes": {"ESCOTA": {"005": {…}}}}          parcelles au nom de la seule société (noms de la BD TOPO)
et <sortie>/index.json (départements préparés).

Usage (chaque année, après la publication du nouveau millésime) :
    python3 -I outils/domaine_routier.py --soumis                      # les départements soumis de donnees/arretes.json
    python3 -I outils/domaine_routier.py --departements 04 05
    python3 -I outils/domaine_routier.py --depuis-precalcul 13 84      # sans réseau, depuis donnees/personnes-morales/
Options : --revue FICHIER écrit les dénominations rencontrées et la décision prise, pour relire les règles (à ne pas
publier). Rien de brut n'est écrit sur le disque. Une requête toutes les 2 s, arrêt sur refus. Bibliothèque standard seule.
"""

import argparse
import collections
import csv
import glob
import json
import os
import re
import sys
import unicodedata

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)   # « python3 -I » n'y met pas le dossier du script
import personnes_morales as pm  # noqa: E402

SORTIE_DEFAUT = os.path.join(ICI, '..', 'donnees', 'domaine-routier')
MENTIONS = {'etat': 'parcelle au nom de l’État, service à confirmer', 'societe': 'parcelle au nom de la société d’autoroute'}

# Le groupe « 1 » (État) du fichier couvre aussi des hôpitaux, des SCI, des États étrangers : on lit la dénomination. Deux cas
# comptent : l'État sans autre précision, et les services de l'État qui ont, ou ont eu, des routes.
ETAT_SEUL = re.compile(r'^(L )?ETAT( FRANCAIS)?$|^ETAT PAR DIRECTION DE L IMMOBILIER|^ETAT DOMAINE PUBLIC$|^FRANCE DOMAINE MORBIHAN$'
                       r'|^((L )?ETAT )?(PAR )?(SERVICE )?FRANCE DOMAINES?$|^ETAT PAR LA DGI SERVICES DES DOMAINES$|^ETAT CELLULE DOMAINES$'
                       r'|^((L )?ETAT )?(FRANCAIS )?(PAR )?(LE |L )?(SERVICES?|SERVICE LOCAL|ADM|ADMINISTRATION) D(ES|U) DOMAINES?$')
DE_L_ETAT = re.compile(r'^(L )?ETAT\b|^MINISTERE\b|^DIRECTION (DEPARTEMENTALE|REGIONALE|INTERDEPARTEMENTALE|INTERREGIONALE|GENERALE)\b'
                       r'|^(ADM|ADMINISTRATION|SERVICE) (DES )?PONTS ET CHAUSSEES|^D G DE\b|^SECRETARIAT GENERAL COMMUN DEPARTEMENTAL\b'
                       r'|^(SERVICES EXTERIEURS|SERVICE|DIRECTION|ADMINISTRATION) DE L EQUIPEMENT\b|^DIRECTION EQUIPEMENT SERVICE DES ROUTES'
                       r'|^EQUIPEMENT (SERVICES EXTERIEURS|DIRECTION DEPARTEMENTALE|SUBDIVISION)\b|^DIRECTION DES ROUTES ET DE LA CIRCULATION'
                       r'|^SERVICE DES AUTOROUTES$')
# Les mots « territoires » et « environnement » arrivent coupés : le fichier s'arrête à 60 caractères. Le secrétariat général commun
# gère les biens des directions des territoires (dans le Lot, les parcelles de l'A20).
ROUTES = re.compile(r'EQUIP|TRA(NS?)?PORT|ECOLOGI|ENVIRONNEME|URBANISME|AMENAGEMENT ET (DU )?LOGEMENT|\bTERRITOIRES?\b|\b(AUTO)?ROUTES?\b'
                    r'|PONTS ET CHAUSSEES|SECRETARIAT GENERAL COMMUN|\bSFTRF\b|\bASF\b|\bCOFIROUTE\b')
# Services de l'État sans route : leur terrain reste à eux, même s'il est aussi au nom de l'État.
SANS_ROUTE = re.compile(r'ARMEE|DEFENSE|GUERRE|MILITAIRE|(?<!EQUIPEMENT ET DE L )AGRICULT|FORET|FORESTIER|EDUCATION|INTERIEUR|GENDARMERIE|POLICE'
                        r'|JUSTICE|JUDICIAIRE|PENITENTIAIRE|(?<!AGRI)CULTURE|INDUSTRIE|NAVIG|FLUVIAL|\bVNF\b|AVIATION|INCONNU|NATURE$|\bS ?N ?C ?F\b'
                        r'|\bTELT\b|(SERVICE|PUBLIC|TRAVAUX|AFFAIRES) MARITIMES?|MARINES|\bCANAL\b')
# Abréviations du fichier, dépliées avant de lire.
ABREGES = [(r'^(MEDDE|MEEDDM|MEEDDAT|MEDAD) ', ''), (r'^DDE\b', 'DIRECTION DEPARTEMENTALE DE L EQUIPEMENT'),
           (r'^DDTM?\b', 'DIRECTION DEPARTEMENTALE DES TERRITOIRES'), (r'^DREAL\b', 'DIRECTION REGIONALE DE L ENVIRONNEMENT'),
           (r'^DIR(CO|SO|CE|MC|MED|NO|IF)\b|^DIR CENTRE OUEST\b', 'DIRECTION INTERDEPARTEMENTALE DES ROUTES'),
           (r'^DIR(ECT|ECTION)? (DEP|DEPT|DEPART|DPTALE)\b', 'DIRECTION DEPARTEMENTALE'), (r'^DIR(ECTION)? REG(IONAL)?\b', 'DIRECTION REGIONALE'),
           (r'^DIR(ECTION)? INTER ?(DEP|DEPT|DEPART|DEPARTEMENTALE)\b', 'DIRECTION INTERDEPARTEMENTALE'), (r'^(LE )?MIN(IS|IST|STERE)?\b', 'MINISTERE')]

# Sociétés concessionnaires → (nom que la BD TOPO donne au gestionnaire, dénomination longue, sigle seul). Une dénomination longue
# suffit ; un sigle seul (« AREA », « ASF ») ne compte que pour une forme de grande société : des SCI portent les mêmes noms.
SOCIETES = [
    ('ESCOTA', r'AUTOROUTES? .*ESTEREL|\bESCOTA\b', None),
    ('ASF', r'AUTOROUTES? DU SUD DE LA FRANCE|AUTOROUTE DE LA VALLEE DU RHONE|AUTOROUTES? ASF\b|^ASF AUTOROUTES?\b', r'ASF( DR EXPLOITATION \w+)?'),
    ('APRR', r'AUTOROUTES? PARIS RHIN RHONE', r'S?APRR'),
    ('AREA', r'AUTOROUTES? RHONE ALPES', r'AREA( SERVICE FONCIER)?'),
    ('SANEF', r'AUTOROUTES? DU NORD ET DE L EST|AUTOROUTES? PARIS EST LORRAINE', r'SANEF'),
    ('SAPN', r'AUTOROUTES? PARIS NORMANDIE', r'SAPN|S A P N'),
    ('COFIROUTE', r'\bCOFIROUTE\b|FINANCIERE ET INDUSTRIELLE DES AUTOROUTES|INDUSTRIELLE ET FINANCIERE DES AUTOROUTES|^CIE FINANCIERE DES AUTOROUTES$', None),
    ('ALIS', r'AUTOROUTE DE LIAISON SEINE SARTHE', r'ALIS'),
    ('SFTRF', r'FRANCAISE (DU )?TUNNEL ROUTIER D[EU] FREJUS', r'SFTRF'),
    ('ATMB', r'AUTOROUTES? ET TUNNEL DU MONT BLANC', r'ATMB'),
    ("A'LIENOR", None, r'A LIENOR'), ('ARCOUR', None, r'ARCOUR'), ('ATLANDES', None, r'ATLANDES'), ('ATOSCA', None, r'ATOSCA'),
    ('CEVM', r'EIFFAGE (DU )?VIADUC (DE )?MILLAU', r'CEVM'), ('ADELAC', None, r'ADELAC'), ('ALBEA', None, r'ALBEA'),
    ('ALICORNE', None, r'ALICORNE'), ('ALIAE', None, r'ALIAE'), ('ARCOS', None, r'ARCOS'),
]
FORMES_DE_SIGLE = {'', 'SA', 'SAS', 'SEM', 'STE', 'ETAT', 'AUPM'}
PAS_SOCIETE = re.compile(r'COMITE|SYNDICAT|ASSOCIATION|BORD D AUTOROUTE|RESTAURANT|HOTEL|STATION|^SCI\b|INDIVISAIRES')


def simple(s):
    s = ''.join(c for c in unicodedata.normalize('NFD', (s or '').upper()) if not unicodedata.combining(c))
    return re.sub(r'[^A-Z0-9]+', ' ', s).strip()


def decision(denomination, forme=''):
    """'etat', 'autre service' (État, mais sans route), le nom court d'une société d'autoroute, ou None."""
    n = simple(denomination)
    f = simple(forme)
    if f in ('SCI', 'GFA', 'COME', 'ASS'):
        return None
    if ETAT_SEUL.search(n):
        return 'autre service' if f == 'EE' else 'etat'      # EE : État étranger
    for court, long in ABREGES:
        n = re.sub(court, long, n)
    if (DE_L_ETAT.search(n) and (n != 'SERVICE DES AUTOROUTES' or f == 'ETAT')) or 'INCONNU' in n:
        return 'etat' if ROUTES.search(n) and not SANS_ROUTE.search(n) else 'autre service'
    if PAS_SOCIETE.search(n):
        return None
    for nom, longue, sigle in SOCIETES:
        if (longue and re.search(longue, n)) or (sigle and f in FORMES_DE_SIGLE and re.fullmatch(sigle, n)):
            return nom
    return None


def classer(titulaires):
    """Ce qu'est une parcelle d'après tous ses titulaires [(dénomination, forme)] : 'etat', un nom de société, ou None."""
    d = {decision(*t) for t in titulaires} - {None}
    if 'autre service' in d:
        return None
    if 'etat' in d:
        return 'etat'
    return sorted(d)[0] if d else None


def du_portail(voulus, annee):
    """(dép., millésime, {idu: [(dénomination, forme)]}) pour chaque département, lu au fil du téléchargement."""
    millesime, zips = pm.archives(annee)
    for _, url in zips:
        for m in pm.repertoire(url):
            dep = pm.dep_du_membre(m['nom'])
            if dep not in voulus:
                continue
            parcelles, entete = {}, True
            for ligne in pm.lignes_du_membre(url, m):
                if not ligne:
                    continue
                c = next(csv.reader([ligne], delimiter=';'))
                if entete or len(c) < 24:
                    entete = False
                    continue
                t = (re.sub(r'\s+', ' ', c[23]).strip(), c[22].strip(), c[20].strip()[:1])
                if decision(*t[:2]) or t[2] == '1':      # le reste n'est même pas gardé en mémoire
                    parcelles.setdefault(pm.idu_de(c[0], c[2], c[4], c[5], c[6]), set()).add(t)
            yield dep, millesime, parcelles


def du_precalcul(deps):
    for dep in deps:
        parcelles, millesime = {}, None
        for f in sorted(glob.glob(os.path.join(pm.SORTIE_DEFAUT, dep, '*.json'))):
            d = json.load(open(f, encoding='utf-8'))
            millesime = d['millesime']
            for idu, l in d['parcelles'].items():
                parcelles[idu] = {(p[0], p[2], p[3]) for p in (d['proprietaires'][e if isinstance(e, int) else e[0]] for e in l)}
        yield dep, millesime, parcelles


def ecrire(sortie, dep, millesime, parcelles, revue):
    etat, societes = {}, {}
    for idu, titulaires in sorted(parcelles.items()):
        q = classer([t[:2] for t in titulaires])
        for t in titulaires:
            if t[2] == '1' or decision(*t[:2]):
                revue[(dep, simple(t[0]), t[1], decision(*t[:2]) or '-')] += 1
        if q:
            (etat if q == 'etat' else societes.setdefault(q, {})).setdefault(idu[2:5], {}).setdefault(idu[5:10], []).append(int(idu[10:]))
    r = {'source': f'DGFiP, parcelles des personnes morales, situation au 1er janvier {millesime} (Licence Ouverte 2.0) : '
                   'numéros des parcelles de l’État et des sociétés d’autoroute seulement',
         'millesime': millesime, 'dep': dep, 'mentions': MENTIONS, 'etat': etat, 'societes': dict(sorted(societes.items()))}
    os.makedirs(sortie, exist_ok=True)
    f = os.path.join(sortie, f'{dep}.json')
    with open(f, 'w', encoding='utf-8') as s:
        json.dump(r, s, ensure_ascii=False, separators=(',', ':'))
    n = lambda d: sum(len(v) for c in d.values() for v in c.values())  # noqa: E731
    print(f'  {dep} : État {n(etat)}, ' + ', '.join(f'{k} {n(v)}' for k, v in societes.items()) + f' ; {os.path.getsize(f) / 1e3:.0f} ko', flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--departements', nargs='*', default=[])
    ap.add_argument('--soumis', action='store_true')
    ap.add_argument('--depuis-precalcul', nargs='*', default=[])
    ap.add_argument('--annee', type=int)
    ap.add_argument('--sortie', default=SORTIE_DEFAUT)
    ap.add_argument('--revue')
    a = ap.parse_args()
    if a.soumis:
        arretes = json.load(open(os.path.join(ICI, '..', 'donnees', 'arretes.json'), encoding='utf-8'))['departements']
        a.departements = [d for d, f in arretes.items() if f['soumis'] in ('oui', 'partiel')]
    revue = collections.Counter()
    for dep, millesime, parcelles in du_precalcul(a.depuis_precalcul):
        ecrire(a.sortie, dep, millesime, parcelles, revue)
    if a.departements:
        for dep, millesime, parcelles in du_portail(set(a.departements), a.annee):
            ecrire(a.sortie, dep, millesime, parcelles, revue)
    faits = sorted(os.path.basename(f)[:-5] for f in glob.glob(os.path.join(a.sortie, '*.json')) if not f.endswith('index.json'))
    with open(os.path.join(a.sortie, 'index.json'), 'w', encoding='utf-8') as s:
        json.dump({'departements': faits}, s)
    if a.revue:
        with open(a.revue, 'w', encoding='utf-8') as s:
            s.writelines(f'{v}\t' + '\t'.join(k) + '\n' for k, v in revue.most_common())


if __name__ == '__main__':
    main()
