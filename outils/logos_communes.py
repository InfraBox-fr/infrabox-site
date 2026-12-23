"""Blasons et logos des communes pour l'en-tête des arrêtés (module « Rédiger et publier un arrêté »), et bloc-marque
de l'État pour les arrêtés du préfet.

Décision de l'utilisateur (18/12/2026) : InfraCarto fournit l'image quand une image sous licence libre existe ; l'agent
peut la remplacer par la sienne ou la retirer dans la page. La valeur de l'arrêté tient à la signature, pas au logo.

Communes (par département) — chemin choisi pour rester dans ce que les robots.txt de Wikimedia permettent (le service
SPARQL `query.wikidata.org/sparql`, `api.php` et les pages `Special:` sont fermés aux clients automatiques) :
  1. la page « Liste des communes de … » de Wikipédia en français : nom, code INSEE et article de chaque commune ;
  2. le début (16 Ko) de l'article de chaque commune : son élément Wikidata (`wgWikibaseItemId`) ;
  3. `www.wikidata.org/wiki/Special:EntityData/<Q>.json` (permis par le robots.txt) : code INSEE (P374, contrôlé contre
     la liste), logo (P154) et armoiries (P94), commune dissoute (P576) écartée ; une image par commune : domaine public ou
     CC0 d’abord, puis le logo avant le blason (étude de 28 arrêtés municipaux du 18/12/2026 : 19 logos, 3 blasons) ;
  4. la page `File:` de Wikimedia Commons de l'image : licence, lien de la licence, attribution requise, auteur, lus dans
     les données lisibles par machine de Commons (classes `licensetpl_*`, `fileinfotpl_aut`) ;
  5. licences retenues : domaine public, CC0, CC BY, CC BY-SA (toutes versions). Toute autre licence (GFDL seule, Art
     libre, Licence Ouverte, CC BY-NC, CC BY-ND, aucune licence lisible…) est écartée et comptée ;
  6. vignette PNG de 250 px de large sur `upload.wikimedia.org` (rendu PNG du SVG pour un blason vectoriel), vérifiée
     (signature PNG ou JPEG), empreinte sha256.

Sortie : `site/modules/publication-arretes/donnees/logos/communes/<dép>/<insee>.png|jpg`, `…/communes/<dép>.json`
(format `infrabox-logos/1`) et l'index `…/communes/index.json` (départements, comptes, poids).

Réseau poli : `User-Agent: InfraBox/1.0 (+https://spontaneous-eclair-539cca.netlify.app)` (préparation seulement),
robots.txt lu pour chaque hôte (refus respecté), une requête par seconde au plus, une image toutes les 5 s au plus sur
`upload.wikimedia.org`, arrêt au premier 403 ou 429 (pas de nouvelle tentative ; le `Retry-After` reçu est noté), une
seule reprise d'un 503 après le délai `Retry-After` annoncé (2 min au plus). Cache disque (`--cache`) : une relance ne
refait aucun appel déjà fait. Rien n'est envoyé.

Bloc-marque de l'État (`--bloc-marque <_setting.scss du DSFR>`) : compose la Marianne et la devise du Système de design
de l'État (dépôt GouvernementFR/dsfr, `src/dsfr/component/logo/style/_setting.scss`) et le texte « République
française » dans `donnees/logos/etat/bloc-marque.svg`, et son rendu PNG (Chrome sans fenêtre, s'il est installé) pour
le .docx.

Usage (depuis la racine du dépôt) :
  python3 -I outils/logos_communes.py 84 13 --cache DIR      # ces départements
  python3 -I outils/logos_communes.py 84 13 --cache DIR --hors-ligne   # refait les fiches du cache seul, sans réseau
  python3 -I outils/logos_communes.py --index                # refait seulement l'index d'après les <dép>.json
  python3 -I outils/logos_communes.py --bloc-marque CHEMIN/_setting.scss
"""
import datetime, hashlib, html, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request

