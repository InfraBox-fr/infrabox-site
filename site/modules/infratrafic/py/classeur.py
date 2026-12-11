"""
classeur.py — classeur Excel (.xlsx) du module InfraTrafic du site.

Écrit avec openpyxl (déjà dans requirements.txt de l'application d'origine),
installé dans Pyodide par micropip à partir des roues servies avec le module.
Six feuilles : Synthèse, Par heure (avec un graphique Excel de la file),
Détail 5 min, Meilleurs horaires, Trafic utilisé, Méthode. Les nombres sont de
vrais nombres, les en-têtes sont figés, les largeurs réglées.
"""

import io

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from infratrafic_web import scenario as sc

GRAS = Font(bold=True)
TITRE = Font(bold=True, size=14, color="1E3A5F")
ENTETE = PatternFill("solid", fgColor="F1F5F9")
STATUTS = {"recommande": "Recommandé (gêne faible)", "limite": "À la limite (gêne sensible)",
           "deconseille": "Déconseillé (gêne forte)"}
COULEURS = {"recommande": "DCFCE7", "limite": "FFEDD5", "deconseille": "FEE2E2"}


def _entetes(ws, ligne: int, valeurs: list, largeurs: list | None = None) -> None:
    for j, v in enumerate(valeurs, start=1):
        c = ws.cell(row=ligne, column=j, value=v)
        c.font, c.fill = GRAS, ENTETE
        c.alignment = Alignment(wrap_text=True, vertical="top")
    if largeurs:
        for j, l in enumerate(largeurs, start=1):
            ws.column_dimensions[get_column_letter(j)].width = l
    ws.freeze_panes = ws.cell(row=ligne + 1, column=2)


def _cle_valeur(ws, ligne: int, lignes) -> int:
    for cle, valeur in lignes:
        ws.cell(row=ligne, column=1, value=cle).font = GRAS
        ws.cell(row=ligne, column=2, value=valeur).alignment = Alignment(wrap_text=True, vertical="top")
        ligne += 1
    return ligne


DEBUTS_DE_FORMULE = ("=", "+", "-", "@")


def texte_sans_formule(v):
    """Un texte qui commence par = + - @ serait lu comme une formule par un tableur (adresse, référence, nom
    de station venus de l'usager ou d'une source) : il est précédé d'une apostrophe et reste du texte."""
    return "'" + v if isinstance(v, str) and v.startswith(DEBUTS_DE_FORMULE) else v


def neutraliser_formules(wb) -> None:
    """Aucune formule dans le classeur : toutes les cellules de texte passent par texte_sans_formule."""
    for ws in wb.worksheets:
        for rangee in ws.iter_rows():
            for cellule in rangee:
                if isinstance(cellule.value, str):
                    nouveau = texte_sans_formule(cellule.value)
                    if nouveau is not cellule.value:
                        cellule.value = nouveau
                        cellule.data_type = "s"


