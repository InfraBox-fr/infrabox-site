"""Archivage hebdomadaire du planning des restrictions programmées de la DIR Méditerranée (réseau autoroutier de
Marseille). La DIR ne garde en ligne que 8 semaines : ce script en garde la trace chez nous.

Ce qu'il fait, à chaque passe (idempotent : relancé deux fois, il ne change rien d'autre que la date de la passe) :
  1. lit la page « Prévisions de fermetures temporaires sur le réseau autoroutier de Marseille » (robots.txt lu,
     `User-Agent: client-generique/1.0`, une requête par 1,2 s au plus : `poli.py`) et la liste des PDF de planning ;
  2. télécharge chaque PDF et le garde UNE fois, d'après son empreinte SHA-256 (`pdf/<date>_<empreinte>_<nom>.pdf`) ;
     un PDF déjà connu ne met à jour que sa date « vu pour la dernière fois » ;
  3. lit chaque NOUVEAU PDF (`planning.py` ; les colonnes « chef du CEI » et « nom du CEE », qui nomment des agents,
     ne sont jamais lues, ni le commentaire libre) et ajoute ses restrictions à `restrictions.json` (une restriction
     vue dans plusieurs plannings n'est gardée qu'une fois) ;
  4. replace toutes les restrictions par PR sur la BD TOPO (`pr.py`, référentiel gardé dans `referentiel/`) et réécrit
     `restrictions.geojson` (cumul, une entité par restriction et par chaussée) et `index.json`.
  Option `--exporter-site <dossier donnees du module arretes>` : écrit aussi `restrictions-dirmed.json` pour le site.

Source : site de la DIR Méditerranée, licence etalab-2.0 (Licence Ouverte 2.0). Le planning n'est PAS l'arrêté :
« restriction programmée d'après le planning publié par la DIR ; texte de l'arrêté non publié ».

Codes de sortie : 0 passe faite ; 2 aucun planning trouvé sur la page (gabarit changé ?) ; 3 un PDF nouveau ne donne
aucune ligne (gabarit du PDF changé ?) ; 4 passe déjà en cours (verrou) ; 1 autre erreur.

Usage : archiver_planning.py [--archive ~/Developer/infrabox-releves/arretes-dirmed] [--exporter-site DOSSIER]
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import sys
import time

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
from poli import obtenir  # noqa: E402
import planning as lecteur  # noqa: E402
import pr as P  # noqa: E402
from releve_reseaux_dialog import _dp  # noqa: E402 : simplification des tracés (3 m) pour le site

DIRMED = 'https://www.dir.mediterranee.developpement-durable.gouv.fr/'
PAGE = DIRMED + 'previsions-de-fermetures-temporaires-sur-le-reseau-a1206.html'
ARCHIVE = os.path.expanduser('~/Developer/infrabox-releves/arretes-dirmed')
FORMAT = 'infrabox-planning-dirmed/1'
SOURCE = {'nom': 'DIR Méditerranée — prévisions de fermetures temporaires sur le réseau autoroutier de Marseille',
          'url': PAGE, 'licence': 'Licence Ouverte 2.0 (etalab-2.0)',
          'mention': "D'après le planning publié par la DIR Méditerranée (etalab-2.0) ; texte de l'arrêté non publié. "
                     "Restriction programmée, pas un arrêté : seul l'arrêté fait foi."}
MOIS = {m: i + 1 for i, m in enumerate('janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split())}
CHAMPS = ('periode', 'route', 'sens', 'restriction', 'localisation', 'horaires', 'autorisation', 'pr', 'motif', 'deviation')


def maintenant():
    return datetime.datetime.now().strftime('%Y-%m-%d %H:%M')


def jour_iso(periode):
    m = re.search(r'(\d{1,2}) (\w+) (20\d\d)', periode or '')
    if not m or m.group(2).lower() not in MOIS:
        return None
    return '%s-%02d-%02d' % (m.group(3), MOIS[m.group(2).lower()], int(m.group(1)))


def periode_du_pdf(chemin):
    import pypdf
    t = ' '.join(' '.join((p.extract_text() or '').split()) for p in pypdf.PdfReader(chemin).pages[:1])
    m = re.search(r'Période du \w+ (\d+) (\w+) (\d{4}) au \w+ (\d+) (\w+) (\d{4})', t)
    if not m or m.group(2).lower() not in MOIS or m.group(5).lower() not in MOIS:
        return None
    a, b, c, d, e, f = m.groups()
    return ['%s-%02d-%02d' % (c, MOIS[b.lower()], int(a)), '%s-%02d-%02d' % (f, MOIS[e.lower()], int(d))]


def cle(r):
    return hashlib.sha1(json.dumps([r.get(k) for k in CHAMPS], ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]


def lire_json(f, defaut):
    try:
        return json.load(open(f))
    except (OSError, ValueError):
        return defaut


def ecrire_json(f, d, indent=None):
    tmp = f + '.tmp'
    json.dump(d, open(tmp, 'w'), ensure_ascii=False, indent=indent)
    os.replace(tmp, f)  # écriture atomique : une passe interrompue ne laisse pas de fichier tronqué


def journal(archive, msg):
    ligne = '%s %s' % (maintenant(), msg)
    print(ligne, flush=True)
    with open(os.path.join(archive, 'journal.log'), 'a') as j:
        j.write(ligne + '\n')


def placer_tout(restrictions, reseau):
    feats, bilan = [], {}
    for r in restrictions:
        base = {k: r.get(k) for k in ('cle', 'route', 'sens', 'restriction', 'localisation', 'horaires', 'motif', 'deviation')}
        base.update({'arrete': r.get('autorisation') or None, 'jour': jour_iso(r.get('periode')),
                     'nuit': (r.get('periode') or '').startswith('Nuit'), 'premier_vu': r.get('premier_vu'),
                     'plannings': r.get('vu_dans'), 'texte_arrete_publie': False})
        if not r.get('pr'):
            bilan['sans PR lu'] = bilan.get('sans PR lu', 0) + 1
            feats.append({'type': 'Feature', 'geometry': None, 'properties': dict(base, rattachement='aucun PR lu')})
            continue
        deux = bool(re.search(r'deux sens', r.get('sens') or '', re.I))
        places, motif = reseau.placer(r['route'], r['pr'][0], r['pr'][1], deux)
        bilan[motif] = bilan.get(motif, 0) + 1
        prs = {'pr_debut': '%d+%03d' % tuple(r['pr'][0]), 'pr_fin': '%d+%03d' % tuple(r['pr'][1])}
        if not places:
            feats.append({'type': 'Feature', 'geometry': None, 'properties': dict(base, rattachement=motif, **prs)})
        for sid, cote, geom, longueur in places:
            feats.append({'type': 'Feature', 'geometry': geom, 'properties': dict(
                base, rattachement=motif, section=sid, cote=cote, longueur_m=round(longueur), **prs)})
    return feats, bilan


def passe(archive, rafraichir_referentiel=False):
    os.makedirs(os.path.join(archive, 'pdf'), exist_ok=True)
    fi, fr_ = os.path.join(archive, 'index.json'), os.path.join(archive, 'restrictions.json')
    index = lire_json(fi, {'format': FORMAT, 'source': SOURCE, 'plannings': [], 'passes': []})
    restrictions = lire_json(fr_, [])
    par_cle = {r['cle']: r for r in restrictions}
    par_empreinte = {p['sha256']: p for p in index['plannings']}
    jour = datetime.date.today().isoformat()

    h = obtenir(PAGE)[0].decode('utf-8', 'replace')
    liens = sorted(set(re.findall(r'href="(IMG/pdf/[^"]*planning[^"]*\.pdf)"', h, re.I)))
    if not liens:
        journal(archive, 'ERREUR : aucun planning trouvé sur la page (gabarit changé ?)')
        index['passes'].append({'date': maintenant(), 'liens': 0, 'nouveaux': 0, 'erreur': 'aucun planning'})
        ecrire_json(fi, index, 1)
        return 2
    nouveaux, sans_ligne, ajoutees = 0, [], 0
    for lien in liens:
        url = DIRMED + lien
        octets = obtenir(url)[0]
        emp = hashlib.sha256(octets).hexdigest()
        nom = lien.rsplit('/', 1)[1]
        if emp in par_empreinte:
            par_empreinte[emp]['dernier_vu'] = jour
            if url not in par_empreinte[emp]['urls']:
                par_empreinte[emp]['urls'].append(url)
            continue
        fichier = 'pdf/%s_%s_%s' % (jour, emp[:12], re.sub(r'[^\w.-]', '_', nom))
        with open(os.path.join(archive, fichier + '.tmp'), 'wb') as f:
            f.write(octets)
        os.replace(os.path.join(archive, fichier + '.tmp'), os.path.join(archive, fichier))
        lignes = lecteur.lire(os.path.join(archive, fichier))
        p = {'nom': nom, 'urls': [url], 'sha256': emp, 'taille': len(octets), 'fichier': fichier, 'premier_vu': jour,
             'dernier_vu': jour, 'periode': periode_du_pdf(os.path.join(archive, fichier)), 'lignes': len(lignes)}
        index['plannings'].append(p)
        par_empreinte[emp] = p
        nouveaux += 1
        if not lignes:
            sans_ligne.append(nom)
        for l in lignes:
            l.pop('cei', None)  # nom du centre d'entretien : inutile ici, jamais publié
            k = cle(l)
            if k in par_cle:
                if emp[:12] not in par_cle[k]['vu_dans']:
                    par_cle[k]['vu_dans'].append(emp[:12])
                continue
            l.pop('source', None)
            r = dict(l, cle=k, premier_vu=jour, vu_dans=[emp[:12]])
            restrictions.append(r)
            par_cle[k] = r
            ajoutees += 1
    for p in index['plannings']:
        if not p.get('periode') and os.path.exists(os.path.join(archive, p['fichier'])):
            p['periode'] = periode_du_pdf(os.path.join(archive, p['fichier']))
    restrictions.sort(key=lambda r: (jour_iso(r.get('periode')) or '', r.get('route') or '', r.get('autorisation') or '', r['cle']))
    ecrire_json(fr_, restrictions, 1)

    dossier_ref = os.path.join(archive, 'referentiel')
    if rafraichir_referentiel:
        for f in os.listdir(dossier_ref) if os.path.isdir(dossier_ref) else []:
            os.remove(os.path.join(dossier_ref, f))
    reseau = P.referentiel('13', cache=dossier_ref, gestionnaire='DIR M', obtenir=obtenir)
    feats, bilan = placer_tout(restrictions, reseau)
    ecrire_json(os.path.join(archive, 'restrictions.geojson'), {'type': 'FeatureCollection', 'source': SOURCE, 'features': feats})
    index['plannings'].sort(key=lambda p: ((p.get('periode') or [''])[0], p['premier_vu']))
    index.update({'format': FORMAT, 'source': SOURCE, 'mis_a_jour': maintenant(), 'restrictions': len(restrictions),
                  'rattachement': bilan, 'referentiel': 'BD TOPO (IGN), point_de_repere et section_de_points_de_repere, DIR Méditerranée, 13'})
    index['passes'].append({'date': maintenant(), 'liens': len(liens), 'nouveaux': nouveaux, 'restrictions_ajoutees': ajoutees})
    ecrire_json(fi, index, 1)
    journal(archive, 'passe faite : %d planning(s) en ligne, %d nouveau(x), %d restriction(s) ajoutée(s), %d au total, %d planning(s) archivé(s)'
            % (len(liens), nouveaux, ajoutees, len(restrictions), len(index['plannings'])))
    if sans_ligne:
        journal(archive, 'ALERTE : aucune ligne lue dans %s (gabarit du PDF changé ?)' % ', '.join(sans_ligne))
        return 3
    return 0


# ------------------------------------------------------------------------------------- export pour le site
def exporter_site(archive, dossier, siret='13000176100365', nom='Direction interdépartementale des routes Méditerranée (DIRMED)'):
    """Couche « restrictions programmées » du module arretes : une restriction par ligne de planning, ses chaussées
    placées par PR. Aucun nom d'agent, aucun commentaire libre, aucun texte d'arrêté (il n'est pas publié)."""
    # personnes.py (garde des données personnelles du module) est dans le même dossier que ce script (ICI, déjà dans sys.path)
    index = lire_json(os.path.join(archive, 'index.json'), None)
    geo = lire_json(os.path.join(archive, 'restrictions.geojson'), None)
    if not index or not geo:
        raise SystemExit("archive vide : lancer d'abord une passe")
    par = {}
    for f in geo['features']:
        p = f['properties']
        r = par.setdefault(p['cle'], {
            'id': 'planning-' + p['cle'], 'arrete': p.get('arrete'), 'route': p['route'], 'sens': p.get('sens') or None,
            'restriction': p.get('restriction') or None, 'localisation': p.get('localisation') or None,
            'horaires': p.get('horaires') or None, 'jour': p.get('jour'), 'nuit': bool(p.get('nuit')),
            'pr_debut': p.get('pr_debut'), 'pr_fin': p.get('pr_fin'), 'rattachement': p.get('rattachement'),
            'premier_vu': p.get('premier_vu'), 'chaussees': []})
        if f['geometry']:
            g = f['geometry']
            arr = (lambda c: [round(c[0], 5), round(c[1], 5)])
            g = {'type': g['type'], 'coordinates': arr(g['coordinates']) if g['type'] == 'Point' else [arr(c) for c in _dp(g['coordinates'], 3.0)]}
            r['chaussees'].append({'cote': p.get('cote'), 'geom': g})
    # une ligne sans date est un débris de lecture (bas de page qui liste des autoroutes) : jamais publiée
    restr = sorted((r for r in par.values() if r['jour']), key=lambda r: (r['jour'] or '', r['route'], r['arrete'] or '', r['id']))
    periodes = [p['periode'] for p in index['plannings'] if p.get('periode')]
    doc = {'format': 'infrabox-restrictions/1', 'reseau': {'siret': siret, 'nom': nom},
           'releve': {'date': index['mis_a_jour'][:10], 'sources': [dict(SOURCE, collecte=index['mis_a_jour'][:10]),
                      {'nom': 'BD TOPO (IGN), points de repère (PR) de la DGITM', 'url': 'https://geoservices.ign.fr/bdtopo',
                       'licence': 'Licence Ouverte 2.0', 'mention': '© IGN — BD TOPO, Licence Ouverte 2.0', 'collecte': index['mis_a_jour'][:10]}],
                      'plannings': len(index['plannings']), 'du': min(p[0] for p in periodes) if periodes else None,
                      'au': max(p[1] for p in periodes) if periodes else None, 'rattachement': index.get('rattachement')},
           'avertissement': "Restrictions programmées d'après le planning publié par la DIR ; texte de l'arrêté non publié. "
                            "Ce n'est pas l'arrêté : seul l'arrêté fait foi.",
           'restrictions': restr}
    # garde des données personnelles du module (même motif que la page)
    try:
        import personnes
        retraits = []
        doc = personnes.nettoyer(doc, retraits=retraits)
        if retraits:
            print('garde des données personnelles :', retraits[:10], file=sys.stderr)
    except ImportError:
        print('personnes.py introuvable : garde non appliquée', file=sys.stderr)
        raise
    f = os.path.join(dossier, 'restrictions-dirmed.json')
    json.dump(doc, open(f, 'w'), ensure_ascii=False, separators=(',', ':'))
    # la ligne du réseau dans l'index du module : la couche s'y accroche (le réseau lui-même vient de DiaLog)
    fi = os.path.join(dossier, 'index.json')
    idx = json.load(open(fi))
    ligne = next((x for x in idx.setdefault('reseaux', []) if x['siret'] == siret), None)
    if ligne is None:
        raise SystemExit("réseau %s absent de l'index : lancer d'abord releve_reseaux_dialog.py" % siret)
    ligne.update(restrictions='restrictions-dirmed.json', restrictions_n=len(restr), restrictions_releve=doc['releve']['date'])
    json.dump(idx, open(fi, 'w'), ensure_ascii=False, indent=1)
    return f, len(restr)


def principal():
    ap = argparse.ArgumentParser(description='Archivage hebdomadaire du planning de la DIR Méditerranée')
    ap.add_argument('--archive', default=ARCHIVE)
    ap.add_argument('--rafraichir-referentiel', action='store_true', help='relire la BD TOPO (sinon le cache est gardé)')
    ap.add_argument('--exporter-site', metavar='DOSSIER', help="dossier donnees/ du module arretes : écrit restrictions-dirmed.json")
    ap.add_argument('--sans-passe', action='store_true', help="n'exporter que (pas de téléchargement)")
    a = ap.parse_args()
    archive = os.path.abspath(a.archive)
    os.makedirs(archive, exist_ok=True)
    verrou = os.path.join(archive, '.verrou')
    if os.path.exists(verrou) and time.time() - os.path.getmtime(verrou) < 3 * 3600:
        print('passe déjà en cours (verrou %s)' % verrou, file=sys.stderr)
        return 4
    open(verrou, 'w').write(str(os.getpid()))
    try:
        code = 0
        if not a.sans_passe:
            try:
                code = passe(archive, a.rafraichir_referentiel)
            except Exception as e:  # noqa: BLE001 : tout incident est noté au journal
                journal(archive, 'ERREUR %s : %s' % (type(e).__name__, e))
                return 1
        if a.exporter_site and code in (0, 3):
            f, n = exporter_site(archive, os.path.abspath(a.exporter_site))
            journal(archive, 'export pour le site : %s (%d restrictions)' % (f, n))
        return code
    finally:
        os.remove(verrou)


if __name__ == '__main__':
    sys.exit(principal())
