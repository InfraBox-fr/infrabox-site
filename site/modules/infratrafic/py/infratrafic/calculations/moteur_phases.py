# infratrafic/calculations/moteur_phases.py
# Moteur de calcul pour restrictions multi-phases temporelles.
# Basé sur le moteur simple — la seule différence est que la capacité
# résiduelle est déterminée dynamiquement selon la phase active.

from infratrafic.calculations.commun import (
    PAS_DE_TEMPS_MINUTES,
    DENSITE_CONGESTIONNEE,
    VITESSE_LIBRE_DEFAUT,
    VITESSE_CONGESTIONNEE_MIN,
    SEUIL_CONGESTION,
    SEUIL_REPORT_DEFAUT,
    COEFF_REPORT_MIN_DEFAUT,
    coefficient_report,
    debit_ecoulement_file,
    estimer_vitesse,
    interpoler_debit_uvp,
    longueur_file,
    vitesse_onde,
)
from infratrafic.models.infrastructure import Infrastructure
from infratrafic.models.restriction import PhasesTemporelles
from infratrafic.models.temps import heure_en_minutes
from infratrafic.models.trafic import DonneesTrafic
from infratrafic.models.resultats import ResultatsCalcul, PasDeTemps


class MoteurCalculPhases:
    """
    Moteur de calcul pour restrictions multi-phases temporelles.

    Principe :
    - À chaque pas de temps, on détermine la capacité active
      selon la phase en cours.
    - Si aucune phase n'est active, la capacité nominale s'applique.
    - Le stock se transfère naturellement entre les phases.
    - Comportement identique au moteur simple, seule la capacité varie
      (deux journées enchaînées, la seconde est restituée).
    """

    def __init__(
        self,
        infrastructure: Infrastructure,
        phases:         PhasesTemporelles,
        trafic:         DonneesTrafic,
    ) -> None:
        self.infrastructure = infrastructure
        self.phases         = phases
        self.trafic         = trafic

        self.pas_minutes:           int   = PAS_DE_TEMPS_MINUTES
        self.densite_congestionnee: float = DENSITE_CONGESTIONNEE
        self.vitesse_libre:         float = VITESSE_LIBRE_DEFAUT
        self.vitesse_cong_min:      float = VITESSE_CONGESTIONNEE_MIN
        self.seuil_report:          float = SEUIL_REPORT_DEFAUT
        self.coeff_report_min:      float = COEFF_REPORT_MIN_DEFAUT

    def calculer(self) -> ResultatsCalcul:
        """Lance le calcul complet sur 24h."""

        if self.phases.est_vide():
            raise ValueError("Aucune phase de restriction n'est définie.")

        infra          = self.infrastructure
        nb_voies       = infra.nombre_voies
        cap_nominale   = float(infra.capacite_theorique())
        w = vitesse_onde(infra.capacite_par_voie, self.vitesse_libre)

        # Pour l'isotrafic : on stocke le début et la fin de la première
        # et dernière phase active (compatibilité avec ResultatsCalcul)
        phases_triees  = self.phases.phases_actives_sur_journee()
        heure_debut_r  = heure_en_minutes(phases_triees[0].restriction.heure_debut)
        heure_fin_r    = heure_en_minutes(phases_triees[-1].restriction.heure_fin)

        resultats = ResultatsCalcul(
            capacite_nominale       = cap_nominale,
            capacite_residuelle     = float(phases_triees[0].capacite_residuelle(
                int(cap_nominale), infra.nombre_voies,
                infra.capacite_par_voie, infra.type_chaussee,
            )),
            heure_debut_restriction = heure_debut_r,
            heure_fin_restriction   = heure_fin_r,
            pas_minutes             = self.pas_minutes,
            vitesse_onde            = round(w, 1),
        )

        stock:      float = 0.0
        debit_file: float | None = None
        facteur:    float = self.pas_minutes / 60.0
        stocks_fin_jour: list[float] = []

        for jour in range(2):
            for t in range(0, 24 * 60, self.pas_minutes):

                # 1. Débit demandé, atténué par le report
                debit_brut    = interpoler_debit_uvp(self.trafic, t)
                coeff_report  = coefficient_report(
                    stock, self.seuil_report, self.coeff_report_min,
                )
                debit_demande = debit_brut * coeff_report

                # 2. Capacité active à cet instant
                restreint = self.phases.phase_active(t) is not None
                cap = self.phases.capacite_active(
                    t_minutes         = t,
                    capacite_nominale = cap_nominale,
                    nombre_voies      = infra.nombre_voies,
                    capacite_par_voie = infra.capacite_par_voie,
                    type_chaussee     = infra.type_chaussee,
                )

                # 3. Surplus et mise à jour du stock
                surplus = (debit_demande - cap) * facteur
                stock   = max(0.0, stock + surplus)

                # 4. Longueur du bouchon
                longueur = longueur_file(stock, nb_voies, self.densite_congestionnee)

                # 5. Vitesse estimée, au débit d'écoulement de la file
                debit_file = debit_ecoulement_file(debit_file, restreint, stock, cap)
                vitesse = estimer_vitesse(
                    stock, debit_demande, cap,
                    self.vitesse_libre, nb_voies, w, debit_file,
                    self.vitesse_cong_min,
                )

                if jour == 0:
                    continue
                resultats.pas_de_temps.append(PasDeTemps(
                    temps_minutes    = t,
                    debit_demande    = round(debit_brut, 1),
                    capacite         = round(cap, 1),
                    surplus          = round(max(0.0, surplus), 1),
                    stock            = round(stock, 1),
                    longueur_bouchon = round(longueur, 3),
                    vitesse_estimee  = round(vitesse, 1),
                    en_congestion    = stock > SEUIL_CONGESTION,
                    debit_reporte    = round(debit_brut - debit_demande, 1),
                ))
            stocks_fin_jour.append(stock)

        resultats.stock_report_veille = round(stocks_fin_jour[0], 1)
        resultats.file_non_resorbee = (
            stocks_fin_jour[1] > stocks_fin_jour[0] + SEUIL_CONGESTION
        )
        return resultats