ICI = os.path.dirname(os.path.abspath(__file__))
DONNEES = os.path.join(ICI, '..', 'site', 'modules', 'publication-arretes', 'donnees', 'logos')
SORTIE = os.path.join(DONNEES, 'communes')
UA = 'InfraBox/1.0 (+https://spontaneous-eclair-539cca.netlify.app)'  # préparation seulement (accord du 18/12/2026), jamais dans la page
PAUSE = 1.0
PAUSES = {'upload.wikimedia.org': 5.0}  # au plus une image toutes les 5 s (après le 429 du 18/12/2026)
ORDRE_TYPES = ('logo', 'armoiries')  # étude du 18/12/2026 sur 28 arrêtés municipaux : 19 logos, 3 blasons, 6 sans image
GROUPE = {'domaine public': 0, 'CC0': 0, 'CC BY': 1, 'CC BY-SA': 1}  # sans crédit obligatoire d'abord (choix D du 18/12/2026)
LARGEUR = 250          # vignette : une des largeurs normalisées de Wikimedia ; ~2,2 cm imprimés à près de 300 points/pouce
TETE_ARTICLE = 16384   # l'élément Wikidata est dans les 6 premiers Ko de l'article
FORMAT = 'infrabox-logos/1'

# Départements : nom et forme du titre de la liste sur Wikipédia (« Liste des communes de Vaucluse »).
NOMS = {'13': 'Bouches-du-Rhône', '84': 'Vaucluse', '04': 'Alpes-de-Haute-Provence', '05': 'Hautes-Alpes',
        '06': 'Alpes-Maritimes', '83': 'Var', '30': 'Gard', '26': 'Drôme'}
ARTICLES = ['de ', 'des ', 'du ', 'de la ', "de l'"]


class Refus(Exception):
    pass


class Reseau:
    def __init__(self, cache, hors_ligne=False):
        self.cache = cache
        self.hors_ligne = hors_ligne  # cache seul : tout appel manquant est traité comme un refus, rien ne part
        os.makedirs(cache, exist_ok=True)
        self.robots = {}
        self.dernier = {}  # hôte → heure du dernier appel
        self.appels = 0
        self.octets = 0
        self.refuses = {}  # hôte → motif du refus (403, 429) : plus aucun appel vers lui pendant la passe

    def _permis(self, url):
        p = urllib.parse.urlsplit(url)
        hote = f'{p.scheme}://{p.netloc}'
        if hote not in self.robots:
            try:
                corps = self._brut(hote + '/robots.txt', None).decode('utf-8', 'replace')
            except urllib.error.HTTPError as e:
                if e.code in (401, 403):
                    raise Refus(f'robots.txt de {hote} : HTTP {e.code}')
                corps = ''  # pas de robots.txt : tout est permis
            self.robots[hote] = regles_robots(corps, UA)
        chemin = p.path + (f'?{p.query}' if p.query else '')
        return permis_robots(self.robots[hote], chemin)

    def _brut(self, url, limite, essai=0):
        hote = urllib.parse.urlsplit(url).netloc
        attente = PAUSES.get(hote, PAUSE) - (time.time() - self.dernier.get(hote, 0.0))
        if attente > 0:
            time.sleep(attente)
        self.dernier[hote] = time.time()
        self.appels += 1
        req = urllib.request.Request(url, headers={'User-Agent': UA})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                corps = r.read(limite) if limite else r.read()
        except urllib.error.HTTPError as e:
            apres = (e.headers.get('Retry-After') or '').strip() if e.headers else ''
            if e.code in (403, 429):
                # arrêt, sans nouvelle tentative ni contournement ; le délai demandé est noté
                raise Refus(f'{url} : HTTP {e.code}' + (f' (Retry-After: {apres})' if apres else '') + ' (refus respecté, arrêt)')
            if e.code == 503 and apres.isdigit() and int(apres) <= 120 and essai == 0:
                time.sleep(int(apres))  # indisponibilité passagère annoncée : une seule reprise, après le délai demandé
                return self._brut(url, limite, 1)
            raise
        self.octets += len(corps)
        return corps

    def lire(self, url, limite=None):
        """Corps de la réponse (bytes), du cache si déjà lu ; None si 404/400."""
        cle = hashlib.sha256(f'{url}|{limite}'.encode()).hexdigest()
        f = os.path.join(self.cache, cle)
        if os.path.exists(f):
            with open(f, 'rb') as x:
                d = x.read()
            return None if d == b'\0absent' else d
        hote = urllib.parse.urlsplit(url).netloc
        if self.hors_ligne:
            self.refuses.setdefault(hote, f'{hote} : hors ligne (--hors-ligne), absent du cache')
        if hote in self.refuses:
            raise Refus(self.refuses[hote])
        if not self._permis(url):
            raise Refus(f'robots.txt ferme {url}')
        try:
            d = self._brut(url, limite)
        except Refus as e:
            self.refuses[hote] = str(e)
            raise
        except urllib.error.HTTPError as e:
            if e.code in (400, 404, 410):
                d = None
            else:
                raise
        with open(f, 'wb') as x:
            x.write(b'\0absent' if d is None else d)
        return d


