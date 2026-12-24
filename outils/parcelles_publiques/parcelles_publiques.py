#!/usr/bin/env python3
"""Parcelles des personnes publiques, un petit fichier par commune, pour la carte du domaine public (modules/aot/carte.html).

Source : DGFiP, « Fichiers des locaux et des parcelles des personnes morales » (data.economie.gouv.fr), fichier des
parcelles, Licence Ouverte 2.0, un millésime par an (situation au 1er janvier). Trois archives ZIP (environ 425 Mo en
tout), un CSV « ; » UTF-8 par département (PM_<aa>_NB_<dep>.csv), une ligne par subdivision fiscale et par droit.

Le programme n'appelle pas le réseau : il lit les archives déjà téléchargées, département par département, en flux
(rien de décompressé sur le disque). Bibliothèque standard seule. Marche à suivre : LISEZ-MOI.md de ce dossier.

    python3 -I parcelles_publiques.py --archives DOSSIER --sortie DOSSIER [--departements 13 84]
    python3 -I parcelles_publiques.py --sortie DOSSIER --archiver parcelles-publiques-2026.tar.gz

Un département déjà fait est sauté (son état est dans <sortie>/../<sortie>.etat/) ; --refaire le recommence.

Sortie : <sortie>/<dep>/<insee>.json
    {"f": 1, "m": 2026, "i": "84089", "l": 5,
     "p": [["COMMUNE DE PERTUIS", "218400893", "C"], …],
     "t": {"0": "000AB1-4,7 000AC12", "1,2G": "000BD5"}}
  p : personnes publiques [dénomination, SIREN (vide s'il n'est pas un vrai SIREN), groupe] ; groupes : voir GROUPES.
  t : titulaires → parcelles. Clé : rangs dans p, séparés par des virgules, suivis du code du droit s'il n'est pas « P »
      (propriétaire). Valeur : par section, un code de l caractères (préfixe et section ; à Marseille, Lyon et Paris le
      code de l'arrondissement devant, l = 8), puis les numéros, en suites (« 1-4 » = 1, 2, 3, 4).
  L'identifiant de parcelle du Parcellaire Express de l'IGN est : i (ou ses deux premiers caractères si l = 8), le code
  de section, le numéro sur 4 chiffres.
et <sortie>/index.json : millésime, source, licence, comptes par département.

Seules les PERSONNES PUBLIQUES entrent (fonction groupe_public). Aucune personne physique, aucune société, aucun
organisme HLM, aucune association syndicale ou foncière, aucun établissement du culte.
"""

import argparse
import csv
import glob
import gzip
import hashlib
import importlib.util
import io
import json
import os
import re
import shutil
import sys
import tarfile
import time
import zipfile
from datetime import date

# La règle « aucun nom de personne physique » est celle du module de débroussaillement, qui lit le même fichier.
sys.dont_write_bytecode = True   # pas de __pycache__ à côté des fichiers publiés
_regle = importlib.util.spec_from_file_location('personnes_morales', os.path.join(os.path.dirname(os.path.abspath(__file__)), *(
    '../../site/modules/debroussaillement/outils/personnes_morales.py'.split('/'))))
personnes = importlib.util.module_from_spec(_regle)
_regle.loader.exec_module(personnes)

FORMAT = 1
PAGE = 'https://data.economie.gouv.fr/explore/dataset/fichiers-des-locaux-et-des-parcelles-des-personnes-morales/'
LICENCE = 'Licence Ouverte 2.0 (Etalab)'
ARRONDISSEMENTS = {'13': (201, 216, '13055'), '69': (381, 389, '69123'), '75': (101, 120, '75056')}
GROUPES = {'C': 'Commune', 'I': 'Intercommunalité', 'D': 'Département', 'R': 'Région', 'E': 'État',
           'A': 'Autre établissement public', 'S': 'Section de commune'}

