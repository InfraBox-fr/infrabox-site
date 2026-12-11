"""
note_pdf.py — note de calcul à joindre à l'arrêté (cahier des charges § 3.6).

Plan imposé par le cahier des charges :
  1. objet et localisation ;
  2. description du chantier et de la mesure ;
  3. hypothèses : voie, mesure, trafic et source des données ;
  4. méthode : résumé et références ;
  5. résultats et graphiques ;
  6. fenêtre horaire recommandée ;
  7. limites et avertissements ;
  8. annexe : tableau détaillé (au quart d'heure ; le pas de 5 minutes est
     dans l'export CSV).

La note est produite à partir des résultats enregistrés : elle dit exactement
ce que l'écran a montré. Police Vera (fournie avec ReportLab) : le rendu est
le même sur un poste Windows et sur un serveur.
"""

import io
import os
from xml.sax.saxutils import escape

import reportlab
from reportlab.graphics.charts.legends import Legend
from reportlab.graphics.charts.lineplots import LinePlot
from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as canvas_mod
from reportlab.platypus import (BaseDocTemplate, CondPageBreak, Frame, KeepTogether, PageBreak,
                                PageTemplate, Paragraph, Spacer, Table, TableStyle)

from infratrafic_web import config
from infratrafic_web import scenario as sc

BLEU_NUIT = colors.HexColor("#1e3a5f")
GRIS = colors.HexColor("#64748b")
GRIS_CLAIR = colors.HexColor("#e2e8f0")
FOND = colors.HexColor("#f8fafc")
COULEURS_STATUT = {
    "recommande": colors.HexColor("#198754"),
    "limite": colors.HexColor("#fd7e14"),
    "deconseille": colors.HexColor("#dc3545"),
}
LIBELLES_STATUT = {"recommande": "Recommandé", "limite": "À la limite",
                   "deconseille": "Déconseillé"}
COULEURS_SENS = [colors.HexColor("#2563eb"), colors.HexColor("#ea7500")]
# Capacité : même teinte que le sens, plus foncée, en pointillés.
COULEURS_CAPACITE = [colors.HexColor("#1e3a8a"), colors.HexColor("#9a3412")]

LARGEUR_PAGE, HAUTEUR_PAGE = A4
MARGE = 18 * mm
LARGEUR_UTILE = LARGEUR_PAGE - 2 * MARGE

# ── Polices ───────────────────────────────────────────────────────────

_POLICES = False


def _enregistrer_polices() -> None:
    global _POLICES
    if _POLICES:
        return
    dossier = os.path.join(os.path.dirname(reportlab.__file__), "fonts")
    for nom, fichier in (("Vera", "Vera.ttf"), ("Vera-Bold", "VeraBd.ttf"),
                         ("Vera-Italic", "VeraIt.ttf"), ("Vera-BoldItalic", "VeraBI.ttf")):
        pdfmetrics.registerFont(TTFont(nom, os.path.join(dossier, fichier)))
    pdfmetrics.registerFontFamily("Vera", normal="Vera", bold="Vera-Bold",
                                  italic="Vera-Italic", boldItalic="Vera-BoldItalic")
    _POLICES = True


def _txt(texte) -> str:
    """Texte sûr pour un Paragraph : échappé, sans glyphe absent de la police."""
    s = "" if texte is None else str(texte)
    s = s.replace(" ", "\xa0").replace("→", "->")
    return escape(s)


def _nombre(x, decimales: int = 0) -> str:
    if x is None:
        return "—"
    return f"{x:,.{decimales}f}".replace(",", "\xa0").replace(".", ",")


def _duree(minutes) -> str:
    minutes = int(minutes or 0)
    h, m = divmod(minutes, 60)
    if not h:
        return f"{m} min"
    return f"{h} h {m:02d}" if m else f"{h} h"


# ── Styles ────────────────────────────────────────────────────────────

