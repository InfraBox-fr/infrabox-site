"""Textes de DiaLog rendus publiables : nom de voie, portion visée, n° de l'arrêté, véhicules et exceptions.

DiaLog publie des textes LIBRES (titre de l'arrêté, libellé d'une emprise dessinée, exceptions) : ils peuvent nommer un
demandeur, une entreprise ou une adresse. Rien n'en est repris tel quel. Deux principes :
  - on ne garde que ce qu'on RECONNAÎT (un nom de voie qui commence par un type de voie, une route et ses points de repère,
    une exception d'une liste fermée) ; le reste est remplacé par un mot neutre, jamais recopié ;
  - aucun n° de maison : une emprise bornée par un n° devient « une partie de la voie », sans dire laquelle (la carte, elle,
    montre l'emprise exacte publiée par DiaLog).
Sans réseau, sans dépendance. Essais : outils/arretes/tests/test_dialog.py.
"""
import os
import re
import sys
import unicodedata

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import personnes  # noqa: E402
import pr as P  # noqa: E402

SANS_NOM = 'Voie sans nom dans DiaLog'
ZONE_SANS_NOM = 'Zone dessinée dans DiaLog'

# Types de voie reconnus, forme lue → forme écrite. L'ordre compte (le plus long d'abord).
TYPES = [
    (r'rond[- ]?points?', 'Rond-point'), (r'rd[- ]?pt', 'Rond-point'), (r'rp', 'Rond-point'), (r'lieu[- ]?dit', 'Lieu-dit'), (r'ldt', 'Lieu-dit'), (r'giratoire', 'Giratoire'), (r'carrefour', 'Carrefour'), (r'[ée]changeur', 'Échangeur'),
    (r'bretelle', 'Bretelle'), (r'chauss[ée]e', 'Chaussée'), (r'avenue', 'Avenue'), (r'ave?\.?', 'Avenue'), (r'boulevard', 'Boulevard'), (r'b(?:ou)?l?v?d\.?', 'Boulevard'),
    (r'ruelle', 'Ruelle'), (r'rle', 'Ruelle'), (r'rue', 'Rue'), (r'place', 'Place'), (r'pl\.?', 'Place'), (r'placette', 'Placette'), (r'all[ée]es?', 'Allée'), (r'all\.?', 'Allée'),
    (r'route', 'Route'), (r'rte\.?', 'Route'), (r'chemin(?:\s+(?:rural|vicinal|communal))?', 'Chemin'), (r'che?m?\.?', 'Chemin'), (r'impasse', 'Impasse'), (r'imp\.?', 'Impasse'),
    (r'quai', 'Quai'), (r'cours', 'Cours'), (r'crs', 'Cours'), (r'square', 'Square'), (r'squ?\.?', 'Square'), (r'passage', 'Passage'), (r'pass\.?', 'Passage'), (r'sentier', 'Sentier'), (r'sente', 'Sente'),
    (r'esplanade', 'Esplanade'), (r'esp\.?', 'Esplanade'), (r'promenade', 'Promenade'), (r'prom\.?', 'Promenade'), (r'mail', 'Mail'), (r'faubourg', 'Faubourg'), (r'fbg?\.?', 'Faubourg'), (r'mont[ée]e', 'Montée'), (r'mte', 'Montée'),
    (r'traverse', 'Traverse'), (r'venelle', 'Venelle'), (r'ven', 'Venelle'), (r'r[ée]sidence', 'Résidence'), (r'lotissement', 'Lotissement'), (r'lot\.?', 'Lotissement'), (r'hameau', 'Hameau'),
    (r'cit[ée]', 'Cité'), (r'voie', 'Voie'), (r'pont', 'Pont'), (r'passerelle', 'Passerelle'), (r'tunnel', 'Tunnel'), (r'viaduc', 'Viaduc'), (r'parking', 'Parking'), (r'pkg', 'Parking'), (r'parvis', 'Parvis'),
    (r'rocade', 'Rocade'), (r'p[ée]riph[ée]rique', 'Périphérique'), (r'autoroute', 'Autoroute'), (r'c[ôo]te', 'Côte'), (r'descente', 'Descente'), (r'escaliers?', 'Escalier'), (r'galerie', 'Galerie'), (r'village', 'Village'), (r'domaine', 'Domaine'), (r'quartier', 'Quartier'), (r'rambla', 'Rambla'),
    (r'porte', 'Porte'), (r'port', 'Port'), (r'clos', 'Clos'), (r'cour', 'Cour'), (r'villa', 'Villa'), (r'parc', 'Parc'), (r'jardin', 'Jardin'), (r'rampe', 'Rampe'), (r'r\.?', 'Rue'),
]
_TYPE = re.compile(r"(?<![\w'’-])(?:%s)(?=\s+(?:\S))" % '|'.join('(?P<t%d>%s)' % (i, m) for i, (m, _) in enumerate(TYPES)), re.I)
# « Ancien chemin de Cabris », « Petite rue Breitung », « Grande Rue » : l'adjectif fait partie du nom, c'est une autre voie sans lui.
_ADJ = r"(?:grand[e'’]?|petite?|ancien(?:ne)?|vieux|vieil(?:le)?|haute|basse|nouveau|nouvelle)"
_ADJ_AVANT = re.compile(r"(?<![\w'’-])(?<!partie )(%s)\s*$" % _ADJ, re.I)      # « partie haute rue Foch » n'est pas une « Haute Rue »
_ADJ_SEUL = re.compile(r"(?<![\w'’-])(%s)\s*-?\s*(rue|route|place|avenue|all[ée]e|chemin|voie)(?=\s*(?:$|[,;:()\[\]/–—]|\s-\s))" % _ADJ, re.I)
# Une voie communale désignée par son seul n° : « VC 7 », « voie communale n° 12 », « chemin rural n° 3 »
_VC = re.compile(r"(?<![\w'’-])(?P<q>V\.?C\.?|C\.?R\.?|voie\s+communale|chemin\s+(?:rural|vicinal|communal)|route\s+communale)\s*(?:n\s*[°ºo]\s*)?(?P<n>\d{1,4}[a-z]?)\b", re.I)
_ROUTE = re.compile(r"(?<![\w'’-])(?:(?P<e>E\d{2,4}-\d{2}[A-Z])|(?:\d{2,3}_)?(?P<l>R\.?\s?D\.?|R\.?\s?N\.?|C\.?\s?D\.?|route\s+d[ée]partementale|route\s+nationale|d[ée]partementale|D|N|A|M|R\.?\s?M\.?)\s*(?:n\s*[°ºo]\s*)?0*(?P<n>\d{1,4}(?:[A-Za-z]{1,2}\d{0,2})?))(?![\w])", re.I)

