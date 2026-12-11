"""
calcul.py — exécution d'un scénario.

Appelle le moteur (paquet infratrafic) selon la mesure, puis met les
résultats en forme pour la page de résultats, la note de calcul et l'export :

    {"calcule_le", "version", "mesure",
     "sens":      [{libellé, indicateurs}, …]   un par sens concerné,
     "global":    {…}                          indicateurs propres à la mesure,
     "series":    {heures, sens: [{file_m, demande, capacite, retard_min}]},
     "fenetre":   {durée, seuils, créneaux, plages recommandées, créneau prévu},
     "avertissements", "hypotheses", "parametres"}

Deux chantiers en série et plusieurs phases dans la journée gardent ce
format, dont dépend toute l'application ; ils y ajoutent "mode_calcul"
(« serie » ou « phases », absent en mode simple) et leur détail :

    série    file = longueur cumulée des files des deux chantiers, capacité =
             la plus faible des deux, retard = attente aux deux ; indicateurs
             par chantier et fusion des files ("chantiers", "fusion"), dans le
             sens, le global et les séries ;
    phases   indicateurs et capacité de chaque phase ("phases") ; série
             "phase" (rang de la phase en place, 0 entre les phases). La
             fenêtre horaire n'est pas calculée : "fenetre" n'a que le statut de
             l'horaire prévu, "sans_objet" dit pourquoi, et "plages" porte une
             seule entrée marquée "sans_objet", que la fiche du projet affiche
             telle quelle à la place des plages recommandées.

Tout est calculé une fois et enregistré : la note de calcul restitue
exactement ce que l'utilisateur a vu à l'écran.
"""

import math
from dataclasses import replace
from datetime import time

from infratrafic.calculations import fenetre as fen
from infratrafic.calculations.alternat import calculer_alternat
from infratrafic.calculations.carrefour import calculer_carrefour
from infratrafic.calculations.commun import (
    COEFF_REPORT_MIN_DEFAUT, DENSITE_CONGESTIONNEE, SEUIL_CONGESTION, SEUIL_REPORT_DEFAUT,
)
from infratrafic.calculations.deviation import calculer_deviation
from infratrafic.calculations.file_attente import debits_vehicules
from infratrafic.calculations.moteur import MoteurCalcul
from infratrafic.calculations.moteur_phases import MoteurCalculPhases
from infratrafic.calculations.moteur_serie import MoteurCalculSerie
from infratrafic.models.alternat import MODES_ALTERNAT
from infratrafic.models.restriction import RestrictionSerie
from infratrafic.models.temps import heure_en_minutes
from infratrafic.services.description import HYPOTHESES_NON_SOURCEES, parametres_mesure

from infratrafic_web import config, depot, profils
from infratrafic_web import scenario as sc
from infratrafic_web.scenario import ErreursSaisie

PAS_MIN = 5


def hhmm(minutes: int) -> str:
    minutes %= 24 * 60
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def _entier(x: float) -> int:
    return int(round(x))


# ══════════════════════════════════════════════════════════════════════
#  Contrôles avant calcul
# ══════════════════════════════════════════════════════════════════════

def controler(donnees: dict) -> None:
    """Lève ErreursSaisie (avec l'étape à reprendre) si le calcul est impossible."""
    manques = sc.trafic_manquant(donnees)
    if manques:
        raise ErreursSaisie(manques, "trafic")
    erreurs = []
    for i in sc.indices_sens(donnees):
        erreurs += [f"{sc.libelle_sens(donnees, i)} : {e}"
                    for e in sc.trafic_moteur(donnees["trafic"]["sens"][i],
                                              donnees["trafic"]).valider()]
    if erreurs:
        raise ErreursSaisie(erreurs, "trafic")
    m = donnees["mesure"]
    if m["type"] in sc.MESURES_RESTRICTION:
        mode = sc.mode_calcul(m)
        erreurs = []
        if mode != "phases":
            erreurs = sc.restriction(donnees).erreurs(int(donnees["voie"]["voies_par_sens"]))
            if mode == "serie":
                erreurs = [f"Chantier 1 : {e[:1].lower()}{e[1:]}" for e in erreurs]
        erreurs += sc.incoherences_mode(donnees)
        if erreurs:
            raise ErreursSaisie(erreurs, "mesure")
    if m["type"] in ("alternat",) and int(donnees["voie"]["voies_par_sens"]) != 1:
        raise ErreursSaisie(["L'alternat suppose une voie par sens."], "mesure")


# ══════════════════════════════════════════════════════════════════════
#  Indicateurs communs, à partir des pas de temps d'un sens
# ══════════════════════════════════════════════════════════════════════

def _pas(t, demande, capacite, stock, file_m, retard_s, actif, veh) -> dict:
    return {"t": t, "demande": demande, "capacite": capacite, "stock": stock,
            "file_m": file_m, "retard_s": retard_s, "actif": actif, "veh": veh}


def _indicateurs(pas: list[dict], fin_mesure_min: int) -> dict:
    """Indicateurs d'un sens (cahier des charges § 3.6)."""
    h = PAS_MIN / 60
    pic = max(pas, key=lambda p: p["file_m"])
    actifs = [p for p in pas if p["actif"]]
    gene = sum(p["veh"] * h * p["retard_s"] / 3600 for p in pas)
    concernes = sum(p["veh"] * h for p in pas if p["actif"] or p["stock"] > SEUIL_CONGESTION)
    en_file = [p["t"] for p in pas if p["stock"] > SEUIL_CONGESTION]

    # Résorption : premier pas, après la levée de la mesure, sans file résiduelle.
    resorption = None
    index_fin = (fin_mesure_min % (24 * 60)) // PAS_MIN
    if pas[index_fin - 1]["stock"] > SEUIL_CONGESTION:
        for k in range(len(pas)):
            p = pas[(index_fin + k) % len(pas)]
            if p["stock"] <= SEUIL_CONGESTION:
                resorption = hhmm(p["t"])
                break

    return {
        "file_max_m":           _entier(pic["file_m"]),
        "heure_file_max":       hhmm(pic["t"]) if pic["file_m"] >= 1 else None,
        "retard_max_min":       round(max(p["retard_s"] for p in pas) / 60, 1),
        "retard_moyen_min":     round(60 * gene / concernes, 1) if concernes else 0.0,
        "duree_congestion_min": len(en_file) * PAS_MIN,
        "debut_congestion":     hhmm(en_file[0]) if en_file else None,
        "resorption":           resorption,
        "gene_vh":              round(gene, 1),
        "vehicules_concernes":  _entier(concernes),
        "saturation_max":       round(max((p["demande"] / p["capacite"] for p in actifs
                                           if p["capacite"] > 0), default=0.0), 3),
        "capacite_min":         _entier(min((p["capacite"] for p in actifs), default=0.0)),
    }


