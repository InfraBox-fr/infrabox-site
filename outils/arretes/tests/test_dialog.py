"""Essais sans réseau du relevé complet de DiaLog (releve_dialog.py et ses briques)."""
import json
import os
import re
import sys

import pytest

ICI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ICI)

import dialog_lecture as L  # noqa: E402
import dialog_noms as N  # noqa: E402
import dialog_territoires as T  # noqa: E402
import releve_dialog as R  # noqa: E402


# ---------------------------------------------------------------------------------------------- textes
def test_un_numero_de_maison_ne_sort_jamais():
    e = {'emprise_type': 'Voie (rue, avenue, boulevard)', 'emprise_libelle': 'Rue de la Paix, Paris (75002)', 'emprise_debut': '12', 'emprise_fin': '24 bis'}
    r = N.lire_emprise(e)
    assert r['nom'] == 'Rue de la Paix' and r['portee'] == 'emplacement'
    assert not re.search(r'\d', json.dumps({k: v for k, v in r.items() if isinstance(v, str)}))


def nom(libelle, t='Voie (rue, avenue, boulevard)'):
    return N.lire_emprise({'emprise_type': t, 'emprise_libelle': libelle})['nom']


def test_le_nom_de_la_voie_reste_entier():
    # sans l'adjectif, c'est une autre voie (défaut trouvé à l'épreuve des 20 organisations)
    assert nom('Ancien Chemin De Cabris, Le Tignet (06530)') == 'Ancien Chemin de Cabris'
    assert nom('Petite Rue Breitung, Schweighouse-sur-Moder (67590)') == 'Petite Rue Breitung'
    assert nom('Rue de la Côte des Légendes, Kerlouan (29890)') == 'Rue de la Côte des Légendes'
    assert nom('Rue des 4 Vents, Garches (92380)') == 'Rue des 4 Vents'
    assert nom('Grand-Rue, Munster (68140)') == 'Grand-Rue'
    libre = 'Tracé de linéaire (voie)'
    assert nom('ANCIEN CHEMIN DE LA LAUZE', libre) == 'Ancien Chemin de la Lauze'
    assert nom('PARTIE HAUTE RUE FOCH POUR UN POMPAGE AU N°29', libre) == 'Rue Foch'
    assert nom('Carnin (59112)') == N.SANS_NOM            # la commune seule n'est pas une voie
    # un nombre en fin de nom peut être un n° de maison
    assert nom('Rue de la Paix 12, Garches (92380)') == 'Rue de la Paix'
    assert nom('Rue de la Paix 12 bis, Garches (92380)') == 'Rue de la Paix'


def test_numero_d_arrete():
    assert N.numero('2026-12') == '2026-12'
    assert N.numero('n° AP 2026/12') is not None
    assert N.numero('2026-12 DUPONT') is None            # un mot inconnu peut être un nom
    assert N.numero('Travaux chez M. Martin') is None
    assert N.numero('x@exemple.org 12') is None
    assert N.numero('01a1887a-2dfb-7e0c-a4fd-e70cd37bcb97') is None
    assert N.numero('Salon-de-Provence_19', {'salon de provence'}) is not None
    assert N.numero('') is None
    assert N.numero('173480#26-AT-2096') == '26-AT-2096' and N.numero('126055#2026_TPTM_5199') == '2026_TPTM_5199'
    assert N.numero('0911 en date du 16 mai 2013') is not None
    assert N.numero('173480#DUPONT') is None and N.numero('173480#') is None


def test_exceptions_liste_fermee():
    assert N.exceptions(['Riverains', "véhicules de l'entreprise Dupont", 'M. Durand']) == ['riverains', 'véhicules de chantier et d’entretien', N.AUTRES]
    assert N.exceptions(['', None]) == []
    permis = {f for _, f in N._EXCEPTIONS} | {N.AUTRES}
    assert set(N.exceptions(['taxi', 'déménagement autorisé', 'livreurs', '???'])) <= permis