# --- Personnes publiques : code de la forme juridique (nomenclature de l'Insee, colonne « Forme juridique ») ------------
CODES = {}
for lettre, codes in {
    'E': '7111 7112 7113 7120 7150 7160 7171 7172 7179 7190',
    'R': '7230',
    'D': '7220',
    'C': '7210 7225 7312 7361 7362',             # commune, Saint-Martin et Saint-Barthélemy, commune associée, CCAS, caisse des écoles
    'S': '7313',                                 # section de commune : personne publique, gérée par la commune
    'I': '7340 7343 7344 7345 7346 7347 7348 7349 7353 7354 7355 7356 7357 7367',
    # EPIC, régies, institutions interdépartementales, hôpitaux, EHPAD, SDIS, consulaires, EPA, GIP
    'A': '4110 4120 4130 4140 4150 7331 7351 7352 7364 7365 7366 7372 7373 7378 7379 7381 7382 7383 7384 7385 7389 7410 7450 7470',
}.items():
    for c in codes.split():
        CODES[c] = lettre
# Formes sans code sûr (« autre collectivité », « autre personne de droit administratif », « non identifiée ») : la
# dénomination décide, et elle seule. Tout ce qu'elle ne reconnaît pas est écarté.
CODES_PAR_NOM = {'7229', '7490', '7510', '9900'}

# Jamais publics, quelle que soit la forme : indivisions, successions, copropriétés, associations, HLM, cultes, personnes.
EXCLUS = re.compile(
    r"COPROP|CO PROP|\bCOPR\b|\bCOPRO|(?<!BIENS )INDIVI|(?<!BIENS )\bINDIV?\b|SUCCESSI|\bSUCC\b|HERITIER|\bHOIR(IE|S)\b|AYANTS? DROIT|\bCOP DE\b|COMPTABLE M\b|CONSORTS|\bCTS\b|PATRIMOINES PRIVES|"
    r"ASSOC(?!IEE)|^ASS\b|\bASL\b|^A S L\b|^ASA\b|\bAFUL?\b|^AFR\b|\bSYNDIC\b(?! (INTER|MIXTE))|SYNDICS|LOTISS|PROPRIETAIRE|USAGERS|RIVERAINS|"
    r"(?<!CHARENTE )(?<!CHTE )\bMME\b|\bMLLE\b|(?<!BOURG )\bMADAME\b|MONSIEUR|\bMR\b|\bEPOUX\b|\bEPX\b|(?<!DE LA )\bVEUVE\b|\bVVE\b|PAROISSE|EGLISE EVANG|"
    r"\bH ?L ?M\b|HABITAT\b|\bOPH\b|\bOPAC\b|LOYER MODERE|FABRIQUE DE L EGLISE|CONSISTOIRE|PRESBYTERAL|^ORDRE |DE L ORDRE\b|SECOURS POPULAIRE|"
    r"\bASS SYND|\bPROP\b|^(SNCF|LA POSTE|GAZ DE FRANCE)\b|\bSCI\b|\bGFA\b|GROUPEMENT F|PORTUGAL|SOCIETE SERVICE|(?<!COMMISSION )(?<!UNION )\bSYNDICALE\b")
# Un titulaire sans numéro SIREN a une forme juridique souvent fausse (sociétés, notaires, États étrangers et même
# particuliers sous « État » ou « commune ») : sa dénomination doit dire elle-même qu'il est public.
PRIVES = re.compile(
    r"\b(SARL|EURL|SASU?|SCEA|SCPI?|SNC|GAEC|GAEG|EARL|GFR|CUMA|ETUDE|MAITRE|NOTAIRES?|NOTARIALE|CABINET|GERANCE|IMMOBILIER|AGENCE IMMO\w*|TUTELLE|MJPM|MANDATAIRE|FONCIA|"
    r"COOP|COOPERATIVES?|AMICALE|CLUB|CAMPING|FEDERATION|FONDATION|MUTUELLE|MUTUALITE|CONGREGATION|COMPAGNIE|CIE|ORPHELINAT|ABBAYE|DIOCESE|DIOCESAINE?|SOEURS|EGLISE|"
    r"EVANGELIQUE|PROTESTANTE?|COPRIET\w*|COPOPR\w*|PARCELLES?|REPUBLIQUE(?! FRANCAISE)|ROYAUME|AMBASSADE|CONSULAT|ETATS UNIS|"
    r"EDF|ERDF|ENEDIS|GDF|GRDF|ELECTRICITE DE FRANCE|GAZ DE FRANCE|FRANCE TELECOM|SNCF|CHEMINS? DE FER|LA POSTE|GROUPEMENT (AGRI|PAST|FONC)\w*)\b|"
    r"\bS ?(C ?(I|P|A)|A ?R ?L)\b|^S A\b|\bS A$|\bG ?A ?E ?[CG]\b|^GF\b|^SC\b|^AS\b")
