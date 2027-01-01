"""
site_infratrafic.py — point d'entrée du module InfraTrafic du site InfraCarto.

C'est la SEULE adaptation du code d'origine (avec les bouchons config, depot,
catalogue, collecte et __init__ de infratrafic_web) : elle remplace les vues
web et la base de données de l'outil d'origine. Le moteur (paquet infratrafic)
et les modules calcul, scenario, profils, stations, export_csv et note_pdf sont
ceux de l'outil d'origine, à la logique inchangée (seuls quelques commentaires
internes ont été retirés).

Tout part d'un « état » JSON rempli par la page :

    {"lieu":   {"lat", "lon", "adresse", "commune", "axe"},
     "voie":   {"type", "vitesse", "sens_unique", "voies_par_sens"},
     "trafic": {"mode": "station" | "repli" | "tmja" | "grille",
                "station": "<source>|<id>", "type_jour": "jo" | "sa" | "di",
                "part_sens1": 0.5, "pl": 0.05 ou None, "tmja": 6800,
                "grille": [[24 débits sens 1], [24 débits sens 2]]},
     "mesure": {"type": "feux" | "k10" | "retrecie" | "neutralisation" | "deviation"
                        | "basculement" | "bretelle" (ces deux-là : réseau structurant),
                "debut": "08:00", "fin": "17:00", "longueur_m": 100,
                "feux": "feux_optimises" | "feux_fixes", "vert1": 40, "vert2": 40,
                "largeur": "3.50" | "3.00" | "2.80", "sens": "les_deux" | "sens1" | "sens2",
                "directe_km": 2, "deviation_km": 5, "vitesse_dev": 70, "part_deviee": 100,
                "capacite_critique": 1000, "trafic_dev": "faible" | "moyen" | "fort" | <véh/j>,
                "voies_neutralisees": 1, "voies_basculement": 0, "voies_bretelle": 1,
                "capacite_bretelle": 1200, "intersection_saturee": false},
     "reference": "n° d'arrêté, facultatif"}

Fonctions appelées par le Worker (js/calcul-worker.mjs) et par les essais :

    charger_releve(releve)      remplit le catalogue à partir du relevé précalculé
    proposer(lat, lon, …)       comptages proches classés (stations.stations_proches)
    apercu_json(etat)           trafic retenu à l'étape 2 (24 débits par sens, badge)
    calculer(etat)              scénario → résultats d'origine + compléments d'affichage
    note_pdf()                  note PDF allégée du dernier calcul (note_site.py)
    classeur()                  classeur Excel du dernier calcul (classeur.py, openpyxl)
    tableau_csv()               export CSV d'origine du dernier calcul (export_csv.py)

Compléments propres au site, calculés ici et jamais dans le moteur :
le temps perdu et la file heure par heure, le badge de fiabilité du trafic,
le verdict en une ligne et le bloc « Ce que ce calcul ne dit pas ».
"""

import io
import json
import math
import re

from infratrafic.calculations.file_attente import debits_vehicules
from infratrafic_web import calcul, catalogue, export_csv, profils, stations
from infratrafic_web import scenario as sc

RESEAUX = {"D": "departemental", "N": "national", "A": "autoroute_concedee", "C": "communal", "": "inconnu"}

# Trafic propre de l'itinéraire de déviation, faute de comptage : trois ordres de grandeur
# (choix du module, sans source publiée ; l'usager peut saisir sa valeur).
TRAFIC_DEVIATION = {"faible": 1000, "moyen": 3000, "fort": 6000}

# Badge de fiabilité du trafic.
DISTANCE_ICI_KM = 0.5          # station à moins de 500 m : « mesuré ici »
DISTANCE_ICI_MEME_AXE_KM = 2.0  # ou à moins de 2 km sur le même axe

MENTION_FINALE = ("Aide à la décision. La décision et la signalisation relèvent de l'autorité de police "
                  "de la circulation et du gestionnaire de la voie.")

LEXIQUE = [
    ("Alternat", "une seule voie ouverte, les deux sens passent chacun leur tour."),
    ("Piquets K10", "panneaux ronds « stop / passez » tenus par un agent à chaque bout."),
    ("Capacité", "nombre de véhicules qui peuvent passer en une heure dans la zone de travaux."),
    ("UVP", "unité de véhicule particulier : une voiture vaut 1, un poids lourd vaut 2."),
    ("TMJA", "trafic moyen journalier annuel : nombre moyen de véhicules par jour sur l'année, "
             "deux sens additionnés."),
    ("File résiduelle", "la file qui reste après la fin des travaux, le temps de se vider."),
    ("Temps perdu (véh·h)", "somme des minutes perdues par chaque véhicule, convertie en heures."),
    ("Report d'itinéraire", "une part des conducteurs change de route quand la file s'allonge."),
    ("Rouge intégral", "temps où les deux feux sont rouges, pour vider la zone."),
]

