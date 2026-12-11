"""
wfs.py — adaptateur générique des couches WFS 2.0 (GeoServer, MapServer).

Des comptages ne sont publiés que par un service WFS : ceux de la Marne sur
DataGrandEst (GeoServer), et les deux compilations régionales servies par
Géo-IDE, la plateforme cartographique des services de l'État (MapServer) :
la démarche CoMPTAGE de la DREAL Grand Est et les trafics moyens journaliers
de la DRIEAT Île-de-France. Comme pour OpenDataSoft et ArcGIS, un seul
adaptateur, paramétré source par source : l'adresse du service, la couche et
la correspondance de ses champs (Correspondance d'opendatasoft.py).

Collecte, en ménageant le serveur :
1. la description de la couche (DescribeFeatureType) : ses champs ; la
   correspondance, le filtre et le tri sont vérifiés avant tout
   téléchargement ;
2. le nombre d'objets retenus (resultType=hits), pour savoir quand
   s'arrêter : un serveur peut rendre moins d'objets par page que demandé ;
3. les objets, page par page (count, startIndex), triés si la source nomme
   un champ de tri. Le filtre de la source et la zone partent au serveur en
   filtre FES 2.0 ; les coordonnées sont demandées en Lambert-93.

Plusieurs couches : une compilation qui publie chaque millésime dans sa
propre couche (la DREAL Nouvelle-Aquitaine : 2024 d'un côté, 2019 à 2023 de
l'autre) se lit en une source. Chaque couche est décrite, comptée et lue à son
tour ; les objets de même identifiant, d'une couche à l'autre, forment une
seule station. Les fichiers bruts de la première couche gardent leurs noms ;
ceux des suivantes portent le préfixe « couche2_ », « couche3_ »…

Formats : GML 3.2, que tout serveur WFS 2.0 doit savoir rendre (Géo-IDE ne
rend que du GML), ou GeoJSON quand le serveur le propose (GeoServer).
Position : le point, le premier d'un multipoint, le milieu d'une ligne (une
section de comptage), le centre d'un polygone, comme pour ArcGIS.

Pièges :
- une erreur WFS arrive souvent sous un statut HTTP 200, en
  ows:ExceptionReport : on la lit comme une erreur ;
- un serveur qui ignore startIndex rend toujours la même page : la collecte
  s'arrête sur une page déjà lue plutôt que de compter deux fois les objets ;
- en GML, l'ordre des axes dépend de la façon de nommer la projection
  (« urn:ogc:def:crs:EPSG::4326 » : latitude d'abord ; « EPSG:4326 » :
  longitude d'abord) ; d'où le Lambert-93 par défaut, sans ambiguïté ;
- un MapServer ne cherche les objets d'une requête filtrée que dans l'emprise
  de sa carte, qui peut être trop petite : sans filtre, la couche est entière,
  avec un filtre, une partie seulement (SIGENA oublie ainsi le sud de la
  Nouvelle-Aquitaine). Un rectangle explicite dans le filtre fait foi : d'où
  le paramètre emprise ;
- un document XML qui déclare une DTD est refusé (expansion d'entités) ;
- la licence n'est pas dans le service : elle vient du catalogue, relevée
  sur la fiche du jeu.

Paramètres : service (adresse du service, sans requête ; « ?map=… » de
MapServer y reste), couche (typeNames), autres_couches (liste de couches du
même service, lues avec le même filtre, le même tri et la même
correspondance ; un champ absent d'une couche y est vide), format (« gml »,
défaut, ou « geojson »), projection (« EPSG:2154 », défaut, « EPSG:4326 » ou
« EPSG:3857 »), filtre ({champ : valeur} ; une liste : l'une des valeurs ;
une valeur avec « * » : un motif, « 67* » ; les critères se cumulent),
emprise ([sud, ouest, nord, est], en degrés WGS84 : rectangle joint au filtre
quand la collecte n'a pas de zone), tri (champ de tri, pour une pagination
stable), taille_page, colonnes_annuelles
(comme l'adaptateur fichier : {nom : « TMJA{aa} »}, une colonne par année,
dépliée en une ligne par année ; « {aa} » : année sur deux chiffres),
valeurs_reportees (« ecarter » : un TMJA identique à celui de l'année
précédente de la station est une valeur reconduite, pas un comptage ; comme
l'adaptateur fichier), licence, source, et les réglages de la correspondance
et de describe(), comme pour OpenDataSoft.
"""

