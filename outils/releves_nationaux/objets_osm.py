"""Pré-extrait, commune par commune, les objets d'OpenStreetMap du bouton « Extraire & prévisualiser » de la page.

Même traitement que comptes_osm.py : extraits régionaux de Geofabrik (jamais Overpass), une région à la fois
(télécharger, extraire, effacer), contours communaux d'Etalab, rattachement au barycentre (une way au barycentre de
ses nœuds, une relation au barycentre de ses membres).

Les sélecteurs reproduisent SUB_OBJECTS de site/index.html, sous-objet par sous-objet et type d'élément compris.
Chaque élément porte un masque : le bit k dit que l'élément répond aux sélecteurs du k-ième sous-objet de sa famille,
comme si Overpass l'avait renvoyé pour ce sous-objet. La page refait ensuite le classement (classifySubObject) sur
les étiquettes, comme en direct.

Étapes :
  python objets_osm.py --travail $TRAVAIL [--regions …] [--refaire]    # extraction, région par région (reprise)
  python objets_osm.py --travail $TRAVAIL --assembler --sortie DOSSIER  # un fichier par commune (DOSSIER/<dep>/<insee>.json)

Résultats intermédiaires : <travail>/objets/<région>/<insee>.json, puis <travail>/objets/<région>.json, écrit en dernier,
qui marque la région comme faite (reprise : une région faite est sautée, sauf avec --refaire).
"""
import argparse
import json
import os
import shutil
import time
from array import array
from collections import defaultdict

import numpy as np
import osmium

from assembler import ARRONDISSEMENTS
from communs import REGION_DU_DEP, REGIONS, charger_contours, dep_de, ecrire_json, journal, rattacher
from comptes_osm import MARGE_DISQUE_GO, libre_go, telecharger

FORMAT = 1
MENTION = "© contributeurs OpenStreetMap, ODbL 1.0"
SOURCE = "extraits régionaux Geofabrik (download.geofabrik.de), lus par osmium"

FOOT = ("footway", "path", "cycleway", "steps", "pedestrian", "bridleway")


def pont(t):
    return "bridge" in t and t["bridge"] != "no"


