"""
stations.py — trouver les stations de comptage utiles à un chantier, et en
tirer les débits horaires d'un scénario (lot 4, cahier des charges § 3.4).

Recherche : boîte englobante, puis distance réelle (§ 4.4, sans extension
spatiale). Classement : proximité d'abord, puis même axe, type de réseau
cohérent avec la voie, profil horaire disponible, mesure récente.

Trois façons d'obtenir les 24 débits d'un sens, par ordre de préférence :
1. le profil horaire observé de la station, pour le type de jour choisi ;
2. son TMJA le plus récent, réparti selon le profil de repli (profils.py) ;
3. à défaut de station, le repli par typologie : TMJA médian des stations du
   même type de réseau dans un rayon de 50 km. C'est une estimation, et la
   note de calcul le dit.
"""

import re
import statistics
from datetime import date
from math import exp

from infratrafic_donnees.contrat import Zone
from infratrafic_donnees.geo import distance_km
from infratrafic_donnees.pivot import TYPES_JOUR, TYPES_RESEAU

from infratrafic_web import catalogue, profils

RAYON_DEFAUT_KM = 15.0
RAYON_MAX_KM = 50.0
RAYONS_REPLI_KM = (50.0, 100.0)  # on élargit avant de renoncer
LIMITE = 40
NB_MIN_REPLI = 5
ANCIENNETE_MAX_REPLI = 10       # ans
SEUIL_RECONSTITUE_PCT = 50      # au-delà, un TMJA est surtout le produit d'un modèle

# Types de réseau attendus pour chaque type de voie, du plus au moins probable.
RESEAUX_PAR_VOIE: dict[str, tuple[str, ...]] = {
    "rue_double_sens": ("communal", "departemental"),
    "route_bidirectionnelle": ("departemental", "communal", "national"),
    "urbaine_multivoie": ("communal", "departemental"),
    "chaussees_separees": ("national", "departemental"),
    "voie_rapide_urbaine": ("national", "communal"),
    "autoroute": ("autoroute_concedee", "national"),
}

# Réseaux admis pour le repli par typologie : jamais le réseau national pour la
# voirie d'une collectivité, dont le trafic serait surestimé deux ou trois fois.
RESEAUX_REPLI: dict[str, tuple[str, ...]] = {
    "rue_double_sens": ("communal", "departemental"),
    "route_bidirectionnelle": ("departemental", "communal"),
    "urbaine_multivoie": ("communal", "departemental"),
    "chaussees_separees": ("national",),
    "voie_rapide_urbaine": ("national", "communal"),
    "autoroute": ("autoroute_concedee", "national"),
}


class StationInutilisable(ValueError):
    pass


def normaliser_axe(texte: str) -> str:
    """« RD 412 », « D412 », « route départementale 412 » → « D412 » ;
    « A 7 » → « A7 » ; « RN 165 » → « N165 » ; « D137-11 » (une branche) reste
    « D137-11 », qui n'est ni la D137 ni la D13711 ; sinon le texte en majuscules."""
    t = (texte or "").upper()
    for long, court in (("ROUTE DÉPARTEMENTALE", "D"), ("ROUTE DEPARTEMENTALE", "D"),
                        ("ROUTE NATIONALE", "N"), ("AUTOROUTE", "A"),
                        ("ROUTE MÉTROPOLITAINE", "M"), ("ROUTE METROPOLITAINE", "M")):
        t = t.replace(long, court)
    m = re.search(r"(?<![A-Z])R?([DNAM])\s*0*(\d+[A-Z]?(?:-\d+)?)(?![0-9])", t)
    return f"{m.group(1)}{m.group(2)}" if m else re.sub(r"\s+", " ", t).strip()


def _a_la_demande(station: dict) -> bool:
    """La source sait-elle fournir un profil horaire à la demande ?"""
    from infratrafic_web import collecte
    return collecte.profils_a_la_demande(station.get("source_adaptateur", ""))


def _statut_profil(station: dict, profils_station: dict, type_jour: str) -> str:
    if type_jour in profils_station or (profils_station and type_jour == "tous"):
        return "disponible"
    return "a_telecharger" if _a_la_demande(station) else "absent"


