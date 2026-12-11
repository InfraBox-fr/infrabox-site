"""
avatar.py — connecteur AVATAR (Cerema), la base nationale des comptages.

AVATAR (« Analyse et Visualisation Automatique de données de TrAfic Routier »)
rassemble, nettoie et complète les comptages de gestionnaires de toute sorte :
directions interdépartementales des routes, métropoles, villes, un
département… Un point de comptage y vaut un sens de circulation. C'est la
seule base nationale ouverte avec un historique horaire (cahier des charges,
§ 4.3) : la source à brancher en premier.

Deux sortes de brut, que normalize() sait lire toutes deux :

- la liste des points (fetch) : UNE requête à /operators, qui rend chaque
  gestionnaire avec ses points. Le CSV /countpoints/download, plus léger, ne
  dit ni le gestionnaire ni le sens ; le JSON complet pèse 15 Ko par point
  (géométries). Le masque de champs X-Fields, prévu par l'API, ramène la
  réponse à 6,6 Mo pour 9 787 points ;
- les mesures agrégées (fetch_mesures), en CSV (/aggregated_measures/download) :
  par heure pour les profils, par année pour les TMJA. Le JSON plafonne à
  10 000 enregistrements, le CSV à un million de lignes.

Constats sur l'API, relevés le 10 décembre 2026 (détail et pièges :
documentation/04_donnees/avatar.md) :

- sans compte, 5 requêtes par minute : http.QUOTAS espace déjà de 12,5 s les
  requêtes à cet hôte, et ce module ne passe que par http.obtenir ;
- mesures horaires : 100 points et 367 jours au plus par requête (HTTP 422
  au-delà). Les identifiants se passent à plusieurs, séparés par des
  virgules : on les regroupe pour ménager le quota ;
- horodates en UTC par défaut ; avec time_zone=Europe/Paris, elles arrivent
  avec leur décalage (+01:00 ou +02:00). On le demande, et l'on convertit
  quand même tout instant reçu en heure légale de Paris : un profil décalé
  d'une heure placerait mal les pointes ;
- la borne de fin est incluse ; une mesure est datée du début de sa période ;
- les trous sont comblés par un modèle : la part « reconstituée » est donnée
  pour chaque valeur. Les heures reconstituées à plus de 50 % sont écartées
  des profils ; celle des TMJA est gardée en extra, et signalée au-delà ;
- un point « masqué » (suppressed) ne rend aucune mesure : il est écarté.
"""

import csv
import io
import json
import logging
import re
import unicodedata
from collections import Counter, defaultdict
from dataclasses import replace
from datetime import date, datetime, time, timedelta, timezone
from math import ceil
from typing import Callable, NamedTuple

from infratrafic_donnees import http
from infratrafic_donnees.agregation import HEURES_MIN_PAR_JOUR, profils_depuis_horaires
from infratrafic_donnees.contrat import (
    LICENCES, Adaptateur, Brut, Description, ErreurSource, Licence, Zone, enregistrer,
)
from infratrafic_donnees.pivot import Lot, Mesure, Station

journal = logging.getLogger(__name__)

HOTE = "avatar.cerema.fr"
API = f"https://{HOTE}/api"
URL_POINTS = f"{API}/operators"
URL_MESURES = f"{API}/aggregated_measures/download"
FUSEAU = "Europe/Paris"

MAX_POINTS_HEURE = 100       # au-delà : HTTP 422 « limited to 100 count points »
JOURS_PAR_REQUETE = 366      # au-delà de 367 jours : HTTP 422 ; on garde une marge
MAX_POINTS_ANNEE = 500       # URL de 32 768 caractères au plus ; la doc conseille ≤ 1 000
LIGNES_MAX_CSV = 1_000_000   # plafond par défaut du CSV : il tronque sans erreur
SEUIL_RECONSTITUE = 50.0     # % de valeurs reconstituées au-delà duquel on écarte ou signale
DELAI_LISTE_S = 180.0        # la liste met une vingtaine de secondes à venir (le CSV, 40 s)
DELAI_MESURES_S = 120.0

PERIODES_MESURES = {"heure": "hour", "annee": "year"}