MESSAGE_IMPREVU = ("Ces réglages n'ont pas pu être calculés. Vérifiez les valeurs saisies, "
                   "ou repartez d'une nouvelle simulation.")
_DERNIER: dict = {}             # dernier calcul : donnees, resultats, complements, etat


# ══════════════════════════════════════════════════════════════════════
#  Relevé précalculé → catalogue (bouchon)
# ══════════════════════════════════════════════════════════════════════

def _texte(x) -> str:
    return "" if x is None else str(x)


def licence_publiee(code: str, fiche: dict) -> str:
    """Le texte de licence montré à l'écran, dans le PDF et l'Excel. Une source sans licence écrite (AVATAR du
    Cerema) est dite « Données publiques du <fournisseur> (<SOURCE>) » : jamais de « licence non précisée »."""
    licence = fiche.get("licence") or {}
    if licence.get("nom") and licence.get("code") not in ("", "non-precisee"):
        return licence["nom"]
    fournisseur = fiche.get("fournisseur") or fiche.get("nom") or code
    return f"Données publiques du {fournisseur} ({code.upper()})"


def charger_releve(releve: dict) -> dict:
    """releve = {"champs": [...], "sources": [codes, dans l'ordre de l'index],
    "fiches": {code: fiche de sources.json}, "lignes": [lignes de l'index],
    "details": {code: [stations des fichiers départementaux]}}.
    Les lignes de l'index suffisent au classement et au repli ; les détails
    apportent les profils horaires, le PR, le gestionnaire, la part de PL datée."""
    catalogue.vider()
    champs = releve["champs"]
    k = {c: i for i, c in enumerate(champs)}
    codes = releve["sources"]
    fiches = releve.get("fiches") or {}
    details = {}
    for code, liste in (releve.get("details") or {}).items():
        for d in liste:
            details[(code, _texte(d.get("id")))] = d
    for ligne in releve["lignes"]:
        code = codes[ligne[k["source"]]]
        ident = _texte(ligne[k["id"]])
        d = details.get((code, ident), {})
        fiche = fiches.get(code, {})
        licence = fiche.get("licence") or {}
        st = {
            "id": f"{code}|{ident}", "identifiant": ident, "nom": d.get("nom") or "",
            "latitude": d.get("lat", ligne[k["lat"]]), "longitude": d.get("lon", ligne[k["lon"]]),
            "axe": d.get("axe", ligne[k["axe"]]) or "", "pr": d.get("pr") or "",
            "sens": _texte(d.get("sens", ligne[k["sens"]])), "libelle_sens": d.get("lib_sens") or "",
            "gestionnaire": d.get("gest") or fiche.get("fournisseur") or "",
            "type_reseau": RESEAUX.get(d.get("reseau", ligne[k["reseau"]]) or "", "inconnu"),
            "departement": ligne[k["dep"]],
            "source_code": code, "source_nom": fiche.get("nom") or code,
            "source_fournisseur": fiche.get("fournisseur") or "",
            "source_adaptateur": "", "mention": fiche.get("mention") or "",
            "source_licence": {"code": licence.get("code", ""), "nom": licence_publiee(code, fiche),
                               "usage_commercial": licence.get("usage_commercial", "")},
        }
        mesures = {}
        if d.get("tmja"):
            t = d["tmja"]
            extra = {"part_reconstituee": t[2]} if len(t) > 2 and t[2] is not None else {}
            mesures["tmja"] = (_texte(t[0]), float(t[1]), extra)
        elif ligne[k["tmja"]] is not None:
            mesures["tmja"] = (_texte(ligne[k["annee"]]), float(ligne[k["tmja"]]), {})
        if d.get("pl"):
            mesures["pct_pl"] = (_texte(d["pl"][0]), float(d["pl"][1]), {})
        elif ligne[k["pl"]] is not None:
            mesures["pct_pl"] = (_texte(ligne[k["annee"]]), float(ligne[k["pl"]]), {})
        prof = {}
        for tj, p in (d.get("prof") or {}).items():
            pl = p.get("pl")
            prof[tj] = {"station_id": st["id"], "type_jour": tj, "debut": p.get("debut", ""),
                        "fin": p.get("fin", ""), "jours": p.get("jours"),
                        "debits": list(p["q"]),
                        "pl": list(pl) if pl else [None] * 24}
        catalogue.ajouter(st, mesures, prof)
    return {"stations": len(catalogue._STATIONS)}