SOCIETES = re.compile(r"\bSOCIETES?\b|\bSTES?\b(?! (MARIE|ANNE|CROIX|FOY|COLOMBE|GENEVIEVE|CATHERINE|SUZANNE|MARGUERITE|HELENE))")
MOTS_PUBLICS = re.compile(
    r"\b(COMMUN(E|ES|AL|ALE|AUX|AUTE)|CNE|VILLE|MAIRIE|MUNICIPAL\w*|CCAS|C C A S|CIAS|ACTIONS? SOCIALES?|AIDE SOCIALE|ETAT|MINIS\w*|DOMAINES|DOMANIALES?|DOMANIAL|DNID|"
    r"DIRECTION|DIR|DIRIF|DIRCO|DIRCE|DIRSO|DGAC|DGITM|DGGN|DDE|D D E|DDTM?|DDAF|DEAL|DREAL|DRIEA\w*|DRIRE|DRAC|DRAAF|DRFIP|DDFIP\d*|DREIA|SERVICE LOCAL DU DOMAINE|PREFECTURE|SOUS PREFECTURE|TRIBUNAL|COUR D APPEL|"
    r"DEPARTEMENT|DEPARTEMENTALE?S?|CONSEIL (GENERAL|REGIONAL)|COLLECTIVITE|REGIONS?|REGIONALE?|SYND|SYNDICAT|SYNDIC (?:INTER\w*|MIXTE)|SIVOM\w*|S I V O M|SIVU|SIVOS|SIAEP|SIAE|SIEP|SICTOM|SMICTOM|SITOM|SYDOM|SMITOM|SI|SM|CC|CA|CU|"
    r"METROPOLE|METROPOLITAINE?|AGGLO\w*|DISTRICT|EPTB|SECTION|HABITANTS|HOPITAL|HOPITAUX|HOSPITALIERE?|HOSPICES?|EHPAD|EPHAD|MAISON DE RETRAITE|SDIS|S D I S|ETABLISSEMENTS? PUBLICS?|ETS PUBLICS?|"
    r"OFFICE NATIONAL|ONF|UNIVERSITE|UNIVERSITAIRE|FACULTE|CROUS|IUFM|CREPS|LYCEE|COLLEGE|ECOLE NATIONALE|AGENCE DE L EAU|CONSERVATOIRE|LITTORAL|REGIE|CHAMBRE (DE|D) (COMMERCE|AGRICULTURE|METIERS)|CCI|"
    r"PARC (NATUREL|NATIONAL|REGIONAL)|INSTITUT (?:NATIONAL|FRANCAIS)|MUSEE|SUP AGRO|EPAD|AP HP|VOIES? NAVIGABLES?|VNF|PONTS ET CHAUSSEES|PHARES ET BALISES|PORT AUTONOME|PORT MARITIME|GENDARMERIE|POLICE|ARMEES?|ARMEMENT|DEFENSE|MINDEF|MILITAIRES?|USID|GENIE|"
    r"CAISSE DES ECOLES|TRESOR|FINANCES PUBLIQUES|ACADEMIE|RECTORAT|EDUCATION NATIONALE|SAPEURS POMPIERS|INCENDIE|METEO FRANCE|BRGM|RECHERCHES GEOLOGIQUES|IGN|ENERGIE ATOMIQUE|EPAMARNE|GRAND PARIS AMENAGEMENT|CEREMA|MUSEUM|MONUMENTS NATIONAUX|CENTRE NATIONAL|CENTRE DE DETENTION|SERVICE (DE |DE LA )?NAVIGATION|SERVICE MARITIME|SERVICE DES AUTOROUTES|VOIES NAVIGUABLES|COMMISSION SYNDICALE|HAMEAU|PUBLICS?|PUBLIQUES?)\b|"
    r"^COMM? (DE|D)\b|REGIME FORESTIER")
