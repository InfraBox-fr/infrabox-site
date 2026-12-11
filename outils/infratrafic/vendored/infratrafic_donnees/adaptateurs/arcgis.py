"""
arcgis.py — adaptateur générique des couches ArcGIS REST (FeatureServer, MapServer).

Onze départements publient leurs comptages par un service ArcGIS, souvent
derrière un « Hub » (recensement, synthese_departements.md § 5). Comme pour
OpenDataSoft, un seul adaptateur, paramétré source par source par l'adresse de
la couche et la correspondance de ses champs (Correspondance d'opendatasoft.py).

Collecte, en ménageant le serveur :
1. la fiche de la couche (?f=json) : champs, plafond par requête
   (maxRecordCount), pagination possible ou non ; la correspondance est
   vérifiée avant tout téléchargement ;
2. le nombre d'objets retenus (returnCountOnly), pour savoir quand s'arrêter
   sans dépendre du drapeau exceededTransferLimit, que tous les serveurs ne
   posent pas ;
3. les objets, page par page (resultOffset), triés par identifiant d'objet
   pour que les pages ne se recouvrent pas. Le serveur reprojette en WGS84
   (outSR=4326) et filtre la zone (enveloppe, inSR=4326).

Pièges : une erreur ArcGIS arrive souvent avec le statut HTTP 200 et un corps
{"error": {...}} ; on la lit comme une erreur. La licence n'est pas dans la
couche (copyrightText n'est qu'une attribution) : elle vient du catalogue,
relevée sur la fiche data.gouv.fr ou Hub du jeu.

Paramètres : couche (URL de la couche, « …/FeatureServer/3 »), champs (la
position est facultative : par défaut, la géométrie de l'objet), filtre
(clause SQL « where », défaut « 1=1 »), licence, source, taille_page, et les
réglages de la correspondance et de describe(), comme pour OpenDataSoft.
"""

import json
from collections import Counter
from math import atan, degrees, exp, hypot, pi

from infratrafic_donnees import geo
from infratrafic_donnees.adaptateurs.opendatasoft import (
    annee_de, assembler, correspondance_des_parametres, maintenant,
)
from infratrafic_donnees.contrat import (
    Adaptateur, Brut, Description, ErreurSource, Licence, Zone, enregistrer, licence_depuis_texte,
)
from infratrafic_donnees.http import obtenir
from infratrafic_donnees.pivot import Lot

WGS84 = (4326,)
LAMBERT93 = (2154, 102110)          # 102110 : ancien code ESRI du Lambert-93
WEB_MERCATOR = (3857, 102100, 900913)
_RAYON_MERCATOR = 6378137.0


def lire_json_arcgis(contenu: bytes, quoi: str) -> dict:
    """Corps JSON d'une réponse ArcGIS ; une erreur annoncée dans le corps
    (souvent sous un statut HTTP 200) devient une ErreurSource."""
    try:
        donnees = json.loads(contenu)
    except ValueError as exc:
        raise ErreurSource(f"{quoi} : réponse illisible (JSON attendu).") from exc
    if isinstance(donnees, dict) and isinstance(donnees.get("error"), dict):
        e = donnees["error"]
        details = " ".join(str(d) for d in e.get("details") or [])
        message = f"{e.get('message', '')} {details}".strip()
        # ArcGIS répond « 500 » aussi bien pour un champ inconnu que pour une
        # panne : seuls l'indisponibilité et le délai dépassé valent une reprise.
        reessayable = e.get("code") in (503, 504) or "timeout" in message.lower()
        raise ErreurSource(f"{quoi} : erreur ArcGIS {e.get('code')} : {message}",
                           reessayable=reessayable)
    return donnees


def _point_vers_wgs84(x: float, y: float, wkid: int | None) -> tuple[float, float] | None:
    if wkid in WGS84:
        return y, x
    if wkid in LAMBERT93:
        return geo.lambert93_vers_wgs84(x, y)
    if wkid in WEB_MERCATOR:
        return (degrees(2 * atan(exp(y / _RAYON_MERCATOR)) - pi / 2),
                degrees(x / _RAYON_MERCATOR))
    return None


def _milieu_de_ligne(chemins: list) -> tuple[float, float] | None:
    """Point à mi-longueur d'une polyligne (chemins mis bout à bout)."""
    points = [p for chemin in chemins for p in chemin if len(p) >= 2]
    if not points:
        return None
    segments = list(zip(points, points[1:]))
    longueur = sum(hypot(b[0] - a[0], b[1] - a[1]) for a, b in segments)
    if longueur == 0:
        return points[0][0], points[0][1]
    reste = longueur / 2
    for a, b in segments:
        l_seg = hypot(b[0] - a[0], b[1] - a[1])
        if l_seg >= reste and l_seg > 0:
            t = reste / l_seg
            return a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])
        reste -= l_seg
    return points[-1][0], points[-1][1]


