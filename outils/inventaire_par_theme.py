"""Coupe l'inventaire publié d'une commune en un jeu de fichiers par thème : les seuls arbres, les seuls candélabres…

Usage : python3 outils/inventaire_par_theme.py [code INSEE]      (84089 par défaut)

Lit, sans les modifier, le KMZ et le CSV publiés (site/pertuis-multicouches.kmz, site/inventaire-pertuis.csv) et écrit, dans
site/inventaires/<INSEE>/, trois fichiers par thème :
  <thème>.kmz   pour Google Earth : le dossier du thème tel quel, ses pictogrammes, ses mentions légales ;
  <thème>.csv   pour Excel : les lignes du thème, octet pour octet, avec les mêmes colonnes ;
  <thème>.json  pour la carte du site : les seules positions et de quoi remplir une bulle, sans rien d'autre.
Les arbres ont un quatrième fichier, arbres-par-voie.csv : combien d'arbres présumés publics dans chaque voie, et leur hauteur.
Deux passages de suite donnent les mêmes fichiers, octet pour octet. Rien ici ne vient d'OpenStreetMap : ce que l'inventaire
« ajoute » aux données publiques se calcule dans la page, jamais dans un fichier.
Contrôle des comptes : outils/essais-themes.mjs. À relancer à chaque nouvel inventaire ; les tailles affichées par la page
(INV_CATALOGUE, « themes ») sont celles que ce script écrit à la fin.
"""
import csv
import html
import io
import json
import re
import sys
import zipfile
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
COMMUNES = {"84089": {"nom": "Pertuis", "kmz": "pertuis-multicouches.kmz", "csv": "inventaire-pertuis.csv", "releve": "novembre 2026", "etabli": "2026-11-30",
                       "a_part": {"arbres": {"releve": "décembre 2026", "etabli": "2026-12-31"}}}}      # un thème relevé à une autre date
# Fichier, couche du KMZ et du CSV, titre, mention « à reproduire ».
THEMES = [
    ("arbres", "Arbres au bord des voies", "arbres présumés publics au bord des routes"),
    ("candelabres", "Candélabres", "candélabres"),
    ("passages-pietons", "Passages piétons", "passages piétons"),
    ("panneaux", "Panneaux de police", "panneaux de police"),
]
# Ce que disent les couleurs des pictogrammes, pour Google Earth ; la carte du site a les mêmes (GROUPES_AJOUT, site/index.html).
COULEURS = {"arbres": "<b>Pastille orange</b> : arbre sur la voirie.<br><b>Pastille jaune</b> : arbre sur un terrain public, à regarder de plus près : certains semblent pousser dans un jardin privé.<br><br>"}
JOUR = (2026, 11, 30, 0, 0, 0)      # date des entrées du KMZ : celle des données, pour des fichiers identiques à chaque passage


def dossier(kml: str, couche: str) -> str:
    """Le dossier d'une couche, de sa balise ouvrante à sa balise fermante (il peut contenir d'autres dossiers)."""
    debut = re.search(rf"<Folder><name>{re.escape(couche)} \([\d\s\u00a0\u202f]+\)</name>", kml)
    if not debut:
        sys.exit(f"Couche introuvable dans le KMZ : {couche}")
    profondeur = 0
    for m in re.finditer(r"<(/?)Folder>", kml[debut.start():]):
        profondeur += -1 if m.group(1) else 1
        if profondeur == 0:
            return kml[debut.start():debut.start() + m.end()]
    sys.exit(f"Dossier non fermé dans le KMZ : {couche}")


def section(attribution: str, couche: str) -> str:
    """Les sources d'une couche dans ATTRIBUTION.txt, sans le verdict interne du moteur de licence."""
    m = re.search(rf"^{re.escape(couche.upper())} — [^\n]*\n=+\n(.*?)(?=\n\n\n|\Z)", attribution, re.S | re.M)
    if not m:
        sys.exit(f"Mentions introuvables dans ATTRIBUTION.txt : {couche}")
    corps = re.sub(r"^Verdict du moteur[^\n]*\n+", "", m.group(1))
    corps = re.sub(r"^SOURCES DE LA COUCHE\n-+\n", "", corps)
    return corps.split("\n\n  Les liens des fiches")[0].rstrip()


def nombre(v: str):
    v = float(v.replace(",", "."))
    return int(v) if v == int(v) else v