NOMS = [(lettre, re.compile(motif)) for lettre, motif in (
    ('E', r"^(L )?ETAT\b|^MINIST|^MINIS (?!TE)|^MIN DE L|^MEDDE\b|FRANCE DOMAINE|\bSERVICES? (DES? |DU )DOMAINES?\b|^DOMAINE PUBLIC MARITIME|"
          r"^DIR(ECTION)? (DEP|REG|INTERDEP|INTERREG|GENERALE|DES ROUTES|EST\b|OUEST\b|NORD\b|SUD\b|MED|CENTRE EST|CENTRE OUEST|ATLANTIQUE|MASSIF CENTRAL|ILE DE FR)|"
          r"^DIRECTION DE L EQUIPEMENT|^SERVICE DES PONTS ET CHAUSSEES|^PONTS ET CHAUSSEES|^DREAL\b|^DRIEA|^DRIEAT|^DRE\b|^DRIRE\b|^DIREN\b|^DIRIF\b|^DIRSO\b|^DIRMED\b|^DIRO\b|^DIRNO\b|^DIRCE\b|^DIRCO\b|^DIRMC\b|"
          r"^DDTM?\b|^DDEA?\b|^DDAF\b|^DRAF\b|^DRAC\b|^DDFIP\b|^DRFIP\b|^PREFECTURE\b|^SECRETARIAT GENERAL POUR L ADMINISTRATION DU M"),
    ('S', r"^SECTIONS? (DE|D|DU|DES)\b|^(LES )?HABITANTS (DE LA SECTION|DE|D|DU|DES)\b"),
    ('C', r"^(LA )?(COMMUNE|VILLE|MAIRIE) (DE|D|DU|DES)\b|^COMMUNE ASSOCIEE\b|^(LE )?C(ENTRE|TRE) COM(MUNAL)? (D )?ACTIONS? SOC|^CCAS\b|^BUREAU D AIDE SOCIALE\b"),
    ('D', r"^(LE )?DEPARTEMENT (DE|D|DU|DES|REGION DE MAYOTTE)\b(?! ETUDE)|^CONSEIL (GENERAL|DEPARTEMENTAL|DEPARTMENTALE?) (DE|D|DU|DES)\b|^COLLECTIVITE (DE CORSE|EUROPEENNE D ALSACE)|"
          r"^COLLECTIVITE TERRITORIALE DE (MARTINIQUE|GUYANE)"),   # elles tiennent aussi les compétences (et les routes) du département
    ('R', r"^(LA )?REGION (?!PARISIENNE)|^CONSEIL REGIONAL\b"),
    ('I', r"^(LA |LE |L )?((CCOM )?COMMUNAUTE (DE COM|DES COM|D AGGLO|DE L AGGLO|AGGLO|COM|URBAINE)|AGGLOMERATION DE|METROPOLE (DE|D|DU|NICE|AIX|ROUEN|EURO)|EUROMETROPOLE|"
          r"SYND(ICAT)? (MIXTE|INTERCO|INTERC\b|INTERDEP|INTER COM|DEPARTEMENTAL D (E|A)|DEPARTEMENTAL DE L ENERGIE|D ?ELECTRI|D ENERGIE|D ADDUCTION|D ASSAINISSEMENT|DES EAUX|DE COMMUNES|DES COMMUNES)|"
          r"SIVOM\b|SIVU\b|SIAEP\b|SMICTOM\b|SICTOM\b|SITOM\b|DISTRICT (DE|D|DU|URBAIN)\b)"),
    ('A', r"^(LE |L )?(ETABLISSEMENTS? PUBLIC|ETS PUBLIC|OFFICE NATIONAL|ONF\b|VOIES NAVIGABLES|SDIS\b|SERVICE DEPARTEMENTAL (D )?INCENDIE|SCE DEPARTEMENTAL INCENDIE|"
          r"CONSERVATOIRE DE L ESPACE LITTORAL|AGENCE DE L EAU|AGENCE DES ESPACES VERTS|HOSPICES CIVILS|CENTRE HOSPITALIER (REGIONAL|UNIVERSITAIRE|DEPARTEMENTAL|INTERCOMMUNAL)|INSTITUTION INTERDEP|CAISSE DES DEPOTS ET CONS)"),
)]


