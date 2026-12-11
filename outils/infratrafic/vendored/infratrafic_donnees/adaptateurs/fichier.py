"""
fichier.py — adaptateur générique des jeux publiés en fichiers : CSV, XLSX,
GeoJSON (ou JSON en liste d'objets), GeoPackage, éventuellement dans une
archive ZIP.

Beaucoup de départements ne publient leurs comptages qu'en fichiers, sur
data.gouv.fr ou sur leur propre site, sans API de requête. Un seul adaptateur
les lit tous : chaque source du catalogue (departements/dXX.py) lui donne ses
fichiers et la correspondance de leurs colonnes avec le format pivot, la même
que pour les portails (opendatasoft.Correspondance, assembler).

Collecte (fetch) : l'adresse de chaque fichier est de préférence résolue à
chaque collecte par l'API de data.gouv.fr (fiche du jeu, puis la ressource la
plus récente parmi celles qu'un motif de titre, de format ou d'adresse
retient), car l'adresse d'une ressource change à chaque mise à jour ; une
adresse directe reste permise. Le fichier est téléchargé entier (un
département, c'est de 20 Ko à 11 Mo) et archivé tel quel, avec fiche.json :
jeu et ressource retenus, licence lue sur data.gouv.fr, format, colonnes du
fichier, et « champs », les colonnes telles que la correspondance les voit,
vérifiées avant l'archivage. La zone et l'année de départ ne filtrent rien au
téléchargement : la normalisation les applique, exactement.

Normalisation (normalize) : chaque fichier archivé est relu ; chaque ligne
devient un enregistrement (colonne → valeur), lu par la correspondance. La
position est celle que nomme la correspondance (latitude et longitude, ou x et
y en Lambert-93), à défaut celle de la géométrie de l'objet (GeoJSON,
GeoPackage, ou colonne « geometrie » en WKT ou WKB hexadécimal) : le point, le
premier point d'un multipoint, le milieu d'une ligne, le centre d'un polygone
(arcgis.position_geometrie), en WGS84, Lambert-93 ou Web Mercator.

Paramètres de l'adaptateur :
    fichiers     liste des fichiers de la source (un par année si le
                 producteur publie ainsi), chacun un dict :
        datagouv     identifiant ou slug du jeu sur data.gouv.fr ;
        ressource    choix de la ressource du jeu : {"titre": motif,
                     "format": « csv », "url": motif, "id": …} ; parmi celles
                     qui conviennent, la plus récente ; sans critère, toutes
                     sauf la documentation ;
        url          adresse directe du fichier ; avec « datagouv », le jeu
                     ne sert qu'à relever la licence ;
        annee        année des mesures, si le fichier ne la porte pas : colonne
                     ajoutée « annee_fichier » ;
        format       csv, xlsx, geojson, json ou gpkg (défaut : deviné du
                     contenu) ;
        membre       motif du nom du fichier à lire dans une archive ZIP ;
        feuille      XLSX : nom de la feuille, ou son rang à partir de 1 ;
        couche       GeoPackage : nom de la table (défaut : la première) ;
        encodage, separateur, ligne_entete (rang à partir de 1) : CSV, et
                     ligne_entete pour un classeur ; détectés à défaut ;
        projection   « wgs84 » ou « lambert93 », pour une géométrie dont le
                     fichier ne dit pas le système (défaut : celui que le
                     fichier déclare, sinon déduit de l'ordre de grandeur).
      Les réglages de lecture (format à projection) peuvent aussi se donner
      au premier niveau des paramètres : ils valent pour tous les fichiers.
    champs, champs_extra, valeurs_sens, unite_pct_pl, pct_pl_max,
    pl_nul_absent, normaliser_axe, priorite : la correspondance
    (opendatasoft.Correspondance) ;
    geometrie    colonne qui porte la géométrie en WKT ou en WKB hexadécimal
                 (CSV, XLSX, JSON), lue quand la correspondance ne nomme pas
                 de position ;
    colonnes_annuelles  {nom : gabarit} : une colonne par année, de nom
                 « tmja_{annee} » (ou « TMJA{aa} », année sur deux chiffres :
                 « TMJA25 » vaut 2025) ; chaque ligne est dépliée en une ligne par
                 année, où la colonne « nom » reçoit la valeur de l'année et
                 « annee_colonne » l'année ;
    annee_reference     colonne d'années (ex. année du dernier comptage) dont
                 la plus grande valeur du fichier va dans la colonne ajoutée
                 « annee_reference » : l'année « N » des jeux qui nomment
                 leurs colonnes N, N-1… ;
    filtre       {colonne : motif} : ne garde que les lignes dont la valeur,
                 en texte, contient le motif (re.search), pour toutes les
                 colonnes données ; la clé peut être un gabarit qui lit
                 plusieurs colonnes ensemble (« {comptage1}|{comptage2} ») ;
    valeurs_absentes    valeurs qui veulent dire « pas de donnée » dans toutes
                 les colonnes (ex. [0] quand le producteur écrit 0 pour une
                 année sans comptage) : lues comme vides ;
    valeurs_reportees   « ecarter » : un TMJA identique, au véh/j près, à celui
                 de l'année disponible précédente de la même station est lu
                 comme une valeur reportée faute de comptage (stations hors
                 service des Alpes-Maritimes) : l'année est écartée ;
    licence, source, et pour describe() : nom, fournisseur, couverture,
    fiabilite, frequence, page.

Axes : en plus de opendatasoft.axe_lisible, un numéro de département séparé de
la route (« 29_D0002 », « 84_D0975 ») est retiré : « D2 », « D975 ».

Limites : pas de shapefile (aucune bibliothèque dans le WinPython ; une archive
qui n'en contient pas d'autre est refusée avec ce motif), pas de XLS 97-2003,
de KML ni d'ODS ; projections lues : WGS84, Lambert-93, Web Mercator ; une
seule feuille ou couche par fichier (déclarer le fichier deux fois pour en
lire deux).
"""

import contextlib
import csv
import io
import json
import math
import os
import re
import sqlite3
import struct
import tempfile
import urllib.parse
import urllib.request
import warnings
import zipfile
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time

from infratrafic_donnees import comptage
from infratrafic_donnees.adaptateurs.arcgis import position_geometrie
from infratrafic_donnees.adaptateurs.opendatasoft import (
    Correspondance, annee_de, assembler, axe_lisible, controle_licence,
    correspondance_des_parametres, maintenant, texte,
)
from infratrafic_donnees.adaptateurs.tmja_rrn import licence_datagouv
from infratrafic_donnees.contrat import (
    Adaptateur, Brut, Description, ErreurSource, Licence, Zone, enregistrer, licence_depuis_texte,
)
from infratrafic_donnees.http import obtenir
from infratrafic_donnees.pivot import Lot

API_DATAGOUV = "https://www.data.gouv.fr/api/1/datasets/{jeu}/"
PAGE_DATAGOUV = "https://www.data.gouv.fr/datasets/{jeu}/"
FICHE = "fiche.json"

FORMATS = {"csv": "CSV", "xlsx": "XLSX", "geojson": "GeoJSON", "json": "JSON",
           "gpkg": "GeoPackage"}
# Extensions reconnues dans une archive ZIP (un « .txt » y est plus souvent une
# notice qu'un CSV : le désigner alors par « membre »).
EXTENSIONS = {".csv": "csv", ".xlsx": "xlsx", ".geojson": "geojson", ".json": "json",
              ".gpkg": "gpkg"}