# Ce qui arrête un nom de voie : la suite décrit la portion, une adresse ou des circonstances.
_ARRET = re.compile(
    r"\s*(?:[,;:()\[\]/|+=]|\s[-–—]\s|–|—|\.\s|\"|«|»"
    r"|\b(?:du|au|aux|le|les|des?|et|à|a)?\s*n\s*[°º]|\bn[uú]m[ée]ros?\b|\bnum\b|\bentre\b|\bjusqu|\bdepuis\b|\bpartie\b|\btron[çc]on|\bsection\b|\bportion\b|\bau\s+droit|\bà\s+hauteur|\bhauteur\b|\bface\s+(?:à|au|a)\b|\ben\s+face"
    r"|\bdevant\b|\bderri[èe]re\b|\bà\s+(?:l['’]?\s*)?(?:angle|intersection|partir|proximit[ée]|c[ôo]t[ée])|\bangle\b|\bintersection\b|\bintersct|\bcôt[ée]s?\s+(?:pair|impair|droit|gauche|num|n\b)|\bcôtés?\s+(?:des?|du)\b|\bc[ôo]té(?:s|e)?\b|\bcot[ée]s?\s+(?:pair|impair|droit|gauche|num)|\bchez\b|\bsitu[ée]|\bsur\s+(?:\d|une|toute|la\s+(?:totalit|partie|commune)|le\s+(?:territoire|parking|trottoir))|\bdans\s+(?:sa|la|le|les)\b"
    r"|\bpour\b|\bpendant\b|\bsens\b|\bvers\b|\bdirection\b|\ben\s+(?:et\s+)?(?:hors\s+)?agglo|\bhors\s+agglo|\bcommune\b(?!\s+de\s+paris)|\bexception|\btemps\b|\btravaux\b|\btrottoir|\bd[ée]m[ée]nagement|\bemm[ée]nagement|\bstationnement\b|\bpiste\s+cyclable|\blieu[- ]?dit\b|\bpr[èe]s\b|\bsauf\b|\bcompris|\bincluse?\b|\bdit(?:e|s|es)?\b|\bou\b|\bpuis\b|\bavec\b|\bainsi\b|\bplaces?\s+(?:de\s+)?stationnement"
    r"|\bPR\b|\bPK\b|\bRD\s?\d|\bD\s?\d|\bau\s+niveau|\bniveau\b|\bsoit\b|\bparcelle|\bcadastr|\bpropri[ée]t[ée]|\br[ée]sidence\b|\bimmeuble|\bb[âa]timent|\bb[âa]t\b|\bmaison\b|\bmagasin|\brestaurant|\bcaf[ée]\b|\bsoci[ée]t[ée]|\bentreprise|\bSARL\b|\bSAS\b|\bSCI\b|\bEURL\b)", re.I)
