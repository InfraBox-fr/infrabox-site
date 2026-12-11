#!/usr/bin/env python3
"""
releve.py — relevé national des comptages de trafic du module InfraTrafic.

Fait tourner les adaptateurs d'origine d'InfraTrafic (copiés sans changement
dans vendored/infratrafic_donnees) sur toutes les sources branchées, plus
AVATAR (Cerema), puis écrit un relevé statique que la page lit sans jamais
appeler les sources :

    <sortie>/index.json            index national léger (une ligne par station)
    <sortie>/sources.json          les sources : licence, mention, page, comptes, état
    <sortie>/dep/<code>.json       ce qu'il faut au moteur, département par département
    <sortie>/index-dep/            l'index découpé par département (la page ne lit que les départements
                                   proches) et index-dep/departements.json, l'emprise de chacun

L'index découpé se refait seul, sans aucun appel réseau, à partir de <sortie>/index.json :
    python3 releve.py --decouper-index

et un rapport de contrôle (rapport.md, controle.json) dans --rapport.

Étapes, chacune reprise si elle est déjà faite (dossier --travail) :
  1. chaque source paramétrée : fetch() puis normalize(), en mémoire ; seul
     le résumé par station est gardé dans le travail (les bruts ne sont
     jamais écrits sur le disque) ;
  2. AVATAR : liste des points (1 requête), TMJA annuels (500 points par
     requête), profils horaires des --semaines dernières semaines (100 points
     par requête). Le quota d'AVATAR (5 requêtes par minute) est tenu par le
     client HTTP d'origine : une requête toutes les 12,5 s ;
  3. assemblage, contrôles et écriture.

Python 3.10 ou plus, bibliothèque standard seulement.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import time
import traceback
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from math import cos, radians, sqrt
from pathlib import Path

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI / "vendored"))

from infratrafic_donnees import geo, http, sources_parametrees  # noqa: E402
from infratrafic_donnees.adaptateurs import avatar as mod_avatar  # noqa: E402
from infratrafic_donnees.contrat import ErreurSource, licence_depuis_texte  # noqa: E402

# Un en-tête générique, sans nom de personne ni de projet.
http.USER_AGENT = "client-generique/1.0"
# Le quota d'AVATAR est déjà de 12,5 s dans le code d'origine : on le vérifie.
assert http.QUOTAS.get(mod_avatar.HOTE, 0) >= 12.0, "quota AVATAR trop court"

VERSION_FORMAT = 1
CODE_AVATAR = "avatar"

RESEAUX_COURTS = {"departemental": "D", "national": "N", "autoroute_concedee": "A",
                  "communal": "C", "inconnu": ""}

# Bornes des contrôles
TMJA_MAX_DEUX_SENS = 400_000      # au-delà : impossible, écarté
TMJA_MAX_UN_SENS = 220_000
TMJA_SUSPECT_DEUX_SENS = 250_000  # signalé, gardé
TMJA_SUSPECT_UN_SENS = 150_000
PL_MAX = 0.6                      # part de PL au-delà : écartée (comme tmja_rrn)
ANNEE_MIN = 1990
ANCIENNETE_SIGNALEE = 10          # ans
HISTORIQUE_ANNEES = 3             # TMJA des 3 derniers millésimes de chaque station
ANCIENNETE_MAX = 15               # ans : une station dont le dernier TMJA est plus vieux est écartée
RAYON_DEP_KM = 5.0                # département déduit du voisin le plus proche, à 5 km au plus


def journal(message: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {message}", flush=True)


def decouper_index(sortie: Path) -> dict:
    """Découpe <sortie>/index.json par département (11/12/2026, module InfraTrafic) : index-dep/<code>.json (mêmes
    champs que l'index national, lignes du seul département ; « sans-dep » pour les stations sans département) et
    index-dep/departements.json, l'emprise [lat min, lon min, lat max, lon max] et le nombre de stations de chacun.
    La page ne charge ainsi que les départements proches du point, au lieu des 3 Mo de l'index national."""
    index = json.loads((sortie / "index.json").read_text(encoding="utf-8"))
    i_dep, i_lat, i_lon = (index["champs"].index(c) for c in ("dep", "lat", "lon"))
    par_dep = defaultdict(list)
    for ligne in index["stations"]:
        par_dep[ligne[i_dep] or "sans-dep"].append(ligne)
    dossier = sortie / "index-dep"
    if dossier.exists():
        for ancien in dossier.glob("*.json"):
            ancien.unlink()
    tailles, emprises = {}, {}
    entete = {k: v for k, v in index.items() if k != "stations"}
    for dep, lignes in sorted(par_dep.items()):
        lats = [l[i_lat] for l in lignes]
        lons = [l[i_lon] for l in lignes]
        emprises[dep] = [min(lats), min(lons), max(lats), max(lons), len(lignes)]
        tailles[f"index-dep/{dep}.json"] = ecrire_json(dossier / f"{dep}.json", {**entete, "dep": dep, "stations": lignes})
    tailles["index-dep/departements.json"] = ecrire_json(dossier / "departements.json", {
        "format": index["format"], "genere_le": index["genere_le"],
        "emprise": ["lat_min", "lon_min", "lat_max", "lon_max", "stations"], "departements": emprises})
    return tailles


def ecrire_json(chemin: Path, donnees, compact: bool = True) -> int:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    if compact:
        texte = json.dumps(donnees, ensure_ascii=False, separators=(",", ":"))
    else:
        texte = json.dumps(donnees, ensure_ascii=False, indent=1)
    temporaire = chemin.with_suffix(chemin.suffix + ".tmp")
    temporaire.write_text(texte, encoding="utf-8")
    temporaire.replace(chemin)
    return len(texte.encode("utf-8"))


# ══════════════════════════════════════════════════════════════════════
#  Du Lot d'origine au résumé par station
# ══════════════════════════════════════════════════════════════════════

def normaliser_departement(code) -> str:
    t = str(code or "").strip().upper()
    if not t:
        return ""
    if t.isdigit():
        n = int(t)
        if 1 <= n <= 95:
            return f"{n:02d}"
        if 971 <= n <= 976:
            return str(n)
        return ""
    if t in ("2A", "2B"):
        return t
    return ""


def departement_insee(code_insee) -> str:
    t = str(code_insee or "").strip().upper()
    if len(t) != 5:
        return ""
    if t.startswith("97"):
        return normaliser_departement(t[:3])
    return normaliser_departement(t[:2])


def arrondi(v, n=1):
    if v is None:
        return None
    r = round(float(v), n)
    return int(r) if n == 0 or r == int(r) else r


def resumer_lot(lot, code_source: str) -> list[dict]:
    """Stations d'un Lot, chacune avec ses dernières mesures annuelles."""
    par_station: dict[str, dict[str, dict[str, tuple]]] = defaultdict(lambda: defaultdict(dict))
    for m in lot.mesures:
        if m.periode_type != "annee":
            continue
        annee = str(m.periode)[:4]
        if not annee.isdigit():
            continue
        par_station[m.station][m.grandeur][annee] = (m.valeur, m.extra or {})
    resultat = []
    for s in lot.stations:
        g = par_station.get(s.identifiant, {})
        r = {
            "id": s.identifiant, "nom": s.nom, "lat": s.latitude, "lon": s.longitude,
            "axe": s.axe, "pr": s.pr, "sens": s.sens, "lib_sens": s.libelle_sens,
            "gest": s.gestionnaire, "reseau": s.type_reseau,
            "dep": normaliser_departement(s.departement)
            or departement_insee((s.extra or {}).get("code_insee")) or "",
            "mesures": {gr: {a: [v, ex] for a, (v, ex) in sorted(val.items())}
                        for gr, val in g.items()},
        }
        if code_source == CODE_AVATAR:
            ex = s.extra or {}
            r["derniere_mesure"] = str(ex.get("derniere_mesure") or "")[:10]
        resultat.append(r)
    return resultat


def ajouter_mesures(resume: list[dict], lot) -> None:
    """Ajoute à des stations déjà résumées les mesures et profils d'un Lot
    (AVATAR : mesures et profils viennent après la liste des points)."""
    index = {r["id"]: r for r in resume}
    for m in lot.mesures:
        r = index.get(m.station)
        if r is None or m.periode_type != "annee":
            continue
        annee = str(m.periode)[:4]
        r["mesures"].setdefault(m.grandeur, {})[annee] = [m.valeur, m.extra or {}]
    for p in lot.profils:
        r = index.get(p.station)
        if r is None:
            continue
        r.setdefault("profils", {})[p.type_jour] = {
            "debut": p.debut, "fin": p.fin, "jours": p.jours,
            "debits": [arrondi(v, 0) for v in p.debits],
            "pl": [None if v is None else round(v, 3) for v in p.pl],
        }


# ══════════════════════════════════════════════════════════════════════
#  Collecte
# ══════════════════════════════════════════════════════════════════════

def collecter_parametree(sp, travail: Path) -> dict:
    debut = time.monotonic()
    adaptateur = sources_parametrees.instancier(sp)
    brut = adaptateur.fetch(None)
    taille = sum(len(v) for v in brut.fichiers.values())
    lot = adaptateur.normalize(brut)
    del brut
    resume = resumer_lot(lot, sp.code)
    etat = {"code": sp.code, "statut": "ok", "octets_bruts": taille,
            "stations_lues": len(lot.stations), "mesures_lues": len(lot.mesures),
            "profils_lus": len(lot.profils), "avertissements": lot.avertissements[:30],
            "duree_s": round(time.monotonic() - debut, 1),
            "collecte_le": datetime.now().strftime("%Y-%m-%d %H:%M")}
    ecrire_json(travail / f"{sp.code}.json", {"etat": etat, "stations": resume})
    return etat


def _morceaux(liste, taille):
    for i in range(0, len(liste), taille):
        yield liste[i:i + taille]


def _avec_reprise(fonction, *args, essais=2):
    """Un échec réessayable (quota, panne passagère) est retenté une fois après
    une minute : le quota d'AVATAR est par minute."""
    for essai in range(1, essais + 1):
        try:
            return fonction(*args)
        except ErreurSource as exc:
            if not exc.reessayable or essai == essais:
                raise
            journal(f"   échec réessayable ({exc.motif}) : nouvel essai dans 65 s")
            time.sleep(65)


def collecter_avatar(travail: Path, semaines: int, max_points: int | None,
                     sans_profils: bool) -> dict:
    """AVATAR en trois temps, chacun gardé dans le travail pour reprendre."""
    debut_s = time.monotonic()
    a = mod_avatar.AdaptateurAvatar()
    fichier_points = travail / "avatar.points.json"
    requetes = 0
    avertissements = []
    if fichier_points.exists():
        donnees = json.loads(fichier_points.read_text(encoding="utf-8"))
        resume, octets_liste = donnees["stations"], donnees["octets"]
        avertissements += donnees.get("avertissements", [])
        journal(f"AVATAR : liste des points reprise ({len(resume)} points)")
    else:
        journal("AVATAR : liste des points (une requête, une vingtaine de secondes)")
        brut = _avec_reprise(a.fetch, None)
        requetes += 1
        octets_liste = sum(len(v) for v in brut.fichiers.values())
        lot = a.normalize(brut)
        del brut
        resume = resumer_lot(lot, CODE_AVATAR)
        avertissements += lot.avertissements
        ecrire_json(fichier_points, {"stations": resume, "octets": octets_liste,
                                     "avertissements": lot.avertissements})
        journal(f"AVATAR : {len(resume)} points gardés ({octets_liste / 1e6:.1f} Mo)")
    if max_points:
        resume = resume[:max_points]

    fin = date.today() - timedelta(days=1)
    debut_h = fin - timedelta(days=7 * semaines - 1)
    annee_debut = date(fin.year - HISTORIQUE_ANNEES, 1, 1)
    ids_annee = [r["id"] for r in resume]
    ids_heure = [r["id"] for r in resume
                 if not r.get("derniere_mesure") or r["derniere_mesure"] >= debut_h.isoformat()]

    morceaux = [("annee", m) for m in _morceaux(ids_annee, mod_avatar.MAX_POINTS_ANNEE)]
    if not sans_profils:
        morceaux += [("heure", m) for m in _morceaux(ids_heure, mod_avatar.MAX_POINTS_HEURE)]
    dossier_m = travail / "avatar.mesures"
    dossier_m.mkdir(parents=True, exist_ok=True)
    restants = [k for k in range(len(morceaux)) if not (dossier_m / f"{k:04d}.json").exists()]
    journal(f"AVATAR : {len(morceaux)} requêtes de mesures ({len(ids_annee)} points en annuel, "
            f"{len(ids_heure) if not sans_profils else 0} en horaire sur {semaines} semaines), "
            f"{len(restants)} à faire, ≈ {len(restants) * 12.5 / 60:.0f} min au moins")
    echecs = []
    for n, k in enumerate(restants, 1):
        periode, ids = morceaux[k]
        depuis = annee_debut if periode == "annee" else debut_h
        t0 = time.monotonic()
        try:
            brut = _avec_reprise(a.fetch_mesures, ids, depuis, fin, periode)
        except ErreurSource as exc:
            echecs.append(f"{periode} n° {k} ({len(ids)} points) : {exc.motif}")
            journal(f"   [{n}/{len(restants)}] {periode} n° {k} : ÉCHEC {exc.motif}")
            continue
        requetes += brut.meta.get("requetes", 1)
        octets = sum(len(v) for v in brut.fichiers.values())
        lot = a.normalize(brut)
        del brut
        ecrire_json(dossier_m / f"{k:04d}.json", {
            "periode": periode, "octets": octets, "avertissements": lot.avertissements[:5],
            "mesures": [[m.station, m.grandeur, m.periode, m.valeur, m.extra] for m in lot.mesures],
            "profils": [[p.station, p.type_jour, p.debut, p.fin, p.jours, p.debits, p.pl]
                        for p in lot.profils],
        })
        journal(f"   [{n}/{len(restants)}] {periode} n° {k} : {len(lot.mesures)} mesures, "
                f"{len(lot.profils)} profils, {octets / 1e6:.1f} Mo, "
                f"{time.monotonic() - t0:.0f} s")

    # Relecture de tous les morceaux (repris ou neufs)
    from infratrafic_donnees.pivot import Lot, Mesure, ProfilHoraire
    total = Lot()
    octets_mesures = 0
    for k in range(len(morceaux)):
        f = dossier_m / f"{k:04d}.json"
        if not f.exists():
            continue
        d = json.loads(f.read_text(encoding="utf-8"))
        octets_mesures += d.get("octets", 0)
        for st, gr, per, val, ex in d["mesures"]:
            total.mesures.append(Mesure(st, gr, "annee", per, val, extra=ex or {}))
        for st, tj, de, fi, jo, deb, pl in d["profils"]:
            total.profils.append(ProfilHoraire(st, tj, de, fi, deb, pl, jo))
        avertissements += [f"mesures n° {k} : {x}" for x in d.get("avertissements", [])][:2]
    ajouter_mesures(resume, total)
    etat = {"code": CODE_AVATAR, "statut": "ok" if not echecs else "partiel",
            "octets_bruts": octets_liste + octets_mesures, "stations_lues": len(resume),
            "mesures_lues": len(total.mesures), "profils_lus": len(total.profils),
            "requetes_cette_passe": requetes, "requetes_mesures_prevues": len(morceaux),
            "echecs": echecs, "avertissements": [a_[:400] for a_ in avertissements[:30]],
            "fenetre_profils": [debut_h.isoformat(), fin.isoformat()],
            "duree_s": round(time.monotonic() - debut_s, 1),
            "collecte_le": datetime.now().strftime("%Y-%m-%d %H:%M")}
    ecrire_json(travail / f"{CODE_AVATAR}.json", {"etat": etat, "stations": resume})
    return etat


# ══════════════════════════════════════════════════════════════════════
#  Assemblage et contrôles
# ══════════════════════════════════════════════════════════════════════

def derniere(mesures: dict, grandeur: str):
    serie = mesures.get(grandeur) or {}
    if not serie:
        return None
    annee = max(serie)
    valeur, extra = serie[annee]
    return annee, valeur, extra or {}


class Controle:
    def __init__(self):
        self.par_source: dict[str, Counter] = defaultdict(Counter)
        self.exemples: dict[str, list] = defaultdict(list)

    def note(self, source: str, motif: str, exemple: str | None = None):
        self.par_source[source][motif] += 1
        if exemple and len(self.exemples[motif]) < 12:
            self.exemples[motif].append(f"{source} : {exemple}")


def preparer_station(code: str, r: dict, ctl: Controle, annee_courante: int,
                     fournisseur: str = "") -> dict | None:
    """Station prête pour le relevé, ou None si elle est écartée (motif noté)."""
    if r.get("lat") is None or r.get("lon") is None:
        ctl.note(code, "sans coordonnées", f"{r['id']} {r.get('nom', '')}")
        return None
    if not geo.dans_la_france(r["lat"], r["lon"]):
        ctl.note(code, "coordonnées hors de France", f"{r['id']} ({r['lat']:.4f}, {r['lon']:.4f})")
        return None
    mesures = r.get("mesures") or {}
    un_sens = r.get("sens") in ("1", "2")
    tmja_max = TMJA_MAX_UN_SENS if un_sens else TMJA_MAX_DEUX_SENS
    tmja_suspect = TMJA_SUSPECT_UN_SENS if un_sens else TMJA_SUSPECT_DEUX_SENS

    # Historique des TMJA, valeurs impossibles écartées
    hist = {}
    for annee, (valeur, extra) in sorted((mesures.get("tmja") or {}).items()):
        if valeur is None or valeur <= 0:
            ctl.note(code, "TMJA nul ou négatif écarté", f"{r['id']} {annee} : {valeur}")
            continue
        if valeur > tmja_max:
            ctl.note(code, "TMJA impossible écarté", f"{r['id']} {annee} : {valeur:.0f}")
            continue
        if not ANNEE_MIN <= int(annee) <= annee_courante:
            ctl.note(code, "millésime hors bornes écarté", f"{r['id']} : {annee}")
            continue
        hist[annee] = (valeur, extra or {})
    tmja = None
    if hist:
        annee = max(hist)
        valeur, extra = hist[annee]
        tmja = [int(annee), int(round(valeur))]
        rec = extra.get("part_reconstituee")
        if rec is not None:
            tmja.append(int(round(rec)))
            if rec > 50:
                ctl.note(code, "TMJA reconstitué à plus de 50 % (gardé, signalé)",
                         f"{r['id']} {annee} : {rec:.0f} %")
        if valeur > tmja_suspect:
            ctl.note(code, "TMJA très élevé (gardé, à vérifier)",
                     f"{r['id']} {r.get('axe', '')} {annee} : {valeur:.0f} ({r.get('sens') or '?'})")
        if annee_courante - int(annee) > ANCIENNETE_MAX and not r.get("profils"):
            ctl.note(code, f"dernier TMJA de plus de {ANCIENNETE_MAX} ans : écartée",
                     f"{r['id']} : {annee}")
            return None
        if annee_courante - int(annee) > ANCIENNETE_SIGNALEE:
            ctl.note(code, f"dernier TMJA de {ANCIENNETE_SIGNALEE} à {ANCIENNETE_MAX} ans (gardé)")

    # Part de PL : la mesure directe, sinon TMJA PL / TMJA de la même année
    pl = None
    d_pl = derniere(mesures, "pct_pl")
    if d_pl:
        pl = [int(d_pl[0]), d_pl[1]]
    else:
        d_tpl = derniere(mesures, "tmja_pl")
        if d_tpl and d_tpl[0] in hist and hist[d_tpl[0]][0] > 0:
            pl = [int(d_tpl[0]), d_tpl[1] / hist[d_tpl[0]][0]]
    if pl is not None:
        if pl[1] is None or not 0 <= pl[1] <= PL_MAX:
            ctl.note(code, f"part de PL hors de 0-{PL_MAX:.0%} écartée",
                     f"{r['id']} {pl[0]} : {pl[1]}")
            pl = None
        elif pl[1] == 0:
            pl = None                      # 0 % : PL non comptés (Ain, Haute-Garonne avant 2013)
        else:
            pl[1] = round(pl[1], 3)

    tmjo = None
    d_jo = derniere(mesures, "tmjo")
    if d_jo and d_jo[1] and d_jo[1] > 0:
        tmjo = [int(d_jo[0]), int(round(d_jo[1]))]

    profils = {}
    for tj, p in (r.get("profils") or {}).items():
        if sum(v or 0 for v in p["debits"]) <= 0:
            ctl.note(code, "profil horaire vide écarté", r["id"])
            continue
        entree = {"debut": p["debut"], "fin": p["fin"], "jours": p["jours"], "q": p["debits"]}
        if any(v is not None for v in p["pl"]):
            entree["pl"] = p["pl"]
        profils[tj] = entree
    # « tous » ne sert qu'à défaut des trois types de jour (stations.debits_station)
    if all(t in profils for t in ("jo", "sa", "di")):
        profils.pop("tous", None)

    if tmja is None and not profils:
        ctl.note(code, "ni TMJA ni profil : écartée")
        return None

    nom = (r.get("nom") or "").strip()
    if nom in (f"{r.get('axe', '')} PR {r.get('pr', '')}", r["id"]):
        nom = ""                           # rien de plus que l'axe et le PR
    gest = (r.get("gest") or "").strip()
    if gest == fournisseur:
        gest = ""                          # celui de la source (sources.json)
    st = {"id": r["id"], "nom": nom, "lat": round(r["lat"], 5),
          "lon": round(r["lon"], 5), "axe": r.get("axe") or "", "pr": r.get("pr") or "",
          "sens": r.get("sens") or "", "lib_sens": r.get("lib_sens") or "",
          "gest": gest, "reseau": RESEAUX_COURTS.get(r.get("reseau") or "inconnu", ""),
          "dep": r.get("dep") or ""}
    if tmja:
        st["tmja"] = tmja
    if len(hist) > 1:
        st["hist"] = {a: int(round(v)) for a, (v, _) in sorted(hist.items())[-HISTORIQUE_ANNEES:]}
    if pl:
        st["pl"] = pl
    if tmjo:
        st["tmjo"] = tmjo
    if profils:
        st["prof"] = profils
    # Rien de vide dans le relevé : la page lit l'absence comme « inconnu »
    return {k: v for k, v in st.items() if v not in ("", None, {}, [])}


def completer_departements(stations: list[tuple[str, dict]], ctl: Controle) -> None:
    """Département manquant : celui de la station la plus proche, à 5 km au plus
    (grille de 0,1° pour aller vite)."""
    grille = defaultdict(list)
    for _, st in stations:
        if st.get("dep"):
            grille[(int(st["lat"] * 10), int(st["lon"] * 10))].append(st)
    for code, st in stations:
        if st.get("dep"):
            continue
        meilleur, d_min = None, RAYON_DEP_KM
        ci, cj = int(st["lat"] * 10), int(st["lon"] * 10)
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for autre in grille.get((ci + di, cj + dj), ()):
                    d = geo.distance_km(st["lat"], st["lon"], autre["lat"], autre["lon"])
                    if d < d_min:
                        meilleur, d_min = autre, d
        if meilleur:
            st["dep"] = meilleur["dep"]
            ctl.note(code, "département déduit de la station voisine (≤ 5 km)")
        else:
            ctl.note(code, "sans département (hors des fichiers départementaux)",
                     f"{st['id']} ({st['lat']}, {st['lon']}) {st.get('gest', '')}")


def doublons_de_position(stations: list[tuple[str, dict]], ctl: Controle) -> None:
    """Même source, même position au mètre, identifiants différents : compté."""
    vues = Counter((code, st["lat"], st["lon"], st.get("sens", "")) for code, st in stations)
    for (code, *_), n in vues.items():
        if n > 1:
            ctl.par_source[code]["stations à la même position et du même sens (gardées)"] += n - 1


def fiche_source(sp_ou_avatar) -> dict:
    if sp_ou_avatar == CODE_AVATAR:
        a = mod_avatar.AdaptateurAvatar()
        d, lic = a.describe(), a.licence()
        return {"code": CODE_AVATAR, "nom": d.nom, "fournisseur": d.fournisseur,
                "page": "https://avatar.cerema.fr/", "territoire": "FR",
                "couverture": d.couverture, "frequence": d.frequence,
                # Décision de l'utilisateur (11/12) : AVATAR est publié par le Cerema pour être réutilisé
                # (données de trafic que les gestionnaires doivent publier) ; le site l'affiche ainsi.
                "licence": {"code": "donnees-publiques-cerema", "nom": "Données publiques du Cerema (AVATAR)",
                            "url": "https://avatar.cerema.fr/", "usage_commercial": ""},
                "mention": lic.mention or "Données AVATAR — Cerema",
                "profils_horaires": True}
    sp = sp_ou_avatar
    lic = licence_depuis_texte(sp.licence)
    return {"code": sp.code, "nom": sp.nom, "fournisseur": sp.fournisseur, "page": sp.page,
            "territoire": sp.territoire, "couverture": sp.couverture,
            "frequence": sp.frequence,
            "licence": {"code": lic.code, "nom": lic.nom, "url": lic.url,
                        "usage_commercial": lic.usage_commercial},
            "mention": f"{sp.fournisseur}, {sp.nom} ({lic.nom})",
            "profils_horaires": False}


def assembler(codes: list[str], fiches: dict, travail: Path, sortie: Path, rapport: Path,
              debut_passe: datetime) -> dict:
    annee_courante = date.today().year
    ctl = Controle()
    etats, stations = {}, []
    for code in codes:
        f = travail / f"{code}.json"
        if not f.exists():
            continue
        d = json.loads(f.read_text(encoding="utf-8"))
        etats[code] = d["etat"]
        if d["etat"]["statut"] == "panne":
            continue
        for r in d["stations"]:
            st = preparer_station(code, r, ctl, annee_courante, fiches[code]["fournisseur"])
            if st is not None:
                stations.append((code, st))
        etats[code]["stations_lues"] = len(d["stations"])
    completer_departements(stations, ctl)
    doublons_de_position(stations, ctl)

    genere_le = datetime.now().strftime("%Y-%m-%d")
    codes_sortie = [c for c in codes if c in etats and etats[c]["statut"] != "panne"]
    idx_source = {c: i for i, c in enumerate(codes_sortie)}

    # Index national
    lignes = []
    for code, st in sorted(stations, key=lambda x: (x[1].get("dep", "zz"), x[0], x[1]["id"])):
        t = st.get("tmja") or [None, None]
        lignes.append([
            st["id"], idx_source[code], st.get("dep", ""), round(st["lat"], 4),
            round(st["lon"], 4), st.get("axe", ""), t[1], t[0], st.get("sens", ""),
            (st.get("pl") or [None, None])[1], st.get("reseau", ""),
            1 if st.get("prof") else 0,
        ])
    sortie.mkdir(parents=True, exist_ok=True)
    tailles = {}
    tailles["index.json"] = ecrire_json(sortie / "index.json", {
        "format": VERSION_FORMAT, "genere_le": genere_le, "sources": codes_sortie,
        "champs": ["id", "source", "dep", "lat", "lon", "axe", "tmja", "annee", "sens",
                   "pl", "reseau", "profil"],
        "reseaux": {v: k for k, v in RESEAUX_COURTS.items() if v},
        "stations": lignes})

    # Fichiers par département
    par_dep = defaultdict(list)
    for code, st in stations:
        if st.get("dep"):
            par_dep[st["dep"]].append((code, st))
    dossier_dep = sortie / "dep"
    if dossier_dep.exists():
        for ancien in dossier_dep.glob("*.json"):
            ancien.unlink()
    for dep, liste in sorted(par_dep.items()):
        contenu = defaultdict(list)       # stations rangées par source
        for code, st in sorted(liste, key=lambda x: (x[0], x[1]["id"])):
            contenu[code].append({k: v for k, v in st.items() if k != "dep"})
        tailles[f"dep/{dep}.json"] = ecrire_json(dossier_dep / f"{dep}.json", {
            "format": VERSION_FORMAT, "genere_le": genere_le, "dep": dep,
            "stations": dict(contenu)})

    # Index découpé par département (lu par la page)
    tailles.update(decouper_index(sortie))

    # Fiches des sources
    comptes = Counter(code for code, _ in stations)
    avec_profil = Counter(code for code, st in stations if st.get("prof"))
    fiches_sortie = []
    for code in codes:
        f = dict(fiches[code])
        e = etats.get(code, {"statut": "non collectée"})
        f.update({"statut": e.get("statut"), "collecte_le": e.get("collecte_le", ""),
                  "stations": comptes.get(code, 0), "stations_avec_profil": avec_profil.get(code, 0)})
        fiches_sortie.append(f)
    tailles["sources.json"] = ecrire_json(sortie / "sources.json", {
        "format": VERSION_FORMAT, "genere_le": genere_le, "sources": fiches_sortie},
        compact=False)

    # Contrôle
    controle = {
        "genere_le": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "debut_passe": debut_passe.strftime("%Y-%m-%d %H:%M"),
        "stations_publiees": len(stations),
        "stations_avec_profil": sum(avec_profil.values()),
        "departements": {d: len(l) for d, l in sorted(par_dep.items())},
        "tailles_octets": tailles,
        "total_octets": sum(tailles.values()),
        "sources": {code: {**etats.get(code, {"statut": "non collectée"}),
                           "stations_publiees": comptes.get(code, 0),
                           "stations_avec_profil": avec_profil.get(code, 0),
                           "motifs": dict(ctl.par_source.get(code, {}))}
                    for code in codes},
        "exemples": dict(ctl.exemples),
    }
    rapport.mkdir(parents=True, exist_ok=True)
    ecrire_json(rapport / "controle.json", controle, compact=False)
    (rapport / "rapport.md").write_text(rapport_markdown(controle, fiches), encoding="utf-8")
    return controle


def _ko(n: int) -> str:
    return f"{n / 1024:,.0f} Ko".replace(",", " ") if n < 1024 * 1024 else \
        f"{n / 1024 / 1024:,.2f} Mo".replace(",", " ").replace(".", ",")


def rapport_markdown(c: dict, fiches: dict) -> str:
    L = []
    L.append("# Relevé national des comptages de trafic — rapport de contrôle\n")
    L.append(f"- Passe commencée le {c['debut_passe']}, rapport écrit le {c['genere_le']}.")
    L.append(f"- **{c['stations_publiees']:,} stations publiées**".replace(",", " ")
             + f", dont {c['stations_avec_profil']:,} avec profil horaire (AVATAR).".replace(",", " "))
    L.append(f"- {len(c['departements'])} fichiers départementaux ; poids total "
             f"{_ko(c['total_octets'])} (index {_ko(c['tailles_octets'].get('index.json', 0))}).")
    pannes = [k for k, v in c["sources"].items() if v.get("statut") not in ("ok",)]
    L.append(f"- Sources en panne ou partielles : {', '.join(pannes) if pannes else 'aucune'}.\n")

    L.append("## Comptes par source\n")
    L.append("| Source | État | Lues | Publiées | Avec profil | Brut | Durée | Écartées ou signalées |")
    L.append("|---|---|---:|---:|---:|---:|---:|---|")
    for code, v in c["sources"].items():
        motifs = "; ".join(f"{m} : {n}" for m, n in sorted(v.get("motifs", {}).items()))
        L.append(f"| {code} | {v.get('statut', '')} | {v.get('stations_lues', 0)} | "
                 f"{v.get('stations_publiees', 0)} | {v.get('stations_avec_profil', 0)} | "
                 f"{_ko(v.get('octets_bruts', 0))} | {v.get('duree_s', 0):.0f} s | {motifs} |")
    L.append("")

    L.append("## Sources en panne\n")
    rien = True
    for code, v in c["sources"].items():
        if v.get("statut") == "panne":
            rien = False
            L.append(f"- **{code}** : {v.get('erreur', '')}")
        elif v.get("echecs"):
            rien = False
            L.append(f"- **{code}** (partielle) : " + " ; ".join(v["echecs"][:10]))
    if rien:
        L.append("Aucune.")
    L.append("")

    tous = Counter()
    for v in c["sources"].values():
        tous.update(v.get("motifs", {}))
    L.append("## Contrôles, toutes sources\n")
    L.append("| Motif | Nombre |")
    L.append("|---|---:|")
    for m, n in tous.most_common():
        L.append(f"| {m} | {n} |")
    L.append("")
    L.append("### Exemples\n")
    for motif, ex in c["exemples"].items():
        L.append(f"- **{motif}** : " + " ; ".join(ex[:8]))
    L.append("")

    L.append("## Fichiers par département\n")
    L.append("| Dép. | Stations | Poids |")
    L.append("|---|---:|---:|")
    for d, n in c["departements"].items():
        L.append(f"| {d} | {n} | {_ko(c['tailles_octets'].get(f'dep/{d}.json', 0))} |")
    L.append("")

    L.append("## Avertissements des adaptateurs (extraits)\n")
    for code, v in c["sources"].items():
        if v.get("avertissements"):
            L.append(f"- **{code}** : " + " ; ".join(a[:300] for a in v["avertissements"][:5]))
    L.append("")
    return "\n".join(L)


# ══════════════════════════════════════════════════════════════════════

def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(description="Relevé national des comptages de trafic (InfraTrafic).")
    p.add_argument("--sortie", type=Path,
                   default=ICI.parent.parent / "site" / "modules" / "infratrafic" / "donnees")
    p.add_argument("--travail", type=Path, default=ICI / "travail",
                   help="résultats intermédiaires, pour reprendre (effacé à la fin sauf --garder)")
    p.add_argument("--rapport", type=Path, default=None,
                   help="dossier du rapport de contrôle (défaut : <travail>/rapport)")
    p.add_argument("--source", action="append", default=[], help="ne collecter que ces sources")
    p.add_argument("--sans-avatar", action="store_true")
    p.add_argument("--sans-profils", action="store_true", help="AVATAR : TMJA seuls, sans profils")
    p.add_argument("--semaines", type=int, default=8, help="fenêtre des profils AVATAR")
    p.add_argument("--avatar-max-points", type=int, default=None, help="essai : borne AVATAR")
    p.add_argument("--refaire", action="store_true", help="ignore les résultats déjà dans le travail")
    p.add_argument("--assembler-seulement", action="store_true")
    p.add_argument("--garder", action="store_true", help="ne pas effacer le travail à la fin")
    p.add_argument("--decouper-index", action="store_true",
                   help="seulement refaire index-dep/ à partir de <sortie>/index.json (aucun appel réseau)")
    a = p.parse_args()
    if a.decouper_index:
        t = decouper_index(a.sortie.resolve())
        journal(f"Index découpé : {len(t) - 1} départements, {sum(t.values()) / 1e6:.2f} Mo")
        return 0

    debut_passe = datetime.now()
    t0 = time.monotonic()
    travail = a.travail.resolve()
    if a.refaire and travail.exists():
        shutil.rmtree(travail)
    travail.mkdir(parents=True, exist_ok=True)
    rapport = (a.rapport or travail / "rapport").resolve()

    toutes = sources_parametrees.sources(actives_seulement=True)
    if a.source:
        toutes = [s for s in toutes if s.code in a.source]
    fiches = {s.code: fiche_source(s) for s in toutes}
    codes = [s.code for s in toutes]
    avec_avatar = not a.sans_avatar and (not a.source or CODE_AVATAR in a.source)
    if avec_avatar:
        fiches[CODE_AVATAR] = fiche_source(CODE_AVATAR)
        codes.append(CODE_AVATAR)

    if not a.assembler_seulement:
        for n, sp in enumerate(toutes, 1):
            if (travail / f"{sp.code}.json").exists():
                journal(f"({n}/{len(toutes)}) {sp.code} : déjà fait")
                continue
            journal(f"({n}/{len(toutes)}) {sp.code} ({sp.adaptateur})")
            try:
                e = collecter_parametree(sp, travail)
                journal(f"   {e['stations_lues']} stations, {e['mesures_lues']} mesures, "
                        f"{e['octets_bruts'] / 1e6:.1f} Mo, {e['duree_s']} s")
            except Exception as exc:          # noqa: BLE001 — une source en panne n'arrête pas la passe
                motif = getattr(exc, "motif", "") or f"{type(exc).__name__} : {exc}"
                journal(f"   PANNE : {motif}")
                ecrire_json(travail / f"{sp.code}.panne.json", {
                    "etat": {"code": sp.code, "statut": "panne", "erreur": str(exc)[:600],
                             "motif": motif, "trace": traceback.format_exc()[-1500:],
                             "collecte_le": datetime.now().strftime("%Y-%m-%d %H:%M")},
                    "stations": []})
        if avec_avatar and not (travail / f"{CODE_AVATAR}.json").exists():
            try:
                collecter_avatar(travail, a.semaines, a.avatar_max_points, a.sans_profils)
            except Exception as exc:          # noqa: BLE001
                journal(f"AVATAR PANNE : {exc}")
                ecrire_json(travail / f"{CODE_AVATAR}.panne.json", {
                    "etat": {"code": CODE_AVATAR, "statut": "panne", "erreur": str(exc)[:600],
                             "trace": traceback.format_exc()[-1500:]}, "stations": []})

    # Une panne est relue comme telle ; une source réussie à une passe suivante la remplace.
    for code in codes:
        panne = travail / f"{code}.panne.json"
        if panne.exists() and not (travail / f"{code}.json").exists():
            panne.replace(travail / f"{code}.json")
        elif panne.exists():
            panne.unlink()

    journal("Assemblage")
    c = assembler(codes, fiches, travail, a.sortie.resolve(), rapport, debut_passe)
    duree = time.monotonic() - t0
    journal(f"Fini : {c['stations_publiees']} stations, {len(c['departements'])} départements, "
            f"{c['total_octets'] / 1e6:.2f} Mo, {duree / 60:.1f} min")
    pannes = [k for k, v in c["sources"].items() if v.get("statut") == "panne"]
    if pannes:
        journal(f"Sources en panne (relancer la même commande les reprend seules) : {', '.join(pannes)}")
    if not a.garder and not pannes:
        # Les intermédiaires ne servent qu'à reprendre : effacés si tout est passé.
        if rapport.is_relative_to(travail):
            cible = travail.parent / "rapport-derniere-passe"
            if cible.exists():
                shutil.rmtree(cible)
            shutil.copytree(rapport, cible)
        shutil.rmtree(travail)
    return 1 if pannes else 0


if __name__ == "__main__":
    sys.exit(main())