def normaliser(nom):
    return re.sub(r' +', ' ', re.sub(r'[^A-Z0-9 ]', ' ', nom.upper())).strip()


def nom_public(x):
    """Vrai si la dénomination normalisée x suffit à dire que le titulaire est une personne publique."""
    return any(motif.search(x) for _, motif in NOMS) or bool(
        MOTS_PUBLICS.search(x) and not PRIVES.search(x) and not SOCIETES.search(x))


# Avec un SIREN, la forme juridique suffit d'ordinaire ; elle est parfois fausse. Écartés après relecture à l'œil, dans le
# doute (empreinte de la dénomination, voir RELUES dans personnes_morales.py).
ECARTES = {'5192d90956a1'}


def sans_personne(nom):
    """« MAIRIE DE … PAR M … » : la dénomination s'arrête avant la personne. Les autres civilités sont dans EXCLUS."""
    return re.sub(r'[ ,(-]+(PAR|CHEZ) MM?\.? (?!LE MAIRE).*$', '', nom)


def nom_de_personne(nom):
    """Deux mots, dont un prénom, et rien de public : un particulier enregistré sous une forme publique."""
    mots = personnes.mots_de(nom)
    return personnes.empreinte(nom) in ECARTES or (
        len(mots) == 2 and any(map(personnes.est_prenom, mots)) and all(map(personnes.est_nom, mots)))


def groupe_public(code, groupe, nom, siren=''):
    """Lettre du groupe public (GROUPES) d'un titulaire, ou None. code : forme juridique ; groupe : « groupe de
    personne » de la DGFiP (peu fiable : il ne sert qu'à écarter les offices HLM, groupe 5, qui sont des EPIC)."""
    if not nom or (groupe == '5' and not code.startswith('7')):
        return None
    x = normaliser(nom)
    if EXCLUS.search(x) or (code not in CODES and code not in CODES_PAR_NOM):
        return None
    if not nom_public(x) and (not re.fullmatch(r'\d{9}', siren) or nom_de_personne(nom)):
        return None
    # La dénomination l'emporte quand elle est claire : « ETAT », « DEPARTEMENT DE… » sont parfois sous le code d'une commune.
    return next((lettre for lettre, motif in NOMS if motif.search(x)), CODES.get(code))


# --- Lecture des archives ---------------------------------------------------------------------------------------------------
def membres(dossier):
    """{département: (archive, nom du CSV)} et millésime, d'après les noms PM_<aa>_NB_<dep>.csv."""
    trouves, ans = {}, set()
    for chemin in sorted(glob.glob(os.path.join(dossier, '*.zip'))):
        with zipfile.ZipFile(chemin) as z:
            for info in z.infolist():
                m = re.search(r'PM_(\d\d)_NB_([0-9AB]{3})\.csv$', info.filename)
                if m:
                    dep = m.group(2) if m.group(2).startswith('97') else m.group(2)[:2]
                    trouves[dep] = (chemin, info.filename)
                    ans.add(2000 + int(m.group(1)))
    if len(ans) != 1:
        raise SystemExit(f'un seul millésime attendu dans {dossier} : {sorted(ans) or "aucun CSV"}')
    return trouves, ans.pop()


