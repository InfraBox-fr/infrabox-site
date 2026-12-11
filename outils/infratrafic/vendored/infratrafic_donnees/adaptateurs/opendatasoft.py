"""
opendatasoft.py — adaptateur générique des portails OpenDataSoft (API Explore v2.1).

Une quinzaine de départements et plusieurs métropoles publient leurs comptages
sur un portail OpenDataSoft (recensement, synthese_departements.md § 5). Un
seul adaptateur les lit tous : chaque source du catalogue
(sources_parametrees.py) lui donne le domaine du portail, l'identifiant du jeu
et la correspondance de ses champs avec le format pivot.

Collecte, en ménageant le serveur :
1. la fiche du jeu (liste des champs, licence) : elle permet de vérifier la
   correspondance avant tout téléchargement, et elle est archivée avec le
   reste pour que la normalisation la relise ;
2. un seul export JSON (/exports/json), filtré côté serveur par la zone, le
   filtre de la source et l'année de départ. L'export n'a pas la limite de
   10 000 enregistrements de /records ; la pagination par /records reste
   possible (mode « pagination », pages de 100) pour un portail qui refuserait
   l'export.

La correspondance (classe Correspondance) et l'assemblage du lot ne dépendent
pas du portail : l'adaptateur ArcGIS (arcgis.py) s'en sert aussi.

Paramètres de l'adaptateur :
    domaine     « www.herault-data.fr »
    jeu         identifiant du jeu sur le portail
    champs      correspondance des champs (voir Correspondance)
    filtre      clause ODSQL « where » facultative : « etat_tra = 'Permanent' »
    licence     libellé de la licence, relevé sur la fiche du jeu
    source      code de la source dans le catalogue (défaut : « opendatasoft »)
    mode        « export » (défaut) ou « pagination »
    les réglages de la correspondance : valeurs_sens, unite_pct_pl,
    pl_nul_absent, normaliser_axe, motif_axe, champs_extra, priorite ;
    pour describe() : nom, fournisseur, couverture, fiabilite, frequence, page.
"""

import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from typing import Iterable

from infratrafic_donnees import geo
from infratrafic_donnees.contrat import (
    Adaptateur, Brut, Description, ErreurSource, Licence, Zone, enregistrer, licence_depuis_texte,
)
from infratrafic_donnees.http import obtenir
from infratrafic_donnees.pivot import TYPES_RESEAU, Lot, Mesure, Station

# ── Correspondance des champs avec le pivot ───────────────────────────

CLES_STATION = ("identifiant", "nom", "position", "axe", "pr", "sens", "libelle_sens",
                "gestionnaire", "commune", "departement", "type_reseau")
# Clé de la correspondance → grandeur du pivot.
CLES_MESURE = {"tmja": "tmja", "tmjo": "tmjo", "tmja_pl": "tmja_pl", "pct_pl": "pct_pl"}
CLES = CLES_STATION + ("annee",) + tuple(CLES_MESURE)

# Valeurs brutes du sens les plus répandues. « 3 » vaut « les deux sens » chez
# plusieurs gestionnaires (Hérault) ; une valeur absente de la table donne un
# sens vide, et la valeur brute passe dans le libellé du sens.
SENS_PAR_DEFAUT = {
    "1": "1", "2": "2", "3": "deux_sens", "deux_sens": "deux_sens",
    "deux sens": "deux_sens", "2 sens": "deux_sens", "tous sens": "deux_sens",
    "ts": "deux_sens", "cumul": "deux_sens",
}
SENS_PIVOT = ("1", "2", "deux_sens", "")

# Au-delà, un débit journalier est une erreur de saisie : les sections les
# plus chargées de France (A1, A86, boulevard périphérique) restent sous
# 350 000 véh/j.
DEBIT_JOUR_MAX = 500_000.0

_GABARIT = re.compile(r"\{([^{}:]+)(?::([^{}]*))?\}")
_ANNEE = re.compile(r"(?<!\d)(?:19|20)\d{2}(?!\d)")
# Numéro de département éventuel (« 34 », « 53_ », « 2A-… »), lettres, numéro
# complété de zéros, suite (lettre ou branche : « D116 A », « D11 1 »).
_AXE = re.compile(r"^(?:(?:\d{2,3}|2[AB])[\s_-]*)?([A-Z]{1,3})\s*0*(\d+)\s*(.*)$")
_LETTRES_AXE = {"RD": "D", "RN": "N", "CD": "D"}
_NOM_ODSQL = re.compile(r"^[a-z_][a-z0-9_]*$")


def nombre(valeur) -> float | None:
    """Nombre tel que les portails le rendent : nombre JSON, ou texte à virgule
    décimale et espaces de milliers (« 12 345,6 »). Rien de lisible : None."""
    if valeur is None or isinstance(valeur, bool):
        return None
    if isinstance(valeur, (int, float)):
        return float(valeur) if valeur == valeur else None      # NaN
    t = str(valeur).strip()
    for blanc in (" ", "\xa0", " "):
        t = t.replace(blanc, "")
    if not t:
        return None
    try:
        return float(t.replace(",", "."))
    except ValueError:
        return None


