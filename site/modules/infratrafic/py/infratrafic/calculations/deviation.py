# infratrafic/calculations/deviation.py
# Route barrée avec déviation (documentation/03_methodologie, § 6).
#
# Le trafic de l'axe fermé, ou la part qui ne se reporte pas plus loin,
# s'ajoute au trafic propre de l'itinéraire de déviation. On simule la
# file au point le plus contraint de cet itinéraire (souvent un
# carrefour), sens par sens, et on mesure :
#   - l'allongement de parcours des usagers déviés (km et minutes) ;
#   - le temps perdu par tous, par différence avec la journée sans
#     déviation, pour ne compter que la gêne due au chantier.

from dataclasses import dataclass, field
from datetime import time

from infratrafic.calculations.file_attente import (
    ResultatsFile, debits_vehicules, demande_uvp, simuler_file,
)
from infratrafic.models.temps import heure_en_minutes, plage_contient
from infratrafic.models.trafic import DonneesTrafic

# Capacité par sens d'une section de route bidirectionnelle, à défaut de
# point plus contraint (guide ARP 2022 : 2 000 UVP/h deux sens).
CAPACITE_SECTION_BIDIRECTIONNELLE: float = 1000.0


@dataclass
class Deviation:
    longueur_km:          float          # itinéraire de déviation
    vitesse_kmh:          float
    longueur_directe_km:  float          # itinéraire habituel, fermé
    vitesse_directe_kmh:  float
    capacite_point_critique: float = CAPACITE_SECTION_BIDIRECTIONNELLE  # UVP/h par sens
    part_deviee:          float = 1.0    # part du trafic fermé qui prend la déviation
    voies_point_critique: int   = 1
    libelle_point_critique: str = ""
    heure_debut:          time  = field(default_factory=lambda: time(8, 0))
    heure_fin:            time  = field(default_factory=lambda: time(17, 0))

    def est_active(self, t_minutes: int) -> bool:
        return plage_contient(
            heure_en_minutes(self.heure_debut),
            heure_en_minutes(self.heure_fin),
            t_minutes,
        )

    def allongement_km(self) -> float:
        return self.longueur_km - self.longueur_directe_km

    def allongement_min(self) -> float:
        """Temps de parcours en plus, hors attente au point critique."""
        return 60 * (self.longueur_km / self.vitesse_kmh
                     - self.longueur_directe_km / self.vitesse_directe_kmh)


@dataclass
class SensDeviation:
    file:          ResultatsFile    # au point critique, avec la déviation
    file_sans:     ResultatsFile    # même point, trafic propre seul
    vehicules_devies: float = 0.0   # sur la journée
    temps_perdu_h: float = 0.0      # véh·h, déviés et trafic propre
    km_en_plus:    float = 0.0      # véh·km

    def file_max_m(self) -> float:
        return self.file.longueur_max() * 1000

    def retard_max_min(self) -> float:
        return self.file.retard_max()

    def saturation_max(self) -> float:
        return self.file.saturation_max()


@dataclass
class ResultatsDeviation:
    sens: list[SensDeviation]
    allongement_km:  float
    allongement_min: float

    def file_max_m(self) -> float:
        return max(s.file_max_m() for s in self.sens)

    def temps_perdu_h(self) -> float:
        return sum(s.temps_perdu_h for s in self.sens)

    def vehicules_devies(self) -> float:
        return sum(s.vehicules_devies for s in self.sens)

    def km_en_plus(self) -> float:
        return sum(s.km_en_plus for s in self.sens)

    @property
    def file_non_resorbee(self) -> bool:
        return any(s.file.file_non_resorbee for s in self.sens)


def calculer_deviation(
    deviation:     Deviation,
    trafic_ferme:  list[DonneesTrafic],   # axe barré, un trafic par sens
    trafic_propre: list[DonneesTrafic],   # itinéraire de déviation, mêmes sens
    report:        bool = True,
    facteur_demande: float = 1.0,
) -> ResultatsDeviation:
    if len(trafic_ferme) != len(trafic_propre):
        raise ValueError("Il faut un trafic de déviation pour chaque sens de l'axe fermé.")

    capacite = lambda t: deviation.capacite_point_critique
    resultats = ResultatsDeviation(
        sens            = [],
        allongement_km  = round(deviation.allongement_km(), 2),
        allongement_min = round(deviation.allongement_min(), 1),
    )

    for ferme, propre in zip(trafic_ferme, trafic_propre):
        d_ferme  = demande_uvp(ferme, facteur_demande)
        d_propre = demande_uvp(propre, facteur_demande)

        def demande(t, d_ferme=d_ferme, d_propre=d_propre):
            devie = deviation.part_deviee * d_ferme(t) if deviation.est_active(t) else 0.0
            return d_propre(t) + devie

        avec = simuler_file(demande, capacite, deviation.voies_point_critique, report)
        sans = simuler_file(d_propre, capacite, deviation.voies_point_critique, report)

        sens = SensDeviation(file=avec, file_sans=sans)
        duree_pas_h = avec.pas_minutes / 60
        v_ferme = debits_vehicules(ferme, facteur_demande)
        v_propre = debits_vehicules(propre, facteur_demande)
        for p_avec, p_sans in zip(avec.pas_de_temps, sans.pas_de_temps):
            t = p_avec.temps_minutes
            devies = (deviation.part_deviee * v_ferme(t) * duree_pas_h
                      if deviation.est_active(t) else 0.0)
            propres = v_propre(t) * duree_pas_h
            attente_en_plus_h = max(0.0, p_avec.retard_min - p_sans.retard_min) / 60
            sens.vehicules_devies += devies
            sens.km_en_plus += devies * deviation.allongement_km()
            sens.temps_perdu_h += (
                devies * (deviation.allongement_min() / 60 + p_avec.retard_min / 60)
                + propres * attente_en_plus_h
            )
        sens.vehicules_devies = round(sens.vehicules_devies)
        sens.km_en_plus = round(sens.km_en_plus)
        sens.temps_perdu_h = round(sens.temps_perdu_h, 1)
        resultats.sens.append(sens)

    return resultats