# Champs utiles d'un point. Tout le reste (géométries de la section et du
# tronçon, sources de mesure…) fait 95 % du poids de la réponse.
CHAMPS_POINT = (
    "id", "count_point_name", "station_name", "operator_id", "punctual_position",
    "op_road_name", "op_direction", "op_destination", "op_landmark", "op_landmark_offset",
    "activity_start", "activity_end", "suppressed", "last_date_quality_data", "lane_number",
    "meas_roadlink_way",
    "meas_roadlink{department_d,department_g,INSEECOM_D,INSEECOM_G,NUMERO,CL_ADMIN,"
    "GESTION,NATURE,IMPORTANCE,NB_VOIES}",
)
MASQUE_POINTS = "{id,name,longname,count_points{" + ",".join(CHAMPS_POINT) + "}}"


# ── Heure légale de Paris ─────────────────────────────────────────────

try:
    from zoneinfo import ZoneInfo
    _PARIS = ZoneInfo(FUSEAU)
except (ImportError, KeyError, OSError, ValueError):    # Windows sans le paquet tzdata
    _PARIS = None


def _dernier_dimanche(annee: int, mois: int) -> date:
    """Dernier dimanche de mars ou d'octobre (mois de 31 jours)."""
    jour = date(annee, mois, 31)
    return jour - timedelta(days=(jour.weekday() + 1) % 7)


def decalage_paris(instant_utc: datetime) -> timedelta:
    """Avance de l'heure légale de Paris sur UTC, calculée sans base de fuseaux :
    heure d'été (UTC+2) du dernier dimanche de mars, 1 h UTC, au dernier
    dimanche d'octobre, 1 h UTC (directive 2000/84/CE ; règle commune depuis
    1996), UTC+1 le reste de l'année. Repli quand zoneinfo n'a pas de base
    (Windows sans tzdata) ; les tests le comparent à zoneinfo de 2016 à 2030."""
    if instant_utc.tzinfo is not None:
        instant_utc = instant_utc.astimezone(timezone.utc).replace(tzinfo=None)
    debut = datetime.combine(_dernier_dimanche(instant_utc.year, 3), time(1))
    fin = datetime.combine(_dernier_dimanche(instant_utc.year, 10), time(1))
    return timedelta(hours=2 if debut <= instant_utc < fin else 1)


def vers_heure_de_paris(instant: datetime) -> datetime:
    """Instant daté (avec fuseau) → heure légale de Paris, sans fuseau."""
    utc = instant.astimezone(timezone.utc)
    if _PARIS is not None:
        return utc.astimezone(_PARIS).replace(tzinfo=None)
    return utc.replace(tzinfo=None) + decalage_paris(utc)


def lire_horodate(texte: str, fuseau_defaut: str = "UTC") -> datetime:
    """Horodate AVATAR (ISO 8601) → heure légale de Paris, sans fuseau.

    AVATAR date ses mesures avec leur décalage (« 2026-03-29T03:00:00+02:00 ») :
    on s'y fie. Une horodate sans décalage est lue dans `fuseau_defaut`,
    celui qu'on a demandé à l'API (UTC si rien n'a été demandé, d'après sa
    spécification) ; seuls UTC et Europe/Paris sont prévus."""
    try:
        instant = datetime.fromisoformat(texte.strip().replace("Z", "+00:00"))
    except ValueError as exc:
        raise ErreurSource(f"Horodate AVATAR illisible : « {texte} »") from exc
    if instant.tzinfo is None:
        if fuseau_defaut == FUSEAU:
            return instant
        instant = instant.replace(tzinfo=timezone.utc)
    return vers_heure_de_paris(instant)


# ── Petits outils de lecture ──────────────────────────────────────────

_POINT_WKT = re.compile(r"POINT\s*\(\s*([-+0-9.eE]+)\s+([-+0-9.eE]+)\s*\)", re.IGNORECASE)
_AXE = re.compile(r"([ADNM])\s*0*(\d+[A-Z]?)", re.IGNORECASE)
_SENS = re.compile(r"\s*sens\s*([12])\s*", re.IGNORECASE)
_UNITE = re.compile(r"\[[^\]]*\]")


def _position(wkt) -> tuple[float, float] | None:
    """« POINT (lon lat) » (WKT, WGS84, longitude d'abord) → (latitude, longitude)."""
    m = _POINT_WKT.fullmatch(str(wkt or "").strip())
    if not m:
        return None
    longitude, latitude = float(m.group(1)), float(m.group(2))
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        return None
    return latitude, longitude


