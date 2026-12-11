"""
scenario.py — les données d'entrée d'un scénario.

Un scénario est un dictionnaire sérialisé en JSON dans la base :

    {"version": 1,
     "voie":    {...},   étape 1 : type de voie, voies, capacité, vitesse
     "mesure":  {...},   étape 2 : type de mesure, paramètres, horaires
     "trafic":  {...},   étape 3 : débits horaires par sens, PL, source
     "calcul":  {...}}   étape 4 : report d'itinéraire, fenêtre horaire

Les mesures de la famille « restriction » (rétrécissement, basculement,
coupure par bretelle) ont trois déroulements, dans mesure["mode_calcul"] :

    "simple"   un seul chantier, décrit par la mesure elle-même ;
    "serie"    deux chantiers successifs sur l'axe. La mesure décrit le
               chantier 1, rencontré en premier ; mesure["serie"] vaut
               {"distance_km": …, "aval": {chantier 2}} ;
    "phases"   2 à 5 phases au même endroit, mesure["phases"] = [{"libelle",
               chantier}, …]. Les horaires de la mesure sont alors ceux de
               l'ensemble des phases, recalculés à chaque enregistrement.

Un « chantier » (second chantier d'une série, ou phase) a la forme de la
mesure : {"type", paramètres du type, "heure_debut", "heure_fin"}. La clé
« mode » est déjà prise par la nature du rétrécissement et par la gestion de
l'alternat : le déroulement a donc sa propre clé, « mode_calcul », comme dans
les fichiers de l'application de bureau. Un scénario qui n'a pas cette clé est
simple (completer()).

Ce module donne les valeurs par défaut, contrôle les saisies et traduit le
tout vers les objets du moteur (paquet infratrafic). Il ne fait aucun
calcul de congestion : c'est le rôle de calcul.py.

Les valeurs par défaut des capacités sont celles des références
méthodologiques du lot 0 (documentation/03_methodologie, § 1.1 et § 11) ;
chacune porte sa source et son niveau de confiance, repris dans la note
de calcul.
"""

import copy
import re
from datetime import time

from infratrafic.calculations.carrefour import (
    DEBITS_SATURATION, BrancheCarrefour, ChantierCarrefour,
)
from infratrafic.calculations.deviation import Deviation
from infratrafic.models.alternat import MODES_ALTERNAT, AlternatDeuxSens
from infratrafic.models.infrastructure import Infrastructure
from infratrafic.models.restriction import (
    CAPACITE_VOIE_BRETELLE, COEFFICIENTS_LARGEUR, PhasesTemporelles, PhaseTemporelle,
    Restriction, RestrictionSerie,
)
from infratrafic.models.trafic import COEFF_UVP_PL_DEFAUT, CreneauTrafic, DonneesTrafic
from infratrafic.services.description import parametres_mesure

VERSION_DONNEES = 1

# ══════════════════════════════════════════════════════════════════════
#  Types de voie (cahier des charges § 3.2 : collectivités d'abord)
# ══════════════════════════════════════════════════════════════════════

TYPES_VOIE: dict[str, dict] = {
    "rue_double_sens": {
        "libelle": "Rue ou voie urbaine à double sens",
        "groupe": "collectivite", "double_sens": True, "sens_unique_possible": False,
        "voies_par_sens": 1, "capacite_par_voie": 1000, "vitesse_libre": 50,
        "type_chaussee": "bidirectionnelle",
        "source_capacite": (
            "1 000 UVP/h par sens : capacité de 2 000 UVP/h deux sens d'une route "
            "bidirectionnelle (guide ARP 2022, note 23), répartie entre les sens et "
            "transposée à la ville. En agglomération, ce sont souvent les carrefours "
            "qui limitent le débit."),
        "confiance": "moyenne",
    },
    "route_bidirectionnelle": {
        "libelle": "Route bidirectionnelle (hors agglomération)",
        "groupe": "collectivite", "double_sens": True, "sens_unique_possible": False,
        "voies_par_sens": 1, "capacite_par_voie": 1000, "vitesse_libre": 80,
        "type_chaussee": "bidirectionnelle",
        "source_capacite": (
            "1 000 UVP/h par sens : capacité de 2 000 UVP/h deux sens une fois la "
            "congestion établie (guide ARP 2022, note 23), répartie entre les sens."),
        "confiance": "moyenne",
    },
    "urbaine_multivoie": {
        "libelle": "Voie urbaine à sens unique ou boulevard à 2 × 2 voies",
        "groupe": "collectivite", "double_sens": True, "sens_unique_possible": True,
        "voies_par_sens": 2, "capacite_par_voie": 1500, "vitesse_libre": 50,
        "type_chaussee": "voie_rapide_urbaine",
        "source_capacite": (
            "1 500 UVP/h par voie : hypothèse sans valeur nominale française publiée, "
            "cohérente avec le débit admis sous chantier en zone urbaine par la note "
            "technique du 14 avril 2016 (1 500 véh/h par voie) et avec un diagramme "
            "fondamental triangulaire à 50 km/h (environ 1 535 UVP/h)."),
        "confiance": "faible",
    },
    "chaussees_separees": {
        "libelle": "Route à chaussées séparées",
        "groupe": "structurant", "double_sens": True, "sens_unique_possible": False,
        "voies_par_sens": 2, "capacite_par_voie": 1600, "vitesse_libre": 110,
        "type_chaussee": "nationale_separee",
        "source_capacite": (
            "1 600 UVP/h par voie : valeur d'usage, aucune valeur nominale française "
            "en accès libre (ICTAAL et guides VSA non consultables)."),
        "confiance": "faible",
    },
    "voie_rapide_urbaine": {
        "libelle": "Voie rapide urbaine",
        "groupe": "structurant", "double_sens": True, "sens_unique_possible": False,
        "voies_par_sens": 2, "capacite_par_voie": 1800, "vitesse_libre": 90,
        "type_chaussee": "voie_rapide_urbaine",
        "source_capacite": (
            "1 800 UVP/h par voie : la note technique du 14 avril 2016 admet jusqu'à "
            "1 800 véh/h par voie sous chantier sur les réseaux des grandes "
            "agglomérations, ce qui suppose une capacité nominale au moins égale."),
        "confiance": "moyenne",
    },
    "autoroute": {
        "libelle": "Autoroute",
        "groupe": "structurant", "double_sens": True, "sens_unique_possible": False,
        "voies_par_sens": 2, "capacite_par_voie": 2000, "vitesse_libre": 110,
        "type_chaussee": "autoroute",
        "source_capacite": (
            "2 000 UVP/h par voie : valeur d'usage, sous la borne haute américaine "
            "de 2 250 à 2 400 UVP/h (HCM 2010) ; aucune valeur française publiée."),
        "confiance": "faible",
    },
}

GROUPES_VOIE = {"collectivite": "Voirie des collectivités", "structurant": "Réseau structurant"}

# ══════════════════════════════════════════════════════════════════════
#  Mesures d'exploitation (cahier des charges § 3.3, ordre validé)
# ══════════════════════════════════════════════════════════════════════

MESURES: dict[str, dict] = {
    "alternat": {
        "libelle": "Alternat", "icone": "bi-stoplights", "groupe": "collectivite",
        "description": "Une seule voie partagée par les deux sens, réglée par des "
                       "feux tricolores ou par des agents munis de piquets K10.",
    },
    "deviation": {
        "libelle": "Route barrée avec déviation", "icone": "bi-sign-turn-right",
        "groupe": "collectivite",
        "description": "La voie est fermée ; le trafic emprunte un itinéraire de "
                       "déviation, avec son propre trafic et son point le plus contraint.",
    },
    "retrecissement": {
        "libelle": "Rétrécissement", "icone": "bi-arrows-collapse", "groupe": "collectivite",
        "description": "Voies réduites en largeur, ou une voie neutralisée quand le sens "
                       "en compte plusieurs : chaque sens garde au moins une voie.",
    },
    "carrefour": {
        "libelle": "Chantier en carrefour à feux", "icone": "bi-signpost-split",
        "groupe": "collectivite",
        "description": "Le chantier réduit les voies ou le vert d'une branche d'un "
                       "carrefour à feux.",
    },
    "basculement": {
        "libelle": "Basculement de chaussée", "icone": "bi-arrow-left-right",
        "groupe": "structurant",
        "description": "Les deux sens circulent sur une seule des deux chaussées.",
    },
    "coupure_bretelle": {
        "libelle": "Coupure avec sortie par une bretelle", "icone": "bi-box-arrow-up-right",
        "groupe": "structurant",
        "description": "La chaussée est coupée ; le trafic sort par une bretelle "
                       "et rejoint la voirie locale.",
    },
}

