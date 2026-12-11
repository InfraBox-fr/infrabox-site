# infratrafic/calculations/moteur_serie.py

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
    stock_pour_longueur,
    vitesse_onde,
)
from infratrafic.models.infrastructure import Infrastructure
from infratrafic.models.restriction import RestrictionSerie
from infratrafic.models.temps import heure_en_minutes
from infratrafic.models.trafic import DonneesTrafic
from infratrafic.models.resultats import ResultatsCalculSerie, PasDeTempsSerie


class MoteurCalculSerie:
    """
    Moteur de calcul pour deux goulots en série.

    Convention métier (sens de circulation A → B) :
      A →→→ [Restriction AMONT] ---- distance_km ---- [Restriction AVAL] →→→ B
             rencontrée en 1er                          rencontrée en 2nd

    Le bouchon de la restriction aval remonte vers la restriction amont.

    Deux états :
      SÉPARÉ   : deux bouchons indépendants
      FUSIONNÉ : un seul bouchon piloté par la capacité de la
                 restriction aval, stock porté par le bouchon aval

    Transitions :
      SÉPARÉ → FUSIONNÉ : longueur_aval > distance_km. Le goulot amont
        est alors pris dans la file aval, qu'il ait ou non sa propre
        file : stock_aval += stock_amont ; stock_amont = 0
      FUSIONNÉ → SÉPARÉ : au premier pas où une restriction est levée
        ou résorption spontanée (longueur_aval < distance_km)

    Comme le moteur simple, le calcul enchaîne deux journées et
    restitue la seconde.
    """

    def __init__(
        self,
        infrastructure:    Infrastructure,
        restriction_serie: RestrictionSerie,
        trafic:            DonneesTrafic,
    ) -> None:
        self.infrastructure    = infrastructure
        self.restriction_serie = restriction_serie
        self.trafic            = trafic
        self.pas_minutes:           int   = PAS_DE_TEMPS_MINUTES
        self.densite_congestionnee: float = DENSITE_CONGESTIONNEE
        self.vitesse_libre:         float = VITESSE_LIBRE_DEFAUT
        self.vitesse_cong_min:      float = VITESSE_CONGESTIONNEE_MIN
        self.seuil_report:          float = SEUIL_REPORT_DEFAUT
        self.coeff_report_min:      float = COEFF_REPORT_MIN_DEFAUT

    def calculer(self) -> ResultatsCalculSerie:

        infra   = self.infrastructure
        n       = infra.nombre_voies
        v_libre = self.vitesse_libre
        r_amont = self.restriction_serie.restriction_amont
        r_aval  = self.restriction_serie.restriction_aval
        dist_km = self.restriction_serie.distance_km

        cap_nominale  = float(infra.capacite_theorique())
        cap_res_amont = float(r_amont.calculer_capacite_residuelle(
            cap_nominale, infra.nombre_voies,
            infra.capacite_par_voie, infra.type_chaussee,
        ))
        cap_res_aval  = float(r_aval.calculer_capacite_residuelle(
            cap_nominale, infra.nombre_voies,
            infra.capacite_par_voie, infra.type_chaussee,
        ))
        w = vitesse_onde(infra.capacite_par_voie, v_libre)
        densite = self.densite_congestionnee

        def longueur(stock):
            return longueur_file(stock, n, densite)

        def vitesse(stock, debit_amont, capacite, debit_file):
            return estimer_vitesse(
                stock, debit_amont, capacite, v_libre, n, w, debit_file,
                self.vitesse_cong_min,
            )

        resultats = ResultatsCalculSerie(
            capacite_nominale         = cap_nominale,
            capacite_residuelle_amont = cap_res_amont,
            capacite_residuelle_aval  = cap_res_aval,
            distance_entre_goulots    = dist_km,
            pas_minutes               = self.pas_minutes,
            heure_debut_amont         = heure_en_minutes(r_amont.heure_debut),
            heure_fin_amont           = heure_en_minutes(r_amont.heure_fin),
            heure_debut_aval          = heure_en_minutes(r_aval.heure_debut),
            heure_fin_aval            = heure_en_minutes(r_aval.heure_fin),
            vitesse_onde              = round(w, 1),
        )

        stock_amont:          float = 0.0
        stock_aval:           float = 0.0
        fusionne:             bool  = False
        r_amont_active_prec:  bool  = False
        r_aval_active_prec:   bool  = False
        file_amont:           float | None = None   # débit d'écoulement mémorisé
        file_aval:            float | None = None
        facteur = self.pas_minutes / 60.0
        stocks_fin_jour: list[float] = []

        for jour in range(2):
            for t in range(0, 24 * 60, self.pas_minutes):

                # ------------------------------------------------------
                # 1. Débit demandé, atténué par le report
                # ------------------------------------------------------
                debit_brut    = interpoler_debit_uvp(self.trafic, t)
                coeff_report  = coefficient_report(
                    stock_amont + stock_aval,
                    self.seuil_report, self.coeff_report_min,
                )
                debit_demande = debit_brut * coeff_report

                # ------------------------------------------------------
                # 2. Capacités et états actifs
                # ------------------------------------------------------
                r_amont_active = r_amont.est_active(t)
                r_aval_active  = r_aval.est_active(t)
                cap_amont      = cap_res_amont if r_amont_active else cap_nominale
                cap_aval       = cap_res_aval  if r_aval_active  else cap_nominale

                # Détection des levées de restrictions (transition actif → inactif)
                levee_amont = r_amont_active_prec and not r_amont_active
                levee_aval  = r_aval_active_prec  and not r_aval_active

                # ------------------------------------------------------
                # 3. Calcul selon l'état
                # ------------------------------------------------------

                if not fusionne:
                    # ==================================================
                    # ÉTAT SÉPARÉ
                    # ==================================================

                    # Restriction amont (rencontrée en premier)
                    stock_amont = max(0.0, stock_amont + (debit_demande - cap_amont) * facteur)
                    file_amont  = debit_ecoulement_file(
                        file_amont, r_amont_active, stock_amont, cap_amont,
                    )

                    # Débit entrant sur la restriction aval
                    if stock_amont > 0:
                        debit_entrant_aval = cap_amont
                    else:
                        debit_entrant_aval = min(debit_demande, cap_amont)

                    # Restriction aval (rencontrée en second)
                    stock_aval = max(0.0, stock_aval + (debit_entrant_aval - cap_aval) * facteur)
                    file_aval  = debit_ecoulement_file(
                        file_aval, r_aval_active, stock_aval, cap_aval,
                    )

                    longueur_amont = longueur(stock_amont)
                    longueur_aval  = longueur(stock_aval)

                    # Détection fusion : le bouchon aval atteint la
                    # restriction amont, qui se retrouve dans la file
                    if longueur_aval > dist_km:
                        stock_aval    += stock_amont
                        stock_amont    = 0.0
                        fusionne       = True
                        longueur_amont = 0.0
                        longueur_aval  = longueur(stock_aval)

                    longueur_totale = longueur_amont + longueur_aval
                    vitesse_aval    = vitesse(stock_aval, debit_entrant_aval, cap_aval, file_aval)
                    vitesse_amont   = (
                        vitesse_aval if fusionne else
                        vitesse(stock_amont, debit_demande, cap_amont, file_amont)
                    )

                else:
                    # ==================================================
                    # ÉTAT FUSIONNÉ — un seul bouchon piloté par la
                    # capacité de la restriction aval
                    # ==================================================
                    stock_distance = stock_pour_longueur(dist_km - 0.001, n, densite)

                    # Re-séparation forcée au PREMIER pas de levée d'une restriction
                    if levee_amont or levee_aval:
                        if levee_aval and not levee_amont:
                            # Levée de la restriction aval uniquement :
                            # le stock situé entre les deux restrictions
                            # reste côté aval, l'excédent redevient un
                            # bouchon amont.
                            stock_aval_nouveau  = min(stock_aval, stock_distance)
                            stock_amont_nouveau = max(0.0, stock_aval - stock_aval_nouveau)
                            stock_aval          = stock_aval_nouveau
                            stock_amont         = stock_amont_nouveau
                        else:
                            # Levée de la restriction amont (seule ou
                            # simultanée) : tout le stock reste côté aval,
                            # bouchon amont nul.
                            stock_amont = 0.0
                            # stock_aval inchangé

                        fusionne        = False
                        file_amont      = debit_ecoulement_file(
                            file_amont, r_amont_active, stock_amont, cap_amont,
                        )
                        file_aval       = debit_ecoulement_file(
                            file_aval, r_aval_active, stock_aval, cap_aval,
                        )
                        longueur_amont  = longueur(stock_amont)
                        longueur_aval   = longueur(stock_aval)
                        longueur_totale = longueur_amont + longueur_aval
                        vitesse_amont   = vitesse(stock_amont, debit_demande, cap_amont, file_amont)
                        vitesse_aval    = vitesse(stock_aval, min(debit_demande, cap_amont), cap_aval, file_aval)

                    else:
                        # Toujours fusionné : un seul goulot (cap_aval)
                        stock_aval = max(0.0, stock_aval + (debit_demande - cap_aval) * facteur)
                        file_aval  = debit_ecoulement_file(
                            file_aval, r_aval_active, stock_aval, cap_aval,
                        )
                        longueur_aval  = longueur(stock_aval)
                        longueur_amont = 0.0

                        # Résorption spontanée
                        if longueur_aval < dist_km:
                            stock_aval_nouveau  = min(stock_aval, stock_distance)
                            stock_amont_nouveau = max(0.0, stock_aval - stock_aval_nouveau)
                            stock_aval          = stock_aval_nouveau
                            stock_amont         = stock_amont_nouveau
                            fusionne            = False
                            file_amont          = debit_ecoulement_file(
                                file_amont, r_amont_active, stock_amont, cap_amont,
                            )
                            longueur_aval  = longueur(stock_aval)
                            longueur_amont = longueur(stock_amont)

                        longueur_totale = (
                            longueur_aval if fusionne
                            else longueur_amont + longueur_aval
                        )
                        vitesse_aval  = vitesse(stock_aval, debit_demande, cap_aval, file_aval)
                        # Le goulot amont est dans la file tant qu'elle
                        # est fusionnée : il en prend la vitesse.
                        vitesse_amont = (
                            vitesse_aval if fusionne else
                            vitesse(stock_amont, debit_demande, cap_amont, file_amont)
                        )

                # ------------------------------------------------------
                # 4. Mise à jour état précédent
                # ------------------------------------------------------
                r_amont_active_prec = r_amont_active
                r_aval_active_prec  = r_aval_active

                # ------------------------------------------------------
                # 5. Stockage des résultats (convention métier directe)
                # ------------------------------------------------------
                if jour == 0:
                    continue
                resultats.pas_de_temps.append(PasDeTempsSerie(
                    temps_minutes       = t,
                    debit_demande       = round(debit_brut, 1),
                    debit_reporte       = round(debit_brut - debit_demande, 1),
                    capacite_amont      = round(cap_amont, 1),
                    stock_amont         = round(stock_amont, 1),
                    longueur_amont      = round(longueur_amont, 3),
                    vitesse_amont       = round(vitesse_amont, 1),
                    en_congestion_amont = stock_amont > SEUIL_CONGESTION,
                    capacite_aval       = round(cap_aval, 1),
                    stock_aval          = round(stock_aval, 1),
                    longueur_aval       = round(longueur_aval, 3),
                    vitesse_aval        = round(vitesse_aval, 1),
                    en_congestion_aval  = stock_aval > SEUIL_CONGESTION,
                    bouchons_fusionnes  = fusionne,
                    longueur_totale     = round(longueur_totale, 3),
                ))
            stocks_fin_jour.append(stock_amont + stock_aval)

        resultats.stock_report_veille = round(stocks_fin_jour[0], 1)
        resultats.file_non_resorbee = (
            stocks_fin_jour[1] > stocks_fin_jour[0] + SEUIL_CONGESTION
        )
        return resultats