# ---------------------------------------------------------------------------------------------------------------------
# SUB_OBJECTS de site/index.html : pour chaque famille, les sous-objets dans l'ordre de la page, avec leurs sélecteurs
# Overpass (texte exact, pour l'empreinte) et leur traduction : (types d'éléments, condition sur les étiquettes).
# Rappel Overpass : ["k"] = la clé existe ; ["k"!="v"] et ["k"!~"re"] sont vrais aussi quand la clé manque.
# ---------------------------------------------------------------------------------------------------------------------
N, W, R, NWR = "n", "w", "r", "nwr"
SOUS_OBJETS = {
    "candelabres": [
        ("candelabre", [('node["highway"="street_lamp"]', N, lambda t: t.get("highway") == "street_lamp"),
                        ('node["man_made"="street_lamp"]', N, lambda t: t.get("man_made") == "street_lamp")]),
        ("projecteur", [('node["light_source"]', N, lambda t: "light_source" in t)]),
    ],
    "arbres": [
        ("arbre", [('node["natural"="tree"]', N, lambda t: t.get("natural") == "tree")]),
        ("alignement", [('way["natural"="tree_row"]', W, lambda t: t.get("natural") == "tree_row")]),
        ("parc", [('nwr["leisure"="park"]', NWR, lambda t: t.get("leisure") == "park")]),
        ("bois", [('nwr["landuse"="forest"]', NWR, lambda t: t.get("landuse") == "forest"),
                  ('nwr["natural"="wood"]', NWR, lambda t: t.get("natural") == "wood")]),
    ],
    "poubelles_bancs": [
        ("banc", [('nwr["amenity"="bench"]', NWR, lambda t: t.get("amenity") == "bench")]),
        ("corbeille", [('nwr["amenity"="waste_basket"]', NWR, lambda t: t.get("amenity") == "waste_basket")]),
        ("tri", [('nwr["amenity"="recycling"]', NWR, lambda t: t.get("amenity") == "recycling")]),
        ("conteneur", [('nwr["amenity"="waste_disposal"]', NWR, lambda t: t.get("amenity") == "waste_disposal")]),
        ("pique-nique", [('nwr["leisure"="picnic_table"]', NWR, lambda t: t.get("leisure") == "picnic_table")]),
    ],
    "ponts": [
        ("routier", [('way["bridge"]["bridge"!="no"]["highway"]["highway"!~"^(footway|path|cycleway|steps|pedestrian|bridleway)$"]',
                      W, lambda t: pont(t) and "highway" in t and t["highway"] not in FOOT)]),
        ("passerelle", [('way["bridge"]["bridge"!="no"]["highway"~"^(footway|path|cycleway|steps|pedestrian|bridleway)$"]',
                         W, lambda t: pont(t) and t.get("highway") in FOOT)]),
        ("ferroviaire", [('way["bridge"]["bridge"!="no"]["railway"]', W, lambda t: pont(t) and "railway" in t)]),
        ("emprise", [('nwr["man_made"="bridge"]', NWR, lambda t: t.get("man_made") == "bridge")]),
    ],
    "panneaux": [
        ("feux", [('node["highway"="traffic_signals"]', N, lambda t: t.get("highway") == "traffic_signals")]),
        ("stop", [('node["highway"="stop"]', N, lambda t: t.get("highway") == "stop")]),
        ("cedez", [('node["highway"="give_way"]', N, lambda t: t.get("highway") == "give_way")]),
        ("radar", [('node["highway"="speed_camera"]', N, lambda t: t.get("highway") == "speed_camera")]),
        ("panneau", [('node["traffic_sign"]', N, lambda t: "traffic_sign" in t)]),
    ],
    "bouches_incendie": [
        ("poteau", [('nwr["emergency"="fire_hydrant"]["fire_hydrant:type"="pillar"]', NWR,
                     lambda t: t.get("emergency") == "fire_hydrant" and t.get("fire_hydrant:type") == "pillar")]),
        ("bouche", [('nwr["emergency"="fire_hydrant"]["fire_hydrant:type"="underground"]', NWR,
                     lambda t: t.get("emergency") == "fire_hydrant" and t.get("fire_hydrant:type") == "underground")]),
        ("hydrant-nc", [('nwr["emergency"="fire_hydrant"]["fire_hydrant:type"!~"^(pillar|underground)$"]', NWR,
                         lambda t: t.get("emergency") == "fire_hydrant" and t.get("fire_hydrant:type") not in ("pillar", "underground"))]),
        ("reserve", [('nwr["emergency"~"^(water_tank|fire_water_pond)$"]', NWR, lambda t: t.get("emergency") in ("water_tank", "fire_water_pond"))]),
        ("aspiration", [('nwr["emergency"="suction_point"]', NWR, lambda t: t.get("emergency") == "suction_point")]),
    ],
    "grilles_avaloirs": [
        ("avaloir", [('node["manhole"="drain"]', N, lambda t: t.get("manhole") == "drain"),
                     ('nwr["man_made"="storm_drain"]', NWR, lambda t: t.get("man_made") == "storm_drain"),
                     ('node["inlet"]', N, lambda t: "inlet" in t)]),
        ("regard", [('nwr["man_made"="manhole"]', NWR, lambda t: t.get("man_made") == "manhole"),
                    ('node["manhole"]', N, lambda t: "manhole" in t)]),
        ("fosse", [('way["waterway"~"^(drain|ditch)$"]', W, lambda t: t.get("waterway") in ("drain", "ditch"))]),
        ("buse", [('way["tunnel"="culvert"]', W, lambda t: t.get("tunnel") == "culvert")]),
        ("relevage", [('nwr["man_made"="pumping_station"]', NWR, lambda t: t.get("man_made") == "pumping_station")]),
    ],
    "signalisation_horizontale": [
        ("cyclable", [('way["cycleway"="crossing"]', W, lambda t: t.get("cycleway") == "crossing")]),
        ("pieton", [('node["highway"="crossing"]', N, lambda t: t.get("highway") == "crossing"),
                    ('way["footway"="crossing"]', W, lambda t: t.get("footway") == "crossing")]),
        ("dos-ane", [('nwr["traffic_calming"~"^(bump|hump)$"]', NWR, lambda t: t.get("traffic_calming") in ("bump", "hump"))]),
        ("coussin", [('nwr["traffic_calming"="cushion"]', NWR, lambda t: t.get("traffic_calming") == "cushion")]),
        ("plateau", [('nwr["traffic_calming"="table"]', NWR, lambda t: t.get("traffic_calming") == "table")]),
        ("autre-apaisement", [('nwr["traffic_calming"]["traffic_calming"!~"^(bump|hump|cushion|table)$"]', NWR,
                               lambda t: "traffic_calming" in t and t["traffic_calming"] not in ("bump", "hump", "cushion", "table"))]),
    ],
}
FAMILLES = list(SOUS_OBJETS)
# Clés à lire par type d'élément (préfiltre en C++ avant le contrôle exact ci-dessus)
CLES = {
    N: ("highway", "man_made", "light_source", "natural", "leisure", "landuse", "amenity", "traffic_sign", "emergency",
        "manhole", "inlet", "traffic_calming"),
    W: ("natural", "leisure", "landuse", "amenity", "bridge", "man_made", "emergency", "waterway", "tunnel", "cycleway",
        "footway", "traffic_calming"),
    R: ("leisure", "landuse", "natural", "amenity", "man_made", "emergency", "traffic_calming"),
}
# Étiquettes que la page lit : sélecteurs et règles « match », mapProps de DATA_DETAILS, isAreaTags (géométrie).
ETIQUETTES_UTILES = frozenset((
    "highway", "man_made", "light_source", "natural", "leisure", "landuse", "amenity", "bridge", "railway",
    "traffic_sign", "emergency", "fire_hydrant:type", "manhole", "inlet", "waterway", "tunnel", "cycleway", "footway",
    "traffic_calming", "area", "barrier", "building",
    "lamp_mount", "support", "material", "lamp_type", "light:method", "lamp_power", "power", "height",
    "genus", "taxon", "species", "name", "denotation", "backrest", "operator", "bridge:name", "bridge:structure",
    "maxheight", "maxweight", "direction", "traffic_sign:direction", "ref", "fire_hydrant:diameter",
    "fire_hydrant:pressure", "fire_hydrant:position", "substance", "utility", "crossing", "crossing:markings",
    "surface", "tactile_paving",
))