import hashlib
import json
import math
import re
import urllib.parse
import xml.etree.ElementTree as ET
from collections import Counter
from xml.sax.saxutils import escape

from infratrafic_donnees.adaptateurs.arcgis import position_geometrie
from infratrafic_donnees.adaptateurs.fichier import (
    _MOTIFS_FICHIER, ANNEE_COLONNE, deplier, ecarter_reportees, forme_geojson, motifs_annuels,
)
from infratrafic_donnees.adaptateurs.opendatasoft import (
    assembler, correspondance_des_parametres, maintenant,
)
from infratrafic_donnees.contrat import (
    Adaptateur, Brut, Description, ErreurSource, Licence, Zone, enregistrer, licence_depuis_texte,
)
from infratrafic_donnees.http import obtenir
from infratrafic_donnees.pivot import Lot

VERSION = "2.0.0"
# format → (outputFormat demandé, libellé). Le GML 3.2 est le format par défaut
# d'un service WFS 2.0 : on ne le demande pas, un serveur peut le nommer autrement.
FORMATS = {"gml": ("", "GML 3.2"), "geojson": ("application/json", "GeoJSON")}
PROJECTIONS = {"EPSG:2154": 2154, "EPSG:4326": 4326, "EPSG:3857": 3857}

FICHIER_DESCRIPTION = "description.xsd"
FICHIER_COMPTE = "compte.xml"


def prefixe_couche(rang: int) -> str:
    """Préfixe des fichiers bruts d'une couche : aucun pour la première, « couche2_ »,
    « couche3_ »… pour les suivantes (paramètre autres_couches)."""
    return f"couche{rang + 1}_" if rang else ""


_FES = "http://www.opengis.net/fes/2.0"
_GML32 = "http://www.opengis.net/gml/3.2"
_ESPACES_GML = ("http://www.opengis.net/gml", _GML32)
_PONCTUELLES = {"Point", "MultiPoint"}
_LINEAIRES = {"LineString", "MultiLineString", "Curve", "MultiCurve", "CompositeCurve",
              "OrientableCurve"}
_SURFACIQUES = {"Polygon", "MultiPolygon", "Surface", "MultiSurface", "CompositeSurface",
                "PolyhedralSurface"}
_GEOMETRIES = _PONCTUELLES | _LINEAIRES | _SURFACIQUES | {"MultiGeometry", "LinearRing"}
_TYPE_GEOMETRIE = re.compile(
    r"(?:^|:)(?:Multi)?(?:Point|LineString|Curve|Polygon|Surface|Geometry)\w*PropertyType$")
_CHAMP_URL = re.compile(r"[?&](?:service|request|typenames?|version)=", re.I)


# ── XML ───────────────────────────────────────────────────────────────

def _local(balise) -> str:
    return balise.rsplit("}", 1)[-1] if isinstance(balise, str) else ""


def _espace(balise) -> str:
    return balise[1:].split("}", 1)[0] if isinstance(balise, str) and balise[:1] == "{" else ""


def lire_xml(contenu: bytes, quoi: str) -> ET.Element:
    """Document XML d'un service WFS. Un ows:ExceptionReport (souvent sous un
    statut HTTP 200) devient une ErreurSource ; une DTD est refusée."""
    if b"<!DOCTYPE" in contenu or b"<!ENTITY" in contenu:
        raise ErreurSource(f"{quoi} : document XML refusé (il déclare une DTD).")
    try:
        racine = ET.fromstring(contenu)
    except ET.ParseError as exc:
        raise ErreurSource(f"{quoi} : réponse illisible (XML attendu : {exc}).") from exc
    if _local(racine.tag) in ("ExceptionReport", "ServiceExceptionReport"):
        textes = [" ".join("".join(e.itertext()).split()) for e in racine.iter()
                  if _local(e.tag) in ("ExceptionText", "ServiceException")]
        codes = [e.get("exceptionCode") or e.get("code") or "" for e in racine.iter()
                 if _local(e.tag) in ("Exception", "ServiceException")]
        code = " ".join(c for c in codes if c)
        raise ErreurSource(f"{quoi} : erreur WFS{' ' + code if code else ''} : "
                           f"{' ; '.join(t for t in textes if t) or 'sans détail'}")
    return racine