def lignes(chemin, nom):
    """Lignes utiles du CSV : (dep, commune, préfixe, section, plan, droit, siren, groupe, code, dénomination)."""
    with zipfile.ZipFile(chemin) as z, z.open(nom) as brut:
        lecteur = csv.reader(io.TextIOWrapper(brut, encoding='utf-8', newline=''), delimiter=';')
        entete = next(lecteur)
        if len(entete) != 24 or not entete[23].startswith('Dénomination') or not entete[21].startswith('Forme juridique'):
            raise SystemExit(f'{nom} : en-tête inattendu ({len(entete)} colonnes) ; le format de la DGFiP a changé')
        for c in lecteur:
            if len(c) != 24:
                raise SystemExit(f'{nom} : ligne de {len(c)} colonnes')
            yield (c[0][:2], c[2].strip().rjust(3, '0'), c[4].strip().rjust(3, '0'), c[5].strip().upper().rjust(2, '0'),
                   c[6].strip().rjust(4, '0'), c[17].strip()[:1], c[19].strip(), c[20].strip()[:1], c[21].strip(),
                   re.sub(r'\s+', ' ', c[23]).strip())


def commune_de(dep, com):
    """Code INSEE de la commune ; Marseille, Lyon et Paris regroupent leurs arrondissements, comme le Parcellaire Express."""
    a = ARRONDISSEMENTS.get(dep)
    return a[2] if a and com.isdigit() and a[0] <= int(com) <= a[1] else dep + com


# --- Écriture compacte ------------------------------------------------------------------------------------------------------
def suites(numeros):
    """[1, 2, 3, 4, 7] → « 1-4,7 »."""
    morceaux, debut, avant = [], None, None
    for n in sorted(numeros):
        if avant is not None and n == avant + 1:
            avant = n
            continue
        if debut is not None:
            morceaux.append(f'{debut}-{avant}' if avant > debut else str(debut))
        debut = avant = n
    if debut is not None:
        morceaux.append(f'{debut}-{avant}' if avant > debut else str(debut))
    return ','.join(morceaux)


def compacter(insee, parcelles, millesime):
    """parcelles : {(arrondissement ou '', préfixe + section, numéro): [(dénomination, siren, groupe, droit), …]}."""
    personnes, rangs, par_titulaires = [], {}, {}
    for cle, titulaires in sorted(parcelles.items()):
        ecrits = []
        for nom, siren, groupe, droit in titulaires:
            k = (nom, siren, groupe)
            if k not in rangs:
                rangs[k] = len(personnes)
                personnes.append(list(k))
            ecrits.append(f'{rangs[k]}{"" if droit == "P" else droit}')
        par_titulaires.setdefault(','.join(ecrits), {}).setdefault(cle[0] + cle[1], []).append(cle[2])
    longueur = {len(s) for sections in par_titulaires.values() for s in sections}
    if len(longueur) != 1:
        raise SystemExit(f'{insee} : codes de section de longueurs différentes {longueur}')
    return {'f': FORMAT, 'm': millesime, 'i': insee, 'l': longueur.pop(), 'p': personnes,
            't': {k: ' '.join(s + suites(n) for s, n in sections.items()) for k, sections in par_titulaires.items()}}


def developper(fichier):
    """L'inverse de compacter, pour les contrôles : {idu: [(dénomination, siren, groupe, droit), …]}."""
    debut = fichier['i'] if fichier['l'] == 5 else fichier['i'][:2]
    sortie = {}
    for cle, texte in fichier['t'].items():
        titulaires = []
        for t in cle.split(','):
            m = re.fullmatch(r'(\d+)([A-Z]?)', t)
            titulaires.append((*fichier['p'][int(m.group(1))], m.group(2) or 'P'))
        for morceau in texte.split(' '):
            section, nums = morceau[:fichier['l']], morceau[fichier['l']:]
            for suite in nums.split(','):
                a, _, b = suite.partition('-')
                for n in range(int(a), int(b or a) + 1):
                    sortie[f'{debut}{section}{n:04d}'] = titulaires
    return sortie