def produire(dernier: dict) -> bytes:
    donnees, r, c, etat = dernier["donnees"], dernier["resultats"], dernier["complements"], dernier["etat"]
    donnees = sc.completer(donnees)
    m, f, t = donnees["mesure"], r["fenetre"], c["trafic"]
    wb = Workbook()

    # Synthèse
    ws = wb.active
    ws.title = "Synthèse"
    ws["A1"] = "InfraTrafic — gêne à la circulation due aux travaux"
    ws["A1"].font = TITRE
    ws.column_dimensions["A"].width = 34
    ws.column_dimensions["B"].width = 90
    lignes = [
        ("Lieu", etat["lieu"].get("adresse") or ""),
        ("Latitude (WGS 84)", etat["lieu"]["lat"]),
        ("Longitude (WGS 84)", etat["lieu"]["lon"]),
        ("À joindre à l'arrêté", etat.get("reference") or ""),
        ("Travaux", sc.libelle_mesure(m)),
        ("Horaires", f"{m['heure_debut']} – {m['heure_fin']}"),
        ("Trafic retenu (véh/j, sens calculés)", t["tmja_retenu"]),
        ("Fiabilité du trafic", t["badge_libelle"]),
        ("Verdict", c["verdict"]["phrase"]),
        ("Motifs", " ; ".join(c["verdict"]["motifs"]) or "tous les critères tenus"),
        # Les trois chiffres de l'écran et du PDF (site_infratrafic.trois_chiffres).
        ("File la plus longue (m)", c["chiffres"]["file_m"]),
        ("File la plus longue (voitures de 7,5 m)", c["chiffres"]["voitures"]),
        ("Heure de la file la plus longue", c["chiffres"]["heure_file"]),
        ("Attente la plus longue (min)", round(c["chiffres"]["attente_min"], 1)),
        ("Temps perdu, tous usagers (véh·h)", round(c["chiffres"]["perdu_vh"], 1)),
        ("Plages recommandées", ", ".join(p["libelle"] for p in f.get("plages", [])) or "aucune"),
        ("Calculé le", r["calcule_le"]),
    ]
    ligne = _cle_valeur(ws, 3, lignes) + 1
    ws.cell(row=ligne, column=1, value="Ce que ce calcul ne dit pas").font = GRAS
    for x in c["limites"]:
        ligne += 1
        ws.cell(row=ligne, column=2, value=x).alignment = Alignment(wrap_text=True)
    ws.cell(row=ligne + 2, column=1, value="Aide à la décision. La décision et la signalisation relèvent de "
            "l'autorité de police de la circulation et du gestionnaire de la voie.").font = Font(italic=True)

    # Par heure
    ws = wb.create_sheet("Par heure")
    entetes = ["Heure"]
    for s in c["par_heure"]:
        entetes += [f"{s['libelle']} : véhicules", f"{s['libelle']} : file max (m)",
                    f"{s['libelle']} : attente max (min)", f"{s['libelle']} : temps perdu (véh·h)"]
    entetes.append("Travaux en place")
    _entetes(ws, 1, entetes, [14] + [16] * (4 * len(c["par_heure"])) + [12])
    for h in range(24):
        ligne = [f"{h:02d} h – {h + 1:02d} h"]
        for s in c["par_heure"]:
            x = s["heures"][h]
            ligne += [x["vehicules"], round(x["file_max_m"]), round(x["attente_max_min"], 1),
                      round(x["temps_perdu_vh"], 2)]
        ligne.append("oui" if any(s["heures"][h]["actif"] for s in c["par_heure"]) else "")
        ws.append(ligne)
    graphe = BarChart()
    graphe.title = "Longueur de file, la plus longue de chaque heure (m)"
    graphe.y_axis.title = "m"
    graphe.x_axis.title = "heure"
    for k in range(len(c["par_heure"])):
        col = 3 + 4 * k
        graphe.add_data(Reference(ws, min_col=col, min_row=1, max_row=25), titles_from_data=True)
    graphe.set_categories(Reference(ws, min_col=1, min_row=2, max_row=25))
    graphe.height, graphe.width = 9, 22
    ws.add_chart(graphe, f"{get_column_letter(len(entetes) + 2)}2")

    # Détail 5 min
    ws = wb.create_sheet("Détail 5 min")
    series = r["series"]
    entetes = ["Heure"]
    for s in series["sens"]:
        entetes += [f"{s['libelle']} : demande (UVP/h)", "capacité (UVP/h)", "file (m)", "retard (min)",
                    "travaux en place"]
    _entetes(ws, 1, entetes, [9] + [15] * (5 * len(series["sens"])))
    for k, heure in enumerate(series["heures"]):
        ligne = [heure]
        for s in series["sens"]:
            ligne += [s["demande"][k], s["capacite"][k], s["file_m"][k], s["retard_min"][k],
                      "oui" if s["actif"][k] else ""]
        ws.append(ligne)

    # Meilleurs horaires
    ws = wb.create_sheet("Meilleurs horaires")
    _entetes(ws, 1, ["Heure de début", "Plage", "Statut", "File max (m)", "Retard max (min)",
                     "Attente au feu max (s)", "Saturation max (%)", "Motifs"],
             [14, 16, 26, 12, 14, 18, 16, 80])
    for cr in f.get("creneaux", []):
        ws.append([cr["libelle"].split(" – ")[0], cr["libelle"], STATUTS[cr["statut"]], cr["file_max_m"],
                   cr["retard_max_min"], cr["attente_max_s"], round(cr["saturation_max"] * 100, 1),
                   " ; ".join(cr["motifs"])])
        ws.cell(row=ws.max_row, column=3).fill = PatternFill("solid", fgColor=COULEURS[cr["statut"]])
    if not f.get("creneaux"):
        ws.append(["", "", f.get("sans_objet", "")])

    # Trafic utilisé
    ws = wb.create_sheet("Trafic utilisé")
    sens = sc.indices_sens(donnees)
    entetes = ["Heure"]
    for i in sens:
        entetes += [f"{sc.libelle_sens(donnees, i)} : véh/h", "part de PL"]
    tr = donnees["trafic"]
    # Déviation : le trafic propre de la route de déviation, à côté (absent de la note PDF allégée).
    dev = tr.get("deviation") if donnees["mesure"]["type"] == "deviation" else None
    if dev:
        for i in sens:
            entetes += [f"Déviation, {sc.libelle_sens(donnees, i).lower()} : véh/h", "part de PL"]
    _entetes(ws, 1, entetes, [10] + [18] * (len(entetes) - 1))
    for h in range(24):
        ligne = [f"{h:02d} h"]
        for i in sens:
            pl = tr["sens"][i]["pl"][h]
            ligne += [tr["sens"][i]["debits"][h], pl if pl is not None else tr["taux_pl"]]
        if dev:
            for i in sens:
                pl = dev["sens"][i]["pl"][h]
                ligne += [dev["sens"][i]["debits"][h], pl if pl is not None else tr["taux_pl"]]
        ws.append(ligne)
    ligne = _cle_valeur(ws, 28, r["parametres"]["source"]
                        + ([("Mention", t["mention"])] if t.get("mention") else [])
                        + [("Fiabilité", t["badge_libelle"])])
    _cle_valeur(ws, ligne + 1, r["parametres"]["trafic"])

    # Méthode
    ws = wb.create_sheet("Méthode")
    ws.column_dimensions["A"].width = 30
    ws.column_dimensions["B"].width = 110
    ws["A1"] = "Hypothèses"
    ws["A1"].font = GRAS
    ligne = 2
    for h in r["hypotheses"]:
        ws.cell(row=ligne, column=2, value=h).alignment = Alignment(wrap_text=True, vertical="top")
        ligne += 1
    ws.cell(row=ligne + 1, column=1, value="Avertissements").font = GRAS
    ligne += 2
    for a in r["avertissements"]:
        ws.cell(row=ligne, column=2, value=a).alignment = Alignment(wrap_text=True, vertical="top")
        ligne += 1
    ws.cell(row=ligne + 1, column=1, value="Voie").font = GRAS
    ligne = _cle_valeur(ws, ligne + 2, r["parametres"]["voie"])
    ws.cell(row=ligne + 1, column=1, value="Travaux").font = GRAS
    ligne = _cle_valeur(ws, ligne + 2, r["parametres"]["mesure"])
    from site_infratrafic import LEXIQUE
    ws.cell(row=ligne + 1, column=1, value="Lexique").font = GRAS
    _cle_valeur(ws, ligne + 2, LEXIQUE)

    tampon = io.BytesIO()
    neutraliser_formules(wb)
    wb.save(tampon)
    return tampon.getvalue()