def regles_robots(corps, ua):
    """Règles (allow, motif) du robots.txt qui s'appliquent à `ua` (RFC 9309) : le groupe qui nomme le client, sinon
    les groupes « * » réunis. urllib.robotparser ne suit pas la RFC (premier motif trouvé, pas de « * » ni de « $ »),
    or Wikidata n'ouvre `Special:EntityData/…json` que par un « Allow » à joker plus long que le « Disallow »."""
    groupes, courant, agents_ouverts = [], None, False
    for ligne in corps.splitlines():
        ligne = ligne.split('#', 1)[0].strip()
        if ':' not in ligne:
            continue
        cle, val = (x.strip() for x in ligne.split(':', 1))
        cle = cle.lower()
        if cle == 'user-agent':
            if not agents_ouverts:
                courant = {'agents': [], 'regles': []}
                groupes.append(courant)
                agents_ouverts = True
            courant['agents'].append(val.lower())
        elif cle in ('allow', 'disallow') and courant is not None:
            agents_ouverts = False
            if val:
                courant['regles'].append((cle == 'allow', val))
    nom = ua.split('/')[0].lower()
    propres = [g for g in groupes if any(a != '*' and a in nom for a in g['agents'])]
    choisis = propres or [g for g in groupes if '*' in g['agents']]
    return [r for g in choisis for r in g['regles']]


def permis_robots(regles, chemin):
    """Le motif le plus long qui correspond l'emporte ; à longueur égale, « Allow » ; aucun motif : permis."""
    meilleur = (-1, True)
    for allow, motif in regles:
        rx = '^' + ''.join('.*' if c == '*' else ('$' if c == '$' and i == len(motif) - 1 else re.escape(c)) for i, c in enumerate(motif))
        if re.match(rx, chemin) or re.match(rx, urllib.parse.unquote(chemin)):
            if len(motif) > meilleur[0] or (len(motif) == meilleur[0] and allow):
                meilleur = (len(motif), allow)
    return meilleur[1]


def texte(h):
    """HTML → texte simple, une ligne."""
    h = re.sub(r'<(style|script)\b.*?</\1>', ' ', h, flags=re.S | re.I)
    h = re.sub(r'<br\s*/?>', ' ', h, flags=re.I)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', h))
    return re.sub(r'\s+', ' ', t).strip()


def communes_de_la_liste(net, dep):
    nom = NOMS.get(dep)
    if not nom:
        raise SystemExit(f'département {dep} : nom à ajouter dans NOMS')
    for art in ARTICLES:
        titre = f'Liste des communes {art}{nom}'
        url = 'https://fr.wikipedia.org/wiki/' + urllib.parse.quote(titre.replace(' ', '_'))
        d = net.lire(url)
        if d:
            break
    else:
        raise SystemExit(f'liste des communes introuvable pour {dep}')
    s = d.decode('utf-8')
    communes = {}
    for ligne in re.findall(r'<tr[^>]*>(.*?)</tr>', s, re.S):
        cellules = re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', ligne, re.S)
        if len(cellules) < 2:
            continue
        insee = texte(cellules[1])
        if not re.fullmatch(r'\d[\dAB]\d{3}', insee) or not insee.startswith(dep):
            continue
        lien = re.search(r'href="https://fr\.wikipedia\.org/wiki/([^"#]+)"[^>]*>([^<]+)</a>', cellules[0])
        if not lien:
            continue
        communes[insee] = {'nom': html.unescape(lien.group(2)).strip(), 'article': html.unescape(lien.group(1))}
    return titre, communes