SENS_CONCERNES = {
    "les_deux": "Les deux sens",
    "sens1": "Sens 1 seulement",
    "sens2": "Sens 2 seulement",
}

MODES_RETRECISSEMENT = {
    "reduction_largeur": "Réduction de largeur des voies",
    "neutralisation": "Neutralisation de voie(s)",
}

# ── Déroulement des restrictions : un chantier, deux en série, des phases ──

MESURES_RESTRICTION = ("retrecissement", "basculement", "coupure_bretelle")

MODES_CALCUL: dict[str, dict] = {
    "simple": {
        "libelle": "Un seul chantier", "icone": "bi-square",
        "description": "Une seule zone de travaux, en place aux horaires de la mesure.",
    },
    "serie": {
        "libelle": "Deux chantiers en série", "icone": "bi-distribute-horizontal",
        "description": "Deux zones de travaux successives sur l'axe : la file du second peut "
                       "remonter jusqu'au premier et fusionner avec la sienne.",
    },
    "phases": {
        "libelle": "Plusieurs phases dans la journée", "icone": "bi-clock-history",
        "description": "De 2 à 5 phases successives au même endroit, chacune avec sa mesure "
                       "et ses horaires.",
    },
}

PHASES_MIN, PHASES_MAX = 2, 5
DISTANCE_SERIE_DEFAUT_KM = 0.5
DISTANCE_SERIE_MIN_KM, DISTANCE_SERIE_MAX_KM = 0.05, 50.0

# Nature d'un chantier de série ou d'une phase : le rétrécissement en a deux.
NATURES_RESTRICTION: dict[str, dict] = {
    "reduction_largeur": {"type": "retrecissement", "mode": "reduction_largeur",
                          "libelle": "Réduction de largeur des voies"},
    "neutralisation": {"type": "retrecissement", "mode": "neutralisation",
                       "libelle": "Neutralisation de voie(s)"},
    "basculement": {"type": "basculement", "libelle": "Basculement de chaussée"},
    "coupure_bretelle": {"type": "coupure_bretelle",
                         "libelle": "Coupure avec sortie par une bretelle"},
}

# Paramètres propres à chaque type de restriction (hors horaires et sens).
PARAMETRES_RESTRICTION: dict[str, tuple[str, ...]] = {
    "retrecissement": ("mode", "largeur_residuelle", "voies_neutralisees"),
    "basculement": ("voies_basculement",),
    "coupure_bretelle": ("voies_bretelle", "capacite_voie_bretelle", "intersection_saturee"),
}

ENVIRONNEMENTS_CARREFOUR = {
    "peu_urbain": "Peu urbain : voies larges, approche à 50 km/h ou plus (1 800 UVP/h de vert)",
    "urbain": "Urbain, voie large (1 500 UVP/h de vert)",
    "tres_urbain": "Très urbain, approche sous 50 km/h (1 000 UVP/h de vert)",
}

NATURES_SOURCE = {
    "comptage": "Comptage de la collectivité",
    "donnees_ouvertes": "Données ouvertes (station de comptage publiée)",
    "estimation_tmja": "Estimation à partir d'un TMJA (profil de repli)",
    "saisie": "Saisie libre",
    "import": "Fichier de projet importé",
}

HEURES = list(range(24))


# ══════════════════════════════════════════════════════════════════════
#  Valeurs par défaut
# ══════════════════════════════════════════════════════════════════════

def voie_defaut(type_voie: str = "route_bidirectionnelle") -> dict:
    t = TYPES_VOIE[type_voie]
    return {
        "type": type_voie,
        "double_sens": t["double_sens"],
        "voies_par_sens": t["voies_par_sens"],
        "capacite_par_voie": t["capacite_par_voie"],
        "justification_capacite": "",
        "vitesse_libre": t["vitesse_libre"],
        "milieu_urbain": False,
        "pente": False,
        "echangeur": False,
    }


def mesure_defaut(type_mesure: str = "alternat", voie: dict | None = None) -> dict:
    voie = voie or voie_defaut()
    m = {"type": type_mesure, "heure_debut": "08:00", "heure_fin": "17:00",
         "sens": "les_deux" if voie.get("double_sens") else "sens1"}
    if type_mesure == "alternat":
        m.update(longueur_m=200, mode="feux_optimises", vert_sens1_s=60, vert_sens2_s=60)
    elif type_mesure == "deviation":
        vitesse = int(voie.get("vitesse_libre") or 50)
        m.update(longueur_km=5.0, vitesse_kmh=min(vitesse, 70), longueur_directe_km=2.0,
                 vitesse_directe_kmh=vitesse, capacite_point_critique=1000,
                 voies_point_critique=1, libelle_point_critique="", part_deviee=100)
    elif type_mesure == "retrecissement":
        neutralisable = int(voie.get("voies_par_sens") or 1) >= 2
        m.update(mode="neutralisation" if neutralisable else "reduction_largeur",
                 largeur_residuelle="3.00", voies_neutralisees=1)
        if neutralisable:
            m["sens"] = "sens1"
    elif type_mesure == "carrefour":
        m.update(sens="sens1", environnement="urbain", debit_saturation=None,
                 voies_normal=1, vert_normal_s=30, cycle_normal_s=80,
                 voies_chantier=1, vert_chantier_s=25, cycle_chantier_s=80)
    elif type_mesure == "basculement":
        m.update(sens="sens1", voies_basculement=0)
    elif type_mesure == "coupure_bretelle":
        m.update(sens="sens1", voies_bretelle=1, capacite_voie_bretelle=CAPACITE_VOIE_BRETELLE,
                 intersection_saturee=False)
    if type_mesure in MESURES_RESTRICTION:
        m["mode_calcul"] = "simple"
    return m


def source_defaut() -> dict:
    return {"nature": "", "producteur": "", "point": "", "annee": "", "licence": "",
            "distance_km": "", "commentaire": ""}


def sens_vide(libelle: str) -> dict:
    return {"libelle": libelle, "debits": [None] * 24, "pl": [None] * 24}


def trafic_defaut() -> dict:
    return {
        "taux_pl": 0.05,
        "coeff_uvp_pl": COEFF_UVP_PL_DEFAUT,
        "justification_coeff": "",
        "sens": [sens_vide("Sens 1"), sens_vide("Sens 2")],
        "source": source_defaut(),
        "estimation": None,
        "deviation": {
            "sens": [sens_vide("Sens 1"), sens_vide("Sens 2")],
            "source": source_defaut(),
            "estimation": None,
        },
    }


def calcul_defaut() -> dict:
    return {
        "report": True,
        "fenetre": {"duree_min": None, "pas_min": 30, "file_max_m": 500,
                    "attente_max_s": 150, "retard_max_min": None, "tolerance_pct": 10},
    }


def donnees_defaut(type_voie: str = "route_bidirectionnelle",
                   type_mesure: str = "alternat") -> dict:
    voie = voie_defaut(type_voie)
    return {
        "version": VERSION_DONNEES,
        "voie": voie,
        "mesure": mesure_defaut(type_mesure, voie),
        "trafic": trafic_defaut(),
        "calcul": calcul_defaut(),
    }


def completer(donnees: dict) -> dict:
    """Ajoute les clés manquantes (données d'une version antérieure). Un
    scénario antérieur aux modes série et multi-phases devient simple : ses
    résultats ne changent pas."""
    d = copy.deepcopy(donnees)
    defaut = donnees_defaut(d.get("voie", {}).get("type", "route_bidirectionnelle"),
                            d.get("mesure", {}).get("type", "alternat"))
    for bloc in ("voie", "mesure", "trafic", "calcul"):
        d.setdefault(bloc, defaut[bloc])
        for cle, valeur in defaut[bloc].items():
            d[bloc].setdefault(cle, valeur)
    d["calcul"].setdefault("fenetre", defaut["calcul"]["fenetre"])
    for cle, valeur in defaut["calcul"]["fenetre"].items():
        d["calcul"]["fenetre"].setdefault(cle, valeur)
    d["trafic"].setdefault("deviation", defaut["trafic"]["deviation"])
    _completer_deroulement(d["mesure"], d["voie"])
    d["version"] = VERSION_DONNEES
    return d


