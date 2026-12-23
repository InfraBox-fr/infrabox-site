"""Consolide les fiches d'arrêtés (groupe-*.json) en une base unique : donnees/arretes.json.

Usage :
    python3 outils/consolider_arretes.py [--strict] [groupe-1.json groupe-2.json …] [sortie.json]

Sans fichier en argument, les fiches `groupe-*.json` sont lues dans le dossier de l'équipe
(vision/donnees/equipe/debroussaillement/arretes/ du dépôt patrimoine-territorial).

Règles de consolidation (aucune valeur n'est inventée) :
- un enregistrement par département, toutes les catégories présentes, `null` si inconnu ;
- quand l'arrêté donne plusieurs largeurs pour une catégorie (aléa, sensibilité du massif, axes
  particuliers), la première largeur connue qui respecte le plafond légal de 20 m (L134-10) est
  retenue par défaut ; toutes les autres sont gardées dans `variantes`, avec leur citation ;
- une largeur au-delà de 20 m (bandes supplémentaires de L134-10 al. 3, zones d'appui) n'est
  jamais retenue par défaut : elle reste dans `variantes`.
- les fiches rangent encore sous `autre` des objets qui n'ont rien de commun (voies privées d'accès,
  axes de coupure de combustible, bretelles…). Elles sont RECLASSÉES ici, d'après le libellé de
  l'arrêté et le département (`REGLES_RECLASSEMENT`), dans des catégories explicites. Ce qui ne se
  reclasse pas n'est versé dans aucune catégorie : il reste dans `non_classees` (et `--strict`
  arrête la consolidation) ;
- `COMPLEMENTS` reprend des largeurs relues dans le PDF de l'arrêté mais absentes des fiches
  (voies privées d'accès du 83, du 84, du 35 et du 56). Une valeur de la fiche passe toujours devant ;
- `ZONES` décrit les départements dont les largeurs changent selon la zone (sensibilité ou classe
  du massif, aléa communal, secteurs ciblés) : un niveau à choisir par commune ;
- `mesure_depuis` est lu : `reference` (chaussee, plateforme, rail, non_precise) et `borne`
  (domaine_public si la bande s'arrête à la limite du domaine public ou de l'emprise).
"""
import glob
import json
import os
import re
import sys
from datetime import date

# Catégories branchées sur un tronçon par le moteur (BD TOPO), puis catégories gardées pour mémoire.
CATEGORIES = ["autoroute", "nationale", "departementale", "communale", "chemin_rural", "voie_ferree", "piste_dfci",
              "voie_privee_acces", "voie_privee_ouverte", "bretelle",
              "coupure_combustible", "route_forestiere", "autre_voie_publique", "aire_stationnement"]
CATEGORIES_SANS_TRONCON = ["coupure_combustible", "route_forestiere", "autre_voie_publique", "aire_stationnement"]
PLAFOND_LEGAL_M = 20

ICI = os.path.dirname(os.path.abspath(__file__))
DEFAUT_SOURCES = os.path.expanduser(
    "~/Developer/patrimoine-territorial/vision/donnees/equipe/debroussaillement/arretes")

# Reclassement des entrées `autre` (ou d'une catégorie inconnue) : (motif du département, motif du libellé, catégorie).
# Le premier motif qui convient l'emporte. Le département est une expression régulière (None = tous).
REGLES_RECLASSEMENT = [
    (None, r"priv[ée]+e?s?\b.*ouvertes? (à|a) la circulation", "voie_privee_ouverte"),
    (None, r"priv[ée]+e?s?\b.*(acc[èe]s|desserv|non ouvertes?)|non ouvertes?.*acc[èe]s", "voie_privee_acces"),
    (None, r"coupure de combustible", "coupure_combustible"),
    (None, r"bretelle|diffuseur", "bretelle"),
    (None, r"aires? de stationnement", "aire_stationnement"),
    (None, r"forestières?", "route_forestiere"),
    (None, r"autres? voies? ouvertes? (à|a) la circulation", "autre_voie_publique"),
]