def lire_departement(chemin, nom):
    """→ ({insee: parcelles publiques}, comptes). L'ordre des titulaires est celui du fichier de la DGFiP."""
    communes, comptes = {}, {'lignes': 0, 'lignes_publiques': 0, 'toutes_communes': set()}
    connus = {}
    for dep, com, pre, sec, plan, droit, siren, groupe, code, denom in lignes(chemin, nom):
        denom = sans_personne(denom)
        comptes['lignes'] += 1
        insee = commune_de(dep, com)
        comptes['toutes_communes'].add(insee)
        k = (code, groupe, denom, siren)
        if k not in connus:
            connus[k] = groupe_public(*k)
        g = connus[k]
        if not g:
            continue
        if not re.fullmatch(r'\d{3}', pre) or not re.fullmatch(r'[0-9A-Z]{2}', sec) or not re.fullmatch(r'\d{4}', plan):
            raise SystemExit(f'{nom} : référence de parcelle inattendue {(dep, com, pre, sec, plan)}')
        comptes['lignes_publiques'] += 1
        cle = ('' if insee == dep + com else com, pre + sec, int(plan))
        t = (denom, siren if re.fullmatch(r'\d{9}', siren) else '', g, droit)
        titulaires = communes.setdefault(insee, {}).setdefault(cle, [])
        if t not in titulaires:
            titulaires.append(t)
    return communes, comptes


def produire(dossier, sortie, voulus, refaire):
    trouves, millesime = membres(dossier)
    etat = os.path.normpath(sortie) + '.etat'
    os.makedirs(etat, exist_ok=True)
    for dep in sorted(trouves):
        if voulus and dep not in voulus:
            continue
        note = os.path.join(etat, f'{dep}.json')
        if os.path.exists(note) and not refaire:
            continue
        libre = shutil.disk_usage(etat).free
        if libre < 8.1 * 2 ** 30:
            raise SystemExit(f'disque : {libre / 2 ** 30:.2f} Go libres, arrêt avant le plancher de 8 Go')
        t0 = time.time()
        communes, comptes = lire_departement(*trouves[dep])
        cible = os.path.join(sortie, dep)
        shutil.rmtree(cible, ignore_errors=True)
        os.makedirs(cible)
        octets, groupes = 0, {g: 0 for g in GROUPES}
        for insee, parcelles in sorted(communes.items()):
            for titulaires in parcelles.values():
                groupes[next((t for t in titulaires if t[3] == 'P'), titulaires[0])[2]] += 1
            brut = json.dumps(compacter(insee, parcelles, millesime), ensure_ascii=False, separators=(',', ':')).encode()
            with open(os.path.join(cible, f'{insee}.json'), 'wb') as s:
                s.write(brut)
            octets += len(brut)
        sans = sorted(comptes['toutes_communes'] - set(communes))
        r = {'communes': len(communes), 'parcelles': sum(map(len, communes.values())), 'groupes': groupes, 'octets': octets,
             'lignes': comptes['lignes'], 'lignes_publiques': comptes['lignes_publiques'], 'communes_sans_parcelle_publique': sans}
        with open(note, 'w', encoding='utf-8') as s:
            json.dump(r, s, ensure_ascii=False)
        print(f'{dep} : {r["communes"]} communes, {r["parcelles"]} parcelles, {octets / 1e6:.2f} Mo, {time.time() - t0:.0f} s', flush=True)
    faits = {f[:-5]: json.load(open(os.path.join(etat, f), encoding='utf-8')) for f in sorted(os.listdir(etat)) if f.endswith('.json')}
    index = {'format': FORMAT, 'millesime': millesime, 'extrait_le': date.today().isoformat(), 'licence': LICENCE, 'page': PAGE,
             'source': 'DGFiP, Fichiers des locaux et des parcelles des personnes morales (fichier des parcelles), '
                       f'situation au 1er janvier {millesime} ; personnes publiques seulement', 'groupes': GROUPES,
             'departements': {d: {k: r[k] for k in ('communes', 'parcelles', 'groupes', 'octets')} for d, r in faits.items()}}
    with open(os.path.join(sortie, 'index.json'), 'w', encoding='utf-8') as s:
        json.dump(index, s, ensure_ascii=False, indent=1)
    print(f'{len(faits)} départements, {sum(r["communes"] for r in faits.values())} communes, '
          f'{sum(r["parcelles"] for r in faits.values())} parcelles, {sum(r["octets"] for r in faits.values()) / 1e6:.1f} Mo')