# « Rue A et rue B », « Rue A du boulevard B à la place C » : le nom s'arrête au type de voie suivant.
_AUTRE_VOIE = re.compile(r"\s+(?:et\s+|de\s+(?:la\s+|l['’]\s*)?|du\s+|des\s+|à\s+(?:la\s+|l['’]\s*)?|au\s+|aux\s+|la\s+|le\s+|les\s+|l['’]\s*)?(?:rue|avenue|boulevard|bd|place|all[ée]es?|chemin|route|impasse|quai|cours|square|rond[- ]?point|giratoire|carrefour|passage|sentier|ruelle|esplanade|parking|faubourg|voie|pont)\b(?=\s|$)", re.I)
MOIS = r"(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)"
_CIVILITE = re.compile(r"\b(?:M|MM|Mr|Mme|Mmes|Mlle|Monsieur|Madame|Mademoiselle|Messieurs|Mesdames)\b\.?", re.I)
PETITS = {'de', 'du', 'des', 'la', 'le', 'les', 'et', 'à', 'au', 'aux', 'en', 'sur', 'sous', 'lès', 'lez', 'l', 'd', 'er', 'ème', 'bis', 'ter', 'dit', 'von', 'van'}


def sans_accents(s):
    return ''.join(c for c in unicodedata.normalize('NFKD', s) if not unicodedata.combining(c))


def casse(nom):
    """« RUE DU MOULIN BLANC » → « Rue du Moulin Blanc » ; un nom déjà en casse mêlée n'est pas touché, sauf l'initiale."""
    lettres = [c for c in nom if c.isalpha()]
    if not lettres:
        return nom
    if sum(c.isupper() for c in lettres) < 0.7 * len(lettres) and not nom.islower():
        return nom[0].upper() + nom[1:]
    mots = []
    for i, m in enumerate(nom.lower().split(' ')):
        parts = re.split(r"([-'’])", m)
        out = []
        for j, p in enumerate(parts):
            elide = j + 1 < len(parts) and parts[j + 1] in "'’" and p in ('d', 'l', 'qu', 's', 'n')
            out.append(p if (p in PETITS and (i > 0 or j > 0)) or elide else p[:1].upper() + p[1:])
        mots.append(''.join(out))
    t = ' '.join(mots)
    t = re.sub(r"\b(\d+)(Er|E|Eme|Ème|È)\b", lambda m: m.group(1) + m.group(2).lower(), t)
    t = re.sub(r"\b[IVX][ivx]+(?:er|e)?\b(?!['’])", lambda m: m.group(0).upper() if re.fullmatch(r"[ivx]{2,5}", m.group(0).lower()) else m.group(0), t)
    return t[0].upper() + t[1:]


def _ecrire_type(m):
    return next(TYPES[i][1] for i in range(len(TYPES)) if m.group('t%d' % i) is not None)


def nom_route(m):
    l = re.sub(r'[^A-Z]', '', sans_accents(m.group('l')).upper())
    l = {'RD': 'D', 'CD': 'D', 'ROUTEDEPARTEMENTALE': 'D', 'DEPARTEMENTALE': 'D', 'RN': 'N', 'ROUTENATIONALE': 'N', 'RM': 'M'}.get(l, l)
    return l + re.sub(r'\s', '', m.group('n')).upper()


