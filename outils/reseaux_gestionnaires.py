"""Liste des gestionnaires de réseaux routiers reconnus par l'accueil : `site/donnees/reseaux.json`.

Directions interdépartementales des routes (DIR), départements et collectivités à statut particulier, régions et métropoles
qui gèrent des routes, sociétés concessionnaires d'autoroutes. Pour chacun : noms, façons de l'écrire, longueur, communes
et départements traversés, routes.

Sources (toutes en Licence Ouverte) :
  - « Gestionnaires du réseau routier national » (ministère chargé des transports, data.gouv.fr), table au 1er janvier 2026,
    lue par l'API tabulaire de data.gouv.fr : longueurs, routes et départements des DIR, des régions et des sociétés ;
    « Bornage du réseau routier national » (même éditeur, même date) : points de repère, pour situer chaque gestionnaire ;
  - BD TOPO de l'IGN, couche `route_numerotee_ou_nommee` (WFS de la Géoplateforme) : tracés, d'où les communes traversées,
    et longueurs des routes départementales et métropolitaines ;
  - contours communaux d'Etalab (`outils/releves_nationaux/contours.py`), les mêmes que ceux des comptes par commune ;
  - page « Péages des autoroutes » du ministère : liste des sociétés concessionnaires (recopiée dans SOCIETES).

Longueurs : axe de la route, les deux chaussées comptées une fois, sans les bretelles.
  - DIR, régions (métropole), sociétés : somme de la colonne « longueur » de la table du ministère, qui suit l'axe.
  - Départements, métropoles, outre-mer : tracés de la BD TOPO ; un morceau de route qui en longe un autre du même numéro, à
    moins de 40 m, compte pour moitié ; un tronçon commun à deux routes compte une fois.
Une commune est « traversée » si au moins 100 m du réseau y passent (contours simplifiés à 50 m).

Réseau poli : `User-Agent: client-generique/1.0`, une requête toutes les 2 s, arrêt sur un refus (403, 429). Rien n'est envoyé.
Python 3.10 ou plus, avec numpy et shapely (mêmes besoins que `outils/releves_nationaux`). TRAVAIL : dossier hors du dépôt.

  python outils/releves_nationaux/contours.py --travail $TRAVAIL      # si les contours n'y sont pas déjà
  python outils/reseaux_gestionnaires.py --travail $TRAVAIL --telecharger    # environ 15 min, 150 Mo ; reprend où il s'est arrêté
  python outils/reseaux_gestionnaires.py --travail $TRAVAIL           # environ 5 min ; écrit le fichier et le rapport de contrôle
  node outils/essais-reseaux.mjs
"""
import argparse
import collections
import csv
import gzip
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ICI, "releves_nationaux"))
SITE = os.path.join(ICI, "..", "site")
UA = "client-generique/1.0"
WFS = "https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&OUTPUTFORMAT=application/json&SORTBY=cleabs&TYPENAMES=BDTOPO_V3:"
# Identifiants des ressources sur data.gouv.fr, à changer à chaque millésime : jeux 57a84262c751df5b85bb5dd4 (gestionnaires), 57a83c3dc751df5b90bb5dd5 (bornage).
MILLESIME = "2026"
TABULAIRE = "https://tabular-api.data.gouv.fr/api/resources/"
TABLES = {  # fichier local → ressource ; le bornage dépasse 50 000 lignes, la limite de l'API par fichier : réseau concédé (C), puis non concédé (N)
    f"gestionnaires-rrn-{MILLESIME}.csv": "43b1cd6e-36ce-41be-9182-0f34b7fa7afb/data/csv/",
    f"bornage-rrn-{MILLESIME}-C.csv": "850d8a70-4607-4247-91ad-b24e6f315c8a/data/csv/?Concession%20PR__exact=C",
    f"bornage-rrn-{MILLESIME}-N.csv": "850d8a70-4607-4247-91ad-b24e6f315c8a/data/csv/?Concession%20PR__exact=N",
}
TYPES_BDTOPO = ["Autoroute", "Nationale", "Route intercommunale", "Départementale"]
PAGE = 1000
R = 6371008.8

# ---------------------------------------------------------------------------------------------------------------
# Tables écrites à la main
# ---------------------------------------------------------------------------------------------------------------

