# infratrafic/calculations/alternat.py
# Moteur de l'alternat à deux sens : à chaque pas, le réglage des feux
# (ou des piquets K10) fixe la capacité de chaque sens selon la demande
# des deux sens ; chaque sens a ensuite sa propre file.

from dataclasses import dataclass, field

from infratrafic.calculations.commun import DENSITE_CONGESTIONNEE
from infratrafic.calculations.file_attente import (
    ResultatsFile, debits_vehicules, demande_uvp, simuler_file,
)
from infratrafic.models.alternat import AlternatDeuxSens, VITESSE_SAS_KMH
from infratrafic.models.infrastructure import Infrastructure
from infratrafic.models.trafic import DonneesTrafic


@dataclass
class PasSens:
    temps_minutes:    int   = 0
    demande:          float = 0.0   # UVP/h
    capacite:         float = 0.0   # UVP/h
    stock:            float = 0.0   # UVP en attente d'un cycle sur l'autre
    file_fin_rouge_m: float = 0.0   # file visible en fin de rouge
    attente_rouge_s:  float = 0.0   # 0 hors alternat
    retard_s:         float = 0.0   # retard moyen d'un usager
    cycle_s:          float = 0.0   # 0 hors alternat

    def heure_formatee(self) -> str:
        return f"{self.temps_minutes // 60:02d}:{self.temps_minutes % 60:02d}"


@dataclass
class ResultatsAlternat:
    sens1:  list[PasSens] = field(default_factory=list)
    sens2:  list[PasSens] = field(default_factory=list)
    files:  tuple[ResultatsFile, ...] = ()
    gene_vehicules_heures: float = 0.0
    pas_minutes: int = 5

    def _pas(self, sens: int | None) -> list[PasSens]:
        if sens == 1:
            return self.sens1
        if sens == 2:
            return self.sens2
        return self.sens1 + self.sens2

    def file_max_m(self, sens: int | None = None) -> float:
        return max((p.file_fin_rouge_m for p in self._pas(sens)), default=0.0)

    def heure_file_max(self, sens: int) -> str:
        pas = self._pas(sens)
        return max(pas, key=lambda p: p.file_fin_rouge_m).heure_formatee()

    def retard_max_s(self, sens: int | None = None) -> float:
        return max((p.retard_s for p in self._pas(sens)), default=0.0)

    def attente_max_s(self) -> float:
        return max((p.attente_rouge_s for p in self._pas(None)), default=0.0)

    def saturation_max(self) -> float:
        return max(
            (p.demande / p.capacite for p in self._pas(None)
             if p.cycle_s > 0 and p.capacite > 0),
            default=0.0,
        )

    @property
    def file_non_resorbee(self) -> bool:
        return any(f.file_non_resorbee for f in self.files)


def retard_uniforme(cycle_s: float, vert_utile_s: float, saturation: float) -> float:
    """Retard moyen au feu en régime non saturé (s) : premier terme de
    Webster, repris par le HCM."""
    if cycle_s <= 0:
        return 0.0
    part_vert = vert_utile_s / cycle_s
    return 0.5 * cycle_s * (1 - part_vert) ** 2 / (1 - min(1.0, saturation) * part_vert)


def calculer_alternat(
    infrastructure:  Infrastructure,
    alternat:        AlternatDeuxSens,
    trafic_sens1:    DonneesTrafic,
    trafic_sens2:    DonneesTrafic,
    report:          bool = True,
    facteur_demande: float = 1.0,
) -> ResultatsAlternat:
    """
    infrastructure : la route bidirectionnelle, voies et capacité par sens.
    facteur_demande : multiplie les deux trafics (analyse de sensibilité).
    """
    demandes = (demande_uvp(trafic_sens1, facteur_demande),
                demande_uvp(trafic_sens2, facteur_demande))
    cap_nominale = float(infrastructure.capacite_theorique())

    reglages = {}

    def reglage(t: int):
        if t not in reglages:
            reglages[t] = (alternat.reglage(demandes[0](t), demandes[1](t))
                           if alternat.est_active(t) else None)
        return reglages[t]

    def capacite(sens: int):
        def c(t: int) -> float:
            r = reglage(t)
            if r is None:
                return cap_nominale
            return r.capacite1 if sens == 1 else r.capacite2
        return c

    files = tuple(
        simuler_file(demandes[i], capacite(i + 1), infrastructure.nombre_voies, report)
        for i in range(2)
    )

    # Temps perdu à traverser le sas à vitesse réduite (s)
    traversee = alternat.longueur_m * 3.6 * (
        1 / VITESSE_SAS_KMH - 1 / infrastructure.vitesse_libre
    )
    duree_pas_h = files[0].pas_minutes / 60.0

    resultats = ResultatsAlternat(files=files, pas_minutes=files[0].pas_minutes)
    for numero, (file_sens, trafic) in enumerate(
        zip(files, (trafic_sens1, trafic_sens2)), start=1,
    ):
        lignes = []
        vehicules = debits_vehicules(trafic, facteur_demande)
        for p in file_sens.pas_de_temps:
            r = reglage(p.temps_minutes)
            if r is None:
                ligne = PasSens(
                    temps_minutes    = p.temps_minutes,
                    demande          = p.demande,
                    capacite         = p.capacite,
                    stock            = p.stock,
                    file_fin_rouge_m = round(p.longueur * 1000, 1),
                    retard_s         = round(p.retard_min * 60, 1),
                )
            else:
                vert = r.vert_utile(numero)
                saturation = (p.demande - p.reporte) / p.capacite if p.capacite > 0 else 1.0
                retard = (retard_uniforme(r.cycle_s, vert, saturation)
                          + p.retard_min * 60 + traversee)
                arrivees_au_rouge = (p.demande - p.reporte) * (r.cycle_s - vert) / 3600
                ligne = PasSens(
                    temps_minutes    = p.temps_minutes,
                    demande          = p.demande,
                    capacite         = p.capacite,
                    stock            = p.stock,
                    file_fin_rouge_m = round(
                        1000 * (p.stock + arrivees_au_rouge)
                        / (DENSITE_CONGESTIONNEE * infrastructure.nombre_voies), 1),
                    attente_rouge_s  = round(r.attente1_s if numero == 1 else r.attente2_s, 1),
                    retard_s         = round(retard, 1),
                    cycle_s          = round(r.cycle_s, 1),
                )
            lignes.append(ligne)
            resultats.gene_vehicules_heures += (
                vehicules(p.temps_minutes) * duree_pas_h * ligne.retard_s / 3600
            )
        if numero == 1:
            resultats.sens1 = lignes
        else:
            resultats.sens2 = lignes

    resultats.gene_vehicules_heures = round(resultats.gene_vehicules_heures, 1)
    return resultats