PROJECTIONS = {"wgs84": 4326, "lambert93": 2154}

CLES_FICHIER = ("datagouv", "ressource", "url", "annee", "format", "membre", "feuille", "couche",
                "encodage", "separateur", "ligne_entete", "projection")
REGLAGES_COMMUNS = ("format", "membre", "feuille", "couche", "encodage", "separateur",
                    "ligne_entete", "projection")
CLES_RESSOURCE = ("titre", "format", "url", "id")

# Colonnes que l'adaptateur ajoute aux enregistrements.
ANNEE_FICHIER = "annee_fichier"
ANNEE_COLONNE = "annee_colonne"
ANNEE_REFERENCE = "annee_reference"

LIGNES_MAX = 500_000
LIGNES_ENTETE = 30               # l'en-tête se cherche dans les premières lignes
TAILLE_MEMBRE_MAX = 200 * 1024 * 1024
_SQLITE = b"SQLite format 3\x00"
_ZIP = b"PK\x03\x04"
_ENTIER = re.compile(r"^-?(?:0|[1-9]\d{0,14})$")
_HEXA = re.compile(r"^(?:[0-9A-Fa-f]{2}){5,}$")
_WKT = re.compile(r"^\s*(?:SRID=(\d+)\s*;)?\s*([A-Za-z]+)\s*(?:ZM|Z|M)?\s*(\(.*\))\s*$", re.S)
_ANNEE_DE_COLONNE = r"((?:19|20)\d{2})"
_ANNEE_COURTE_DE_COLONNE = r"(\d{2})"          # « {aa} » : 2000 à 2099
_COLONNES_GABARIT = re.compile(r"\{([^{}:]+)(?::[^{}]*)?\}")
_PREFIXE_DEPARTEMENT = re.compile(r"^(?:\d{2,3}|2[AB])[_\s-]+(?=[A-Z])", re.I)

_MOTIFS_FICHIER = {
    "filtre": "{n} ligne(s) écartée(s) par le filtre de la source ({detail}).",
    "reportee": "{n} TMJA identique(s) à celui de l'année disponible précédente de la station, "
                "lu(s) comme reporté(s) faute de comptage : année(s) écartée(s).",
}


# ══════════════════════════════════════════════════════════════════════
#  Lecture des fichiers : un tableau de lignes, quel que soit le format
# ══════════════════════════════════════════════════════════════════════

@dataclass
class Table:
    """Un fichier lu : ses colonnes, et ses lignes (enregistrement, position
    tirée de la géométrie ou None, géométrie présente ou non)."""
    colonnes: list[str]
    lignes: list[tuple[dict, tuple[float, float] | None, bool]]
    infos: dict = field(default_factory=dict)        # format, encodage, séparateur, feuille…


def deviner_format(contenu: bytes, nom: str = "") -> str:
    """Format d'un fichier, lu à son contenu plutôt qu'à son nom : une adresse
    d'export ne dit pas toujours l'extension."""
    if contenu.startswith(_SQLITE):
        return "gpkg"
    if contenu.startswith(_ZIP):
        return "xlsx"                   # une archive ZIP est ouverte avant (lire_fichier)
    if contenu.startswith(b"\xd0\xcf\x11\xe0"):
        raise ErreurSource("Classeur Excel 97-2003 (.xls) : format non lu (aucune bibliothèque "
                           "pour lui dans le WinPython) ; prendre la version XLSX ou CSV du jeu.")
    debut = contenu[:4096].lstrip(b"\xef\xbb\xbf \t\r\n")
    if debut[:1] in (b"{", b"["):
        return "json"
    if debut[:1] == b"<":
        raise ErreurSource("Réponse HTML ou XML (page web, KML, GML…), pas un fichier de données "
                           "lisible : vérifier l'adresse ou le format de la ressource.")
    return EXTENSIONS.get(os.path.splitext(nom.lower())[1], "csv")


def _famille(format_: str | None) -> str | None:
    """GeoJSON et JSON se lisent de la même façon."""
    return "json" if format_ == "geojson" else format_


def _membre(archive: zipfile.ZipFile, motif: str | None, format_: str | None) -> tuple[str, bytes]:
    """Le fichier à lire dans une archive ZIP : celui que désigne le motif, à
    défaut le premier fichier d'un format lisible (celui de la source s'il est
    donné)."""
    infos = [i for i in archive.infolist() if not i.is_dir()]
    noms = [i.filename for i in infos]
    if motif:
        candidats = [i for i in infos if re.search(motif, i.filename, re.I)]
    else:
        candidats = []
        for i in infos:
            lu = EXTENSIONS.get(os.path.splitext(i.filename.lower())[1])
            if lu and (not format_ or _famille(lu) == _famille(format_)):
                candidats.append(i)
    if not candidats:
        if any(n.lower().endswith(".shp") for n in noms):
            raise ErreurSource(f"Archive ZIP de shapefile ({', '.join(noms[:6])}) : format non lu "
                               "(aucune bibliothèque pour lui dans le WinPython).")
        raise ErreurSource(f"Archive ZIP sans fichier lisible ({', '.join(noms[:10]) or 'vide'}).")
    info = sorted(candidats, key=lambda i: i.filename)[0]
    if info.file_size > TAILLE_MEMBRE_MAX:
        raise ErreurSource(f"{info.filename} : plus de {TAILLE_MEMBRE_MAX // 2**20} Mo une fois "
                           "décompressé.")
    return info.filename, archive.read(info)


def lire_fichier(contenu: bytes, reglages: dict | None = None, attendues: frozenset = frozenset(),
                 motifs: tuple = ()) -> Table:
    """Un fichier → Table. `reglages` : format, membre, feuille, couche,
    encodage, separateur, ligne_entete, projection, geometrie. `attendues` et
    `motifs` (colonnes et gabarits de colonnes que la source lit) servent à
    trouver la ligne d'en-tête sous d'éventuelles lignes de titre."""
    reglages = reglages or {}
    if not contenu:
        raise ErreurSource("Fichier vide.")
    format_ = reglages.get("format")
    infos = {}
    if contenu.startswith(_ZIP):
        try:
            archive = zipfile.ZipFile(io.BytesIO(contenu))
            if "xl/workbook.xml" not in archive.namelist():
                infos["membre"], contenu = _membre(archive, reglages.get("membre"), format_)
        except zipfile.BadZipFile as exc:
            raise ErreurSource("Archive ZIP endommagée.") from exc
    format_ = format_ or deviner_format(contenu, infos.get("membre", ""))
    if format_ == "csv":
        table = _lire_csv(contenu, reglages, attendues, motifs)
    elif format_ == "xlsx":
        table = _lire_xlsx(contenu, reglages, attendues, motifs)
    elif format_ in ("geojson", "json"):
        table = _lire_json(contenu, reglages)
    elif format_ == "gpkg":
        table = _lire_gpkg(contenu, reglages)
    else:
        raise ErreurSource(f"Format « {format_} » non lu ({', '.join(FORMATS)}).")
    table.infos = {**infos, **table.infos}
    table.infos.setdefault("format", format_)
    return table


# ── Tableaux : CSV et XLSX ────────────────────────────────────────────

def _nom_colonne(valeur) -> str:
    return texte(valeur).replace("\ufeff", "").strip()