def _axe(nom_route, numero_bdtopo) -> str:
    """« N0012 » → « N12 » : les DIR complètent les numéros sur quatre chiffres,
    pas la BD TOPO ; la forme courte rapproche les sources. Un nom de rue reste
    tel quel ; à défaut de nom, le numéro du tronçon de la BD TOPO."""
    nom = str(nom_route or "").strip()
    m = _AXE.fullmatch(nom)
    if m:
        return f"{m.group(1).upper()}{m.group(2).upper()}"
    return nom or str(numero_bdtopo or "").strip()


def _pr(repere, decalage) -> str:
    """Point de repère « 75+100 » ; décalage en mètres sur trois chiffres (« 58+050 »)."""
    repere = str(repere or "").strip()
    if not repere:
        return ""
    if decalage in (None, ""):
        return repere
    try:
        return f"{repere}+{int(decalage):03d}"
    except (TypeError, ValueError):
        return f"{repere}+{decalage}"


def _sens(direction) -> str:
    """« Sens 1 » / « Sens 2 » du gestionnaire → « 1 » / « 2 » ; vide sinon
    (les villes ne le donnent pas : seul le libellé « Vers … » le dit)."""
    m = _SENS.fullmatch(str(direction or ""))
    return m.group(1) if m else ""


def _sans_accents(texte: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", texte)
                   if not unicodedata.combining(c)).lower()


def type_reseau_du_gestionnaire(nom: str, nom_long: str = "") -> str:
    """Type de réseau (clé de pivot.TYPES_RESEAU) déduit du gestionnaire : AVATAR
    ne donne pas la domanialité de la route, et la classe administrative de la
    BD TOPO manque pour plus de la moitié des points.

    DIR → « national » (l'OFROU aussi : il gère les routes nationales suisses) ;
    société d'autoroute → « autoroute_concedee » (aucune dans AVATAR à ce
    jour) ; département → « departemental » ; métropole, ville, communauté →
    « communal » (la voirie métropolitaine y est rangée, routes départementales
    transférées comprises)."""
    t = _sans_accents(f"{nom} {nom_long}")
    if (re.match(r"\s*dir\b", t) or "direction interdepartementale des routes" in t
            or "ofrou" in t or "office federal des routes" in t):
        return "national"
    if re.search(r"\bautoroutes?\b", t):
        return "autoroute_concedee"
    if (re.match(r"\s*cd\s*\d", t)
            or re.search(r"\b(conseil (departemental|general)|departement)\b", t)
            or "collectivite europeenne d'alsace" in t):
        return "departemental"
    if (re.search(r"metropole|\b(ville de|communaute|agglomeration|commune|mairie)\b", t)
            or t.strip() == "paris"):
        return "communal"
    return "inconnu"


def _nombre(texte) -> float | None:
    t = str(texte if texte is not None else "").strip().replace(",", ".")
    if not t:
        return None
    try:
        valeur = float(t)
    except ValueError:
        return None
    return valeur if valeur == valeur else None          # NaN → None


def _entier(texte) -> int | None:
    valeur = _nombre(texte)
    return int(valeur) if valeur is not None else None


def _sans_vides(d: dict) -> dict:
    return {k: v for k, v in d.items() if v not in (None, "")}


def _liste(elements, maximum: int = 20) -> str:
    """Liste courte pour un avertissement : la version en garde 1 000 caractères."""
    elements = list(elements)
    texte = ", ".join(elements[:maximum])
    return texte + (f"… ({len(elements)} en tout)" if len(elements) > maximum else "")


def _maintenant() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _identifiants(identifiants) -> list[str]:
    """Identifiants AVATAR (clés primaires entières), sans doublon, dans l'ordre."""
    ids = []
    for i in identifiants:
        t = str(i).strip()
        if not (t.isascii() and t.isdigit()):
            raise ValueError(f"Identifiant de point AVATAR invalide : « {i} » (entier attendu).")
        ids.append(str(int(t)))
    ids = list(dict.fromkeys(ids))
    if not ids:
        raise ValueError("Aucun identifiant de point AVATAR.")
    return ids


def _en_date(valeur) -> date:
    if isinstance(valeur, datetime):
        return valeur.date()
    if isinstance(valeur, date):
        return valeur
    return date.fromisoformat(str(valeur))