def _couper(reste):
    """La suite d'un type de voie, arrêtée au premier signe qui n'est plus le nom ; None s'il ne reste rien de sûr."""
    fins = [len(reste)]
    m = _ARRET.search(reste)
    if m:
        fins.append(m.start())
    m = _AUTRE_VOIE.search(reste)
    if m and m.start() > 0:
        fins.append(m.start())
    # un nombre qui n'est pas une date (« 8 mai 1945 », « 11 novembre ») ni un ordinal de régiment (« 14e RI ») est un n° de maison
    for m in re.finditer(r"\b\d+\s*(?:bis|ter|quater|[a-dA-D])?\b", reste):
        apres, avant = reste[m.end():], reste[:m.start()]
        if re.match(rf"\s*(?:er\s+)?{MOIS}", apres, re.I) or re.search(rf"{MOIS}\s*$", avant, re.I) and re.fullmatch(r"\s*\d{4}\s*", m.group(0)):
            continue
        fins.append(m.start())
        break
    for m in re.finditer(r"\b\d+(?:er|e|[èe]me|nd|de|d)\b", reste, re.I):   # ordinal : gardé, sauf « 2e étage », « 3ème tranche »
        if re.match(r"\s*(?:[ée]tage|tranche|phase|partie|arrondissement)", reste[m.end():], re.I):
            fins.append(m.start())
    fin = min(fins)
    r = reste[:fin]
    # une civilité n'est admise que tout de suite après le type (« Rue Madame Curie », « rue de Monsieur le Prince »)
    c = _CIVILITE.search(r)
    if c and len(r[:c.start()].split()) > 2:
        r = r[:c.start()]
    r = r.strip(" ,;.:-–—'’\"")
    for _ in range(4):
        r2 = re.sub(r"(?:\s+|^)(?:de|du|des|la|le|les|l|d|et|à|au|aux|en|sur|a|dans|par|n)['’]?$", '', r, flags=re.I).strip(" ,;.:-–—'’\"")
        if r2 == r:
            break
        r = r2
    mots = r.split()
    if not mots or len(mots) > 9 or len(r) > 70 or not re.search(r'[A-Za-zÀ-ÿ]{2}', r):
        return None
    if all(m.lower() in PETITS for m in mots):
        return None
    return r


def voies_de(texte):
    """Les noms de voie reconnus dans un texte libre, dans l'ordre, avec leur place : [(nom, début, fin)]."""
    t = re.sub(r"\b([dlDL])\s*(['’])\s+", r'\1\2', re.sub(r'\s+', ' ', texte or ''))
    out, i = [], 0
    while i < len(t):
        cands = [(m.start(), g, m) for g, m in (('vc', _VC.search(t, i)), ('route', _ROUTE.search(t, i)), ('type', _TYPE.search(t, i)), ('seul', _ADJ_SEUL.search(t, i))) if m]
        if not cands:
            break
        cands.sort(key=lambda c: (c[0], {'vc': 0, 'route': 1, 'type': 2, 'seul': 3}[c[1]]))
        _, g, m = cands[0]
        if g == 'vc':
            q = sans_accents(m.group('q')).lower().replace('.', '')
            out.append((('Voie communale ' if q.startswith(('vc', 'voie', 'route')) else 'Chemin rural ') + m.group('n').upper(), m.start(), m.end()))
            i = m.end()
        elif g == 'seul':
            out.append((casse(m.group(0).lower()), m.start(), m.end()))
            i = m.end()
        elif g == 'route':
            out.append((('Voie ' + m.group('e').upper()) if m.group('e') else nom_route(m), m.start(), m.end()))
            i = m.end()
        else:
            r = _couper(t[m.end():])
            if r is None:
                i = m.end()
                continue
            court = len(m.group(0).rstrip('.')) <= 2 and not m.group(0).isupper() and m.group(0).lower() not in ('av', 'bd', 'pl', 'ch')
            if court:                      # « r. », « ch » isolés dans un mot : trop ambigus en minuscules
                i = m.end()
                continue
            nom = re.sub(r'\s+', ' ', _ecrire_type(m) + ' ' + (casse(r)[0].lower() + casse(r)[1:] if r.split()[0].lower().rstrip("'’") in PETITS or re.match(r"[ldLD]['’]", r) else casse(r)))
            debut_reste = t.index(r, m.end())
            adj = _ADJ_AVANT.search(t[i:m.start()])
            if adj:
                nom = casse(adj.group(1).lower()) + ' ' + nom
            out.append((nom, i + adj.start() if adj else m.start(), debut_reste + len(r)))
            i = debut_reste + len(r)
    return out