def _en_deux_sens(tmja: float, sens: str) -> float:
    """TMJA comparable d'une station à l'autre : deux sens cumulés."""
    return tmja * 2 if sens in ("1", "2") else tmja


def stations_proches(latitude: float, longitude: float, rayon_km: float = RAYON_DEFAUT_KM,
                     type_voie: str | None = None, axe: str | None = None,
                     type_jour: str = "jo", limite: int = LIMITE) -> dict:
    rayon_km = max(1.0, min(float(rayon_km), RAYON_MAX_KM))
    candidates = []
    for st in catalogue.stations_dans(Zone.autour(latitude, longitude, rayon_km)):
        d = distance_km(latitude, longitude, st["latitude"], st["longitude"])
        if d <= rayon_km:
            st["distance_km"] = round(d, 2)
            candidates.append(st)
    ids = [st["id"] for st in candidates]
    tmja = catalogue.dernieres_mesures(ids, "tmja", avec_extra=True)
    parts_pl = catalogue.dernieres_mesures(ids, "pct_pl")
    profils_enregistres = catalogue.profils(ids)
    reseaux = RESEAUX_PAR_VOIE.get(type_voie or "", ())
    axe_cible = normaliser_axe(axe or "")
    annee_courante = date.today().year

    resultat = []
    for st in candidates:
        pertinence, score = [], exp(-st["distance_km"] / 8.0)
        if axe_cible and normaliser_axe(st["axe"]) == axe_cible:
            pertinence.append("même axe")
            score += 0.4
        if reseaux and st["type_reseau"] == reseaux[0]:
            pertinence.append("même type de réseau")
            score += 0.2
        elif st["type_reseau"] in reseaux:
            score += 0.1
        statut = _statut_profil(st, profils_enregistres.get(st["id"], {}), type_jour)
        if statut != "absent":
            pertinence.append("profil horaire")
            score += 0.15
        annee, valeur, extra = tmja.get(st["id"], (None, None, {}))
        reconstitue = extra.get("part_reconstituee")
        if annee and annee[:4].isdigit():
            age = annee_courante - int(annee[:4])
            if age <= 3:
                pertinence.append(f"mesure récente ({annee[:4]})")
                score += 0.25
            elif age <= 6:
                score += 0.1
            elif age > 10:
                # Un comptage de plus de dix ans dit mal le trafic d'aujourd'hui.
                pertinence.append(f"mesure ancienne ({annee[:4]})")
                score -= 0.3
        if valeur is None and statut == "absent":
            continue                     # rien d'exploitable
        licence = st["source_licence"] or {}
        resultat.append({
            "id": st["id"], "source": st["source_code"], "source_nom": st["source_nom"],
            "nom": st["nom"] or st["identifiant"], "identifiant": st["identifiant"],
            "latitude": st["latitude"], "longitude": st["longitude"],
            "distance_km": st["distance_km"], "axe": st["axe"], "pr": st["pr"],
            "sens": st["sens"], "libelle_sens": st["libelle_sens"],
            "gestionnaire": st["gestionnaire"], "type_reseau": st["type_reseau"],
            "type_reseau_libelle": TYPES_RESEAU.get(st["type_reseau"], ""),
            "tmja": round(valeur) if valeur is not None else None,
            "tmja_annee": annee[:4] if annee else None,
            # Part du TMJA reconstituée par le modèle de la source (en %), si elle la publie.
            "tmja_reconstitue_pct": round(reconstitue) if reconstitue is not None else None,
            "pct_pl": round(parts_pl[st["id"]][1], 4) if st["id"] in parts_pl else None,
            "profil_horaire": statut,
            "licence": {"code": licence.get("code", "non-precisee"),
                        "nom": licence.get("nom", "Licence non précisée"),
                        "usage_commercial": licence.get("usage_commercial", "inconnu")},
            "pertinence": pertinence, "score": round(max(0.0, score) / 2.0, 3),
        })
    resultat.sort(key=lambda s: (-s["score"], s["distance_km"]))
    resultat = resultat[:limite]

    avertissements = []
    if not resultat:
        avertissements.append(f"Aucune station exploitable à moins de {rayon_km:.0f} km.")
    if any((s["tmja_reconstitue_pct"] or 0) > SEUIL_RECONSTITUE_PCT for s in resultat):
        avertissements.append(f"Certains TMJA sont reconstitués à plus de {SEUIL_RECONSTITUE_PCT} % "
                              "par le modèle de la source : à prendre avec prudence.")
    if any(s["licence"]["usage_commercial"] != "oui" for s in resultat):
        avertissements.append("Certaines sources n'ont pas de licence précisée : leur usage "
                              "commercial reste à vérifier auprès du producteur.")
    reponse = {"centre": {"lat": latitude, "lon": longitude}, "rayon_km": rayon_km,
               "stations": resultat, "avertissements": avertissements}
    if not any(s["distance_km"] <= 5 for s in resultat):
        repli = repli_typologie(latitude, longitude, type_voie)
        if repli:
            reponse["repli"] = repli
    return reponse