def entite(net, q):
    d = net.lire(f'https://www.wikidata.org/wiki/Special:EntityData/{q}.json')
    if not d:
        return None
    ents = json.loads(d)['entities']
    return next(iter(ents.values()))


def valeurs(e, p):
    """Valeurs d'une propriété, rang « préféré » d'abord, sans les rangs dépréciés ni les valeurs closes (P582)."""
    cl = [c for c in e.get('claims', {}).get(p, []) if c.get('rank') != 'deprecated' and 'P582' not in c.get('qualifiers', {})]
    cl.sort(key=lambda c: c.get('rank') != 'preferred')
    out = []
    for c in cl:
        v = c.get('mainsnak', {}).get('datavalue', {}).get('value')
        if isinstance(v, dict):
            v = v.get('id')
        if v:
            out.append(v)
    return out


# Licences : nom court de Commons → famille retenue, ou None (écartée).
def famille(court, lien):
    c = (court or '').strip()
    l = (lien or '').lower()
    if re.match(r'(?i)^(public domain|domaine public|pd\b|pd-)', c) or 'publicdomain/mark' in l:
        return 'domaine public'
    if re.match(r'(?i)^cc0\b', c) or 'publicdomain/zero' in l:
        return 'CC0'
    m = re.match(r'(?i)^cc[ -]by([ -](?:sa|nc|nd)(?:[ -](?:sa|nc|nd))*)?\b', c)
    if m:
        suite = (m.group(1) or '').lower()
        if 'nc' in suite or 'nd' in suite:
            return None
        return 'CC BY-SA' if 'sa' in suite else 'CC BY'
    return None


RANG = {'domaine public': 0, 'CC0': 1, 'CC BY': 2, 'CC BY-SA': 3}


def fiche_commons(net, fichier):
    titre = fichier.replace(' ', '_')
    page = 'https://commons.wikimedia.org/wiki/File:' + urllib.parse.quote(titre)
    d = net.lire(page)
    if not d:
        return None
    # Commons écrit le « _ » des classes en entité (« licensetpl&#95;short ») : on le rétablit avant de lire.
    s = d.decode('utf-8').replace('&#95;', '_')
    licences = []
    for bloc in re.split(r'class="(?:[^"]* )?licensetpl(?: [^"]*)?"[^>]*>', s)[1:]:
        bloc = bloc[:20000]
        champ = lambda c: (lambda m: texte(m.group(1)) if m else '')(re.search(r'class="' + c + r'"[^>]*>(.*?)</span>', bloc, re.S))
        court = champ('licensetpl_short')
        if court:
            licences.append({'nom': court, 'url': champ('licensetpl_link'), 'attribution_requise': champ('licensetpl_attr_req') == 'true',
                             'attribution': champ('licensetpl_attr')})
    # Auteur : champ « Author » du modèle Information, sinon « Artist » des modèles de blason (Coat of arms).
    aut = (re.search(r'id="fileinfotpl_aut"[^>]*>.*?</td>\s*<td[^>]*>(.*?)</td>', s, re.S)
           or re.search(r'class="fileinfo-paramfield"[^>]*>\s*(?:Artist|Author)\b(?:(?!</td>).)*</td>\s*<td[^>]*>(.*?)</td>', s, re.S))
    dim = re.search(r'class="fullMedia".*?([\d,  ]+)\s*×\s*([\d,  ]+)\s*pixels', s, re.S)
    nombre = lambda x: int(re.sub(r'[^\d]', '', x))
    return {'page': page, 'licences': licences, 'auteur': texte(aut.group(1)) if aut else '',
            'largeur': nombre(dim.group(1)) if dim else None, 'hauteur': nombre(dim.group(2)) if dim else None}


