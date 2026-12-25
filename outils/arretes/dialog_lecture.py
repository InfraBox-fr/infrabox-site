"""Lecture des exports publics de DiaLog (DGITM, Licence Ouverte 2.0) : trois requêtes, sans compte.

  - deux exports CSV (temporaires, permanents) : tous les arrêtés publiés, échus compris, avec leurs emprises ;
  - l'export DATEX II : les arrêtés en vigueur et à venir, avec ce que le CSV ne dit pas : le n° donné par la collectivité,
    l'heure exacte (donc le bon jour à Paris), la vitesse et les périodes (jours, heures).
Ce module télécharge, puis lit. Il ne décide de rien et n'écrit aucun fichier du site (voir releve_dialog.py).

Dates : l'export CSV donne le jour en temps universel ; un arrêté qui commence le 1er septembre à 0 h, heure de Paris, y est
daté du 31 août. Pour les arrêtés en vigueur ou à venir, le jour est repris de DATEX, à l'heure de Paris. Pour les échus, que
DATEX ne contient pas, le jour reste celui du CSV : le début peut y être en avance d'un jour (dit dans la page).
"""
import csv
import datetime
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zlib
from zoneinfo import ZoneInfo

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import poli  # noqa: E402

BASE = 'https://dialog.beta.gouv.fr/api/regulations/'
PAS_S = 2.5                       # entre deux requêtes (règle : 2 s au moins)
CSV = (('temporaires', 'csv?status=all&category=temporaryRegulation'), ('permanents', 'csv?status=all&category=permanentRegulation'))
DATEX = 'datex.xml'
PARIS = ZoneInfo('Europe/Paris')
ADRESSE_PUBLIQUE = 'https://dialog.beta.gouv.fr/regulations/'

MESURES = {'Circulation interdite': 'interdite', 'Limitation de vitesse': 'vitesse', 'Stationnement interdit': 'stationnement',
           'Circulation alternée': 'alternee', 'Interdiction de dépasser': 'depasser', 'Sens unique': 'sens'}
_JSON_MESURES = {'noEntry': 'interdite', 'speedLimitation': 'vitesse', 'parkingProhibited': 'stationnement', 'alternateRoad': 'alternee',
                 'noOvertaking': 'depasser', 'oneWayTraffic': 'sens'}


class Incomplet(Exception):
    """Un fichier qui n'arrive pas en entier : rien n'est écrit à sa place."""


# ------------------------------------------------------------------------------------------------- téléchargement
def telecharger(url, fichier, fin=None, essais=3, robots=True):
    """Un fichier, en flux compressé ; écrit seulement s'il est complet (fin du flux, et marque de fin `fin` si donnée).
    Un refus (401, 403, 429) arrête tout : on ne contourne pas."""
    if robots and not poli.permis(url):
        raise PermissionError('robots.txt interdit : ' + url)
    hote = urllib.parse.urlparse(url).netloc
    for n in range(1, essais + 1):
        poli._attendre(hote, PAS_S if n == 1 else 30)
        req = urllib.request.Request(url, headers={'User-Agent': poli.UA, 'Accept-Encoding': 'gzip'})
        try:
            with urllib.request.urlopen(req, timeout=180) as r, open(fichier + '.tmp', 'wb') as f:
                d = zlib.decompressobj(31) if r.headers.get('Content-Encoding') == 'gzip' else None
                queue = b''
                while True:
                    b = r.read(1 << 16)
                    if not b:
                        break
                    b = d.decompress(b) if d else b
                    f.write(b)
                    queue = (queue + b)[-200:]
                if d:
                    b = d.flush()
                    f.write(b)
                    queue = (queue + b)[-200:]
                    if not d.eof:
                        raise IOError('flux coupé avant la fin')
            if fin and fin not in queue:
                raise IOError('fin du fichier absente')
            os.replace(fichier + '.tmp', fichier)
            return os.path.getsize(fichier)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429):
                raise SystemExit('DiaLog refuse la requête (%d) : arrêt, rien n’est contourné.' % e.code)
            print('essai %d : HTTP %d' % (n, e.code), flush=True)
        except (OSError, zlib.error) as e:
            print('essai %d : %s' % (n, e), flush=True)
    raise Incomplet('%s non lu après %d essai(s)' % (url, essais))