# ---------------------------------------------------------------------------------------------- territoires
def test_nom_d_organisation_sans_balise():
    n = T.nom_affiche('Ma ville <img src=xxx onerror=alert(1)>', '21000000000000', 'autre', None, {}, {})
    assert '<' not in n and 'onerror' not in n


def test_genres():
    assert set(T.GENRES) >= {'commune', 'intercommunalité', 'département', 'DIR', 'préfecture', 'DDT', 'autre'}


# ---------------------------------------------------------------------------------------------- format allégé
def decoder(t):
    out, i, x, y = [], 0, 0, 0
    while i < len(t):
        d = []
        for _ in range(2):
            r = s = 0
            while True:
                c = ord(t[i]) - 63
                i += 1
                r |= (c & 0x1f) << s
                s += 5
                if c < 0x20:
                    break
            d.append(~(r >> 1) if r & 1 else r >> 1)
        y, x = y + d[0], x + d[1]
        out.append([round(x / 1e5, 5), round(y / 1e5, 5)])
    return out


def test_traces_encodes_a_un_metre_pres():
    assert R.encoder([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]) == '_p~iF~ps|U_ulLnnqC_mqNvxq`@'   # exemple public du format
    p = [[-4.48616, 48.39039], [-4.48617, 48.39039], [6.12345, 43.00001]]
    assert decoder(R.encoder(p)) == p
    g = {'type': 'GeometryCollection', 'geometries': [{'type': 'LineString', 'coordinates': p}, {'type': 'Point', 'coordinates': p[0]}]}
    e = R.encoder_geom(g)
    assert decoder(e['L'][0]) == p and decoder(e['P']) == [p[0]]
    assert R.encoder_geom(None) is None


def test_une_voie_en_boucle_garde_son_trace():
    import releve_reseaux_dialog as Q
    boucle = [[6.0, 48.0], [6.001, 48.0], [6.001, 48.001], [6.0, 48.001], [6.0, 48.0]]
    assert Q.geometrie_voie([{'type': 'LineString', 'coordinates': boucle}])['coordinates'] == boucle
    minuscule = [[2.399671, 48.929851], [2.399672, 48.929852]]                # moins d'un mètre : un point, sinon rien ne se voit
    assert Q.geometrie_voie([{'type': 'LineString', 'coordinates': minuscule}]) == {'type': 'Point', 'coordinates': [2.39967, 48.92985]}
    allee = [[6.0, 48.0], [6.001, 48.0], [6.003, 48.0], [6.002, 48.0]]      # dépasse le dernier point puis revient
    assert [6.003, 48.0] in Q.geometrie_voie([{'type': 'LineString', 'coordinates': allee}])['coordinates']


def test_etat_comme_la_page():
    j = '2026-12-25'
    a = lambda t, d, f: R.est({'type': t, 'debut': d, 'fin': f}, j)  # noqa: E731
    assert a('temporaire', '2026-12-01', '2026-12-25') == 'v'      # le dernier jour compte
    assert a('temporaire', '2026-12-01', '2026-12-24') == 'e'
    assert a('temporaire', '2027-01-01', '2027-01-02') == 'a'
    assert a('temporaire', '2026-12-01', None) == 'i'
    assert a('permanent', '2020-01-01', None) == 'v'


def test_codes_de_mesure_tous_connus_de_la_page():
    js = open(os.path.join(ICI, '..', '..', 'site', 'modules', 'arretes', 'js', 'dialog.mjs'), encoding='utf-8').read()
    familles = re.search(r'FAMILLES = Object\.freeze\(\{(.*?)\}\)', js, re.S).group(1)
    page = dict((c, f) for c, f in re.findall(r"(\w): '([^']+)'", familles))
    for famille, code in R.CODE_MESURE.items():
        assert page.get(code) == famille, (famille, code)