def vignette(net, fichier, largeur_orig):
    nom = fichier.replace(' ', '_')
    h = hashlib.md5(nom.encode('utf-8')).hexdigest()
    enc = urllib.parse.quote(nom)
    ext = nom.rsplit('.', 1)[-1].lower()
    base = f'https://upload.wikimedia.org/wikipedia/commons/'
    essais = []
    if ext == 'svg':
        essais.append(f'{base}thumb/{h[0]}/{h[:2]}/{enc}/{LARGEUR}px-{enc}.png')
    elif ext in ('png', 'jpg', 'jpeg', 'gif'):
        if not largeur_orig or largeur_orig > LARGEUR:
            essais.append(f'{base}thumb/{h[0]}/{h[:2]}/{enc}/{LARGEUR}px-{enc}' + ('.png' if ext == 'gif' else ''))
        if ext in ('png', 'jpg', 'jpeg'):
            essais.append(f'{base}{h[0]}/{h[:2]}/{enc}')
    for u in essais:
        try:
            d = net.lire(u)
        except Refus:
            return None, 'refus', None
        if d and len(d) <= 400_000:
            if d[:8] == b'\x89PNG\r\n\x1a\n':
                return d, 'png', dims_png(d)
            if d[:3] == b'\xff\xd8\xff':
                return d, 'jpg', dims_jpeg(d)
    return None, None, None


def dims_png(d):
    return int.from_bytes(d[16:20], 'big'), int.from_bytes(d[20:24], 'big')


def dims_jpeg(d):
    i = 2
    while i < len(d) - 9:
        if d[i] != 0xFF:
            i += 1
            continue
        m = d[i + 1]
        if m in (0xC0, 0xC1, 0xC2):
            return int.from_bytes(d[i + 7:i + 9], 'big'), int.from_bytes(d[i + 5:i + 7], 'big')
        i += 2 + int.from_bytes(d[i + 2:i + 4], 'big')
    return None


def credit(type_, nom_commune, auteur, lic, fichier):
    quoi = 'Blason' if type_ == 'armoiries' else 'Logo'
    attr = lic.get('attribution') or auteur or 'auteur non indiqué sur Commons'
    attr = attr if len(attr) <= 160 else attr[:157].rstrip() + '…'
    licence = 'domaine public' if lic['famille'] == 'domaine public' else lic['nom']
    lien = f" ({lic['url'].replace('https://', '').replace('http://', '')})" if lic.get('url') and lic['famille'] != 'domaine public' else ''
    return f'{quoi} {de(nom_commune)} : {attr}, {licence}{lien}, Wikimedia Commons, fichier « {fichier} ».'


def de(nom):
    """« de Pertuis », « d’Apt » (élision devant une voyelle ; « Le », « Les » : « du », « des »)."""
    if re.match(r'^Les ', nom):
        return 'des ' + nom[4:]
    if re.match(r'^Le ', nom):
        return 'du ' + nom[3:]
    return ('d’' if re.match(r'(?i)^[aeiouyàâäéèêëîïôöùûü]', nom) else 'de ') + nom