# Largeurs relues dans le PDF de l'arrêté (revue du 9/12/2026) mais absentes des fiches. Une entrée de la fiche
# dans la même catégorie passe devant.
COMPLEMENTS = {
    "83": [{"categorie": "voie_privee_acces", "largeur_m": 2,
            "libelle_arrete": "Voies non ouvertes à la circulation publique donnant accès aux constructions, chantiers "
                              "et installations (art. 9)",
            "mesure_depuis": "bord de la plate-forme, de part et d'autre",
            "citation": "Le débroussaillement devra être réalisé sur une largeur de 2 mètres de part et d'autre de la "
                        "plate-forme. Ce débroussaillement est à la charge du propriétaire de la construction, du "
                        "chantier ou de l'installation générant l'obligation.",
            "source": "PDF de l'arrêté (RAA n° 323), art. 9, relu le 9/12/2026"}],
    "84": [{"categorie": "voie_privee_acces", "largeur_m": 3,
            "libelle_arrete": "Voies non ouvertes à la circulation publique donnant accès aux constructions, chantiers "
                              "et installations (art. 9)",
            "mesure_depuis": "de part et d'autre de la voie (bord non précisé)",
            "citation": "complétée par un débroussaillement de 3 mètres de part et d'autre de la voie […] à la charge du "
                        "propriétaire de la construction, de l'installation ou du maître d'ouvrage du chantier générant "
                        "l'obligation.",
            "source": "PDF de l'arrêté (copie communale), art. 9, lu par reconnaissance de caractères le 9/12/2026"}],
    "35": [{"categorie": "voie_privee_acces", "largeur_m": 3,
            "libelle_arrete": "Voies privées donnant accès aux constructions, chantiers et installations (art. 7 b)",
            "mesure_depuis": "de part et d'autre de la voie (bord non précisé)",
            "citation": "Aux abords des voies privées donnant accès à ces constructions, chantiers et installations de "
                        "toute nature, sur une profondeur de 3 mètres de part et d'autre de la voie",
            "source": "PDF de l'arrêté (scan), art. 7 b), lu par reconnaissance de caractères le 9/12/2026"}],
    "56": [{"categorie": "voie_privee_acces", "largeur_m": 3,
            "libelle_arrete": "Voies privées d'accès non ouvertes à la circulation publique (art. 12)",
            "mesure_depuis": "de part et d'autre de la voie (bord non précisé)",
            "citation": "Voies privées d'accès (non ouvertes) : 3 m de part et d'autre (art. 12).",
            "source": "champ « autres » de la fiche de lecture (texte de l'arrêté non relu)"}],
}