def points(lignes: list[dict], theme: str) -> dict:
    """Positions en millionièmes de degré (environ 10 cm), puis ce que dit la bulle. Photo : identifiant Panoramax, puis cap de la vue."""
    champs = {"arbres": ["hauteur_m", "terrain", "voie"], "candelabres": ["photo"], "passages-pietons": ["longueur_m"], "panneaux": ["code", "photo"]}[theme]
    libelles, objets = {}, []
    # Terrain et voie : un rang dans une liste, pour ne pas les répéter à chaque arbre
    listes = {c: sorted({x[t] for x in lignes} - {""}) for c, t in (("terrain", "Terrain (présumé)"), ("voie", "Voie la plus proche")) if c in champs}
    for x in lignes:
        o = [round(float(x["Longitude"]) * 1e6), round(float(x["Latitude"]) * 1e6)]
        photo = re.fullmatch(r"https://api\.panoramax\.xyz/#focus=pic&pic=([0-9a-f-]{36})(?:&xyz=([\d.]+)/0\.0/60)?", x["Photo de rue (Panoramax)"])
        if x["Photo de rue (Panoramax)"] and not photo:
            sys.exit(f"Lien de photo inattendu : {x['PHOTO_PANORAMAX']}")
        for c in champs:
            if c == "photo":
                o.append("/".join(filter(None, photo.groups())) if photo else 0)
            elif c in listes:
                v = x[{"terrain": "Terrain (présumé)", "voie": "Voie la plus proche"}[c]]
                o.append(listes[c].index(v) if v else -1)
            elif c == "code":
                o.append(x["Code"])
                if libelles.setdefault(x["Code"], x["Libellé"]) != x["Libellé"]:
                    sys.exit(f"Deux libellés pour le code {x['CODE']}")
            else:
                v = x[{"hauteur_m": "Hauteur (m)", "couronne_m": "Rayon de la couronne (m)", "longueur_m": "Longueur (m)"}[c]]
                o.append(nombre(v) if v else 0)
        objets.append(o)
    return {"champs": ["lon", "lat", *champs], **({"libelles": dict(sorted(libelles.items()))} if libelles else {}), **{f"{c}s": v for c, v in listes.items()}, "objets": objets}


def par_voie(lignes: list[dict]) -> str:
    """Le tableau des arbres, une ligne par voie, de la plus plantée à la moins plantée ; les arbres sans voie nommée à la fin."""
    voies = {}
    for x in lignes:
        voies.setdefault(x["Voie la plus proche"], []).append(x)
    virgule = lambda v: f"{v:.1f}".replace(".", ",")
    sortie = io.StringIO()
    w = csv.writer(sortie, delimiter=";", lineterminator="\r\n")
    w.writerow(["Voie la plus proche", "Arbres présumés publics", "dont sur la voirie", "dont sur un terrain de la commune", "dont sur un autre terrain public", "Hauteur moyenne (m)", "Arbre le plus haut (m)", "Arbres de plus de 15 m"])
    for v, a in sorted(voies.items(), key=lambda e: (not e[0], -len(e[1]), e[0])):
        h, t = [float(x["Hauteur (m)"].replace(",", ".")) for x in a], [x["Terrain (présumé)"] for x in a]
        w.writerow([v or "Voie sans nom à proximité", len(a), t.count("voirie"), t.count("terrain de la commune"), len(a) - t.count("voirie") - t.count("terrain de la commune"), virgule(sum(h) / len(h)), virgule(max(h)), sum(y > 15 for y in h)])
    return sortie.getvalue()


def zipper(entrees: list[tuple[str, bytes]]) -> bytes:
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for nom, contenu in entrees:
            i = zipfile.ZipInfo(nom, JOUR)
            i.compress_type, i.external_attr, i.create_system = zipfile.ZIP_DEFLATED, 0o644 << 16, 3
            z.writestr(i, contenu)
    return tampon.getvalue()


