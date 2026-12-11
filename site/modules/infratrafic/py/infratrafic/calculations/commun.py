# infratrafic/calculations/commun.py
# Constantes physiques et fonctions partagées par les trois moteurs
# de calcul (simple, série, multi-phases).
#
# Unités : la demande est saisie en véh/h et convertie en UVP/h avec le
# taux PL de chaque créneau. Les capacités sont des UVP/h : constantes
# en UVP, elles écoulent d'autant moins de véhicules qu'il y a de PL.
# Le stock est en UVP.

from infratrafic.models.trafic import DonneesTrafic


# --- Paramètres physiques du modèle ---

# Pas de temps de calcul (minutes)
PAS_DE_TEMPS_MINUTES: int = 5

# Densité d'une file à l'arrêt, en UVP/km/voie : 7,5 m par UVP, longueur
# usuelle d'un véhicule léger (5 m) et de son intervalle (2,5 m).
# Les outils de référence retiennent de 118 à 133.
DENSITE_CONGESTIONNEE: float = 133.0

# Vitesse de remontée des files (onde de congestion), en km/h. Elle est
# déduite du diagramme fondamental triangulaire de la voie, puis bornée
# à la plage observée (environ 15 km/h selon Treiber, Hennecke et
# Helbing, 2000 ; jusqu'à 20 km/h).
VITESSE_ONDE_MIN: float = 15.0
VITESSE_ONDE_MAX: float = 20.0

# Garde numérique : la densité d'une file ne descend pas sous le quart
# de la densité à l'arrêt (au-delà, c'est un ralentissement plus qu'un
# bouchon).
DENSITE_FILE_MIN: float = DENSITE_CONGESTIONNEE / 4

# Vitesse libre par défaut (km/h)
VITESSE_LIBRE_DEFAUT: float = 110.0

# Vitesse minimale dans une file : simple garde numérique, la vitesse
# étant désormais calculée à partir du débit d'écoulement.
VITESSE_CONGESTIONNEE_MIN: float = 1.0

# Seuil minimal de stock pour déclarer une congestion (UVP)
SEUIL_CONGESTION: float = 5.0

# Coefficient de report : au-delà de ce seuil de stock, le débit
# entrant est progressivement réduit pour simuler le détournement
# d'une partie des usagers vers des itinéraires alternatifs.
# Hypothèse de modélisation, sans source normative : conservée car
# les résultats qu'elle donne collent au terrain selon la DIR.
SEUIL_REPORT_DEFAUT:     float = 500.0
COEFF_REPORT_MIN_DEFAUT: float = 0.70


def interpoler_debit_uvp(trafic: DonneesTrafic, t_minutes: int) -> float:
    """
    Retourne le débit demandé au temps t, exprimé en UVP/h.
    La conversion véh/h → UVP/h utilise le taux PL (global ou
    spécifique au créneau) et le coefficient UVP du trafic.
    """
    if trafic.est_vide():
        return 0.0
    for creneau in trafic.creneaux:
        if creneau.contient(t_minutes):
            return creneau.debit_uvp(trafic.taux_pl, trafic.coeff_uvp_pl)
    return 0.0


def coefficient_report(
    stock:       float,
    seuil:       float,
    coeff_min:   float,
) -> float:
    """
    Coefficient de report progressif selon le stock accumulé :
    1.0 sous le seuil, décroît linéairement jusqu'à coeff_min
    lorsque le stock atteint 6 × seuil.
    """
    if stock <= seuil:
        return 1.0
    ratio = min(1.0, (stock - seuil) / (seuil * 5))
    return 1.0 - (1.0 - coeff_min) * ratio


def vitesse_onde(capacite_voie_uvp: float, vitesse_libre: float) -> float:
    """
    Vitesse de remontée des files (km/h) du diagramme triangulaire
    passant par la capacité de la voie et la densité à l'arrêt,
    bornée à la plage observée.
    """
    densite_critique = capacite_voie_uvp / vitesse_libre
    if densite_critique >= DENSITE_CONGESTIONNEE:
        return VITESSE_ONDE_MIN
    w = capacite_voie_uvp / (DENSITE_CONGESTIONNEE - densite_critique)
    return min(VITESSE_ONDE_MAX, max(VITESSE_ONDE_MIN, w))


def densite_file(debit_file: float, nb_voies: int, w: float) -> float:
    """
    Densité (UVP/km/voie) d'une file qui s'écoule au débit debit_file
    (UVP/h, toutes voies) : branche congestionnée du diagramme
    triangulaire, k = k_arrêt − q / w.
    """
    q = debit_file / nb_voies
    return max(DENSITE_CONGESTIONNEE - q / w, DENSITE_FILE_MIN)


def longueur_file(
    stock:    float,
    nb_voies: int,
    densite:  float = DENSITE_CONGESTIONNEE,
) -> float:
    """
    Longueur de file (km) : le stock rangé à la densité d'une file à
    l'arrêt, sur toutes les voies.
    Convention historique de l'outil, conservée parce que ses résultats
    collent au terrain selon la DIR. La théorie des ondes cinématiques
    donnerait une file plus étendue, car moins dense quand elle avance ;
    elle reste à recaler sur des files observées avant d'être adoptée.
    """
    if stock <= 0:
        return 0.0
    return stock / (densite * nb_voies)


def stock_pour_longueur(
    longueur_km: float,
    nb_voies:    int,
    densite:     float = DENSITE_CONGESTIONNEE,
) -> float:
    """Stock (UVP) qui donne une file de longueur_km : inverse de
    longueur_file()."""
    return max(0.0, longueur_km) * densite * nb_voies


def debit_ecoulement_file(
    memoire:      float | None,
    goulot_actif: bool,
    stock:        float,
    capacite:     float,
) -> float | None:
    """
    Débit d'écoulement qui fixe la densité de la file : celui du goulot
    tant qu'il est actif. Après la levée, la file restante garde la
    densité qu'elle avait (sa tête se dissout) jusqu'à sa résorption.
    """
    if goulot_actif:
        return capacite
    if stock <= 0:
        return None
    return memoire if memoire is not None else capacite


def estimer_vitesse(
    stock:         float,
    debit_demande: float,
    capacite:      float,
    vitesse_libre: float,
    nb_voies:      int = 1,
    w:             float = VITESSE_ONDE_MIN,
    debit_file:    float | None = None,
    vitesse_min:   float = VITESSE_CONGESTIONNEE_MIN,
) -> float:
    """
    Estime la vitesse moyenne en km/h selon l'état du trafic.
    En trafic fluide : légère réduction selon le taux d'occupation.
    Dans une file : vitesse q / k de la branche congestionnée du
    diagramme triangulaire, au débit d'écoulement de la file.
    """
    if stock <= SEUIL_CONGESTION:
        if capacite > 0 and debit_demande > 0:
            taux = min(1.0, debit_demande / capacite)
            return vitesse_libre * (1.0 - 0.2 * taux)
        return vitesse_libre

    debit = capacite if debit_file is None else debit_file
    q = debit / nb_voies
    vitesse = q / densite_file(debit, nb_voies, w)
    return min(vitesse_libre, max(vitesse_min, vitesse))