def proposer(lat: float, lon: float, type_voie: str, axe: str, type_jour: str = "jo") -> dict:
    """Comptages proches, classés par stations.stations_proches (code d'origine), et le
    repli par typologie s'il n'y a rien à moins de 5 km. Chaque station porte en plus
    son badge et la mention de sa source."""
    r = stations.stations_proches(lat, lon, stations.RAYON_DEFAUT_KM, type_voie, axe, type_jour)
    for s in r["stations"]:
        s["badge"] = _badge_station(s["distance_km"], "même axe" in s["pertinence"])
        s["mention"] = catalogue._STATIONS[s["id"]].get("mention", "")
        s["licence"] = {**s["licence"], "nom": catalogue._STATIONS[s["id"]]["source_licence"]["nom"]}
    # Avertissement du code d'origine sur les sources sans licence écrite : remplacé par le libellé publié
    # (« Données publiques du Cerema (AVATAR) »), il n'est pas montré.
    r["avertissements"] = [a for a in r["avertissements"] if "licence précisée" not in a]
    if "repli" not in r:
        repli = stations.repli_typologie(lat, lon, type_voie)
        if repli:
            r["repli_secours"] = repli
    return r


def _badge_station(distance_km: float, meme_axe: bool) -> str:
    if distance_km <= DISTANCE_ICI_KM or (meme_axe and distance_km <= DISTANCE_ICI_MEME_AXE_KM):
        return "ici"
    return "proche"


# ══════════════════════════════════════════════════════════════════════
#  État de la page → données d'un scénario (dictionnaire d'origine)
# ══════════════════════════════════════════════════════════════════════

TYPES_MESURE = {"feux": "alternat", "k10": "alternat", "retrecie": "retrecissement",
                "neutralisation": "retrecissement", "deviation": "deviation",
                # Branche « autoroutes et voies rapides » (réseau structurant), gardée active (décision du 11/12/2026)
                "basculement": "basculement", "bretelle": "coupure_bretelle"}


def _texte_station(st: dict) -> str:
    """Repris de la vue des données de l'outil d'origine (non livrée)."""
    nom = st["nom"] or st["identifiant"]
    morceaux = [nom]
    axe_pr = st["axe"] + (f" PR {st['pr']}" if st["pr"] else "")
    if st["axe"] and axe_pr not in nom:
        morceaux.append(axe_pr)
    if st["sens"] in ("1", "2"):
        morceaux.append(f"sens {st['sens']}" + (f" ({st['libelle_sens']})" if st["libelle_sens"] else ""))
    return ", ".join(morceaux)


def _appliquer_station(donnees: dict, t: dict, lieu: dict, cible: str) -> dict:
    """Suit la vue des données de l'outil d'origine (branche « station »), sans serveur ni base."""
    st = catalogue.station(t["station"])
    if st is None:
        raise ValueError("Ce comptage n'est plus dans le relevé chargé : choisissez-en un autre.")
    profils_st = catalogue.profils([st["id"]]).get(st["id"], {})
    tmja = catalogue.dernieres_mesures([st["id"]], "tmja").get(st["id"])
    pl = catalogue.dernieres_mesures([st["id"]], "pct_pl").get(st["id"])
    type_jour = t.get("type_jour") or "jo"
    resultat = stations.debits_station(st, profils_st, tmja, pl, cible, type_jour,
                                       float(t.get("part_sens1", 0.5)))
    from infratrafic_donnees.geo import distance_km
    distance = distance_km(lieu["lat"], lieu["lon"], st["latitude"], st["longitude"])
    methode = ("profil horaire observé, " + stations.TYPES_JOUR.get(type_jour, "")
               if resultat["methode"] == "profil"
               else "TMJA réparti selon le profil de repli (note Sétra n° 77)")
    if resultat["methode"] == "tmja":
        detail = catalogue.dernieres_mesures([st["id"]], "tmja", avec_extra=True).get(st["id"])
        part = (detail[2].get("part_reconstituee") if detail else None) or 0
        if part > stations.SEUIL_RECONSTITUE_PCT:
            methode += (f" ; TMJA reconstitué à {part:.0f} % par le modèle de la source, "
                        "à prendre avec prudence")
            resultat["messages"].append(
                f"Ce TMJA est reconstitué à {part:.0f} % par le modèle de la source : "
                "préférez une station mieux mesurée si elle existe.")
    source = {"nature": "donnees_ouvertes",
              "producteur": st["source_fournisseur"] or st["source_nom"],
              "point": _texte_station(st),
              "licence": st["source_licence"]["nom"],
              "distance_km": f"{distance:.1f}".replace(".", ","),
              "commentaire": f"{st['source_nom']} : {methode}."}
    stations.ecrire_dans_trafic(donnees, "axe", resultat, source)
    meme_axe = bool(lieu.get("axe")) and stations.normaliser_axe(st["axe"]) == stations.normaliser_axe(lieu["axe"])
    return {"badge": _badge_station(distance, meme_axe), "distance_km": round(distance, 1),
            "annee": resultat.get("annee") or "", "point": source["point"],
            "producteur": source["producteur"], "licence": source["licence"],
            "mention": st.get("mention", ""), "methode": resultat["methode"],
            "messages": resultat["messages"]}


