"""Prépare les données légères du module « Mouvements de terrain » (site/modules/terrain/donnees/), un fichier par département.

Entrées : les fiches publiques de l'IGN (Licence Ouverte 2.0), déjà téléchargées.
  --communes  communes-deux-releves.json : par commune, la part couverte par deux relevés laser et leurs années ;
  --rge       un dossier par département, avec les fiches de dalles du RGE ALTI 1 m (dalles.dbf) ;
  --lidar     les fiches des dalles du LiDAR HD (csv : coordonnees_nw, date_debut_acquisition, date_fin_acquisition) ;
  --compte    (facultatif) par commune, la part « meme_vol » où les deux relevés viennent du même vol ;
  --sources   l'image nationale des sources du RGE ALTI, au pas de 250 m (tif ou png), et --laser ses couleurs « laser » (npy).
Sorties :
  donnees/communes/<dep>.json  { date, communes: { insee: [état, part %, année avant, année après, LiDAR HD %, part en ligne %, part incertaine %, même vol %] } }
  donnees/dalles/<dep>.json    { x, y, l, h, cas: [[début avant, fin avant, début après, fin après, état], …], g: "…" }
      x, y : coin sud-ouest de la grille, en kilomètres Lambert 93 ; l, h : largeur et hauteur en dalles ;
      g : les lignes du nord au sud, en séries « nombre de dalles, rang du cas » écrites en base 36 (« 12.3 » : 38 dalles du cas 3 ; « 5 » : 5 dalles sans fiche).
      dates en jours depuis le 1/1/2000, null si inconnues.
      état : 0 comparable · 1 même vol ou moins d'un an d'écart · 2 ancien relevé sans laser · 3 en partie au laser · 4 pas de LiDAR HD publié · 5 l'ancien relevé servi en ligne n'est pas celui de la fiche

Usage : python preparer.py --communes … --rge … --lidar … --sources … --laser … --sortie site/modules/terrain/donnees
Demande numpy, pyogrio et rasterio.
"""
import argparse, collections, csv, datetime as dt, glob, json, os, re

import numpy as np
import pyogrio
import rasterio

# Départements où les couches servies en ligne sont en retard sur les fiches : on n'y accepte que les vols d'avant 2020.
EN_RETARD = {'04', '06', '07', '26', '39', '42', '58', '66', '71', '79', '86'}
ORIGINE = dt.date(2000, 1, 1).toordinal()
CHIFFRES = '0123456789abcdefghijklmnopqrstuvwxyz'


def jour(s):
    m = isinstance(s, str) and re.match(r'(\d{4})[/-](\d\d)[/-](\d\d)', s)
    return dt.date(*map(int, m.groups())).toordinal() - ORIGINE if m else None


def b36(n):
    s = ''
    while True:
        n, r = divmod(n, 36)
        s = CHIFFRES[r] + s
        if not n:
            return s


def lire_lidar(dossier):
    vols, vus = {}, set()
    for f in sorted(glob.glob(os.path.join(dossier, '*.csv'))):
        with open(f) as d:
            for r in csv.DictReader(d):
                if r['FID'] in vus or r['systeme_planimetrique'] != 'LAMB93' or not r['date_debut_acquisition']:
                    continue
                vus.add(r['FID'])
                x, y = map(int, r['coordonnees_nw'].split('-'))
                a = jour(r['date_debut_acquisition'])
                b = jour(r['date_fin_acquisition']) or a
                p = vols.get((x, y - 1))
                vols[(x, y - 1)] = (min(a, p[0]), max(b, p[1])) if p else (a, b)
    return vols


def main():
    p = argparse.ArgumentParser()
    for n in ('communes', 'rge', 'lidar', 'sources', 'laser', 'sortie'):
        p.add_argument('--' + n, required=True)
    p.add_argument('--compte')
    o = p.parse_args()
    for d in ('communes', 'dalles'):
        os.makedirs(os.path.join(o.sortie, d), exist_ok=True)
    ecrire = lambda f, v: open(os.path.join(o.sortie, f), 'w').write(json.dumps(v, ensure_ascii=False, separators=(',', ':')))

    c = json.load(open(o.communes))
    meme = json.load(open(o.compte)) if o.compte else {}
    par = collections.defaultdict(dict)
    for code, v in c['communes'].items():
        par[code[:3] if code[:2] == '97' else code[:2]][code] = [*v, meme.get(code, {}).get('meme_vol')]
    for dep, l in par.items():
        ecrire(f'communes/{dep}.json', dict(date=c['date'], communes=l))

    vols = lire_lidar(o.lidar)
    with rasterio.open(o.sources) as r:
        im = r.read()
    laser = np.isin((im[0].astype('uint32') << 16) + (im[1].astype('uint32') << 8) + im[2], np.load(o.laser))
    del im

    def en_ligne(x, y):  # la couche servie en ligne est-elle au laser sur cette dalle ?
        k, l = (x * 1000 - 95000) // 250, (7145000 - (y + 1) * 1000) // 250
        return 0 <= k < laser.shape[1] - 3 and 0 <= l < laser.shape[0] - 3 and laser[l:l + 4, k:k + 4].mean() >= .9

    bilan = collections.Counter()
    for dep in sorted(os.listdir(o.rge)):
        f = glob.glob(os.path.join(o.rge, dep, '**', 'dalles.dbf'), recursive=True)
        if not f:
            continue
        cases, cas = {}, {}
        for r in pyogrio.read_dataframe(f[0], read_geometry=False).itertuples():
            m = isinstance(r.NOM_DALLE, str) and re.search(r'(\d{4})_(\d{4})', r.NOM_DALLE)
            if not m:
                continue
            x, y = int(m[1]), int(m[2]) - 1
            part = (r.NB_LIDAR_T + r.NB_LIDAR_B) / 1e6
            a, b, h = jour(r.DATE_DEBUT), jour(r.DATE_FIN), vols.get((x, y))
            etat = (4 if not h else 2 if part < .1 else 1 if b is not None and h[0] - b < 365
                    else 5 if b is None or not en_ligne(x, y) and part >= .9 or dep in EN_RETARD and r.DATE_FIN >= '2020'
                    else 3 if part < .9 else 0)
            v = (a if a is not None else b, b, *(h or (None, None)), etat)
            cases[(x, y)] = cas.setdefault(v, len(cas))
            bilan[etat] += 1
        x0, y0 = min(k[0] for k in cases), min(k[1] for k in cases)
        x1, y1 = max(k[0] for k in cases), max(k[1] for k in cases)
        series = []
        for y in range(y1, y0 - 1, -1):
            for x in range(x0, x1 + 1):
                v = cases.get((x, y))
                if series and series[-1][1] == v:
                    series[-1][0] += 1
                else:
                    series.append([1, v])
        ecrire(f'dalles/{dep}.json', dict(x=x0, y=y0, l=x1 - x0 + 1, h=y1 - y0 + 1, cas=list(cas),
               g=','.join(b36(n) + ('' if v is None else '.' + b36(v)) for n, v in series)))
    noms = ['comparable', 'même vol', 'sans laser', 'en partie', 'pas de LiDAR HD', 'date inconnue en ligne']
    print({noms[k]: v for k, v in sorted(bilan.items())})
    for d in ('communes', 'dalles'):
        t = [os.path.getsize(f) for f in glob.glob(os.path.join(o.sortie, d, '*.json'))]
        print(d, len(t), 'fichiers', round(sum(t) / 1e6, 2), 'Mo, le plus lourd', round(max(t) / 1024), 'Ko')


if __name__ == '__main__':
    main()