def _serie(pas: list[dict], libelle: str) -> dict:
    return {
        "libelle":  libelle,
        "file_m":   [_entier(p["file_m"]) for p in pas],
        "demande":  [_entier(p["demande"]) for p in pas],
        "capacite": [_entier(p["capacite"]) for p in pas],
        "retard_min": [round(p["retard_s"] / 60, 1) for p in pas],
        "actif":    [1 if p["actif"] else 0 for p in pas],
    }


def _fin_mesure(donnees: dict) -> int:
    """Levée de la mesure (en série ou en phases : la dernière fin)."""
    m = donnees["mesure"]
    if sc.mode_calcul(m) != "simple":
        debut, duree = sc.plage_mesure(m)
        return (debut + duree) % (24 * 60)
    fin = sc.lire_heure(m["heure_fin"])
    return fin.hour * 60 + fin.minute


# ══════════════════════════════════════════════════════════════════════
#  Calcul principal, par mesure
# ══════════════════════════════════════════════════════════════════════

def _trafics(donnees: dict, bloc: str = "axe") -> dict[int, object]:
    t = donnees["trafic"]
    sens = t["sens"] if bloc == "axe" else t["deviation"]["sens"]
    return {i: sc.trafic_moteur(sens[i], t) for i in sc.indices_sens(donnees)}


def _alternat(donnees: dict, report: bool) -> tuple[list, dict]:
    infra = sc.infrastructure(donnees)
    mesure = sc.alternat(donnees)
    trafics = _trafics(donnees)
    res = calculer_alternat(infra, mesure, trafics[0], trafics[1], report)
    sortie = []
    for i, lignes in ((0, res.sens1), (1, res.sens2)):
        vehicules = debits_vehicules(trafics[i])
        pas = [_pas(p.temps_minutes, p.demande, p.capacite, p.stock, p.file_fin_rouge_m,
                    p.retard_s, p.cycle_s > 0, vehicules(p.temps_minutes)) for p in lignes]
        indic = _indicateurs(pas, _fin_mesure(donnees))
        cycles = [p.cycle_s for p in lignes if p.cycle_s > 0]
        indic.update(
            attente_rouge_max_s=_entier(max((p.attente_rouge_s for p in lignes), default=0)),
            cycle_min_s=_entier(min(cycles, default=0)),
            cycle_max_s=_entier(max(cycles, default=0)),
            file_non_resorbee=res.files[i].file_non_resorbee,
        )
        sortie.append((i, pas, indic))
    globaux = {
        "gene_vh": round(sum(ind["gene_vh"] for _, _, ind in sortie), 1),
        "rouge_integral_s": round(mesure.rouge_integral(), 1),
        "attente_max_s": _entier(res.attente_max_s()),
        "mode": MODES_ALTERNAT[mesure.mode],
    }
    return sortie, globaux


def _restriction(donnees: dict, report: bool) -> tuple[list, dict]:
    infra = sc.infrastructure(donnees)
    mesure = sc.restriction(donnees)
    sortie = []
    capacites = {}
    for i, trafic in _trafics(donnees).items():
        moteur = MoteurCalcul(infra, mesure, trafic)
        moteur.vitesse_libre = infra.vitesse_libre
        if not report:
            moteur.seuil_report = float("inf")
        res = moteur.calculer()
        vehicules = debits_vehicules(trafic)
        pas = [_pas(p.temps_minutes, p.debit_demande, p.capacite, p.stock,
                    p.longueur_bouchon * 1000,
                    3600 * p.stock / p.capacite if p.capacite > 0 else 0.0,
                    mesure.est_active(p.temps_minutes), vehicules(p.temps_minutes))
               for p in res.pas_de_temps]
        indic = _indicateurs(pas, _fin_mesure(donnees))
        vitesses = [p.vitesse_estimee for p in res.pas_de_temps if p.en_congestion]
        indic.update(file_non_resorbee=res.file_non_resorbee,
                     vitesse_file_min_kmh=round(min(vitesses), 1) if vitesses else None)
        capacites = {"capacite_nominale": _entier(res.capacite_nominale),
                     "capacite_pendant": _entier(res.capacite_residuelle),
                     "vitesse_onde_kmh": res.vitesse_onde}
        sortie.append((i, pas, indic))
    globaux = {"gene_vh": round(sum(ind["gene_vh"] for _, _, ind in sortie), 1), **capacites}
    return sortie, globaux


def _retard_serie_s(p) -> float:
    """Attente (s) d'un usager qui arrive en queue de file : il passe la file
    du goulot amont, puis celle du goulot aval (une seule après fusion)."""
    attente = 0.0
    if p.capacite_amont > 0:
        attente += p.stock_amont / p.capacite_amont
    if p.capacite_aval > 0:
        attente += p.stock_aval / p.capacite_aval
    return 3600 * attente


def _a_partir_de(instants: list[int], depart: int) -> list[int]:
    """Instants rangés à partir de depart, sur un tour de journée."""
    return sorted(instants, key=lambda t: (t - depart) % (24 * 60))