def texte(valeur) -> str:
    """Valeur en texte ; un flottant entier perd sa décimale (1004.0 → « 1004 »)."""
    if valeur is None:
        return ""
    if isinstance(valeur, float) and valeur.is_integer():
        return str(int(valeur))
    return str(valeur).strip()


def annee_de(valeur) -> str:
    """Année sur quatre chiffres : 2025, « 2025 », « 2025-01-01 », « 2025-11-25Z »."""
    if isinstance(valeur, (int, float)) and not isinstance(valeur, bool):
        return str(int(valeur)) if 1900 <= valeur <= 2100 else ""
    m = _ANNEE.search(texte(valeur))
    return m.group(0) if m else ""


def axe_lisible(axe) -> str:
    """« 34D0609 » → « D609 », « 53_D0962 » → « D962 », « RD 412 » → « D412 »,
    « D0011 1 » → « D11-1 ».

    Les gestionnaires préfixent souvent le numéro de département et complètent
    le numéro de route par des zéros ; la forme courte est celle des cartes, des
    arrêtés et de ce que tape l'utilisateur. Une branche numérique est rattachée
    par un tiret : collée, elle désignerait une autre route (la D6-10 n'est pas
    la D610). Un nom qui ne suit pas ce schéma (« Rue de la Paix », « BPNL ») est
    rendu tel quel."""
    brut = texte(axe)
    m = _AXE.match(brut.upper())
    if not m:
        return brut
    return _axe_court(*m.groups())


def _axe_court(lettres: str, numero: str, suite: str = "") -> str:
    lettres = lettres.upper()
    lettres = _LETTRES_AXE.get(lettres, lettres)
    suite = suite.strip().upper()
    if suite.isdigit():
        suite = f"-{int(suite)}"
    elif suite[:1].isdigit():
        suite = f"-{suite}"
    return f"{lettres}{int(numero)}{suite}"


def departement_de(valeur) -> str:
    """Code de département : 1 → « 01 », « 2a » → « 2A », 974 → « 974 »."""
    t = texte(valeur).upper()
    return "0" + t if t.isdigit() and len(t) == 1 else t


def position_de(valeur) -> tuple[float, float] | None:
    """(latitude, longitude) d'un point tel que les portails le rendent :
    {"lat", "lon"} (OpenDataSoft v2), [lat, lon] (v1), « lat, lon » (exports
    CSV), ou géométrie GeoJSON Point, longitude d'abord."""
    lat = lon = None
    if isinstance(valeur, dict):
        if "lat" in valeur and "lon" in valeur:
            lat, lon = nombre(valeur["lat"]), nombre(valeur["lon"])
        elif valeur.get("type") == "Feature":
            return position_de(valeur.get("geometry"))
        elif valeur.get("type") == "Point":
            c = valeur.get("coordinates") or []
            if len(c) >= 2:
                lat, lon = nombre(c[1]), nombre(c[0])
    elif isinstance(valeur, (list, tuple)) and len(valeur) == 2:
        lat, lon = nombre(valeur[0]), nombre(valeur[1])
    elif isinstance(valeur, str) and valeur.count(",") == 1:
        a, b = valeur.split(",")
        lat, lon = nombre(a), nombre(b)
    if lat is None or lon is None:
        return None
    return lat, lon


@dataclass
class Releve:
    """Un enregistrement lu par la correspondance : une station, une année."""
    identifiant: str
    annee: str
    station: dict                   # attributs de pivot.Station, hors source et identifiant
    valeurs: dict                   # grandeur → valeur (véh/j, ou fraction pour pct_pl)
    extra: dict = field(default_factory=dict)
    rang: int = 0                   # priorité : 0 est le meilleur rang
    pct_calcule: bool = False       # part de PL déduite de tmja_pl / tmja


