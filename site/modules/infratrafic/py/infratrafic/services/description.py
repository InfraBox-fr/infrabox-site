# infratrafic/services/description.py
# Description des mesures et des hypothèses de calcul, partagée par les
# exports PDF et CSV pour qu'ils disent la même chose.

from infratrafic.models.infrastructure import (
    COEFFICIENT_ECHANGEUR, COEFFICIENT_PENTE, COEFFICIENT_URBAIN,
)
from infratrafic.models.restriction import (
    CAPACITE_VOIE_BRETELLE, COEFF_BASCULEMENT, COEFF_DEVIATION,
    COEFF_INTERSECTION_SATUREE, COEFF_RABATTEMENT, COEFFICIENTS_LARGEUR,
    Restriction, attente_max_alternat, cycle_alternat,
    rouge_integral_alternat,
)


def _nombre(x: float) -> str:
    return f"{x:.2f}".replace(".", ",")


def parametres_mesure(r: Restriction) -> list[tuple[str, str]]:
    """Paramètres propres au type de mesure, en (libellé, valeur)."""
    if r.type_restriction == "neutralisation":
        return [("Voies neutralisées", str(r.voies_neutralisees))]

    if r.type_restriction == "basculement":
        voies = (str(r.voies_basculement) if r.voies_basculement
                 else "automatique (moitié des voies, au moins une)")
        return [("Voies laissées au sens du chantier", voies)]

    if r.type_restriction == "reduction_largeur":
        return [("Largeur résiduelle", f"{r.largeur_residuelle.replace('.', ',')} m")]

    if r.type_restriction == "alternat":
        if r.capacite_alternat_manuelle > 0:
            return [("Capacité saisie",
                     f"{r.capacite_alternat_manuelle} UVP/h par sens")]
        return [
            ("Longueur de l'alternat", f"{r.longueur_alternat} m"),
            ("Vert + jaune par sens",  f"{r.vert_alternat} s"),
            ("Rouge intégral / cycle",
             f"{rouge_integral_alternat(r.longueur_alternat):.0f} s / "
             f"{cycle_alternat(r.vert_alternat, r.longueur_alternat):.0f} s"),
            ("Attente au rouge",
             f"{attente_max_alternat(r.vert_alternat, r.longueur_alternat):.0f} s"),
        ]

    if r.type_restriction == "coupure":
        lignes = [
            ("Voies de la bretelle", str(r.voies_bretelle)),
            ("Capacité par voie de bretelle", f"{r.capacite_voie_bretelle} UVP/h"),
        ]
        if r.intersection_saturee:
            lignes.append(("Intersection en pied de bretelle", "saturée"))
        return lignes

    return []


HYPOTHESES_NON_SOURCEES = (
    "Coefficients d'usage sans source française publiée, repris de la "
    "pratique et à lire comme des hypothèses : milieu urbain "
    f"{_nombre(COEFFICIENT_URBAIN)} ; pente {_nombre(COEFFICIENT_PENTE)} ; "
    f"échangeur {_nombre(COEFFICIENT_ECHANGEUR)} ; rabattement sur les "
    f"voies restantes {_nombre(COEFF_RABATTEMENT)} ; cohabitation en "
    f"basculement {_nombre(COEFF_BASCULEMENT)} ; déviation par bretelle "
    f"{_nombre(COEFF_DEVIATION)} ; intersection saturée "
    f"{_nombre(COEFF_INTERSECTION_SATUREE)} ; largeur résiduelle "
    + " / ".join(f"{l.replace('.', ',')} m : {_nombre(c)}"
                 for l, c in COEFFICIENTS_LARGEUR.items())
    + f" ; bretelle {CAPACITE_VOIE_BRETELLE} UVP/h par voie ; report "
    "d'itinéraire. Les capacités sont des UVP/h ; la demande saisie en "
    "véh/h est convertie avec le taux de poids lourds (1 PL = 2 UVP par "
    "défaut, Cerema 2016)."
)
