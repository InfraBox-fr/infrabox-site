# infratrafic/calculations/fenetre.py
# Fenêtre horaire recommandée : pour une intervention de durée donnée, on
# essaie chaque heure de début possible et on classe le résultat.
#
#   recommandé  : tous les critères sont tenus, même avec une demande
#                 majorée de la tolérance (10 % par défaut) ;
#   à la limite : tenus pour la demande prévue, plus avec la majoration ;
#   déconseillé : un critère est dépassé dès la demande prévue.
#
# Critères par défaut (documentation/03_methodologie, § 8) :
#   - la demande ne dépasse à aucun moment la capacité offerte (note
#     technique du 14 avril 2016, arrêtés permanents départementaux) ;
#   - la file reste sous 500 m (seuil du « bouchon » de Bison Futé) ;
#   - l'attente au rouge d'un alternat reste sous 150 s (Sétra, 2000) ;
#   - la file se résorbe d'un jour à l'autre.
# Les seuils de file et de retard n'ont pas de valeur nationale hors du
# réseau de l'État : ils sont réglables.

from dataclasses import dataclass, field, replace
from datetime import time
from typing import Callable

from infratrafic.calculations.alternat import calculer_alternat
from infratrafic.calculations.carrefour import ChantierCarrefour, calculer_carrefour
from infratrafic.calculations.deviation import Deviation, calculer_deviation
from infratrafic.calculations.moteur import MoteurCalcul
from infratrafic.models.alternat import AlternatDeuxSens
from infratrafic.models.infrastructure import Infrastructure
from infratrafic.models.restriction import Restriction
from infratrafic.models.trafic import DonneesTrafic


STATUTS: dict[str, str] = {
    "recommande":  "Recommandé",
    "limite":      "À la limite",
    "deconseille": "Déconseillé",
}


@dataclass
class Indicateurs:
    file_max_m:        float
    retard_max_min:    float
    saturation_max:    float = 0.0
    attente_max_s:     float = 0.0   # alternat seulement
    file_non_resorbee: bool  = False


@dataclass
class SeuilsFenetre:
    saturation_max:    float | None = 1.0
    file_max_m:        float | None = 500.0
    attente_max_s:     float | None = 150.0
    retard_max_min:    float | None = None
    tolerance_demande: float = 0.10


@dataclass
class CreneauEvalue:
    debut_minutes: int
    duree_minutes: int
    statut:        str
    indicateurs:   Indicateurs
    motifs:        list[str] = field(default_factory=list)

    def libelle(self) -> str:
        return f"{_hhmm(self.debut_minutes)} – {_hhmm(self.debut_minutes + self.duree_minutes)}"