def champs_de_la_description(contenu: bytes) -> dict[str, str]:
    """Champs d'une couche, tirés de sa description (schéma XSD rendu par
    DescribeFeatureType) : {nom : type}, géométrie comprise."""
    racine = lire_xml(contenu, "Description de la couche")
    champs: dict[str, str] = {}
    for type_complexe in racine.iter():
        if _local(type_complexe.tag) != "complexType":
            continue
        for element in type_complexe.iter():
            if _local(element.tag) == "element" and element.get("name"):
                champs.setdefault(element.get("name"), element.get("type") or "")
    if not champs:
        raise ErreurSource("Description de la couche : aucun champ (couche inconnue du service ?).")
    return champs


def champ_geometrie(champs: dict[str, str]) -> str | None:
    """Nom du champ géométrique d'une couche décrite, s'il y en a un."""
    return next((nom for nom, genre in champs.items() if _TYPE_GEOMETRIE.search(genre)), None)


def nombre_annonce(contenu: bytes) -> int | None:
    """Nombre d'objets annoncé par une réponse resultType=hits (None :
    « unknown », ou attribut absent)."""
    racine = lire_xml(contenu, "Compte des objets")
    for attribut in ("numberMatched", "numberOfFeatures"):
        valeur = (racine.get(attribut) or "").strip()
        if valeur.isdigit():
            return int(valeur)
    return None


# ── Projections et géométries ─────────────────────────────────────────

def projection_de(nom: str | None) -> tuple[int | None, bool]:
    """(code EPSG, latitude d'abord ?) d'un nom de projection GML ou GeoJSON.

    EPSG:4326 nommé à la manière récente de l'OGC (« urn:ogc:def:crs:EPSG::4326 »,
    « http://www.opengis.net/def/crs/EPSG/0/4326 ») donne la latitude d'abord ;
    « EPSG:4326 » et « …/epsg.xml#4326 », la longitude d'abord. Le Lambert-93 et
    le Web Mercator donnent toujours x (est) puis y (nord)."""
    t = (nom or "").strip()
    if "CRS84" in t.upper():
        return 4326, False
    m = re.search(r"(\d{4,6})\s*$", t)
    if not m:
        return None, False
    code = int(m.group(1))
    bas = t.lower()
    return code, code == 4326 and (bas.startswith("urn:") or "/def/crs/" in bas)


def _points(texte: str | None, dimension: int) -> list[tuple[float, float]]:
    try:
        valeurs = [float(v) for v in (texte or "").split()]
    except ValueError:
        return []
    return [(valeurs[i], valeurs[i + 1]) for i in range(0, len(valeurs) - dimension + 1, dimension)]


def _points_gml2(element: ET.Element) -> list[tuple[float, float]]:
    """gml:coordinates (GML 2) : « x,y x,y », séparateurs réglables."""
    cs, ts, decimale = element.get("cs") or ",", element.get("ts") or " ", element.get("decimal") or "."
    points = []
    for groupe in (element.text or "").strip().split(ts if ts.strip() else None):
        morceaux = groupe.replace(decimale, ".").split(cs) if decimale != "." else groupe.split(cs)
        try:
            points.append((float(morceaux[0]), float(morceaux[1])))
        except (ValueError, IndexError):
            return []
    return points


def _dimension(element: ET.Element, geometrie: ET.Element) -> int:
    try:
        return max(2, int(element.get("srsDimension") or geometrie.get("srsDimension") or 2))
    except ValueError:
        return 2