# Départements dont les largeurs dépendent de la zone. Aucune couche publique ne donne le niveau à ce jour
# (le zonage national de l'IGN n'a pas d'attribut de sensibilité) : le niveau se choisit dans la page.
# `defaut` à None : pas de niveau par défaut, le calcul attend un choix.
ZONES = {
    "84": {"libelle": "Sensibilité du massif (carte de l'annexe 1b de l'arrêté)", "defaut": None,
           "couche_publique": None,
           "niveaux": [
               {"id": "tres_forte", "libelle": "Très forte",
                "largeurs": {"autoroute": 20, "nationale": 15, "departementale": 15, "communale": 10,
                             "chemin_rural": 10}},
               {"id": "forte", "libelle": "Forte",
                "largeurs": {"autoroute": 10, "nationale": 10, "departementale": 10, "communale": 10,
                             "chemin_rural": 10}},
               {"id": "moyenne", "libelle": "Moyenne",
                "largeurs": {"autoroute": 3, "nationale": 3, "departementale": 3, "communale": 3, "chemin_rural": 3}},
           ],
           "source": "Arrêté du 22/10/2025, p. 14-15 (lu par reconnaissance de caractères, revue du 9/12/2026)"},
    "06": {"libelle": "Classe du massif (carte de l'annexe 1 de l'arrêté, art. 11)", "defaut": None,
           "couche_publique": None,
           "niveaux": [
               {"id": "classe_1", "libelle": "Classe 1 (très sensible)",
                "largeurs": {"autoroute": 20, "nationale": 20, "departementale": 20, "communale": 10,
                             "voie_ferree": 20}},
               {"id": "classe_2", "libelle": "Classe 2 (sensible)",
                "largeurs": {"autoroute": 7, "nationale": 7, "departementale": 7, "communale": 3, "voie_ferree": 7}},
               {"id": "classe_3", "libelle": "Classe 3 (sensibilité modérée, sous 1 500 m)",
                "largeurs": {"autoroute": 3, "nationale": 3, "departementale": 3, "communale": 3, "voie_ferree": 7}},
               {"id": "classe_4", "libelle": "Classe 4 (au-dessus de 1 500 m : gabarit seul)",
                "largeurs": {"autoroute": 0, "nationale": 0, "departementale": 0, "communale": 0}},
           ],
           "source": "Champ « autres » de la fiche (art. 11 et 13 de l'arrêté du 25/09/2025)"},
    "04": {"libelle": "Aléa feu de forêt de la commune (annexe 3 de l'arrêté), routes nationales et départementales",
           "defaut": None, "couche_publique": None,
           "niveaux": [
               {"id": "tres_fort_fort", "libelle": "Aléa très fort ou fort",
                "largeurs": {"nationale": 10, "departementale": 10}},
               {"id": "moyen", "libelle": "Aléa moyen", "largeurs": {"nationale": 5, "departementale": 5}},
           ],
           "note": "Les communes du paragraphe B de l'annexe 3 ramènent les voies communales, autres voies et voies "
                   "privées à 3 m : à saisir à la main.",
           "source": "Fiche de lecture (voies et champ « autres »)"},
    "56": {"libelle": "Secteur de la cartographie SIG de la préfecture (art. 8)", "defaut": None,
           "couche_publique": None,
           "niveaux": [
               {"id": "cible", "libelle": "Secteur ciblé par l'outil SIG",
                "largeurs": {"nationale": 10, "departementale": 5, "communale": 3, "voie_ferree": 10}},
               {"id": "non_cible", "libelle": "Secteur non ciblé",
                "largeurs": {"nationale": 2.5, "departementale": 2, "communale": 1.5, "voie_ferree": 4}},
           ],
           "source": "Fiche de lecture (voies et champ « autres »)"},
}


def reference_mesure(texte):
    """Ligne depuis laquelle l'arrêté mesure la bande : chaussee, plateforme, rail ou non_precise (None si sans objet)."""
    t = (texte or "").lower().replace("’", "'")
    if not t.strip() or "sans objet" in t:
        return None
    if "rail" in t:
        return "rail"
    if "arrêt d'urgence" in t:
        return "plateforme"   # bande d'arrêt d'urgence hors chaussée BD TOPO
    if "sur l'accotement" in t:
        return "chaussee"     # « bord de chaussée, sur l'accotement » : la bande part du bord de chaussée
    if re.search(r"plate-?forme|accotements?\b(?! sur)|dérasée|carrossable", t):
        return "plateforme"
    if re.search(r"chaussée|bande bitumée|bande de roulement|voie revêtue", t):
        return "chaussee"
    return "non_precise"


def borne_mesure(*textes):
    t = " ".join(x or "" for x in textes).lower().replace("’", "'")
    if re.search(r"dans la limite (du domaine public|de l'emprise)", t):
        return "domaine_public"
    return None


def lire(chemins):
    fiches = []
    for c in chemins:
        with open(c, encoding="utf-8") as f:
            fiches.extend(json.load(f))
    return fiches


def nombre(v):
    if v is None:
        return None
    try:
        return float(v) if float(v) != int(float(v)) else int(float(v))
    except (TypeError, ValueError):
        return None


def reclasser(dep, v):
    """Catégorie explicite d'une entrée de fiche, ou None si elle ne se reclasse pas."""
    cat = v.get("categorie")
    if cat in CATEGORIES:
        return cat
    lib = (v.get("libelle_arrete") or "").replace("’", "'")
    for motif_dep, motif, cible in REGLES_RECLASSEMENT:
        if motif_dep and not re.fullmatch(motif_dep, dep):
            continue
        if re.search(motif, lib, re.I):
            return cible
    return None