def repli_typologie(latitude: float, longitude: float, type_voie: str | None) -> dict | None:
    """TMJA médian (deux sens) des stations du même type de réseau à moins de
    50 km, puis de 100 km, à défaut de station proche. Rien en dessous de 5
    stations récentes : mieux vaut pas d'estimation qu'une estimation tirée
    d'un autre réseau."""
    reseaux = RESEAUX_REPLI.get(type_voie or "", ("departemental", "communal"))
    annee_min = date.today().year - ANCIENNETE_MAX_REPLI
    for rayon in RAYONS_REPLI_KM:
        stations = [st for st in catalogue.stations_dans(Zone.autour(latitude, longitude, rayon))
                    if distance_km(latitude, longitude, st["latitude"], st["longitude"]) <= rayon]
        for reseau in reseaux:
            retenues = [st for st in stations if st["type_reseau"] == reseau]
            ids = [st["id"] for st in retenues]
            tmja = catalogue.dernieres_mesures(ids, "tmja")
            parts_pl = catalogue.dernieres_mesures(ids, "pct_pl")
            valeurs = [_en_deux_sens(tmja[st["id"]][1], st["sens"]) for st in retenues
                       if st["id"] in tmja and tmja[st["id"]][0][:4].isdigit()
                       and int(tmja[st["id"]][0][:4]) >= annee_min]
            if len(valeurs) < NB_MIN_REPLI:
                continue
            pl = [v for _, v in parts_pl.values()]
            mediane = statistics.median(valeurs)
            return {
                "tmja": int(round(mediane, -1)),
                "pct_pl": round(statistics.median(pl), 4) if pl else None,
                "nb_stations": len(valeurs), "rayon_km": rayon, "type_reseau": reseau,
                "libelle": (f"TMJA médian de {len(valeurs)} stations {LIBELLES_REPLI[reseau]} "
                            f"à moins de {rayon:.0f} km"),
            }
    return None


LIBELLES_REPLI = {
    "departemental": "du réseau départemental",
    "communal": "de la voirie communale ou métropolitaine",
    "national": "du réseau national non concédé",
    "autoroute_concedee": "d'autoroute concédée",
}


# ══════════════════════════════════════════════════════════════════════
#  D'une station aux débits horaires d'un scénario
# ══════════════════════════════════════════════════════════════════════

def _depuis_tmja(tmja: float, part_pl: float | None, part_sens1: float) -> tuple[list, list, list]:
    estimation = profils.estimer(tmja, part_pl or 0.0, part_sens1)
    return estimation["sens"][0], estimation["sens"][1], estimation["pl"]