def _styles() -> dict:
    base = dict(fontName="Vera", fontSize=8.8, leading=12.2, textColor=colors.HexColor("#1f2937"))
    return {
        "titre": ParagraphStyle("titre", **{**base, "fontName": "Vera-Bold", "fontSize": 17,
                                            "leading": 21, "textColor": BLEU_NUIT}),
        "sous_titre": ParagraphStyle("sous_titre", **{**base, "fontSize": 10.5, "leading": 14,
                                                      "textColor": GRIS, "spaceAfter": 8}),
        "h1": ParagraphStyle("h1", **{**base, "fontName": "Vera-Bold", "fontSize": 11.5,
                                      "leading": 15, "textColor": BLEU_NUIT, "spaceBefore": 10,
                                      "spaceAfter": 5}),
        "h2": ParagraphStyle("h2", **{**base, "fontName": "Vera-Bold", "fontSize": 9.5,
                                      "leading": 13, "spaceBefore": 6, "spaceAfter": 3}),
        "corps": ParagraphStyle("corps", **{**base, "spaceAfter": 4}),
        "puce": ParagraphStyle("puce", **{**base, "leftIndent": 10, "bulletIndent": 2,
                                          "spaceAfter": 2.5}),
        "cellule": ParagraphStyle("cellule", **{**base, "fontSize": 8, "leading": 10.4}),
        "cellule_gras": ParagraphStyle("cellule_gras", **{**base, "fontName": "Vera-Bold",
                                                          "fontSize": 8, "leading": 10.4}),
        "petit": ParagraphStyle("petit", **{**base, "fontSize": 7.2, "leading": 9.4,
                                            "textColor": GRIS}),
        "annexe": ParagraphStyle("annexe", **{**base, "fontSize": 6.6, "leading": 8}),
    }


# ── Pagination « page x / y » ─────────────────────────────────────────

class _CanevasNumerote(canvas_mod.Canvas):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._pages = []

    def showPage(self):
        self._pages.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._pages)
        for etat in self._pages:
            self.__dict__.update(etat)
            self.setFont("Vera", 7)
            self.setFillColor(GRIS)
            self.drawRightString(LARGEUR_PAGE - MARGE, 10 * mm, f"Page {self._pageNumber} / {total}")
            super().showPage()
        super().save()


def _decor(entete_gauche: str, date: str):
    def dessiner(canvas, doc):
        canvas.saveState()
        canvas.setFont("Vera-Bold", 7.5)
        canvas.setFillColor(BLEU_NUIT)
        canvas.drawString(MARGE, HAUTEUR_PAGE - 11 * mm, entete_gauche.replace(" ", "\xa0"))
        canvas.setFont("Vera", 7.5)
        canvas.setFillColor(GRIS)
        canvas.drawRightString(LARGEUR_PAGE - MARGE, HAUTEUR_PAGE - 11 * mm,
                               f"{config.NOM_APPLICATION} — note de calcul")
        canvas.setStrokeColor(GRIS_CLAIR)
        canvas.setLineWidth(0.6)
        canvas.line(MARGE, HAUTEUR_PAGE - 13 * mm, LARGEUR_PAGE - MARGE, HAUTEUR_PAGE - 13 * mm)
        canvas.line(MARGE, 14 * mm, LARGEUR_PAGE - MARGE, 14 * mm)
        canvas.setFont("Vera", 7)
        canvas.drawString(MARGE, 10 * mm, "Estimation de tendances : ne se substitue pas à une "
                                          f"étude de trafic. Calcul du {date}.")
        canvas.restoreState()
    return dessiner


# ── Tableaux ──────────────────────────────────────────────────────────

def _tableau_cle_valeur(lignes, st, largeur_cle=58 * mm) -> Table:
    donnees = [[Paragraph(_txt(c), st["cellule_gras"]), Paragraph(_txt(v), st["cellule"])]
               for c, v in lignes]
    t = Table(donnees, colWidths=[largeur_cle, LARGEUR_UTILE - largeur_cle])
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, GRIS_CLAIR),
        ("BACKGROUND", (0, 0), (0, -1), FOND),
        ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
    ]))
    return t


def _tableau(entetes, lignes, largeurs, st, style_cellule="cellule", alignements=None) -> Table:
    donnees = [[Paragraph(f"<b>{_txt(e)}</b>", st[style_cellule]) for e in entetes]]
    donnees += [[Paragraph(_txt(v), st[style_cellule]) for v in ligne] for ligne in lignes]
    t = Table(donnees, colWidths=largeurs, repeatRows=1)
    style = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (-1, 0), FOND),
        ("LINEBELOW", (0, 0), (-1, 0), 0.8, BLEU_NUIT),
        ("LINEBELOW", (0, 1), (-1, -1), 0.3, GRIS_CLAIR),
        ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ("TOPPADDING", (0, 0), (-1, -1), 1.6), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.6),
    ]
    t.setStyle(TableStyle(style))
    return t


# ── Graphiques ────────────────────────────────────────────────────────