def preparer(net, dep):
    titre_liste, communes = communes_de_la_liste(net, dep)
    print(f'{dep} : {len(communes)} communes dans « {titre_liste} »', flush=True)
    retenues, ecartees, sans, ecarts_liste, en_attente = {}, {}, [], [], {}
    vus, plusieurs = {'armoiries': {}, 'logo': {}}, {}  # licences vues par type ; communes à plusieurs images libres
    os.makedirs(os.path.join(SORTIE, dep), exist_ok=True)
    for i, (insee, c) in enumerate(sorted(communes.items()), 1):
        tete = net.lire('https://fr.wikipedia.org/wiki/' + urllib.parse.quote(c['article']), TETE_ARTICLE)
        q = re.search(rb'"wgWikibaseItemId":"(Q\d+)"', tete or b'')
        if not q:
            ecarts_liste.append({'insee': insee, 'nom': c['nom'], 'motif': 'élément Wikidata introuvable'})
            continue
        q = q.group(1).decode()
        e = entite(net, q)
        if not e or insee not in valeurs(e, 'P374'):
            ecarts_liste.append({'insee': insee, 'nom': c['nom'], 'wikidata': q, 'motif': 'code INSEE de Wikidata différent'})
            continue
        if valeurs(e, 'P576'):
            ecarts_liste.append({'insee': insee, 'nom': c['nom'], 'wikidata': q, 'motif': 'commune dissoute (P576)'})
            continue
        nom = e.get('labels', {}).get('fr', {}).get('value') or c['nom']
        candidats = [('armoiries', f) for f in valeurs(e, 'P94')] + [('logo', f) for f in valeurs(e, 'P154')]
        if not candidats:
            sans.append(insee)
            continue
        motifs, possibles, attente = [], [], None
        for pos, (type_, fichier) in enumerate(candidats):
            fc = fiche_commons(net, fichier)
            if not fc:
                motifs.append(f'{fichier} : page Commons absente')
                continue
            libres = [dict(l, famille=famille(l['nom'], l['url'])) for l in fc['licences']]
            libres = sorted([l for l in libres if l['famille']], key=lambda l: RANG[l['famille']])
            fam = libres[0]['famille'] if libres else 'non retenue'
            vus[type_][fam] = vus[type_].get(fam, 0) + 1
            if not libres:
                motifs.append(f"{fichier} : licence non retenue ({', '.join(l['nom'] for l in fc['licences']) or 'aucune licence lisible'})")
                continue
            possibles.append(((GROUPE[libres[0]['famille']], ORDRE_TYPES.index(type_), pos), type_, fichier, fc, libres[0]))
        # une image par commune : sans crédit obligatoire d'abord, puis le logo avant le blason (étude du 18/12/2026)
        for _, type_, fichier, fc, lic in sorted(possibles, key=lambda x: x[0]):
            octets, ext, dims = vignette(net, fichier, fc['largeur'])
            if ext == 'refus':
                # hôte des images fermé (403 ou 429) : la commune est notée « en attente d'image » avec sa licence
                attente = {'nom': nom, 'wikidata': q, 'type': type_, 'commons': {'fichier': fichier, 'page': fc['page']},
                           'licence': {'famille': lic['famille'], 'nom': lic['nom'], 'url': lic['url']},
                           'auteur': lic.get('attribution') or fc['auteur'], 'credit': credit(type_, nom, fc['auteur'], lic, fichier)}
                break
            if not octets or not dims:
                motifs.append(f'{fichier} : vignette indisponible')
                continue
            chemin = f'{dep}/{insee}.{ext}'
            with open(os.path.join(SORTIE, chemin), 'wb') as x:
                x.write(octets)
            retenues[insee] = {
                'nom': nom, 'wikidata': q, 'type': type_, 'fichier': chemin, 'largeur': dims[0], 'hauteur': dims[1],
                'octets': len(octets), 'sha256': hashlib.sha256(octets).hexdigest(),
                'commons': {'fichier': fichier, 'page': fc['page']},
                'licence': {'famille': lic['famille'], 'nom': lic['nom'], 'url': lic['url'], 'attribution_requise': lic['attribution_requise']},
                'auteur': lic.get('attribution') or fc['auteur'],
                'credit': credit(type_, nom, fc['auteur'], lic, fichier),
            }
            if len(possibles) > 1:
                plusieurs[insee] = [f"{t} {l['famille']}" for _, t, _, _, l in sorted(possibles, key=lambda x: x[0])]
            break
        if attente:
            en_attente[insee] = attente
        elif insee not in retenues:
            ecartees[insee] = {'nom': nom, 'wikidata': q, 'motifs': motifs}
            continue
        if i % 20 == 0:
            print(f'  {i}/{len(communes)} ({net.appels} appels, {net.octets / 1e6:.1f} Mo)', flush=True)
    octets = sum(x['octets'] for x in retenues.values())
    familles = {}
    for x in retenues.values():
        familles[x['licence']['famille']] = familles.get(x['licence']['famille'], 0) + 1
    doc = {
        'format': FORMAT, 'departement': dep, 'nom': NOMS[dep], 'prepare_le': datetime.date.today().isoformat(),
        'source': {'liste': f'Wikipédia, « {titre_liste} »', 'wikidata': 'P154 (logo) et P94 (armoiries) ; P374 (code INSEE)', 'choix': 'domaine public ou CC0 d’abord, puis le logo avant le blason',
                   'images': 'Wikimedia Commons, vignettes PNG de 250 px', 'licences_retenues': list(RANG)},
        'comptes': {'communes': len(communes), 'avec_image': len(retenues), 'ecartees_licence': sum(1 for x in ecartees.values() if any('licence non retenue' in m for m in x['motifs'])),
                    'ecartees_autres': sum(1 for x in ecartees.values() if not any('licence non retenue' in m for m in x['motifs'])),
                    'sans_image_wikidata': len(sans), 'hors_liste': len(ecarts_liste), 'octets': octets, 'par_licence': familles,
                    'en_attente_image': len(en_attente), 'licences_vues': vus, 'plusieurs_images': len(plusieurs)},
        'communes': dict(sorted(retenues.items())),
        'ecartees': dict(sorted(ecartees.items())),
        'sans_image': sorted(sans),
        'en_attente_image': dict(sorted(en_attente.items())),
        'plusieurs_images': dict(sorted(plusieurs.items())),
        'refus': refus_a_garder(dep, net),
        'ecarts': ecarts_liste,
    }
    with open(os.path.join(SORTIE, f'{dep}.json'), 'w', encoding='utf-8') as x:
        json.dump(doc, x, ensure_ascii=False, indent=1)
        x.write('\n')
    print(f"{dep} : {doc['comptes']}", flush=True)
    return doc