# identifiant, nom, nom long, autres façons de l'écrire, codes de la table du ministère, noms dans la BD TOPO
DIR = [
    ("dir-atlantique", "DIR Atlantique", ["DIRA", "DIR A"], ["DIRA"], ["DIR Atlantique"]),
    ("dir-centre-est", "DIR Centre-Est", ["DIRCE", "DIR CE"], ["DIRCE", "AURA DIRCE"], ["DIR Centre Est"]),
    ("dir-centre-ouest", "DIR Centre-Ouest", ["DIRCO", "DIR CO"], ["DIRCO"], ["DIR Centre Ouest"]),
    ("dir-est", "DIR Est", ["DIRE", "DIR E"], ["DIRE", "GE DIRE"], ["DIR Est"]),
    ("dir-ile-de-france", "DIR Île-de-France", ["DiRIF", "DIR IF", "DRIEAT", "Direction des routes d'Île-de-France"], ["DIRIF"], ["DIR Île-de-France"]),
    ("dir-massif-central", "DIR Massif Central", ["DIRMC", "DIR MC"], ["DIRMC", "AURA DIRMC"], ["DIR Massif Central"]),
    ("dir-mediterranee", "DIR Méditerranée", ["DIRMED", "DIR Med", "DIR M"], ["DIRMED"], ["DIR Méditerranée"]),
    ("dir-nord", "DIR Nord", ["DIRN", "DIR N"], ["DIRN"], ["DIR Nord"]),
    ("dir-nord-ouest", "DIR Nord-Ouest", ["DIRNO", "DIR NO"], ["DIRNO"], ["DIR Nord Ouest"]),
    ("dir-ouest", "DIR Ouest", ["DIRO", "DIR O"], ["DIRO"], ["DIR Ouest"]),
    ("dir-sud-ouest", "DIR Sud-Ouest", ["DIRSO", "DIR SO"], ["DIRSO"], ["DIR Sud Ouest"]),
]
# Depuis le 1er janvier 2025 (loi « 3DS »), deux régions gèrent une partie du réseau national ; les équipes des DIR y travaillent.
REGIONS = [
    ("region-auvergne-rhone-alpes", "Région Auvergne-Rhône-Alpes", ["AURA", "ARA", "conseil régional Auvergne-Rhône-Alpes"], ["AURA DIRCE", "AURA DIRMC"], ["DIR Centre Est", "DIR Massif Central"]),
    ("region-grand-est", "Région Grand Est", ["conseil régional Grand Est"], ["GE DIRE"], ["DIR Est", "Grand Est"]),
]
# Les 22 sociétés de la page « Péages des autoroutes » du ministère (lue le 24/12/2026).
SOCIETES = [
    ("adelac", "Adelac", "Adelac, autoroute A41 entre Annecy et Genève", ["Liane"], ["ADELAC"], ["ADELAC"]),
    ("albea", "Albéa", "Albéa, autoroute A150 entre Barentin et Yvetot", [], ["ALBEA"], ["ALBEA"]),
    ("aliae", "Aliae", "Aliae, autoroute A79 (Route Centre-Europe Atlantique)", ["RCEA", "Autoroute Liaison Atlantique Europe"], ["ALIAE"], ["ALIAE"]),
    ("alicorne", "Alicorne", "Alicorne, autoroute A88 entre Falaise et Sées", ["Autoroute de liaison Calvados-Orne"], ["ALICORNE"], ["ALICORNE"]),
    ("alienor", "A'liénor", "A'liénor, autoroute A65 entre Langon et Pau", ["Alienor", "Autoroute de Gascogne"], ["ALIENOR"], ["A'LIENOR"]),
    ("alis", "Alis", "Alis, autoroute A28 entre Rouen et Alençon", ["Autoroute de liaison Seine-Sarthe"], ["ALIS"], ["ALIS"]),
    ("amedea", "Amedea", "Amedea, autoroute A412 du Chablais (en projet)", ["Autoroute du Chablais"], [], []),
    ("aprr", "APRR", "Autoroutes Paris-Rhin-Rhône", ["Autoroutes Paris Rhin Rhône", "groupe APRR", "Eiffage", "SAPRR"], ["APRR"], ["APRR"]),
    ("arcos", "Arcos", "Arcos, contournement ouest de Strasbourg (A355)", ["Vinci Autoroutes", "COS", "Contournement ouest de Strasbourg"], ["ARCOS"], ["ARCOS"]),
    ("arcour", "Arcour", "Arcour, autoroute A19 entre Artenay et Courtenay", ["Vinci Autoroutes"], ["ARCOUR"], ["ARCOUR"]),
    ("area", "Area", "Société des autoroutes Rhône-Alpes (Area)", ["Autoroutes Rhône-Alpes", "groupe APRR", "Eiffage"], ["AREA"], ["AREA"]),
    ("asf", "ASF", "Autoroutes du Sud de la France", ["Vinci Autoroutes", "Vinci", "Autoroute du Sud"], ["ASF"], ["ASF"]),
    ("atlandes", "Atlandes", "Atlandes, autoroute A63 des Landes", ["Autoroute des Landes"], ["ATLANDES"], ["ATLANDES"]),
    ("atmb", "ATMB", "Autoroutes et tunnel du Mont-Blanc", ["Tunnel du Mont-Blanc", "Autoroute Blanche"], ["ATMB"], ["ATMB"]),
    ("atosca", "Atosca", "Atosca, autoroute A69 entre Toulouse et Castres", ["Autoroute Toulouse Castres"], [], []),
    ("cci-seine-estuaire", "Ponts de Normandie et de Tancarville", "CCI Seine Estuaire, ponts de Normandie et de Tancarville",
     ["CCISE", "CCI du Havre", "CCI Seine Estuaire", "Pont de Normandie", "Pont de Tancarville"], ["CCI HAVRE"], ["CCI du Havre"]),
    ("cevm", "Viaduc de Millau", "Compagnie Eiffage du viaduc de Millau", ["CEVM", "Eiffage"], ["CEVM"], ["CEVM"]),
    ("cofiroute", "Cofiroute", "Cofiroute, réseau de Vinci Autoroutes", ["Vinci Autoroutes", "Vinci", "Duplex A86"], ["COFIROUTE"], ["COFIROUTE"]),
    ("escota", "Escota", "Autoroutes Estérel, Côte d'Azur, Provence, Alpes", ["Vinci Autoroutes", "Vinci", "Autoroutes de l'Estérel et de la Côte d'Azur"], ["ESCOTA"], ["ESCOTA"]),
    ("sanef", "Sanef", "Société des autoroutes du nord et de l'est de la France", ["groupe Sanef", "Abertis"], ["SANEF"], ["SANEF"]),
    ("sapn", "SAPN", "Société des autoroutes Paris-Normandie", ["Autoroutes Paris Normandie", "groupe Sanef", "Abertis", "Autoroute de Normandie"], ["SAPN"], ["SAPN"]),
    ("sftrf", "SFTRF", "Société française du tunnel routier du Fréjus", ["Tunnel du Fréjus", "Autoroute de la Maurienne"], ["SFTRF"], ["SFTRF"]),
]
NON_OUVERTES = {"amedea": {"departements": ["74"], "routes": ["A412"]}, "atosca": {"departements": ["31", "81"], "routes": ["A69"]}}
# Départements : « Département » + ceci. Les collectivités à statut particulier sont dans PARTICULIERES.
ARTICLES = {
    "de l'": "01 02 03 07 09 10 11 12 27 34 36 38 60 61 89 91",
    "de la ": "16 17 19 21 23 24 26 31 33 42 43 44 48 50 51 52 53 55 57 58 70 72 73 74 76 80 85 86 87 93 971",
    "du ": "14 15 18 25 29 30 32 39 45 46 56 59 62 63 69 81 83 90 94 95",
    "des ": "04 05 06 08 13 22 40 64 65 66 78 79 88 92",
    "de ": "47 49 54 71 77 82 84 974",
    "d'": "28 35 37 41",
}
ARTICLES = {d: a for a, ds in ARTICLES.items() for d in ds.split()}
ARTICLES["41"] = "de "  # Loir-et-Cher
# identifiant, nom, nom long, alias, départements, noms dans la BD TOPO
PARTICULIERES = [
    ("departement-67-68", "Alsace", "Collectivité européenne d'Alsace", ["CeA", "CD67", "CD68", "conseil départemental 67", "conseil départemental 68", "Bas-Rhin", "Haut-Rhin", "67", "68"], ["67", "68"], ["Collectivité européenne d'Alsace"]),
    ("departement-2A-2B", "Corse", "Collectivité de Corse", ["CdC", "CTC", "CD2A", "CD2B", "Corse-du-Sud", "Haute-Corse", "2A", "2B", "20"], ["2A", "2B"], ["Collectivité de Corse", "Corse-du-Sud", "Haute-Corse"]),
    ("departement-75", "Paris", "Ville de Paris", ["75", "Mairie de Paris"], ["75"], []),
    ("departement-972", "Martinique", "Collectivité territoriale de Martinique", ["CTM", "CD972", "972"], ["972"], ["Collectivité territoriale de Martinique"]),
    ("departement-973", "Guyane", "Collectivité territoriale de Guyane", ["CTG", "CD973", "973"], ["973"], ["Collectivité territoriale de Guyane"]),
    ("departement-976", "Mayotte", "Département de Mayotte", ["CD976", "conseil départemental 976", "Département-Région de Mayotte", "976"], ["976"], ["Mayotte"]),
]
# Outre-mer : routes nationales gérées par la région ou par les services de l'État.
OUTRE_MER = [
    ("region", "region-reunion", "Région Réunion", "Région Réunion", ["conseil régional de La Réunion", "routes nationales de La Réunion"], ["974"], ["Région Réunion"]),
    ("region", "region-guadeloupe", "Région Guadeloupe", "Région Guadeloupe", ["conseil régional de la Guadeloupe", "Routes de Guadeloupe"], ["971"], ["Conseil régional de la Guadeloupe"]),
    ("dir", "etat-guyane", "DGTM Guyane", "Direction générale des territoires et de la mer de Guyane", ["DEAL Guyane", "routes nationales de Guyane"], ["973"], ["DGTM Guyane"]),
    ("dir", "etat-mayotte", "DEALM Mayotte", "Direction de l'environnement, de l'aménagement, du logement et de la mer de Mayotte", ["DEAL Mayotte", "routes nationales de Mayotte"], ["976"], ["DEALM Mayotte"]),
]
# Métropoles à qui la BD TOPO attribue des routes métropolitaines numérotées : SIREN, nom, autres façons de l'écrire, nom dans la BD TOPO.
METROPOLES = [
    ("200054807", "Métropole d'Aix-Marseille-Provence", ["AMP", "MAMP"], "Métropole d'Aix-Marselle-Provence"),
    ("246300701", "Clermont Auvergne Métropole", ["CAM", "Clermont-Ferrand métropole"], "Clermont Auvergne Métropole"),
    ("242100410", "Dijon Métropole", [], "Dijon Métropole"),
    ("200040715", "Grenoble-Alpes Métropole", ["GAM", "La Métro"], "Grenoble Alpes Métropole"),
    ("200093201", "Métropole européenne de Lille", ["MEL", "Lille métropole"], "Métropole Européenne de Lille"),
    ("200046977", "Métropole de Lyon", ["Grand Lyon", "Lyon métropole", "69M"], "Métropole de Lyon"),
    ("200039865", "Eurométropole de Metz", ["Metz Métropole"], "Metz Métropole"),
    ("243400017", "Montpellier Méditerranée Métropole", ["3M", "Montpellier métropole"], "Montpellier Méditerranée Métropole"),
    ("245400676", "Métropole du Grand Nancy", ["Nancy métropole"], "Métropole du Grand Nancy"),
    ("244400404", "Nantes Métropole", [], "Nantes Métropole"),
    ("200030195", "Métropole Nice Côte d'Azur", ["NCA", "MNCA", "Nice métropole"], "Métropole Nice Côte d'Azur"),
    ("244500468", "Orléans Métropole", [], "Orléans Métropole"),
    ("243500139", "Rennes Métropole", [], "Rennes Métropole"),
    ("200023414", "Métropole Rouen Normandie", ["MRN", "Rouen métropole"], "Métropole Rouen Normandie"),
    ("244200770", "Saint-Étienne Métropole", ["SEM"], "Saint-Etienne Métropole"),
    ("246700488", "Eurométropole de Strasbourg", ["EMS", "Strasbourg métropole"], "Eurométropole de Strasbourg"),
    ("243100518", "Toulouse Métropole", ["TM"], "Toulouse Métropole"),
    ("243700754", "Tours Métropole Val de Loire", ["TMVL", "Tours métropole"], "Tours Métropole Val de Loire"),
]
# Arrêtés déjà relevés sur le site (`site/modules/arretes/donnees/index.json`, et `dialog/index.json` pour tout DiaLog) : nom du réseau → identifiant ci-dessus.
ARRETES = {"Direction interdépartementale des routes Méditerranée": "dir-mediterranee", "Direction interdépartementale des routes Ouest": "dir-ouest"}
# Numéros internes des bases pour une branche d'une route, qu'aucun panneau ne porte.
NUMEROS_INTERNES = {"A7N": "A7", "A51N": "A51", "A710W": "A710", "A1A": "A1", "A5A": "A5", "N186B": "N186", "N227A": "N227", "N227B": "N227"}