def _lire_csv(contenu: bytes, nom: str) -> list[dict[str, str]]:
    """CSV d'AVATAR (séparateur « ; », colonnes suffixées de leur unité :
    flow[veh/h], flow[veh/day]…) → lignes ; les clés perdent leur unité."""
    texte = contenu.decode("utf-8-sig", errors="replace")
    if not texte.strip():
        return []
    if texte.lstrip()[:1] in ("<", "{", "["):
        raise ErreurSource(f"AVATAR a renvoyé autre chose qu'un CSV pour {nom} : "
                           f"« {texte.strip()[:120]} »", reessayable=True)
    lecteur = csv.reader(io.StringIO(texte), delimiter=";")
    entete = [_UNITE.sub("", c).strip() for c in next(lecteur)]
    manquantes = {"count_point_id", "measure_datetime", "flow"} - set(entete)
    if manquantes:
        raise ErreurSource(f"{nom} : colonnes absentes ({', '.join(sorted(manquantes))}) ; "
                           "le format des CSV d'AVATAR a-t-il changé ?", reessayable=False)
    return [dict(zip(entete, ligne)) for ligne in lecteur if ligne]


# ── Relevés horaires ──────────────────────────────────────────────────

class Releve(NamedTuple):
    """Une heure de mesure d'un point, datée en heure légale de Paris."""
    instant: datetime                   # début de l'heure
    vehicules: float | None
    pl: float | None
    part_reconstituee: float | None     # % des valeurs de l'heure comblées par le modèle d'AVATAR
    part_reconstituee_pl: float | None


def releves_horaires(brut: Brut) -> dict[str, list[Releve]]:
    """Relevés d'un brut de mesures horaires, par point, en heure légale de
    Paris, quel que soit le fuseau dans lequel AVATAR les a datés."""
    fuseau = brut.meta.get("fuseau", "UTC")
    par_point: dict[str, list[Releve]] = defaultdict(list)
    for nom in sorted(brut.fichiers):
        if not nom.endswith(".csv"):
            continue
        for ligne in _lire_csv(brut.fichiers[nom], nom):
            if not ligne.get("measure_datetime"):
                continue
            par_point[ligne["count_point_id"].strip()].append(Releve(
                instant=lire_horodate(ligne["measure_datetime"], fuseau),
                vehicules=_nombre(ligne.get("flow")),
                pl=_nombre(ligne.get("flow_trucks")),
                part_reconstituee=_nombre(ligne.get("perc_flow_predicted")),
                part_reconstituee_pl=_nombre(ligne.get("perc_flow_trucks_predicted")),
            ))
    return dict(par_point)


# ── Adaptateur ────────────────────────────────────────────────────────