def _ligne_entete(lignes: list[list], forcee, attendues: frozenset, motifs: tuple) -> int:
    """Rang (à partir de 0) de la ligne d'en-tête : celle qui est imposée, sinon
    la première des LIGNES_ENTETE premières qui nomme le plus de colonnes lues
    par la source, sinon la première ligne non vide."""
    if forcee:
        rang = int(forcee)
        if not 1 <= rang <= len(lignes):
            raise ErreurSource(f"Ligne d'en-tête {rang} hors du fichier ({len(lignes)} lignes).")
        return rang - 1
    meilleure, score_max = None, 0
    for i, ligne in enumerate(lignes[:LIGNES_ENTETE]):
        cellules = {_nom_colonne(c) for c in ligne if c not in (None, "")}
        score = len(cellules & attendues) + sum(1 for c in cellules for m in motifs if m.match(c))
        if score > score_max:
            meilleure, score_max = i, score
    if meilleure is not None:
        return meilleure
    return next((i for i, l in enumerate(lignes) if any(c not in (None, "") for c in l)), 0)


def _tableau(lignes: list[list], reglages: dict, attendues: frozenset, motifs: tuple,
             valeur, infos: dict) -> Table:
    """Lignes de cellules → Table : en-tête (noms vides ou répétés rendus
    uniques), puis un enregistrement par ligne non vide."""
    if not lignes:
        raise ErreurSource("Fichier sans aucune ligne.")
    rang = _ligne_entete(lignes, reglages.get("ligne_entete"), attendues, motifs)
    colonnes, vus = [], Counter()
    for j, cellule in enumerate(lignes[rang]):
        nom = _nom_colonne(cellule) or f"colonne_{j + 1}"
        vus[nom] += 1
        colonnes.append(nom if vus[nom] == 1 else f"{nom}_{vus[nom]}")
    while colonnes and colonnes[-1].startswith("colonne_"):
        colonnes.pop()                   # cellules vides en fin d'en-tête
    lues = []
    geometrie = reglages.get("geometrie")
    for ligne in lignes[rang + 1:]:
        valeurs = [valeur(c) for c in ligne[:len(colonnes)]]
        if all(v is None for v in valeurs):
            continue
        enregistrement = dict(zip(colonnes, valeurs))
        position, presente = None, False
        if geometrie and enregistrement.get(geometrie) not in (None, ""):
            presente = True
            position = _position(*forme_texte(enregistrement[geometrie]), reglages)
        lues.append((enregistrement, position, presente))
    return Table(colonnes, lues, {**infos, "ligne_entete": rang + 1})


def _valeur_csv(cellule: str):
    """Cellule de CSV : vide → None ; entier sans zéro de tête → int (les
    gabarits « {abs:03d} » le formatent) ; le reste en texte, que
    opendatasoft.nombre lit avec virgule ou point décimal."""
    c = cellule.strip()
    if not c:
        return None
    return int(c) if _ENTIER.match(c) else c


def _decoder(contenu: bytes, encodage: str | None) -> tuple[str, str]:
    if encodage:
        nom = encodage.lower().replace("_", "-")
        try:
            return contenu.decode("utf-8-sig" if nom in ("utf-8", "utf8") else encodage), encodage
        except (LookupError, UnicodeDecodeError) as exc:
            raise ErreurSource(f"CSV : lecture impossible avec l'encodage « {encodage} » "
                               f"({exc}).") from exc
    try:
        return comptage._decoder(contenu)          # BOM, UTF-8, Windows-1252, UTF-16
    except comptage.FichierIllisible as exc:
        raise ErreurSource(f"CSV illisible : {exc}") from exc


def _lire_csv(contenu: bytes, reglages: dict, attendues: frozenset, motifs: tuple) -> Table:
    texte_csv, encodage = _decoder(contenu, reglages.get("encodage"))
    # Une géométrie en WKB hexadécimal dépasse vite les 128 Ko par champ permis
    # par défaut.
    csv.field_size_limit(max(csv.field_size_limit(), 64 * 1024 * 1024))
    separateur = reglages.get("separateur")
    if not separateur:
        premieres = [l for l in texte_csv.splitlines()[:200] if l.strip()][:50]
        separateur = comptage._separateur(premieres) if premieres else ";"
    lignes = []
    try:
        for n, ligne in enumerate(csv.reader(io.StringIO(texte_csv, newline=""),
                                             delimiter=separateur)):
            if n >= LIGNES_MAX:
                raise ErreurSource(f"CSV de plus de {LIGNES_MAX} lignes : trop grand pour un jeu "
                                   "départemental, vérifier la ressource.")
            lignes.append(ligne)
    except csv.Error as exc:
        raise ErreurSource(f"CSV illisible : {exc}.") from exc
    return _tableau(lignes, reglages, attendues, motifs, _valeur_csv,
                    {"format": "csv", "encodage": encodage, "separateur": separateur})


def _valeur_xlsx(v):
    """Cellule de classeur : nombres gardés (un flottant entier devient int),
    dates en ISO, texte sans blancs ; vide → None."""
    if v is None:
        return None
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, float):
        return int(v) if v.is_integer() else v
    if isinstance(v, datetime):
        return v.date().isoformat() if v.time() == time(0) else v.isoformat(sep=" ")
    if isinstance(v, (date, time)):
        return v.isoformat()
    if isinstance(v, int):
        return v
    t = str(v).strip()
    return t or None


def _lire_xlsx(contenu: bytes, reglages: dict, attendues: frozenset, motifs: tuple) -> Table:
    import openpyxl     # import tardif : seul le XLSX en a besoin (présent dans le WinPython)

    choix = reglages.get("feuille")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            classeur = openpyxl.load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
        except Exception as exc:                      # noqa: BLE001
            raise ErreurSource(f"Classeur XLSX illisible ({type(exc).__name__}).") from exc
        try:
            feuilles = classeur.worksheets
            noms = [f.title for f in feuilles]
            if choix in (None, ""):
                feuille = feuilles[0]
            elif isinstance(choix, int) or str(choix).isdigit():
                if not 1 <= int(choix) <= len(feuilles):
                    raise ErreurSource(f"Feuille n° {choix} absente : le classeur en compte "
                                       f"{len(feuilles)} ({', '.join(noms)}).")
                feuille = feuilles[int(choix) - 1]
            elif choix in noms:
                feuille = classeur[choix]
            else:
                raise ErreurSource(f"Feuille « {choix} » absente du classeur (feuilles : "
                                   f"{', '.join(noms)}).")
            feuille.reset_dimensions()     # dimensions déclarées parfois fausses
            lignes = []
            for valeurs in feuille.iter_rows(values_only=True):
                if len(lignes) >= LIGNES_MAX:
                    raise ErreurSource(f"Feuille de plus de {LIGNES_MAX} lignes.")
                lignes.append(list(valeurs))
        finally:
            classeur.close()
    return _tableau(lignes, reglages, attendues, motifs, _valeur_xlsx,
                    {"format": "xlsx", "feuille": feuille.title})


# ── GeoJSON et JSON ───────────────────────────────────────────────────

def _wkid_crs(crs) -> int | None:
    """Code EPSG d'un membre « crs » GeoJSON (urn:ogc:def:crs:EPSG::2154)."""
    if not isinstance(crs, dict):
        return None
    nom = str((crs.get("properties") or {}).get("name") or "")
    if "CRS84" in nom.upper():
        return 4326
    m = re.search(r"(\d{4,6})\s*$", nom)
    return int(m.group(1)) if m else None