# ---------------------------------------------------------------------------------------------------------------
# Téléchargements
# ---------------------------------------------------------------------------------------------------------------
_dernier = [0.0]


def obtenir(url):
    for essai in range(4):
        time.sleep(max(0.0, 2.0 - (time.time() - _dernier[0])))
        _dernier[0] = time.time()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"}), timeout=240) as r:
                b = r.read()
                return gzip.decompress(b) if r.headers.get("Content-Encoding") == "gzip" else b
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429):
                sys.exit(f"refus {e.code} : {url[:160]}")
            print("erreur", e.code, flush=True)
        except OSError as e:
            print("erreur", type(e).__name__, flush=True)
        time.sleep(20 * (essai + 1))
    sys.exit("échec : " + url[:160])


def longueur(ligne):
    """Mètres, le long d'une ligne en degrés."""
    return sum(math.hypot((b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), b[1] - a[1]) for a, b in zip(ligne, ligne[1:])) * math.pi / 180 * R


def telecharger(dossier):
    import numpy as np
    os.makedirs(os.path.join(dossier, "geo"), exist_ok=True)
    for nom, ressource in TABLES.items():
        f = os.path.join(dossier, nom)
        if not os.path.exists(f):
            b = obtenir(TABULAIRE + ressource)
            with open(f, "wb") as fh:
                fh.write(b)
            print(nom, len(b) >> 10, "Ko")
    for k, ty in enumerate(TYPES_BDTOPO):
        i = 0
        while True:
            f = os.path.join(dossier, "geo", f"{k}-{i:06d}.npz")
            if os.path.exists(f):
                n = int(np.load(f)["n"])
            else:
                u = (WFS + f"route_numerotee_ou_nommee&COUNT={PAGE}&STARTINDEX={i}&PROPERTYNAME=cleabs,type_de_route,numero,gestionnaire,geometrie&CQL_FILTER="
                     + urllib.parse.quote(f"type_de_route='{ty}'"))
                objets = json.loads(obtenir(u))["features"]
                n = len(objets)
                pts, longueurs, objet, meta = [np.zeros((0, 2), np.int32)], [], [], []
                for j, x in enumerate(objets):
                    p, g = x["properties"], x["geometry"]
                    meta.append((p["numero"] or "", p["gestionnaire"] or "", p["type_de_route"], p["cleabs"]))
                    for ligne in ([] if not g else g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]):
                        pts.append(np.round(np.array([q[:2] for q in ligne]) * 1e6).astype(np.int32))
                        longueurs.append(len(ligne))
                        objet.append(j)
                np.savez_compressed(f, n=n, pts=np.concatenate(pts), longueurs=np.array(longueurs, np.int32), objet=np.array(objet, np.int32), meta=np.array(meta))
                print(ty, i, n, flush=True)
            if n < PAGE:
                break
            i += PAGE
    # deuxième mesure des routes : longueur des sections de points de repère, par gestionnaire, route et côté (sans garder les tracés)
    os.makedirs(os.path.join(dossier, "sections"), exist_ok=True)
    i = 0
    while True:
        f = os.path.join(dossier, "sections", f"{i:06d}.json")
        if os.path.exists(f):
            with open(f, encoding="utf-8") as fh:
                d = json.load(fh)
        else:
            u = WFS + f"section_de_points_de_repere&COUNT={PAGE}&STARTINDEX={i}&PROPERTYNAME=cleabs,numero_de_route,gestionnaire,cote,geometrie"
            objets = json.loads(obtenir(u))["features"]
            km = collections.Counter()
            for x in objets:
                p, g = x["properties"], x["geometry"]
                for ligne in ([] if not g else g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]):
                    km["|".join((p["gestionnaire"] or "", p["numero_de_route"] or "", p["cote"] or ""))] += longueur(ligne) / 1000
            d = {"n": len(objets), "km": {k: round(v, 3) for k, v in km.items()}}
            with open(f, "w", encoding="utf-8") as fh:
                json.dump(d, fh, ensure_ascii=False)
            print("sections", i, d["n"], flush=True)
        if d["n"] < PAGE:
            break
        i += PAGE