def exports(dossier, jour, telecharge=True):
    """Les deux exports CSV du jour, dans `dossier` ; ceux qui y sont déjà ne sont pas redemandés."""
    os.makedirs(dossier, exist_ok=True)
    out = {}
    for nom, chemin in CSV:
        f = os.path.join(dossier, 'dialog-%s-%s.csv' % (nom, jour))
        if not os.path.exists(f):
            if not telecharge:
                raise SystemExit('export absent : ' + f)
            print('DiaLog, %s : %d octets' % (nom, telecharger(BASE + chemin, f)), flush=True)
        if os.path.getsize(f) < 1000:
            raise SystemExit('export DiaLog vide : %s ; rien n’est écrit.' % f)
        out[nom] = f
    return out


def detail(dossier, jour, telecharge=True, source='datex'):
    """Le détail des arrêtés en vigueur et à venir, lu dans DATEX (une requête). Le serveur coupe parfois ce gros fichier
    (86 Mo) quand la connexion est lente (deux fois le 25/12/2026, après six minutes) : on passe alors à l'export JSON, page
    par page. Une page déjà là n'est pas redemandée : une passe interrompue reprend où elle en était."""
    f, pages = os.path.join(dossier, 'dialog-datex-%s.xml' % jour), os.path.join(dossier, 'dialog-json-%s' % jour)
    if os.path.exists(f):
        return lire_datex(f)
    if source == 'datex' and telecharge and not os.path.isdir(pages):
        try:
            print('DiaLog, DATEX II : %d octets' % telecharger(BASE + DATEX, f, fin=b'payload>', essais=1), flush=True)
            return lire_datex(f)
        except Incomplet as e:
            print('DATEX incomplet (%s) : export JSON, page par page' % e, flush=True)
    os.makedirs(pages, exist_ok=True)
    out = {}
    for statut in ('current', 'upcoming'):
        n, total = 1, 1
        while n <= total:
            g = os.path.join(pages, '%s-%03d.json' % (statut, n))
            if not os.path.exists(g):
                if not telecharge:
                    raise SystemExit('page absente : ' + g)
                telecharger(BASE + 'json?status=%s&pageSize=100&page=%d' % (statut, n), g)
            with open(g, encoding='utf-8') as h:
                d = json.load(h)
            total = d['metadata']['lastPage']
            out.update(lire_json(d['regulations']))
            if n % 10 == 0 or n == total:
                print('DiaLog, JSON %s : page %d sur %d, %d arrêtés' % (statut, n, total, len(out)), flush=True)
            n += 1
    return out


# ------------------------------------------------------------------------------------------------- outils
def empreinte(geo):
    """Empreinte d'une géométrie (coordonnées à 6 décimales) : relie une emprise du CSV à la même dans DATEX."""
    def arr(c):
        return [round(c[0], 6), round(c[1], 6)] if c and isinstance(c[0], (int, float)) else [arr(x) for x in c]

    def g(x):
        return [x.get('type'), [g(y) for y in x.get('geometries') or []] if 'geometries' in x else arr(x.get('coordinates') or [])]
    return hashlib.md5(json.dumps(g(geo or {}), separators=(',', ':')).encode()).hexdigest()


def jour_paris(iso, fin=False):
    """Heure universelle de DiaLog → jour à Paris. Une fin à 0 h pile est la fin de la veille."""
    if not iso:
        return None
    t = datetime.datetime.fromisoformat(iso.replace('Z', '+00:00')).astimezone(PARIS)
    if fin and t.hour == 0 and t.minute == 0:
        t -= datetime.timedelta(days=1)
    return t.date().isoformat()