class Correspondance:
    """Correspondance des champs d'un jeu avec le format pivot.

    `champs` associe à chaque clé du pivot une spécification :
    - un nom de champ : « tmja_tra » ;
    - un gabarit, pour composer plusieurs champs : « {route}-PR{prd}+{abd} »
      (un champ vide y devient une chaîne vide ; tous vides : valeur absente) ;
    - une constante : {"constante": "Département de l'Hérault"}.

    La position s'écrit à part :
    - « geo_point_2d » : un champ point (OpenDataSoft) ;
    - {"latitude": "lat", "longitude": "lon"} : deux champs en WGS84 ;
    - {"x": "x_l93", "y": "y_l93"} : deux champs en Lambert-93 (EPSG:2154).

    Clés obligatoires : identifiant, annee, et au moins une mesure parmi tmja,
    tmjo, tmja_pl (PL par jour) et pct_pl (part de PL). Facultatives : nom,
    position, axe, pr, sens, libelle_sens, gestionnaire, commune, departement,
    type_reseau.

    Réglages :
    - valeurs_sens : valeur brute du sens → « 1 », « 2 », « deux_sens » ou
      vide (défaut : SENS_PAR_DEFAUT) ;
    - unite_pct_pl : « pourcent » (défaut) ou « fraction » ;
    - pct_pl_max : part de PL, en pourcent, au-delà de laquelle une valeur de
      la source est jugée invraisemblable et écartée (la part de VL saisie à
      la place). Aucun plafond par défaut : la Haute-Garonne publie des parts
      allant jusqu'à 59,4 %, que rien ne permet d'écarter ;
    - pl_nul_absent : une valeur de PL nulle veut dire « PL non comptés » (vrai
      par défaut : la fiche de l'Ain le dit, et l'Hérault comme la Haute-Garonne
      donnent 0 % de PL jusque sur des routes à plusieurs milliers de véhicules
      par jour, surtout dans leurs millésimes anciens) ;
    - normaliser_axe : « 34D0609 » → « D609 » (vrai par défaut) ;
    - motif_axe : expression régulière pour un axe publié sur une largeur fixe,
      que la forme générale lirait mal (« 28_D013711 » : D137-11). Groupes
      nommés lettres, numero et, facultatif, branche. Un axe qu'elle ne
      reconnaît pas passe par la normalisation ordinaire ;
    - champs_extra : {nom : spécification}, recopiés dans Mesure.extra ;
    - priorite : {"champ": …, "ordre": [...]} : quand plusieurs enregistrements
      donnent la même mesure la même année, seuls ceux du meilleur rang sont
      gardés (un comptage permanent l'emporte sur une campagne ponctuelle),
      puis moyennés.
    """

    def __init__(self, champs: dict, valeurs_sens: dict | None = None,
                 unite_pct_pl: str = "pourcent", pl_nul_absent: bool = True,
                 normaliser_axe: bool = True, champs_extra: dict | None = None,
                 priorite: dict | None = None, motif_axe: str | None = None,
                 pct_pl_max: float | None = None):
        if not isinstance(champs, dict) or not champs:
            raise ErreurSource("Correspondance vide : il faut au moins l'identifiant, l'année "
                               "et une mesure.")
        inconnues = sorted(set(champs) - set(CLES))
        if inconnues:
            raise ErreurSource(f"Correspondance : clé(s) inconnue(s) {', '.join(inconnues)} ; "
                               f"clés permises : {', '.join(CLES)}.")
        manquantes = [c for c in ("identifiant", "annee") if not champs.get(c)]
        if manquantes:
            raise ErreurSource(f"Correspondance : clé(s) obligatoire(s) absente(s) : "
                               f"{', '.join(manquantes)}.")
        if not any(champs.get(c) for c in CLES_MESURE):
            raise ErreurSource("Correspondance : aucune mesure (tmja, tmjo, tmja_pl ou pct_pl).")
        for cle, spec in champs.items():
            if cle == "position":
                self._verifier_position(spec)
            elif not (isinstance(spec, str) and spec.strip()
                      or isinstance(spec, dict) and set(spec) == {"constante"}):
                raise ErreurSource(f"Correspondance : « {cle} » doit être un nom de champ, un "
                                   f"gabarit ou {{\"constante\": …}}.")
        type_reseau = champs.get("type_reseau")
        if isinstance(type_reseau, dict) and type_reseau["constante"] not in TYPES_RESEAU:
            raise ErreurSource(f"Correspondance : type de réseau inconnu "
                               f"« {type_reseau['constante']} » ; "
                               f"permis : {', '.join(TYPES_RESEAU)}.")
        if unite_pct_pl not in ("pourcent", "fraction"):
            raise ErreurSource("Correspondance : unite_pct_pl vaut « pourcent » ou « fraction ».")
        if pct_pl_max is not None and (isinstance(pct_pl_max, bool)
                                       or not isinstance(pct_pl_max, (int, float))
                                       or not 0 < pct_pl_max <= 100):
            raise ErreurSource("Correspondance : pct_pl_max est une part de PL en pourcent, "
                               "dans ]0 ; 100].")
        self.valeurs_sens = {texte(k).lower(): v
                             for k, v in (valeurs_sens or SENS_PAR_DEFAUT).items()}
        if any(v not in SENS_PIVOT for v in self.valeurs_sens.values()):
            raise ErreurSource("Correspondance : un sens se traduit en « 1 », « 2 », "
                               "« deux_sens » ou vide.")
        if priorite is not None and not (isinstance(priorite, dict) and priorite.get("champ")
                                         and isinstance(priorite.get("ordre"), list)):
            raise ErreurSource("Correspondance : priorite s'écrit "
                               "{\"champ\": …, \"ordre\": [...]}.")
        self.motif_axe = None
        if motif_axe:
            try:
                self.motif_axe = re.compile(motif_axe)
            except re.error as exc:
                raise ErreurSource(f"Correspondance : motif_axe illisible ({exc}).") from exc
            if not {"lettres", "numero"} <= set(self.motif_axe.groupindex):
                raise ErreurSource("Correspondance : motif_axe nomme ses groupes « lettres » "
                                   "et « numero » (« branche » est facultatif).")
        self.champs = dict(champs)
        self.unite_pct_pl = unite_pct_pl
        self.pct_pl_max = None if pct_pl_max is None else pct_pl_max / 100
        self.pl_nul_absent = pl_nul_absent
        self.normaliser_axe = normaliser_axe
        self.champs_extra = dict(champs_extra or {})
        self.priorite = priorite

    def lire_axe(self, axe: str) -> str:
        """Axe tel que l'application l'affiche et le compare à celui du chantier."""
        if not axe:
            return axe
        if self.motif_axe:
            m = self.motif_axe.match(axe)
            if m and m["numero"].isdigit():
                return _axe_court(m["lettres"], m["numero"], m.groupdict().get("branche") or "")
        return axe_lisible(axe) if self.normaliser_axe else axe

    @staticmethod
    def _verifier_position(spec) -> None:
        if isinstance(spec, str) and spec.strip():
            return
        if isinstance(spec, dict) and set(spec) - {"projection"} in ({"latitude", "longitude"},
                                                                     {"x", "y"}):
            if spec.get("projection", "lambert93") != "lambert93":
                raise ErreurSource("Correspondance : seule la projection Lambert-93 est lue.")
            return
        raise ErreurSource("Correspondance : la position est un champ point, "
                           "{\"latitude\", \"longitude\"} ou {\"x\", \"y\"} (Lambert-93).")

    # ── Champs utilisés ───────────────────────────────────────────────

    @staticmethod
    def _champs_de(spec) -> list[str]:
        if isinstance(spec, dict):
            return [v for k, v in spec.items() if k in ("latitude", "longitude", "x", "y")]
        if not isinstance(spec, str):
            return []
        if "{" in spec:
            return [m.group(1).strip() for m in _GABARIT.finditer(spec)]
        return [spec]

    def champs_utilises(self) -> dict[str, list[str]]:
        """Champ de la source → clés du pivot qui le lisent."""
        utilises: dict[str, list[str]] = defaultdict(list)
        for cle, spec in list(self.champs.items()) + [(f"extra.{n}", s)
                                                      for n, s in self.champs_extra.items()]:
            for champ in self._champs_de(spec):
                utilises[champ].append(cle)
        if self.priorite:
            utilises[self.priorite["champ"]].append("priorite")
        return dict(utilises)

    def a_position(self) -> bool:
        return bool(self.champs.get("position"))

    def verifier_champs(self, disponibles: Iterable[str], jeu: str) -> None:
        """Lève ErreurSource si la correspondance lit un champ que le jeu n'a pas."""
        disponibles = set(disponibles)
        absents = {c: cles for c, cles in self.champs_utilises().items() if c not in disponibles}
        if absents:
            detail = " ; ".join(f"« {c} » (pour {', '.join(cles)})"
                                for c, cles in sorted(absents.items()))
            raise ErreurSource(
                f"Correspondance erronée pour le jeu {jeu} : champ(s) absent(s) du jeu : {detail}. "
                f"Champs disponibles : {', '.join(sorted(disponibles)) or 'aucun'}.")

    # ── Lecture d'un enregistrement ───────────────────────────────────

    @staticmethod
    def valeur(enregistrement: dict, spec):
        """Valeur d'une spécification (champ, gabarit ou constante)."""
        if spec is None:
            return None
        if isinstance(spec, dict):
            return spec.get("constante")
        if "{" not in spec:
            return enregistrement.get(spec)
        vides = True

        def remplacer(m: re.Match) -> str:
            nonlocal vides
            v = enregistrement.get(m.group(1).strip())
            if v is None or v == "":
                return ""
            vides = False
            if m.group(2):
                try:
                    return format(v, m.group(2))
                except (TypeError, ValueError):
                    pass
            return texte(v)

        resultat = _GABARIT.sub(remplacer, spec)
        return None if vides else resultat

    def _position(self, enregistrement: dict) -> tuple[float, float] | None:
        spec = self.champs.get("position")
        if isinstance(spec, str):
            return position_de(enregistrement.get(spec))
        if "latitude" in spec:
            lat = nombre(enregistrement.get(spec["latitude"]))
            lon = nombre(enregistrement.get(spec["longitude"]))
            return (lat, lon) if lat is not None and lon is not None else None
        x, y = nombre(enregistrement.get(spec["x"])), nombre(enregistrement.get(spec["y"]))
        if x is None or y is None or x <= 0 or y <= 0:
            return None
        return geo.lambert93_vers_wgs84(x, y)

    def _mesures(self, enregistrement: dict, compteurs: Counter) -> tuple[dict, bool]:
        valeurs = {}
        for cle, grandeur in CLES_MESURE.items():
            v = nombre(self.valeur(enregistrement, self.champs.get(cle)))
            if v is None:
                continue
            if grandeur == "pct_pl":
                v = round(v / 100 if self.unite_pct_pl == "pourcent" else v, 6)
                if v == 0 and self.pl_nul_absent:
                    compteurs["pl_nul"] += 1
                    continue
                if not 0 <= v < 1:
                    compteurs["pct_pl_aberrant"] += 1
                    continue
                if self.pct_pl_max is not None and v > self.pct_pl_max:
                    compteurs["pct_pl_invraisemblable"] += 1
                    continue
            elif grandeur == "tmja_pl":
                if v == 0 and self.pl_nul_absent:
                    compteurs["pl_nul"] += 1
                    continue
                if not 0 <= v <= DEBIT_JOUR_MAX:
                    compteurs["debit_aberrant"] += 1
                    continue
            else:
                if v <= 0:
                    compteurs["debit_nul"] += 1
                    continue
                if v > DEBIT_JOUR_MAX:
                    compteurs["debit_aberrant"] += 1
                    continue
            valeurs[grandeur] = v
        if "tmja_pl" in valeurs and "tmja" in valeurs and valeurs["tmja_pl"] > valeurs["tmja"]:
            compteurs["pl_superieur"] += 1
            del valeurs["tmja_pl"]
        calcule = False
        if "pct_pl" not in valeurs and "tmja_pl" in valeurs and "tmja" in valeurs:
            valeurs["pct_pl"] = round(valeurs["tmja_pl"] / valeurs["tmja"], 6)
            calcule = True
        return valeurs, calcule

    def lire(self, enregistrement: dict, compteurs: Counter,
             position_geometrie: tuple[float, float] | None = None) -> Releve | None:
        """Un enregistrement → Releve, ou None (motif compté dans `compteurs`).

        position_geometrie : position tirée de la géométrie de l'objet (ArcGIS),
        retenue quand la correspondance ne nomme pas de champ de position."""
        identifiant = texte(self.valeur(enregistrement, self.champs["identifiant"]))
        if not identifiant:
            compteurs["sans_identifiant"] += 1
            return None
        annee = annee_de(self.valeur(enregistrement, self.champs["annee"]))
        if not annee:
            compteurs["sans_annee"] += 1
            return None
        valeurs, calcule = self._mesures(enregistrement, compteurs)
        if not valeurs:
            compteurs["sans_mesure"] += 1
            return None

        position = self._position(enregistrement) if self.a_position() else position_geometrie
        if position is not None and not geo.dans_la_france(*position):
            compteurs["hors_france"] += 1
            position = None
        if position is None:
            compteurs["sans_position"] += 1

        def lire(cle: str) -> str:
            return texte(self.valeur(enregistrement, self.champs.get(cle)))

        sens_brut = lire("sens")
        sens = self.valeurs_sens.get(sens_brut.lower(), "")
        libelle_sens = lire("libelle_sens") or ("" if sens else sens_brut)
        axe = lire("axe")
        station = {
            "nom": lire("nom"),
            "latitude": round(position[0], 7) if position else None,
            "longitude": round(position[1], 7) if position else None,
            "axe": self.lire_axe(axe),
            "pr": lire("pr"),
            "sens": sens,
            "libelle_sens": libelle_sens,
            "gestionnaire": lire("gestionnaire"),
            "commune": lire("commune"),
            "departement": departement_de(lire("departement")),
            "type_reseau": lire("type_reseau") or "inconnu",
        }
        extra = {}
        for nom, spec in self.champs_extra.items():
            v = self.valeur(enregistrement, spec)
            if v is not None and v != "":
                extra[nom] = v
        rang = 0
        if self.priorite:
            ordre = [texte(o) for o in self.priorite["ordre"]]
            v = texte(enregistrement.get(self.priorite["champ"]))
            rang = ordre.index(v) if v in ordre else len(ordre)
        return Releve(identifiant, annee, station, valeurs, extra, rang, calcule)