def _appliquer_estimation(donnees: dict, bloc: str, tmja: float, part_pl: float, part_sens1: float,
                          source: dict, avertissement: str | None = None) -> None:
    """Suit vues/scenarios.estimer (TMJA → débits horaires, profil de repli)."""
    resultat = profils.estimer(tmja, part_pl, part_sens1)
    cible = donnees["trafic"] if bloc == "axe" else donnees["trafic"]["deviation"]
    for i in (0, 1):
        cible["sens"][i]["debits"] = resultat["sens"][i]
        cible["sens"][i]["pl"] = list(resultat["pl"])
    avertissements = list(resultat["avertissements"])
    if avertissement:
        avertissements.append(avertissement)
    cible["estimation"] = {"tmja": tmja, "part_pl": part_pl, "part_sens1": part_sens1,
                           "pointes": "matin_soir", "fonction": "regional",
                           "avertissements": avertissements}
    cible["source"] = {**sc.source_defaut(), **source}
    if bloc == "axe":
        donnees["trafic"]["taux_pl"] = part_pl


def scenario(etat: dict) -> tuple[dict, dict]:
    """Rend (donnees, infos_trafic). donnees a la forme d'origine (scenario.py)."""
    v, t, m, lieu = etat["voie"], etat["trafic"], etat["mesure"], etat["lieu"]
    type_mesure = TYPES_MESURE[m["type"]]
    donnees = sc.donnees_defaut(v["type"], type_mesure)
    voie = donnees["voie"]
    if v.get("vitesse"):
        voie["vitesse_libre"] = int(v["vitesse"])
    if v.get("sens_unique") and sc.TYPES_VOIE[v["type"]]["sens_unique_possible"]:
        voie["double_sens"] = False
    if v.get("voies_par_sens") and int(voie["voies_par_sens"]) >= 2:
        # Voies à plusieurs files par sens : 2 à 5 (une voie à une file par sens le reste)
        voie["voies_par_sens"] = max(2, min(5, int(v["voies_par_sens"])))
    donnees["mesure"] = sc.mesure_defaut(type_mesure, voie)
    mesure = donnees["mesure"]
    mesure["heure_debut"], mesure["heure_fin"] = m.get("debut", "08:00"), m.get("fin", "17:00")
    if type_mesure == "alternat":
        mesure["longueur_m"] = float(m.get("longueur_m", 100))
        mesure["mode"] = "k10" if m["type"] == "k10" else (m.get("feux") or "feux_optimises")
        if mesure["mode"] == "feux_fixes":
            mesure["vert_sens1_s"] = int(m.get("vert1", 40))
            mesure["vert_sens2_s"] = int(m.get("vert2", 40))
    elif type_mesure == "retrecissement":
        # « retrecie » : voies réduites en largeur ; « neutralisation » : voie(s) fermée(s) dans un sens.
        mesure["mode"] = "neutralisation" if m["type"] == "neutralisation" else "reduction_largeur"
        if mesure["mode"] == "reduction_largeur":
            mesure["largeur_residuelle"] = m.get("largeur") or "3.00"
            if voie["double_sens"] and not m.get("sens"):
                mesure["sens"] = "les_deux"
        else:
            mesure["voies_neutralisees"] = int(m.get("voies_neutralisees") or 1)
            if mesure["sens"] == "les_deux" and not m.get("sens"):
                mesure["sens"] = "sens1"
        if voie["double_sens"] and m.get("sens"):
            mesure["sens"] = m["sens"]
    elif type_mesure == "basculement":
        mesure["voies_basculement"] = int(m.get("voies_basculement") or 0)   # 0 : la moitié, au moins une
        if voie["double_sens"] and m.get("sens") in ("sens1", "sens2"):
            mesure["sens"] = m["sens"]
    elif type_mesure == "coupure_bretelle":
        mesure["voies_bretelle"] = int(m.get("voies_bretelle") or 1)
        if m.get("capacite_bretelle"):
            mesure["capacite_voie_bretelle"] = int(m["capacite_bretelle"])
        mesure["intersection_saturee"] = bool(m.get("intersection_saturee"))
        if voie["double_sens"] and m.get("sens") in ("sens1", "sens2"):
            mesure["sens"] = m["sens"]
    elif type_mesure == "deviation":
        mesure["longueur_directe_km"] = float(m.get("directe_km", 2))
        mesure["longueur_km"] = float(m.get("deviation_km", 5))
        if m.get("vitesse_dev"):
            mesure["vitesse_kmh"] = int(m["vitesse_dev"])
        mesure["part_deviee"] = int(m.get("part_deviee", 100))
        mesure["capacite_point_critique"] = int(m.get("capacite_critique", 1000))
        if voie["double_sens"] and m.get("sens"):
            mesure["sens"] = m["sens"]

    # Trafic de l'axe
    pl = t.get("pl")
    if pl is not None:
        donnees["trafic"]["taux_pl"] = float(pl)
    part_sens1 = float(t.get("part_sens1", 0.5))
    cible = "deux_sens" if voie["double_sens"] else "sens1"
    mode = t["mode"]
    if mode == "station":
        infos = _appliquer_station(donnees, t, lieu, cible)
    elif mode == "repli":
        repli = stations.repli_typologie(lieu["lat"], lieu["lon"], v["type"])
        if repli is None:
            raise ValueError("Pas assez de comptages autour du lieu pour une estimation : "
                             "indiquez votre trafic.")
        part = float(pl) if pl is not None else (repli["pct_pl"] or 0.05)
        _appliquer_estimation(
            donnees, "axe", repli["tmja"], part, part_sens1 if cible == "deux_sens" else 1.0,
            {"nature": "estimation_tmja", "producteur": "Estimation par typologie",
             "point": repli["libelle"], "licence": "—",
             "commentaire": "Aucune station de comptage assez proche : TMJA médian des stations du "
                            "même type de réseau, réparti selon le profil de repli (note Sétra n° 77)."},
            "Trafic estimé par typologie : " + repli["libelle"]
            + ". C'est une estimation, pas une mesure : à remplacer par un comptage.")
        infos = {"badge": "estime", "tmja": repli["tmja"], "point": repli["libelle"],
                 "messages": [], "methode": "repli"}
    elif mode == "tmja":
        tmja = float(t["tmja"])
        part = float(pl) if pl is not None else 0.05
        _appliquer_estimation(
            donnees, "axe", tmja, part, part_sens1 if cible == "deux_sens" else 1.0,
            {"nature": "estimation_tmja", "producteur": "Valeur indiquée par l'usager",
             "point": etat["lieu"].get("adresse") or "", "licence": "—",
             "commentaire": "Trafic journalier indiqué par l'usager, réparti selon le profil de "
                            "repli (note Sétra n° 77)."})
        infos = {"badge": "saisi", "tmja": tmja, "messages": [], "methode": "tmja"}
    elif mode == "grille":
        for i in (0, 1):
            debits = t["grille"][i] if i < len(t["grille"]) else [0] * 24
            donnees["trafic"]["sens"][i]["debits"] = [int(round(float(x or 0))) for x in debits]
            donnees["trafic"]["sens"][i]["pl"] = [None] * 24
        donnees["trafic"]["source"] = {**sc.source_defaut(), "nature": "saisie",
                                       "producteur": "Débits horaires saisis par l'usager"}
        infos = {"badge": "saisi", "messages": [], "methode": "grille"}
    else:
        raise ValueError(f"Mode de trafic inconnu : {mode}")

    # Trafic propre de l'itinéraire de déviation
    if type_mesure == "deviation":
        choix = m.get("trafic_dev", "moyen")
        tmja_dev = TRAFIC_DEVIATION.get(choix) if isinstance(choix, str) else None
        if tmja_dev is None:
            tmja_dev = float(choix)
        _appliquer_estimation(
            donnees, "deviation", tmja_dev, float(donnees["trafic"]["taux_pl"] or 0.05), 0.5,
            {"nature": "estimation_tmja", "producteur": "Ordre de grandeur choisi par l'usager",
             "point": f"trafic {choix} ({tmja_dev:.0f} véh/j)" if isinstance(choix, str)
             else f"{tmja_dev:.0f} véh/j", "licence": "—",
             "commentaire": "Trafic propre de la route de déviation : ordre de grandeur, faute de "
                            "comptage, réparti selon le profil de repli (note Sétra n° 77)."})
    infos["tmja_retenu"] = _tmja_retenu(donnees)
    return donnees, infos


