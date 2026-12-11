# infratrafic/models/restriction.py

from dataclasses import dataclass, field
from datetime import time

from infratrafic.models.temps import (
    heure_en_minutes, plage_contient, duree_plage_minutes,
)


# Coefficients d'usage, sans source française publiée : ils sont
# repris tels quels et signalés comme hypothèses dans le rapport PDF.
COEFF_RABATTEMENT:       float = 0.90
COEFF_BASCULEMENT:       float = 0.80
COEFF_DEVIATION:         float = 0.85
COEFF_INTERSECTION_SATUREE: float = 0.70
CAPACITE_VOIE_BRETELLE:  int   = 1200

COEFFICIENTS_LARGEUR: dict[str, float] = {
    "3.50": 0.95,
    "3.00": 0.82,
    "2.80": 0.72,
}

# --- Alternat par feux ---
# Formule fondée sur l'IISR (8e partie, art. 127), la grille de réglage
# des feux mobiles (NF P 98-590) et l'annexe 1 du guide Sétra des
# déviations (2000) :
#   rouge intégral  RI = 2 + L / 10            (s, L en mètres)
#   cycle           C  = 2 × J + 2 × RI         (J = vert + jaune par sens)
#   capacité        Q  = 1 800 × (J − 5) / C    (UVP/h par sens)
# Les deux sens reçoivent le même vert : la demande du sens opposé n'est
# pas modélisée.
# Débit de saturation : 1 800 par heure de vert (Cerema, 2016, qui
# l'exprime en véh/h) ; appliqué aux UVP, comme toutes les capacités
# du moteur.
DEBIT_SATURATION_ALTERNAT: float = 1800.0
JAUNE_ALTERNAT_S:          float = 5.0      # jaune fixe des feux KR11
VITESSE_DEGAGEMENT_M_S:    float = 10.0     # 36 km/h, traversée du sas
MARGE_DEGAGEMENT_S:        float = 2.0
ATTENTE_MAX_ALTERNAT_S:    float = 150.0    # rouge d'au plus 2 min 30 (Sétra 2000)
LONGUEUR_MAX_ALTERNAT_M:   int   = 500      # chantier courant (note technique du 14/04/2016)
LONGUEUR_ALTERNAT_DEFAUT:  int   = 200
VERT_ALTERNAT_DEFAUT:      int   = 60


def rouge_integral_alternat(longueur_m: float) -> float:
    """Temps de dégagement du sas (s) : un véhicule engagé en fin de
    jaune doit en sortir avant que le sens opposé ne s'y engage."""
    return MARGE_DEGAGEMENT_S + longueur_m / VITESSE_DEGAGEMENT_M_S


def cycle_alternat(vert_s: float, longueur_m: float) -> float:
    """Durée du cycle (s), vert identique dans les deux sens."""
    return 2 * vert_s + 2 * rouge_integral_alternat(longueur_m)


def attente_max_alternat(vert_s: float, longueur_m: float) -> float:
    """Rouge vu par un usager (s) : deux dégagements et le vert opposé."""
    return 2 * rouge_integral_alternat(longueur_m) + vert_s


def capacite_alternat(vert_s: float, longueur_m: float) -> int:
    """Capacité par sens (UVP/h). Le jaune n'est pas compté comme vert."""
    vert_utile = max(0.0, vert_s - JAUNE_ALTERNAT_S)
    return int(DEBIT_SATURATION_ALTERNAT * vert_utile
               / cycle_alternat(vert_s, longueur_m))