def debits_station(station: dict, profils_station: dict, tmja: tuple | None,
                   part_pl: tuple | None, cible: str, type_jour: str,
                   part_sens1: float) -> dict:
    """
    Débits horaires (véh/h) que la station donne pour la cible :
    {"sens": {0: (24 débits, 24 parts de PL)}, "methode": "profil"|"tmja",
     "annee": "…", "messages": [...], "estimation": {...} ou None}.
    Lève StationInutilisable si la station n'a rien d'exploitable.
    """
    messages = []
    profil = profils_station.get(type_jour) or profils_station.get("tous")
    un_sens = station["sens"] in ("1", "2")
    indices = {"sens1": [0], "sens2": [1], "deux_sens": [0, 1]}[cible]

    if profil:
        debits = [int(round(v)) for v in profil["debits"]]
        pl = list(profil["pl"])
        if profil["type_jour"] != type_jour:
            messages.append(f"Pas de profil « {TYPES_JOUR[type_jour]} » pour cette station : "
                            f"profil « {TYPES_JOUR[profil['type_jour']]} » utilisé.")
        if cible == "deux_sens" and un_sens:
            messages.append("Station à un seul sens : son profil est recopié sur l'autre sens. "
                            "Préférez la station du sens opposé si elle existe.")
            sens = {0: (debits, pl), 1: (list(debits), list(pl))}
        elif cible == "deux_sens":
            sens = {0: ([int(round(v * part_sens1)) for v in debits], pl),
                    1: ([int(round(v * (1 - part_sens1))) for v in debits], list(pl))}
        else:
            sens = {indices[0]: (debits, pl)}
        return {"sens": sens, "methode": "profil", "messages": messages, "estimation": None,
                "annee": f"du {profil['debut']} au {profil['fin']} ({profil['jours']} jours)"}

    if not tmja:
        raise StationInutilisable("Cette station n'a ni profil horaire ni TMJA.")
    annee, valeur = tmja
    pl_station = part_pl[1] if part_pl else None
    if pl_station is None:
        messages.append("Part de poids lourds inconnue à cette station : celle du scénario est gardée.")
    if cible == "deux_sens":
        total = _en_deux_sens(valeur, station["sens"])
        if un_sens:
            messages.append("TMJA d'un seul sens doublé pour obtenir les deux sens (trafic "
                            "supposé équilibré).")
        s1, s2, pl = _depuis_tmja(total, pl_station, part_sens1)
        sens = {0: (s1, list(pl)), 1: (s2, list(pl))}
    else:
        par_sens = valeur if un_sens else valeur * (part_sens1 if indices[0] == 0 else 1 - part_sens1)
        s1, _, pl = _depuis_tmja(par_sens, pl_station, 1.0)
        sens = {indices[0]: (s1, list(pl))}
    if pl_station is None:
        sens = {i: (d, [None] * 24) for i, (d, _) in sens.items()}
    millesime = annee[:4] if annee[:4].isdigit() else ""
    messages.append(f"TMJA{' ' + millesime if millesime else ''} réparti heure par heure selon "
                    "le profil de repli (note Sétra n° 77), faute de profil horaire observé.")
    return {"sens": sens, "methode": "tmja", "messages": messages, "annee": millesime,
            "estimation": {"tmja": valeur, "part_pl": pl_station or 0.0,
                           "part_sens1": part_sens1, "pointes": "matin_soir",
                           "fonction": "regional", "avertissements": []}}


def ecrire_dans_trafic(donnees: dict, bloc: str, resultat: dict, source: dict) -> None:
    """Reporte les débits dans le scénario et décrit la source (étape 3 et note)."""
    cible = donnees["trafic"] if bloc == "axe" else donnees["trafic"]["deviation"]
    for i, (debits, pl) in resultat["sens"].items():
        cible["sens"][i]["debits"] = [int(v) for v in debits]
        cible["sens"][i]["pl"] = [None if p is None else round(float(p), 4) for p in pl]
    details = dict(cible["source"].get("details") or {}) if cible["source"].get("nature") == \
        "donnees_ouvertes" else {}
    for i in resultat["sens"]:
        details[str(i)] = source["point"]
    if len(set(details.values())) > 1:
        point = " ; ".join(f"sens {int(i) + 1} : {texte}" for i, texte in sorted(details.items()))
    else:
        point = source["point"]
    cible["source"] = {
        "nature": source["nature"], "producteur": source["producteur"], "point": point,
        "annee": resultat.get("annee") or "", "licence": source["licence"],
        "distance_km": source.get("distance_km", ""), "commentaire": source["commentaire"],
        "details": details,
    }
    cible["estimation"] = resultat["estimation"]
    pls = [p for _, pl in resultat["sens"].values() for p in pl if p is not None]
    if bloc == "axe" and resultat["estimation"] and resultat["estimation"].get("part_pl"):
        donnees["trafic"]["taux_pl"] = round(resultat["estimation"]["part_pl"], 4)
    elif bloc == "axe" and pls:
        donnees["trafic"]["taux_pl"] = round(sum(pls) / len(pls), 4)