# ── Assemblage du lot ─────────────────────────────────────────────────

_MOTIFS = {
    "sans_identifiant": "{n} enregistrement(s) sans identifiant, ignoré(s).",
    "sans_annee": "{n} enregistrement(s) sans année lisible, ignoré(s).",
    "sans_mesure": "{n} enregistrement(s) sans aucune mesure valide, ignoré(s).",
    "debit_nul": "{n} débit(s) nul(s) ou négatif(s), lu(s) comme absent(s).",
    "debit_aberrant": "{n} débit(s) hors de [0 ; 500 000] véh/j, écarté(s).",
    "pl_nul": "{n} valeur(s) de PL nulle(s), lue(s) comme « PL non comptés ».",
    "pct_pl_aberrant": "{n} part(s) de PL hors de [0 ; 100 %[, écartée(s).",
    "pct_pl_invraisemblable": "{n} part(s) de PL au-delà du plafond de la source "
                              "(pct_pl_max), écartée(s).",
    "pl_superieur": "{n} TMJA PL supérieur(s) au TMJA, écarté(s).",
    "hors_france": "{n} position(s) hors de France, ignorée(s) : station sans position.",
    "sans_position": "{n} enregistrement(s) sans position utilisable.",
    "avant_depuis": "{n} enregistrement(s) antérieur(s) à l'année de départ, écarté(s).",
    "hors_zone": "{n} enregistrement(s) hors de la zone, écarté(s).",
    "regroupees": "{n} mesure(s) regroupant plusieurs enregistrements de la même année "
                  "(moyenne ; détail dans extra).",
    "projection": "{n} géométrie(s) dans une projection non lue, sans position.",
}