def apercu_trafic(etat: dict) -> dict:
    """Le trafic retenu à l'étape 2, avant le choix des travaux : 24 débits par sens et le badge.
    Les travaux ne sont pas encore choisis : on prend des feux de chantier, sans effet sur le trafic."""
    etat = {**etat, "mesure": etat.get("mesure") or {"type": "feux"}}
    donnees, infos = scenario(etat)
    return {"sens": [s["debits"] for s in donnees["trafic"]["sens"]],
            "double_sens": donnees["voie"]["double_sens"],
            "taux_pl": donnees["trafic"]["taux_pl"],
            "infos": {**infos, "badge_libelle": libelle_badge(infos)}}


def apercu_json(texte: str) -> str:
    try:
        return json.dumps({"ok": True, **apercu_trafic(json.loads(texte))}, ensure_ascii=False)
    except calcul.ErreursSaisie as exc:
        return json.dumps({"ok": False, "erreurs": list(getattr(exc, "messages", [str(exc)]))}, ensure_ascii=False)
    except ValueError as exc:
        return json.dumps({"ok": False, "erreurs": [str(exc)]}, ensure_ascii=False)
    except Exception:                       # jamais de trace Python à l'écran
        return json.dumps({"ok": False, "erreurs": [MESSAGE_IMPREVU]}, ensure_ascii=False)


