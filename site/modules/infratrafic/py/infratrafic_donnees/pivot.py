"""
pivot.py — format pivot des données de trafic (cahier des charges § 4.1).

Toutes les sources, quel que soit leur format, sont ramenées à trois objets :

- Station        un point de comptage (ou une section), un sens ou les deux ;
- Mesure         une valeur datée : TMJA d'une année, débit d'une heure… ;
- ProfilHoraire  24 débits horaires moyens d'un type de jour, par sens,
                 avec la part de PL de chaque heure quand elle est connue.

Conventions :
- positions en WGS84, degrés décimaux ;
- débits en véhicules (jamais en UVP : la conversion se fait au calcul) ;
- parts de PL en fraction (0,06 pour 6 %) ;
- sens : « 1 » ou « 2 » quand la source les distingue, « deux_sens » pour un
  cumul, vide si inconnu ; le libellé lisible du sens va dans `libelle_sens`.
"""

from dataclasses import asdict, dataclass, field

GRANDEURS: dict[str, str] = {
    "tmja": "trafic moyen journalier annuel (véh/j)",
    "tmjo": "trafic moyen des jours ouvrés (véh/j)",
    "tmjm": "trafic moyen journalier d'un mois (véh/j), période « AAAA-MM »",
    "tmja_pl": "trafic moyen journalier annuel des PL (véh/j)",
    "pct_pl": "part de poids lourds (fraction)",
    "debit_jour": "débit d'un jour (véh/j)",
    "debit_heure": "débit d'une heure (véh/h)",
    "debit_heure_pl": "débit PL d'une heure (véh/h)",
}

PERIODES = ("annee", "mois", "jour", "heure")

TYPES_JOUR: dict[str, str] = {
    "jo": "jours ouvrés (lundi à vendredi hors fériés)",
    "sa": "samedis",
    "di": "dimanches et jours fériés",
    "tous": "tous les jours",
}

TYPES_RESEAU: dict[str, str] = {
    "autoroute_concedee": "Autoroute concédée",
    "national": "Réseau national non concédé",
    "departemental": "Réseau départemental",
    "communal": "Voirie communale ou métropolitaine",
    "inconnu": "Non précisé",
}


@dataclass
class Station:
    source: str                     # code de la source (ligne du catalogue)
    identifiant: str                # unique dans la source
    nom: str = ""
    latitude: float | None = None
    longitude: float | None = None
    axe: str = ""                   # « RD 412 », « A7 », « Rue de la Paix »
    pr: str = ""                    # « 12+300 »
    sens: str = ""                  # « 1 », « 2 », « deux_sens » ou vide
    libelle_sens: str = ""          # « vers Lyon »
    gestionnaire: str = ""
    type_reseau: str = "inconnu"    # clé de TYPES_RESEAU
    commune: str = ""
    departement: str = ""           # code « 13 », « 2A », « 974 »
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        if not self.identifiant:
            raise ValueError("Station sans identifiant.")
        if self.type_reseau not in TYPES_RESEAU:
            self.type_reseau = "inconnu"
        for nom, borne in (("latitude", 90), ("longitude", 180)):
            v = getattr(self, nom)
            if v is not None and not -borne <= v <= borne:
                raise ValueError(f"Station {self.identifiant} : {nom} hors bornes ({v}).")

    def en_dict(self) -> dict:
        return asdict(self)


@dataclass
class Mesure:
    station: str                    # identifiant de la station dans la source
    grandeur: str                   # clé de GRANDEURS
    periode_type: str               # clé de PERIODES
    periode: str                    # « 2024 », « 2024-05 », « 2024-05-14 », « 2024-05-14T08 »
    valeur: float
    sens: str = ""                  # vide : celui de la station
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        if self.grandeur not in GRANDEURS:
            raise ValueError(f"Grandeur inconnue : {self.grandeur}")
        if self.periode_type not in PERIODES:
            raise ValueError(f"Type de période inconnu : {self.periode_type}")

    def en_dict(self) -> dict:
        return asdict(self)


@dataclass
class ProfilHoraire:
    station: str                    # identifiant de la station dans la source
    type_jour: str                  # clé de TYPES_JOUR
    debut: str                      # période d'observation, dates ISO
    fin: str
    debits: list[float]             # 24 valeurs, véh/h moyens, de 0 h à 23 h
    pl: list[float | None] = field(default_factory=lambda: [None] * 24)
    jours: int = 0                  # nombre de jours observés
    sens: str = ""

    def __post_init__(self):
        if self.type_jour not in TYPES_JOUR:
            raise ValueError(f"Type de jour inconnu : {self.type_jour}")
        if len(self.debits) != 24 or len(self.pl) != 24:
            raise ValueError("Un profil horaire compte 24 valeurs.")

    def total(self) -> float:
        return sum(self.debits)

    def en_dict(self) -> dict:
        return asdict(self)


@dataclass
class Lot:
    """Résultat d'une normalisation."""
    stations: list[Station] = field(default_factory=list)
    mesures: list[Mesure] = field(default_factory=list)
    profils: list[ProfilHoraire] = field(default_factory=list)
    avertissements: list[str] = field(default_factory=list)
