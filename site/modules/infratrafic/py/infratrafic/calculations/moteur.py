# infratrafic/calculations/moteur.py
# Moteur de calcul de congestion par méthode des débits cumulés.
# Approche macroscopique simplifiée — calculs en UVP.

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
from infratrafic.models.restriction import Restriction
from infratrafic.models.temps import heure_en_minutes
from infratrafic.models.trafic import DonneesTrafic
from infratrafic.models.resultats import ResultatsCalcul, PasDeTemps


class MoteurCalcul:
    """
    Moteur de calcul de congestion par méthode des débits cumulés.

    Tous les débits et capacités sont traités en UVP/h en interne.
    La demande, saisie en véh/h, est convertie avec le taux PL du
    créneau et le coefficient UVP de l'étape 3 ; les capacités sont
    des UVP/h.

    Le calcul enchaîne deux journées identiques et restitue la seconde :
    la file d'un chantier qui passe minuit est ainsi conservée.

    Pour chaque pas de temps de 5 minutes, le moteur :
    1. Lit le débit demandé en UVP/h et le convertit sur le pas
    2. Compare à la capacité disponible (nominale ou résiduelle)
    3. Calcule le surplus ou le déficit en UVP
    4. Met à jour le stock de véhicules accumulés
    5. Convertit le stock en longueur de bouchon
    6. Estime la vitesse moyenne (ondes cinématiques dans la file)
    """

    def __init__(
        self,
        infrastructure: Infrastructure,
        restriction:    Restriction,
        trafic:         DonneesTrafic,
    ) -> None:
        self.infrastructure = infrastructure
        self.restriction    = restriction
        self.trafic         = trafic

        # Paramètres configurables
        self.pas_minutes:            int   = PAS_DE_TEMPS_MINUTES
        self.densite_congestionnee:  float = DENSITE_CONGESTIONNEE
        self.vitesse_libre:          float = VITESSE_LIBRE_DEFAUT
        self.vitesse_congestion_min: float = VITESSE_CONGESTIONNEE_MIN
        self.seuil_report:           float = SEUIL_REPORT_DEFAUT
        self.coeff_report_min:       float = COEFF_REPORT_MIN_DEFAUT

    def calculer(self) -> ResultatsCalcul:
        """Lance le calcul complet sur 24h et retourne les résultats."""

        infra          = self.infrastructure
        nb_voies       = infra.nombre_voies
        cap_nominale   = float(infra.capacite_theorique())
        cap_residuelle = self._capacite_residuelle()
        w = vitesse_onde(infra.capacite_par_voie, self.vitesse_libre)

        resultats = ResultatsCalcul(
            capacite_nominale       = cap_nominale,
            capacite_residuelle     = cap_residuelle,
            heure_debut_restriction = heure_en_minutes(self.restriction.heure_debut),
            heure_fin_restriction   = heure_en_minutes(self.restriction.heure_fin),
            pas_minutes             = self.pas_minutes,
            vitesse_onde            = round(w, 1),
        )

        stock_actuel:  float = 0.0
        debit_file:    float | None = None
        facteur_temps: float = self.pas_minutes / 60.0
        stocks_fin_jour: list[float] = []

        for jour in range(2):
            for t in range(0, 24 * 60, self.pas_minutes):

                # 1. Débit demandé en UVP/h, atténué par le report
                debit_demande_brut = interpoler_debit_uvp(self.trafic, t)
                coeff_report = coefficient_report(
                    stock_actuel, self.seuil_report, self.coeff_report_min,
                )
                debit_demande = debit_demande_brut * coeff_report

                # 2. Conversion sur le pas de temps
                uvp_demandes = debit_demande * facteur_temps

                # 3. Capacité disponible
                restreint   = self.restriction.est_active(t)
                capacite    = cap_residuelle if restreint else cap_nominale
                uvp_ecoules = capacite * facteur_temps

                # 4. Surplus ou déficit, mise à jour du stock
                surplus = uvp_demandes - uvp_ecoules
                stock_actuel = max(0.0, stock_actuel + surplus)

                # 5. Longueur de bouchon
                longueur = longueur_file(
                    stock_actuel, nb_voies, self.densite_congestionnee,
                )

                # 6. Vitesse estimée, au débit d'écoulement de la file
                debit_file = debit_ecoulement_file(
                    debit_file, restreint, stock_actuel, capacite,
                )
                vitesse = estimer_vitesse(
                    stock_actuel, debit_demande, capacite,
                    self.vitesse_libre, nb_voies, w, debit_file,
                    self.vitesse_congestion_min,
                )

                if jour == 0:
                    continue
                resultats.pas_de_temps.append(PasDeTemps(
                    temps_minutes    = t,
                    debit_demande    = round(debit_demande_brut, 1),
                    capacite         = round(capacite, 1),
                    surplus          = round(max(0.0, surplus), 1),
                    stock            = round(stock_actuel, 1),
                    longueur_bouchon = round(longueur, 3),
                    vitesse_estimee  = round(vitesse, 1),
                    en_congestion    = stock_actuel > SEUIL_CONGESTION,
                    debit_reporte    = round(debit_demande_brut - debit_demande, 1),
                ))
            stocks_fin_jour.append(stock_actuel)

        resultats.stock_report_veille = round(stocks_fin_jour[0], 1)
        resultats.file_non_resorbee = (
            stocks_fin_jour[1] > stocks_fin_jour[0] + SEUIL_CONGESTION
        )
        return resultats

    # ------------------------------------------------------------------
    # Méthodes internes
    # ------------------------------------------------------------------

    def _capacite_residuelle(self) -> float:
        """Retourne la capacité résiduelle pendant la restriction (UVP/h)."""
        return float(self.restriction.calculer_capacite_residuelle(
            capacite_theorique = self.infrastructure.capacite_theorique(),
            nombre_voies       = self.infrastructure.nombre_voies,
            capacite_par_voie  = self.infrastructure.capacite_par_voie,
            type_chaussee      = self.infrastructure.type_chaussee,
        ))

    def _capacite_a_linstant(self, t: int) -> float:
        """
        Retourne la capacité disponible au temps t (UVP/h) :
        capacité résiduelle pendant la restriction, nominale en dehors.
        """
        if self.restriction.est_active(t):
            return self._capacite_residuelle()
        return float(self.infrastructure.capacite_theorique())