def position_geometrie(geometrie: dict | None, wkid: int | None) -> tuple[float, float] | None:
    """(latitude, longitude) représentative d'une géométrie ArcGIS JSON : le
    point, le premier d'un multipoint, le milieu d'une polyligne, la moyenne
    des sommets du premier anneau d'un polygone."""
    if not geometrie:
        return None
    if "x" in geometrie and "y" in geometrie:
        if geometrie["x"] is None or geometrie["y"] is None:
            return None
        xy = (geometrie["x"], geometrie["y"])
    elif geometrie.get("points"):
        xy = tuple(geometrie["points"][0][:2])
    elif geometrie.get("paths"):
        xy = _milieu_de_ligne(geometrie["paths"])
    elif geometrie.get("rings"):
        anneau = [p for p in geometrie["rings"][0] if len(p) >= 2]
        if len(anneau) > 1 and anneau[0][:2] == anneau[-1][:2]:
            anneau = anneau[:-1]            # anneau fermé : le premier sommet est répété
        xy = (sum(p[0] for p in anneau) / len(anneau),
              sum(p[1] for p in anneau) / len(anneau)) if anneau else None
    else:
        return None
    return _point_vers_wgs84(xy[0], xy[1], wkid) if xy else None


def clause_depuis_arcgis(champ_annee, type_champ: str | None, depuis: str | None) -> str:
    """Clause SQL de l'année de départ, selon le type ArcGIS du champ année.
    Un champ texte n'est pas filtré côté serveur (formats trop variés) : la
    normalisation filtre de toute façon."""
    annee = annee_de(depuis) if depuis else ""
    if not annee or not isinstance(champ_annee, str) or "{" in champ_annee:
        return ""
    if type_champ in ("esriFieldTypeInteger", "esriFieldTypeSmallInteger", "esriFieldTypeDouble",
                      "esriFieldTypeSingle", "esriFieldTypeBigInteger"):
        return f"{champ_annee} >= {annee}"
    if type_champ in ("esriFieldTypeDate", "esriFieldTypeDateOnly"):
        return f"{champ_annee} >= DATE '{annee}-01-01'"
    return ""