# ══════════════════════════════════════════════════════════════════════
#  Déroulement : deux chantiers en série, plusieurs phases
# ══════════════════════════════════════════════════════════════════════

JOUR_MIN = 24 * 60


def mode_calcul(mesure: dict) -> str:
    """« simple », « serie » ou « phases ». Hors de la famille des
    restrictions, une mesure est toujours simple."""
    if mesure.get("type") not in MESURES_RESTRICTION:
        return "simple"
    mode = mesure.get("mode_calcul") or "simple"
    return mode if mode in MODES_CALCUL else "simple"


def nature_de(chantier: dict) -> str:
    """Clé de NATURES_RESTRICTION : le type, ou la nature du rétrécissement."""
    if chantier.get("type") == "retrecissement":
        mode = chantier.get("mode")
        return mode if mode in MODES_RETRECISSEMENT else "reduction_largeur"
    return chantier.get("type", "")


def natures_possibles(voie: dict) -> list[str]:
    """Natures proposées pour un chantier de série ou une phase : celles des
    mesures possibles sur la voie ; la neutralisation demande deux voies."""
    possibles = mesures_possibles(voie)
    return [cle for cle, n in NATURES_RESTRICTION.items()
            if n["type"] in possibles
            and not (cle == "neutralisation" and int(voie.get("voies_par_sens") or 1) < 2)]


def texte_minutes(minutes: int) -> str:
    """Minutes depuis minuit → « HH:MM » (modulo 24 h)."""
    minutes %= JOUR_MIN
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def _minutes(texte: str) -> int:
    t = lire_heure(texte)
    return t.hour * 60 + t.minute


def plage_chantier(chantier: dict) -> tuple[int, int]:
    """(début, durée) en minutes ; un début égal à la fin couvre 24 heures."""
    debut, fin = _minutes(chantier["heure_debut"]), _minutes(chantier["heure_fin"])
    return debut, (fin - debut) % JOUR_MIN or JOUR_MIN


def _minutes_couvertes(plage: tuple[int, int]) -> set[int]:
    debut, duree = plage
    return {(debut + k) % JOUR_MIN for k in range(min(duree, JOUR_MIN))}


def _plages_continues(minutes: set[int]) -> list[tuple[int, int]]:
    """Minutes de la journée regroupées en plages continues (début, durée),
    passage de minuit compris."""
    if len(minutes) >= JOUR_MIN:
        return [(0, JOUR_MIN)]
    plages = []
    for t in sorted(minutes):
        if (t - 1) % JOUR_MIN in minutes:
            continue
        duree = 1
        while (t + duree) % JOUR_MIN in minutes:
            duree += 1
        plages.append((t, duree))
    return plages


def enveloppe(plages: list[tuple[int, int]]) -> tuple[int, int]:
    """Plus petite plage (début, durée) qui couvre toutes les plages données,
    passage de minuit compris : elle s'arrête au plus long temps libre de la
    journée. À durée égale, celle qui commence le plus tôt."""
    couvert = set()
    for plage in plages:
        couvert |= _minutes_couvertes(plage)
    if not couvert:
        return 0, 0
    if len(couvert) >= JOUR_MIN:
        return plages[0][0] % JOUR_MIN, JOUR_MIN
    libres = _plages_continues(set(range(JOUR_MIN)) - couvert)
    debut_libre, duree_libre = max(libres, key=lambda p: (p[1], -((p[0] + p[1]) % JOUR_MIN)))
    return (debut_libre + duree_libre) % JOUR_MIN, JOUR_MIN - duree_libre


def chantiers(mesure: dict) -> list[tuple[str, dict]]:
    """Les restrictions qui composent la mesure, avec leur nom : la mesure
    seule, les deux chantiers d'une série, ou chaque phase."""
    mode = mode_calcul(mesure)
    if mode == "serie":
        aval = (mesure.get("serie") or {}).get("aval")
        return [("Chantier 1", mesure)] + ([("Chantier 2", aval)] if aval else [])
    if mode == "phases":
        return [(p.get("libelle") or f"Phase {k + 1}", p)
                for k, p in enumerate(mesure.get("phases") or [])]
    return [("", mesure)]


def plage_mesure(mesure: dict) -> tuple[int, int]:
    """(début, durée) en minutes de toute la mesure : du premier début à la
    dernière fin pour une série ou des phases."""
    if mode_calcul(mesure) == "simple":
        return plage_chantier(mesure)
    plages = [plage_chantier(c) for _, c in chantiers(mesure)]
    return enveloppe(plages) if plages else plage_chantier(mesure)


def libelle_horaires(mesure: dict) -> str:
    """« 08:00 – 17:00 » : horaires de toute la mesure."""
    debut, duree = plage_mesure(mesure)
    return f"{texte_minutes(debut)} – {texte_minutes(debut + duree)}"


def chantier_de(mesure: dict) -> dict:
    """Le chantier que décrit une mesure (ou un chantier) : type, paramètres
    et horaires, sans ce qui n'appartient qu'à la mesure (sens, déroulement)."""
    c = {"type": mesure["type"], "heure_debut": mesure["heure_debut"],
         "heure_fin": mesure["heure_fin"]}
    c.update({k: copy.deepcopy(mesure[k]) for k in PARAMETRES_RESTRICTION[mesure["type"]]
              if k in mesure})
    return c


def chantier_defaut(nature: str, voie: dict, heure_debut: str = "08:00",
                    heure_fin: str = "17:00") -> dict:
    n = NATURES_RESTRICTION[nature]
    c = chantier_de({**mesure_defaut(n["type"], voie), "heure_debut": heure_debut,
                     "heure_fin": heure_fin})
    if "mode" in n:
        c["mode"] = n["mode"]
    return c


def serie_defaut(mesure: dict) -> dict:
    """Au passage en série, le chantier 2 reprend les réglages du chantier 1."""
    return {"distance_km": DISTANCE_SERIE_DEFAUT_KM, "aval": chantier_de(mesure)}