def avertissements_lecture(compteurs: Counter, prefixe: str = "") -> list[str]:
    """Compteurs de lecture → phrases pour Lot.avertissements."""
    return [prefixe + gabarit.format(n=compteurs[motif])
            for motif, gabarit in _MOTIFS.items() if compteurs.get(motif)]


def _arrondi(grandeur: str, valeur: float) -> float:
    return round(valeur, 4) if grandeur == "pct_pl" else float(round(valeur))


def assembler(source: str, releves: Iterable[Releve], compteurs: Counter,
              zone: Zone | None = None, depuis: str | None = None,
              prefixe: str = "") -> Lot:
    """Relevés → Lot : une station par identifiant, une mesure par grandeur,
    année et sens.

    - Les attributs d'une station sont ceux de son année la plus récente (une
      valeur vide n'efface pas celle d'une année antérieure).
    - Plusieurs enregistrements pour la même mesure (campagnes répétées la même
      année, jeu chargé deux fois) : seuls ceux du meilleur rang de priorité
      sont gardés, puis moyennés ; leurs valeurs vont dans extra.
    - Zone et année de départ s'appliquent ici aussi : un filtre côté serveur
      approché, ou une normalisation rejouée sur un brut plus large, donnent le
      même lot."""
    annee_min = annee_de(depuis) if depuis else ""
    par_station: dict[str, list[Releve]] = defaultdict(list)
    for r in releves:
        if annee_min and r.annee < annee_min:
            compteurs["avant_depuis"] += 1
            continue
        if zone is not None:
            lat, lon = r.station["latitude"], r.station["longitude"]
            if lat is None or not zone.contient(lat, lon):
                compteurs["hors_zone"] += 1
                continue
        par_station[r.identifiant].append(r)

    lot = Lot()
    for identifiant in sorted(par_station):
        rs = sorted(par_station[identifiant], key=lambda r: r.annee)
        attributs = dict(rs[0].station)
        for r in rs[1:]:
            attributs.update({k: v for k, v in r.station.items()
                              if v not in (None, "", "inconnu")})
        sens_vus = {r.station["sens"] for r in rs}
        attributs["sens"] = sens_vus.pop() if len(sens_vus) == 1 else ""
        if not attributs["nom"]:
            morceaux = [attributs["axe"], f"PR {attributs['pr']}" if attributs["pr"] else ""]
            attributs["nom"] = " ".join(m for m in morceaux if m) or identifiant
        lot.stations.append(Station(source=source, identifiant=identifiant, **attributs))

        groupes: dict[tuple, list[tuple[Releve, float]]] = defaultdict(list)
        for r in rs:
            for grandeur, v in r.valeurs.items():
                groupes[(r.annee, grandeur, r.station["sens"])].append((r, v))
        for (annee, grandeur, sens), items in sorted(groupes.items()):
            meilleur = min(r.rang for r, _ in items)
            items = [(r, v) for r, v in items if r.rang == meilleur]
            r0 = items[0][0]
            extra = dict(r0.extra)
            if grandeur == "pct_pl" and r0.pct_calcule:
                extra["calcul"] = "tmja_pl / tmja"
            if len(items) == 1:
                valeur = items[0][1]
            else:
                compteurs["regroupees"] += 1
                valeur = _arrondi(grandeur, sum(v for _, v in items) / len(items))
                extra["regroupement"] = f"moyenne de {len(items)} enregistrements"
                extra["valeurs"] = [v for _, v in items]
            lot.mesures.append(Mesure(identifiant, grandeur, "annee", annee, valeur,
                                      sens=sens, extra=extra))
    lot.avertissements.extend(avertissements_lecture(compteurs, prefixe))
    return lot