@enregistrer
class ArcGIS(Adaptateur):
    """Couche d'un service ArcGIS REST, lue par /query en JSON."""

    code = "arcgis"
    generique = True             # ne sert que par les sources paramétrées
    TAILLE_PAGE = 1000
    PAGES_MAX = 200

    def __init__(self, **parametres):
        super().__init__(**parametres)
        self.couche = str(parametres.get("couche") or "").strip().rstrip("/")
        if not self.couche.startswith(("http://", "https://")):
            raise ErreurSource("ArcGIS : paramètre « couche » obligatoire "
                               "(adresse de la couche, « …/FeatureServer/3 »).")
        self.filtre = str(parametres.get("filtre") or "").strip() or "1=1"
        self.taille_page = int(parametres.get("taille_page") or self.TAILLE_PAGE)
        self.source = parametres.get("source") or self.code
        self.correspondance = correspondance_des_parametres(parametres)

    def describe(self) -> Description:
        p = self.parametres
        return Description(
            code=self.code,
            nom=p.get("nom") or f"Couche ArcGIS {self.couche}",
            fournisseur=p.get("fournisseur") or self.couche.split("/")[2],
            nature="portail",
            url=p.get("page") or self.couche,
            couverture=p.get("couverture", ""),
            frequence=p.get("frequence", "inconnue"),
            format="JSON (ArcGIS REST, /query)",
            fiabilite=p.get("fiabilite", "B"),
            conditions=("Service ouvert, sans compte. Une collecte : la fiche de la couche, le "
                        "nombre d'objets, puis des pages d'au plus maxRecordCount objets, une "
                        "seconde au moins entre deux requêtes."),
        )

    def licence(self) -> Licence:
        return licence_depuis_texte(self.parametres.get("licence", ""))

    def _requete(self, params: dict, quoi: str) -> tuple[bytes, dict]:
        reponse = obtenir(f"{self.couche}/query", params={**params, "f": "json"})
        return reponse.contenu, lire_json_arcgis(reponse.contenu, quoi)

    def fetch(self, zone: Zone | None = None, depuis: str | None = None) -> Brut:
        reponse = obtenir(self.couche, params={"f": "json"})
        fiche = lire_json_arcgis(reponse.contenu, f"Couche {self.couche}")
        types = {c.get("name"): c.get("type") for c in fiche.get("fields") or []}
        self.correspondance.verifier_champs(types, self.couche)
        annee = self.correspondance.champs["annee"]
        clauses = [self.filtre, clause_depuis_arcgis(
            annee, types.get(annee) if isinstance(annee, str) else None, depuis)]
        where = " AND ".join(f"({c})" for c in clauses if c)
        criteres = {"where": where}
        if zone is not None:
            criteres.update({
                "geometry": f"{zone.ouest},{zone.sud},{zone.est},{zone.nord}",
                "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                "spatialRel": "esriSpatialRelIntersects",
            })
        contenu, compte = self._requete({**criteres, "returnCountOnly": "true"},
                                        f"Compte de {self.couche}")
        attendus = int(compte.get("count") or 0)
        fichiers = {"couche.json": reponse.contenu, "compte.json": contenu}

        champ_oid = fiche.get("objectIdField") or "objectid"
        capacites = fiche.get("advancedQueryCapabilities") or {}
        pagination = bool(capacites.get("supportsPagination", fiche.get("supportsPagination")))
        taille = min(self.taille_page, int(fiche.get("maxRecordCount") or self.taille_page))
        lus, page = 0, 0
        while lus < attendus or page == 0:
            if page >= self.PAGES_MAX:
                raise ErreurSource(f"{self.couche} : plus de {self.PAGES_MAX} pages ; "
                                   f"restreindre la zone ou le filtre.")
            params = {**criteres, "outFields": "*", "returnGeometry": "true", "outSR": 4326,
                      "orderByFields": champ_oid}
            if pagination:
                params.update({"resultOffset": lus, "resultRecordCount": taille})
            contenu, donnees = self._requete(params, f"Page {page} de {self.couche}")
            fichiers[f"page_{page:03d}.json"] = contenu
            objets = len(donnees.get("features") or [])
            lus += objets
            page += 1
            if not pagination or objets == 0:
                break
        return Brut(
            fichiers=fichiers, url=f"{self.couche}/query", recupere_le=maintenant(),
            meta={
                "couche": self.couche, "where": where, "attendus": attendus, "lus": lus,
                "zone": [zone.sud, zone.ouest, zone.nord, zone.est] if zone else None,
                "depuis": depuis, "attribution": fiche.get("copyrightText") or "",
            },
        )

    def normalize(self, brut: Brut) -> Lot:
        avertissements = []
        if "couche.json" in brut.fichiers:
            fiche = lire_json_arcgis(brut.fichiers["couche.json"], f"Couche {self.couche}")
            self.correspondance.verifier_champs(
                [c.get("name") for c in fiche.get("fields") or []], self.couche)
        if not self.parametres.get("licence"):
            avertissements.append("Licence non précisée au catalogue : la couche ArcGIS n'en "
                                  "donne pas ; la relever sur la fiche du jeu.")
        attendus, lus = brut.meta.get("attendus"), brut.meta.get("lus")
        if attendus is not None and lus is not None and lus < attendus:
            avertissements.append(f"Collecte incomplète : {lus} objets lus sur {attendus} "
                                  f"annoncés (serveur sans pagination ?).")
        compteurs = Counter()
        releves = []
        pages = sorted(n for n in brut.fichiers if n.startswith("page_") and n.endswith(".json"))
        if not pages:
            raise ErreurSource(f"{self.couche} : aucune page d'objets dans le brut.")
        champs_vus = set()
        for nom in pages:
            donnees = lire_json_arcgis(brut.fichiers[nom], nom)
            reference = donnees.get("spatialReference") or {}
            wkid = reference.get("latestWkid") or reference.get("wkid")
            for objet in donnees.get("features") or []:
                attributs = objet.get("attributes") or {}
                champs_vus.update(attributs)
                position = None
                if not self.correspondance.a_position():
                    position = position_geometrie(objet.get("geometry"), wkid)
                    if position is None and objet.get("geometry"):
                        compteurs["projection"] += 1
                releve = self.correspondance.lire(attributs, compteurs, position)
                if releve:
                    releves.append(releve)
        if "couche.json" not in brut.fichiers and champs_vus:
            self.correspondance.verifier_champs(champs_vus, self.couche)
        zone = Zone(*brut.meta["zone"]) if brut.meta.get("zone") else None
        lot = assembler(self.source, releves, compteurs, zone, brut.meta.get("depuis"))
        lot.avertissements[:0] = avertissements
        return lot
