# infratrafic/calculations/file_attente.py
# File d'attente à un goulot, par la méthode des débits cumulés, pour une
# demande et une capacité qui varient dans la journée. Socle commun des
# mesures propres aux collectivités (alternat à deux sens, déviation,
# carrefour à feux) ; mêmes conventions que les moteurs historiques :
# pas de 5 minutes, deux journées enchaînées dont la seconde est
# restituée, report d'itinéraire progressif, longueur de file à 7,5 m par
# UVP et par voie.

from dataclasses import dataclass, field
from typing import Callable

from infratrafic.calculations.commun import (
    DENSITE_CONGESTIONNEE,
    PAS_DE_TEMPS_MINUTES,
    SEUIL_CONGESTION,
    SEUIL_REPORT_DEFAUT,
    COEFF_REPORT_MIN_DEFAUT,
    coefficient_report,
    longueur_file,
)
from infratrafic.models.temps import duree_plage_minutes, heure_en_minutes
from infratrafic.models.trafic import DonneesTrafic


@dataclass
class PasFile:
    temps_minutes: int   = 0
    demande:       float = 0.0   # UVP/h, avant report d'itinéraire
    reporte:       float = 0.0   # UVP/h détournés par le report
    capacite:      float = 0.0   # UVP/h
    stock:         float = 0.0   # UVP en attente (file résiduelle)
    longueur:      float = 0.0   # km
    retard_min:    float = 0.0   # attente d'un usager qui arrive (min)

    @property
    def saturation(self) -> float:
        return self.demande / self.capacite if self.capacite > 0 else float("inf")

    @property
    def en_congestion(self) -> bool:
        return self.stock > SEUIL_CONGESTION

    def heure_formatee(self) -> str:
        return f"{self.temps_minutes // 60:02d}:{self.temps_minutes % 60:02d}"


@dataclass
class ResultatsFile:
    pas_de_temps:        list[PasFile] = field(default_factory=list)
    pas_minutes:         int   = PAS_DE_TEMPS_MINUTES
    stock_report_veille: float = 0.0
    file_non_resorbee:   bool  = False

    def longueur_max(self) -> float:
        return max((p.longueur for p in self.pas_de_temps), default=0.0)

    def retard_max(self) -> float:
        return max((p.retard_min for p in self.pas_de_temps), default=0.0)

    def saturation_max(self) -> float:
        return max((p.saturation for p in self.pas_de_temps), default=0.0)

    def duree_congestion_minutes(self) -> int:
        return sum(self.pas_minutes for p in self.pas_de_temps if p.en_congestion)

    def gene_uvp_heures(self) -> float:
        """Temps perdu par l'ensemble des usagers dans la file : aire entre
        les courbes cumulées, Σ stock × durée du pas (UVP·h)."""
        return sum(p.stock for p in self.pas_de_temps) * self.pas_minutes / 60.0


def simuler_file(
    demande:   Callable[[int], float],
    capacite:  Callable[[int], float],
    nb_voies:  int = 1,
    report:    bool = True,
    seuil_report:     float = SEUIL_REPORT_DEFAUT,
    coeff_report_min: float = COEFF_REPORT_MIN_DEFAUT,
    pas_minutes:      int = PAS_DE_TEMPS_MINUTES,
    densite:          float = DENSITE_CONGESTIONNEE,
) -> ResultatsFile:
    """
    demande(t) et capacite(t) : UVP/h à la minute t de la journée.
    Le retard est celui d'un usager qui arrive en queue de file, servi
    dans l'ordre d'arrivée : stock / capacité.
    """
    resultats = ResultatsFile(pas_minutes=pas_minutes)
    stock = 0.0
    facteur = pas_minutes / 60.0
    stocks_fin_jour = []

    for jour in range(2):
        for t in range(0, 24 * 60, pas_minutes):
            brut = demande(t)
            coeff = (coefficient_report(stock, seuil_report, coeff_report_min)
                     if report else 1.0)
            cap = capacite(t)
            stock = max(0.0, stock + (brut * coeff - cap) * facteur)
            if jour == 0:
                continue
            resultats.pas_de_temps.append(PasFile(
                temps_minutes = t,
                demande       = round(brut, 1),
                reporte       = round(brut * (1.0 - coeff), 1),
                capacite      = round(cap, 1),
                stock         = round(stock, 1),
                longueur      = round(longueur_file(stock, nb_voies, densite), 3),
                retard_min    = round(60.0 * stock / cap, 1) if cap > 0 else float("inf"),
            ))
        stocks_fin_jour.append(stock)

    resultats.stock_report_veille = round(stocks_fin_jour[0], 1)
    resultats.file_non_resorbee = stocks_fin_jour[1] > stocks_fin_jour[0] + SEUIL_CONGESTION
    return resultats


def _par_minute(trafic: DonneesTrafic, valeur: Callable) -> list[float]:
    """Valeur du créneau qui couvre chaque minute de la journée : le premier
    créneau qui couvre une minute l'emporte, 0 hors créneaux. Même résultat
    qu'un parcours des créneaux à chaque instant, calculé une fois pour
    toutes : la fenêtre horaire enchaîne une centaine de simulations."""
    table: list[float | None] = [None] * (24 * 60)
    for creneau in trafic.creneaux:
        debut = heure_en_minutes(creneau.heure_debut)
        duree = duree_plage_minutes(debut, heure_en_minutes(creneau.heure_fin))
        v = valeur(creneau)
        for k in range(duree):
            minute = (debut + k) % (24 * 60)
            if table[minute] is None:
                table[minute] = v
    return [0.0 if v is None else float(v) for v in table]


def demande_uvp(trafic: DonneesTrafic, facteur: float = 1.0) -> Callable[[int], float]:
    """Demande en UVP/h du créneau qui couvre t, multipliée par facteur
    (analyse de sensibilité). 0 hors créneaux."""
    table = _par_minute(trafic, lambda c: c.debit_uvp(trafic.taux_pl, trafic.coeff_uvp_pl))
    return lambda t: facteur * table[t % (24 * 60)]


def debits_vehicules(trafic: DonneesTrafic, facteur: float = 1.0) -> Callable[[int], float]:
    """Débit en véh/h du créneau qui couvre t, pour des appels répétés."""
    table = _par_minute(trafic, lambda c: c.debit)
    return lambda t: facteur * table[t % (24 * 60)]


def debit_vehicules(trafic: DonneesTrafic, t: int, facteur: float = 1.0) -> float:
    """Débit en véh/h du créneau qui couvre t (appel isolé)."""
    for creneau in trafic.creneaux:
        if creneau.contient(t):
            return facteur * creneau.debit
    return 0.0