def controle_licence(texte_source: str, declaree: Licence, origine: str) -> list[str]:
    """Avertissement si la licence affichée par la source diffère de celle du
    catalogue. La licence du catalogue reste celle de la version collectée :
    un changement en amont se signale, il ne réécrit pas les droits."""
    if not texte_source:
        return [f"Licence non indiquée par {origine} : celle du catalogue est retenue "
                f"({declaree.nom})."]
    lue = licence_depuis_texte(texte_source)
    if lue.code != declaree.code:
        return [f"Licence indiquée par {origine} (« {texte_source} ») différente de celle du "
                f"catalogue ({declaree.nom}) : à vérifier avant tout usage."]
    return []


def maintenant() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


# ── Adaptateur OpenDataSoft ───────────────────────────────────────────

def nom_odsql(champ: str) -> str:
    """Nom de champ dans une clause ODSQL : entre accents graves s'il le faut."""
    return champ if _NOM_ODSQL.match(champ) else f"`{champ}`"


def clause_zone(position, zone: Zone) -> str:
    """Clause ODSQL qui garde la zone (boîte englobante), selon la position.

    En Lambert-93, la boîte des quatre coins projetés est élargie d'un
    kilomètre : les bords d'une boîte en degrés sont courbes une fois
    projetés. Le filtre exact se refait à la normalisation."""
    if isinstance(position, str):
        return (f"in_bbox({nom_odsql(position)}, {zone.sud}, {zone.ouest}, "
                f"{zone.nord}, {zone.est})")
    if isinstance(position, dict) and "latitude" in position:
        lat, lon = nom_odsql(position["latitude"]), nom_odsql(position["longitude"])
        return (f"{lat} >= {zone.sud} and {lat} <= {zone.nord} and "
                f"{lon} >= {zone.ouest} and {lon} <= {zone.est}")
    if isinstance(position, dict) and "x" in position:
        coins = [geo.wgs84_vers_lambert93(lat, lon) for lat in (zone.sud, zone.nord)
                 for lon in (zone.ouest, zone.est)]
        xs, ys = [c[0] for c in coins], [c[1] for c in coins]
        x, y = nom_odsql(position["x"]), nom_odsql(position["y"])
        return (f"{x} >= {min(xs) - 1000:.0f} and {x} <= {max(xs) + 1000:.0f} and "
                f"{y} >= {min(ys) - 1000:.0f} and {y} <= {max(ys) + 1000:.0f}")
    return ""