def _bandes_actives(dessin, plot, actif: list[int], pas_min: int) -> None:
    """Grise la période où la mesure est en place."""
    debut = None
    for k, a in enumerate(actif + [0]):
        if a and debut is None:
            debut = k
        elif not a and debut is not None:
            x0 = plot.x + plot.width * (debut * pas_min / 60) / 24
            x1 = plot.x + plot.width * (k * pas_min / 60) / 24
            dessin.add(Rect(x0, plot.y, x1 - x0, plot.height, fillColor=colors.HexColor("#fef3c7"),
                            strokeColor=None))
            debut = None


def _graphique(series: list[list[float]], libelles: list[str], actif: list[int],
               pas_min: int, titre_y: str, couleurs=None, pointilles=None) -> Drawing:
    largeur, hauteur = LARGEUR_UTILE, 62 * mm
    dessin = Drawing(largeur, hauteur)
    plot = LinePlot()
    plot.x, plot.y = 14 * mm, 12 * mm
    plot.width, plot.height = largeur - 18 * mm, hauteur - 22 * mm
    plot.data = [[(k * pas_min / 60, v) for k, v in enumerate(s)] for s in series]
    _bandes_actives(dessin, plot, actif, pas_min)
    plot.xValueAxis.valueMin, plot.xValueAxis.valueMax = 0, 24
    plot.xValueAxis.valueSteps = list(range(0, 25, 2))
    plot.xValueAxis.labelTextFormat = lambda v: f"{int(v)} h"
    plot.xValueAxis.labels.fontName = plot.yValueAxis.labels.fontName = "Vera"
    plot.xValueAxis.labels.fontSize = plot.yValueAxis.labels.fontSize = 6.5
    maximum = max((max(s) for s in series if s), default=0)
    plot.yValueAxis.valueMin = 0
    plot.yValueAxis.valueMax = max(10, maximum * 1.12)
    plot.yValueAxis.labelTextFormat = lambda v: _nombre(v)
    plot.yValueAxis.visibleGrid = True
    plot.yValueAxis.gridStrokeColor = GRIS_CLAIR
    plot.yValueAxis.gridStrokeWidth = 0.3
    couleurs = couleurs or COULEURS_SENS
    for k in range(len(series)):
        plot.lines[k].strokeColor = couleurs[k % len(couleurs)]
        plot.lines[k].strokeWidth = 1.3
        if pointilles and pointilles[k]:
            plot.lines[k].strokeDashArray = [3, 2]
    dessin.add(plot)
    dessin.add(String(2, hauteur - 7, titre_y, fontName="Vera", fontSize=7, fillColor=GRIS))
    legende = Legend()
    legende.x, legende.y = plot.x + 4, hauteur - 4
    legende.alignment = "right"
    legende.columnMaximum = 1
    legende.fontName, legende.fontSize = "Vera", 7
    legende.dx, legende.dy, legende.deltax = 8, 6, 70
    legende.colorNamePairs = [(couleurs[k % len(couleurs)], libelles[k]) for k in range(len(series))]
    dessin.add(legende)
    return dessin


def _frise(creneaux: list[dict], pas_min: int) -> Drawing:
    """Une case par heure de début possible, verte, orange ou rouge."""
    largeur, hauteur = LARGEUR_UTILE, 24 * mm
    dessin = Drawing(largeur, hauteur)
    x0, y0, h = 2 * mm, 9 * mm, 9 * mm
    utile = largeur - 4 * mm
    w = utile * pas_min / (24 * 60)
    for c in creneaux:
        x = x0 + utile * c["debut"] / (24 * 60)
        dessin.add(Rect(x, y0, w, h, fillColor=COULEURS_STATUT[c["statut"]],
                        strokeColor=colors.white, strokeWidth=0.6))
    for heure in range(0, 25, 2):
        x = x0 + utile * heure / 24
        dessin.add(Line(x, y0 - 1.5, x, y0, strokeColor=GRIS, strokeWidth=0.5))
        dessin.add(String(x, y0 - 7, f"{heure} h", fontName="Vera", fontSize=6.5,
                          fillColor=GRIS, textAnchor="middle"))
    x = x0
    for statut in ("recommande", "limite", "deconseille"):
        dessin.add(Rect(x, hauteur - 4.5 * mm, 3 * mm, 3 * mm, fillColor=COULEURS_STATUT[statut],
                        strokeColor=None))
        dessin.add(String(x + 4 * mm, hauteur - 4 * mm, LIBELLES_STATUT[statut],
                          fontName="Vera", fontSize=7, fillColor=colors.HexColor("#1f2937")))
        x += 32 * mm
    return dessin