# ---------------------------------------------------------------------------------------------------------------
# Calculs
# ---------------------------------------------------------------------------------------------------------------
def norme(numero):
    """« A0007 » → « A7 », « N0006A » → « N6A » ; None pour une bretelle ou une annexe (« 01A803903CD », « A903567 »)."""
    m = re.fullmatch(r"([ANDM])0*(\d{1,4})([A-Z]?)", numero or "")
    if not m:
        return None
    n = m.group(1) + m.group(2) + m.group(3)
    return NUMEROS_INTERNES.get(n, n)


def cle_route(n):
    m = re.match(r"([A-Z]+)(\d+)(.*)", n)
    return ("ANDM".find(m.group(1)), int(m.group(2)), m.group(3))


def lire_table(dossier):
    """Table du ministère, axes seulement : {code: {"km", "routes": {route: km}, "deps": {dép: km}}}, et les cordes d'un
    point de repère au suivant : {route: [(code, x début, y début, x fin, y fin)]} en Lambert 93."""
    t, parts = {}, collections.defaultdict(list)
    with open(os.path.join(dossier, f"gestionnaires-rrn-{MILLESIME}.csv"), encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            n = norme(r["route"])
            if not n:
                continue
            if r["cote"] != "I":
                sys.exit("la table du ministère ne suit plus l'axe (cote %s) : revoir les longueurs" % r["cote"])
            e = t.setdefault(r["Gestionnaire"], {"km": 0.0, "routes": collections.Counter(), "deps": collections.Counter()})
            km = float(r["longueur"] or 0) / 1000
            e["km"] += km
            e["routes"][n] += km
            e["deps"][r["depPrD"].zfill(2)] += km
            parts[r["route"]].append((float(r["cumulD"]), float(r["cumulF"]), r["Gestionnaire"]))
    bornes = collections.defaultdict(set)
    for c in "CN":
        with open(os.path.join(dossier, f"bornage-rrn-{MILLESIME}-{c}.csv"), encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                if r["Route"] in parts and r["X"] and r["Y"]:
                    bornes[(r["Route"], r["Coté"])].add((float(r["Abs cumulée"]), float(r["X"]), float(r["Y"])))
    cordes = collections.defaultdict(list)
    for (route, _), b in bornes.items():
        b = sorted(b)
        for (c0, x0, y0), (c1, x1, y1) in zip(b, b[1:]):
            m = (c0 + c1) / 2
            code = next((g for d, f, g in parts[route] if d <= m <= f), None)
            if code and c1 - c0 <= 3000:
                cordes[norme(route)].append((code, x0, y0, x1, y1))
    return t, cordes


def lambert93(lon, lat):
    """Projection Lambert 93 (paramètres de l'IGN), en mètres."""
    import numpy as np
    e, n, c, xs, ys = 0.0818191910428158, 0.7256077650532670, 11754255.4261, 700000.0, 12655612.0499
    f = np.radians(np.asarray(lat, dtype=float))
    iso = np.log(np.tan(np.pi / 4 + f / 2) * ((1 - e * np.sin(f)) / (1 + e * np.sin(f))) ** (e / 2))
    r, g = c * np.exp(-n * iso), n * np.radians(np.asarray(lon, dtype=float) - 3.0)
    return xs + r * np.sin(g), ys - r * np.cos(g)


def lire_geometries(dossier):
    """Lignes de la BD TOPO par gestionnaire : {gestionnaire: [(numéro, type, points Nx2 en degrés)]}."""
    import numpy as np
    par = collections.defaultdict(list)
    for f in sorted(os.listdir(os.path.join(dossier, "geo"))):
        d = np.load(os.path.join(dossier, "geo", f))
        pts, fins, meta = d["pts"], np.cumsum(d["longueurs"]), d["meta"]
        debut = 0
        for fin, o in zip(fins, d["objet"]):
            numero, gest, ty, _ = meta[o]
            par[str(gest)].append((str(numero), str(ty), pts[debut:fin]))
            debut = fin
    return par


def troncons(lignes):
    """Découpe les lignes en morceaux de 25 m au plus : milieu, direction, longueur, et poids (1/2 si la route a deux chaussées)."""
    import numpy as np
    import shapely
    numeros, no_route = {}, []
    A, B, L, RT, LG, AB = [], [], [], [], [], []
    vus = set()
    for k, (numero, _, p) in enumerate(lignes):
        cle = p.tobytes() if len(p) else None
        if cle is None or cle in vus:
            continue
        vus.add(cle)
        q = p.astype(np.float64) * 1e-6
        a, b = q[:-1], q[1:]
        d = np.hypot((b[:, 0] - a[:, 0]) * np.cos(np.radians((a[:, 1] + b[:, 1]) / 2)), b[:, 1] - a[:, 1]) * math.pi / 180 * R
        n = np.maximum(1, np.ceil(d / 25).astype(int))
        i = np.repeat(np.arange(len(d)), n)
        rang = np.arange(len(i)) - np.repeat(np.cumsum(n) - n, n)
        t0, t1 = rang / n[i], (rang + 1) / n[i]
        A.append(a[i] + (b[i] - a[i]) * t0[:, None])
        B.append(a[i] + (b[i] - a[i]) * t1[:, None])
        L.append(d[i] / n[i])
        RT.append(np.full(len(i), numeros.setdefault(numero, len(numeros))))
        LG.append(np.full(len(i), k))
        AB.append(np.cumsum(d[i] / n[i]))
    if not A:
        return None
    A, B, L, RT, LG, AB = map(np.concatenate, (A, B, L, RT, LG, AB))
    M = (A + B) / 2
    # un tronçon commun à deux routes numérotées est décrit deux fois à l'identique : gardé une fois
    _, uniques = np.unique(np.round(M * 1e6).astype(np.int64) @ np.array([1 << 32, 1]), return_index=True)
    A, B, L, RT, LG, AB, M = (x[uniques] for x in (A, B, L, RT, LG, AB, M))
    lat0 = np.radians(np.median(M[:, 1]))
    ech = np.array([math.cos(lat0), 1.0]) * math.pi / 180 * R
    xy, v = M * ech, (B - A) * ech
    norme_v = np.maximum(np.hypot(v[:, 0], v[:, 1]), 1e-6)
    v /= norme_v[:, None]
    # chaque route est écartée des autres, pour ne chercher la deuxième chaussée que sur le même numéro
    dec = xy.copy()
    dec[:, 0] += RT * 5e6
    pts = shapely.points(dec)
    arbre = shapely.STRtree(pts)
    double = np.zeros(len(L), bool)
    for d0 in range(0, len(L), 50000):
        i, j = arbre.query(pts[d0:d0 + 50000], predicate="dwithin", distance=43.0)
        i = i + d0
        autre = (LG[i] != LG[j]) | (np.abs(AB[i] - AB[j]) > 1000)
        i, j = i[autre], j[autre]
        e = xy[j] - xy[i]
        le_long = np.abs((e * v[i]).sum(1))
        cote = np.abs(e[:, 0] * v[i][:, 1] - e[:, 1] * v[i][:, 0])
        parallele = np.abs((v[i] * v[j]).sum(1)) > math.cos(math.radians(25))
        double[i[(le_long < 15) & (cote > 3) & (cote < 40) & parallele]] = True
    noms = {v_: k_ for k_, v_ in numeros.items()}
    return {"lon": M[:, 0], "lat": M[:, 1], "ax": A[:, 0], "ay": A[:, 1], "l": L, "poids": np.where(double, 0.5, 1.0), "route": RT, "noms": noms, "double": double}


def par_commune(t, geoms, arbre):
    """Indice de la commune de chaque morceau (−1 hors contour)."""
    import numpy as np
    import shapely
    c = np.full(len(t["l"]), -1)
    for d0 in range(0, len(c), 100000):
        i, j = arbre.query(shapely.points(t["lon"][d0:d0 + 100000], t["lat"][d0:d0 + 100000]), predicate="intersects")
        c[i + d0] = j
    return c


def commune_de(code):
    """Les contours séparent les arrondissements de Paris, Lyon et Marseille : ce sont trois communes."""
    return "75056" if code.startswith("751") else "69123" if code.startswith("6938") else "13055" if code.startswith("132") else code


def resume_communes(t, com, codes, garder=None):
    """Longueur d'axe par commune, à partir de 100 m ; `garder` : sous-ensemble (masque) des morceaux."""
    import numpy as np
    ok = com >= 0
    if garder is not None:
        ok &= garder
    s = np.bincount(com[ok], weights=(t["l"] * t["poids"])[ok], minlength=len(codes))
    total = collections.Counter()
    for i in np.nonzero(s)[0]:
        total[commune_de(codes[i])] += float(s[i])
    return {c: v for c, v in total.items() if v >= 100}


def fabriquer(travail, dossier, sortie, rapport):
    import numpy as np
    import shapely
    from communs import charger_contours, dep_de
    codes, geoms, noms, _ = charger_contours(travail)
    arbre = shapely.STRtree(geoms)
    deps_com = np.array([dep_de(c) for c in codes])
    (table, cordes), geo = lire_table(dossier), lire_geometries(dossier)
    lignes_rapport, cache = [], {}

    def dans(communes, deps):
        """Un département a parfois un bout de route chez son voisin : ces communes-là ne sont pas comptées."""
        return len([c for c in communes if dep_de(c) in deps])

    def mesurer(noms_bdtopo, types=None):
        cle = (tuple(noms_bdtopo), types)
        if cle not in cache:
            lignes = [x for g in noms_bdtopo for x in geo.get(g, []) if types is None or x[1] in types]
            t = troncons(lignes)
            cache[cle] = (t, par_commune(t, geoms, arbre)) if t else None
        return cache[cle]

    # Autoroutes et nationales de métropole : chaque morceau de tracé prend le gestionnaire du tronçon officiel le plus proche de la
    # même route (le champ « gestionnaire » de la BD TOPO est en retard sur la table, par exemple pour les régions).
    lignes_rrn = [(norme(x[0]), x[1], x[2]) for v in geo.values() for x in v if x[1] in ("Autoroute", "Nationale") and norme(x[0]) and x[2][:, 1].min() > 40e6]
    t_rrn = troncons(lignes_rrn)
    com_rrn = par_commune(t_rrn, geoms, arbre)
    x93, y93 = lambert93(t_rrn["lon"], t_rrn["lat"])
    gest_rrn = np.full(len(x93), "", dtype=object)
    for i, n in t_rrn["noms"].items():
        cand = cordes.get(n)
        ici = np.nonzero(t_rrn["route"] == i)[0]
        if not cand:
            continue
        lignes = shapely.linestrings([[(b[1], b[2]), (b[3], b[4])] for b in cand])
        ou, pres = shapely.STRtree(lignes).query_nearest(shapely.points(x93[ici], y93[ici]), max_distance=800, all_matches=False)
        gest_rrn[ici[ou]] = np.array([b[0] for b in cand], dtype=object)[pres]

    # gardé pour outils/reseaux_objets.py : chaque morceau d'autoroute ou de nationale, avec son gestionnaire
    np.savez_compressed(os.path.join(dossier, "trace-rrn.npz"), lon=t_rrn["lon"], lat=t_rrn["lat"], ax=t_rrn["ax"], ay=t_rrn["ay"], l=t_rrn["l"], poids=t_rrn["poids"],
                        route=np.array([t_rrn["noms"][i] for i in range(len(t_rrn["noms"]))])[t_rrn["route"]], gestionnaire=gest_rrn.astype(str),
                        commune=np.where(com_rrn >= 0, np.array(codes)[com_rrn], ""))

    def reseau_national(codes_table):
        """Routes et longueur : table du ministère. Communes et départements : tracés de la BD TOPO rattachés ci-dessus. La table ne
        note que le département du début de chaque section (A19 : « 89 » pour 100 km dans le Loiret) et porte des fautes de frappe :
        elle sert seulement à garder un département où la route fait moins d'un kilomètre."""
        km, routes, deps = 0.0, collections.Counter(), collections.Counter()
        for c in codes_table:
            km += table[c]["km"]
            routes.update(table[c]["routes"])
            deps.update(table[c]["deps"])
        garder = np.isin(gest_rrn, codes_table)
        communes = resume_communes(t_rrn, com_rrn, codes, garder)
        par_dep = collections.Counter()
        for c, v in communes.items():
            par_dep[dep_de(c)] += v / 1000
        departements = sorted(d for d, v in par_dep.items() if v >= (0.1 if deps[d] >= 0.1 else 1))
        kms = np.bincount(t_rrn["route"][garder], weights=(t_rrn["l"] * t_rrn["poids"])[garder], minlength=len(t_rrn["noms"])) / 1000
        trace = {t_rrn["noms"][i]: v for i, v in enumerate(kms)}
        ecarts = {r: [round(v, 1), round(trace.get(r, 0), 1)] for r, v in routes.items() if v >= 1 and abs(trace.get(r, 0) - v) > max(2, 0.15 * v)}
        differe = {"départements du tracé seul": [d for d in departements if deps[d] < 0.1], "de la table seule": sorted(d for d, v in deps.items() if v >= 0.1 and d not in departements)}
        ecarts.update({k: v for k, v in differe.items() if v})
        return {"km": round(km), "communes": len(communes), "departements": departements,
                "routes": sorted((r for r, v in routes.items() if v >= 0.1), key=cle_route)}, float(kms.sum()), ecarts

    def noter(id_, km, km_bdtopo, manquent=None):
        ecart = (km_bdtopo - km) / km * 100 if km else float("nan")
        lignes_rapport.append((id_, km, km_bdtopo, ecart, manquent or {}))

    # deuxième mesure des départements et des métropoles : sections de points de repère (la route entière, ou son côté le plus long)
    par_route = collections.defaultdict(lambda: collections.defaultdict(float))
    for f in sorted(os.listdir(os.path.join(dossier, "sections"))):
        with open(os.path.join(dossier, "sections", f), encoding="utf-8") as fh:
            for k, v in json.load(fh)["km"].items():
                g, r, c = k.split("|")
                par_route[(g, r)][c] += v
    km_pr = collections.Counter()
    for (g, r), v in par_route.items():
        km_pr[g] += v.get("U", 0) + max(v.get("D", 0), v.get("G", 0))

    reseaux = []
    for id_, nom, alias, codes_table, bdtopo in DIR:
        e, b, manquent = reseau_national(codes_table)
        r = {"type": "dir", "id": id_, "nom": nom, "nomLong": "Direction interdépartementale des routes " + nom[4:], "alias": alias, **e}
        delegues = [c for c in codes_table if " " in c]
        if delegues:
            reg = next(x for x in REGIONS if delegues[0] in x[3])
            r["pourLaRegion"] = {"id": reg[0], "km": round(sum(table[c]["km"] for c in delegues))}
        reseaux.append(r)
        noter(id_, e["km"], b, manquent)
    for id_, nom, alias, codes_table, bdtopo in REGIONS:
        e, b, manquent = reseau_national(codes_table)
        reseaux.append({"type": "region", "id": id_, "nom": nom, "nomLong": nom, "alias": alias, **e})
        noter(id_, e["km"], b, manquent)
    for id_, nom, long_, alias, codes_table, bdtopo in SOCIETES:
        base = {"type": "autoroute", "id": id_, "nom": nom, "nomLong": long_, "alias": alias}
        if codes_table:
            e, b, manquent = reseau_national(codes_table)
            reseaux.append({**base, **e})
            noter(id_, e["km"], b, manquent)
        else:  # absente de la table du ministère (autoroute pas encore ouverte, ou en partie) : rien n'est affirmé
            reseaux.append({**base, "km": None, "communes": None, **NON_OUVERTES[id_]})

    with open(os.path.join(SITE, "donnees", "perimetres.json"), encoding="utf-8") as fh:
        perimetres = json.load(fh)
    particuliers = {d for p in PARTICULIERES for d in p[4]}
    liste = [("departement-" + d, n, "Département " + ARTICLES[d] + n, [f"CD{d}", f"conseil départemental {d}", d], [d], [n])
             for d, n in perimetres["departements"].items() if d not in particuliers]
    for id_, nom, long_, alias, deps, bdtopo in sorted(liste + PARTICULIERES, key=lambda x: x[4][0]):
        if nom == "La Réunion":
            long_, bdtopo = "Département de La Réunion", ["Réunion"]
        e = {"km": None, "communes": None}
        m = mesurer(bdtopo) if bdtopo and any(geo.get(g) for g in bdtopo) else None
        if m:
            t, com = m
            a, b = float((t["l"] * t["poids"]).sum()) / 1000, sum(km_pr[g] for g in bdtopo)
            # la longueur n'est affirmée que si les deux mesures s'accordent à 3 % près ; elle est arrondie à la dizaine
            accord = b > 0 and abs(a - b) <= 0.03 * a
            e = {"km": round(a, -1) if accord else None, "communes": dans(resume_communes(t, com, codes), deps)}
            e["km"] = e["km"] and int(e["km"])
            hors = float((t["l"] * t["poids"])[~np.isin(np.where(com >= 0, deps_com[com], ""), deps)].sum()) / 1000
            lignes_rapport.append((id_, round(b), a, (a - b) / b * 100 if b else float("nan"),
                                   {"gardée": accord, "hors du département, km": round(hors), "somme brute, km": round(float(t["l"].sum()) / 1000)}))
        reseaux.append({"type": "departement", "id": id_, "nom": nom, "nomLong": long_, "alias": alias, **e, "departements": deps})
    for ty, id_, nom, long_, alias, deps, bdtopo in OUTRE_MER:
        t, com = mesurer(bdtopo)
        reseaux.append({"type": ty, "id": id_, "nom": nom, "nomLong": long_, "alias": alias, "km": round(float((t["l"] * t["poids"]).sum()) / 1000),
                        "communes": dans(resume_communes(t, com, codes), deps), "departements": deps,
                        "routes": sorted({norme(n) for n in t["noms"].values() if norme(n)}, key=cle_route)})
        lignes_rapport.append((id_, None, reseaux[-1]["km"], 0, {}))
    for siren, nom, alias, bdtopo in METROPOLES:
        membres = perimetres["epci"][siren]["communes"]
        t, com = mesurer([bdtopo])
        km = float((t["l"] * t["poids"]).sum()) / 1000
        dedans = resume_communes(t, com, codes)
        # `km` : null, la source ne donne que les routes numérotées ; la métropole gère aussi les rues, que rien ne compte ici.
        reseaux.append({"type": "metropole", "id": "metropole-" + siren, "nom": nom, "nomLong": nom, "alias": alias, "km": None, "kmNumerotees": round(km),
                        "communes": len(membres), "departements": sorted({dep_de(c) for c in membres})})
        lignes_rapport.append((reseaux[-1]["id"], None, km, 0, {"communes avec une route numérotée": len(dedans), "hors métropole": len([c for c in dedans if c not in membres])}))

    with open(os.path.join(SITE, "modules", "arretes", "donnees", "index.json"), encoding="utf-8") as fh:
        arretes = json.load(fh)["reseaux"]
    # Depuis le 25/12/2026, les autres gestionnaires viennent du relevé complet de DiaLog (archive, hors de git).
    dialog = os.path.join(SITE, "modules", "arretes", "donnees", "dialog", "index.json")
    if os.path.exists(dialog):
        with open(dialog, encoding="utf-8") as fh:
            arretes += [o for o in json.load(fh)["organisations"] if o["genre"] in ("département", "DIR") and o["siret"] not in {a["siret"] for a in arretes}]
    else:
        print("ATTENTION : dialog/index.json absent, lancer d'abord outils/build/recuperer_arretes_dialog.sh (sinon reseauArretes reste vide)")
    par_id = {r["id"]: r for r in reseaux}
    for r in reseaux:
        r["reseauArretes"] = None
    for a in arretes:
        nom = re.sub(r"^Département : ", "", a["nom"])
        cible = ARRETES.get(a["nom"]) or next((r["id"] for r in reseaux if r["type"] == "departement" and r["nom"] == nom), None)
        if cible:
            par_id[cible]["reseauArretes"] = a["siret"]
        else:
            lignes_rapport.append(("arrêtés sans réseau : " + a["nom"], None, 0, 0, {}))

    ordre = ["type", "id", "nom", "nomLong", "alias", "routes", "km", "kmNumerotees", "pourLaRegion", "communes", "departements", "reseauArretes"]
    doc = {
        "version": time.strftime("%Y-%m-%d"),
        "attribution": f"Ministère chargé des transports, réseau routier national au 1er janvier {MILLESIME} ; IGN, BD TOPO (Licence Ouverte 2.0).",
        "sources": [
            f"Gestionnaires du réseau routier national, ministère chargé des transports, au 1er janvier {MILLESIME} (data.gouv.fr, Licence Ouverte)",
            "BD TOPO, IGN, routes numérotées (data.geopf.fr, Licence Ouverte 2.0)",
            "Contours des communes, Etalab d'après l'IGN (Licence Ouverte 2.0)",
        ],
        "notes": "km : axe des routes, chaussées séparées comptées une fois, sans les bretelles. kmNumerotees : routes métropolitaines numérotées seulement, sans les rues. "
                 "pourLaRegion : part du réseau de la DIR confiée à la région depuis 2025, comprise dans km. null : non affirmé.",
        "reseaux": [{k: r[k] for k in ordre if k in r} for r in reseaux],
    }
    with open(sortie, "w", encoding="utf-8") as fh:
        fh.write(json.dumps({k: v for k, v in doc.items() if k != "reseaux"}, ensure_ascii=False, separators=(",", ":"))[:-1])
        fh.write(',"reseaux":[\n' + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in doc["reseaux"]) + "\n]}\n")
    with open(rapport, "w", encoding="utf-8") as fh:
        for id_, km, b, e, m in lignes_rapport:
            fh.write("\t".join([id_, "" if km is None else str(km), "%.1f" % b, "%.1f" % e, json.dumps(m, ensure_ascii=False)]) + "\n")
        connus = {c for x in DIR for c in x[3]} | {c for x in SOCIETES for c in x[4]}
        fh.write("codes de la table laissés de côté\t" + json.dumps({c: [round(v["km"], 1), sorted(v["routes"])] for c, v in table.items() if c not in connus}, ensure_ascii=False) + "\n")
    print(len(doc["reseaux"]), "réseaux,", os.path.getsize(sortie), "octets ;", rapport)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--travail", required=True, help="dossier de travail (contours/, reseaux/)")
    p.add_argument("--telecharger", action="store_true", help="télécharge ce qui manque, sans rien fabriquer")
    p.add_argument("--sortie", default=os.path.join(SITE, "donnees", "reseaux.json"))
    a = p.parse_args()
    d = os.path.join(a.travail, "reseaux")
    if a.telecharger:
        telecharger(d)
    else:
        fabriquer(a.travail, d, a.sortie, os.path.join(d, "rapport.tsv"))