def consolider_voies(dep, voies, avertir):
    par_cat = {c: [] for c in CATEGORIES}
    non_classees = []
    for v in voies:
        cat = reclasser(dep, v)
        entree = {
            "largeur_m": nombre(v.get("largeur_m")),
            "libelle": v.get("libelle_arrete"),
            "mesure_depuis": v.get("mesure_depuis"),
            "citation": v.get("citation"),
        }
        if v.get("source"):
            entree["source"] = v["source"]
        if cat is None:
            entree["categorie_fiche"] = v.get("categorie")
            non_classees.append(entree)
            avertir(f"{dep} : « {v.get('libelle_arrete')} » (catégorie {v.get('categorie')!r}) ne se reclasse pas : "
                    "gardée dans non_classees, jamais appliquée.")
            continue
        if v.get("categorie") != cat:
            entree["categorie_fiche"] = v.get("categorie")
        par_cat[cat].append(entree)
    sortie = {}
    for cat, liste in par_cat.items():
        if not liste:
            sortie[cat] = {"largeur_m": None, "mesure_depuis": None, "libelle": None, "citation": None,
                           "reference": None, "borne": None,
                           "variantes": [], "note": "Catégorie absente de la fiche de l'arrêté."}
            continue
        retenue = next((x for x in liste if x["largeur_m"] is not None and x["largeur_m"] <= PLAFOND_LEGAL_M), None)
        notes = []
        if retenue is None:
            retenue = {"largeur_m": None, "libelle": liste[0]["libelle"], "mesure_depuis": liste[0]["mesure_depuis"],
                       "citation": liste[0]["citation"]}
            if any(x["largeur_m"] is not None for x in liste):
                notes.append("Seules des largeurs au-delà de 20 m de part et d'autre figurent : non retenues par défaut "
                             "(plafond de L134-10 ; bandes supplémentaires de l'al. 3 à saisir à part).")
            else:
                notes.append("Largeur non connue : texte de l'arrêté non lu ou muet.")
        variantes = [x for x in liste if x is not retenue]
        if variantes:
            notes.append("L'arrêté donne plusieurs largeurs pour cette catégorie : la première est retenue par "
                         "défaut, les autres sont des variantes à choisir selon la voie ou la commune.")
        if any(x["largeur_m"] is not None and x["largeur_m"] > PLAFOND_LEGAL_M for x in variantes):
            notes.append("Une variante dépasse 20 m de part et d'autre : elle relève des bandes supplémentaires "
                         "(L134-10 al. 3) ou d'un schéma agréé.")
        if retenue.get("source"):
            notes.append(f"Largeur reprise hors fiche : {retenue['source']}.")
        if cat in CATEGORIES_SANS_TRONCON:
            notes.append("Objet que la BD TOPO ne distingue pas : largeur gardée pour mémoire, non calculée.")
        ref = reference_mesure(retenue.get("mesure_depuis"))
        if cat == "voie_ferree" and ref is not None:
            ref = "rail"   # « bord extérieur de la voie » d'une voie ferrée = rail extérieur
        sortie[cat] = dict(retenue, reference=ref,
                           borne=borne_mesure(retenue.get("mesure_depuis"), retenue.get("citation")),
                           variantes=variantes, note=" ".join(notes) or None)
    return sortie, non_classees


def consolider(fiches, avertir=print):
    deps = {}
    for f in fiches:
        a = f.get("arrete")
        arrete = None
        if a:
            arrete = {
                "titre": a.get("titre"),
                "numero": a.get("numero"),
                "date": a.get("date"),
                "url": a.get("url"),
                "url_pdf": a.get("url_pdf"),
            }
            autres = {k: v for k, v in a.items() if k.startswith("url_") and k != "url_pdf" and v}
            if autres:
                arrete["autres_url"] = autres
        soumis = f.get("soumis")
        if soumis not in ("oui", "partiel", "non"):
            soumis = None
        voies = list(f.get("voies") or [])
        cats_fiche = {reclasser(f["dep"], v) for v in voies}
        for comp in COMPLEMENTS.get(f["dep"], []):
            if comp["categorie"] not in cats_fiche:
                voies.append(comp)
        largeurs, non_classees = consolider_voies(f["dep"], voies, avertir)
        enr = {
            "dep": f["dep"],
            "nom": f.get("nom"),
            "soumis": soumis,
            "perimetre": f.get("perimetre"),
            "arrete": arrete,
            "largeurs": largeurs,
            "non_classees": non_classees,
            "zones": ZONES.get(f["dep"]),
            "rayon_constructions_m": nombre(f.get("rayon_constructions_m")),
            "elagage_hauteur_m": nombre(f.get("elagage_hauteur_m")),
            "confiance": f.get("confiance"),
            "remarques": f.get("autres"),
            "pistes_si_echec": f.get("pistes_si_echec"),
        }
        if f.get("source_lecture"):
            enr["source_lecture"] = f["source_lecture"]
        enr["largeurs_connues"] = sum(1 for c in CATEGORIES if enr["largeurs"][c]["largeur_m"] is not None)
        if f["dep"] in deps:
            raise SystemExit(f"Département en double : {f['dep']}")
        deps[f["dep"]] = enr
    return deps