def main(insee: str) -> None:
    commune = COMMUNES[insee]
    c = commune
    with zipfile.ZipFile(SITE / c["kmz"]) as z:
        kml, attribution = z.read("doc.kml").decode("utf-8"), z.read("ATTRIBUTION.txt").decode("utf-8")
        images = {n: z.read(n) for n in z.namelist() if n.startswith("pictogrammes/")}
    brut = (SITE / c["csv"]).read_bytes().decode("utf-8-sig").split("\r\n")
    entete, corps = brut[0], [x for x in brut[1:] if x]
    objets = list(csv.DictReader(io.StringIO("\r\n".join([entete, *corps])), delimiter=";"))
    if len(objets) != len(corps):
        sys.exit("Le CSV a des retours à la ligne dans ses cellules : la coupe ligne à ligne ne vaut plus.")
    garantie = attribution[attribution.index("Ce fichier est fourni sans garantie"):].strip()
    sortie = SITE / "inventaires" / insee
    sortie.mkdir(parents=True, exist_ok=True)
    for theme, couche, titre in THEMES:
        c = {**commune, **commune["a_part"].get(theme, {})}
        rangs = [i for i, x in enumerate(objets) if x["Couche"] == couche]
        lignes = [objets[i] for i in rangs]
        n, bloc, sources = len(lignes), dossier(kml, couche), section(attribution, couche)
        if bloc.count("<Placemark>") != n:
            sys.exit(f"{couche} : {bloc.count('<Placemark>')} objets dans le KMZ, {n} dans le CSV")
        mentions = sorted({x["Source et licence"] for x in lignes})
        zone = "zone du centre seulement (1,5 km²), pas la commune entière" if "Zone du centre seulement (1,5 km²), pas la commune entière" in sources.replace("\n    ", " ") else ""
        vols = sorted({x["Date de la source"] for x in lignes if x["Date de la source"]})
        jours = sorted({(d[6:], d[3:5], d[:2]) for v in vols for d in re.findall(r"\d\d/\d\d/\d{4}", v)})
        vol = "/".join(reversed(jours[0])) + (f" au {'/'.join(reversed(jours[-1]))}" if len(jours) > 1 else "") if jours else ""
        jour_donnees = f"vol LiDAR du {vol}" if vol else "données du " + "/".join(reversed(c["etabli"].split("-")))
        photos = any(x["Photo de rue (Panoramax)"] for x in lignes)
        picto = "Pictogrammes des panneaux : Cerema, sous Licence Ouverte (https://equipementsdelaroute.cerema.fr)." if theme == "panneaux" else "Pictogramme : dessiné pour InfraCarto."

        # CSV : les lignes d'origine, sans les réécrire
        (sortie / f"{theme}.csv").write_bytes(("\ufeff" + "\r\n".join([entete, *(corps[i] for i in rangs)]) + "\r\n").encode("utf-8"))

        if theme == "arbres":
            (sortie / "arbres-par-voie.csv").write_bytes(("\ufeff" + par_voie(lignes)).encode("utf-8"))

        # JSON de la carte
        lons, lats = [float(x["Longitude"]) for x in lignes], [float(x["Latitude"]) for x in lignes]
        carte = {"insee": insee, "theme": theme, "couche": couche, "nombre": n, "releve": c["releve"], "etabli": c["etabli"], **({"zone": zone} if zone else {}), **({"vol": vol} if vol else {}),
                 "source_et_licence": mentions, **points(lignes, theme)}
        texte = json.dumps(carte, ensure_ascii=False, separators=(",", ":")).replace('"objets":[[', '"objets":[\n[').replace("],[", "],\n[")
        (sortie / f"{theme}.json").write_text(texte + "\n", encoding="utf-8")

        # KMZ
        styles = sorted(set(re.findall(r"<styleUrl>#([^<]+)</styleUrl>", bloc)))
        corps_styles = []
        for s in styles:
            m = re.search(rf'<Style id="{re.escape(s)}">.*?</Style>', kml, re.S)
            if not m:
                sys.exit(f"Style introuvable : {s}")
            corps_styles.append(m.group(0))
        utilises = sorted(set(re.findall(r"<href>([^<]+)</href>", "".join(corps_styles))))
        nom = f"{c['nom']} · {titre}"
        jour = "/".join(reversed(c["etabli"].split("-")))
        description = (f"<b>{html.escape(nom)}</b><br>{n} objets{', ' + zone if zone else ''}.<br>Relevé automatique d'InfraCarto, {c['releve']} ({jour_donnees}) : "
                       f"à vérifier sur place.<br><br>{COULEURS.get(theme, '')}<b>Source à citer</b><br>{'<br>'.join(html.escape(m, quote=False) for m in mentions)}<br>{html.escape(picto, quote=False)}")
        vue = (f"<LookAt><longitude>{(min(lons) + max(lons)) / 2:.6f}</longitude><latitude>{(min(lats) + max(lats)) / 2:.6f}</latitude><altitude>0</altitude><heading>0</heading>"
               f"<tilt>0</tilt><range>{2500 if zone else 9000}</range><altitudeMode>relativeToGround</altitudeMode></LookAt>")
        doc = ('<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'
               f"<name>{html.escape(nom)}</name><open>1</open><Snippet maxLines=\"0\"></Snippet><description><![CDATA[{description}]]></description>{vue}"
               + "".join(corps_styles) + bloc + "</Document></kml>")
        barre = "=" * 62
        mention_photos = ("\n\nLes liens des fiches ouvrent les photos dans le navigateur ; chaque photo de\nPanoramax garde la licence choisie à sa prise (Licence Ouverte 2.0 ou CC BY-SA 4.0),\n"
                          "lisible sur sa page : la créditer selon cette licence en cas de reprise.") if photos else ""
        legal = (f"MENTIONS LÉGALES ET CONDITIONS DE RÉUTILISATION\n{barre}\n\n{nom} : {n} objets.\nExtrait, sans changement, de l'inventaire de la voirie de {c['nom']} publié par InfraCarto\n"
                 f"(données du {jour}).\n\nSOURCES\n{'-' * 62}\n{sources}{mention_photos}\n\nPICTOGRAMMES\n{'-' * 62}\n  · {picto}\n\nNOMS DES VOIES\n{'-' * 62}\n  · Voie la plus proche de chaque objet : IGN, BD TOPO, sous Licence Ouverte 2.0.\n\n{garantie}\n")
        (sortie / f"{theme}.kmz").write_bytes(zipper([("doc.kml", doc.encode("utf-8")), ("ATTRIBUTION.txt", legal.encode("utf-8")), *((i, images[i]) for i in utilises)]))
        print(f"{theme:18}{n:6} objets", *(f"{e} {(sortie / f'{theme}.{e}').stat().st_size:>8} octets" for e in ("json", "csv", "kmz")), sep="  ")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "84089")