def forme_gml(geometrie: ET.Element, projection_defaut: str) -> tuple[dict | None, int | None]:
    """Géométrie GML → (forme ArcGIS que lit arcgis.position_geometrie, code
    EPSG). Les axes sont remis dans l'ordre x (longitude, est) puis y."""
    code, latitude_d_abord = projection_de(geometrie.get("srsName") or projection_defaut)
    chemins = []
    for element in geometrie.iter():
        positions = [e for e in element if _local(e.tag) == "pos"]
        if positions:
            chemins.append([p for e in positions for p in _points(e.text, _dimension(e, geometrie))])
        for enfant in element:
            if _local(enfant.tag) == "posList":
                chemins.append(_points(enfant.text, _dimension(enfant, geometrie)))
            elif _local(enfant.tag) == "coordinates":
                chemins.append(_points_gml2(enfant))
    chemins = [c for c in chemins if c]
    if not chemins:
        return None, code
    if latitude_d_abord:
        chemins = [[(b, a) for a, b in chemin] for chemin in chemins]
    genre = _local(geometrie.tag)
    if genre in _PONCTUELLES:
        x, y = chemins[0][0]
        return {"x": x, "y": y}, code
    if genre in _SURFACIQUES:
        return {"rings": [chemins[0]]}, code
    return {"paths": chemins}, code


def position_de_forme(forme: dict | None, code: int | None) -> tuple[float, float] | None:
    """(latitude, longitude) d'une forme, ou None si la projection n'est pas lue."""
    if not forme:
        return None
    try:
        position = position_geometrie(forme, code)
    except (TypeError, ValueError, ZeroDivisionError, IndexError):
        return None
    if position is None or any(math.isnan(v) or math.isinf(v) for v in position):
        return None
    return position


# ── Lecture des pages ─────────────────────────────────────────────────

def _objet_gml(entite: ET.Element, projection: str) -> tuple[dict, dict | None, int | None]:
    proprietes: dict = {}
    forme, code = None, None
    for enfant in entite:
        if _espace(enfant.tag) in _ESPACES_GML:          # gml:boundedBy, gml:name…
            continue
        geometrie = next((g for g in enfant if _espace(g.tag) in _ESPACES_GML
                          and _local(g.tag) in _GEOMETRIES), None)
        if geometrie is not None:
            if forme is None:
                forme, code = forme_gml(geometrie, projection)
            continue
        valeur = "".join(enfant.itertext()).strip()        # une date GML : son timePosition
        proprietes[_local(enfant.tag)] = valeur if valeur != "" else None
    return proprietes, forme, code


def objets_gml(contenu: bytes, quoi: str, projection: str) -> list[tuple[dict, dict | None, int | None]]:
    """Objets d'une page GML : (propriétés, forme, code EPSG)."""
    racine = lire_xml(contenu, quoi)
    if _local(racine.tag) != "FeatureCollection":
        raise ErreurSource(f"{quoi} : collection d'objets attendue, reçu « {_local(racine.tag)} ».")
    objets = []
    for membre in racine:
        nom = _local(membre.tag)
        if nom in ("member", "featureMember"):
            entites = list(membre)[:1]
        elif nom == "featureMembers":
            entites = list(membre)
        else:
            continue
        objets.extend(_objet_gml(e, projection) for e in entites)
    return objets