def forme_geojson(geometrie) -> dict | None:
    """Géométrie GeoJSON → forme ArcGIS ({x, y}, points, paths, rings), que
    lit arcgis.position_geometrie."""
    if not isinstance(geometrie, dict):
        return None
    genre, c = geometrie.get("type"), geometrie.get("coordinates")
    if genre == "GeometryCollection":
        sous = geometrie.get("geometries") or []
        return forme_geojson(sous[0]) if sous else None
    if not c:
        return None
    if genre == "Point":
        return {"x": c[0], "y": c[1]} if len(c) >= 2 else None
    if genre == "MultiPoint":
        return {"points": c}
    if genre == "LineString":
        return {"paths": [c]}
    if genre == "MultiLineString":
        return {"paths": c}
    if genre == "Polygon":
        return {"rings": c}
    if genre == "MultiPolygon":
        return {"rings": c[0]}
    return None


def _lire_json(contenu: bytes, reglages: dict) -> Table:
    try:
        donnees = json.loads(contenu.decode("utf-8-sig"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise ErreurSource(f"JSON illisible ({exc}).") from exc
    wkid = _wkid_crs(donnees.get("crs")) if isinstance(donnees, dict) else None
    if isinstance(donnees, dict) and donnees.get("type") == "FeatureCollection":
        objets, geo = donnees.get("features") or [], True
    elif isinstance(donnees, dict) and donnees.get("type") == "Feature":
        objets, geo = [donnees], True
    elif isinstance(donnees, list) and all(isinstance(o, dict) for o in donnees):
        geo = bool(donnees) and all(o.get("type") == "Feature" for o in donnees[:20])
        objets = donnees
    elif isinstance(donnees, dict):
        # JSON « tabulaire » : un objet dont une seule valeur est la liste des lignes.
        listes = [v for v in donnees.values()
                  if isinstance(v, list) and v and all(isinstance(o, dict) for o in v[:20])]
        if len(listes) != 1:
            raise ErreurSource("JSON sans liste d'objets à lire (ni GeoJSON ni tableau d'objets).")
        objets, geo = listes[0], False
    else:
        raise ErreurSource("JSON sans liste d'objets à lire (ni GeoJSON ni tableau d'objets).")
    if len(objets) > LIGNES_MAX:
        raise ErreurSource(f"Plus de {LIGNES_MAX} objets : trop pour un jeu départemental.")
    colonnes: dict[str, None] = {}
    lignes = []
    geometrie = reglages.get("geometrie")
    for objet in objets:
        if geo:
            enregistrement = dict(objet.get("properties") or {})
            brute = objet.get("geometry")
            forme, srid = forme_geojson(brute), wkid
        else:
            enregistrement = dict(objet)
            brute = enregistrement.get(geometrie) if geometrie else None
            if isinstance(brute, dict):
                forme, srid = forme_geojson(brute), wkid
            else:
                forme, srid = forme_texte(brute) if brute not in (None, "") else (None, None)
        colonnes.update(dict.fromkeys(enregistrement))
        presente = brute not in (None, "", {})
        position = _position(forme, srid, reglages) if presente else None
        lignes.append((enregistrement, position, presente))
    return Table(list(colonnes), lignes,
                 {"format": "geojson" if geo else "json",
                  **({"projection_declaree": wkid} if wkid else {})})


# ── GeoPackage (SQLite) ───────────────────────────────────────────────

@contextlib.contextmanager
def _base_sqlite(contenu: bytes):
    """Connexion à une base SQLite tenue en mémoire (deserialize, Python 3.11),
    à défaut copiée dans un fichier temporaire, effacé après."""
    chemin = None
    if contenu[18:20] == b"\x02\x02":
        # Base en mode WAL (en-tête, octets 18 et 19) : relue comme une base
        # ordinaire, que deserialize accepte.
        contenu = contenu[:18] + b"\x01\x01" + contenu[20:]
    connexion = sqlite3.connect(":memory:")
    try:
        if hasattr(connexion, "deserialize"):
            connexion.deserialize(contenu)
        else:                                          # pragma: no cover — Python < 3.11
            connexion.close()
            descripteur, chemin = tempfile.mkstemp(suffix=".gpkg")
            with os.fdopen(descripteur, "wb") as f:
                f.write(contenu)
            connexion = sqlite3.connect(
                f"file:{urllib.request.pathname2url(chemin)}?mode=ro", uri=True)
        # Base venue d'ailleurs : pas de fonction lancée depuis son schéma.
        connexion.execute("PRAGMA trusted_schema = OFF")
        yield connexion
    finally:
        connexion.close()
        if chemin:
            os.remove(chemin)


def _valeur_sql(v):
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, str):
        return v.strip() or None
    if isinstance(v, bytes):
        return None
    return v


def _lire_gpkg(contenu: bytes, reglages: dict) -> Table:
    try:
        with _base_sqlite(contenu) as base:
            tables = [r[0] for r in base.execute(
                "SELECT table_name FROM gpkg_contents WHERE data_type = 'features'")]
            if not tables:
                raise ErreurSource("GeoPackage sans table d'entités (gpkg_contents).")
            couche = reglages.get("couche") or tables[0]
            if couche not in tables:
                raise ErreurSource(f"Couche « {couche} » absente du GeoPackage (couches : "
                                   f"{', '.join(tables)}).")
            ligne = base.execute("SELECT column_name, srs_id FROM gpkg_geometry_columns "
                                 "WHERE table_name = ?", (couche,)).fetchone()
            colonne_geo, srs = (ligne[0], ligne[1]) if ligne else (None, None)
            epsg = {r[0]: (r[1], r[2]) for r in base.execute(
                "SELECT srs_id, organization, organization_coordsys_id "
                "FROM gpkg_spatial_ref_sys")}

            def code_epsg(srs_id):
                organisation, code = epsg.get(srs_id, ("", None))
                return code if str(organisation).upper() == "EPSG" else srs_id

            curseur = base.execute(f'SELECT * FROM "{couche.replace(chr(34), chr(34) * 2)}"')
            colonnes = [d[0] for d in curseur.description]
            rang_geo = colonnes.index(colonne_geo) if colonne_geo in colonnes else None
            lignes = []
            for valeurs in curseur:
                if len(lignes) >= LIGNES_MAX:
                    raise ErreurSource(f"Plus de {LIGNES_MAX} objets dans la couche {couche}.")
                enregistrement = {c: _valeur_sql(v) for j, (c, v)
                                  in enumerate(zip(colonnes, valeurs)) if j != rang_geo}
                blob = valeurs[rang_geo] if rang_geo is not None else None
                position, presente = None, bool(blob)
                if blob:
                    forme, srid = forme_gpkg(blob)
                    position = _position(forme, code_epsg(srid or srs), reglages)
                lignes.append((enregistrement, position, presente))
    except sqlite3.Error as exc:
        raise ErreurSource(f"GeoPackage illisible ({exc}).") from exc
    return Table([c for j, c in enumerate(colonnes) if j != rang_geo], lignes,
                 {"format": "gpkg", "couche": couche})


# ── Géométries WKB (GeoPackage, EWKB de PostGIS) et WKT ───────────────

def _lire_wkb(octets: bytes, pos: int = 0) -> tuple[int, object, int | None, int]:
    """Une géométrie WKB à partir de `pos` : (type, coordonnées, SRID, position
    suivante). Lit le WKB ISO (types 1001…, 2001…, 3001…) et l'EWKB de PostGIS
    (drapeaux Z, M et SRID)."""
    ordre = "<" if octets[pos] == 1 else ">"
    (code,) = struct.unpack_from(ordre + "I", octets, pos + 1)
    pos += 5
    srid, dimensions = None, 2
    if code & 0x20000000:
        (srid,) = struct.unpack_from(ordre + "I", octets, pos)
        pos += 4
    dimensions += bool(code & 0x80000000) + bool(code & 0x40000000)
    code &= 0x0FFFFFFF
    if code >= 1000:
        dimensions += {1: 1, 2: 1, 3: 2}.get(code // 1000, 0)
        code %= 1000

    def point(p):
        v = struct.unpack_from(ordre + "d" * dimensions, octets, p)
        return [v[0], v[1]], p + 8 * dimensions

    def suite(p):
        (n,) = struct.unpack_from(ordre + "I", octets, p)
        p += 4
        points = []
        for _ in range(n):
            pt, p = point(p)
            points.append(pt)
        return points, p

    if code == 1:
        coordonnees, pos = point(pos)
    elif code == 2:
        coordonnees, pos = suite(pos)
    elif code == 3:
        (n,) = struct.unpack_from(ordre + "I", octets, pos)
        pos += 4
        coordonnees = []
        for _ in range(n):
            anneau, pos = suite(pos)
            coordonnees.append(anneau)
    elif code in (4, 5, 6, 7):
        (n,) = struct.unpack_from(ordre + "I", octets, pos)
        pos += 4
        coordonnees = []
        for _ in range(n):
            sous_type, sous, _, pos = _lire_wkb(octets, pos)
            coordonnees.append((sous_type, sous))
    else:
        raise ValueError(f"type WKB {code} inconnu")
    return code, coordonnees, srid, pos


def _forme_de(code: int, coordonnees) -> dict | None:
    if code == 1:
        return {"x": coordonnees[0], "y": coordonnees[1]}
    if code == 2:
        return {"paths": [coordonnees]}
    if code == 3:
        return {"rings": coordonnees}
    if code == 4:
        return {"points": [c for _, c in coordonnees]}
    if code == 5:
        return {"paths": [c for _, c in coordonnees]}
    if code == 6:
        return {"rings": coordonnees[0][1]} if coordonnees else None
    if code == 7:
        return _forme_de(*coordonnees[0]) if coordonnees else None
    return None


def forme_wkb(octets: bytes) -> tuple[dict | None, int | None]:
    """WKB ou EWKB → (forme ArcGIS, SRID déclaré ou None)."""
    try:
        code, coordonnees, srid, _ = _lire_wkb(octets)
    except (struct.error, ValueError, IndexError, RecursionError):
        return None, None
    return _forme_de(code, coordonnees), srid


def forme_gpkg(blob: bytes) -> tuple[dict | None, int | None]:
    """Géométrie d'un GeoPackage : en-tête « GP » (drapeaux, srs_id, enveloppe),
    puis du WKB."""
    if not blob:
        return None, None
    if blob[:2] != b"GP" or len(blob) < 8:
        return forme_wkb(blob)
    drapeaux = blob[3]
    ordre = "<" if drapeaux & 1 else ">"
    if drapeaux & 0b10000:
        return None, None                              # géométrie vide
    enveloppe = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}.get((drapeaux >> 1) & 0b111)
    if enveloppe is None:
        return None, None
    (srid,) = struct.unpack(ordre + "i", blob[4:8])
    forme, srid_wkb = forme_wkb(blob[8 + enveloppe:])
    return forme, (srid if srid > 0 else srid_wkb)


def forme_wkt(valeur: str) -> tuple[dict | None, int | None]:
    """WKT ou EWKT (« SRID=2154;POINT(… …) ») → (forme ArcGIS, SRID ou None)."""
    m = _WKT.match(valeur)
    if not m:
        return None, None
    srid = int(m.group(1)) if m.group(1) else None
    genre = re.sub(r"(ZM|Z|M)$", "", m.group(2).upper())
    try:
        groupes = [[[float(x) for x in point.split()[:2]] for point in groupe.split(",")
                    if point.strip()] for groupe in re.findall(r"\(([^()]*)\)", m.group(3))]
    except ValueError:
        return None, srid
    groupes = [g for g in groupes if g]
    if not groupes:
        return None, srid
    if genre == "POINT":
        return {"x": groupes[0][0][0], "y": groupes[0][0][1]}, srid
    if genre == "MULTIPOINT":
        return {"points": [p for g in groupes for p in g]}, srid
    if genre in ("LINESTRING", "MULTILINESTRING"):
        return {"paths": groupes}, srid
    if genre in ("POLYGON", "MULTIPOLYGON"):
        return {"rings": groupes}, srid
    return None, srid


def forme_texte(valeur) -> tuple[dict | None, int | None]:
    """Géométrie écrite dans une cellule : WKB hexadécimal (« 0102000020… »,
    export PostGIS) ou WKT."""
    if isinstance(valeur, (bytes, bytearray)):
        return forme_wkb(bytes(valeur))
    t = texte(valeur)
    if _HEXA.match(t) and t[:2] in ("00", "01"):
        return forme_wkb(bytes.fromhex(t))
    return forme_wkt(t)


def _premier_point(forme: dict) -> tuple | None:
    if "x" in forme:
        return forme["x"], forme["y"]
    for cle in ("points", "paths", "rings"):
        valeur = forme.get(cle) or []
        while valeur and isinstance(valeur[0], list) and valeur[0] \
                and isinstance(valeur[0][0], list):
            valeur = valeur[0]
        if valeur and isinstance(valeur[0], (list, tuple)) and len(valeur[0]) >= 2:
            return valeur[0][0], valeur[0][1]
    return None


def _position(forme: dict | None, srid: int | None, reglages: dict) -> tuple[float, float] | None:
    """(latitude, longitude) d'une forme. Système : celui qu'impose la source
    (projection), sinon celui du fichier, sinon l'ordre de grandeur (au-delà
    de 180, des mètres : Lambert-93)."""
    if not forme:
        return None
    wkid = PROJECTIONS.get(reglages.get("projection") or "") or srid
    if not wkid:
        premier = _premier_point(forme)
        if premier is None:
            return None
        wkid = 2154 if abs(premier[0]) > 180 or abs(premier[1]) > 90 else 4326
    try:
        position = position_geometrie(forme, wkid)
    except (TypeError, ValueError, ZeroDivisionError, IndexError):
        return None
    if position is None or any(math.isnan(v) or math.isinf(v) for v in position):
        return None
    return position


# ══════════════════════════════════════════════════════════════════════
#  data.gouv.fr
# ══════════════════════════════════════════════════════════════════════

def choisir_ressource(jeu: dict, critere: dict | None, identifiant: str = "") -> dict:
    """La ressource la plus récente (last_modified) parmi celles du jeu qui
    satisfont tous les critères : titre, url (motifs, sans casse), format
    (égalité, sans casse), id. Sans critère : toutes sauf la documentation."""
    critere = critere or {}
    ressources = [r for r in jeu.get("resources") or [] if r.get("url")]

    def convient(r: dict) -> bool:
        if not critere and r.get("type") == "documentation":
            return False
        if critere.get("titre") and not re.search(critere["titre"], r.get("title") or "", re.I):
            return False
        if critere.get("url") and not re.search(critere["url"], r.get("url") or "", re.I):
            return False
        if critere.get("format") and (r.get("format") or "").lower() != critere["format"].lower():
            return False
        return not critere.get("id") or r.get("id") == critere["id"]

    retenues = [r for r in ressources if convient(r)]
    if not retenues:
        disponibles = " ; ".join(f"« {r.get('title')} » ({r.get('format')})" for r in ressources)
        raise ErreurSource(f"Jeu {identifiant or jeu.get('id')} de data.gouv.fr : aucune ressource "
                           f"ne satisfait {critere} (ressources : {disponibles or 'aucune'}).")
    # Dates ISO de data.gouv.fr, avec ou sans fraction de seconde : comparées
    # à la seconde. À égalité, la première du jeu.
    return max(retenues,
               key=lambda r: str(r.get("last_modified") or r.get("created_at") or "")[:19])


# ══════════════════════════════════════════════════════════════════════
#  Préparation des enregistrements
# ══════════════════════════════════════════════════════════════════════

def motifs_annuels(gabarits: dict[str, str]) -> dict[str, re.Pattern]:
    """{nom : « tmja_{annee} »} → {nom : motif qui reconnaît « tmja_2019 »} ;
    « {aa} », une année sur deux chiffres : « TMJA{aa} » reconnaît « TMJA25 »."""
    return {nom: re.compile("^" + re.escape(g).replace(re.escape("{annee}"), _ANNEE_DE_COLONNE)
                            .replace(re.escape("{aa}"), _ANNEE_COURTE_DE_COLONNE) + "$")
            for nom, g in gabarits.items()}


def deplier(colonnes: list[str], lignes: list, motifs: dict[str, re.Pattern]) -> tuple[list, list]:
    """Une colonne par année → une ligne par année. Les colonnes qui ne suivent
    aucun gabarit sont recopiées ; une année sans aucune valeur est sautée."""
    annuelles: dict[str, tuple[str, str]] = {}
    for c in colonnes:
        for nom, motif in motifs.items():
            m = motif.match(c)
            if m:
                annee = m.group(1)
                annuelles[c] = (nom, "20" + annee if len(annee) == 2 else annee)
                break
    if not annuelles:
        raise ErreurSource("Colonnes annuelles introuvables : aucune colonne du fichier ne suit "
                           f"les gabarits {sorted(p.pattern for p in motifs.values())}.")
    deja = sorted(set(motifs) & (set(colonnes) - set(annuelles)))
    if deja or ANNEE_COLONNE in colonnes:
        raise ErreurSource(f"Colonnes annuelles : nom(s) déjà pris dans le fichier : "
                           f"{', '.join(deja or [ANNEE_COLONNE])}.")
    communes = [c for c in colonnes if c not in annuelles]
    par_annee: dict[str, dict[str, str]] = defaultdict(dict)
    for c, (nom, annee) in annuelles.items():
        par_annee[annee][nom] = c
    depliees = []
    for enregistrement, position, presente in lignes:
        base = {c: enregistrement.get(c) for c in communes}
        for annee in sorted(par_annee):
            valeurs = {nom: enregistrement.get(c) for nom, c in par_annee[annee].items()}
            if all(v in (None, "") for v in valeurs.values()):
                continue
            depliees.append(({**base, **valeurs, ANNEE_COLONNE: int(annee)}, position, presente))
    return communes + list(motifs) + [ANNEE_COLONNE], depliees


def colonnes_de(cle: str) -> list[str]:
    """Colonnes lues par une clé de filtre : un nom de colonne, ou un gabarit
    (« {comptage1}|{comptage2} »)."""
    if "{" not in cle:
        return [cle]
    return [m.group(1).strip() for m in _COLONNES_GABARIT.finditer(cle)]


def axe_sans_departement(axe: str) -> str:
    """« 29_D0002 » → « D2 » : axe_lisible ne connaît que « 29D0002 »."""
    court = _PREFIXE_DEPARTEMENT.sub("", axe or "")
    return axe_lisible(court) if court != axe else axe


def ecarter_reportees(releves: list, compteurs: Counter) -> list:
    """Écarte les années dont le TMJA reprend exactement celui de l'année
    disponible précédente de la même station : une valeur reportée faute de
    comptage, pas une mesure. La première année de la série reste."""
    par_station = defaultdict(list)
    for r in releves:
        par_station[r.identifiant].append(r)
    gardes = []
    for rs in par_station.values():
        precedente = None                      # TMJA de la dernière année qui en a un
        for annee in sorted({r.annee for r in rs}):
            de_l_annee = [r for r in rs if r.annee == annee]
            valeurs = [r.valeurs.get("tmja") for r in de_l_annee if "tmja" in r.valeurs]
            for r in de_l_annee:
                v = r.valeurs.get("tmja")
                if v is not None and precedente is not None and v == precedente:
                    compteurs["reportee"] += 1
                    continue
                gardes.append(r)
            if valeurs:
                precedente = valeurs[-1]
    return gardes


# ══════════════════════════════════════════════════════════════════════
#  L'adaptateur
# ══════════════════════════════════════════════════════════════════════

def _verifier_fichier(spec, rang: int) -> dict:
    if not isinstance(spec, dict):
        raise ErreurSource(f"Fichier n° {rang} : un dict est attendu (datagouv, url…).")
    inconnues = sorted(set(spec) - set(CLES_FICHIER))
    if inconnues:
        raise ErreurSource(f"Fichier n° {rang} : clé(s) inconnue(s) {', '.join(inconnues)} ; "
                           f"permises : {', '.join(CLES_FICHIER)}.")
    if not spec.get("datagouv") and not spec.get("url"):
        raise ErreurSource(f"Fichier n° {rang} : « datagouv » (jeu de data.gouv.fr) ou « url » "
                           "(adresse directe) obligatoire.")
    if spec.get("url") and not str(spec["url"]).startswith(("https://", "http://")):
        raise ErreurSource(f"Fichier n° {rang} : adresse « {spec['url']} » invalide.")
    if spec.get("format") and spec["format"] not in FORMATS:
        raise ErreurSource(f"Fichier n° {rang} : format « {spec['format']} » inconnu ; "
                           f"permis : {', '.join(FORMATS)}.")
    if spec.get("projection") and spec["projection"] not in PROJECTIONS:
        raise ErreurSource(f"Fichier n° {rang} : projection « {spec['projection']} » inconnue ; "
                           f"permises : {', '.join(PROJECTIONS)}.")
    ressource = spec.get("ressource")
    if ressource is not None and (not isinstance(ressource, dict)
                                  or set(ressource) - set(CLES_RESSOURCE)):
        raise ErreurSource(f"Fichier n° {rang} : « ressource » s'écrit avec "
                           f"{', '.join(CLES_RESSOURCE)}.")
    if spec.get("annee") not in (None, "") and not annee_de(spec["annee"]):
        raise ErreurSource(f"Fichier n° {rang} : année « {spec['annee']} » illisible.")
    if spec.get("ligne_entete") not in (None, "") and not str(spec["ligne_entete"]).isdigit():
        raise ErreurSource(f"Fichier n° {rang} : ligne_entete est un rang à partir de 1.")
    motifs = [spec.get("membre")] + [(ressource or {}).get(c) for c in ("titre", "url")]
    for motif in motifs:
        try:
            re.compile(motif or "")
        except (re.error, TypeError) as exc:
            raise ErreurSource(f"Fichier n° {rang} : motif « {motif} » invalide ({exc}).") from exc
    return spec


@enregistrer
class Fichier(Adaptateur):
    """Jeu publié en fichiers (CSV, XLSX, GeoJSON, GeoPackage), sur data.gouv.fr
    ou sur le site du producteur."""

    code = "fichier"
    generique = True             # ne sert que par les sources paramétrées

    def __init__(self, **parametres):
        super().__init__(**parametres)
        fichiers = parametres.get("fichiers")
        if not isinstance(fichiers, list) or not fichiers:
            raise ErreurSource("Fichier : paramètre « fichiers » obligatoire (liste de dicts "
                               "« datagouv » ou « url »).")
        communs = {k: parametres[k] for k in REGLAGES_COMMUNS
                   if parametres.get(k) not in (None, "")}
        self.fichiers = [_verifier_fichier({**communs, **spec} if isinstance(spec, dict) else spec,
                                           rang) for rang, spec in enumerate(fichiers, 1)]
        self.source = parametres.get("source") or self.code
        self.correspondance = correspondance_des_parametres(parametres)
        self.geometrie = str(parametres.get("geometrie") or "").strip()
        self.annee_reference = str(parametres.get("annee_reference") or "").strip()
        gabarits = parametres.get("colonnes_annuelles") or {}
        if not isinstance(gabarits, dict) or any(
                not isinstance(g, str) or ("{annee}" not in g and "{aa}" not in g)
                for g in gabarits.values()):
            raise ErreurSource("Fichier : colonnes_annuelles s'écrit {nom : « tmja_{annee} »} "
                               "(ou « TMJA{aa} »).")
        self.colonnes_annuelles = dict(gabarits)
        self._motifs_annuels = motifs_annuels(self.colonnes_annuelles)
        filtre = parametres.get("filtre") or {}
        if not isinstance(filtre, dict):
            raise ErreurSource("Fichier : filtre s'écrit {colonne : motif}.")
        try:
            self.filtre = {str(c): re.compile(str(m)) for c, m in filtre.items()}
        except re.error as exc:
            raise ErreurSource(f"Fichier : motif de filtre invalide ({exc}).") from exc
        self._colonnes_filtre = [c for cle in self.filtre for c in colonnes_de(cle)]
        absentes = parametres.get("valeurs_absentes")
        absentes = [] if absentes is None else absentes
        if not isinstance(absentes, list):
            raise ErreurSource("Fichier : valeurs_absentes est une liste de valeurs.")
        self.valeurs_absentes = {texte(v) for v in absentes}
        reportees = parametres.get("valeurs_reportees")
        if reportees not in (None, "", False, "ecarter"):
            raise ErreurSource("Fichier : valeurs_reportees vaut « ecarter » ou rien.")
        self.valeurs_reportees = reportees == "ecarter"

    # ── Description ───────────────────────────────────────────────────

    def _url_affichee(self) -> str:
        spec = self.fichiers[0]
        if spec.get("datagouv"):
            return PAGE_DATAGOUV.format(jeu=spec["datagouv"])
        return spec["url"]

    def describe(self) -> Description:
        p = self.parametres
        formats = []
        for spec in self.fichiers:
            f = (spec.get("format") or (spec.get("ressource") or {}).get("format") or "").lower()
            if FORMATS.get(f) and FORMATS[f] not in formats:
                formats.append(FORMATS[f])
        hote = urllib.parse.urlparse(self._url_affichee()).hostname or ""
        return Description(
            code=self.code,
            nom=p.get("nom") or f"Fichiers de {hote}",
            fournisseur=p.get("fournisseur") or hote,
            nature="fichier",
            url=p.get("page") or self._url_affichee(),
            couverture=p.get("couverture", ""),
            frequence=p.get("frequence", "inconnue"),
            format=", ".join(formats) or "Fichier (CSV, XLSX, GeoJSON ou GeoPackage)",
            fiabilite=p.get("fiabilite", "B"),
            conditions=("Fichiers statiques, sans compte ni quota annoncé. Une collecte : la fiche "
                        "du jeu par l'API de data.gouv.fr, puis chaque fichier en entier ; une "
                        "seconde au moins entre deux requêtes au même hôte."),
        )

    def licence(self) -> Licence:
        return licence_depuis_texte(self.parametres.get("licence", ""))

    # ── Lecture d'un fichier ──────────────────────────────────────────

    def _ajoutees(self) -> set:
        """Colonnes que l'adaptateur ajoute : absentes du fichier lui-même."""
        return {ANNEE_FICHIER, ANNEE_COLONNE, ANNEE_REFERENCE} | set(self.colonnes_annuelles)

    def _attendues(self) -> frozenset:
        """Colonnes du fichier que la source lit : pour trouver l'en-tête."""
        attendues = set(self.correspondance.champs_utilises()) | set(self._colonnes_filtre)
        attendues |= {c for c in (self.geometrie, self.annee_reference) if c}
        return frozenset(attendues - self._ajoutees())

    def _reglages(self, rang: int, entree: dict | None = None) -> dict:
        """Réglages de lecture du fichier n° rang (à partir de 0) : ceux de la
        source ; la fiche archivée donne le format détecté à la collecte (si la
        source n'en impose pas) et l'année du fichier téléchargé."""
        spec = self.fichiers[rang] if rang < len(self.fichiers) else {}
        reglages = {k: spec[k] for k in REGLAGES_COMMUNS if spec.get(k) not in (None, "")}
        if entree and entree.get("format") and not spec.get("format"):
            reglages["format"] = _famille(entree["format"])
        annee = (entree or {}).get("annee") or spec.get("annee")
        reglages["annee"] = annee_de(annee) if annee not in (None, "") else ""
        if self.geometrie:
            reglages["geometrie"] = self.geometrie
        return reglages

    def _lire(self, contenu: bytes, reglages: dict, nom: str) -> tuple[Table, list, list]:
        """Un fichier → (Table, colonnes vues par la correspondance, lignes) :
        lecture, colonnes ajoutées (année de référence, colonnes annuelles
        dépliées, année du fichier), contrôle des colonnes de réglage."""
        try:
            table = lire_fichier(contenu, reglages, self._attendues(),
                                 tuple(self._motifs_annuels.values()))
        except ErreurSource as exc:
            raise ErreurSource(f"{self.source}, {nom} : {exc}", exc.reessayable) from exc
        colonnes, lignes = list(table.colonnes), table.lignes
        if self.valeurs_absentes:
            absentes = self.valeurs_absentes
            lignes = [({k: None if v is not None and texte(v) in absentes else v
                        for k, v in e.items()}, p, g) for e, p, g in lignes]
        reglage_absent = [c for c in self._colonnes_filtre + [self.geometrie, self.annee_reference]
                          if c and c not in colonnes and c not in self._ajoutees()]
        if reglage_absent:
            raise ErreurSource(f"{self.source}, {nom} : colonne(s) de réglage absente(s) du "
                               f"fichier : {', '.join(reglage_absent)}. Colonnes : "
                               f"{', '.join(colonnes)}.")
        if self.annee_reference:
            plafond = datetime.now().year
            annees = [int(a) for a in (annee_de(e.get(self.annee_reference)) for e, _, _ in lignes)
                      if a and int(a) <= plafond]
            reference = max(annees) if annees else None
            table.infos["annee_reference"] = reference
            lignes = [({**e, ANNEE_REFERENCE: reference}, p, g) for e, p, g in lignes]
            colonnes.append(ANNEE_REFERENCE)
        if self._motifs_annuels:
            try:
                colonnes, lignes = deplier(colonnes, lignes, self._motifs_annuels)
            except ErreurSource as exc:
                raise ErreurSource(f"{self.source}, {nom} : {exc}") from exc
        if reglages.get("annee"):
            annee = int(reglages["annee"])
            lignes = [({**e, ANNEE_FICHIER: annee}, p, g) for e, p, g in lignes]
            colonnes.append(ANNEE_FICHIER)
        return table, colonnes, lignes

    def _garde(self, enregistrement: dict) -> bool:
        return all(m.search(texte(Correspondance.valeur(enregistrement, cle)))
                   for cle, m in self.filtre.items())

    # ── Collecte ──────────────────────────────────────────────────────

    def _jeu_datagouv(self, identifiant: str) -> dict:
        url = API_DATAGOUV.format(jeu=urllib.parse.quote(str(identifiant), safe=""))
        try:
            reponse = obtenir(url)
        except ErreurSource as exc:
            if "HTTP 404" in str(exc):
                raise ErreurSource(f"Jeu « {identifiant} » introuvable sur data.gouv.fr "
                                   "(HTTP 404).", motif=exc.motif) from exc
            raise
        try:
            jeu = json.loads(reponse.contenu)
        except ValueError as exc:
            raise ErreurSource(f"Fiche du jeu {identifiant} sur data.gouv.fr illisible.") from exc
        if not isinstance(jeu, dict):
            raise ErreurSource(f"Fiche du jeu {identifiant} sur data.gouv.fr illisible.")
        return jeu

    def fetch(self, zone: Zone | None = None, depuis: str | None = None) -> Brut:
        fichiers: dict[str, bytes] = {}
        entrees, champs, jeux = [], [], {}
        for rang, spec in enumerate(self.fichiers):
            jeu = ressource = None
            if spec.get("datagouv"):
                if spec["datagouv"] not in jeux:
                    jeux[spec["datagouv"]] = self._jeu_datagouv(spec["datagouv"])
                jeu = jeux[spec["datagouv"]]
                if not spec.get("url"):
                    ressource = choisir_ressource(jeu, spec.get("ressource"), spec["datagouv"])
            url = spec.get("url") or ressource["url"]
            contenu = obtenir(url).contenu
            reglages = self._reglages(rang)
            nom = f"fichier_{rang + 1:02d}"
            table, colonnes, lignes = self._lire(contenu, reglages, nom)
            format_ = table.infos.get("format", "")
            nom += ".zip" if table.infos.get("membre") else f".{format_}"
            entree = {"nom": nom, "url": url, "format": format_,
                      "annee": int(reglages["annee"]) if reglages.get("annee") else None,
                      "octets": len(contenu), "lignes": len(table.lignes),
                      **{k: v for k, v in table.infos.items() if k != "format"},
                      "colonnes": table.colonnes}
            if jeu:
                entree["jeu"] = {"id": jeu.get("id"), "titre": jeu.get("title"),
                                 "licence": jeu.get("license"),
                                 "modifie_le": jeu.get("last_modified"), "page": jeu.get("page")}
            if ressource:
                entree["ressource"] = {"id": ressource.get("id"), "titre": ressource.get("title"),
                                       "format": ressource.get("format"),
                                       "modifiee_le": ressource.get("last_modified")}
            entrees.append(entree)
            champs.extend(c for c in colonnes if c not in champs)
            fichiers[nom] = contenu
        # Une colonne renommée par le producteur arrête la collecte ici, avec un
        # message qui la nomme, plutôt que de passer pour une absence de données.
        self.correspondance.verifier_champs(champs, self.source)
        recupere_le = maintenant()
        fiche = {"adaptateur": self.code, "source": self.source, "recupere_le": recupere_le,
                 "champs": champs, "fichiers": entrees}
        fichiers[FICHE] = json.dumps(fiche, ensure_ascii=False, indent=1).encode("utf-8")
        licences = [licence_datagouv(e["jeu"]["licence"] or "") for e in entrees if e.get("jeu")]
        return Brut(
            fichiers=fichiers, url=entrees[0]["url"], recupere_le=recupere_le,
            meta={"zone": [zone.sud, zone.ouest, zone.nord, zone.est] if zone else None,
                  "depuis": depuis, "urls": [e["url"] for e in entrees],
                  "licence_source": licences[0] if licences else ""},
        )

    # ── Normalisation ─────────────────────────────────────────────────

    def _controle_licence(self, entrees: list[dict]) -> list[str]:
        """La licence que data.gouv.fr affiche pour chaque jeu, comparée à
        celle du catalogue ; un fichier pris hors de data.gouv.fr n'en dit pas."""
        avertissements, vues = [], set()
        for e in entrees:
            if e.get("jeu"):
                texte_licence = licence_datagouv(e["jeu"].get("licence") or "")
                origine = f"data.gouv.fr (jeu {e['jeu'].get('id')})"
            else:
                texte_licence = ""
                origine = f"le site {urllib.parse.urlparse(e.get('url') or '').hostname or '?'}"
            if (texte_licence, origine) not in vues:
                vues.add((texte_licence, origine))
                avertissements += controle_licence(texte_licence, self.licence(), origine)
        return avertissements

    def normalize(self, brut: Brut) -> Lot:
        fiche = None
        if FICHE in brut.fichiers:
            try:
                fiche = json.loads(brut.fichiers[FICHE])
            except ValueError as exc:
                raise ErreurSource(f"{self.source} : {FICHE} illisible.") from exc
        entrees = (fiche or {}).get("fichiers") or [{"nom": n} for n in sorted(brut.fichiers)
                                                    if n != FICHE]
        if not entrees:
            raise ErreurSource(f"{self.source} : aucun fichier de données dans le brut.")
        lus = []
        for rang, entree in enumerate(entrees):
            nom = entree.get("nom")
            if nom not in brut.fichiers:
                raise ErreurSource(f"{self.source} : {nom}, cité par {FICHE}, manque au brut.")
            _, colonnes, lignes = self._lire(brut.fichiers[nom], self._reglages(rang, entree), nom)
            lus.append((nom, colonnes, lignes))
        self.correspondance.verifier_champs(set().union(*(set(c) for _, c, _ in lus)), self.source)

        avertissements = []
        utilises = set(self.correspondance.champs_utilises())
        compteurs = Counter()
        releves = []
        a_position = self.correspondance.a_position()
        for nom, colonnes, lignes in lus:
            absentes = sorted(utilises - set(colonnes))
            if absentes:
                avertissements.append(f"{nom} : colonne(s) absente(s) de ce fichier, lue(s) "
                                      f"vide(s) : {', '.join(absentes)}.")
            for enregistrement, position, presente in lignes:
                if not self._garde(enregistrement):
                    compteurs["filtre"] += 1
                    continue
                if a_position:
                    position = None
                elif position is None and presente:
                    compteurs["projection"] += 1
                releve = self.correspondance.lire(enregistrement, compteurs, position)
                if releve:
                    if self.correspondance.normaliser_axe:
                        releve.station["axe"] = axe_sans_departement(releve.station["axe"])
                    releves.append(releve)
        if self.valeurs_reportees:
            releves = ecarter_reportees(releves, compteurs)
        zone = Zone(*brut.meta["zone"]) if brut.meta.get("zone") else None
        lot = assembler(self.source, releves, compteurs, zone, brut.meta.get("depuis"))
        detail = ", ".join(f"{c} ~ {m.pattern}" for c, m in self.filtre.items())
        avertissements += [gabarit.format(n=compteurs[motif], detail=detail)
                           for motif, gabarit in _MOTIFS_FICHIER.items() if compteurs.get(motif)]
        if fiche:
            avertissements += self._controle_licence(entrees)
        lot.avertissements[:0] = avertissements
        return lot