def _hhmm(minutes: int) -> str:
    minutes %= 24 * 60
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def _heure(minutes: int) -> time:
    minutes %= 24 * 60
    return time(minutes // 60, minutes % 60)


def depassements(ind: Indicateurs, seuils: SeuilsFenetre) -> list[str]:
    motifs = []
    if seuils.saturation_max is not None and ind.saturation_max > seuils.saturation_max:
        motifs.append(f"demande supérieure à la capacité ({ind.saturation_max * 100:.0f} %)")
    if seuils.file_max_m is not None and ind.file_max_m > seuils.file_max_m:
        motifs.append(f"file de {ind.file_max_m:.0f} m (seuil {seuils.file_max_m:.0f} m)")
    if seuils.attente_max_s is not None and ind.attente_max_s > seuils.attente_max_s:
        motifs.append(f"attente au rouge de {ind.attente_max_s:.0f} s "
                      f"(seuil {seuils.attente_max_s:.0f} s)")
    if seuils.retard_max_min is not None and ind.retard_max_min > seuils.retard_max_min:
        motifs.append(f"retard de {ind.retard_max_min:.0f} min "
                      f"(seuil {seuils.retard_max_min:.0f} min)")
    if ind.file_non_resorbee:
        motifs.append("file qui ne se résorbe pas d'un jour à l'autre")
    return motifs


def evaluer_fenetres(
    simuler:       Callable[[int, int, float], Indicateurs],
    duree_minutes: int,
    seuils:        SeuilsFenetre | None = None,
    pas_minutes:   int = 30,
) -> list[CreneauEvalue]:
    """
    simuler(debut, duree, facteur_demande) calcule la journée avec la
    mesure posée de debut à debut + duree (minutes) et la demande
    multipliée par facteur_demande.
    """
    seuils = seuils or SeuilsFenetre()
    return [evaluer_creneau(simuler, debut, duree_minutes, seuils)
            for debut in range(0, 24 * 60, pas_minutes)]


def evaluer_creneau(
    simuler:       Callable[[int, int, float], Indicateurs],
    debut_minutes: int,
    duree_minutes: int,
    seuils:        SeuilsFenetre | None = None,
) -> CreneauEvalue:
    """Statut d'une seule heure de début (par exemple l'horaire demandé)."""
    seuils = seuils or SeuilsFenetre()
    ind = simuler(debut_minutes, duree_minutes, 1.0)
    motifs = depassements(ind, seuils)
    if motifs:
        statut = "deconseille"
    else:
        majore = depassements(
            simuler(debut_minutes, duree_minutes, 1.0 + seuils.tolerance_demande), seuils,
        )
        statut = "limite" if majore else "recommande"
        motifs = [f"avec {seuils.tolerance_demande * 100:.0f} % de trafic en plus : {m}"
                  for m in majore]
    return CreneauEvalue(debut_minutes, duree_minutes, statut, ind, motifs)


def plages_recommandees(creneaux: list[CreneauEvalue]) -> list[tuple[int, int]]:
    """
    Plages de travail continues (début, fin en minutes) obtenues en
    réunissant les heures de début recommandées qui se suivent, y compris
    d'un jour sur l'autre (22 h, 22 h 30 … 0 h 30 forment une seule plage).
    La fin dépasse 24 h quand le travail finit le lendemain ; une plage ne
    dépasse jamais 24 h. Toutes les heures recommandées : (0, 24 h).
    """
    jour = 24 * 60
    recommandes = [c for c in creneaux if c.statut == "recommande"]
    if not recommandes:
        return []
    if len(recommandes) == len(creneaux):
        return [(0, jour)]
    pas = creneaux[1].debut_minutes - creneaux[0].debut_minutes
    groupes: list[list[int]] = []          # [premier début, dernier début]
    for c in recommandes:
        if groupes and c.debut_minutes == groupes[-1][1] + pas:
            groupes[-1][1] = c.debut_minutes
        else:
            groupes.append([c.debut_minutes, c.debut_minutes])
    # Le groupe qui finit à la dernière heure de début se prolonge dans
    # celui qui commence à minuit.
    if (len(groupes) > 1 and groupes[0][0] == creneaux[0].debut_minutes
            and groupes[-1][1] + pas == creneaux[0].debut_minutes + jour):
        dernier = groupes.pop()
        groupes[0] = [dernier[0], groupes[0][1] + jour]
    duree = creneaux[0].duree_minutes
    return sorted((debut, min(fin + duree, debut + jour)) for debut, fin in groupes)


# ----------------------------------------------------------------------
# Scénarios : de quoi calculer une journée pour une heure de début donnée
# ----------------------------------------------------------------------

def trafic_multiplie(trafic: DonneesTrafic, facteur: float) -> DonneesTrafic:
    if facteur == 1.0:
        return trafic
    return replace(trafic, creneaux=[
        replace(c, debit=round(c.debit * facteur)) for c in trafic.creneaux
    ])


def scenario_restriction(
    infrastructure: Infrastructure,
    restriction:    Restriction,
    trafic:         DonneesTrafic,
    report:         bool = True,
) -> Callable[[int, int, float], Indicateurs]:
    """Mesure historique (neutralisation, largeur, basculement…)."""
    def simuler(debut: int, duree: int, facteur: float) -> Indicateurs:
        mesure = replace(restriction, heure_debut=_heure(debut),
                         heure_fin=_heure(debut + duree))
        moteur = MoteurCalcul(infrastructure, mesure, trafic_multiplie(trafic, facteur))
        moteur.vitesse_libre = infrastructure.vitesse_libre
        if not report:
            moteur.seuil_report = float("inf")
        res = moteur.calculer()
        actifs = [p for p in res.pas_de_temps if mesure.est_active(p.temps_minutes)]
        return Indicateurs(
            file_max_m        = res.longueur_max() * 1000,
            retard_max_min    = max((60 * p.stock / p.capacite
                                     for p in res.pas_de_temps if p.capacite > 0), default=0.0),
            saturation_max    = max((p.debit_demande / p.capacite
                                     for p in actifs if p.capacite > 0), default=0.0),
            file_non_resorbee = res.file_non_resorbee,
        )
    return simuler


def scenario_deviation(
    deviation:     Deviation,
    trafic_ferme:  list[DonneesTrafic],
    trafic_propre: list[DonneesTrafic],
    report:        bool = True,
) -> Callable[[int, int, float], Indicateurs]:
    """Route barrée : critères appliqués au point critique de la déviation."""
    def simuler(debut: int, duree: int, facteur: float) -> Indicateurs:
        mesure = replace(deviation, heure_debut=_heure(debut),
                         heure_fin=_heure(debut + duree))
        res = calculer_deviation(mesure, trafic_ferme, trafic_propre, report, facteur)
        return Indicateurs(
            file_max_m        = res.file_max_m(),
            retard_max_min    = max(s.retard_max_min() for s in res.sens) + max(0.0, res.allongement_min),
            saturation_max    = max(s.saturation_max() for s in res.sens),
            file_non_resorbee = res.file_non_resorbee,
        )
    return simuler


def scenario_carrefour(
    chantier: ChantierCarrefour,
    trafic:   DonneesTrafic,
    report:   bool = True,
) -> Callable[[int, int, float], Indicateurs]:
    def simuler(debut: int, duree: int, facteur: float) -> Indicateurs:
        mesure = replace(chantier, heure_debut=_heure(debut),
                         heure_fin=_heure(debut + duree))
        res = calculer_carrefour(mesure, trafic, report, facteur)
        actifs = [p for p in res.pas_de_temps if mesure.est_active(p.temps_minutes)]
        return Indicateurs(
            file_max_m        = res.longueur_max() * 1000,
            retard_max_min    = res.retard_max(),
            saturation_max    = max((p.saturation for p in actifs), default=0.0),
            file_non_resorbee = res.file_non_resorbee,
        )
    return simuler


def scenario_alternat(
    infrastructure: Infrastructure,
    alternat:       AlternatDeuxSens,
    trafic_sens1:   DonneesTrafic,
    trafic_sens2:   DonneesTrafic,
    report:         bool = True,
) -> Callable[[int, int, float], Indicateurs]:
    def simuler(debut: int, duree: int, facteur: float) -> Indicateurs:
        mesure = replace(alternat, heure_debut=_heure(debut),
                         heure_fin=_heure(debut + duree))
        res = calculer_alternat(infrastructure, mesure, trafic_sens1,
                                trafic_sens2, report, facteur)
        return Indicateurs(
            file_max_m        = res.file_max_m(),
            retard_max_min    = res.retard_max_s() / 60,
            saturation_max    = res.saturation_max(),
            attente_max_s     = res.attente_max_s(),
            file_non_resorbee = res.file_non_resorbee,
        )
    return simuler
