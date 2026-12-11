"""
contrat.py — contrat des adaptateurs de sources de trafic.

Repris de la plateforme d'agrégation patrimoniale (décisions 0004 « licences à
trois états » et 0014 « adaptateurs de sources ») :

    describe()             description et conditions de service (quotas,
                           User-Agent), distinctes de la licence ;
    licence()              obligatoire, vérifiée par un test ;
    fetch(zone, depuis)    rend le brut intégral, archivé avant toute lecture ;
    normalize(brut)        passe du brut au format pivot (pivot.Lot).

Une normalisation se rejoue sans retélécharger : elle ne lit que le brut.

Deux niveaux d'adaptateurs (cahier des charges § 4.1) : un adaptateur dédié
par grande source nationale, et des adaptateurs génériques par portail
(OpenDataSoft, ArcGIS…), paramétrés source par source par la correspondance
de leurs colonnes avec le format pivot.
"""

from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from math import cos, radians

from infratrafic_donnees.pivot import Lot

# ── Licences à trois états ────────────────────────────────────────────

OUI, NON, INCONNU = "oui", "non", "inconnu"
ETATS = (OUI, NON, INCONNU)


@dataclass(frozen=True)
class Licence:
    """Droits attachés à une source. Chaque droit vaut oui, non ou inconnu :
    « inconnu » n'est jamais lu comme « oui »."""
    code: str
    nom: str
    url: str = ""
    usage_commercial: str = INCONNU
    oeuvre_derivee: str = INCONNU
    redistribution: str = INCONNU
    attribution: str = INCONNU          # la citation de la source est-elle exigée ?
    partage_identique: str = INCONNU    # une base dérivée doit-elle garder la licence ?
    mention: str = ""                   # texte à reprendre dans la note de calcul

    def __post_init__(self):
        for nom in ("usage_commercial", "oeuvre_derivee", "redistribution",
                    "attribution", "partage_identique"):
            if getattr(self, nom) not in ETATS:
                raise ValueError(f"Licence {self.code} : {nom} doit valoir oui, non ou inconnu.")

    def en_dict(self) -> dict:
        return asdict(self)

    def usage_commercial_permis(self) -> bool:
        return self.usage_commercial == OUI


LICENCES: dict[str, Licence] = {
    "etalab-2.0": Licence(
        "etalab-2.0", "Licence Ouverte 2.0 (Etalab)",
        "https://www.etalab.gouv.fr/licence-ouverte-open-licence/",
        OUI, OUI, OUI, OUI, NON),
    "etalab-1.0": Licence(
        "etalab-1.0", "Licence Ouverte 1.0 (Etalab)",
        "https://www.etalab.gouv.fr/licence-ouverte-open-licence/",
        OUI, OUI, OUI, OUI, NON),
    "odbl-1.0": Licence(
        "odbl-1.0", "Open Database License (ODbL) 1.0",
        "https://opendatacommons.org/licenses/odbl/1-0/",
        OUI, OUI, OUI, OUI, OUI),
    "non-precisee": Licence(
        "non-precisee", "Licence non précisée", "",
        INCONNU, INCONNU, INCONNU, INCONNU, INCONNU),
}


def licence_depuis_texte(texte: str) -> Licence:
    """Licence reconnue dans un libellé libre (catalogue, fiche data.gouv.fr)."""
    t = (texte or "").lower().strip()
    if "odbl" in t or "open database" in t:
        return LICENCES["odbl-1.0"]
    # Codes de data.gouv.fr : « fr-lo » est la Licence Ouverte 1.0, « lov2 » la 2.0.
    if t == "fr-lo":
        return LICENCES["etalab-1.0"]
    if t == "lov2":
        return LICENCES["etalab-2.0"]
    if "ouverte" in t or "etalab" in t or "open licence" in t or "open license" in t:
        return LICENCES["etalab-1.0"] if ("1.0" in t or "v1" in t) else LICENCES["etalab-2.0"]
    return LICENCES["non-precisee"]