def _en_serie(donnees: dict, report: bool) -> tuple[list, dict]:
    """Deux chantiers en série, par sens concerné (MoteurCalculSerie) : la file
    du goulot aval remonte vers le goulot amont et fusionne avec la sienne
    quand elle l'atteint. Le sens 2 rencontre les chantiers dans l'ordre
    inverse quand les deux sens sont concernés (sc.ordre_inverse)."""
    infra = sc.infrastructure(donnees)
    m = donnees["mesure"]
    debut_mesure = sc.plage_mesure(m)[0]
    fin = _fin_mesure(donnees)
    sortie, vitesse_onde = [], 0.0
    for i, trafic in _trafics(donnees).items():
        serie = sc.restriction_serie(donnees, i)
        moteur = MoteurCalculSerie(infra, serie, trafic)
        moteur.vitesse_libre = infra.vitesse_libre
        if not report:
            moteur.seuil_report = float("inf")
        res = moteur.calculer()
        vitesse_onde = res.vitesse_onde
        amont, aval = serie.restriction_amont, serie.restriction_aval
        vehicules = debits_vehicules(trafic)
        pas = [_pas(p.temps_minutes, p.debit_demande, min(p.capacite_amont, p.capacite_aval),
                    p.stock_amont + p.stock_aval, p.longueur_totale * 1000, _retard_serie_s(p),
                    amont.est_active(p.temps_minutes) or aval.est_active(p.temps_minutes),
                    vehicules(p.temps_minutes))
               for p in res.pas_de_temps]
        indic = _indicateurs(pas, fin)
        # File et capacité de chaque goulot, rangées comme la saisie : chantier 1, chantier 2.
        goulots = [([p.longueur_amont * 1000 for p in res.pas_de_temps],
                    [p.capacite_amont for p in res.pas_de_temps]),
                   ([p.longueur_aval * 1000 for p in res.pas_de_temps],
                    [p.capacite_aval for p in res.pas_de_temps])]
        inverse = sc.ordre_inverse(donnees, i)
        if inverse:
            goulots.reverse()
        chantiers = []
        for k, (files, _) in enumerate(goulots):
            pic = max(range(len(files)), key=lambda n: files[n])
            chantiers.append({"nom": f"Chantier {k + 1}", "file_max_m": _entier(files[pic]),
                              "heure_file_max": hhmm(pas[pic]["t"]) if files[pic] >= 1 else None})
        fusion = [p.temps_minutes for p in res.pas_de_temps if p.bouchons_fusionnes]
        vitesses = [min(p.vitesse_amont, p.vitesse_aval) for p in res.pas_de_temps
                    if p.en_congestion_amont or p.en_congestion_aval]
        indic.update(
            file_non_resorbee=res.file_non_resorbee,
            vitesse_file_min_kmh=round(min(vitesses), 1) if vitesses else None,
            ordre="chantier 2 puis chantier 1" if inverse else "chantier 1 puis chantier 2",
            chantiers=chantiers,
            fusion=hhmm(_a_partir_de(fusion, debut_mesure)[0]) if fusion else None,
            duree_fusion_min=len(fusion) * PAS_MIN,
        )
        detail = {
            "chantiers": [{"nom": f"Chantier {k + 1}", "file_m": [_entier(x) for x in files],
                           "capacite": [_entier(x) for x in capacites]}
                          for k, (files, capacites) in enumerate(goulots)],
            "fusion": [1 if p.bouchons_fusionnes else 0 for p in res.pas_de_temps],
        }
        sortie.append((i, pas, indic, detail))
    capacites = [sc.capacite_chantier(donnees, c) for _, c in sc.chantiers(m)]
    globaux = {
        "gene_vh": round(sum(ind["gene_vh"] for _, _, ind, _ in sortie), 1),
        "capacite_nominale": _entier(infra.capacite_theorique()),
        "capacite_pendant": min(capacites),
        "vitesse_onde_kmh": vitesse_onde,
        "distance_km": float(m["serie"]["distance_km"]),
        "chantiers": [{"nom": nom, "description": sc.description_chantier(c), "capacite": cap}
                      for (nom, c), cap in zip(sc.chantiers(m), capacites)],
    }
    return sortie, globaux


def _rang_phase(phases, t: int) -> int:
    """Rang (1, 2…) de la phase en place à l'instant t, 0 entre les phases."""
    for k, phase in enumerate(phases.phases, start=1):
        if phase.restriction.est_active(t):
            return k
    return 0


def _en_phases(donnees: dict, report: bool) -> tuple[list, dict]:
    """Plusieurs phases dans la journée, par sens concerné (MoteurCalculPhases) :
    la capacité suit la phase en place, la file d'une phase se reporte sur la
    suivante, la capacité nominale revient entre deux phases."""
    infra = sc.infrastructure(donnees)
    m = donnees["mesure"]
    phases = sc.phases_temporelles(donnees)
    noms = [nom for nom, _ in sc.chantiers(m)]
    fin = _fin_mesure(donnees)
    sortie, vitesse_onde = [], 0.0
    for i, trafic in _trafics(donnees).items():
        moteur = MoteurCalculPhases(infra, phases, trafic)
        moteur.vitesse_libre = infra.vitesse_libre
        if not report:
            moteur.seuil_report = float("inf")
        res = moteur.calculer()
        vitesse_onde = res.vitesse_onde
        vehicules = debits_vehicules(trafic)
        rangs = [_rang_phase(phases, p.temps_minutes) for p in res.pas_de_temps]
        pas = [_pas(p.temps_minutes, p.debit_demande, p.capacite, p.stock,
                    p.longueur_bouchon * 1000,
                    3600 * p.stock / p.capacite if p.capacite > 0 else 0.0,
                    rang > 0, vehicules(p.temps_minutes))
               for p, rang in zip(res.pas_de_temps, rangs)]
        indic = _indicateurs(pas, fin)
        par_phase = []
        for k, nom in enumerate(noms, start=1):
            pendant = [p for p, rang in zip(pas, rangs) if rang == k]
            par_phase.append({
                "nom": nom,
                "file_max_m": _entier(max((p["file_m"] for p in pendant), default=0.0)),
                "saturation_max": round(max((p["demande"] / p["capacite"] for p in pendant
                                             if p["capacite"] > 0), default=0.0), 3),
            })
        vitesses = [p.vitesse_estimee for p in res.pas_de_temps if p.en_congestion]
        indic.update(file_non_resorbee=res.file_non_resorbee,
                     vitesse_file_min_kmh=round(min(vitesses), 1) if vitesses else None,
                     phases=par_phase)
        sortie.append((i, pas, indic, {"phase": rangs}))
    capacites = [sc.capacite_chantier(donnees, c) for _, c in sc.chantiers(m)]
    globaux = {
        "gene_vh": round(sum(ind["gene_vh"] for _, _, ind, _ in sortie), 1),
        "capacite_nominale": _entier(infra.capacite_theorique()),
        "capacite_pendant": min(capacites),
        "vitesse_onde_kmh": vitesse_onde,
        "phases": [{"nom": nom, "description": sc.description_chantier(c), "capacite": cap}
                   for (nom, c), cap in zip(sc.chantiers(m), capacites)],
    }
    return sortie, globaux