def _tmja_retenu(donnees: dict) -> int:
    return int(round(sum(sum(d or 0 for d in s["debits"]) for s in donnees["trafic"]["sens"])))


# ══════════════════════════════════════════════════════════════════════
#  Calcul et compléments d'affichage
# ══════════════════════════════════════════════════════════════════════

def _par_heure(donnees: dict, resultats: dict) -> list[dict]:
    """Pour chaque sens calculé : véhicules, file la plus longue, attente la plus longue
    et temps perdu (véh·h) de chaque heure. Le temps perdu reprend la formule de
    calcul._indicateurs (véhicules × pas × retard), sur les pas d'une même heure ;
    pour une déviation, l'allongement de parcours des véhicules déviés s'y ajoute."""
    d = sc.completer(donnees)
    report = bool(d["calcul"].get("report", True))
    sortie, _ = calcul.CALCULS[d["mesure"]["type"]](d, report)
    h_pas = calcul.PAS_MIN / 60
    allongement_h = 0.0
    part = 0.0
    fermes = {}
    if d["mesure"]["type"] == "deviation":
        allongement_h = max(0.0, resultats["global"].get("allongement_min") or 0.0) / 60
        part = sc.deviation(d).part_deviee
        fermes = {i: debits_vehicules(sc.trafic_moteur(d["trafic"]["sens"][i], d["trafic"]))
                  for i in sc.indices_sens(d)}
    resultat = []
    for i, pas, indic, *_ in sortie:
        heures = []
        for h in range(24):
            tranche = [p for p in pas if h * 60 <= p["t"] % 1440 < (h + 1) * 60]
            perdu = sum(p["veh"] * h_pas * p["retard_s"] / 3600 for p in tranche)
            if fermes:
                perdu += sum(part * fermes[i](p["t"]) * h_pas * allongement_h
                             for p in tranche if p["actif"])
            heures.append({
                "vehicules": d["trafic"]["sens"][i]["debits"][h],
                "file_max_m": max((p["file_m"] for p in tranche), default=0.0),
                "attente_max_min": max((p["retard_s"] for p in tranche), default=0.0) / 60,
                "temps_perdu_vh": perdu,
                "actif": any(p["actif"] for p in tranche),
            })
        # Déviation : la gêne d'origine se compte par différence avec une journée sans
        # déviation ; on ramène la somme des heures à ce total, pour que l'écran, le PDF
        # et l'Excel disent le même chiffre (écart constaté : moins de 1 %).
        somme = sum(x["temps_perdu_vh"] for x in heures)
        if fermes and somme > 0 and indic.get("gene_vh") is not None:
            for x in heures:
                x["temps_perdu_vh"] *= indic["gene_vh"] / somme
        resultat.append({"indice": i, "libelle": sc.libelle_sens(d, i), "heures": heures,
                         "gene_vh": indic["gene_vh"]})
    return resultat


VERDICTS = {
    "recommande": ("vert", "Gêne faible"),
    "limite": ("orange", "Gêne sensible aux heures de pointe"),
    "deconseille": ("rouge", "Gêne forte : changez d'horaires ou de mesure"),
}

BADGES = {
    "ici": "Mesuré ici",
    "proche": "Mesuré à proximité",
    "estime": "Estimé",
    "saisi": "Indiqué par vous",
}


def libelle_badge(infos: dict) -> str:
    """« Mesuré ici » à 500 m au plus ; plus loin sur le même axe, on dit « sur la même route » (même règle dans js/app.mjs)."""
    if infos["badge"] == "ici" and (infos.get("distance_km") or 0) > DISTANCE_ICI_KM:
        return "Mesuré sur la même route"
    return BADGES[infos["badge"]]


def _limites(infos: dict, etat: dict) -> list[str]:
    """« Ce que ce calcul ne dit pas » : cinq lignes au plus."""
    b = infos["badge"]
    if b in ("ici", "proche"):
        trafic = (f"Le trafic vient d'un comptage à {str(infos.get('distance_km', '')).replace('.', ',')} km"
                  + (f", de {infos['annee']}" if infos.get("annee") and len(str(infos['annee'])) == 4 else "")
                  + ". S'il ne passe pas sur votre portion de voie, le résultat peut être faux du simple au double.")
    elif b == "estime":
        trafic = ("Le trafic est estimé : aucun comptage assez proche. Le résultat peut être faux du simple "
                  "au double ; indiquez votre trafic si vous le connaissez.")
    else:
        trafic = "Le trafic est celui que vous avez indiqué : le résultat vaut ce que vaut ce chiffre."
    jour = {"sa": "Un samedi ordinaire", "di": "Un dimanche ordinaire"}.get(
        etat["trafic"].get("type_jour") or "jo", "Un jour de semaine ordinaire")
    lignes = [
        "C'est un ordre de grandeur, pas une étude de trafic : il sert à choisir entre « ça passe », "
        "« attention aux pointes » et « il faut changer quelque chose ».",
        trafic,
        f"{jour} : ni marché, ni sortie d'école particulière, ni vacances, ni accident.",
        "Les piétons, les cyclistes, les bus et les livraisons ne sont pas pris en compte.",
    ]
    if etat["mesure"]["type"] == "k10":
        lignes.append("Les agents avec panneaux sont calculés comme des feux bien réglés : aucune méthode "
                      "publiée ne donne mieux. La nuit, les panneaux sont à éviter.")
    else:
        lignes.append("La décision et la signalisation relèvent de l'autorité de police de la circulation "
                      "et du gestionnaire de la voie.")
    return lignes


