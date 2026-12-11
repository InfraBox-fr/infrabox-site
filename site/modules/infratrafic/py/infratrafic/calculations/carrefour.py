# infratrafic/calculations/carrefour.py
# Chantier dans un carrefour à feux (documentation/03_methodologie, § 7).
#
# Capacité d'une branche = débit de saturation × voies × vert utile / cycle
# (Cerema, DTer Méditerranée, fiche n° 02, octobre 2016). Le chantier
# réduit le nombre de voies, le vert, ou le débit de saturation (voies
# rétrécies, girations difficiles).

from dataclasses import dataclass, field
from datetime import time

from infratrafic.calculations.file_attente import (
    ResultatsFile, demande_uvp, simuler_file,
)
from infratrafic.models.temps import heure_en_minutes, plage_contient
from infratrafic.models.trafic import DonneesTrafic

# Débits de saturation retenus par les gestionnaires, en UVP/h de vert
# par voie, selon l'environnement (Cerema 2016, bas des fourchettes).
DEBITS_SATURATION: dict[str, float] = {
    "peu_urbain":  1800.0,   # voies larges, approche à 50 km/h ou plus
    "urbain":      1500.0,   # urbain, voie large
    "tres_urbain": 1000.0,   # approche sous 50 km/h
}

# Attente maximale au feu admise pour un usager (IISR, 6e partie).
ATTENTE_MAX_FEU_S: float = 120.0


@dataclass
class BrancheCarrefour:
    voies:          int   = 1
    vert_utile_s:   float = 30.0
    cycle_s:        float = 80.0
    environnement:  str   = "urbain"
    debit_saturation: float | None = None   # remplace la valeur d'environnement

    def saturation_par_voie(self) -> float:
        if self.debit_saturation is not None:
            return self.debit_saturation
        return DEBITS_SATURATION[self.environnement]

    def capacite(self) -> float:
        """UVP/h."""
        return self.saturation_par_voie() * self.voies * self.vert_utile_s / self.cycle_s

    def attente_rouge_s(self) -> float:
        return self.cycle_s - self.vert_utile_s


@dataclass
class ChantierCarrefour:
    branche_normale:  BrancheCarrefour
    branche_chantier: BrancheCarrefour
    heure_debut:      time = field(default_factory=lambda: time(8, 0))
    heure_fin:        time = field(default_factory=lambda: time(17, 0))

    def est_active(self, t_minutes: int) -> bool:
        return plage_contient(
            heure_en_minutes(self.heure_debut),
            heure_en_minutes(self.heure_fin),
            t_minutes,
        )

    def avertissements(self) -> list[str]:
        attente = self.branche_chantier.attente_rouge_s()
        if attente > ATTENTE_MAX_FEU_S:
            return [
                f"Attente au rouge de {attente:.0f} s pendant le chantier : au-delà "
                f"des 120 s admises au feu (IISR, 6e partie)."
            ]
        return []


def calculer_carrefour(
    chantier: ChantierCarrefour,
    trafic:   DonneesTrafic,
    report:   bool = True,
    facteur_demande: float = 1.0,
) -> ResultatsFile:
    """File sur la branche du carrefour touchée par le chantier."""
    cap_normale  = chantier.branche_normale.capacite()
    cap_chantier = chantier.branche_chantier.capacite()

    def capacite(t: int) -> float:
        return cap_chantier if chantier.est_active(t) else cap_normale

    return simuler_file(
        demande_uvp(trafic, facteur_demande), capacite,
        chantier.branche_normale.voies, report,
    )