def test_echus_partages():
    voies = {str(i): {'nom': 'Rue %d' % i, 'geom': {'type': 'LineString', 'coordinates': [[1 + i / 1000, 45], [1 + i / 1000, 45.001]]}} for i in range(40)}
    arretes = [{'id': 'dialog-%04d' % i, 'fin': '2026-01-%02d' % (1 + i % 28), 'voies': [{'cle': str(i)}]} for i in range(40)]
    fichiers = {'echus.json': {'format': 'x', 'arretes': arretes, 'voies': voies}}
    tete = {'releve': {'decoupe': {'echus': {'f': 'echus.json', 'arretes': 40}}}}
    R.partager_echus(tete, fichiers, lambda x: 100)
    assert list(fichiers) == ['echus.json']                          # léger : rien ne change
    R.partager_echus(tete, fichiers, lambda x: len(x['arretes']) * R.ECHUS_KO * 1024 // 15)      # 15 par fichier
    assert tete['releve']['decoupe']['echus']['suite'] == ['echus-2.json', 'echus-3.json']
    ids = [a['id'] for f in fichiers.values() for a in f['arretes']]
    assert sorted(ids) == sorted(a['id'] for a in arretes)
    assert all({v['cle'] for a in f['arretes'] for v in a['voies']} == set(f['voies']) for f in fichiers.values())
    assert fichiers['echus.json']['arretes'][0]['fin'] >= fichiers['echus-3.json']['arretes'][-1]['fin']


def test_traces_repetes_d_un_echu_reunis():
    pytest.importorskip('shapely')
    ligne = [[2 + i / 1e4, 48 + (i % 2) / 1e3] for i in range(R.POINTS_REUNIS)]
    sans = lambda: {'nom': N.SANS_NOM, 'geom': {'type': 'LineString', 'coordinates': ligne}}  # noqa: E731
    base = {'type': 'temporaire', 'debut': '2024-07-14', 'detail': [], 'voies': [{'cle': '0'}, {'cle': '1'}]}
    voies, echu = {'0': sans(), '1': sans()}, dict(base, id='dialog-a', fin='2024-09-09')
    assert R.reunir_traces([echu], voies, '2026-12-25') == ['dialog-a']
    assert list(voies) == ['0'] and echu['voies'] == [{'cle': '0'}]
    # en vigueur, ou nommé : rien ne bouge ; une voie nommée à côté est gardée
    voies = {'0': sans(), '1': dict(sans(), nom='Rue de Clichy'), '2': sans()}
    e2 = dict(base, id='dialog-d', fin='2024-09-09', voies=[{'cle': '0'}, {'cle': '1'}, {'cle': '2'}])
    assert R.reunir_traces([e2], voies, '2026-12-25') == ['dialog-d'] and e2['voies'] == [{'cle': '0'}, {'cle': '1'}] and voies['1']['nom'] == 'Rue de Clichy'
    voies = {'0': sans(), '1': sans()}
    assert R.reunir_traces([dict(base, id='dialog-b', fin='2027-01-01')], voies, '2026-12-25') == [] and len(voies) == 2
    voies['1']['nom'] = 'Rue de Clichy'
    assert R.reunir_traces([dict(base, id='dialog-c', fin='2024-09-09')], voies, '2026-12-25') == [] and len(voies) == 2


def test_archive_reproductible(tmp_path):
    d = tmp_path / 'd'
    (d / 'commune-29019').mkdir(parents=True)
    (d / 'index.json').write_text('{}')
    (d / 'commune-29019' / 'echus.json').write_text(json.dumps({'a': 1}))
    (d / 'note.txt').write_text('hors archive')
    a, n = R.archiver(str(d), str(tmp_path / '1.tar.gz'))
    os.utime(d / 'index.json', (1, 1))
    b, _ = R.archiver(str(d), str(tmp_path / '2.tar.gz'))
    assert a == b and n == 2


# ---------------------------------------------------------------------------------------------- lecture
def test_jour_de_paris():
    assert L.jour_paris('2026-12-24T23:00:00Z') == '2026-12-25'
    assert L.jour_paris('2026-07-01T22:00:00+00:00') == '2026-07-02'