def objets_geojson(contenu: bytes, quoi: str, projection: str) -> list[tuple[dict, dict | None, int | None]]:
    """Objets d'une page GeoJSON : (propriétés, forme, code EPSG). GeoJSON
    donne toujours x puis y."""
    if contenu.lstrip()[:1] == b"<":
        lire_xml(contenu, quoi)                              # une erreur WFS, le plus souvent
        raise ErreurSource(f"{quoi} : GeoJSON attendu, le service a répondu en XML.")
    try:
        donnees = json.loads(contenu.decode("utf-8-sig"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise ErreurSource(f"{quoi} : réponse illisible (GeoJSON attendu : {exc}).") from exc
    if not isinstance(donnees, dict) or donnees.get("type") != "FeatureCollection":
        raise ErreurSource(f"{quoi} : collection GeoJSON attendue.")
    nom = ((donnees.get("crs") or {}).get("properties") or {}).get("name") or projection
    code, _ = projection_de(nom)
    return [(dict(f.get("properties") or {}), forme_geojson(f.get("geometry")), code)
            for f in donnees.get("features") or [] if isinstance(f, dict)]


def _empreinte(objet: tuple) -> str:
    return hashlib.sha1(json.dumps(objet[:2], sort_keys=True, default=str).encode()).hexdigest()


# ── Filtre FES 2.0 ────────────────────────────────────────────────────

def _comparaison(champ: str, valeur) -> str:
    reference = f"<fes:ValueReference>{escape(str(champ))}</fes:ValueReference>"
    v = str(valeur)
    if "*" in v:
        motif = v.replace("!", "!!").replace("#", "!#")
        return (f'<fes:PropertyIsLike wildCard="*" singleChar="#" escapeChar="!">{reference}'
                f"<fes:Literal>{escape(motif)}</fes:Literal></fes:PropertyIsLike>")
    return (f"<fes:PropertyIsEqualTo>{reference}<fes:Literal>{escape(v)}</fes:Literal>"
            f"</fes:PropertyIsEqualTo>")


def filtre_fes(criteres: dict, zone: Zone | None = None, geometrie: str | None = None) -> str:
    """Filtre FES 2.0 : critères de la source (cumulés) et zone (BBOX en
    WGS84, latitude d'abord, comme le veut « urn:ogc:def:crs:EPSG::4326 »).
    Chaîne vide s'il n'y a rien à filtrer."""
    conditions = []
    for champ, attendu in criteres.items():
        valeurs = list(attendu) if isinstance(attendu, (list, tuple)) else [attendu]
        termes = [_comparaison(champ, v) for v in valeurs]
        conditions.append(termes[0] if len(termes) == 1 else f"<fes:Or>{''.join(termes)}</fes:Or>")
    if zone is not None:
        reference = (f"<fes:ValueReference>{escape(geometrie)}</fes:ValueReference>"
                     if geometrie else "")
        conditions.append(
            f'<fes:BBOX>{reference}<gml:Envelope srsName="urn:ogc:def:crs:EPSG::4326">'
            f"<gml:lowerCorner>{zone.sud:.6f} {zone.ouest:.6f}</gml:lowerCorner>"
            f"<gml:upperCorner>{zone.nord:.6f} {zone.est:.6f}</gml:upperCorner>"
            f"</gml:Envelope></fes:BBOX>")
    if not conditions:
        return ""
    corps = conditions[0] if len(conditions) == 1 else f"<fes:And>{''.join(conditions)}</fes:And>"
    return f'<fes:Filter xmlns:fes="{_FES}" xmlns:gml="{_GML32}">{corps}</fes:Filter>'


# ── Adaptateur ────────────────────────────────────────────────────────

@enregistrer
class WFS(Adaptateur):
    """Couche d'un service WFS 2.0, lue en GML 3.2 ou en GeoJSON."""

    code = "wfs"
    generique = True             # ne sert que par les sources paramétrées
    TAILLE_PAGE = 1000
    PAGES_MAX = 200

    def __init__(self, **parametres):
        super().__init__(**parametres)
        self.service = str(parametres.get("service") or "").strip()
        if not self.service.startswith(("http://", "https://")):
            raise ErreurSource("WFS : paramètre « service » obligatoire (adresse du service).")
        if _CHAMP_URL.search(self.service):
            raise ErreurSource("WFS : l'adresse du service s'écrit sans requête (ni service=, ni "
                               "request=, ni typeNames=, ni version=) ; « map= » de MapServer "
                               "y reste.")
        self.couche = str(parametres.get("couche") or "").strip()
        if not self.couche:
            raise ErreurSource("WFS : paramètre « couche » obligatoire (nom de la couche, "
                               "typeNames).")
        autres = parametres.get("autres_couches") or []
        if not isinstance(autres, (list, tuple)) or any(
                not isinstance(c, str) or not c.strip() for c in autres):
            raise ErreurSource("WFS : autres_couches s'écrit comme une liste de noms de couches.")
        self.couches = [self.couche] + [c.strip() for c in autres]
        if len(set(self.couches)) < len(self.couches):
            raise ErreurSource("WFS : une couche est nommée deux fois (couche, autres_couches).")
        self.format = str(parametres.get("format") or "gml").strip().lower()
        if self.format not in FORMATS:
            raise ErreurSource(f"WFS : format « {self.format} » inconnu ; formats lus : "
                               f"{', '.join(FORMATS)}.")
        self.projection = str(parametres.get("projection") or "EPSG:2154").strip().upper()
        if self.projection not in PROJECTIONS:
            raise ErreurSource(f"WFS : projection « {self.projection} » non lue ; projections "
                               f"lues : {', '.join(PROJECTIONS)}.")
        filtre = parametres.get("filtre") or {}
        if not isinstance(filtre, dict) or any(
                not isinstance(c, str) or not c
                or not (isinstance(v, (str, int)) and str(v) != ""
                        or isinstance(v, (list, tuple)) and v
                        and all(isinstance(x, (str, int)) and str(x) != "" for x in v))
                for c, v in filtre.items()):
            raise ErreurSource("WFS : filtre s'écrit {champ : valeur}, la valeur étant un texte, "
                               "un nombre ou une liste de valeurs.")
        self.filtre = dict(filtre)
        self.emprise = None
        if parametres.get("emprise") is not None:
            try:
                sud, ouest, nord, est = (float(v) for v in parametres["emprise"])
            except (TypeError, ValueError):
                sud = None
            if sud is None or not (-90 <= sud < nord <= 90 and -180 <= ouest < est <= 180):
                raise ErreurSource("WFS : emprise s'écrit [sud, ouest, nord, est], en degrés "
                                   "(WGS84).")
            self.emprise = Zone(sud, ouest, nord, est)
        self.tri = str(parametres.get("tri") or "").strip()
        self.taille_page = int(parametres.get("taille_page") or self.TAILLE_PAGE)
        if self.taille_page <= 0:
            raise ErreurSource("WFS : taille_page est un entier positif.")
        gabarits = parametres.get("colonnes_annuelles") or {}
        if not isinstance(gabarits, dict) or any(
                not isinstance(g, str) or ("{annee}" not in g and "{aa}" not in g)
                for g in gabarits.values()):
            raise ErreurSource("WFS : colonnes_annuelles s'écrit {nom : « TMJA{aa} »} "
                               "(ou « tmja_{annee} »).")
        self.colonnes_annuelles = dict(gabarits)
        self._motifs_annuels = motifs_annuels(self.colonnes_annuelles)
        reportees = parametres.get("valeurs_reportees")
        if reportees not in (None, "", False, "ecarter"):
            raise ErreurSource("WFS : valeurs_reportees vaut « ecarter » ou rien.")
        self.valeurs_reportees = reportees == "ecarter"
        self.source = parametres.get("source") or self.code
        self.correspondance = correspondance_des_parametres(parametres)

    # ── Description ───────────────────────────────────────────────────

    def describe(self) -> Description:
        p = self.parametres
        return Description(
            code=self.code,
            nom=p.get("nom") or f"Couche WFS {self.couche}",
            fournisseur=p.get("fournisseur") or urllib.parse.urlparse(self.service).hostname or "",
            nature="portail",
            url=p.get("page") or self.service,
            couverture=p.get("couverture", ""),
            frequence=p.get("frequence", "inconnue"),
            format=f"{FORMATS[self.format][1]} (WFS {VERSION})",
            fiabilite=p.get("fiabilite", "B"),
            conditions=("Service WFS ouvert, sans compte. Une collecte : la description de la "
                        "couche, le nombre d'objets retenus, puis des pages d'au plus "
                        f"{self.taille_page} objets, une seconde au moins entre deux requêtes."),
        )

    def licence(self) -> Licence:
        return licence_depuis_texte(self.parametres.get("licence", ""))

    # ── Champs ────────────────────────────────────────────────────────

    def champs_disponibles(self, champs) -> set:
        """Champs que la correspondance peut lire : ceux de la couche, plus,
        si la source déplie des colonnes annuelles, les colonnes dépliées et
        « annee_colonne »."""
        disponibles = set(champs)
        if self._motifs_annuels:
            disponibles |= set(self.colonnes_annuelles) | {ANNEE_COLONNE}
        return disponibles

    def verifier_champs(self, champs) -> None:
        """Lève ErreurSource si la correspondance, le filtre, le tri ou les
        colonnes annuelles nomment un champ que la couche n'a pas."""
        self.verifier_couches({self.couche: champs})

    def verifier_couches(self, champs_par_couche: dict) -> None:
        """Comme verifier_champs, pour une ou plusieurs couches ({couche : champs}).
        La correspondance lit l'union de leurs champs : un champ absent d'une
        couche y donne une valeur vide (le PR d'un millésime qui ne le publie
        pas). Filtre, tri et colonnes annuelles valent pour chaque couche : ils
        partent au serveur avec chacune."""
        tous = set().union(*(set(c) for c in champs_par_couche.values()))
        self.correspondance.verifier_champs(self.champs_disponibles(tous),
                                            " + ".join(champs_par_couche))
        for couche, champs in champs_par_couche.items():
            champs = set(champs)
            reglages = [c for c in list(self.filtre) + ([self.tri] if self.tri else [])
                        if c not in champs]
            if reglages:
                raise ErreurSource(f"{couche} : champ(s) de filtre ou de tri absent(s) de la "
                                   f"couche : {', '.join(reglages)}. Champs : "
                                   f"{', '.join(sorted(champs))}.")
            if self._motifs_annuels and not any(m.match(c) for m in self._motifs_annuels.values()
                                                for c in champs):
                raise ErreurSource(f"{couche} : aucune colonne annuelle ne suit les gabarits "
                                   f"{sorted(self.colonnes_annuelles.values())}.")

    # ── Collecte ──────────────────────────────────────────────────────

    def _requete(self, params: dict) -> bytes:
        return obtenir(self.service, params={"service": "WFS", "version": VERSION,
                                             **params}).contenu

    def _objets(self, contenu: bytes, nom: str, couche: str | None = None) -> list:
        lire = objets_geojson if nom.endswith(".json") else objets_gml
        return lire(contenu, f"{couche or self.couche}, {nom}", self.projection)

    def fetch(self, zone: Zone | None = None, depuis: str | None = None) -> Brut:
        descriptions = {couche: self._requete({"request": "DescribeFeatureType",
                                               "typeNames": couche})
                        for couche in self.couches}
        champs = {couche: champs_de_la_description(d) for couche, d in descriptions.items()}
        self.verifier_couches(champs)
        fichiers, lectures = {}, []
        for rang, couche in enumerate(self.couches):
            prefixe = prefixe_couche(rang)
            filtre = filtre_fes(self.filtre, zone or self.emprise,
                                champ_geometrie(champs[couche]))
            criteres = {"typeNames": couche, **({"FILTER": filtre} if filtre else {})}
            compte = self._requete({"request": "GetFeature", "resultType": "hits", **criteres})
            attendus = nombre_annonce(compte)
            fichiers[prefixe + FICHIER_DESCRIPTION] = descriptions[couche]
            fichiers[prefixe + FICHIER_COMPTE] = compte
            lus = self._lire_pages(couche, criteres, attendus, prefixe, fichiers)
            lectures.append({"couche": couche, "filtre": filtre, "attendus": attendus,
                             "lus": lus})
        meta = {
            "service": self.service, "couche": self.couche, "filtre": lectures[0]["filtre"],
            "attendus": (None if any(l["attendus"] is None for l in lectures)
                         else sum(l["attendus"] for l in lectures)),
            "lus": sum(l["lus"] for l in lectures),
            "zone": [zone.sud, zone.ouest, zone.nord, zone.est] if zone else None,
            "depuis": depuis,
        }
        if len(lectures) > 1:
            meta["couches"] = lectures
        return Brut(fichiers=fichiers, url=self.service, recupere_le=maintenant(), meta=meta)

    def _lire_pages(self, couche: str, criteres: dict, attendus: int | None, prefixe: str,
                    fichiers: dict) -> int:
        """Pages d'objets d'une couche, rangées dans fichiers ; rend le nombre
        d'objets lus."""
        sortie = FORMATS[self.format][0]
        extension = "json" if self.format == "geojson" else "gml"
        lus, page, vues = 0, 0, set()
        while True:
            if page >= self.PAGES_MAX:
                raise ErreurSource(f"{couche} : plus de {self.PAGES_MAX} pages ; "
                                   "restreindre la zone ou le filtre.")
            params = {"request": "GetFeature", **criteres, "count": self.taille_page,
                      "startIndex": lus, "srsName": self.projection}
            if sortie:
                params["outputFormat"] = sortie
            if self.tri:
                params["sortBy"] = self.tri
            nom = f"{prefixe}page_{page:03d}.{extension}"
            contenu = self._requete(params)
            objets = self._objets(contenu, nom, couche)
            empreintes = {_empreinte(o) for o in objets}
            if objets and empreintes <= vues:
                raise ErreurSource(f"{couche} : la page {page} ne rend que des objets déjà "
                                   "lus ; le service ignore la pagination (startIndex).")
            vues |= empreintes
            fichiers[nom] = contenu
            lus += len(objets)
            page += 1
            # Avec un nombre annoncé, on va jusqu'à lui : un serveur peut rendre
            # moins d'objets par page que demandé sans que la couche soit épuisée.
            if not objets or (attendus is not None and lus >= attendus) \
                    or (attendus is None and len(objets) < self.taille_page):
                return lus

    # ── Normalisation ─────────────────────────────────────────────────

    def normalize(self, brut: Brut) -> Lot:
        avertissements = []
        if not self.parametres.get("licence"):
            avertissements.append("Licence non précisée au catalogue : le service WFS n'en donne "
                                  "pas ; la relever sur la fiche du jeu.")
        lectures = brut.meta.get("couches") or [
            {"couche": self.couche, "attendus": brut.meta.get("attendus"),
             "lus": brut.meta.get("lus")}]
        for lecture in lectures:
            attendus, lus = lecture.get("attendus"), lecture.get("lus")
            if attendus is not None and lus is not None and lus < attendus:
                quelle = f" ({lecture['couche']})" if len(lectures) > 1 else ""
                avertissements.append(f"Collecte incomplète{quelle} : {lus} objets lus sur "
                                      f"{attendus} annoncés.")
        compteurs = Counter()
        par_couche = {}
        for rang, couche in enumerate(self.couches):
            prefixe = prefixe_couche(rang)
            pages = sorted(n for n in brut.fichiers if n.startswith(prefixe + "page_"))
            if not pages:
                raise ErreurSource(f"{couche} : aucune page d'objets dans le brut.")
            lignes, vus = [], {}
            for nom in pages:
                for proprietes, forme, code in self._objets(brut.fichiers[nom], nom, couche):
                    vus.update(dict.fromkeys(proprietes))
                    position = None
                    if not self.correspondance.a_position() and forme:
                        position = position_de_forme(forme, code)
                        if position is None:
                            compteurs["projection"] += 1
                    lignes.append((proprietes, position, forme is not None))
            # Champs de la couche : sa description, à défaut ceux des objets lus.
            description = brut.fichiers.get(prefixe + FICHIER_DESCRIPTION)
            champs = (champs_de_la_description(description) if description is not None
                      else dict.fromkeys(vus))
            par_couche[couche] = (champs, lignes)
        connus = {couche: champs for couche, (champs, _) in par_couche.items() if champs}
        if connus:
            self.verifier_couches(connus)
        releves = []
        for champs, lignes in par_couche.values():
            if self._motifs_annuels:
                _, lignes = deplier(list(champs), lignes, self._motifs_annuels)
            for proprietes, position, _ in lignes:
                releve = self.correspondance.lire(proprietes, compteurs, position)
                if releve:
                    releves.append(releve)
        if self.valeurs_reportees:
            releves = ecarter_reportees(releves, compteurs)
            if compteurs.get("reportee"):
                avertissements.append(_MOTIFS_FICHIER["reportee"].format(n=compteurs["reportee"]))
        zone = Zone(*brut.meta["zone"]) if brut.meta.get("zone") else None
        lot = assembler(self.source, releves, compteurs, zone, brut.meta.get("depuis"))
        lot.avertissements[:0] = avertissements
        return lot