def _carrefour(donnees: dict, report: bool) -> tuple[list, dict]:
    chantier = sc.carrefour(donnees)
    trafic = _trafics(donnees)[0]
    res = calculer_carrefour(chantier, trafic, report)
    vehicules = debits_vehicules(trafic)
    pas = [_pas(p.temps_minutes, p.demande, p.capacite, p.stock, p.longueur * 1000,
                p.retard_min * 60 if math.isfinite(p.retard_min) else 0.0,
                chantier.est_active(p.temps_minutes), vehicules(p.temps_minutes))
           for p in res.pas_de_temps]
    indic = _indicateurs(pas, _fin_mesure(donnees))
    indic["file_non_resorbee"] = res.file_non_resorbee
    globaux = {
        "gene_vh": indic["gene_vh"],
        "capacite_nominale": _entier(chantier.branche_normale.capacite()),
        "capacite_pendant": _entier(chantier.branche_chantier.capacite()),
        "attente_rouge_s": _entier(chantier.branche_chantier.attente_rouge_s()),
        "debit_saturation": _entier(chantier.branche_chantier.saturation_par_voie()),
    }
    return [(0, pas, indic)], globaux


def _deviation(donnees: dict, report: bool) -> tuple[list, dict]:
    dev = sc.deviation(donnees)
    indices = sc.indices_sens(donnees)
    fermes, propres = _trafics(donnees), _trafics(donnees, "deviation")
    res = calculer_deviation(dev, [fermes[i] for i in indices],
                             [propres[i] for i in indices], report)
    sortie = []
    for i, sens in zip(indices, res.sens):
        v_ferme, v_propre = debits_vehicules(fermes[i]), debits_vehicules(propres[i])
        pas = []
        for p in sens.file.pas_de_temps:
            actif = dev.est_active(p.temps_minutes)
            veh = v_propre(p.temps_minutes) + (dev.part_deviee * v_ferme(p.temps_minutes)
                                               if actif else 0.0)
            pas.append(_pas(p.temps_minutes, p.demande, p.capacite, p.stock, p.longueur * 1000,
                            p.retard_min * 60 if math.isfinite(p.retard_min) else 0.0,
                            actif, veh))
        indic = _indicateurs(pas, _fin_mesure(donnees))
        indic.update(
            file_non_resorbee=sens.file.file_non_resorbee,
            vehicules_devies=_entier(sens.vehicules_devies),
            km_en_plus=_entier(sens.km_en_plus),
            gene_vh=sens.temps_perdu_h,
            temps_perdu_devie_min=round(max(0.0, res.allongement_min) + indic["retard_max_min"], 1),
        )
        sortie.append((i, pas, indic))
    globaux = {
        "gene_vh": res.temps_perdu_h(),
        "allongement_km": res.allongement_km,
        "allongement_min": res.allongement_min,
        "vehicules_devies": _entier(res.vehicules_devies()),
        "km_en_plus": _entier(res.km_en_plus()),
        "capacite_pendant": _entier(dev.capacite_point_critique),
        "point_critique": dev.libelle_point_critique,
    }
    return sortie, globaux


CALCULS = {
    "alternat": _alternat,
    "deviation": _deviation,
    "retrecissement": _restriction,
    "basculement": _restriction,
    "coupure_bretelle": _restriction,
    "carrefour": _carrefour,
}

# Déroulements autres que simple, pour les mesures de la famille restriction.
CALCULS_MODES = {"serie": _en_serie, "phases": _en_phases}


# ══════════════════════════════════════════════════════════════════════
#  Fenêtre horaire
# ══════════════════════════════════════════════════════════════════════

def _combiner(simulateurs: list) -> object:
    """Plusieurs sens calculés à part : le plus pénalisant l'emporte."""
    if len(simulateurs) == 1:
        return simulateurs[0]

    def simuler(debut: int, duree: int, facteur: float) -> fen.Indicateurs:
        inds = [s(debut, duree, facteur) for s in simulateurs]
        return fen.Indicateurs(
            file_max_m=max(i.file_max_m for i in inds),
            retard_max_min=max(i.retard_max_min for i in inds),
            saturation_max=max(i.saturation_max for i in inds),
            attente_max_s=max(i.attente_max_s for i in inds),
            file_non_resorbee=any(i.file_non_resorbee for i in inds),
        )
    return simuler