# ── Description d'une source ──────────────────────────────────────────

@dataclass
class Description:
    code: str                 # code de l'adaptateur, ex. « avatar »
    nom: str
    fournisseur: str
    nature: str               # api, fichier, portail
    url: str
    couverture: str           # « France, 22 gestionnaires », « Hérault »…
    frequence: str            # continue, mensuelle, annuelle…
    format: str               # JSON, CSV, shapefile…
    fiabilite: str = "B"      # A, B ou C, comme le recensement
    conditions: str = ""      # conditions de service : quotas, User-Agent…

    def en_dict(self) -> dict:
        return asdict(self)


# ── Zone de collecte ──────────────────────────────────────────────────

@dataclass(frozen=True)
class Zone:
    """Boîte englobante en WGS84 (degrés décimaux)."""
    sud: float
    ouest: float
    nord: float
    est: float

    @classmethod
    def autour(cls, latitude: float, longitude: float, rayon_km: float) -> "Zone":
        dlat = rayon_km / 111.32
        dlon = rayon_km / (111.32 * max(0.01, cos(radians(latitude))))
        return cls(latitude - dlat, longitude - dlon, latitude + dlat, longitude + dlon)

    def contient(self, latitude: float, longitude: float) -> bool:
        return self.sud <= latitude <= self.nord and self.ouest <= longitude <= self.est

    def en_texte(self) -> str:
        return f"{self.sud:.5f},{self.ouest:.5f},{self.nord:.5f},{self.est:.5f}"


# ── Brut récupéré ─────────────────────────────────────────────────────

@dataclass
class Brut:
    """Ce que fetch() a récupéré, tel quel : il est archivé avant d'être lu."""
    fichiers: dict[str, bytes]          # nom de fichier → contenu
    url: str = ""
    recupere_le: str = ""               # « AAAA-MM-JJ HH:MM:SS »
    meta: dict = field(default_factory=dict)


# ── Erreur ────────────────────────────────────────────────────────────

class ErreurSource(Exception):
    """Échec de collecte ou de lecture. reessayable dit si une nouvelle
    tentative plus tard a des chances d'aboutir (quota, panne passagère)."""

    def __init__(self, message: str, reessayable: bool = False, motif: str = ""):
        super().__init__(message)
        self.reessayable = reessayable
        # Raison courte, lisible par l'utilisateur (sans URL) ; le message
        # complet reste pour le journal et l'administrateur.
        self.motif = motif or message


# ── Adaptateur ────────────────────────────────────────────────────────

class Adaptateur(ABC):
    """Une source, ou une famille de sources (portail), paramétrée par
    `parametres` : identifiant du jeu, correspondance des colonnes…"""

    code: str = ""

    def __init__(self, **parametres):
        self.parametres = parametres

    @abstractmethod
    def describe(self) -> Description: ...

    @abstractmethod
    def licence(self) -> Licence: ...

    @abstractmethod
    def fetch(self, zone: Zone | None = None, depuis: str | None = None) -> Brut: ...

    @abstractmethod
    def normalize(self, brut: Brut) -> Lot: ...


REGISTRE: dict[str, type[Adaptateur]] = {}


def enregistrer(classe: type[Adaptateur]) -> type[Adaptateur]:
    """Décorateur : inscrit l'adaptateur sous son code."""
    if not classe.code:
        raise ValueError(f"{classe.__name__} : code d'adaptateur vide.")
    if classe.code in REGISTRE and REGISTRE[classe.code] is not classe:
        raise ValueError(f"Code d'adaptateur déjà pris : {classe.code}")
    REGISTRE[classe.code] = classe
    return classe


def adaptateur(code: str, **parametres) -> Adaptateur:
    """Instance de l'adaptateur inscrit sous `code`."""
    from infratrafic_donnees import adaptateurs   # noqa: F401  (remplit le registre)
    if code not in REGISTRE:
        raise ErreurSource(f"Aucun adaptateur « {code} ».")
    return REGISTRE[code](**parametres)