def refus_a_garder(dep, net):
    """Refus de la passe ; en --hors-ligne, ceux de la fiche précédente (la vraie cause, 429…) sont gardés."""
    if not net.hors_ligne:
        return dict(net.refuses)
    try:
        with open(os.path.join(SORTIE, f'{dep}.json'), encoding='utf-8') as x:
            return json.load(x).get('refus') or dict(net.refuses)
    except (OSError, ValueError):
        return dict(net.refuses)


def ecrire_index():
    deps = {}
    for f in sorted(os.listdir(SORTIE)):
        m = re.fullmatch(r'(\d[\dAB]\d?)\.json', f)
        if not m:
            continue
        with open(os.path.join(SORTIE, f), encoding='utf-8') as x:
            d = json.load(x)
        taille = os.path.getsize(os.path.join(SORTIE, f))
        deps[m.group(1)] = {'nom': d['nom'], 'prepare_le': d['prepare_le'], 'communes': d['comptes']['communes'],
                            'avec_image': d['comptes']['avec_image'], 'ecartees_licence': d['comptes']['ecartees_licence'],
                            'octets_images': d['comptes']['octets'], 'octets_fiche': taille}
    index = {'format': FORMAT + '-index', 'departements': deps}
    with open(os.path.join(SORTIE, 'index.json'), 'w', encoding='utf-8') as x:
        json.dump(index, x, ensure_ascii=False, indent=1)
        x.write('\n')
    print('index :', {k: (v['avec_image'], v['communes']) for k, v in deps.items()})


# ---------------------------------------------------------------------------------------------------------------
# Bloc-marque de l'État : Marianne (drapeau bleu-blanc-rouge, profil blanc) + « RÉPUBLIQUE FRANÇAISE » + devise.
# Géométrie reprise du composant « logo » du DSFR (_tool.scss) : pour une taille de caractère f, Marianne 2,75 f × f,
# devise 2,625 f de large, texte en capitales grasses, interligne 13/12,6.
# ---------------------------------------------------------------------------------------------------------------
BLEU, ROUGE = '#000091', '#E1000F'