def _groupes_fenetre(creneaux: list[dict]) -> list[tuple[str, str, str]]:
    """Heures de début consécutives de même statut, avec le motif le plus marquant."""
    groupes, courant = [], None
    for c in creneaux:
        if courant and c["statut"] == courant["statut"]:
            courant["dernier"] = c
            if c["file_max_m"] > courant["pire"]["file_max_m"]:
                courant["pire"] = c
        else:
            courant = {"statut": c["statut"], "premier": c, "dernier": c, "pire": c}
            groupes.append(courant)
    lignes = []
    for gr in groupes:
        debut = gr["premier"]["libelle"].split(" – ")[0]
        fin = gr["dernier"]["libelle"].split(" – ")[0]
        heures = debut if debut == fin else f"{debut} à {fin}"
        motif = gr["pire"]["motifs"][0] if gr["pire"]["motifs"] else "tous les critères tenus"
        lignes.append((heures, LIBELLES_STATUT[gr["statut"]], motif))
    return lignes


# ── Contenu ───────────────────────────────────────────────────────────

def _indicateurs_sens(r: dict) -> list[tuple[str, list[str]]]:
    lignes = [
        ("File maximale", lambda i: f"{_nombre(i['file_max_m'])} m"
                                    + (f" à {i['heure_file_max']}" if i.get("heure_file_max") else "")),
        ("Retard maximal par usager", lambda i: f"{_nombre(i['retard_max_min'], 1)} min"),
        ("Retard moyen des usagers concernés", lambda i: f"{_nombre(i['retard_moyen_min'], 1)} min"),
        ("Durée avec file résiduelle", lambda i: _duree(i["duree_congestion_min"])
                                                 + (f" (dès {i['debut_congestion']})"
                                                    if i.get("debut_congestion") else "")),
        ("Résorption après la levée", lambda i: i.get("resorption") or "aucune file à la levée"),
        ("Gêne totale", lambda i: f"{_nombre(i['gene_vh'], 1)} véh·h"),
        ("Véhicules concernés", lambda i: _nombre(i["vehicules_concernes"])),
        ("Saturation maximale pendant la mesure", lambda i: f"{_nombre(i['saturation_max'] * 100)} %"),
        ("Capacité pendant la mesure", lambda i: f"{_nombre(i['capacite_min'])} UVP/h"),
    ]
    if r["mesure"] == "alternat":
        lignes += [("Attente maximale au rouge", lambda i: f"{_nombre(i['attente_rouge_max_s'])} s"),
                   ("Cycle des feux", lambda i: f"{_nombre(i['cycle_min_s'])} à "
                                                f"{_nombre(i['cycle_max_s'])} s")]
    if r["mesure"] == "deviation":
        lignes += [("Véhicules déviés", lambda i: _nombre(i["vehicules_devies"])),
                   ("Kilomètres parcourus en plus", lambda i: f"{_nombre(i['km_en_plus'])} véh·km")]
    if r.get("mode_calcul") == "serie":
        for k in (0, 1):
            lignes.append((f"File derrière le chantier {k + 1}",
                           lambda i, k=k: f"{_nombre(i['chantiers'][k]['file_max_m'])} m"
                           + (f" à {i['chantiers'][k]['heure_file_max']}"
                              if i["chantiers"][k].get("heure_file_max") else "")))
        lignes += [("Ordre de passage", lambda i: i["ordre"]),
                   ("Fusion des deux files", lambda i: (f"dès {i['fusion']}, pendant "
                                                        f"{_duree(i['duree_fusion_min'])}")
                    if i.get("fusion") else "non, les files restent séparées")]
    if r.get("mode_calcul") == "phases":
        for k, phase in enumerate(r["global"].get("phases", [])):
            lignes.append((f"File maximale pendant « {phase['nom']} »",
                           lambda i, k=k: f"{_nombre(i['phases'][k]['file_max_m'])} m"))
    sortie = []
    for libelle, f in lignes:
        valeurs = []
        for s in r["sens"]:
            try:
                valeurs.append(f(s["indicateurs"]))
            except (KeyError, TypeError):
                valeurs.append("—")
        sortie.append((libelle, valeurs))
    return sortie


def _horaires(m: dict) -> tuple[str, str]:
    """Début et fin de toute la mesure (série, phases : premier début, dernière fin)."""
    if sc.mode_calcul(m) == "simple":
        return m["heure_debut"], m["heure_fin"]
    debut, duree = sc.plage_mesure(m)
    return sc.texte_minutes(debut), sc.texte_minutes(debut + duree)