# --- Archive pour la publication --------------------------------------------------------------------------------------------
def archiver(sortie, archive):
    """tar.gz de tout le dossier, avec _archive.json (date, nombre de fichiers) à la racine et la somme dans
    <archive>.sha256. Ordre trié et date fixe : deux archives des mêmes fichiers sont identiques."""
    fichiers = sorted(os.path.relpath(os.path.join(r, f), sortie) for r, _, fs in os.walk(sortie) for f in fs
                      if f.endswith('.json') and f != '_archive.json')
    if 'index.json' not in fichiers:
        raise SystemExit(f'rien à archiver dans {sortie} (index.json absent)')
    index = json.load(open(os.path.join(sortie, 'index.json'), encoding='utf-8'))
    octets = sum(os.path.getsize(os.path.join(sortie, f)) for f in fichiers)
    jour = f'{index["millesime"]}-01-01'
    manifeste = json.dumps({'format': FORMAT, 'date': jour, 'fichiers': len(fichiers), 'octets': octets, 'genere': index['extrait_le'],
                            'mentions': f'{index["source"]}, {LICENCE}'}, ensure_ascii=False).encode()
    instant = int(time.mktime(time.strptime(jour, '%Y-%m-%d')))

    def fiche(nom, taille):
        t = tarfile.TarInfo(nom)
        t.size, t.mtime, t.mode = taille, instant, 0o644
        return t
    with open(archive + '.part', 'wb') as brut, gzip.GzipFile(fileobj=brut, mode='wb', compresslevel=9, mtime=instant) as g, \
            tarfile.open(fileobj=g, mode='w', format=tarfile.USTAR_FORMAT) as t:
        t.addfile(fiche('_archive.json', len(manifeste)), io.BytesIO(manifeste))
        for f in fichiers:
            with open(os.path.join(sortie, f), 'rb') as src:
                t.addfile(fiche(f, os.path.getsize(os.path.join(sortie, f))), src)
    os.replace(archive + '.part', archive)
    h = hashlib.sha256()
    with open(archive, 'rb') as f:
        for bloc in iter(lambda: f.read(1 << 20), b''):
            h.update(bloc)
    with open(archive + '.sha256', 'w') as f:
        f.write(f'{h.hexdigest()}  {os.path.basename(archive)}\n')
    print(f'{archive} : {len(fichiers)} fichiers, {octets / 1e6:.1f} Mo bruts, {os.path.getsize(archive) / 1e6:.1f} Mo, sha256 {h.hexdigest()}')


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--archives', help='dossier des trois ZIP de la DGFiP')
    p.add_argument('--sortie', required=True)
    p.add_argument('--departements', nargs='*', default=[])
    p.add_argument('--refaire', action='store_true')
    p.add_argument('--archiver', metavar='FICHIER.tar.gz')
    a = p.parse_args()
    if a.archives:
        os.makedirs(a.sortie, exist_ok=True)
        produire(a.archives, a.sortie, {d.upper().rjust(2, '0') for d in a.departements}, a.refaire)
    if a.archiver:
        archiver(a.sortie, a.archiver)
    if not a.archives and not a.archiver:
        p.error('--archives ou --archiver attendu')


if __name__ == '__main__':
    main()
