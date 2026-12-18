"""Lecture par règles des plannings hebdomadaires de la DIR Méditerranée (Centre autoroutier de
Marseille). Une ligne = une restriction programmée, avec son n° d'arrêté (« N° AUTORISATION »).
Les colonnes « chef du CEI » et « nom du CEE » portent des noms de personnes : elles ne sont
JAMAIS lues. Le commentaire libre n'est pas recopié : on n'en tire que les PR et un motif.
Usage : planning.py <pdf...> > sortie.json"""
import re, sys, json, pypdf

COLS = [(0, 'axe'), (90, 'restriction'), (290, 'localisation'), (465, 'horaires'),
        (612, 'autorisation'), (780, 'cei'), (920, None), (1035, None), (1168, 'commentaire')]
MOIS = {m: i + 1 for i, m in enumerate('janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split())}

def colonne(x):
    nom = None
    for seuil, n in COLS:
        if x >= seuil: nom = n
    return nom

def items(page):
    out = []
    def v(t, cm, tm, fd, fs):
        t = ' '.join(t.split())
        if t: out.append((tm[4], tm[5], t))
    page.extract_text(visitor_text=v)
    return out

ENTETE = {'AXE', 'RESTRICTIONS', 'LOCALISATION', 'HORAIRES', 'N° AUTORISATION', 'CEI', 'CHEF DU', 'CEI',
          'CHEF DU CEI', 'NOM DU CEE', 'COMMENTAIRE'}
PERIODE = re.compile(r'^(Journée|Nuit) du (\w+) (\d+|\w+)', re.I)
PR = re.compile(r'(?:PR|PK)\s*(\d+)(?:\s*\+\s*(\d+))?\s*(?:=>|au|à|-)\s*(?:PR|PK)?\s*(\d+)(?:\s*\+\s*(\d+))?', re.I)
PR1 = re.compile(r'(?:PR|PK)\s*(\d+)(?:\s*\+\s*(\d+))?', re.I)
AXE = re.compile(r'^(A\d{1,3}|N\d{1,4}|RN\d{1,4})\b(.*)$')

def lire(chemin):
    r = pypdf.PdfReader(chemin)
    tout = ' '.join((p.extract_text() or '') for p in r.pages[:1])
    m = re.search(r'Période du \w+ (\d+) (\w+) (\d{4}) au \w+ (\d+) (\w+) (\d{4})', tout)
    lignes, periode = [], None
    for page in r.pages:
        its = sorted(items(page), key=lambda t: (t[1], t[0]))
        # débuts de lignes : texte dans la colonne axe
        courant = None
        y_entete = [y for x, y, t in its if t in ENTETE or (x < 90 and PERIODE.match(t))]
        for x, y, t in its:
            if x < 90 and PERIODE.match(t):
                periode = t; courant = None
                suite = ' '.join(u for xx, yy, u in its if abs(yy - y) < 3 and xx >= 90)
                periode = (t + ' ' + suite).strip(); continue
            if any(abs(y - ye) < 3 for ye in y_entete): continue
            if t.startswith('Page ') or t.startswith('Restriction de circulation') or t.startswith('Secteur') or t.startswith('Les restrictions') or t.startswith('Période'):
                continue
            col = colonne(x)
            if col == 'axe' and AXE.match(t):
                courant = {'periode': periode, 'y0': y, **{c: [] for _, c in COLS if c}}
                lignes.append(courant)
            if courant is None or col is None: continue
            if periode and x < 90 and t.startswith(('Journée', 'Nuit')): continue
            courant[col].append(t)
    res = []
    for l in lignes:
        axe_txt = ' '.join(l['axe'])
        m2 = AXE.match(axe_txt)
        com = ' '.join(l['commentaire'])
        pr = PR.search(com) or PR.search(' '.join(l['localisation']))
        prs = None
        if pr:
            a, b, c, d = pr.groups()
            prs = [[int(a), int(b or 0)], [int(c), int(d or 0)]]
            prs_txt = pr.group(0)
        else:
            p1 = PR1.search(com)
            if p1:
                prs = [[int(p1.group(1)), int(p1.group(2) or 0)]] * 2
        motif = 'travaux' if re.search(r'travaux|chantier|entretien|fauchage|curage|nettoyage|balayage', com, re.I) else (
                'déviation décrite' if re.search(r'déviation', com, re.I) else ('autre' if com else ''))
        res.append({
            'periode': l['periode'], 'route': m2.group(1).replace('RN', 'N'), 'sens': m2.group(2).strip(),
            'restriction': ' '.join(l['restriction']), 'localisation': ' '.join(l['localisation']),
            'horaires': ' '.join(l['horaires']), 'autorisation': ' '.join(l['autorisation']),
            'cei': ' '.join(l['cei']), 'pr': prs, 'motif': motif,
            'deviation': bool(re.search(r'déviation', com, re.I))})
    return res

if __name__ == '__main__':
    out = []
    for f in sys.argv[1:]:
        for l in lire(f):
            l['source'] = f.rsplit('/', 1)[1]; out.append(l)
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