def _synthese(r: dict, donnees: dict, st: dict) -> Table:
    m = donnees["mesure"]
    f = r["fenetre"]
    prevu = f["prevu"]
    debut, fin = _horaires(m)
    lignes = [[Paragraph(f"<b>{_txt(sc.libelle_mesure(m))}</b>, de {_txt(debut)} à "
                         f"{_txt(fin)}", st["cellule"])]]
    for s in r["sens"]:
        i = s["indicateurs"]
        texte = (f"<b>{_txt(s['libelle'])}</b> : file maximale {_nombre(i['file_max_m'])} m"
                 + (f" à {i['heure_file_max']}" if i.get("heure_file_max") else "")
                 + f", retard maximal {_nombre(i['retard_max_min'], 1)} min, gêne "
                   f"{_nombre(i['gene_vh'], 1)} véh·h"
                 + (f" ; les files des deux chantiers fusionnent à {i['fusion']}"
                    if i.get("fusion") else "") + ".")
        lignes.append([Paragraph(texte, st["cellule"])])
    couleur = COULEURS_STATUT[prevu["statut"]].hexval().replace("0x", "#")
    texte = (f"Horaire demandé : <font color='{couleur}'><b>{LIBELLES_STATUT[prevu['statut']]}"
             f"</b></font>")
    if prevu["motifs"]:
        texte += " — " + _txt(" ; ".join(prevu["motifs"]))
    lignes.append([Paragraph(texte, st["cellule"])])
    if f.get("sans_objet"):
        lignes.append([Paragraph("Fenêtre horaire : <b>sans objet</b>, les phases fixent leurs "
                                 "horaires.", st["cellule"])])
    else:
        plages = ", ".join(p["libelle"] for p in f["plages"]) or "aucune plage ne tient tous les critères"
        lignes.append([Paragraph(f"Plages recommandées pour une intervention de {_duree(f['duree_min'])} : "
                                 f"<b>{_txt(plages)}</b>", st["cellule"])])
    t = Table(lignes, colWidths=[LARGEUR_UTILE])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#eef4fb")),
        ("BOX", (0, 0), (-1, -1), 0.8, BLEU_NUIT),
        ("LEFTPADDING", (0, 0), (-1, -1), 7), ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    return t


def _trafic_horaire(donnees: dict, st: dict, bloc: str = "axe") -> list:
    t = donnees["trafic"]
    sens = t["sens"] if bloc == "axe" else t["deviation"]["sens"]
    elements = []
    for debut in (0, 12):
        heures = list(range(debut, debut + 12))
        entetes = [""] + [f"{h} h" for h in heures]
        lignes = []
        for i in sc.indices_sens(donnees):
            nom = sc.libelle_sens(donnees, i)
            debits = sens[i]["debits"]
            pl = [p if p is not None else t["taux_pl"] for p in sens[i].get("pl", [None] * 24)]
            facteurs = [sc.facteur_uvp(pl[h], t["coeff_uvp_pl"]) for h in range(24)]
            lignes.append([f"{nom}, véh/h"] + [_nombre(debits[h]) for h in heures])
            lignes.append(["dont PL"] + [f"{_nombre(pl[h] * 100)} %" for h in heures])
            lignes.append(["soit UVP/h"] + [_nombre((debits[h] or 0) * facteurs[h]) for h in heures])
        largeur_libelle = 30 * mm
        largeurs = [largeur_libelle] + [(LARGEUR_UTILE - largeur_libelle) / 12] * 12
        elements.append(_tableau(entetes, lignes, largeurs, st, "annexe"))
        elements.append(Spacer(1, 3))
    return elements