def _minutes(h):
    """Heure d'un créneau (« 07:00:00+00:00 », écrite au 1er janvier 1970, où Paris est à UTC+1) → minutes à Paris."""
    m = re.match(r'(?:1970-01-01T|1969-12-31T)?(\d{2}):(\d{2}):\d{2}(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$', h or '')
    if not m:
        return None
    dec = m.group(3) or 'Z'
    d = 0 if dec == 'Z' else (1 if dec[0] == '+' else -1) * (int(dec[1:3]) * 60 + int(dec[-2:]))
    return (int(m.group(1)) * 60 + int(m.group(2)) - d + 60) % 1440


JOURS = {'monday': 1, 'tuesday': 2, 'wednesday': 3, 'thursday': 4, 'friday': 5, 'saturday': 6, 'sunday': 7}


def creneau(debut, fin):
    """[début, fin] en minutes ; None pour la journée entière (0 h à 23 h 59 ou 24 h)."""
    a, b = _minutes(debut), _minutes(fin)
    if a is None or b is None or (a == 0 and b in (0, 1439)) or a == b:
        return None
    return [a, b]


def periodes(brutes):
    """Périodes d'une mesure, sans doublon et regroupées : [{'d','f','j','h'}]. Deux périodes qui ne diffèrent que par le jour
    de la semaine n'en font qu'une."""
    par = {}
    for p in brutes:
        k = (p.get('d'), p.get('f'), json.dumps(p.get('h') or []))
        par.setdefault(k, set()).update(p.get('j') or range(1, 8))
    out = []
    for (d, f, h), j in par.items():
        o = {}
        if d:
            o['d'] = d
        if f:
            o['f'] = f
        if len(j) < 7:
            o['j'] = sorted(j)
        if json.loads(h):
            o['h'] = json.loads(h)
        out.append(o)
    return sorted(out, key=lambda o: (o.get('d') or '', o.get('f') or '', o.get('j') or [], o.get('h') or []))


# ------------------------------------------------------------------------------------------------- CSV
def lire_csv(fichiers):
    """{uuid: [lignes]} des arrêtés publiés ; la géométrie est gardée dans `_geo`, son empreinte dans `_e`."""
    csv.field_size_limit(10 ** 9)
    out = {}
    for f in fichiers:
        with open(f, encoding='utf-8-sig', newline='') as h:
            for r in csv.DictReader(h, delimiter=';'):
                if r.get('arrete_statut') != 'Publié':
                    continue
                try:
                    r['_geo'] = json.loads(r['geometrie']) if r.get('geometrie') else None
                except ValueError:
                    r['_geo'] = None
                r['geometrie'] = None
                r['_e'] = empreinte(r['_geo']) if r['_geo'] else None
                out.setdefault(r['arrete_uuid'], []).append(r)
    return out


# ------------------------------------------------------------------------------------------------- DATEX II
def _nom(e):
    return e.tag.rsplit('}', 1)[-1]


def _type_xsi(e):
    return next((v.rsplit(':', 1)[-1] for k, v in e.attrib.items() if k.endswith('}type')), '')


def _premier(e, nom):
    return next((x for x in e.iter() if _nom(x) == nom), None)


def _texte(e, nom):
    x = _premier(e, nom)
    return (x.text or '').strip() if x is not None else None


def _famille_datex(t):
    x = _type_xsi(t)
    if x == 'SpeedLimit':
        return 'vitesse'
    if x == 'StandingOrParkingRestriction':
        return 'stationnement'
    if x == 'AccessRestriction':
        return 'interdite'
    dit = ' '.join((y.text or '') for y in t.iter())
    return 'alternee' if 'singleAlternateLineTraffic' in dit else 'depasser' if re.search('overtak', dit, re.I) else 'sens' if re.search('oneWay|direction', dit, re.I) else 'autre'


