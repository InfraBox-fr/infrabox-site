"""Consolide les fiches d'arrêtés (groupe-1/2/3.json) en une base unique : donnees/arretes.json.

Usage :
    python3 outils/consolider_arretes.py <groupe-1.json> <groupe-2.json> <groupe-3.json> [sortie]

Sans argument, les trois fichiers sont lus dans le dossier de l'équipe
(vision/donnees/equipe/debroussaillement/arretes/ du dépôt patrimoine-territorial).

Règles de consolidation (aucune valeur n'est inventée) :
- un enregistrement par département, toutes les catégories présentes, `null` si inconnu ;
- quand l'arrêté donne plusieurs largeurs pour une catégorie (aléa, sensibilité du massif, axes
  particuliers), la première largeur connue qui respecte le plafond légal de 20 m (L134-10) est
  retenue par défaut ; toutes les autres sont gardées dans `variantes`, avec leur citation ;
- une largeur au-delà de 20 m (bandes supplémentaires de L134-10 al. 3, zones d'appui) n'est
  jamais retenue par défaut : elle reste dans `variantes`.
"""
import json
import os
import sys
from datetime import date

CATEGORIES = ["autoroute", "nationale", "departementale", "communale", "chemin_rural",
              "voie_ferree", "piste_dfci", "autre"]
PLAFOND_LEGAL_M = 20

ICI = os.path.dirname(os.path.abspath(__file__))
DEFAUT_SOURCES = os.path.expanduser(
    "~/Developer/patrimoine-territorial/vision/donnees/equipe/debroussaillement/arretes")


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


def consolider_voies(voies):
    par_cat = {c: [] for c in CATEGORIES}
    for v in voies:
        cat = v.get("categorie")
        if cat not in par_cat:
            cat = "autre"
        par_cat[cat].append({
            "largeur_m": nombre(v.get("largeur_m")),
            "libelle": v.get("libelle_arrete"),
            "mesure_depuis": v.get("mesure_depuis"),
            "citation": v.get("citation"),
        })
    sortie = {}
    for cat, liste in par_cat.items():
        if not liste:
            sortie[cat] = {"largeur_m": None, "mesure_depuis": None, "libelle": None, "citation": None,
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
        sortie[cat] = dict(retenue, variantes=variantes, note=" ".join(notes) or None)
    return sortie


def consolider(fiches):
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
        enr = {
            "dep": f["dep"],
            "nom": f.get("nom"),
            "soumis": soumis,
            "perimetre": f.get("perimetre"),
            "arrete": arrete,
            "largeurs": consolider_voies(f.get("voies") or []),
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
    entrees = args[:3] if len(args) >= 3 else [os.path.join(DEFAUT_SOURCES, f"groupe-{i}.json") for i in (1, 2, 3)]
    sortie = args[3] if len(args) >= 4 else os.path.join(ICI, "..", "donnees", "arretes.json")
    deps = consolider(lire(entrees))
    base = {
        "meta": {
            "titre": "Arrêtés préfectoraux sur les obligations légales de débroussaillement (OLD), par département",
            "consolide_le": date.today().isoformat(),
            "categories": CATEGORIES,
            "plafond_legal_m": PLAFOND_LEGAL_M,
            "regle_par_defaut": "Première largeur connue de l'arrêté qui ne dépasse pas 20 m de part et d'autre ; "
                                "les autres largeurs sont dans `variantes`. Une largeur inconnue vaut null.",
            "sources": "Fiches de lecture des arrêtés préfectoraux (équipe InfraBox, 9 décembre 2026) ; "
                       "arrêté interministériel du 6 février 2024 modifié (13 avril 2026) pour la liste des "
                       "départements soumis.",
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
    print(f"Écrit : {os.path.abspath(sortie)}")


if __name__ == "__main__":
    main()