def main():
    args = sys.argv[1:]
    strict = "--strict" in args
    args = [a for a in args if a != "--strict"]
    if args:
        # Les fiches d'abord ; un dernier argument qui n'est pas une fiche (groupe-*.json) est la sortie.
        sortie = args[-1] if not os.path.basename(args[-1]).startswith("groupe-") else None
        entrees = (args[:-1] if sortie else args) or sorted(glob.glob(os.path.join(DEFAUT_SOURCES, "groupe-*.json")))
    else:
        entrees = sorted(glob.glob(os.path.join(DEFAUT_SOURCES, "groupe-*.json")))
        sortie = None
    sortie = sortie or os.path.join(ICI, "..", "donnees", "arretes.json")
    alertes = []
    deps = consolider(lire(entrees), avertir=alertes.append)
    for a in alertes:
        print("ATTENTION :", a, file=sys.stderr)
    if strict and alertes:
        raise SystemExit(f"{len(alertes)} entrée(s) non reclassée(s) : consolidation arrêtée (--strict).")
    base = {
        "meta": {
            "titre": "Arrêtés préfectoraux sur les obligations légales de débroussaillement (OLD), par département",
            "consolide_le": date.today().isoformat(),
            "categories": CATEGORIES,
            "categories_sans_troncon": CATEGORIES_SANS_TRONCON,
            "plafond_legal_m": PLAFOND_LEGAL_M,
            "regle_par_defaut": "Première largeur connue de l'arrêté qui ne dépasse pas 20 m de part et d'autre ; "
                                "les autres largeurs sont dans `variantes`. Une largeur inconnue vaut null.",
            "reclassement": "La catégorie `autre` des fiches est reclassée d'après le libellé de l'arrêté "
                            "(voie_privee_acces, voie_privee_ouverte, bretelle, coupure_combustible, route_forestiere, "
                            "autre_voie_publique, aire_stationnement) ; ce qui ne se reclasse pas reste dans "
                            "`non_classees` et n'est jamais appliqué.",
            "reference": "chaussee | plateforme | rail | non_precise, lu dans `mesure_depuis` ; `borne` = "
                         "domaine_public quand l'arrêté arrête la bande à la limite du domaine public ou de l'emprise.",
            "sources": "Fiches de lecture des arrêtés préfectoraux (équipe InfraCarto, 9 décembre 2026) ; "
                       "arrêté interministériel du 6 février 2024 modifié (13 avril 2026) pour la liste des "
                       "départements soumis ; compléments relus dans les PDF (voir `COMPLEMENTS` du script).",
            "avertissement": "Les largeurs sont relevées dans les arrêtés lus ; beaucoup de textes n'ont pas pu "
                             "être lus (sites des préfectures inaccessibles). À vérifier sur l'arrêté en vigueur.",
        },
        "departements": dict(sorted(deps.items())),
    }
    with open(sortie, "w", encoding="utf-8") as f:
        json.dump(base, f, ensure_ascii=False, indent=1)
    soumis = [d for d in deps.values() if d["soumis"] in ("oui", "partiel")]
    sans = [d["dep"] for d in soumis if d["largeurs_connues"] == 0]
    print(f"{len(deps)} départements, {len(soumis)} soumis (en tout ou partie), {len(sans)} soumis sans aucune largeur : "
          f"{', '.join(sans)}")
    print(f"{len(alertes)} entrée(s) non reclassée(s).")
    print(f"Écrit : {os.path.abspath(sortie)}")


if __name__ == "__main__":
    main()