def phases_defaut(mesure: dict) -> list[dict]:
    """Au passage en phases : deux phases du même chantier se partagent les
    horaires de la mesure, coupés au milieu (arrondi à la demi-heure)."""
    debut, duree = plage_chantier(mesure)
    moitie = (round(duree / 60) * 30) if duree >= 60 else max(5, duree // 10 * 5)
    bornes = [(debut, debut + moitie), (debut + moitie, debut + duree)]
    if duree - moitie < 5:
        bornes[1] = (debut + duree, debut + duree + 60)
    phases = []
    for k, (d, f) in enumerate(bornes):
        p = chantier_de(mesure)
        p.update(libelle=f"Phase {k + 1}", heure_debut=texte_minutes(d), heure_fin=texte_minutes(f))
        phases.append(p)
    return phases


def nouvelle_phase(phases: list[dict]) -> dict:
    """Phase ajoutée : le chantier de la dernière, sur les deux heures qui
    suivent la fin des phases (ou le temps libre qui reste)."""
    debut, duree = enveloppe([plage_chantier(p) for p in phases])
    libre = JOUR_MIN - duree
    longueur = min(120, libre) if libre >= 5 else 60
    p = chantier_de(phases[-1])
    p.update(libelle=f"Phase {len(phases) + 1}", heure_debut=texte_minutes(debut + duree),
             heure_fin=texte_minutes(debut + duree + longueur))
    return p


def caler_horaires(mesure: dict) -> None:
    """Phases : les horaires de la mesure deviennent ceux de l'ensemble."""
    if mode_calcul(mesure) == "phases" and mesure.get("phases"):
        debut, duree = plage_mesure(mesure)
        mesure["heure_debut"] = texte_minutes(debut)
        mesure["heure_fin"] = texte_minutes(debut + duree)


def _completer_chantier(chantier, voie: dict, mesure: dict) -> dict:
    """Clés manquantes d'un chantier de série ou d'une phase ; un chantier
    illisible est remplacé par celui de la mesure."""
    if not isinstance(chantier, dict) or chantier.get("type") not in MESURES_RESTRICTION:
        chantier = chantier_de(mesure)
    base = chantier_defaut(nature_de(chantier), voie, chantier.get("heure_debut", "08:00"),
                           chantier.get("heure_fin", "17:00"))
    base.update({k: v for k, v in chantier.items() if k in base or k == "libelle"})
    return base


def _completer_deroulement(mesure: dict, voie: dict) -> None:
    mode = mode_calcul(mesure)
    if mode == "serie":
        serie = mesure.get("serie") if isinstance(mesure.get("serie"), dict) else {}
        mesure["serie"] = {
            "distance_km": serie.get("distance_km", DISTANCE_SERIE_DEFAUT_KM),
            "aval": _completer_chantier(serie.get("aval"), voie, mesure),
        }
    elif mode == "phases":
        phases = mesure.get("phases") if isinstance(mesure.get("phases"), list) else []
        phases = phases or phases_defaut(mesure)
        mesure["phases"] = []
        for k, p in enumerate(phases):
            p = _completer_chantier(p, voie, mesure)
            p["libelle"] = (p.get("libelle") or "").strip() or f"Phase {k + 1}"
            mesure["phases"].append(p)
        caler_horaires(mesure)


def ordre_inverse(donnees: dict, indice: int) -> bool:
    """Série sur les deux sens : les usagers du sens 2 rencontrent le
    chantier 2 en premier. Le chantier 1 est le premier rencontré dans le
    sens 1, ou dans le seul sens concerné."""
    return indice == 1 and indices_sens(donnees) == [0, 1]


def texte_ordre(donnees: dict) -> str:
    """Ordre de passage des usagers, pour l'écran et la note."""
    indices = indices_sens(donnees)
    if indices == [0, 1]:
        return (f"{libelle_sens(donnees, 0)} : chantier 1 puis chantier 2 ; "
                f"{libelle_sens(donnees, 1)} : chantier 2 puis chantier 1")
    return f"{libelle_sens(donnees, indices[0])} : chantier 1 puis chantier 2"


def _periodes(minutes: set[int]) -> str:
    plages = _plages_continues(minutes)
    if plages == [(0, JOUR_MIN)]:
        return "toute la journée"
    return " et ".join(f"de {texte_minutes(d)} à {texte_minutes(d + n)}" for d, n in plages)


def chevauchements(phases: list[dict]) -> list[str]:
    """Une seule phase peut être en place à la fois (contrôle à la minute,
    passage de minuit compris)."""
    messages = []
    noms = [p.get("libelle") or f"Phase {k + 1}" for k, p in enumerate(phases)]
    plages = [plage_chantier(p) for p in phases]
    minutes = [_minutes_couvertes(p) for p in plages]
    for i in range(len(phases)):
        for j in range(i + 1, len(phases)):
            commun = minutes[i] & minutes[j]
            if commun:
                messages.append(
                    f"Les phases « {noms[i]} » ({texte_minutes(plages[i][0])} – "
                    f"{texte_minutes(sum(plages[i]))}) et « {noms[j]} » "
                    f"({texte_minutes(plages[j][0])} – {texte_minutes(sum(plages[j]))}) se "
                    f"chevauchent {_periodes(commun)} : une seule phase peut être en place à "
                    f"la fois.")
    return messages


def _minuscule(texte: str) -> str:
    return texte[:1].lower() + texte[1:]


def incoherences_mode(donnees: dict) -> list[str]:
    """Ce qui empêche de calculer une série ou des phases, à corriger à
    l'étape 2 (le chantier 1 d'une série est contrôlé comme une mesure simple)."""
    m, voie = donnees["mesure"], donnees["voie"]
    mode = mode_calcul(m)
    if mode == "simple":
        return []
    messages = []
    if mode == "serie":
        distance = (m.get("serie") or {}).get("distance_km") or 0
        if distance <= 0:
            messages.append("Distance nulle entre les deux chantiers : ils n'en font qu'un. "
                            "Indiquez la distance qui les sépare, ou choisissez « Un seul "
                            "chantier ».")
        a_controler = chantiers(m)[1:]
    else:
        a_controler = chantiers(m)
        if not PHASES_MIN <= len(a_controler) <= PHASES_MAX:
            messages.append(f"{len(a_controler)} phase(s) : il en faut de {PHASES_MIN} à "
                            f"{PHASES_MAX}.")
    natures = natures_possibles(voie)
    voies = int(voie["voies_par_sens"])
    for nom, c in a_controler:
        nature = nature_de(c)
        erreurs = restriction_de(c).erreurs(voies)
        if erreurs:
            messages += [f"{nom} : {_minuscule(e)}" for e in erreurs]
        elif nature not in natures:
            messages.append(f"{nom} : « {NATURES_RESTRICTION[nature]['libelle']} » n'est pas "
                            f"proposée pour cette voie (étape 1).")
    if mode == "phases":
        messages += chevauchements(m.get("phases") or [])
    return messages


def description_chantier(chantier: dict) -> str:
    """« Neutralisation de voie(s) (voies neutralisées : 1), de 08:00 à 12:00 »."""
    details =" ; ".join(f"{_minuscule(l)} : {v}"
                         for l, v in parametres_mesure(restriction_de(chantier)))
    debut, duree = plage_chantier(chantier)
    horaires = ("toute la journée" if duree >= JOUR_MIN
                else f"de {texte_minutes(debut)} à {texte_minutes(debut + duree)}")
    texte = NATURES_RESTRICTION[nature_de(chantier)]["libelle"]
    return f"{texte}{f' ({details})' if details else ''}, {horaires}"


def capacite_chantier(donnees: dict, chantier: dict) -> int | None:
    """Capacité pendant le chantier (UVP/h), None s'il est incohérent."""
    infra = infrastructure(donnees)
    try:
        return int(restriction_de(chantier).calculer_capacite_residuelle(
            infra.capacite_theorique(), infra.nombre_voies, infra.capacite_par_voie,
            infra.type_chaussee))
    except (ValueError, KeyError):
        return None


# ══════════════════════════════════════════════════════════════════════
#  Ce que la mesure demande
# ══════════════════════════════════════════════════════════════════════

def libelle_voie(voie: dict) -> str:
    t = TYPES_VOIE.get(voie.get("type"), {})
    texte = t.get("libelle", voie.get("type", ""))
    if t.get("sens_unique_possible") and not voie.get("double_sens"):
        texte += " — sens unique"
    return texte


def libelle_mesure(mesure: dict) -> str:
    """« Rétrécissement », « Rétrécissement — deux chantiers en série »,
    « Rétrécissement et basculement de chaussée — 3 phases dans la journée »."""
    libelle = MESURES.get(mesure.get("type"), {}).get("libelle", mesure.get("type", ""))
    mode = mode_calcul(mesure)
    if mode == "simple":
        return libelle
    types = []
    for _, c in chantiers(mesure):
        if c.get("type") not in types:
            types.append(c.get("type"))
    noms = [MESURES.get(t, {}).get("libelle", str(t)) for t in types] or [libelle]
    noms = [noms[0]] + [_minuscule(n) for n in noms[1:]]
    texte = noms[0] if len(noms) == 1 else ", ".join(noms[:-1]) + " et " + noms[-1]
    if mode == "serie":
        return f"{texte} — deux chantiers en série"
    return f"{texte} — {len(mesure.get('phases') or [])} phases dans la journée"


def mesures_possibles(voie: dict) -> list[str]:
    """Mesures proposées pour la voie : celles des collectivités, plus celles
    du réseau structurant quand la voie en fait partie."""
    structurant = TYPES_VOIE.get(voie.get("type"), {}).get("groupe") == "structurant"
    possibles = []
    for cle, m in MESURES.items():
        if m["groupe"] == "structurant" and not structurant:
            continue
        if cle == "alternat" and not (voie.get("double_sens") and int(voie.get("voies_par_sens", 1)) == 1):
            continue
        if cle == "basculement" and not voie.get("double_sens"):
            continue
        possibles.append(cle)
    return possibles


def indices_sens(donnees: dict) -> list[int]:
    """Sens dont il faut le trafic sur l'axe : 0 = sens 1, 1 = sens 2."""
    voie, mesure = donnees["voie"], donnees["mesure"]
    if not voie.get("double_sens") or mesure["type"] == "carrefour":
        return [0]
    if mesure["type"] == "alternat":
        return [0, 1]
    return {"les_deux": [0, 1], "sens1": [0], "sens2": [1]}.get(mesure.get("sens"), [0, 1])


def libelle_sens(donnees: dict, indice: int) -> str:
    if donnees["mesure"]["type"] == "carrefour":
        return "Branche du carrefour concernée"
    libelle = (donnees["trafic"]["sens"][indice].get("libelle") or "").strip()
    return libelle or f"Sens {indice + 1}"


# ══════════════════════════════════════════════════════════════════════
#  Lecture des formulaires
# ══════════════════════════════════════════════════════════════════════

class ErreursSaisie(ValueError):
    """Saisie à corriger : messages lisibles et étape où les corriger.

    enregistrable : saisie lisible mais incohérente (phases qui se chevauchent,
    par exemple), à enregistrer telle quelle pour que l'utilisateur la corrige
    sur place au lieu de la ressaisir ; le calcul la refuse (calcul.controler)."""

    def __init__(self, messages: list[str], etape: str = "", enregistrable=None):
        super().__init__("; ".join(messages))
        self.messages = messages
        self.etape = etape
        self.enregistrable = enregistrable


def lire_nombre(texte, defaut=None, entier=False):
    """« 1 234,5 » → 1234.5 ; vide → defaut. Lève ValueError si illisible."""
    if texte is None:
        return defaut
    s = str(texte).strip().replace(" ", "").replace("\xa0", "").replace(" ", "")
    if s == "":
        return defaut
    s = s.replace(",", ".")
    valeur = float(s)
    if entier:
        if valeur != int(valeur):
            raise ValueError(texte)
        return int(valeur)
    return valeur


def lire_heure(texte: str) -> time:
    s = (texte or "").strip().replace("h", ":").replace("H", ":")
    if s.endswith(":"):
        s += "00"
    heures, _, minutes = s.partition(":")
    h, m = int(heures), int(minutes or 0)
    if h == 24 and m == 0:
        h = 0
    return time(h, m)


def heure_texte(t: time) -> str:
    return f"{t.hour:02d}:{t.minute:02d}"


def _champ(form, nom, erreurs, libelle, defaut=None, entier=False, mini=None, maxi=None):
    try:
        valeur = lire_nombre(form.get(nom), defaut, entier)
    except ValueError:
        erreurs.append(f"{libelle} : « {form.get(nom)} » n'est pas un nombre.")
        return defaut
    if valeur is None:
        return None
    if mini is not None and valeur < mini:
        erreurs.append(f"{libelle} : au moins {mini}.")
    if maxi is not None and valeur > maxi:
        erreurs.append(f"{libelle} : au plus {maxi}.")
    return valeur


def lire_voie(form, ancienne: dict) -> dict:
    erreurs: list[str] = []
    type_voie = form.get("type", ancienne.get("type"))
    if type_voie not in TYPES_VOIE:
        raise ErreursSaisie(["Type de voie inconnu."], "voie")
    t = TYPES_VOIE[type_voie]
    defaut = voie_defaut(type_voie)
    ancien_type = ancienne.get("type") if ancienne.get("type") in TYPES_VOIE else type_voie
    ancien_defaut = voie_defaut(ancien_type)
    change = type_voie != ancien_type
    voie = {**defaut, **{k: v for k, v in ancienne.items() if k in defaut}}
    voie["type"] = type_voie
    for cle, libelle, entier, mini, maxi in (
            ("voies_par_sens", "Voies par sens", True, 1, 6),
            ("capacite_par_voie", "Capacité par voie", True, 200, 3000),
            ("vitesse_libre", "Vitesse", False, 10, 130)):
        valeur = _champ(form, cle, erreurs, libelle, voie[cle], entier, mini, maxi)
        # Changement de type : une valeur restée à la valeur par défaut de
        # l'ancien type prend celle du nouveau ; une valeur retouchée est gardée.
        if change and valeur == ancien_defaut[cle]:
            valeur = defaut[cle]
        voie[cle] = valeur
    voie["justification_capacite"] = (form.get("justification_capacite") or "").strip()[:500]
    voie["milieu_urbain"] = form.get("milieu_urbain") == "1"
    voie["pente"] = form.get("pente") == "1"
    voie["echangeur"] = form.get("echangeur") == "1"
    voie["double_sens"] = (form.get("sens_unique") != "1") if t["sens_unique_possible"] \
        else t["double_sens"]
    if (voie["capacite_par_voie"] != defaut["capacite_par_voie"]
            and not voie["justification_capacite"]):
        erreurs.append("Capacité modifiée : indiquez sa justification, reprise dans la note "
                       "de calcul.")
    if erreurs:
        raise ErreursSaisie(erreurs, "voie")
    return voie


def lire_mesure(form, ancienne: dict, voie: dict) -> dict:
    erreurs: list[str] = []
    type_mesure = form.get("type", ancienne.get("type"))
    if type_mesure not in MESURES:
        raise ErreursSaisie(["Type de mesure inconnu."], "mesure")
    if type_mesure not in mesures_possibles(voie):
        raise ErreursSaisie([f"« {MESURES[type_mesure]['libelle']} » ne s'applique pas à "
                             f"cette voie."], "mesure")
    change = type_mesure != ancienne.get("type")
    m = mesure_defaut(type_mesure, voie)
    if not change:
        m.update({k: v for k, v in ancienne.items() if k in m})
    m["type"] = type_mesure
    # Le déroulement (série, phases) se garde d'une restriction à l'autre.
    restriction_ = type_mesure in MESURES_RESTRICTION
    if restriction_ and ancienne.get("type") in MESURES_RESTRICTION:
        for cle in ("mode_calcul", "serie", "phases"):
            if cle in ancienne:
                m[cle] = copy.deepcopy(ancienne[cle])

    for cle in ("heure_debut", "heure_fin"):
        if form.get(cle) is not None:
            try:
                m[cle] = heure_texte(lire_heure(form.get(cle)))
            except ValueError:
                erreurs.append(f"Heure « {form.get(cle)} » illisible (attendu HH:MM).")
    if form.get("sens") in SENS_CONCERNES and voie.get("double_sens"):
        m["sens"] = form.get("sens")
    if not voie.get("double_sens"):
        m["sens"] = "sens1"

    ancien_deroulement = deroulement = mode_calcul(m)
    if restriction_:
        if form.get("mode_calcul") in MODES_CALCUL:
            deroulement = m["mode_calcul"] = form.get("mode_calcul")
        if deroulement == "serie" and not m.get("serie"):
            m["serie"] = serie_defaut(m)
        if deroulement == "phases" and not m.get("phases"):
            m["phases"] = phases_defaut(m)
        _completer_deroulement(m, voie)

    if change or deroulement != ancien_deroulement:
        # Nouveau type ou nouveau déroulement : on garde les horaires saisis, le
        # reste vient des défauts ou de ce qui était enregistré.
        if erreurs:
            raise ErreursSaisie(erreurs, "mesure")
        return m

    # En phases, chaque phase a ses paramètres : la mesure n'en a pas d'autres.
    t = None if deroulement == "phases" else type_mesure
    if t == "alternat":
        m["longueur_m"] = _champ(form, "longueur_m", erreurs, "Longueur de l'alternat",
                                 m["longueur_m"], True, 10, 3000)
        mode = form.get("mode", m["mode"])
        m["mode"] = mode if mode in MODES_ALTERNAT else "feux_optimises"
        m["vert_sens1_s"] = _champ(form, "vert_sens1_s", erreurs, "Vert du sens 1",
                                   m["vert_sens1_s"], True, 10, 300)
        m["vert_sens2_s"] = _champ(form, "vert_sens2_s", erreurs, "Vert du sens 2",
                                   m["vert_sens2_s"], True, 10, 300)
    elif t == "deviation":
        m["longueur_km"] = _champ(form, "longueur_km", erreurs, "Longueur de la déviation",
                                  m["longueur_km"], False, 0.1, 200)
        m["vitesse_kmh"] = _champ(form, "vitesse_kmh", erreurs, "Vitesse sur la déviation",
                                  m["vitesse_kmh"], False, 5, 130)
        m["longueur_directe_km"] = _champ(form, "longueur_directe_km", erreurs,
                                          "Longueur de l'itinéraire fermé",
                                          m["longueur_directe_km"], False, 0.05, 200)
        m["vitesse_directe_kmh"] = _champ(form, "vitesse_directe_kmh", erreurs,
                                          "Vitesse sur l'itinéraire fermé",
                                          m["vitesse_directe_kmh"], False, 5, 130)
        m["capacite_point_critique"] = _champ(form, "capacite_point_critique", erreurs,
                                              "Capacité du point critique",
                                              m["capacite_point_critique"], True, 50, 6000)
        m["voies_point_critique"] = _champ(form, "voies_point_critique", erreurs,
                                           "Voies au point critique",
                                           m["voies_point_critique"], True, 1, 6)
        m["part_deviee"] = _champ(form, "part_deviee", erreurs, "Part du trafic déviée",
                                  m["part_deviee"], False, 0, 100)
        m["libelle_point_critique"] = (form.get("libelle_point_critique") or "").strip()[:200]
    elif t == "retrecissement":
        mode = form.get("mode", m["mode"])
        m["mode"] = mode if mode in MODES_RETRECISSEMENT else "reduction_largeur"
        largeur = form.get("largeur_residuelle", m["largeur_residuelle"])
        m["largeur_residuelle"] = largeur if largeur in COEFFICIENTS_LARGEUR else "3.00"
        m["voies_neutralisees"] = _champ(form, "voies_neutralisees", erreurs,
                                         "Voies neutralisées", m["voies_neutralisees"],
                                         True, 1, 6)
        if m["mode"] == "neutralisation" and m["voies_neutralisees"] >= int(voie["voies_par_sens"]):
            erreurs.append(
                ("Chantier 1 : il" if deroulement == "serie" else "Il")
                + " doit rester au moins une voie ouverte dans chaque sens concerné. "
                "Pour une voie à une file par sens, choisissez un alternat ou une "
                "route barrée avec déviation.")
    elif t == "carrefour":
        env = form.get("environnement", m["environnement"])
        m["environnement"] = env if env in DEBITS_SATURATION else "urbain"
        m["debit_saturation"] = _champ(form, "debit_saturation", erreurs,
                                       "Débit de saturation", None, True, 300, 2500)
        for cle, libelle, mini, maxi in (
                ("voies_normal", "Voies en temps normal", 1, 6),
                ("vert_normal_s", "Vert utile en temps normal", 5, 180),
                ("cycle_normal_s", "Cycle en temps normal", 20, 240),
                ("voies_chantier", "Voies pendant le chantier", 1, 6),
                ("vert_chantier_s", "Vert utile pendant le chantier", 5, 180),
                ("cycle_chantier_s", "Cycle pendant le chantier", 20, 240)):
            m[cle] = _champ(form, cle, erreurs, libelle, m[cle], True, mini, maxi)
        if not erreurs:
            if m["vert_normal_s"] >= m["cycle_normal_s"] or m["vert_chantier_s"] >= m["cycle_chantier_s"]:
                erreurs.append("Le vert utile doit être plus court que le cycle.")
    elif t == "basculement":
        m["voies_basculement"] = _champ(form, "voies_basculement", erreurs,
                                        "Voies laissées au sens du chantier",
                                        m["voies_basculement"], True, 0, 6)
    elif t == "coupure_bretelle":
        m["voies_bretelle"] = _champ(form, "voies_bretelle", erreurs, "Voies de la bretelle",
                                     m["voies_bretelle"], True, 1, 3)
        m["capacite_voie_bretelle"] = _champ(form, "capacite_voie_bretelle", erreurs,
                                             "Capacité par voie de bretelle",
                                             m["capacite_voie_bretelle"], True, 200, 2500)
        m["intersection_saturee"] = form.get("intersection_saturee") == "1"

    incoherences: list[str] = []
    if deroulement == "serie":
        _lire_serie(form, m, voie, erreurs)
    elif deroulement == "phases":
        _lire_phases(form, m, voie, erreurs, incoherences)
    if erreurs:
        raise ErreursSaisie(erreurs + incoherences, "mesure")
    if incoherences:
        raise ErreursSaisie(incoherences, "mesure", enregistrable=m)
    return m


def _lire_chantier(form, prefixe: str, ancien: dict, voie: dict, nom: str,
                   erreurs: list[str]) -> dict:
    """Chantier 2 d'une série ou phase, champs préfixés (aval_…, phase_0_…).
    Seuls les paramètres de la nature choisie sont relus ; un bloc absent du
    formulaire garde ce qui était enregistré."""
    nature = form.get(f"{prefixe}nature")
    if nature is None:
        return ancien
    if nature not in natures_possibles(voie):
        libelle = NATURES_RESTRICTION.get(nature, {}).get("libelle", nature)
        erreurs.append(f"{nom} : « {libelle} » n'est pas proposée pour cette voie.")
        return ancien
    n = NATURES_RESTRICTION[nature]
    if n["type"] == ancien.get("type"):
        c = copy.deepcopy(ancien)
    else:
        c = chantier_defaut(nature, voie, ancien["heure_debut"], ancien["heure_fin"])
        if "libelle" in ancien:
            c["libelle"] = ancien["libelle"]
    if "mode" in n:
        c["mode"] = n["mode"]
    for cle in ("heure_debut", "heure_fin"):
        brut = form.get(prefixe + cle)
        if brut is not None:
            try:
                c[cle] = heure_texte(lire_heure(brut))
            except ValueError:
                erreurs.append(f"{nom} : heure « {brut} » illisible (attendu HH:MM).")
    if nature == "reduction_largeur":
        largeur = form.get(prefixe + "largeur_residuelle", c["largeur_residuelle"])
        c["largeur_residuelle"] = largeur if largeur in COEFFICIENTS_LARGEUR else "3.00"
    elif nature == "neutralisation":
        c["voies_neutralisees"] = _champ(form, prefixe + "voies_neutralisees", erreurs,
                                         f"{nom}, voies neutralisées", c["voies_neutralisees"],
                                         True, 1, 6)
    elif nature == "basculement":
        c["voies_basculement"] = _champ(form, prefixe + "voies_basculement", erreurs,
                                        f"{nom}, voies laissées au sens du chantier",
                                        c["voies_basculement"], True, 0, 6)
    elif nature == "coupure_bretelle":
        c["voies_bretelle"] = _champ(form, prefixe + "voies_bretelle", erreurs,
                                     f"{nom}, voies de la bretelle", c["voies_bretelle"],
                                     True, 1, 3)
        c["capacite_voie_bretelle"] = _champ(form, prefixe + "capacite_voie_bretelle", erreurs,
                                             f"{nom}, capacité par voie de bretelle",
                                             c["capacite_voie_bretelle"], True, 200, 2500)
        c["intersection_saturee"] = form.get(prefixe + "intersection_saturee") == "1"
    return c


def _lire_serie(form, m: dict, voie: dict, erreurs: list[str]) -> None:
    serie = m["serie"]
    brut = form.get("distance_km")
    if brut is not None:
        try:
            distance = lire_nombre(brut, None)
        except ValueError:
            erreurs.append(f"Distance entre les deux chantiers : « {brut} » n'est pas un nombre.")
            distance = serie["distance_km"]
        if distance is None:
            erreurs.append("Indiquez la distance entre les deux chantiers (au moins 0,05 km, "
                           "soit 50 m).")
        elif distance <= 0:
            erreurs.append("Distance nulle entre les deux chantiers : ils n'en font qu'un. "
                           "Indiquez la distance qui les sépare (au moins 0,05 km, soit 50 m), "
                           "ou choisissez « Un seul chantier ».")
        elif distance < DISTANCE_SERIE_MIN_KM:
            erreurs.append("Distance entre les deux chantiers : au moins 0,05 km (50 m) ; plus "
                           "près, ils n'en font qu'un.")
        elif distance > DISTANCE_SERIE_MAX_KM:
            erreurs.append("Distance entre les deux chantiers : au plus 50 km.")
        else:
            serie["distance_km"] = distance
    serie["aval"] = _lire_chantier(form, "aval_", serie["aval"], voie, "Chantier 2", erreurs)
    erreurs += [f"Chantier 2 : {_minuscule(e)}"
                for e in restriction_de(serie["aval"]).erreurs(int(voie["voies_par_sens"]))]


def _lire_phases(form, m: dict, voie: dict, erreurs: list[str],
                 incoherences: list[str]) -> None:
    """Tableau des phases, et les boutons « Ajouter une phase » et « Retirer »
    (action=ajouter_phase, action=retirer_phase_<rang>). Chevauchements et
    voies toutes neutralisées sont enregistrés et signalés (incoherences)."""
    anciennes = m["phases"]
    phases = anciennes
    if "nb_phases" in form:
        try:
            nombre = int(form.get("nb_phases"))
        except (TypeError, ValueError):
            nombre = len(anciennes)
        phases = []
        for k in range(max(0, min(nombre, PHASES_MAX))):
            ancienne = anciennes[k] if k < len(anciennes) else nouvelle_phase(phases or anciennes)
            brut = form.get(f"phase_{k}_libelle")
            libelle = ((brut.strip()[:80] if brut is not None else ancienne.get("libelle", ""))
                       or f"Phase {k + 1}")
            p = _lire_chantier(form, f"phase_{k}_", ancienne, voie, libelle, erreurs)
            p["libelle"] = libelle
            phases.append(p)
    action = form.get("action") or ""
    if action == "ajouter_phase":
        if len(phases) >= PHASES_MAX:
            erreurs.append(f"{PHASES_MAX} phases au plus.")
        else:
            phases.append(nouvelle_phase(phases))
    elif action.startswith("retirer_phase_"):
        rang = action.removeprefix("retirer_phase_")
        if len(phases) <= PHASES_MIN:
            erreurs.append(f"Il faut au moins {PHASES_MIN} phases ; pour une seule, choisissez "
                           f"« Un seul chantier ».")
        elif rang.isdigit() and int(rang) < len(phases):
            del phases[int(rang)]
            for k, p in enumerate(phases):
                if re.fullmatch(r"Phase \d+", p["libelle"]):
                    p["libelle"] = f"Phase {k + 1}"
    if not PHASES_MIN <= len(phases) <= PHASES_MAX:
        erreurs.append(f"{len(phases)} phase(s) : il en faut de {PHASES_MIN} à {PHASES_MAX}.")
    m["phases"] = phases
    caler_horaires(m)
    voies = int(voie["voies_par_sens"])
    for p in phases:
        incoherences += [f"{p['libelle']} : {_minuscule(e)}"
                         for e in restriction_de(p).erreurs(voies)]
    incoherences += chevauchements(phases)


def lire_serie_horaire(form, prefixe: str, erreurs: list[str], libelle: str,
                       pourcentage: bool = False) -> list:
    """24 valeurs nommées prefixe_0 … prefixe_23 ; vide → None."""
    valeurs = []
    for h in HEURES:
        brut = form.get(f"{prefixe}_{h}")
        try:
            v = lire_nombre(brut, None, entier=not pourcentage)
        except ValueError:
            erreurs.append(f"{libelle}, {h:02d} h : « {brut} » n'est pas un nombre"
                           f"{'' if pourcentage else ' entier'}.")
            v = None
        if v is not None:
            if v < 0:
                erreurs.append(f"{libelle}, {h:02d} h : valeur négative.")
            if pourcentage:
                if v > 100:
                    erreurs.append(f"{libelle}, {h:02d} h : au plus 100 %.")
                v = round(v / 100.0, 4)
            elif v > 10000:
                erreurs.append(f"{libelle}, {h:02d} h : {v} véh/h, valeur inhabituelle.")
        valeurs.append(v)
    return valeurs


def lire_source(form, prefixe: str = "source") -> dict:
    source = source_defaut()
    for cle in source:
        source[cle] = (form.get(f"{prefixe}_{cle}") or "").strip()[:300]
    if source["nature"] not in NATURES_SOURCE:
        source["nature"] = ""
    return source


def lire_trafic(form, ancien: dict, donnees: dict) -> dict:
    erreurs: list[str] = []
    trafic = copy.deepcopy(ancien)
    taux = _champ(form, "taux_pl", erreurs, "Part de poids lourds", None, False, 0, 100)
    if taux is not None:
        trafic["taux_pl"] = round(taux / 100.0, 4)
    coeff = _champ(form, "coeff_uvp_pl", erreurs, "Équivalence d'un PL", COEFF_UVP_PL_DEFAUT,
                   False, 1.0, 5.0)
    trafic["coeff_uvp_pl"] = coeff
    trafic["justification_coeff"] = (form.get("justification_coeff") or "").strip()[:500]
    if abs(coeff - COEFF_UVP_PL_DEFAUT) > 1e-9 and not trafic["justification_coeff"]:
        erreurs.append("Équivalence PL modifiée : indiquez sa justification, reprise dans "
                       "la note de calcul.")
    for i in (0, 1):
        libelle = (form.get(f"libelle_sens_{i}") or "").strip()[:80]
        if libelle:
            trafic["sens"][i]["libelle"] = libelle
        if f"debit_{i}_0" in form:
            trafic["sens"][i]["debits"] = lire_serie_horaire(
                form, f"debit_{i}", erreurs, libelle_sens(donnees, i))
            trafic["sens"][i]["pl"] = lire_serie_horaire(
                form, f"pl_{i}", erreurs, f"PL, {libelle_sens(donnees, i)}", pourcentage=True)
        if f"dev_debit_{i}_0" in form:
            trafic["deviation"]["sens"][i]["debits"] = lire_serie_horaire(
                form, f"dev_debit_{i}", erreurs, f"Déviation, {libelle_sens(donnees, i)}")
            trafic["deviation"]["sens"][i]["pl"] = lire_serie_horaire(
                form, f"dev_pl_{i}", erreurs, f"PL déviation, {libelle_sens(donnees, i)}",
                pourcentage=True)
    if "source_nature" in form:
        trafic["source"] = lire_source(form, "source")
    if "dev_source_nature" in form:
        trafic["deviation"]["source"] = lire_source(form, "dev_source")
    if erreurs:
        raise ErreursSaisie(erreurs, "trafic")
    return trafic


def lire_calcul(form, ancien: dict) -> dict:
    erreurs: list[str] = []
    calcul = copy.deepcopy(ancien)
    calcul["report"] = form.get("report") == "1"
    f = calcul["fenetre"]
    # Durée et pas absents du formulaire (mesure en phases, sans fenêtre
    # horaire) : on garde les valeurs enregistrées.
    if "duree_h" in form:
        duree_h = _champ(form, "duree_h", erreurs, "Durée de l'intervention", None, False,
                         0.25, 24)
        f["duree_min"] = None if duree_h is None else int(round(duree_h * 60 / 5) * 5)
    if "pas_min" in form:
        pas = _champ(form, "pas_min", erreurs, "Pas de la fenêtre", 30, True)
        f["pas_min"] = pas if pas in (15, 30, 60) else 30
    f["file_max_m"] = _champ(form, "file_max_m", erreurs, "File maximale admise", None, True, 0, 20000)
    f["attente_max_s"] = _champ(form, "attente_max_s", erreurs, "Attente maximale au rouge",
                                None, True, 30, 600)
    f["retard_max_min"] = _champ(form, "retard_max_min", erreurs, "Retard maximal admis",
                                 None, False, 0, 600)
    f["tolerance_pct"] = _champ(form, "tolerance_pct", erreurs, "Marge sur le trafic", 10,
                                False, 0, 50)
    if erreurs:
        raise ErreursSaisie(erreurs, "calcul")
    return calcul


# ══════════════════════════════════════════════════════════════════════
#  Contrôles transverses
# ══════════════════════════════════════════════════════════════════════

def trafic_manquant(donnees: dict) -> list[str]:
    """Heures sans débit pour les sens que la mesure demande."""
    manques = []
    trafic = donnees["trafic"]
    blocs = [("", trafic["sens"])]
    if donnees["mesure"]["type"] == "deviation":
        blocs.append(("itinéraire de déviation, ", trafic["deviation"]["sens"]))
    for prefixe, sens in blocs:
        for i in indices_sens(donnees):
            vides = [h for h, v in enumerate(sens[i]["debits"]) if v is None]
            if vides:
                heures = ", ".join(f"{h:02d} h" for h in vides[:6])
                if len(vides) > 6:
                    heures += f" (et {len(vides) - 6} autres)"
                manques.append(f"Trafic {prefixe}{libelle_sens(donnees, i)} : aucune valeur "
                               f"pour {heures}. Saisissez 0 si le trafic est nul.")
    return manques


def etapes_faites(donnees: dict, resultats: dict | None) -> dict[str, bool]:
    return {
        "voie": True,
        "mesure": not incoherences_mode(donnees),
        "trafic": not trafic_manquant(donnees),
        "calcul": resultats is not None,
        "resultats": resultats is not None,
    }


def duree_mesure_min(mesure: dict) -> int:
    """Durée de toute la mesure : du premier début à la dernière fin pour
    deux chantiers en série ou des phases."""
    return plage_mesure(mesure)[1]


# ══════════════════════════════════════════════════════════════════════
#  Traduction vers le moteur
# ══════════════════════════════════════════════════════════════════════

def infrastructure(donnees: dict) -> Infrastructure:
    v = donnees["voie"]
    return Infrastructure(
        type_chaussee=TYPES_VOIE[v["type"]]["type_chaussee"],
        nombre_voies=int(v["voies_par_sens"]),
        capacite_par_voie=int(v["capacite_par_voie"]),
        milieu_urbain=bool(v.get("milieu_urbain")),
        pente_significative=bool(v.get("pente")),
        echangeur_proche=bool(v.get("echangeur")),
        vitesse_libre=float(v["vitesse_libre"]),
    )


class CreneauHoraire(CreneauTrafic):
    """Créneau d'une heure pile, de h:00 à h+1:00. Même réponse que
    CreneauTrafic.contient, sans reconvertir ses heures à chaque appel : le
    moteur interroge les créneaux à chaque pas de 5 minutes, et la fenêtre
    horaire enchaîne une centaine de calculs (deux fois plus vite)."""

    def contient(self, t_minutes: int) -> bool:
        debut = self.heure_debut.hour * 60
        return debut <= t_minutes < debut + 60


def trafic_moteur(sens: dict, trafic: dict) -> DonneesTrafic:
    """24 créneaux d'une heure ; la part de PL d'une heure prime sur la part globale."""
    creneaux = []
    for h in HEURES:
        debit = sens["debits"][h]
        pl = sens.get("pl", [None] * 24)[h]
        creneaux.append(CreneauHoraire(time(h, 0), time((h + 1) % 24, 0),
                                       int(debit or 0), pl))
    return DonneesTrafic(creneaux=creneaux, taux_pl=float(trafic["taux_pl"]),
                         coeff_uvp_pl=float(trafic["coeff_uvp_pl"]))


def restriction(donnees: dict) -> Restriction:
    """Restriction de la mesure (en série : le chantier 1)."""
    return restriction_de(donnees["mesure"])


def restriction_serie(donnees: dict, indice: int = 0) -> RestrictionSerie:
    """Les deux chantiers dans l'ordre où les usagers du sens indice les
    rencontrent : amont d'abord (voir ordre_inverse)."""
    m = donnees["mesure"]
    premier, second = restriction_de(m), restriction_de(m["serie"]["aval"])
    if ordre_inverse(donnees, indice):
        premier, second = second, premier
    return RestrictionSerie(restriction_amont=premier, restriction_aval=second,
                            distance_km=float(m["serie"]["distance_km"]))


def phases_temporelles(donnees: dict) -> PhasesTemporelles:
    return PhasesTemporelles(phases=[PhaseTemporelle(restriction=restriction_de(p), libelle=nom)
                                     for nom, p in chantiers(donnees["mesure"])])


def restriction_de(m: dict) -> Restriction:
    """Restriction du moteur pour une mesure, un chantier de série ou une phase."""
    r = Restriction(heure_debut=lire_heure(m["heure_debut"]), heure_fin=lire_heure(m["heure_fin"]))
    if m["type"] == "retrecissement":
        r.type_restriction = m["mode"]
        r.largeur_residuelle = m["largeur_residuelle"]
        r.voies_neutralisees = int(m["voies_neutralisees"])
    elif m["type"] == "basculement":
        r.type_restriction = "basculement"
        r.voies_basculement = int(m["voies_basculement"])
    elif m["type"] == "coupure_bretelle":
        r.type_restriction = "coupure"
        r.voies_bretelle = int(m["voies_bretelle"])
        r.capacite_voie_bretelle = int(m["capacite_voie_bretelle"])
        r.intersection_saturee = bool(m["intersection_saturee"])
    else:
        raise ValueError(f"Mesure sans restriction historique : {m['type']}")
    return r


def alternat(donnees: dict) -> AlternatDeuxSens:
    m = donnees["mesure"]
    return AlternatDeuxSens(
        longueur_m=int(m["longueur_m"]), mode=m["mode"],
        vert_sens1_s=int(m["vert_sens1_s"]), vert_sens2_s=int(m["vert_sens2_s"]),
        heure_debut=lire_heure(m["heure_debut"]), heure_fin=lire_heure(m["heure_fin"]),
    )


def deviation(donnees: dict) -> Deviation:
    m = donnees["mesure"]
    return Deviation(
        longueur_km=float(m["longueur_km"]), vitesse_kmh=float(m["vitesse_kmh"]),
        longueur_directe_km=float(m["longueur_directe_km"]),
        vitesse_directe_kmh=float(m["vitesse_directe_kmh"]),
        capacite_point_critique=float(m["capacite_point_critique"]),
        part_deviee=float(m["part_deviee"]) / 100.0,
        voies_point_critique=int(m["voies_point_critique"]),
        libelle_point_critique=m.get("libelle_point_critique", ""),
        heure_debut=lire_heure(m["heure_debut"]), heure_fin=lire_heure(m["heure_fin"]),
    )


def carrefour(donnees: dict) -> ChantierCarrefour:
    m = donnees["mesure"]

    def branche(suffixe: str) -> BrancheCarrefour:
        return BrancheCarrefour(
            voies=int(m[f"voies_{suffixe}"]), vert_utile_s=float(m[f"vert_{suffixe}_s"]),
            cycle_s=float(m[f"cycle_{suffixe}_s"]), environnement=m["environnement"],
            debit_saturation=(float(m["debit_saturation"]) if m.get("debit_saturation") else None),
        )

    return ChantierCarrefour(
        branche_normale=branche("normal"), branche_chantier=branche("chantier"),
        heure_debut=lire_heure(m["heure_debut"]), heure_fin=lire_heure(m["heure_fin"]),
    )


def facteur_uvp(taux_pl: float, coeff: float) -> float:
    return (1.0 - taux_pl) + taux_pl * coeff


def avertissements_saisie(donnees: dict) -> list[str]:
    """Réglages admis mais hors des usages de référence, à afficher avant le
    calcul et à reprendre dans la note."""
    messages = []
    v, m = donnees["voie"], donnees["mesure"]
    if v.get("milieu_urbain") or v.get("pente") or v.get("echangeur"):
        messages.append("Coefficients de capacité forfaitaires (milieu urbain, pente, "
                        "échangeur) activés : ils n'ont pas de source française publiée.")
    if mode_calcul(m) != "simple":
        # Série ou phases : chaque chantier, chaque phase a ses avertissements.
        for nom, c in chantiers(m):
            messages += _avertissements_restriction(c)
            if c["heure_debut"] == c["heure_fin"]:
                messages.append(f"{nom} : heure de début égale à l'heure de fin, soit 24 heures.")
        return list(dict.fromkeys(messages))
    if m["type"] == "alternat":
        messages += alternat(donnees).avertissements()
    elif m["type"] in MESURES_RESTRICTION:
        messages += _avertissements_restriction(m)
    elif m["type"] == "carrefour":
        messages += carrefour(donnees).avertissements()
    if m["type"] == "deviation" and m["longueur_km"] < m["longueur_directe_km"]:
        messages.append("La déviation est plus courte que l'itinéraire fermé : vérifiez les "
                        "longueurs.")
    if m["heure_debut"] == m["heure_fin"]:
        messages.append("Heure de début égale à l'heure de fin : la mesure dure 24 heures.")
    return messages


def _avertissements_restriction(c: dict) -> list[str]:
    """Rétrécissement, basculement, coupure : hypothèses sans source et
    chantiers non courants."""
    messages = []
    if c["type"] == "retrecissement" and c["mode"] == "reduction_largeur":
        if float(c["largeur_residuelle"]) < 3.0:
            messages.append("Voie de moins de 3 m : le chantier n'est pas « courant » au sens "
                            "de la note technique du 14 avril 2016 ; sous 2,80 m, les poids "
                            "lourds sont en principe déviés.")
        messages.append("Le coefficient de réduction de capacité selon la largeur n'a pas de "
                        "source française publiée : c'est une hypothèse.")
    elif c["type"] == "basculement":
        messages.append("Basculement : coefficient de cohabitation de 0,80 sans source "
                        "publiée ; un basculement partiel rend le chantier non courant.")
    elif c["type"] == "coupure_bretelle":
        messages.append("Coupure par bretelle : capacité de la bretelle et coefficients de "
                        "déviation sans source publiée, à lire comme des hypothèses.")
    return messages