def bloc_marque(setting):
    with open(setting, encoding='utf-8') as x:
        s = x.read()
    marianne = re.search(r"\$svg-marianne: '(<svg[^']*</svg>)';", s).group(1)
    devise = re.search(r"\$svg-motto: '(<svg[^']*</svg>)';", s).group(1)
    for v in (marianne, devise):
        if re.search(r'(?i)<script|on\w+=|xlink:href="(?!#)|href="(?!#)', v):
            raise SystemExit('SVG du DSFR inattendu (script, lien extérieur) : arrêt')
    corps_marianne = re.sub(r'^<svg[^>]*>|</svg>$', '', marianne)
    corps_devise = re.sub(r'^<svg[^>]*>|</svg>$', '', devise)
    # devise : sprite de 252 × 180 (version claire à gauche, 126 × 88) ; on garde la version claire (texte noir).
    f = 16  # unités du dessin : Marianne 44 × 16
    texte_y1, texte_y2 = 16 + f / 3 + f * 1.05 * 0.82, 16 + f / 3 + f * 1.05 * (0.82 + 13 / 12.6)
    haut_devise = texte_y2 + f * 0.55
    larg_devise = 2.625 * f
    h_devise = larg_devise * 88 / 126
    largeur, hauteur = 120, haut_devise + h_devise + 1
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {largeur} {hauteur:.2f}" width="{largeur * 4}" height="{hauteur * 4:.0f}" role="img" aria-label="République française. Liberté, Égalité, Fraternité">'
           f'<rect x="0" y="0" width="22" height="16" fill="{BLEU}"/><rect x="22" y="0" width="22" height="16" fill="{ROUGE}"/>'
           f'<svg x="0" y="-1" width="44" height="18" viewBox="0 0 44 18" overflow="hidden">{corps_marianne}</svg>'
           f'<g font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="{f * 1.05:.2f}" letter-spacing="-0.17" fill="#000">'
           f'<text x="0" y="{texte_y1:.2f}">RÉPUBLIQUE</text><text x="0" y="{texte_y2:.2f}">FRANÇAISE</text></g>'
           f'<svg x="0" y="{haut_devise:.2f}" width="{larg_devise:.2f}" height="{h_devise:.2f}" viewBox="0 0 126 88">{corps_devise}</svg>'
           '</svg>')
    dossier = os.path.join(DONNEES, 'etat')
    os.makedirs(dossier, exist_ok=True)
    chemin = os.path.join(dossier, 'bloc-marque.svg')
    with open(chemin, 'w', encoding='utf-8') as x:
        x.write(svg + '\n')
    print('écrit', chemin, len(svg), 'octets')
    chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    if not os.path.exists(chrome):
        print('Chrome absent : PNG non rendu')
        return
    with tempfile.TemporaryDirectory() as t:
        page = os.path.join(t, 'p.html')
        lp, hp = largeur * 4, round(hauteur * 4)
        with open(page, 'w', encoding='utf-8') as x:
            x.write(f'<!doctype html><html><body style="margin:0;background:#fff">{svg}</body></html>')
        png = os.path.join(dossier, 'bloc-marque.png')
        subprocess.run([chrome, '--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
                        f'--window-size={lp},{hp}', f'--screenshot={png}', 'file://' + page], check=True, capture_output=True, timeout=120)
        with open(png, 'rb') as x:
            d = x.read()
        print('écrit', png, len(d), 'octets', dims_png(d))


def main(args):
    if '--bloc-marque' in args:
        return bloc_marque(args[args.index('--bloc-marque') + 1])
    if '--index' in args:
        return ecrire_index()
    cache = os.path.join(tempfile.gettempdir(), 'infrabox-logos-cache')
    if '--cache' in args:
        i = args.index('--cache')
        cache = args[i + 1]
        args = args[:i] + args[i + 2:]
    hors_ligne = '--hors-ligne' in args
    net = Reseau(cache, hors_ligne)
    deps = [a for a in args if not a.startswith('-')]
    try:
        for dep in deps:
            preparer(net, dep)
    except Refus as e:
        print('REFUS :', e)
        sys.exit(2)
    finally:
        print(f'{net.appels} appels, {net.octets / 1e6:.1f} Mo lus')
    ecrire_index()


if __name__ == '__main__':
    main(sys.argv[1:])
