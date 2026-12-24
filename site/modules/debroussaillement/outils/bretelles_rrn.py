#!/usr/bin/env python3
"""Table des bretelles du réseau routier national, par département (donnees/bretelles/<dep>.json).

La BD TOPO ne dit pas qui gère une bretelle. La table « Gestionnaires du réseau routier national » du ministère chargé des
transports (data.gouv.fr, Licence Ouverte) le dit : chaque branche d'échangeur y a une route, un gestionnaire, une longueur,
un point de début et un point de fin en Lambert-93. js/bretelles.js cherche ces branches dans les bretelles de la commune.

Usage : python3 -I outils/bretelles_rrn.py gestionnaires-rrn-2026.csv
Le CSV est l'export du jeu « Gestionnaires du réseau routier national » (une ligne par tronçon entre deux repères), à
reprendre chaque année. Bibliothèque standard seule.
"""
import csv, json, os, re, sys

SORTIE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'donnees', 'bretelles')
# Numéro d'une branche : département, A ou N, 8 (concédé) ou 9 (non concédé), route sur 3 chiffres, échangeur, branche.
BRANCHE = re.compile(r'(\d[\dAB])([AN])[89](\d{3})(\w\w)(\w*)')
METROPOLE = [f'{i:02d}' for i in range(1, 96) if i != 20] + ['2A', '2B']


def main(source):
    deps, millesime, ecartees = {d: [] for d in METROPOLE}, '', 0
    with open(source, encoding='utf-8-sig', newline='') as fh:
        for r in csv.DictReader(fh):
            m = BRANCHE.fullmatch(r['route'])
            if not m:
                continue
            millesime = max(millesime, r['dateReferentiel'])
            try:
                pts = [round(float(r[k])) for k in ('xD', 'yD', 'xF', 'yF')]
                longueur = round(float(r['longueur']))
            except ValueError:
                ecartees += 1
                continue
            if longueur < 10:
                ecartees += 1
                continue
            ligne = [m[2] + str(int(m[3])), r['Gestionnaire'], *pts, longueur]
            # Une branche à cheval sur deux départements est rangée dans les deux.
            for d in {m[1], r['depPrD'].zfill(2)}:
                if d in deps:
                    deps[d].append(ligne)
    os.makedirs(SORTIE, exist_ok=True)
    total = 0
    for d, lignes in deps.items():
        # Un fichier même vide : la page sait alors qu'il n'y a pas de branche, sans requête en erreur.
        t = json.dumps({'source': 'Gestionnaires du réseau routier national, ministère chargé des transports (data.gouv.fr), Licence Ouverte',
                        'millesime': millesime, 'dep': d, 'format': '[route, gestionnaire, x début, y début, x fin, y fin, longueur en m], Lambert-93',
                        'branches': sorted(lignes)}, ensure_ascii=False, separators=(',', ':'))
        with open(os.path.join(SORTIE, d + '.json'), 'w', encoding='utf-8') as fh:
            fh.write(t.replace('],[', '],\n['))
        total += len(t)
    gros = max(deps, key=lambda d: len(deps[d]))
    print(f"{sum(map(len, deps.values()))} branches, {ecartees} écartées (sans longueur utile), {total / 1000:.0f} ko en tout, "
          f"le plus gros : {gros} ({os.path.getsize(os.path.join(SORTIE, gros + '.json')) / 1000:.0f} ko)")


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