def _pr(p):
    return '%d+%03d' % tuple(p)


def lire_emprise(ligne):
    """Une emprise de l'export CSV → {'nom', 'portion', 'portee', 'route', 'genre'} publiables.
    portee : « voie » (toute la voie d'après DiaLog, ou tracé sans autre précision), « portion » (bornes publiables),
    « emplacement » (bornée par un n° de maison ou une précision non reprise : jamais comparée à une autre)."""
    t = ligne.get('emprise_type') or ''
    lib = re.sub(r'\s+', ' ', ligne.get('emprise_libelle') or '').strip()
    deb, fin = (re.sub(r'\s+', ' ', ligne.get(k) or '').strip() for k in ('emprise_debut', 'emprise_fin'))
    if t == 'Ville entière':
        return {'nom': 'Toute la commune', 'portion': None, 'portee': 'voie', 'route': None, 'genre': 'commune'}
    if t == 'Tracé de zone':
        v = voies_de(lib)
        return {'nom': 'Zone : ' + v[0][0] if v else ZONE_SANS_NOM, 'portion': None, 'portee': 'emplacement', 'route': None, 'genre': 'zone'}
    if t.startswith('Voie ('):
        if re.fullmatch(r"[^,]+\(\d{5}\)", lib):       # « Carnin (59112) » : la commune seule, aucune voie saisie
            return {'nom': SANS_NOM, 'portion': None, 'portee': 'emplacement', 'route': None, 'genre': 'voie'}
        nu = re.sub(r"\s*,\s*[^,]+\(\d{5}\)\s*$", '', lib)
        nu = re.sub(r"\s*\([^)]*\)", '', nu).strip()
        v = voies_de(nu)
        nom = v[0][0] if v else None
        # une seule voie, choisie en entier (« Chemin du Hy de la Place », « Vieux Chemin de Saint-Omer », « Rue des 4 Vents ») :
        # un nombre n'est gardé que suivi d'un mot ; en tête ou en fin de nom, ce pourrait être un n° de maison
        entier = re.fullmatch(r"[A-Za-zÀ-ÿ'’. -]+(?:\b\d{1,2} (?=[A-Za-zÀ-ÿ]{3})[A-Za-zÀ-ÿ'’. -]+)?", nu) and len(nu) <= 60 and not re.search(r"\b\d+ (?:bis|ter|quater|et|à|au)\b", nu, re.I)
        if entier and (not v or v[0][1] > 0 or v[0][2] < len(nu)) and not _CIVILITE.search(nu[v[0][2] if v else 0:]) and not personnes.contient_personne(nu[v[0][2] if v else 0:]):
            nom = casse(nu)
        if nom is None and nu and re.fullmatch(r"[A-Za-zÀ-ÿ'’ -]{2,60}", nu) and not personnes.contient_personne(nu):
            nom = casse(nu)               # nom de rue du référentiel (« Le Bourg », « Kerlouis ») : DiaLog le choisit dans une liste
        if not deb and not fin:
            return {'nom': nom or SANS_NOM, 'portion': None, 'portee': 'voie', 'route': None, 'genre': 'voie'}
        bornes = [[y for y in voies_de(x)[:1] if y[1] == 0] if x and not re.search(r"\bn\s*[°º]|^\d", x) else [] for x in (deb, fin)]
        if bornes[0] and bornes[1]:
            return {'nom': nom or SANS_NOM, 'portion': 'de « %s » à « %s »' % (bornes[0][0][0], bornes[1][0][0]), 'portee': 'portion', 'route': None, 'genre': 'voie'}
        return {'nom': nom or SANS_NOM, 'portion': None, 'portee': 'emplacement', 'route': None, 'genre': 'voie'}
    # route numérotée ou tracé libre : d'abord les points de repère
    morceaux = [x for x in re.split(r'\s*;\s*', lib) if x]
    prs = []
    for x in morceaux:
        a = P.analyser(x)
        if not a or re.search(r'\bD[ée]but\s*\+|\d\+\d+\+\d', x):
            prs = []
            break
        prs.append(a)
    if prs and len(prs) <= 6:
        routes = list(dict.fromkeys(a['route'] for a in prs))
        bouts = []
        for a in prs:
            if a['fin'][0] >= 900:
                bouts.append('à partir du PR %s' % _pr(a['debut']))
            else:
                bouts.append('du PR %s au PR %s%s' % (_pr(a['debut']), _pr(a['fin']), ' (côté %s)' % a['cote'] if a.get('cote') in ('D', 'G') else ''))
            if len(routes) > 1:
                bouts[-1] = a['route'] + ' ' + bouts[-1]
        a = prs[0]
        iv = None
        if len(prs) == 1 and a['fin'][0] < 900:
            x1, x2 = (q[0] * 1000 + q[1] for q in (a['debut'], a['fin']))
            iv = (min(x1, x2), max(x1, x2))
        return {'nom': ' et '.join(routes[:3]) + (' et autres' if len(routes) > 3 else ''), 'portion': ' ; '.join(bouts), 'portee': 'portion',
                'route': routes[0] if len(routes) == 1 else None, 'iv': iv, 'genre': 'route'}
    # texte libre : sans la commune en tête (« BREST – RUE … ») ni les parenthèses
    nu = re.sub(r"\b([dlDL])\s*(['’])\s+", r'\1\2', re.sub(r'\s+', ' ', re.sub(r"\s*\([^)]*\)", ' ', lib))).strip()
    v = voies_de(nu)
    if not v:
        return {'nom': SANS_NOM, 'portion': None, 'portee': 'emplacement', 'route': None, 'genre': 'trace'}
    nom, d0, f0 = v[0]
    noms = list(dict.fromkeys(x[0] for x in v))
    if re.match(r"\s*(?:du|entre|de)\b.*\d", nu[:d0], re.I) or re.search(r"\d+\s*(?:bis|ter|[a-d])?\s*[,-]?\s*$", nu[:d0], re.I):
        return {'nom': nom, 'portion': None, 'portee': 'emplacement', 'route': None, 'genre': 'trace'}
    reste = nu[f0:].strip(' .,;')
    # une précision entre parenthèses (« portion de voie à proximité de l'école ») n'est pas reprise : la mesure ne vaut pas pour toute la voie
    entiere = 'emplacement' if re.search(r"\([^)]*(?:portion|partie|entre|devant|face|droit|hauteur|proximit|intersection|n\s*[°º])[^)]*\)", lib, re.I) else 'voie'
    if not reste:
        return {'nom': nom, 'portion': None, 'portee': entiere, 'route': nom if re.fullmatch(r'[DNAM]\d+\w*', nom) else None, 'genre': 'trace'}
    # une suite de voies « A et B », « A / B » : nommées ensemble ; toute autre suite est une précision non reprise
    if 1 < len(noms) <= 3 and re.fullmatch(r"[\s,;/&+–—-]*(?:et|puis)?\s*", ''.join(nu[a[2]:b[1]] for a, b in zip(v, v[1:])).strip() or '') and not nu[v[-1][2]:].strip(' .,;'):
        return {'nom': ' et '.join(noms), 'portion': None, 'portee': entiere, 'route': None, 'genre': 'trace'}
    return {'nom': nom, 'portion': None, 'portee': 'emplacement', 'route': None, 'genre': 'trace'}