def _verdict(resultats: dict, infos: dict, a_verifier: str | None = None) -> dict:
    prevu = resultats["fenetre"]["prevu"]
    couleur, phrase = VERDICTS[prevu["statut"]]
    if a_verifier:                          # pas de vert sur une saisie douteuse
        couleur, phrase = "rouge" if couleur == "rouge" else "orange", f"{phrase}, longueur à vérifier"
    if infos["badge"] == "estime":
        phrase += " (trafic estimé)"
    return {"statut": prevu["statut"], "couleur": couleur, "phrase": phrase,
            "motifs": prevu["motifs"], "libelle": prevu["libelle"], "a_verifier": a_verifier}


def heures_conseillees(creneaux: list[dict], duree_min: int = 0) -> str:
    """« commencez entre 8 h 30 et 9 h 00 » : heures de début recommandées, regroupées."""
    groupes = []
    for c in creneaux:
        if c["statut"] != "recommande":
            continue
        if groupes and c["debut"] - groupes[-1][1] <= 30:
            groupes[-1][1] = c["debut"]
        else:
            groupes.append([c["debut"], c["debut"]])
    if not groupes:
        return "aucune heure de début ne tient tous les critères"
    hh = lambda m: f"{m // 60} h {m % 60:02d}"
    morceaux = [f"à {hh(a)}" if a == b else f"entre {hh(a)} et {hh(b)}" for a, b in groupes]
    return "commencez " + ", ou ".join(morceaux)


def trois_chiffres(resultats: dict, par_heure: list[dict]) -> dict:
    """Les trois chiffres de l'écran, calculés une seule fois ici et repris tels quels par l'écran et le PDF :
    file la plus longue (m, arrondie à 10 m) et son équivalent en voitures (une voiture = LONGUEUR_UVP_METRES
    du moteur, 7,5 m), heure de cette file, attente la plus longue (min) et temps perdu (véh·h)."""
    from infratrafic.models.trafic import LONGUEUR_UVP_METRES
    file_m, heure = 0.0, ""
    for s in resultats["sens"]:
        i = s["indicateurs"]
        if (i.get("file_max_m") or 0) > file_m:
            file_m, heure = i["file_max_m"], i.get("heure_file_max") or ""
    for s in par_heure:
        for h, x in enumerate(s["heures"]):
            if x["file_max_m"] > file_m:
                file_m, heure = x["file_max_m"], f"{h:02d}:00"
    g = resultats.get("global") or {}
    if g.get("attente_max_s") is not None:
        attente = g["attente_max_s"] / 60
    else:
        attente = max((s["indicateurs"].get("retard_max_min") or 0 for s in resultats["sens"]), default=0)
    sans_file = file_m < 10
    return {
        "file_m": 0 if sans_file else int(round(file_m / 10) * 10),
        "voitures": 0 if sans_file else max(1, int(round(file_m / LONGUEUR_UVP_METRES))),
        "heure_file": "" if sans_file else heure,
        "attente_min": attente,
        "perdu_vh": g.get("gene_vh") or 0,
        "longueur_voiture_m": LONGUEUR_UVP_METRES,
    }


def detour_a_verifier(donnees: dict) -> tuple[dict, str | None]:
    """Une déviation plus rapide que la route fermée ferait gagner du temps : c'est presque toujours une longueur mal
    saisie. Rend les données à calculer (une copie où le détour compte pour zéro, jamais un temps perdu négatif) et la phrase
    qui le dit ; sinon les données telles quelles et None."""
    if donnees["mesure"]["type"] != "deviation":
        return donnees, None
    m = sc.completer(donnees)["mesure"]
    detour, habituel = float(m["longueur_km"]), float(m["longueur_directe_km"])
    v_detour, v_habituelle = float(m["vitesse_kmh"]), float(m["vitesse_directe_kmh"])
    if detour / v_detour >= habituel / v_habituelle:
        return donnees, None
    km = lambda x: f"{x:.1f}".rstrip("0").rstrip(".").replace(".", ",") + " km"
    if detour < habituel:
        nul = {"longueur_directe_km": detour, "vitesse_directe_kmh": v_detour}
        cause = f"la déviation ({km(detour)}) est plus courte que le trajet habituel ({km(habituel)})"
        a_voir = "Vérifiez les deux longueurs"
    else:
        nul = {"longueur_directe_km": habituel, "vitesse_directe_kmh": v_detour * habituel / detour}
        cause = (f"avec {km(detour)} à {v_detour:.0f} km/h, la déviation serait plus rapide que le trajet habituel "
                 f"({km(habituel)} à {v_habituelle:.0f} km/h)")
        a_voir = "Vérifiez la longueur et la vitesse"
    return ({**donnees, "mesure": {**donnees["mesure"], **nul}},
            f"{a_voir} : {cause}. En attendant, le détour est compté pour zéro minute.")