def empreinte(famille):
    """FNV-1a 32 bits des sélecteurs de la famille, sous-objet par sous-objet : la page refait le même calcul sur
    SUB_OBJECTS et ignore le fichier si ses sélecteurs ont changé depuis l'extraction."""
    texte = "|".join(sid + ":" + ";".join(s for s, _, _ in sels) for sid, sels in SOUS_OBJETS[famille])
    h = 0x811C9DC5
    for c in texte:
        h ^= ord(c)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return format(h, "08x")


def masques(typ, t):
    """{famille: masque des sous-objets dont un sélecteur prend l'élément} ; vide si aucun."""
    r = {}
    for fam, sous in SOUS_OBJETS.items():
        m = 0
        for k, (_, sels) in enumerate(sous):
            for _, types, cond in sels:
                if typ in types and cond(t):
                    m |= 1 << k
                    break
        if m:
            r[fam] = m
    return r


def selectionner(pbf, sel_pbf):
    """Copie dans sel_pbf les éléments retenus, avec les nœuds et ways qu'ils citent (géométrie)."""
    n = {N: 0, W: 0, R: 0}
    with osmium.BackReferenceWriter(sel_pbf, ref_src=pbf, overwrite=True) as w:
        for typ, bit in ((N, osmium.osm.NODE), (W, osmium.osm.WAY), (R, osmium.osm.RELATION)):
            for o in osmium.FileProcessor(pbf, bit).with_filter(osmium.filter.KeyFilter(*CLES[typ])):
                if masques(typ, {t.k: t.v for t in o.tags}):
                    w.add(o)
                    n[typ] += 1
    return n