@enregistrer
class AdaptateurAvatar(Adaptateur):
    """Paramètres facultatifs :
    - garder_masques (False) : garder les points masqués par AVATAR, qui ne
      rendent pourtant aucune mesure à un client sans compte ;
    - seuil_reconstitue (50) : part de valeurs reconstituées (%) au-delà de
      laquelle une heure est écartée des profils et un TMJA signalé ;
      100 garde tout."""

    code = "avatar"

    def describe(self) -> Description:
        return Description(
            code=self.code,
            nom="AVATAR — Analyse et Visualisation Automatique de données de TrAfic Routier",
            fournisseur="Cerema",
            nature="api",
            url=API,
            couverture=("France : DIR, métropoles et villes, un département (16 gestionnaires "
                        "avec des points sur 22 déclarés, environ 9 800 points au 10/12/2026, "
                        "dont 40 en Suisse) ; un point par sens"),
            frequence="continue (mesures horaires) ; agrégats annuels une fois l'année close",
            format="JSON (points), CSV (mesures)",
            fiabilite="A",
            conditions=("Sans compte : 5 requêtes par minute (une toutes les 12,5 s, imposé par "
                        "le client HTTP) ; un compte Orion lève la limite. Mesures horaires : "
                        "100 points et 367 jours au plus par requête. Les trous sont comblés par "
                        "un modèle : part reconstituée donnée par valeur. User-Agent explicite."),
        )

    def licence(self) -> Licence:
        """Licence non précisée sur data.gouv.fr (« notspecified ») : question
        ouverte du cahier des charges (§ 10.3), à trancher avec le Cerema. Tous
        les droits restent « inconnu », jamais lus comme « oui » ; la note de
        calcul cite la source."""
        return replace(LICENCES["non-precisee"], mention="Données AVATAR — Cerema")

    # ── Collecte ──

    def fetch(self, zone: Zone | None = None, depuis: str | None = None) -> Brut:
        """Liste des points de comptage : une requête, quelle que soit la zone.

        L'API ne filtre pas par position (sa documentation le dit) : le brut
        garde la liste entière telle que reçue, la zone voyage dans meta et
        normalize() ne retient que les points qu'elle contient. `depuis`
        (AAAA-MM-JJ) écarte de même les points sans mesure depuis cette date.
        La liste bouge peu : une collecte par mois suffit (6,6 Mo, une vingtaine
        de secondes)."""
        if depuis:
            depuis = _en_date(depuis).isoformat()
        reponse = http.obtenir(URL_POINTS, {"include_count_points": "true", "limit": 0},
                               entetes={"X-Fields": MASQUE_POINTS}, delai_s=DELAI_LISTE_S)
        return Brut(
            fichiers={"points.json": reponse.contenu}, url=reponse.url, recupere_le=_maintenant(),
            meta={"nature": "points", "zone": zone.en_texte() if zone else "",
                  "depuis": depuis or "", "masque": MASQUE_POINTS},
        )

    @staticmethod
    def requetes_mesures(identifiants: list[str], debut: date, fin: date, periode: str) -> list[dict]:
        """Paramètres des requêtes nécessaires, sans rien envoyer : identifiants
        regroupés (100 au plus en horaire, 500 en annuel), période horaire
        découpée en tranches de 366 jours. Toutes demandent l'heure de Paris."""
        if periode not in PERIODES_MESURES:
            raise ValueError(f"Période AVATAR non prévue : « {periode} » (heure ou annee).")
        identifiants = _identifiants(identifiants)
        debut, fin = _en_date(debut), _en_date(fin)
        if fin < debut:
            raise ValueError(f"Période vide : du {debut} au {fin}.")
        communs = {"aggregation_period": PERIODES_MESURES[periode], "time_zone": FUSEAU,
                   "traffic_vars": "flow,trucks", "with_quality": "true"}
        if periode == "heure":
            taille, tranches, jour = MAX_POINTS_HEURE, [], debut
            while jour <= fin:
                dernier = min(fin, jour + timedelta(days=JOURS_PAR_REQUETE - 1))
                tranches.append((f"{jour.isoformat()}T00:00:00", f"{dernier.isoformat()}T23:59:59"))
                jour = dernier + timedelta(days=1)
        else:
            # Un agrégat annuel est daté du 1er janvier : on prend les années entières.
            taille = MAX_POINTS_ANNEE
            tranches = [(f"{debut.year}-01-01T00:00:00", f"{fin.year}-12-31T23:59:59")]
        return [{**communs, "count_point_ids": ",".join(identifiants[i:i + taille]),
                 "start_time": premier, "end_time": dernier}
                for i in range(0, len(identifiants), taille) for premier, dernier in tranches]

    @staticmethod
    def nombre_requetes(nb_points: int, debut: date, fin: date, periode: str) -> int:
        """Requêtes que coûtera fetch_mesures (chacune attend son tour : 12,5 s)."""
        if nb_points <= 0:
            return 0
        if periode == "heure":
            jours = (_en_date(fin) - _en_date(debut)).days + 1
            return ceil(nb_points / MAX_POINTS_HEURE) * ceil(jours / JOURS_PAR_REQUETE)
        return ceil(nb_points / MAX_POINTS_ANNEE)

    def fetch_mesures(self, identifiants: list[str], debut: date, fin: date, periode: str) -> Brut:
        """Mesures agrégées de quelques points, en CSV, datées en heure de Paris.

        - periode « heure » : débits horaires (véh/h, dont PL) du jour `debut` au
          jour `fin` inclus, pour les profils ;
        - periode « annee » : agrégats des années debut.year à fin.year (TMJA,
          TMJO, PL), une année n'étant publiée qu'une fois close.

        Coût : nombre_requetes(len(identifiants), debut, fin, periode). Chaque
        réponse est gardée telle quelle, un fichier par requête."""
        ids = _identifiants(identifiants)
        requetes = self.requetes_mesures(ids, debut, fin, periode)
        fichiers, url = {}, ""
        for k, params in enumerate(requetes, 1):
            reponse = http.obtenir(URL_MESURES, params, delai_s=DELAI_MESURES_S)
            url = url or reponse.url
            fichiers[f"mesures_{periode}_{k:03d}.csv"] = reponse.contenu
        return Brut(
            fichiers=fichiers, url=url, recupere_le=_maintenant(),
            meta={"nature": "mesures", "periode": periode, "identifiants": ids,
                  "debut": _en_date(debut).isoformat(), "fin": _en_date(fin).isoformat(),
                  "fuseau": FUSEAU, "requetes": len(requetes)},
        )

    # ── Normalisation ──

    def normalize(self, brut: Brut) -> Lot:
        nature = brut.meta.get("nature") or (
            "points" if any(n.endswith(".json") for n in brut.fichiers) else "mesures")
        if nature == "points":
            return self._normaliser_points(brut)
        if nature == "mesures":
            return self._normaliser_mesures(brut)
        raise ErreurSource(f"Brut AVATAR de nature inconnue : « {nature} ».")

    def _seuil(self) -> float:
        return float(self.parametres.get("seuil_reconstitue", SEUIL_RECONSTITUE))

    def _normaliser_points(self, brut: Brut) -> Lot:
        noms = [n for n in brut.fichiers if n.endswith(".json")]
        if not noms:
            raise ErreurSource("Brut AVATAR sans liste de points (points.json).")
        try:
            gestionnaires = json.loads(brut.fichiers[noms[0]].decode("utf-8-sig"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ErreurSource("Liste des points AVATAR illisible (JSON attendu) : réponse "
                               "tronquée ou page de maintenance ?", reessayable=True) from exc
        if not isinstance(gestionnaires, list):
            raise ErreurSource(f"Liste des points AVATAR inattendue : {str(gestionnaires)[:200]}")
        zone = None
        if brut.meta.get("zone"):
            zone = Zone(*(float(v) for v in str(brut.meta["zone"]).split(",")))
        depuis = str(brut.meta.get("depuis") or "")
        garder_masques = bool(self.parametres.get("garder_masques", False))

        lot, ecartes = Lot(), Counter()
        for g in gestionnaires:
            type_reseau = type_reseau_du_gestionnaire(g.get("name") or "", g.get("longname") or "")
            for p in g.get("count_points") or []:
                position = _position(p.get("punctual_position"))
                if position is None:
                    ecartes["sans position"] += 1
                    continue
                if zone is not None and not zone.contient(*position):
                    continue
                if p.get("suppressed") and not garder_masques:
                    ecartes["masqués par AVATAR (leurs mesures ne sont pas publiées)"] += 1
                    continue
                derniere = str(p.get("last_date_quality_data") or "")[:10]
                fin_activite = str(p.get("activity_end") or "")[:10]
                if depuis and (derniere and derniere < depuis
                               or fin_activite and fin_activite < depuis):
                    ecartes[f"sans mesure depuis le {depuis}"] += 1
                    continue
                try:
                    lot.stations.append(self._station(p, g, type_reseau, position))
                except (KeyError, TypeError, ValueError):
                    ecartes["illisibles"] += 1
        for motif, nombre in ecartes.items():
            lot.avertissements.append(f"Points AVATAR écartés, {motif} : {nombre}.")
        return lot

    def _station(self, p: dict, g: dict, type_reseau: str, position: tuple[float, float]) -> Station:
        troncon = p.get("meas_roadlink") or {}
        extra = _sans_vides({
            "nom_point": p.get("count_point_name"),
            "gestionnaire_id": g.get("id"),
            "gestionnaire_nom_long": g.get("longname"),
            "sens_gestionnaire": p.get("op_direction"),
            "derniere_mesure": p.get("last_date_quality_data"),
            "debut_activite": p.get("activity_start"),
            "fin_activite": p.get("activity_end"),
            "nb_voies": p.get("lane_number"),
            "masque": True if p.get("suppressed") else None,
            # Tronçon de la BD TOPO qui porte le point (manque pour un point sur dix).
            "numero_bdtopo": troncon.get("NUMERO"),
            "classe_admin": troncon.get("CL_ADMIN"),
            "gestionnaire_troncon": troncon.get("GESTION"),
            "nature_troncon": troncon.get("NATURE"),
            "importance": troncon.get("IMPORTANCE"),
            "nb_voies_troncon": troncon.get("NB_VOIES"),
            "code_insee": troncon.get("INSEECOM_D") or troncon.get("INSEECOM_G"),
        })
        return Station(
            source=self.code,
            identifiant=str(int(p["id"])),
            nom=str(p.get("station_name") or p.get("count_point_name") or "").strip(),
            latitude=position[0], longitude=position[1],
            axe=_axe(p.get("op_road_name"), troncon.get("NUMERO")),
            pr=_pr(p.get("op_landmark"), p.get("op_landmark_offset")),
            sens=_sens(p.get("op_direction")),
            libelle_sens=str(p.get("op_destination") or "").strip(),
            gestionnaire=str(g.get("name") or "").strip(),
            type_reseau=type_reseau,
            departement=str(troncon.get("department_d") or troncon.get("department_g") or ""),
            extra=extra,
        )

    def _normaliser_mesures(self, brut: Brut) -> Lot:
        periode = brut.meta.get("periode")
        if not periode:
            # Brut fabriqué à la main : l'unité du débit dit la période.
            premiers = b"".join(brut.fichiers[n][:300] for n in sorted(brut.fichiers))
            periode = "heure" if b"veh/h]" in premiers else "annee"
        if periode == "heure":
            lot = self._profils(brut)
        elif periode == "annee":
            lot = self._tmja(brut)
        else:
            raise ErreurSource(f"Période de mesure AVATAR non prévue : « {periode} ».")
        for nom in sorted(brut.fichiers):
            if brut.fichiers[nom].count(b"\n") >= LIGNES_MAX_CSV:
                lot.avertissements.append(f"{nom} atteint le plafond d'AVATAR ({LIGNES_MAX_CSV} "
                                          "lignes) : réponse peut-être tronquée.")
        return lot

    def _absents(self, brut: Brut, presents, quoi: str) -> list[str]:
        absents = [i for i in brut.meta.get("identifiants", []) if i not in presents]
        return [f"Aucune {quoi} AVATAR pour les points : {_liste(absents)}."] if absents else []

    def _profils(self, brut: Brut) -> Lot:
        """Profils horaires par type de jour (jo, sa, di, tous), un par point.
        Les heures reconstituées au-delà du seuil sont écartées : un profil
        doit refléter des comptages, pas le modèle qui comble les trous."""
        seuil, lot = self._seuil(), Lot()
        par_point = releves_horaires(brut)
        reconstituees, sans_profil = {}, []
        for point, releves in par_point.items():
            utiles, ecartees = [], 0
            for r in releves:
                vehicules, pl = r.vehicules, r.pl
                if vehicules is not None and (r.part_reconstituee or 0) > seuil:
                    vehicules, ecartees = None, ecartees + 1
                if vehicules is None or (r.part_reconstituee_pl or 0) > seuil:
                    pl = None
                utiles.append((r.instant, vehicules, pl))
            if ecartees:
                reconstituees[point] = ecartees
            profils = profils_depuis_horaires(point, utiles)
            if not profils:
                sans_profil.append(point)
            lot.profils += profils
        if reconstituees:
            details = [f"{p} ({n} h)" for p, n in reconstituees.items()]
            lot.avertissements.append(
                f"Heures reconstituées à plus de {seuil:g} % par le modèle d'AVATAR, écartées des "
                f"profils : {_liste(details)}.")
        if sans_profil:
            lot.avertissements.append(
                f"Trop peu d'heures mesurées pour un profil ({HEURES_MIN_PAR_JOUR} par jour au moins) : "
                f"{_liste(sans_profil)}.")
        lot.avertissements += self._absents(brut, par_point, "mesure horaire")
        return lot

    def _tmja(self, brut: Brut) -> Lot:
        """Par point et par année : TMJA et TMJO (véh/j, sens du point), PL et
        part de PL quand AVATAR les a. La part reconstituée suit en extra."""
        seuil, lot, fuseau = self._seuil(), Lot(), brut.meta.get("fuseau", "UTC")
        presents, reconstitues, incoherents = set(), defaultdict(list), 0
        for nom in sorted(brut.fichiers):
            if not nom.endswith(".csv"):
                continue
            for ligne in _lire_csv(brut.fichiers[nom], nom):
                q = _nombre(ligne.get("flow"))
                if q is None or not ligne.get("measure_datetime"):
                    continue
                point = ligne["count_point_id"].strip()
                annee = str(lire_horodate(ligne["measure_datetime"], fuseau).year)
                presents.add(point)
                part = _nombre(ligne.get("perc_flow_predicted"))
                if part is not None and part > seuil:
                    reconstitues[point].append(annee)
                lot.mesures.append(Mesure(point, "tmja", "annee", annee, q, extra=_sans_vides({
                    "part_reconstituee": part,
                    "valeurs_mesurees": _entier(ligne.get("confident_values_nb")),
                    "valeurs_total": _entier(ligne.get("all_values_nb")),
                })))
                q_jo = _nombre(ligne.get("business_days_flow"))
                if q_jo is not None:
                    lot.mesures.append(Mesure(point, "tmjo", "annee", annee, q_jo, extra=_sans_vides({
                        "pl": _nombre(ligne.get("business_flow_trucks")),
                        "valeurs_mesurees": _entier(ligne.get("business_confident_values_nb")),
                        "valeurs_total": _entier(ligne.get("business_all_values_nb")),
                    })))
                qpl = _nombre(ligne.get("flow_trucks"))
                if qpl is None:
                    continue
                if not 0 <= qpl <= q:
                    incoherents += 1
                    continue
                extra_pl = _sans_vides(
                    {"part_reconstituee": _nombre(ligne.get("perc_flow_trucks_predicted"))})
                lot.mesures.append(Mesure(point, "tmja_pl", "annee", annee, qpl, extra=extra_pl))
                if q > 0:
                    lot.mesures.append(Mesure(point, "pct_pl", "annee", annee, round(qpl / q, 4),
                                              extra=extra_pl))
        if reconstitues:
            details = [f"{p} ({', '.join(a)})" for p, a in reconstitues.items()]
            lot.avertissements.append(
                f"TMJA reconstitués à plus de {seuil:g} % par le modèle d'AVATAR (à prendre avec "
                f"prudence) : {_liste(details)}.")
        if incoherents:
            lot.avertissements.append(f"PL écartés car supérieurs au trafic total : {incoherents}.")
        lot.avertissements += self._absents(brut, presents, "mesure annuelle")
        return lot


# ── Commodité pour l'intégrateur ──────────────────────────────────────

def cout_profils_et_tmja(nb_points: int, semaines: int = 8) -> tuple[int, float]:
    """(requêtes, secondes au moins) que coûtera profils_et_tmja() : de quoi
    prévenir l'utilisateur avant de lancer la collecte. Sans compte, AVATAR
    accepte une requête toutes les 12,5 s ; la première part tout de suite."""
    fin = date.today()
    debut = fin - timedelta(days=7 * semaines - 1)
    requetes = (AdaptateurAvatar.nombre_requetes(nb_points, debut, fin, "heure")
                + AdaptateurAvatar.nombre_requetes(nb_points, debut, fin, "annee"))
    return requetes, max(0, requetes - 1) * http.QUOTAS.get(HOTE, http.INTERVALLE_DEFAUT)


def profils_et_tmja(identifiants: list[str], semaines: int = 8, fin: date | None = None,
                    annees: int = 3, avant_lecture: Callable[[Brut], object] | None = None) -> Lot:
    """Profils horaires récents et TMJA de quelques points, en un seul Lot.

    Enchaîne deux collectes : les mesures horaires des `semaines` dernières
    semaines jusqu'à `fin` inclus (hier par défaut), d'où les profils jo, sa,
    di et tous ; puis les agrégats annuels des `annees` dernières années
    closes (TMJA, TMJO, PL). De 1 à 100 points sur 8 semaines : 2 requêtes,
    donc 12,5 s au moins à cause du quota. Le compte exact (cout_profils_et_tmja)
    est annoncé dans le journal avant le premier appel.

    avant_lecture(brut) est appelé sur chaque brut avant sa lecture : c'est là
    que l'intégrateur l'archive (archive.archiver), comme le veut le contrat.
    Le Lot ne contient pas les stations : elles viennent de fetch()."""
    ids = _identifiants(identifiants)
    fin = _en_date(fin) if fin else date.today() - timedelta(days=1)
    debut = fin - timedelta(days=7 * semaines - 1)
    requetes, duree = cout_profils_et_tmja(len(ids), semaines)
    journal.info("AVATAR : %d requête(s) pour %d point(s), %.0f s au moins (quota de 5 par minute).",
                 requetes, len(ids), duree)
    adaptateur = AdaptateurAvatar()
    lot = Lot()
    for depuis, periode in ((debut, "heure"), (date(fin.year - annees, 1, 1), "annee")):
        brut = adaptateur.fetch_mesures(ids, depuis, fin, periode)
        if avant_lecture is not None:
            avant_lecture(brut)
        partiel = adaptateur.normalize(brut)
        lot.mesures += partiel.mesures
        lot.profils += partiel.profils
        lot.avertissements += partiel.avertissements
    return lot