def clause_depuis(champ_annee, type_champ: str | None, depuis: str | None) -> str:
    """Clause ODSQL de l'année de départ, selon le type du champ année.

    Un champ texte n'est pas filtré côté serveur : ODSQL refuse « >= » sur du
    texte, et une liste d'années (« in ('2020', …) ») renverrait zéro ligne,
    sans erreur, si le champ contient des dates complètes. La normalisation
    filtre de toute façon."""
    annee = annee_de(depuis) if depuis else ""
    if not annee or not isinstance(champ_annee, str) or "{" in champ_annee:
        return ""
    champ = nom_odsql(champ_annee)
    if type_champ in ("date", "datetime"):
        return f"{champ} >= date'{annee}-01-01'"
    if type_champ in ("int", "double"):
        return f"{champ} >= {annee}"
    return ""


def enregistrements_ods(fichiers: dict[str, bytes]) -> list[dict]:
    """Enregistrements archivés : export JSON (une liste) ou pages de /records."""
    enregistrements = []
    for nom in sorted(fichiers):
        if not (nom.startswith("enregistrements") and nom.endswith(".json")):
            continue
        try:
            contenu = json.loads(fichiers[nom])
        except ValueError as exc:
            raise ErreurSource(f"{nom} : JSON illisible ({exc}).") from exc
        if isinstance(contenu, list):
            enregistrements.extend(contenu)
        elif isinstance(contenu, dict) and isinstance(contenu.get("results"), list):
            enregistrements.extend(contenu["results"])
        else:
            raise ErreurSource(f"{nom} : ni export JSON ni page de /records.")
    return enregistrements


def correspondance_des_parametres(parametres: dict) -> Correspondance:
    return Correspondance(
        parametres.get("champs") or {},
        valeurs_sens=parametres.get("valeurs_sens"),
        unite_pct_pl=parametres.get("unite_pct_pl", "pourcent"),
        pct_pl_max=parametres.get("pct_pl_max"),
        pl_nul_absent=parametres.get("pl_nul_absent", True),
        normaliser_axe=parametres.get("normaliser_axe", True),
        motif_axe=parametres.get("motif_axe"),
        champs_extra=parametres.get("champs_extra"),
        priorite=parametres.get("priorite"),
    )