def calculer(etat: dict) -> dict:
    donnees, infos = scenario(etat)
    a_calculer, a_verifier = detour_a_verifier(donnees)
    resultats = calcul.executer(a_calculer)
    if a_verifier:                          # le PDF et le tableur rappellent les longueurs saisies, pas celles du calcul
        resultats["avertissements"].insert(0, a_verifier)
        resultats["parametres"] = calcul.parametres(sc.completer(donnees))
    par_heure = _par_heure(donnees, resultats)
    complements = {
        "trafic": {**infos, "badge_libelle": libelle_badge(infos)},
        "par_heure": par_heure,
        "chiffres": trois_chiffres(resultats, par_heure),
        "verdict": _verdict(resultats, infos, a_verifier),
        "limites": _limites(infos, etat),
        "conseil": heures_conseillees(resultats["fenetre"]["creneaux"], resultats["fenetre"]["duree_min"]),
    }
    _DERNIER.clear()
    _DERNIER.update(donnees=donnees, resultats=resultats, complements=complements, etat=etat)
    return {"donnees": donnees, "resultats": resultats, "complements": complements}


def calculer_json(texte: str) -> str:
    """Entrée et sortie en texte JSON : le pont avec JavaScript ne passe que des chaînes."""
    try:
        return json.dumps({"ok": True, **calculer(json.loads(texte))}, ensure_ascii=False,
                          allow_nan=False, default=_json_defaut)
    except calcul.ErreursSaisie as exc:
        return json.dumps({"ok": False, "erreurs": list(getattr(exc, "messages", [str(exc)])),
                           "etape": getattr(exc, "etape", "")}, ensure_ascii=False)
    except ValueError as exc:
        return json.dumps({"ok": False, "erreurs": [str(exc)]}, ensure_ascii=False)
    except Exception:                       # jamais de trace Python à l'écran
        return json.dumps({"ok": False, "erreurs": [MESSAGE_IMPREVU]}, ensure_ascii=False)


def _json_defaut(x):
    if isinstance(x, float) and not math.isfinite(x):
        return None
    return str(x)


# ══════════════════════════════════════════════════════════════════════
#  Exports du dernier calcul
# ══════════════════════════════════════════════════════════════════════

def _nom_fichier() -> str:
    lieu = _DERNIER["etat"]["lieu"]
    base = (lieu.get("commune") or lieu.get("adresse") or "simulation").lower()
    propre = "".join(c if c.isalnum() else "-" for c in base)
    while "--" in propre:
        propre = propre.replace("--", "-")
    return "infratrafic-" + propre.strip("-")[:40]


def tableau_csv() -> str:
    etat = _DERNIER["etat"]
    projet = {"nom": "Simulation InfraTrafic", "commune": etat["lieu"].get("commune", ""),
              "voie": etat["lieu"].get("adresse", ""), "localisation": ""}
    brut = export_csv.produire(projet, {"nom": sc.libelle_mesure(_DERNIER["donnees"]["mesure"]),
                                        "donnees": _DERNIER["donnees"],
                                        "resultats": _DERNIER["resultats"]})
    return csv_sans_formule(brut)


_NOMBRE = re.compile(r"[-+]?\d+(?:[.,]\d+)?")


def csv_sans_formule(texte: str) -> str:
    """Relit le CSV du code d'origine (séparateur « ; ») et précède d'une apostrophe tout champ qui commence par
    = + - @ et n'est pas un nombre : un tableur ne l'exécute pas comme une formule. Les nombres négatifs restent
    des nombres."""
    import csv
    entree = csv.reader(io.StringIO(texte), delimiter=";")
    sortie = io.StringIO()
    w = csv.writer(sortie, delimiter=";", lineterminator="\n")
    for ligne in entree:
        w.writerow(["'" + x if x.startswith(("=", "+", "-", "@")) and not _NOMBRE.fullmatch(x) else x for x in ligne])
    return sortie.getvalue()


def note_pdf() -> bytes:
    import note_site
    return note_site.produire(_DERNIER)


def classeur() -> bytes:
    import classeur as cl
    return cl.produire(_DERNIER)