def _annexe(r: dict, st: dict) -> list:
    series = r["series"]
    pas = series["pas_min"]
    groupe = max(1, 15 // pas)
    entetes = ["Heure"]
    for s in series["sens"]:
        court = s["libelle"][:18]
        entetes += [f"{court} : mesure", "demande UVP/h", "capacité UVP/h", "file max (m)",
                    "retard max (min)"]
    lignes = []
    for k in range(0, len(series["heures"]), groupe):
        ligne = [series["heures"][k]]
        for s in series["sens"]:
            tranche = slice(k, k + groupe)
            ligne += ["oui" if any(s["actif"][tranche]) else "",
                      _nombre(s["demande"][k]), _nombre(s["capacite"][k]),
                      _nombre(max(s["file_m"][tranche])),
                      _nombre(max(s["retard_min"][tranche]), 1)]
        lignes.append(ligne)
    n = len(series["sens"])
    largeur_heure = 13 * mm
    reste = (LARGEUR_UTILE - largeur_heure) / (5 * n)
    return [_tableau(entetes, lignes, [largeur_heure] + [reste] * (5 * n), st, "annexe")]


def produire(organisation: dict, projet: dict, s: dict, auteur: dict) -> bytes:
    _enregistrer_polices()
    st = _styles()
    r, donnees = s["resultats"], sc.completer(s["donnees"])
    tampon = io.BytesIO()
    jour = r["calcule_le"][:10].split("-")
    date = f"{jour[2]}/{jour[1]}/{jour[0]} à {r['calcule_le'][11:16]}"
    doc = BaseDocTemplate(tampon, pagesize=A4, leftMargin=MARGE, rightMargin=MARGE,
                          topMargin=18 * mm, bottomMargin=18 * mm,
                          title=f"Note de calcul — {projet['nom']}",
                          author=organisation["nom"], subject=s["nom"],
                          creator=f"{config.NOM_APPLICATION} {config.VERSION}")
    cadre = Frame(MARGE, 18 * mm, LARGEUR_UTILE, HAUTEUR_PAGE - 36 * mm, id="cadre",
                  leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc.addPageTemplates([PageTemplate(id="page", frames=[cadre],
                                       onPage=_decor(organisation["nom"], date))])
    e: list = []

    # En-tête
    e.append(Paragraph("Note de calcul", st["titre"]))
    e.append(Paragraph("Estimation de la gêne à la circulation due au chantier", st["sous_titre"]))
    lieu = " — ".join(x for x in (projet.get("commune"), projet.get("voie"),
                                   projet.get("localisation")) if x) or "non précisé"
    identite = [("Projet", projet["nom"]), ("Scénario", s["nom"]), ("Lieu", lieu)]
    if projet.get("demandeur"):
        identite.append(("Demandeur", projet["demandeur"]))
    if projet.get("reference_arrete"):
        identite.append(("Référence de l'arrêté", projet["reference_arrete"]))
    identite += [("Établie par", f"{auteur.get('prenom', '')} {auteur.get('nom', '')}".strip()
                  or auteur.get("identifiant", "")),
                 ("Organisation", organisation["nom"]),
                 ("Calcul", f"{date}, {config.NOM_APPLICATION} {r.get('version', config.VERSION)}")]
    e.append(_tableau_cle_valeur(identite, st, 40 * mm))
    e.append(Spacer(1, 8))
    e.append(Paragraph("Synthèse", st["h1"]))
    e.append(_synthese(r, donnees, st))

    # 1. Objet et localisation
    e.append(Paragraph("1. Objet et localisation", st["h1"]))
    e.append(Paragraph(
        "La présente note estime l'effet sur la circulation de la mesure d'exploitation décrite "
        "ci-dessous, pour une journée type du trafic retenu. Elle accompagne la demande d'arrêté "
        "temporaire de circulation et en justifie les horaires.", st["corps"]))
    loc = [("Lieu", lieu)]
    if projet.get("latitude") is not None and projet.get("longitude") is not None:
        loc.append(("Coordonnées", f"{_nombre(projet['latitude'], 5)} ; "
                                   f"{_nombre(projet['longitude'], 5)} (WGS 84)"))
    if projet.get("description"):
        loc.append(("Description du chantier", projet["description"]))
    e.append(_tableau_cle_valeur(loc, st))

    # 2. Mesure
    e.append(Paragraph("2. Description du chantier et de la mesure", st["h1"]))
    e.append(Paragraph("Voie", st["h2"]))
    e.append(_tableau_cle_valeur(r["parametres"]["voie"], st))
    e.append(Paragraph("Mesure d'exploitation", st["h2"]))
    e.append(_tableau_cle_valeur(r["parametres"]["mesure"], st))

    # 3. Hypothèses de trafic
    e.append(CondPageBreak(60 * mm))
    e.append(Paragraph("3. Hypothèses : trafic et source des données", st["h1"]))
    e.append(_tableau_cle_valeur(r["parametres"]["trafic"], st))
    e.append(Paragraph("Source des données de trafic", st["h2"]))
    e.append(_tableau_cle_valeur(r["parametres"]["source"], st))
    e.append(Paragraph("Débits horaires retenus et conversion en UVP", st["h2"]))
    e += _trafic_horaire(donnees, st)
    if donnees["mesure"]["type"] == "deviation":
        e.append(Paragraph("Trafic propre de l'itinéraire de déviation", st["h2"]))
        if r["parametres"].get("source_deviation"):
            e.append(_tableau_cle_valeur(r["parametres"]["source_deviation"], st))
            e.append(Spacer(1, 3))
        e += _trafic_horaire(donnees, st, "deviation")

    # 4. Méthode
    e.append(CondPageBreak(50 * mm))
    e.append(Paragraph("4. Méthode : résumé et références", st["h1"]))
    for h in r["hypotheses"]:
        e.append(Paragraph(_txt(h), st["puce"], bulletText="•"))

    # 5. Résultats
    e.append(PageBreak())
    e.append(Paragraph("5. Résultats", st["h1"]))
    lignes = _indicateurs_sens(r)
    entetes = ["Indicateur"] + [x["libelle"] for x in r["sens"]]
    largeur_libelle = 70 * mm
    largeurs = [largeur_libelle] + [(LARGEUR_UTILE - largeur_libelle) / len(r["sens"])] * len(r["sens"])
    e.append(_tableau(entetes, [[l] + v for l, v in lignes], largeurs, st))
    globaux = _globaux(r)
    if globaux:
        e.append(Spacer(1, 5))
        e.append(_tableau_cle_valeur(globaux, st, 70 * mm))
    series = r["series"]
    actif = [max(col) for col in zip(*(x["actif"] for x in series["sens"]))]
    libelles = [x["libelle"] for x in series["sens"]]
    e.append(Paragraph("Longueur de file au fil de la journée", st["h2"]))
    e.append(_graphique([x["file_m"] for x in series["sens"]], libelles, actif,
                        series["pas_min"], "file (m)"))
    e.append(Paragraph("La bande jaune marque la période où la mesure est en place.", st["petit"]))
    e.append(KeepTogether([
        Paragraph("Demande et capacité", st["h2"]),
        _graphique([v for x in series["sens"] for v in (x["demande"], x["capacite"])],
                   [f"{nom} : {quoi}" for nom in libelles for quoi in ("demande", "capacité")],
                   actif, series["pas_min"], "UVP/h",
                   couleurs=[c for k in range(len(libelles))
                             for c in (COULEURS_SENS[k], COULEURS_CAPACITE[k])],
                   pointilles=[k % 2 == 1 for k in range(2 * len(libelles))]),
    ]))

    # 6. Fenêtre horaire
    f = r["fenetre"]
    e.append(CondPageBreak(90 * mm))
    e.append(Paragraph("6. Fenêtre horaire recommandée", st["h1"]))
    if f.get("sans_objet"):
        # Phases : leurs horaires sont fixés, seul l'horaire prévu est évalué.
        prevu = f["prevu"]
        couleur = COULEURS_STATUT[prevu["statut"]].hexval().replace("0x", "#")
        e.append(Paragraph(_txt(f["sans_objet"]), st["corps"]))
        e.append(Paragraph(
            f"Horaire prévu, {_txt(prevu['libelle'])} : <font color='{couleur}'><b>"
            f"{LIBELLES_STATUT[prevu['statut']]}</b></font>"
            + (" — " + _txt(" ; ".join(prevu["motifs"])) if prevu["motifs"] else "")
            + f". « Recommandé » : tous les critères tiennent même avec "
              f"{f['seuils']['tolerance_pct']} % de trafic en plus ; « à la limite » : ils ne "
              "tiennent qu'au trafic prévu ; « déconseillé » sinon.", st["corps"]))
    else:
        e.append(Paragraph(
            f"Chaque heure de début possible, de 0 h à 24 h au pas de {f['pas_min']} minutes, est "
            f"essayée pour une intervention de {_duree(f['duree_min'])}. Elle est « recommandée » si "
            f"tous les critères tiennent même avec {f['seuils']['tolerance_pct']} % de trafic en plus, "
            "« à la limite » s'ils ne tiennent qu'au trafic prévu, « déconseillée » sinon. Chaque case "
            "de la frise correspond à une heure de début.", st["corps"]))
        if f.get("decalage"):
            e.append(Paragraph(_txt(f["decalage"]), st["corps"]))
        e.append(_frise(f["creneaux"], f["pas_min"]))
        plages = ", ".join(p["libelle"] for p in f["plages"]) or "aucune"
        e.append(Paragraph(f"<b>Plages recommandées</b> : {_txt(plages)}.", st["corps"]))
    criteres = ["la demande ne dépasse à aucun moment la capacité offerte (note technique du "
                "14 avril 2016 ; arrêtés permanents départementaux)",
                "la file se résorbe d'un jour à l'autre"]
    if f["seuils"].get("file_max_m") is not None:
        criteres.append(f"file d'au plus {_nombre(f['seuils']['file_max_m'])} m (seuil du "
                        "« bouchon » de l'information routière, réglable)")
    if f["seuils"].get("attente_max_s") is not None:
        criteres.append(f"attente au rouge d'au plus {_nombre(f['seuils']['attente_max_s'])} s "
                        "(guide Sétra des alternats, 2000)")
    if f["seuils"].get("retard_max_min") is not None:
        criteres.append(f"retard d'au plus {_nombre(f['seuils']['retard_max_min'], 1)} min par usager")
    e.append(Paragraph("Critères appliqués :", st["corps"]))
    for c in criteres:
        e.append(Paragraph(_txt(c), st["puce"], bulletText="•"))
    if f["creneaux"]:
        e.append(Spacer(1, 3))
        e.append(_tableau(["Heures de début", "Statut", "Motif (cas le plus défavorable)"],
                          _groupes_fenetre(f["creneaux"]), [36 * mm, 26 * mm, LARGEUR_UTILE - 62 * mm],
                          st))

    # 7. Limites
    e.append(CondPageBreak(50 * mm))
    e.append(Paragraph("7. Limites et avertissements", st["h1"]))
    limites = [
        "Les résultats sont des ordres de grandeur pour une journée type : ils indiquent une "
        "tendance et ne se substituent pas à une étude de trafic.",
        "Le calcul ne représente ni les incidents, ni la propagation de la file dans les "
        "carrefours amont, ni les reports d'itinéraire autres que le report forfaitaire décrit "
        "au § 4.",
        "La qualité du résultat dépend d'abord de celle du trafic retenu (§ 3) : un comptage "
        "récent sur le site prime sur toute estimation.",
    ]
    for a in r["avertissements"] + limites:
        e.append(Paragraph(_txt(a), st["puce"], bulletText="•"))

    # 8. Annexe
    e.append(PageBreak())
    e.append(Paragraph("8. Annexe : détail au quart d'heure", st["h1"]))
    e.append(Paragraph("Valeurs au début de chaque quart d'heure pour la demande et la capacité, "
                       "maximum du quart d'heure pour la file et le retard. Le détail au pas de "
                       "5 minutes figure dans l'export CSV.", st["petit"]))
    e.append(Spacer(1, 3))
    e += _annexe(r, st)

    doc.build(e, canvasmaker=_CanevasNumerote)
    return tampon.getvalue()


def _globaux(r: dict) -> list[tuple[str, str]]:
    gl = r["global"]
    lignes = [("Gêne totale, tous sens", f"{_nombre(gl.get('gene_vh'), 1)} véh·h")]
    if r["mesure"] == "alternat":
        lignes += [("Gestion de l'alternat", gl.get("mode", "")),
                   ("Rouge intégral", f"{_nombre(gl.get('rouge_integral_s'), 1)} s"),
                   ("Attente maximale au rouge", f"{_nombre(gl.get('attente_max_s'))} s")]
    elif r["mesure"] == "deviation":
        lignes += [("Allongement de parcours", f"{_nombre(gl.get('allongement_km'), 1)} km, soit "
                                               f"{_nombre(gl.get('allongement_min'), 1)} min"),
                   ("Véhicules déviés", _nombre(gl.get("vehicules_devies"))),
                   ("Kilomètres parcourus en plus", f"{_nombre(gl.get('km_en_plus'))} véh·km"),
                   ("Capacité du point critique", f"{_nombre(gl.get('capacite_pendant'))} UVP/h"
                                                  + (f" ({gl['point_critique']})"
                                                     if gl.get("point_critique") else ""))]
    elif r.get("mode_calcul") in ("serie", "phases"):
        lignes.append(("Capacité hors chantier", f"{_nombre(gl['capacite_nominale'])} UVP/h"))
        if r["mode_calcul"] == "serie":
            lignes.append(("Distance entre les deux chantiers",
                           f"{_nombre(gl.get('distance_km'), 2)} km"))
        for element in gl.get("chantiers") or gl.get("phases") or []:
            lignes.append((f"Capacité pendant « {element['nom']} »",
                           f"{_nombre(element['capacite'])} UVP/h"))
    elif "capacite_nominale" in gl:
        lignes += [("Capacité hors chantier", f"{_nombre(gl['capacite_nominale'])} UVP/h"),
                   ("Capacité pendant le chantier", f"{_nombre(gl['capacite_pendant'])} UVP/h")]
        if gl.get("attente_rouge_s") is not None:
            lignes.append(("Rouge de la branche pendant le chantier", f"{_nombre(gl['attente_rouge_s'])} s"))
    return lignes