@enregistrer
class OpenDataSoft(Adaptateur):
    """Jeu d'un portail OpenDataSoft, lu par l'API Explore v2.1."""

    code = "opendatasoft"
    generique = True             # ne sert que par les sources paramétrées
    TAILLE_PAGE = 100            # plafond de /records
    PLAFOND_RECORDS = 10_000     # offset + limit, au-delà /records refuse

    def __init__(self, **parametres):
        super().__init__(**parametres)
        domaine = str(parametres.get("domaine") or "").strip()
        domaine = re.sub(r"^https?://", "", domaine).strip("/")
        self.domaine = domaine
        self.jeu = str(parametres.get("jeu") or "").strip()
        if not self.domaine or not self.jeu:
            raise ErreurSource("OpenDataSoft : paramètres « domaine » et « jeu » obligatoires.")
        self.mode = parametres.get("mode", "export")
        if self.mode not in ("export", "pagination"):
            raise ErreurSource("OpenDataSoft : mode « export » ou « pagination ».")
        self.filtre = str(parametres.get("filtre") or "").strip()
        self.source = parametres.get("source") or self.code
        self.correspondance = correspondance_des_parametres(parametres)

    @property
    def base(self) -> str:
        return f"https://{self.domaine}/api/explore/v2.1/catalog/datasets/{self.jeu}"

    def describe(self) -> Description:
        p = self.parametres
        return Description(
            code=self.code,
            nom=p.get("nom") or f"Jeu {self.jeu} ({self.domaine})",
            fournisseur=p.get("fournisseur") or self.domaine,
            nature="portail",
            url=p.get("page") or f"https://{self.domaine}/explore/dataset/{self.jeu}/",
            couverture=p.get("couverture", ""),
            frequence=p.get("frequence", "inconnue"),
            format="JSON (API Explore v2.1 d'OpenDataSoft)",
            fiabilite=p.get("fiabilite", "B"),
            conditions=("API ouverte, sans compte ; quota du portail annoncé dans l'en-tête "
                        "X-RateLimit-Limit (100 000 requêtes par jour sur les portails "
                        "départementaux). Une collecte : la fiche du jeu, puis un seul export "
                        "filtré par la zone ; une seconde au moins entre deux requêtes."),
        )

    def licence(self) -> Licence:
        return licence_depuis_texte(self.parametres.get("licence", ""))

    def _where(self, zone: Zone | None, depuis: str | None, types: dict) -> str:
        clauses = [self.filtre]
        if zone is not None:
            clauses.append(clause_zone(self.correspondance.champs.get("position"), zone))
        annee = self.correspondance.champs["annee"]
        clauses.append(clause_depuis(annee, types.get(annee) if isinstance(annee, str) else None,
                                     depuis))
        clauses = [c for c in clauses if c]
        if len(clauses) == 1:
            return clauses[0]
        return " and ".join(f"({c})" for c in clauses)

    def _obtenir(self, url: str, params: dict | None = None):
        try:
            return obtenir(url, params=params)
        except ErreurSource as exc:
            if "HTTP 404" in str(exc):
                raise ErreurSource(f"Jeu « {self.jeu} » introuvable sur {self.domaine} "
                                   f"(HTTP 404).") from exc
            if "HTTP 400" in str(exc):
                raise ErreurSource(f"Requête refusée par {self.domaine} (HTTP 400) : vérifier le "
                                   f"filtre « {self.filtre} » et la correspondance. {exc}") from exc
            raise

    def fetch(self, zone: Zone | None = None, depuis: str | None = None) -> Brut:
        reponse = self._obtenir(self.base)
        try:
            fiche = json.loads(reponse.contenu)
        except ValueError as exc:
            raise ErreurSource(f"Fiche du jeu {self.jeu} illisible.") from exc
        types = {c.get("name"): c.get("type") for c in fiche.get("fields", [])}
        self.correspondance.verifier_champs(types, self.jeu)
        where = self._where(zone, depuis, types)
        params = {"where": where} if where else {}
        fichiers = {"jeu.json": reponse.contenu}
        if self.mode == "export":
            r = self._obtenir(f"{self.base}/exports/json", params=params or None)
            fichiers["enregistrements.json"] = r.contenu
            nombre_enr = len(json.loads(r.contenu))
        else:
            decalage, page, total = 0, 0, None
            while total is None or decalage < total:
                if decalage + self.TAILLE_PAGE > self.PLAFOND_RECORDS:
                    raise ErreurSource(f"{self.jeu} : plus de {self.PLAFOND_RECORDS} "
                                       f"enregistrements ; passer en mode export ou filtrer.")
                r = self._obtenir(f"{self.base}/records", params={
                    **params, "limit": self.TAILLE_PAGE, "offset": decalage})
                contenu = json.loads(r.contenu)
                resultats = contenu.get("results") or []
                fichiers[f"enregistrements_{page:03d}.json"] = r.contenu
                total = int(contenu.get("total_count") or 0)
                decalage += len(resultats)
                page += 1
                if not resultats:
                    break
            nombre_enr = decalage
        metas = (fiche.get("metas") or {}).get("default") or {}
        return Brut(
            fichiers=fichiers,
            url=f"{self.base}/exports/json" if self.mode == "export" else f"{self.base}/records",
            recupere_le=maintenant(),
            meta={
                "domaine": self.domaine, "jeu": self.jeu, "mode": self.mode, "where": where,
                "zone": [zone.sud, zone.ouest, zone.nord, zone.est] if zone else None,
                "depuis": depuis, "enregistrements": nombre_enr,
                "licence_source": metas.get("license") or "",
                "modifie_le": metas.get("modified") or "",
            },
        )

    def normalize(self, brut: Brut) -> Lot:
        avertissements = []
        enregistrements = enregistrements_ods(brut.fichiers)
        if "jeu.json" in brut.fichiers:
            fiche = json.loads(brut.fichiers["jeu.json"])
            types = {c.get("name"): c.get("type") for c in fiche.get("fields", [])}
            self.correspondance.verifier_champs(types, self.jeu)
            metas = (fiche.get("metas") or {}).get("default") or {}
            avertissements += controle_licence(metas.get("license") or "", self.licence(),
                                               f"le portail {self.domaine}")
        elif enregistrements:
            # Sans la fiche, on vérifie au moins que chaque champ lu existe dans
            # un enregistrement : une faute de frappe ne doit pas passer pour
            # une absence de données.
            self.correspondance.verifier_champs(set().union(*enregistrements), self.jeu)
        compteurs = Counter()
        releves = [self.correspondance.lire(e, compteurs) for e in enregistrements]
        zone = Zone(*brut.meta["zone"]) if brut.meta.get("zone") else None
        lot = assembler(self.source, (r for r in releves if r), compteurs, zone,
                        brut.meta.get("depuis"))
        lot.avertissements[:0] = avertissements
        return lot