def _temps(minutes: int) -> time:
    minutes %= 24 * 60
    return time(minutes // 60, minutes % 60)


def _simulateur_serie(donnees: dict, indice: int, report: bool):
    """Fenêtre horaire d'une série : pour chaque heure de début essayée, les
    deux chantiers sont décalés ensemble, l'écart entre leurs débuts gardé.
    Une durée testée autre que celle de l'ensemble (du premier début à la
    dernière fin) met leurs horaires à l'échelle : écart et durées dans la
    même proportion, 5 minutes au moins par chantier."""
    infra = sc.infrastructure(donnees)
    serie = sc.restriction_serie(donnees, indice)
    trafic = sc.trafic_moteur(donnees["trafic"]["sens"][indice], donnees["trafic"])
    debut_mesure, duree_mesure = sc.plage_mesure(donnees["mesure"])
    gabarit = [(r, (heure_en_minutes(r.heure_debut) - debut_mesure) % (24 * 60), r.duree_minutes())
               for r in (serie.restriction_amont, serie.restriction_aval)]

    def placer(debut: int, duree: int) -> list:
        """Les deux restrictions placées, avec leurs plages (début, durée)."""
        echelle = duree / duree_mesure
        placees = []
        for r, ecart, longueur in gabarit:
            d = (debut + round(ecart * echelle)) % (24 * 60)
            n = min(24 * 60, max(5, round(longueur * echelle)))
            placees.append((replace(r, heure_debut=_temps(d), heure_fin=_temps(d + n)), d, n))
        return placees

    def simuler(debut: int, duree: int, facteur: float) -> fen.Indicateurs:
        (amont, d1, n1), (aval, d2, n2) = placer(debut, duree)
        moteur = MoteurCalculSerie(infra, RestrictionSerie(amont, aval, serie.distance_km),
                                   fen.trafic_multiplie(trafic, facteur))
        moteur.vitesse_libre = infra.vitesse_libre
        if not report:
            moteur.seuil_report = float("inf")
        res = moteur.calculer()
        # En place : t dans [début, début + durée), passage de minuit compris.
        actifs = [p for p in res.pas_de_temps
                  if (p.temps_minutes - d1) % (24 * 60) < n1
                  or (p.temps_minutes - d2) % (24 * 60) < n2]
        return fen.Indicateurs(
            file_max_m=res.longueur_totale_max() * 1000,
            retard_max_min=max((_retard_serie_s(p) for p in res.pas_de_temps), default=0.0) / 60,
            saturation_max=max((p.debit_demande / min(p.capacite_amont, p.capacite_aval)
                                for p in actifs if min(p.capacite_amont, p.capacite_aval) > 0),
                               default=0.0),
            file_non_resorbee=res.file_non_resorbee,
        )
    return simuler


def _simulateur_phases(donnees: dict, indice: int, report: bool):
    """Phases : leurs horaires sont fixés ; le début et la durée essayés sont
    ignorés (seul l'horaire prévu est évalué)."""
    infra = sc.infrastructure(donnees)
    phases = sc.phases_temporelles(donnees)
    trafic = sc.trafic_moteur(donnees["trafic"]["sens"][indice], donnees["trafic"])

    def simuler(debut: int, duree: int, facteur: float) -> fen.Indicateurs:
        moteur = MoteurCalculPhases(infra, phases, fen.trafic_multiplie(trafic, facteur))
        moteur.vitesse_libre = infra.vitesse_libre
        if not report:
            moteur.seuil_report = float("inf")
        res = moteur.calculer()
        actifs = [p for p in res.pas_de_temps if phases.phase_active(p.temps_minutes) is not None]
        return fen.Indicateurs(
            file_max_m=res.longueur_max() * 1000,
            retard_max_min=max((60 * p.stock / p.capacite for p in res.pas_de_temps
                                if p.capacite > 0), default=0.0),
            saturation_max=max((p.debit_demande / p.capacite for p in actifs if p.capacite > 0),
                               default=0.0),
            file_non_resorbee=res.file_non_resorbee,
        )
    return simuler


def simulateur(donnees: dict, report: bool):
    """simuler(début, durée, facteur) pour la fenêtre horaire."""
    t = donnees["mesure"]["type"]
    mode = sc.mode_calcul(donnees["mesure"])
    if mode == "serie":
        return _combiner([_simulateur_serie(donnees, i, report) for i in sc.indices_sens(donnees)])
    if mode == "phases":
        return _combiner([_simulateur_phases(donnees, i, report)
                          for i in sc.indices_sens(donnees)])
    if t == "alternat":
        trafics = _trafics(donnees)
        return fen.scenario_alternat(sc.infrastructure(donnees), sc.alternat(donnees),
                                     trafics[0], trafics[1], report)
    if t == "deviation":
        indices = sc.indices_sens(donnees)
        fermes, propres = _trafics(donnees), _trafics(donnees, "deviation")
        return fen.scenario_deviation(sc.deviation(donnees), [fermes[i] for i in indices],
                                      [propres[i] for i in indices], report)
    if t == "carrefour":
        return fen.scenario_carrefour(sc.carrefour(donnees), _trafics(donnees)[0], report)
    infra, mesure = sc.infrastructure(donnees), sc.restriction(donnees)
    return _combiner([fen.scenario_restriction(infra, mesure, trafic, report)
                      for trafic in _trafics(donnees).values()])


def seuils_fenetre(donnees: dict) -> fen.SeuilsFenetre:
    f = donnees["calcul"]["fenetre"]
    return fen.SeuilsFenetre(
        saturation_max=1.0,
        file_max_m=f.get("file_max_m"),
        attente_max_s=f.get("attente_max_s") if donnees["mesure"]["type"] == "alternat" else None,
        retard_max_min=f.get("retard_max_min"),
        tolerance_demande=(f.get("tolerance_pct") or 0) / 100.0,
    )


def _creneau(c: fen.CreneauEvalue) -> dict:
    return {
        "debut": c.debut_minutes, "fin": (c.debut_minutes + c.duree_minutes) % (24 * 60),
        "libelle": c.libelle(), "statut": c.statut, "motifs": c.motifs,
        "file_max_m": _entier(c.indicateurs.file_max_m),
        "retard_max_min": round(c.indicateurs.retard_max_min, 1),
        "saturation_max": round(c.indicateurs.saturation_max, 3),
        "attente_max_s": _entier(c.indicateurs.attente_max_s),
    }


def libelle_plage(debut: int, fin: int) -> str:
    if fin - debut >= 24 * 60:
        return "toute la journée"
    texte = f"{hhmm(debut)} – {hhmm(fin)}"
    return texte + " (le lendemain)" if fin > 24 * 60 else texte


FENETRE_SANS_OBJET = (
    "Plusieurs phases dans la journée : les phases fixent leurs horaires, la fenêtre horaire "
    "recommandée n'a donc pas d'objet et n'est pas calculée. Seul l'horaire prévu est évalué.")
PLAGE_SANS_OBJET = "sans objet (horaires fixés par les phases)"
FENETRE_SERIE = (
    "Deux chantiers en série : pour chaque heure de début essayée, les deux chantiers sont "
    "décalés ensemble, en gardant l'écart entre leurs débuts. La durée testée est celle de "
    "l'ensemble, du premier début à la dernière fin ; si elle diffère de celle des horaires "
    "saisis, écart et durées sont mis à l'échelle.")


def fenetre(donnees: dict, report: bool) -> dict:
    f = donnees["calcul"]["fenetre"]
    mode = sc.mode_calcul(donnees["mesure"])
    debut_prevu, duree_prevue = sc.plage_mesure(donnees["mesure"])
    duree = duree_prevue if mode == "phases" else int(f.get("duree_min") or duree_prevue)
    pas = int(f.get("pas_min") or 30)
    seuils = seuils_fenetre(donnees)
    simuler = simulateur(donnees, report)
    if mode == "phases":
        creneaux = []
        plages = [{"debut": debut_prevu, "fin": (debut_prevu + duree_prevue) % (24 * 60),
                   "libelle": PLAGE_SANS_OBJET, "sans_objet": True}]
    else:
        creneaux = fen.evaluer_fenetres(simuler, duree, seuils, pas)
        plages = [{"debut": d, "fin": e % (24 * 60), "libelle": libelle_plage(d, e)}
                  for d, e in fen.plages_recommandees(creneaux)]
    prevu = fen.evaluer_creneau(simuler, debut_prevu, duree_prevue, seuils)
    resultat = {
        "duree_min": duree,
        "pas_min": pas,
        "seuils": {
            "saturation_max": seuils.saturation_max,
            "file_max_m": seuils.file_max_m,
            "attente_max_s": seuils.attente_max_s,
            "retard_max_min": seuils.retard_max_min,
            "tolerance_pct": round(seuils.tolerance_demande * 100),
        },
        "creneaux": [_creneau(c) for c in creneaux],
        "plages": plages,
        "prevu": _creneau(prevu),
    }
    if mode == "phases":
        resultat["sans_objet"] = FENETRE_SANS_OBJET
    elif mode == "serie":
        resultat["decalage"] = FENETRE_SERIE
    return resultat


# ══════════════════════════════════════════════════════════════════════
#  Description : paramètres et hypothèses, repris dans la note
# ══════════════════════════════════════════════════════════════════════

def _nombre(x, decimales=0) -> str:
    if x is None:
        return "—"
    texte = f"{x:,.{decimales}f}".replace(",", " ").replace(".", ",")
    return texte


def parametres(donnees: dict) -> dict:
    v, m, t = donnees["voie"], donnees["mesure"], donnees["trafic"]
    type_voie = sc.TYPES_VOIE[v["type"]]
    voie = [
        ("Type de voie", sc.libelle_voie(v)),
        ("Voies par sens", str(v["voies_par_sens"])),
        ("Capacité par voie", f"{_nombre(v['capacite_par_voie'])} UVP/h"),
        ("Vitesse pratiquée hors chantier", f"{_nombre(v['vitesse_libre'])} km/h"),
    ]
    if v["capacite_par_voie"] != type_voie["capacite_par_voie"]:
        voie.append(("Justification de la capacité", v.get("justification_capacite") or "—"))
    coefficients = [n for n, actif in (("milieu urbain", v.get("milieu_urbain")),
                                       ("pente", v.get("pente")),
                                       ("échangeur proche", v.get("echangeur"))) if actif]
    if coefficients:
        voie.append(("Coefficients forfaitaires", ", ".join(coefficients)))

    mode = sc.mode_calcul(m)
    mesure = [("Mesure", sc.libelle_mesure(m)),
              ("Horaires", f"{m['heure_debut']} – {m['heure_fin']}" if mode == "simple"
               else f"{sc.libelle_horaires(m)} (du premier début à la dernière fin)")]
    if m["type"] != "alternat" and v.get("double_sens") and m["type"] != "carrefour":
        mesure.append(("Sens concernés", sc.SENS_CONCERNES.get(m.get("sens"), "")))
    if m["type"] == "alternat":
        alt = sc.alternat(donnees)
        mesure += [("Longueur de l'alternat", f"{_nombre(m['longueur_m'])} m"),
                   ("Gestion", MODES_ALTERNAT[m["mode"]]),
                   ("Rouge intégral (dégagement du sas)", f"{_nombre(alt.rouge_integral(), 1)} s")]
        if m["mode"] == "feux_fixes":
            mesure.append(("Vert + jaune par sens",
                           f"{m['vert_sens1_s']} s / {m['vert_sens2_s']} s"))
        else:
            mesure.append(("Réglage", "cycle de Webster, vert partagé au prorata des demandes, "
                                      "attente au rouge plafonnée à 150 s"))
    elif m["type"] == "deviation":
        mesure += [
            ("Itinéraire fermé", f"{_nombre(m['longueur_directe_km'], 1)} km à "
                                 f"{_nombre(m['vitesse_directe_kmh'])} km/h"),
            ("Itinéraire de déviation", f"{_nombre(m['longueur_km'], 1)} km à "
                                        f"{_nombre(m['vitesse_kmh'])} km/h"),
            ("Point critique", (m.get("libelle_point_critique") or "non nommé")
             + f" : {_nombre(m['capacite_point_critique'])} UVP/h, "
               f"{m['voies_point_critique']} voie(s)"),
            ("Part du trafic qui prend la déviation", f"{_nombre(m['part_deviee'])} %"),
        ]
    elif m["type"] == "carrefour":
        ch = sc.carrefour(donnees)
        mesure += [
            ("Environnement", sc.ENVIRONNEMENTS_CARREFOUR[m["environnement"]]),
            ("Branche en temps normal", f"{m['voies_normal']} voie(s), vert utile "
                                        f"{m['vert_normal_s']} s sur {m['cycle_normal_s']} s : "
                                        f"{_nombre(ch.branche_normale.capacite())} UVP/h"),
            ("Branche pendant le chantier", f"{m['voies_chantier']} voie(s), vert utile "
                                            f"{m['vert_chantier_s']} s sur {m['cycle_chantier_s']} s : "
                                            f"{_nombre(ch.branche_chantier.capacite())} UVP/h"),
        ]
        if m.get("debit_saturation"):
            mesure.append(("Débit de saturation saisi", f"{_nombre(m['debit_saturation'])} UVP/h de vert"))
    elif mode != "simple":
        mesure += _parametres_deroulement(donnees)
    else:
        mesure += [(libelle, valeur) for libelle, valeur in parametres_mesure(sc.restriction(donnees))]

    trafic = [("Part de poids lourds (hors valeurs horaires)", f"{_nombre(t['taux_pl'] * 100, 1)} %"),
              ("Équivalence", f"1 PL = {_nombre(t['coeff_uvp_pl'], 1)} UVP"
                              + ("" if abs(t["coeff_uvp_pl"] - 2.0) < 1e-9
                                 else f" ({t.get('justification_coeff') or 'sans justification'})"))]
    for i in sc.indices_sens(donnees):
        debits = donnees["trafic"]["sens"][i]["debits"]
        total = sum(d or 0 for d in debits)
        pointe = max(range(24), key=lambda h: debits[h] or 0)
        trafic.append((sc.libelle_sens(donnees, i),
                       f"{_nombre(total)} véh/j ; pointe {_nombre(debits[pointe] or 0)} véh/h "
                       f"à {pointe:02d} h"))
    if m["type"] == "deviation":
        for i in sc.indices_sens(donnees):
            debits = donnees["trafic"]["deviation"]["sens"][i]["debits"]
            trafic.append((f"Trafic propre de la déviation, {sc.libelle_sens(donnees, i).lower()}",
                           f"{_nombre(sum(d or 0 for d in debits))} véh/j"))
    return {"voie": voie, "mesure": mesure, "trafic": trafic,
            "source": _source(donnees["trafic"]["source"], donnees["trafic"].get("estimation")),
            "source_deviation": (_source(donnees["trafic"]["deviation"]["source"],
                                         donnees["trafic"]["deviation"].get("estimation"))
                                 if m["type"] == "deviation" else None)}


def _parametres_deroulement(donnees: dict) -> list[tuple[str, str]]:
    """Chaque chantier d'une série, chaque phase : nature, paramètres,
    horaires et capacité, pour la note et l'export."""
    m = donnees["mesure"]
    lignes = []
    if sc.mode_calcul(m) == "serie":
        lignes += [("Distance entre les deux chantiers",
                    f"{_nombre(m['serie']['distance_km'], 2)} km"),
                   ("Ordre de passage", sc.texte_ordre(donnees))]
        noms = [nom for nom, _ in sc.chantiers(m)]
    else:
        noms = [nom if nom == f"Phase {k}" else f"Phase {k} : {nom}"
                for k, (nom, _) in enumerate(sc.chantiers(m), start=1)]
    for nom, (_, c) in zip(noms, sc.chantiers(m)):
        lignes.append((nom, f"{sc.description_chantier(c)}, capacité "
                            f"{_nombre(sc.capacite_chantier(donnees, c))} UVP/h"))
    if sc.mode_calcul(m) == "phases":
        lignes.append(("Entre les phases", "capacité normale de la voie"))
    return lignes


def _source(source: dict, estimation: dict | None) -> list[tuple[str, str]]:
    lignes = []
    if source.get("nature"):
        lignes.append(("Nature", sc.NATURES_SOURCE.get(source["nature"], source["nature"])))
    for cle, libelle in (("producteur", "Producteur"), ("point", "Station ou point de comptage"),
                         ("annee", "Année"), ("licence", "Licence"),
                         ("distance_km", "Distance au chantier (km)"),
                         ("commentaire", "Commentaire")):
        if source.get(cle):
            lignes.append((libelle, source[cle]))
    if estimation:
        lignes.append(("Estimation", f"TMJA {_nombre(estimation.get('tmja'))} véh/j deux sens, "
                                     f"{_nombre((estimation.get('part_pl') or 0) * 100, 1)} % PL, "
                                     f"{_nombre((estimation.get('part_sens1') or 0) * 100)} % au sens 1 ; "
                                     f"{profils.POINTES.get(estimation.get('pointes'), '')}"))
    if not lignes:
        lignes.append(("Nature", "non précisée"))
    return lignes


def hypotheses(donnees: dict, report: bool) -> list[str]:
    v, m, t = donnees["voie"], donnees["mesure"], donnees["trafic"]
    type_voie = sc.TYPES_VOIE[v["type"]]
    textes = [
        "Méthode des débits cumulés au pas de 5 minutes, en UVP : la file grossit quand la "
        "demande dépasse la capacité et se résorbe au débit de la capacité. Deux journées "
        "identiques sont enchaînées et seule la seconde est restituée, pour qu'un chantier de "
        "nuit garde sa file au passage de minuit.",
        f"Conversion de la demande en UVP : 1 PL = {_nombre(t['coeff_uvp_pl'], 1)} UVP, un "
        "véhicule léger = 1 UVP (fiche du Cerema, octobre 2016). Les capacités sont des UVP/h.",
        f"Capacité de la voie hors chantier : {type_voie['source_capacite']} "
        f"Confiance : {type_voie['confiance']}.",
        f"Longueur de file : {_nombre(DENSITE_CONGESTIONNEE)} UVP par km et par voie, soit 7,5 m "
        "par UVP à l'arrêt (plage des outils de référence : 118 à 133).",
    ]
    if report:
        textes.append(
            "Report d'itinéraire : au-delà d'une file de "
            f"{_nombre(SEUIL_REPORT_DEFAUT)} UVP, une part croissante des usagers renonce ou "
            f"change d'itinéraire, jusqu'à {_nombre((1 - COEFF_REPORT_MIN_DEFAUT) * 100)} % "
            "pour une file de 3 000 UVP. Hypothèse sans source normative, conservée parce "
            "qu'elle rend des files conformes aux observations de terrain de l'outil d'origine.")
    else:
        textes.append("Report d'itinéraire désactivé : toute la demande se présente au chantier.")
    if m["type"] == "alternat":
        textes.append(
            "Alternat : rouge intégral RI = 2 + L/10 s (L en mètres), capacité d'un sens "
            "Q = 1 800 × (J − 5) / C UVP/h, avec J le vert + jaune du sens et C le cycle "
            "(IISR, 8e partie, art. 127 ; NF P 98-590 ; guide Sétra des déviations, annexe 1). "
            "Retard au feu : premier terme de Webster ; traversée du sas à 36 km/h. La file "
            "affichée est celle qu'on voit en fin de rouge.")
        if m["mode"] == "k10":
            textes.append(
                "Piquets K10 : aucune méthode publiée ne donne leur capacité. Ils sont calculés "
                "comme des feux réglés sur la demande, l'agent adaptant les temps au trafic, sans "
                "gain ni perte de capacité forfaitaire.")
    if m["type"] == "deviation":
        textes.append(
            "Déviation : le trafic dévié s'ajoute au trafic propre de l'itinéraire de déviation "
            "et la file est simulée au point le plus contraint. Le temps perdu compte "
            "l'allongement de parcours des usagers déviés et l'attente supplémentaire de tous, "
            "par différence avec une journée sans déviation (guide Sétra, volume 5).")
    if m["type"] == "carrefour":
        textes.append(
            "Carrefour à feux : capacité d'une branche = débit de saturation × voies × vert "
            "utile / cycle (Cerema, 2016). Seule la file due au chantier est calculée ; "
            "l'attente ordinaire au feu n'est pas comptée.")
    mode = sc.mode_calcul(m)
    if mode == "serie":
        textes.append(
            "Deux chantiers en série : chaque goulot a sa file, et le goulot aval ne reçoit que "
            "ce que laisse passer le goulot amont. Quand la file du goulot aval atteint le "
            "goulot amont, les deux files fusionnent en une seule, réglée par la capacité du "
            "goulot aval, jusqu'à la levée d'un des chantiers ou la résorption de la file. La "
            "file indiquée est la longueur cumulée des files ; le retard d'un usager additionne "
            "ses attentes aux deux goulots. Quand les deux sens sont concernés, le sens 2 "
            "rencontre les chantiers dans l'ordre inverse du sens 1.")
    elif mode == "phases":
        textes.append(
            "Plusieurs phases dans la journée : la capacité est celle de la phase en place, et "
            "la capacité normale de la voie entre deux phases ; la file d'une phase se reporte "
            "sur la suivante. Les phases fixent leurs horaires : la fenêtre horaire n'est pas "
            "calculée, seul l'horaire prévu est évalué.")
    if m["type"] in ("retrecissement", "basculement", "coupure_bretelle"):
        textes.append(HYPOTHESES_NON_SOURCEES)
    estimations = [t.get("estimation")]
    if m["type"] == "deviation":
        estimations.append(t["deviation"].get("estimation"))
    if any(estimations):
        textes.append("Trafic estimé faute de comptage horaire : " + profils.SOURCE)
    return textes


def avertissements(donnees: dict, sens_resultats: list, globaux: dict) -> list[str]:
    messages = list(sc.avertissements_saisie(donnees))
    t = donnees["trafic"]
    for est in (t.get("estimation"), t["deviation"].get("estimation")
                if donnees["mesure"]["type"] == "deviation" else None):
        if est:
            messages += est.get("avertissements", [])
            if TYPES_URBAINS.intersection({donnees["voie"]["type"]}):
                messages.append("Profil horaire interurbain appliqué à une voie urbaine : à "
                                "remplacer par un comptage dès que possible.")
    if not t["source"].get("nature"):
        messages.append("Source du trafic non précisée : elle doit figurer dans la note jointe "
                        "à l'arrêté.")
    for s in sens_resultats:
        if s["indicateurs"].get("file_non_resorbee"):
            messages.append(f"{s['libelle']} : la file ne se résorbe pas d'un jour à l'autre ; "
                            "la mesure ne peut pas être maintenue plusieurs jours en l'état.")
        if s["indicateurs"]["saturation_max"] > 1:
            messages.append(f"{s['libelle']} : la demande dépasse la capacité "
                            f"({_nombre(s['indicateurs']['saturation_max'] * 100)} %).")
    return list(dict.fromkeys(messages))


TYPES_URBAINS = {"rue_double_sens", "urbaine_multivoie"}


# ══════════════════════════════════════════════════════════════════════
#  Point d'entrée
# ══════════════════════════════════════════════════════════════════════

def executer(donnees: dict) -> dict:
    """Calcule le scénario. Lève ErreursSaisie si une saisie l'interdit."""
    donnees = sc.completer(donnees)
    controler(donnees)
    report = bool(donnees["calcul"].get("report", True))
    mode = sc.mode_calcul(donnees["mesure"])
    calculer = CALCULS_MODES.get(mode) or CALCULS[donnees["mesure"]["type"]]
    try:
        sortie, globaux = calculer(donnees, report)
    except ValueError as exc:
        raise ErreursSaisie([str(exc)], "mesure") from exc

    heures = [hhmm(p["t"]) for p in sortie[0][1]]
    sens = [{"indice": i, "libelle": sc.libelle_sens(donnees, i), "indicateurs": indic}
            for i, _, indic, *_ in sortie]
    # Série et phases ajoutent le détail de chaque chantier ou phase aux séries.
    series = [{**_serie(pas, sc.libelle_sens(donnees, i)), **(detail[0] if detail else {})}
              for i, pas, _, *detail in sortie]
    resultats = {
        "calcule_le": depot.maintenant(),
        "version": config.VERSION,
        "mesure": donnees["mesure"]["type"],
        "sens": sens,
        "global": globaux,
        "series": {"pas_min": PAS_MIN, "heures": heures, "sens": series},
        "fenetre": fenetre(donnees, report),
        "avertissements": avertissements(donnees, sens, globaux),
        "hypotheses": hypotheses(donnees, report),
        "parametres": parametres(donnees),
    }
    if mode != "simple":
        resultats["mode_calcul"] = mode
    return resultats


def trafic_multiplie(donnees: dict, facteur: float) -> dict:
    """Copie des données avec le trafic multiplié (analyse de sensibilité)."""
    copie = sc.completer(donnees)
    for bloc in (copie["trafic"]["sens"], copie["trafic"]["deviation"]["sens"]):
        for s in bloc:
            s["debits"] = [None if d is None else int(round(d * facteur)) for d in s["debits"]]
    return copie