def delta(xs, ys):
    """[x0, y0, dx1, dy1, …] en entiers (1e-7 degré, la précision d'OpenStreetMap et d'Overpass)."""
    r = [0] * (2 * len(xs))
    px = py = 0
    for i, (x, y) in enumerate(zip(xs, ys)):
        r[2 * i] = x - px
        r[2 * i + 1] = y - py
        px, py = x, y
    return r


def extraire(sel_pbf, etiquettes):
    """Lit le petit fichier : renvoie (éléments, lon, lat, détails). Un élément = (texte JSON sans masque, {fam: masque})."""
    # A. relations retenues et leurs membres
    rels = []
    ways_membres, noeuds_membres = set(), set()
    for o in osmium.FileProcessor(sel_pbf, osmium.osm.RELATION):
        tags = {t.k: t.v for t in o.tags}
        m = masques(R, tags)
        if m:
            membres = [(x.type, x.ref, x.role) for x in o.members]
            rels.append((o.id, tags, m, membres))
            ways_membres.update(r for ty, r, _ in membres if ty == "w")
            noeuds_membres.update(r for ty, r, _ in membres if ty == "n")
    elements, lon, lat = [], array("d"), array("d")

    def garder(tags):
        return tags if etiquettes == "toutes" else {k: v for k, v in tags.items() if k in ETIQUETTES_UTILES}

    def ajouter(typ, oid, tags, geom, m, x, y):
        elements.append((json.dumps([typ, oid, garder(tags), geom], ensure_ascii=False, separators=(",", ":")), m))
        lon.append(x)
        lat.append(y)

    pos_noeuds, geo_ways = {}, {}
    sans_position = 0
    # B. nœuds et ways, positions comprises
    for o in osmium.FileProcessor(sel_pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations():
        if o.is_node():
            if o.id in noeuds_membres and o.location.valid():
                pos_noeuds[o.id] = (o.location.x, o.location.y)
            if not o.tags:
                continue
            tags = {t.k: t.v for t in o.tags}
            m = masques(N, tags)
            if m and o.location.valid():
                x, y = o.location.x, o.location.y
                ajouter(N, o.id, tags, [x, y], m, x / 1e7, y / 1e7)
            continue
        m = None
        if o.tags:
            tags = {t.k: t.v for t in o.tags}
            m = masques(W, tags)
        if not m and o.id not in ways_membres:
            continue
        xs, ys = [], []
        for nr in o.nodes:
            if nr.location.valid():
                xs.append(nr.x)
                ys.append(nr.y)
        if o.id in ways_membres:
            geo_ways[o.id] = (xs, ys)
        if m:
            if not xs:
                sans_position += 1
                continue
            ajouter(W, o.id, tags, delta(xs, ys), m, sum(xs) / len(xs) / 1e7, sum(ys) / len(ys) / 1e7)
    # C. relations : contours (membres « outer » ou sans rôle, comme overpassGeometry) et emprise de tous les membres
    for rid, tags, m, membres in rels:
        lignes, bx, by, centres = [], [], [], []
        for ty, ref, role in membres:
            if ty == "n" and ref in pos_noeuds:
                x, y = pos_noeuds[ref]
                bx.append(x); by.append(y); centres.append((x, y))
            elif ty == "w" and ref in geo_ways and geo_ways[ref][0]:
                xs, ys = geo_ways[ref]
                bx += [min(xs), max(xs)]; by += [min(ys), max(ys)]
                centres.append((sum(xs) / len(xs), sum(ys) / len(ys)))
                if role in ("outer", "") and len(xs) >= 2:
                    lignes.append(delta(xs, ys))
        if not centres:
            sans_position += 1
            continue
        geom = {"b": [min(bx), min(by), max(bx), max(by)], "l": lignes}
        ajouter(R, rid, tags, geom, m, sum(c[0] for c in centres) / len(centres) / 1e7,
                sum(c[1] for c in centres) / len(centres) / 1e7)
    return elements, lon, lat, {"relations": len(rels), "sans_position": sans_position}


def traiter_region(region, pbf, codes, geoms, d_obj, etiquettes):
    t0 = time.time()
    hdr = osmium.io.Reader(pbf, osmium.osm.NOTHING).header()
    date = hdr.get("osmosis_replication_timestamp") or hdr.get("timestamp") or ""
    sel_pbf = os.path.join(d_obj, f"{region}-selection.osm.pbf")
    n_sel = selectionner(pbf, sel_pbf)
    t1 = time.time()
    elements, lon, lat, det = extraire(sel_pbf, etiquettes)
    taille_sel = os.path.getsize(sel_pbf)
    os.remove(sel_pbf)
    t2 = time.time()
    par_commune = defaultdict(lambda: defaultdict(list))
    if elements:
        ip, ic = rattacher(geoms, lon, lat)
        for i, c in zip(ip.tolist(), ic.tolist()):
            core, m = elements[i]
            for fam, masque in m.items():
                par_commune[c][fam].append(f"[{masque},{core[1:]}")
    dossier = os.path.join(d_obj, region)
    if os.path.isdir(dossier):
        shutil.rmtree(dossier)
    os.makedirs(dossier)
    comptes, octets = {}, 0
    for c, fams in par_commune.items():
        code = codes[c]
        if code in ARRONDISSEMENTS:
            continue  # la page demande la commune (Paris, Lyon, Marseille), jamais l'arrondissement
        corps = ",".join(f'"{fam}":[' + ",".join(fams[fam]) + "]" for fam in FAMILLES if fam in fams)
        texte = '{"date":' + json.dumps(date) + ',"familles":{' + corps + "}}"
        with open(os.path.join(dossier, f"{code}.json"), "w", encoding="utf-8") as f:
            f.write(texte)
        octets += len(texte.encode("utf-8"))
        comptes[code] = {fam: len(fams[fam]) for fam in FAMILLES if fam in fams}
    det.update({"selection": n_sel, "taille_selection": taille_sel, "elements": len(elements), "octets": octets,
                "secondes": {"selection": round(t1 - t0), "geometrie": round(t2 - t1), "ecriture": round(time.time() - t2)}})
    ecrire_json(os.path.join(d_obj, f"{region}.json"),
                {"region": region, "date": date, "etiquettes": etiquettes, "familles": FAMILLES,
                 "empreintes": {f: empreinte(f) for f in FAMILLES}, "fichier": os.path.basename(pbf),
                 "taille": os.path.getsize(pbf), "details": det, "comptes": comptes})
    return comptes, date, det


BIT_BOIS = 1 << [sid for sid, _ in SOUS_OBJETS["arbres"]].index("bois")


def emprise(geom):
    """[xmin, ymin, xmax, ymax] d'une way ([x0, y0, dx1, dy1, …]) ou d'une relation ({b, l})."""
    if isinstance(geom, dict):
        return geom["b"]
    xs, ys, x, y = [], [], 0, 0
    for i in range(0, len(geom) - 1, 2):
        x += geom[i]; y += geom[i + 1]
        xs.append(x); ys.append(y)
    return [min(xs), min(ys), max(xs), max(ys)]


def bois_en_point(elts):
    """Bois et forêts (surfaces) : on ne garde que l'emprise {"b": […]}. La page n'y trouve pas de géométrie et prend,
    comme pour tout élément d'Overpass sans géométrie, le centre de l'emprise (representativePoint) : un point, avec les
    mêmes étiquettes. Les résultats par région gardent la géométrie complète ; seul l'assemblage la réduit."""
    r = []
    for e in elts:
        if e[0] & BIT_BOIS and e[1] in (W, R) and not (isinstance(e[4], dict) and "l" not in e[4]):
            e = [e[0], e[1], e[2], e[3], {"b": emprise(e[4])}]
        r.append(e)
    return r


def plafonner(elts, plafond):
    """Garde au plus `plafond` éléments par sous-objet (bit du masque), dans l'ordre du fichier. La page n'en montre pas
    plus (OVERPASS_MAX_ELEMENTS, 50 000) : toute sélection garde ainsi ce qu'il lui faut, et une sélection qui touche un
    sous-objet plafonné atteint le plafond, donc reste signalée « tronquée » comme en direct."""
    vus = defaultdict(int)
    garde = []
    for e in elts:
        bits = [k for k in range(e[0].bit_length()) if e[0] >> k & 1]
        if any(vus[k] < plafond for k in bits):
            garde.append(e)
        for k in bits:
            vus[k] += 1
    return garde


def assembler(travail, sortie, seuil_ko, communes=None, plafond=50000, bois_points=True):
    """Écrit sortie/<dep>/<insee>.json pour chaque commune d'une région extraite. Une commune vient de l'extrait qui
    lui donne le plus d'objets (les extraits débordent de leur région, comme dans assembler.py). Une famille de plus de
    seuil_ko Ko part dans son propre fichier, <insee>-<famille>.json, lu seulement quand on la demande. « n » compte tous les objets de la famille, même au-delà du plafond."""
    codes, _, _, nom_contours = charger_contours(travail)
    d_obj = os.path.join(travail, "objets")
    regions = {}
    for f in sorted(os.listdir(d_obj)):
        if f.endswith(".json"):
            r = json.load(open(os.path.join(d_obj, f)))
            regions[r["region"]] = r
    if not regions:
        raise SystemExit("aucune région extraite")
    meilleur = {}
    for nom, r in regions.items():
        for code, v in r["comptes"].items():
            if code not in meilleur or sum(v.values()) > sum(regions[meilleur[code]]["comptes"][code].values()):
                meilleur[code] = nom
    genere = time.strftime("%Y-%m-%d")
    stats = {"fichiers": 0, "octets": 0, "communes": 0, "plus_gros": [], "separes": 0, "plafonnes": []}
    for code in codes:
        if code in ARRONDISSEMENTS or (communes and code not in communes):
            continue
        dep = dep_de(code)
        nom = meilleur.get(code) or (REGION_DU_DEP.get(dep) if REGION_DU_DEP.get(dep) in regions else None)
        if not nom:
            continue  # région non extraite : pas de fichier, la page passe par Overpass
        r = regions[nom]
        src = os.path.join(d_obj, nom, f"{code}.json")
        familles = json.load(open(src, encoding="utf-8"))["familles"] if os.path.exists(src) else {}
        meta = {"format": FORMAT, "commune": code, "date": r["date"], "genere": genere, "source": SOURCE,
                "extrait": r["fichier"], "contours": "contours communaux Etalab " + nom_contours,
                "rattachement": "point dans polygone ; une way au barycentre de ses nœuds, une relation à celui de ses membres",
                "etiquettes": r["etiquettes"], "empreintes": r["empreintes"], "mentions": MENTION,
                "bois": "un point par bois (centre de l'emprise)" if bois_points else "surfaces complètes"}
        d = os.path.join(sortie, dep)
        os.makedirs(d, exist_ok=True)
        sortie_familles = {}
        for fam in FAMILLES:
            tous = familles.get(fam, [])
            if fam == "arbres" and bois_points:
                tous = bois_en_point(tous)
            elts = plafonner(tous, plafond)
            if len(elts) < len(tous):
                stats["plafonnes"].append((code, fam, len(tous), len(elts)))
            texte = json.dumps(elts, ensure_ascii=False, separators=(",", ":"))
            if len(texte.encode("utf-8")) > seuil_ko * 1024:
                fichier = f"{code}-{fam}.json"
                ecrire_json(os.path.join(d, fichier), {"_meta": {**meta, "famille": fam}, "e": elts})
                taille = os.path.getsize(os.path.join(d, fichier))
                stats["fichiers"] += 1; stats["octets"] += taille; stats["separes"] += 1
                stats["plus_gros"].append((taille, fichier))
                sortie_familles[fam] = {"n": len(tous), "fichier": fichier}
            else:
                sortie_familles[fam] = {"n": len(tous), "e": elts}
        chemin = os.path.join(d, f"{code}.json")
        ecrire_json(chemin, {"_meta": meta, "familles": sortie_familles})
        taille = os.path.getsize(chemin)
        stats["fichiers"] += 1; stats["octets"] += taille; stats["communes"] += 1
        stats["plus_gros"].append((taille, f"{code}.json"))
    stats["plus_gros"] = sorted(stats["plus_gros"], reverse=True)[:10]
    journal(f"assemblage : {stats['communes']} communes, {stats['fichiers']} fichiers ({stats['separes']} familles à part), "
            f"{stats['octets'] / 1e6:.1f} Mo ; plus gros : {stats['plus_gros'][:5]} ; plafonnés : {stats['plafonnes']}")
    return stats


def archiver(sortie, archive):
    """Archive tar.gz de tout le dossier assemblé (gzip : présent dans toute image de build, Netlify comprise), avec
    _archive.json (date, nombre de fichiers, octets) à la racine et la somme sha256 dans <archive>.sha256 (format de
    sha256sum). Ordre trié, propriétaire 0 et date fixe : deux archives des mêmes fichiers sont identiques."""
    import gzip as gz
    import hashlib
    import io
    import tarfile
    fichiers = sorted(os.path.relpath(os.path.join(r, f), sortie) for r, _, fs in os.walk(sortie) for f in fs
                      if f.endswith(".json") and f != "_archive.json")
    if not fichiers:
        raise SystemExit(f"rien à archiver dans {sortie}")
    date = json.load(open(os.path.join(sortie, fichiers[0]), encoding="utf-8"))["_meta"]["date"]
    octets = sum(os.path.getsize(os.path.join(sortie, f)) for f in fichiers)
    manifeste = json.dumps({"format": FORMAT, "date": date, "fichiers": len(fichiers), "octets": octets,
                            "genere": time.strftime("%Y-%m-%d"), "mentions": MENTION}, ensure_ascii=False).encode()
    mtime = int(time.mktime(time.strptime(date[:10], "%Y-%m-%d")))

    def info(nom, taille):
        ti = tarfile.TarInfo(nom)
        ti.size, ti.mtime, ti.mode, ti.uid, ti.gid, ti.uname, ti.gname = taille, mtime, 0o644, 0, 0, "", ""
        return ti
    with open(archive + ".part", "wb") as brut, gz.GzipFile(fileobj=brut, mode="wb", compresslevel=9, mtime=mtime) as g, \
            tarfile.open(fileobj=g, mode="w", format=tarfile.USTAR_FORMAT) as t:
        t.addfile(info("_archive.json", len(manifeste)), io.BytesIO(manifeste))
        for f in fichiers:
            with open(os.path.join(sortie, f), "rb") as src:
                t.addfile(info(f, os.path.getsize(os.path.join(sortie, f))), src)
    os.replace(archive + ".part", archive)
    h = hashlib.sha256()
    with open(archive, "rb") as f:
        for bloc in iter(lambda: f.read(1 << 20), b""):
            h.update(bloc)
    with open(archive + ".sha256", "w") as f:
        f.write(f"{h.hexdigest()}  {os.path.basename(archive)}\n")
    journal(f"archive {archive} : {len(fichiers)} fichiers, {octets / 1e6:.0f} Mo bruts, "
            f"{os.path.getsize(archive) / 1e6:.0f} Mo, sha256 {h.hexdigest()}")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--travail", required=True)
    p.add_argument("--regions", nargs="*", default=None, help="régions à traiter (toutes par défaut)")
    p.add_argument("--refaire", action="store_true", help="refaire même les régions déjà extraites")
    p.add_argument("--garder", action="store_true", help="ne pas effacer l'extrait Geofabrik après usage")
    p.add_argument("--etiquettes", choices=("toutes", "utiles"), default="toutes",
                   help="étiquettes gardées : toutes (défaut : l'export OSM_TAGS de la page est alors identique au direct) "
                        "ou seulement celles que la page lit (−7 %% compressé en PACA)")
    p.add_argument("--assembler", action="store_true", help="écrire les fichiers par commune à partir des régions faites")
    p.add_argument("--sortie", help="dossier de sortie de l'assemblage (site/donnees/objets)")
    p.add_argument("--seuil-ko", type=int, default=256, help="au-delà, une famille part dans son propre fichier")
    p.add_argument("--bois-surfaces", action="store_true", help="garder les surfaces complètes des bois (défaut : un point)")
    p.add_argument("--plafond", type=int, default=50000, help="éléments gardés par sous-objet (OVERPASS_MAX_ELEMENTS de la page)")
    p.add_argument("--archiver", metavar="ARCHIVE", help="archiver le dossier --sortie dans ARCHIVE (.tar.gz) et écrire ARCHIVE.sha256")
    p.add_argument("--communes", nargs="*", default=None, help="assembler seulement ces communes (essais)")
    a = p.parse_args()
    if a.archiver:
        if not a.sortie:
            p.error("--sortie (dossier assemblé) est demandé avec --archiver")
        archiver(a.sortie, a.archiver)
        return
    if a.assembler:
        if not a.sortie:
            p.error("--sortie est demandé avec --assembler")
        assembler(a.travail, a.sortie, a.seuil_ko, set(a.communes) if a.communes else None, a.plafond, not a.bois_surfaces)
        return
    codes, geoms, _, _ = charger_contours(a.travail)
    d_ext = os.path.join(a.travail, "extraits")
    d_obj = os.path.join(a.travail, "objets")
    os.makedirs(d_ext, exist_ok=True)
    os.makedirs(d_obj, exist_ok=True)
    erreurs = []
    for region in a.regions or list(REGIONS):
        if os.path.exists(os.path.join(d_obj, f"{region}.json")) and not a.refaire:
            journal(f"{region} : déjà extraite, sautée")
            continue
        pbf = os.path.join(d_ext, f"{region}-latest.osm.pbf")
        for essai in range(3):
            try:
                if not os.path.exists(pbf):
                    journal(f"{region} : téléchargement ({libre_go(d_ext):.1f} Go libres, marge {MARGE_DISQUE_GO} Go)")
                    taille = telecharger(region, pbf)
                    journal(f"{region} : {taille / 1e6:.0f} Mo téléchargés")
                comptes, date, det = traiter_region(region, pbf, codes, geoms, d_obj, a.etiquettes)
                break
            except (OSError, RuntimeError) as e:
                journal(f"{region} : échec {e!r}, essai {essai + 1}")
                time.sleep(30 * (essai + 1))
        else:
            erreurs.append(region)
            continue
        journal(f"{region} : {len(comptes)} communes, données du {date}, {det}")
        if not a.garder and os.path.exists(pbf):
            os.remove(pbf)
    if erreurs:
        journal(f"régions en échec : {erreurs}")
        raise SystemExit(1)
    journal("régions faites")


if __name__ == "__main__":
    main()
