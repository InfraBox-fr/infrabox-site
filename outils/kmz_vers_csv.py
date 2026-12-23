"""Tire la version tableur (CSV « Excel France ») d'un inventaire KMZ produit par le moteur InfraCarto.

Usage : python3 outils/kmz_vers_csv.py site/pertuis-multicouches.kmz site/inventaire-pertuis.csv

Même contenu que le KMZ : une ligne par objet, la couche, le code et le libellé, la position (WGS 84),
la photo Panoramax quand l'objet en a une, la source et la licence. Séparateur « ; », UTF-8 avec BOM,
point décimal pour la position et virgule pour les mesures (Excel), colonne GEOMETRIE_WKT importable dans QGIS (mêmes règles que les CSV du reste du site).
"""
import csv
import html
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

K = "{http://www.opengis.net/kml/2.2}"
COLONNES = ["COUCHE", "NUMERO", "IDENTIFIANT", "CODE", "LIBELLE", "PANONCEAUX", "VITESSE_KM_H",
            "LATITUDE", "LONGITUDE", "PRECISION_POSITION", "HAUTEUR_M", "RAYON_COURONNE_M", "LONGUEUR_M",
            "VALIDATION", "PHOTO_PANORAMAX", "SOURCE_LICENCE", "DATE_SOURCE", "GEOMETRIE_WKT"]
# Mentions « à reproduire » du KMZ (voir son ATTRIBUTION.txt), choisies d'après la source de l'objet.
MENTIONS = [
    ("Panoramax", "InfraCarto, d'après les prises de vue Panoramax, sous Licence Ouverte 2.0"),
    ("aériennes", "InfraCarto, d'après les photographies aériennes de l'IGN, sous Licence Ouverte 2.0"),
    ("LiDAR", "IGN, LiDAR HD et BD TOPO, sous Licence Ouverte 2.0"),
]
VALIDATION = {"UNVERIFIED": "non vérifié", "VERIFIED": "vérifié", "CONFIRMED": "confirmé"}


def mesure(v: str) -> str:
    """Mesure à la française pour Excel : virgule décimale, sans « ,0 » inutile."""
    v = (v or "").strip().replace(",", ".")
    try:
        return f"{float(v):g}".replace(".", ",")
    except ValueError:
        return v


def mention(source: str) -> str:
    return next((m for cle, m in MENTIONS if cle in source), source)


def lignes(kml: bytes):
    doc = ET.fromstring(kml).find(K + "Document")
    for couche in doc.findall(K + "Folder"):
        nom_couche = re.sub(r"\s*\([\d\s  ]+\)$", "", couche.find(K + "name").text or "")
        for p in couche.iter(K + "Placemark"):
            d = {x.get("name"): (x.findtext(K + "value") or "") for x in p.iter(K + "Data")}
            desc = p.findtext(K + "description") or ""
            texte = html.unescape(re.sub(r"<[^>]+>", "\n", desc))
            lon, lat = (p.findtext(f"{K}Point/{K}coordinates") or ",").split(",")[:2]
            titre = re.search(r"<b>([^<]*)</b>(?:\s*·\s*([^<]*))?", desc)
            code = d.get("attr_code", "")
            libelle = (titre.group(2) or "").strip() if (titre and code) else (titre.group(1).strip() if titre else "")
            photo = re.search(r'href="(https://api\.panoramax\.xyz/[^"]+)"', desc)
            incert = re.search(r"incertitude estimée ([\d,]+ m)", texte)
            source = re.search(r"Source : ([^\n]+)", texte)
            yield {
                "COUCHE": nom_couche,
                "NUMERO": d.get("numero", ""),
                "IDENTIFIANT": d.get("id") or d.get("identifiant", ""),
                "CODE": code,
                "LIBELLE": libelle,
                "PANONCEAUX": d.get("attr_panonceaux", ""),
                "VITESSE_KM_H": d.get("attr_vitesse_km_h", ""),
                "LATITUDE": lat.strip(), "LONGITUDE": lon.strip(),
                "PRECISION_POSITION": f"± {incert.group(1)}" if incert else ("approchée" if "Position approchée" in texte else ""),
                "HAUTEUR_M": mesure(d.get("hauteur_m", "")),
                "RAYON_COURONNE_M": mesure(d.get("rayon_couronne_m", "")),
                "LONGUEUR_M": mesure(d.get("attr_longueur_m", "")),
                "VALIDATION": VALIDATION.get(d.get("validation", ""), d.get("validation", "")),
                "PHOTO_PANORAMAX": html.unescape(photo.group(1)) if photo else "",
                "SOURCE_LICENCE": mention(source.group(1).strip() if source else ""),
                "DATE_SOURCE": d.get("date_vol_lidar", ""),
                "GEOMETRIE_WKT": f"POINT ({lon.strip()} {lat.strip()})",
            }


def main(kmz: str, sortie: str) -> None:
    with zipfile.ZipFile(kmz) as z:
        rangs = list(lignes(z.read("doc.kml")))
    with open(sortie, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, COLONNES, delimiter=";", lineterminator="\r\n")
        w.writeheader()
        w.writerows(rangs)
    print(f"{len(rangs)} objets écrits dans {sortie}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