@dataclass
class Restriction:
    """Représente une mesure d'exploitation sur un point de l'axe."""

    type_restriction:          str   = "neutralisation"
    heure_debut:               time  = field(default_factory=lambda: time(8, 0))
    heure_fin:                 time  = field(default_factory=lambda: time(18, 0))
    voies_neutralisees:        int   = 1
    largeur_residuelle:        str   = "3.50"
    # Ancien paramètre d'alternat (minutes par sens), lu seulement dans
    # les projets antérieurs au format 1.5.
    duree_phase_alternat:      int   = 3
    longueur_alternat:         int   = LONGUEUR_ALTERNAT_DEFAUT  # m
    vert_alternat:             int   = VERT_ALTERNAT_DEFAUT      # s, vert + jaune par sens
    capacite_alternat_manuelle: int  = 0
    # Voies laissées au sens du chantier sur la chaussée opposée ;
    # 0 = la moitié des voies de la chaussée, au moins une.
    voies_basculement:         int   = 0
    voies_bretelle:            int   = 1
    capacite_voie_bretelle:    int   = CAPACITE_VOIE_BRETELLE
    intersection_saturee:      bool  = False

    def erreurs(self, nombre_voies: int) -> list[str]:
        """Incohérences qui interdisent le calcul de la capacité."""
        if (self.type_restriction == "neutralisation"
                and self.voies_neutralisees >= nombre_voies):
            if nombre_voies <= 1:
                return [
                    "Neutraliser l'unique voie du sens ferme la route : "
                    "choisissez un alternat ou une coupure avec déviation."
                ]
            return [
                f"{self.voies_neutralisees} voie(s) neutralisée(s) sur "
                f"{nombre_voies} : il doit rester au moins une voie ouverte, "
                f"sinon choisissez une coupure avec déviation."
            ]
        return []

    def avertissements(self) -> list[str]:
        """Réglages admis par le calcul mais hors des usages de référence."""
        if self.type_restriction != "alternat" or self.capacite_alternat_manuelle > 0:
            return []
        messages = []
        attente = attente_max_alternat(self.vert_alternat, self.longueur_alternat)
        if attente > ATTENTE_MAX_ALTERNAT_S:
            messages.append(
                f"Attente au rouge de {attente:.0f} s : au-delà des 2 min 30 "
                f"admises pour des feux d'alternat (Sétra)."
            )
        if self.longueur_alternat > LONGUEUR_MAX_ALTERNAT_M:
            messages.append(
                f"Alternat de {self.longueur_alternat} m : au-delà de 500 m, "
                f"le chantier n'est plus « courant » (note technique du "
                f"14 avril 2016)."
            )
        return messages

    def calculer_capacite_residuelle(
        self,
        capacite_theorique: int,
        nombre_voies:       int,
        capacite_par_voie:  int,
        type_chaussee:      str,
    ) -> int:
        """Capacité pendant la mesure, en UVP/h. Lève ValueError si la
        mesure est incohérente avec la voie (voir erreurs())."""

        erreurs = self.erreurs(nombre_voies)
        if erreurs:
            raise ValueError(erreurs[0])

        if self.type_restriction == "neutralisation":
            voies_restantes = nombre_voies - self.voies_neutralisees
            return int(voies_restantes * capacite_par_voie * COEFF_RABATTEMENT)

        elif self.type_restriction == "basculement":
            voies_par_sens = self.voies_basculement or max(1, nombre_voies // 2)
            return int(voies_par_sens * capacite_par_voie * COEFF_BASCULEMENT)

        elif self.type_restriction == "reduction_largeur":
            coeff = COEFFICIENTS_LARGEUR.get(self.largeur_residuelle, 0.90)
            return int(capacite_theorique * coeff)

        elif self.type_restriction == "alternat":
            if self.capacite_alternat_manuelle > 0:
                return self.capacite_alternat_manuelle
            return capacite_alternat(self.vert_alternat, self.longueur_alternat)

        elif self.type_restriction == "coupure":
            capacite = (
                self.voies_bretelle
                * self.capacite_voie_bretelle
                * COEFF_DEVIATION
            )
            if self.intersection_saturee:
                capacite *= COEFF_INTERSECTION_SATUREE
            return int(capacite)

        return capacite_theorique

    def est_active(self, t_minutes: int) -> bool:
        """Retourne True si la restriction est active au temps t
        (passage de minuit géré)."""
        return plage_contient(
            heure_en_minutes(self.heure_debut),
            heure_en_minutes(self.heure_fin),
            t_minutes,
        )

    def duree_minutes(self) -> int:
        return duree_plage_minutes(
            heure_en_minutes(self.heure_debut),
            heure_en_minutes(self.heure_fin),
        )


@dataclass
class RestrictionSerie:
    """
    Deux restrictions en série sur le même axe (mode série).

    Convention métier (sens de circulation A → B) :
      restriction_amont : rencontrée en premier par les usagers
                          (la plus proche de A)
      restriction_aval  : rencontrée en second, à distance_km en aval
                          de la restriction amont (la plus proche de B)
      distance_km       : distance entre les deux goulots (km)

    Le bouchon de la restriction aval remonte vers la restriction
    amont ; lorsqu'il l'atteint, les deux bouchons fusionnent en un
    seul, piloté par la capacité de la restriction aval.
    """
    restriction_amont: Restriction = field(default_factory=Restriction)
    restriction_aval:  Restriction = field(default_factory=Restriction)
    distance_km:       float       = 2.0



@dataclass
class PhaseTemporelle:
    """Une phase de restriction dans une séquence multi-phases."""
    restriction: Restriction = field(default_factory=Restriction)
    libelle:     str         = ""

    def capacite_residuelle(
        self,
        capacite_theorique: int,
        nombre_voies:       int,
        capacite_par_voie:  int,
        type_chaussee:      str,
    ) -> int:
        return self.restriction.calculer_capacite_residuelle(
            capacite_theorique, nombre_voies,
            capacite_par_voie, type_chaussee,
        )


@dataclass
class PhasesTemporelles:
    """Séquence de 2 à 5 phases de restriction sur un même point."""
    phases: list[PhaseTemporelle] = field(default_factory=list)

    def est_vide(self) -> bool:
        return len(self.phases) == 0

    def phase_active(self, t_minutes: int) -> PhaseTemporelle | None:
        for phase in self.phases:
            if phase.restriction.est_active(t_minutes):
                return phase
        return None

    def capacite_active(
        self,
        t_minutes:          int,
        capacite_nominale:  float,
        nombre_voies:       int,
        capacite_par_voie:  int,
        type_chaussee:      str,
    ) -> float:
        """
        Retourne la capacité active au temps t.
        Si aucune phase n'est active, retourne la capacité nominale.
        """
        phase = self.phase_active(t_minutes)
        if phase is None:
            return capacite_nominale
        return float(phase.capacite_residuelle(
            int(capacite_nominale), nombre_voies,
            capacite_par_voie, type_chaussee,
        ))

    def phases_actives_sur_journee(self) -> list[PhaseTemporelle]:
        """Retourne les phases triées par heure de début."""
        return sorted(
            self.phases,
            key=lambda p: p.restriction.heure_debut.hour * 60
                         + p.restriction.heure_debut.minute,
        )

    def valider(self) -> list[str]:
        erreurs = []
        if len(self.phases) < 2:
            erreurs.append("Le mode multi-phases nécessite au minimum 2 phases.")
        if len(self.phases) > 5:
            erreurs.append("Le mode multi-phases est limité à 5 phases maximum.")

        # Chevauchements, contrôlés minute par minute : une phase qui
        # passe minuit (22:00 → 02:00) est ainsi vue en entier.
        # Une phase sans libellé est désignée par son numéro de saisie, pas
        # par son rang dans l'ordre des heures.
        numeros = {id(p): n for n, p in enumerate(self.phases, start=1)}
        phases_triees = self.phases_actives_sur_journee()
        for i, p1 in enumerate(phases_triees):
            for p2 in phases_triees[i + 1:]:
                commun = [
                    t for t in range(24 * 60)
                    if p1.restriction.est_active(t) and p2.restriction.est_active(t)
                ]
                if commun:
                    a, b = sorted((p1, p2), key=lambda p: numeros[id(p)])
                    erreurs.append(
                        f"Chevauchement entre la phase « {a.libelle or numeros[id(a)]} » "
                        f"et la phase « {b.libelle or numeros[id(b)]} »."
                    )
        return erreurs