def _periode_datex(v):
    """Une ValidityCondition → périodes. Les créneaux et les jours d'un même `validPeriod` vont ensemble."""
    spec = _premier(v, 'validityTimeSpecification')
    if spec is None:
        return []
    d, f = _texte(spec, 'overallStartTime'), _texte(spec, 'overallEndTime')
    base = {'d': jour_paris(d), 'f': jour_paris(f, True)}
    out = []
    for vp in (x for x in spec.iter() if _nom(x) == 'validPeriod'):
        h = [creneau(_texte(t, 'startTimeOfPeriod'), _texte(t, 'endTimeOfPeriod')) for t in vp.iter() if _nom(t) == 'recurringTimePeriodOfDay']
        j = [JOURS[(x.text or '').strip()] for x in vp.iter() if _nom(x) == 'applicableDay' and (x.text or '').strip() in JOURS]
        out.append(dict(base, h=sorted(x for x in h if x), j=j))
    return out or [dict(base, h=[], j=[])]


def lire_datex(fichier, tolere_coupure=False):
    """{uuid de l'arrêté: {'n', 'debut', 'fin', 'mesures': [{'t', 'v', 'p', 'e'}]}}."""
    out = {}
    try:
        for _, e in ET.iterparse(fichier, events=('end',)):
            if _nom(e) != 'trafficRegulationOrder':
                continue
            m = re.search(r'([0-9a-f-]{36})\s*$', _texte(e, 'publicUrl') or '')
            if m:
                val = next((x for x in e if _nom(x) == 'validityByOrder'), None)
                o = {'n': (_texte(e, 'regulationId') or '').rsplit('#', 1)[0].strip(), 'mesures': [],
                     'debut': jour_paris(_texte(val, 'overallStartTime')) if val is not None else None,
                     'fin': jour_paris(_texte(val, 'overallEndTime'), True) if val is not None else None}
                for reg in (x for x in e if _nom(x) == 'trafficRegulation'):
                    t = _premier(reg, 'typeOfRegulation')
                    v = _texte(reg, 'numericValue') if t is not None and _type_xsi(t) == 'SpeedLimit' else None
                    ps = [p for c in reg.iter() if _nom(c) == 'conditions' and _type_xsi(c) == 'ValidityCondition' for p in _periode_datex(c)]
                    es = set()
                    for g in (x for x in reg.iter() if _nom(x) == 'geoJsonGeometry'):
                        try:
                            es.add(empreinte(json.loads(g.text)))
                        except (TypeError, ValueError):
                            pass
                    o['mesures'].append({'t': _famille_datex(t) if t is not None else 'autre', 'v': float(v) if v else None, 'p': periodes(ps), 'e': es})
                out[m.group(1)] = o
            e.clear()
    except ET.ParseError:
        if not tolere_coupure:
            raise
    return out


# ------------------------------------------------------------------------------------------------- JSON (secours)
def lire_json(regulations):
    """La même chose depuis l'export JSON paginé, employé si DATEX ne vient pas en entier."""
    out = {}
    for r in regulations:
        o = {'n': (r.get('identifier') or '').strip(), 'debut': jour_paris(r.get('startDate')), 'fin': jour_paris(r.get('endDate'), True), 'mesures': []}
        for m in r.get('measures') or []:
            ps = []
            for p in m.get('periods') or []:
                j = []
                for x in (p.get('dailyRange') or {}).get('dayRanges') or []:
                    a, b = JOURS.get(x.get('firstDay')), JOURS.get(x.get('lastDay'))
                    if a and b:
                        j += [(a - 1 + i) % 7 + 1 for i in range((b - a) % 7 + 1)]
                h = [creneau(x.get('startTime'), x.get('endTime')) for x in p.get('timeSlots') or []]
                ps.append({'d': jour_paris(p.get('startDateTime')), 'f': jour_paris(p.get('endDateTime'), True), 'j': j, 'h': sorted(x for x in h if x)})
            es = set()
            for loc in m.get('locations') or []:
                try:
                    es.add(empreinte(json.loads(loc['geometry'])))
                except (KeyError, TypeError, ValueError):
                    pass
            v = m.get('maxSpeed')
            o['mesures'].append({'t': _JSON_MESURES.get(m.get('type'), 'autre'), 'v': float(v) if v else None, 'p': periodes(ps), 'e': es})
        out[r['uuid']] = o
    return out