# ------------------------------------------------------------------------------------------------- n° de l'arrêté
_MOTS_NUMERO = {'arrete', 'arretes', 'arr', 'arret', 'municipal', 'permanent', 'permanente', 'temporaire', 'perm', 'temp', 'tempo', 'circ', 'circu', 'circulation', 'stat', 'statio',
                'stationnement', 'voirie', 'police', 'ut', 'am', 'ap', 'at', 'ar', 'dgs', 'dst', 'st', 'dvd', 'num', 'numero', 'bis', 'ter', 'dialog', 'pm', 'prefectoral', 'reglementation', 'vitesse',
                # sigles des services de Montpellier et de Bordeaux ; dates en toutes lettres
                'tptm', 'borpp', 'borajpp', 'date', 'janvier', 'fevrier', 'mars', 'avril', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'}


def numero(brut, communes=frozenset()):
    """Le n° de l'arrêté donné par la collectivité, s'il en a l'air ; sinon None. Un mot de quatre lettres ou plus doit être
    connu (vocabulaire des arrêtés, nom de commune) : « 2026-12 DUPONT » n'est jamais publié."""
    # « 173480#26-AT-2096 » : le préfixe est celui du logiciel d'origine, jamais un n° (même seul)
    n = re.sub(r'^\d{3,8}#', '', re.sub(r'\s+', ' ', brut or '').strip()).strip(' .;,:#')
    n = re.sub(r"^n\s*[°º]\s*", '', n, flags=re.I)
    if not n or len(n) > 40 or not re.search(r'\d', n) or personnes.contient_personne(n) or 'http' in n.lower() or '@' in n:
        return None
    if not re.fullmatch(r"[\w°º./ ()+'’-]+", n):
        return None
    if re.fullmatch(r"[0-9a-f]{8}-[0-9a-f-]{20,}", n):
        return None
    entier = re.sub(r"[^a-z]+", ' ', sans_accents(n).lower()).strip()
    if entier in communes or not entier:
        return n
    reste = entier
    for m in re.findall(r"[a-z]+", entier):
        if len(m) >= 4 and m not in _MOTS_NUMERO:
            # commune à plusieurs mots (« Salon-de-Provence_19 ») : tout ce qui précède les chiffres
            tete = re.sub(r"[^a-z]+", ' ', sans_accents(re.split(r'\d', n)[0]).lower()).strip()
            if tete in communes or re.sub(r'^(?:arrete|am|ar)\s+', '', tete) in communes:
                reste = re.sub(r"[^a-z]+", ' ', sans_accents(n[len(re.split(r'\d', n)[0]):]).lower()).strip()
                if all(len(x) < 4 or x in _MOTS_NUMERO for x in reste.split()):
                    return n
            return None
    return n


# ------------------------------------------------------------------------------------------------- exceptions
# Texte libre → formule d'une liste fermée ; ce qui n'est pas reconnu devient « autres (voir l'arrêté) ».
_EXCEPTIONS = [
    (r"riverain|r[ée]sident|habitant", 'riverains'), (r"d[ée]serte|desserte|acc[èe]s\s+(?:local|riverain)", 'desserte locale'), (r"livraison|livreur|marchandise", 'livraisons'),
    (r"secours|pompier|urgence|SAMU|SDIS|ambulance", 'secours'), (r"police|gendarmerie|forces? de l", 'police'), (r"\bservices?\b|services? public|municipa|technique|int[ée]r[êe]t public", 'véhicules de service'),
    (r"ordures|d[ée]chets|collecte|ramassage|bennes?", 'collecte des déchets'), (r"agricole|tracteur|forestier", 'engins agricoles'), (r"\bbus\b|autobus|autocar|\bcars?\b|transports? (?:en commun|scolaire|collectif|public)", 'bus et cars'),
    (r"\btaxis?\b", 'taxis'), (r"cycle|cyclable|v[ée]los?", 'cycles'), (r"pi[ée]ton", 'piétons'), (r"d[ée]m[ée]nagement", 'déménagements'), (r"travaux|chantier|entretien|entreprise|exploitation de la route", 'véhicules de chantier et d’entretien'),
    (r"m[ée]dica|pharma|infirmi|soins?\b", 'soins'), (r"handicap|PMR|GIG|GIC", 'personnes handicapées'), (r"d[ée]rogation|autoris", 'véhicules autorisés'), (r"camping", 'camping-cars'), (r"commer[çc]ant|forain|march[ée]", 'commerçants'),
    (r"[ée]lectrique|autopartage", 'véhicules électriques ou partagés'), (r"organisat|manifestation|festival|course|participant", 'organisation de la manifestation'),
]
AUTRES = 'autres cas (voir l’arrêté)'


def exceptions(textes):
    """Textes libres d'exceptions → formules d'une liste fermée, sans doublon ; jamais le texte lui-même."""
    out = []
    for t in textes:
        trouve = [f for m, f in _EXCEPTIONS if re.search(m, t or '', re.I)]
        out += trouve or ([AUTRES] if (t or '').strip() else [])
    return list(dict.fromkeys(out))
