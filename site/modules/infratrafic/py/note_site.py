"""
note_site.py — note PDF allégée du module InfraTrafic du site.

Adaptation propre au site, à côté de note_pdf.py d'origine qui reste copié tel
quel : on en reprend les polices, les styles, les tableaux, les graphiques et la
frise (fonctions _styles, _tableau, _tableau_cle_valeur, _graphique, _frise,
_groupes_fenetre, _trafic_horaire, _indicateurs_sens, _globaux), et on assemble
une note sans organisation, sans auteur ni projet (pas de comptes sur le site) :

  page 1  synthèse : lieu, travaux, verdict, trois chiffres, meilleurs horaires,
          file heure par heure, « Ce que ce calcul ne dit pas » ;
  page 2  données : trafic retenu (source, licence, 24 heures par sens), voie ;
  page 3  détail : temps perdu par heure, frise des heures de début, demande et
          capacité, tableau des heures de début ;
  page 4  méthode : hypothèses, avertissements, lexique.

Le logo InfraCarto est dessiné en vectoriel (aucune image matricielle : Pillow de
Pyodide n'est éprouvé que sans image).
"""

import io
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (BaseDocTemplate, CondPageBreak, Frame, KeepTogether, PageBreak,
                                PageTemplate, Paragraph, Spacer, Table, TableStyle)

from infratrafic_web import config
from infratrafic_web import note_pdf as N
from infratrafic_web import scenario as sc

CIEL = colors.HexColor("#0284c7")
COULEURS_VERDICT = {"vert": colors.HexColor("#059669"), "orange": colors.HexColor("#c2410c"),
                    "rouge": colors.HexColor("#b91c1c")}
FONDS_VERDICT = {"vert": colors.HexColor("#ecfdf5"), "orange": colors.HexColor("#fff7ed"),
                 "rouge": colors.HexColor("#fef2f2")}
import site_infratrafic as _s
from site_infratrafic import LEXIQUE, MENTION_FINALE  # textes communs à l'écran, au PDF et à l'Excel


def _comme_l_ecran(x: float) -> int:
    """2,5 s'arrondit à 3, comme sur la page ; le round() de Python donne 2, et le PDF ne disait pas la même attente."""
    return int((x or 0) + 0.5)


def _arrondi(x: float, pas: int) -> int:
    return int(round((x or 0) / pas) * pas)


def _logo(canvas, x: float, y: float, taille: float = 7 * mm) -> None:
    """Logo InfraCarto vectoriel : carré arrondi bleu ciel et monogramme « iC », le point du i en repère de carte."""
    canvas.setFillColor(CIEL)
    canvas.roundRect(x, y, taille, taille, taille * 0.27, stroke=0, fill=1)
    def pt(a: float, b: float) -> tuple:  # repère du dessin site/favicon.svg : 100 x 100, y vers le bas
        return x + taille * a / 100, y + taille * (1 - b / 100)
    canvas.setFillColor(colors.HexColor("#fde047"))
    goutte = canvas.beginPath()
    goutte.moveTo(*pt(27, 47))
    goutte.curveTo(*pt(21, 40), *pt(16.5, 35), *pt(16.5, 29.5))
    goutte.curveTo(*pt(16.5, 23.7), *pt(21.2, 19), *pt(27, 19))
    goutte.curveTo(*pt(32.8, 19), *pt(37.5, 23.7), *pt(37.5, 29.5))
    goutte.curveTo(*pt(37.5, 35), *pt(33, 40), *pt(27, 47))
    goutte.close()
    canvas.drawPath(goutte, stroke=0, fill=1)
    canvas.setFillColor(CIEL)
    canvas.circle(*pt(27, 29.5), taille * 0.04, stroke=0, fill=1)
    canvas.setFillColor(colors.white)
    canvas.roundRect(*pt(21, 74), taille * 0.12, taille * 0.24, taille * 0.02, stroke=0, fill=1)
    canvas.setStrokeColor(colors.white)
    canvas.setLineWidth(taille * 0.115)
    lettre = canvas.beginPath()
    lettre.arc(*pt(49.55, 69), *pt(85.55, 33), startAng=44, extent=272)
    canvas.drawPath(lettre, stroke=1, fill=0)
    canvas.setFillColor(N.BLEU_NUIT)
    canvas.setFont("Vera-Bold", 9)
    canvas.drawString(x + taille + 2 * mm, y + taille * 0.3, "InfraCarto")


def _decor(date: str, site: str):
    def dessiner(canvas, doc):
        canvas.saveState()
        _logo(canvas, N.MARGE, N.HAUTEUR_PAGE - 14 * mm)
        canvas.setFont("Vera", 7.5)
        canvas.setFillColor(N.GRIS)
        canvas.drawRightString(N.LARGEUR_PAGE - N.MARGE, N.HAUTEUR_PAGE - 11 * mm,
                               "InfraTrafic — note de gêne à la circulation")
        canvas.setStrokeColor(N.GRIS_CLAIR)
        canvas.setLineWidth(0.6)
        canvas.line(N.MARGE, N.HAUTEUR_PAGE - 15.5 * mm, N.LARGEUR_PAGE - N.MARGE, N.HAUTEUR_PAGE - 15.5 * mm)
        canvas.line(N.MARGE, 14 * mm, N.LARGEUR_PAGE - N.MARGE, 14 * mm)
        canvas.setFont("Vera", 7)
        pied = f"Établi le {date} avec InfraTrafic — InfraCarto, outil gratuit" + (f" — {site}" if site else "")
        canvas.drawString(N.MARGE, 10 * mm, pied)
        canvas.restoreState()
    return dessiner


def _encadre(contenu: list, fond, bord) -> Table:
    t = Table([[c] for c in contenu], colWidths=[N.LARGEUR_UTILE])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), fond), ("BOX", (0, 0), (-1, -1), 0.9, bord),
        ("LEFTPADDING", (0, 0), (-1, -1), 7), ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    return t


def _heure(h: str) -> str:
    """« 08:00 » → « 8 h 00 », comme à l'écran."""
    return f"{int(h[:2])} h {h[3:5]}" if len(h) >= 5 and h[2] == ":" else h


def _chiffres(c: dict, st: dict) -> Table:
    """Les trois chiffres de l'écran : ceux de site_infratrafic.trois_chiffres, les mêmes qu'à l'écran."""
    ch = c["chiffres"]
    attente = ch["attente_min"]
    cellules = [
        ("File la plus longue", "pas de file" if not ch["file_m"] else f"{N._nombre(ch['file_m'])} m",
         "au plus quelques voitures" if not ch["file_m"]
         else f"environ {N._nombre(ch['voitures'])} voitures" + (f", vers {_heure(ch['heure_file'])}" if ch["heure_file"] else "")),
        ("Attente la plus longue", "moins d'une minute" if attente < 1 else f"{N._nombre(_comme_l_ecran(attente))} min",
         "pour un conducteur, au pire moment"),
        ("Temps perdu, tous usagers", f"{N._nombre(_comme_l_ecran(ch['perdu_vh']))} h", "sur la journée"),
    ]
    # Une ligne de tableau par niveau de texte, chacune avec l'interligne de sa taille : avec un seul paragraphe de
    # trois tailles, le chiffre (14) montait sur le titre (7).
    def style(taille: float) -> ParagraphStyle:
        return ParagraphStyle(f"chiffre_{taille}", parent=st["cellule"], fontSize=taille, leading=taille * 1.3)
    t = Table([[Paragraph(f"<font color='#64748b'>{N._txt(titre)}</font>", style(7)) for titre, _, _ in cellules],
               [Paragraph(f"<b>{N._txt(valeur)}</b>", style(14)) for _, valeur, _ in cellules],
               [Paragraph(N._txt(detail), style(7)) for _, _, detail in cellules]],
              colWidths=[N.LARGEUR_UTILE / 3] * 3)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f1f5f9")),
                           ("LINEAFTER", (0, 0), (1, -1), 2, colors.white),
                           ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                           ("TOPPADDING", (0, 0), (-1, 0), 5), ("BOTTOMPADDING", (0, -1), (-1, -1), 6),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return t


def produire(dernier: dict, site: str = "") -> bytes:
    N._enregistrer_polices()
    st = N._styles()
    donnees, r, c, etat = dernier["donnees"], dernier["resultats"], dernier["complements"], dernier["etat"]
    donnees = sc.completer(donnees)
    site = site or etat.get("site", "")
    tampon = io.BytesIO()
    jour = r["calcule_le"][:10].split("-")
    date = f"{jour[2]}/{jour[1]}/{jour[0]}"
    lieu = etat["lieu"]
    doc = BaseDocTemplate(tampon, pagesize=A4, leftMargin=N.MARGE, rightMargin=N.MARGE,
                          topMargin=20 * mm, bottomMargin=18 * mm,
                          title="Note de gêne à la circulation — InfraTrafic", author="InfraCarto",
                          creator=f"InfraTrafic {config.VERSION} (InfraCarto)")
    cadre = Frame(N.MARGE, 18 * mm, N.LARGEUR_UTILE, N.HAUTEUR_PAGE - 38 * mm, id="cadre",
                  leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc.addPageTemplates([PageTemplate(id="page", frames=[cadre], onPage=_decor(date, site))])
    e: list = []
    m = donnees["mesure"]
    f = r["fenetre"]
    t = c["trafic"]

    # ── Page 1 : synthèse ──────────────────────────────────────────────
    e.append(Paragraph("Note de gêne à la circulation", st["titre"]))
    e.append(Paragraph("Estimation de la file d'attente et du temps perdu dus aux travaux", st["sous_titre"]))
    ident = [("Lieu", lieu.get("adresse") or "non précisé"),
             ("Coordonnées", f"{N._nombre(lieu['lat'], 5)} ; {N._nombre(lieu['lon'], 5)} (WGS 84)")]
    if etat.get("reference"):
        ident.append(("À joindre à l'arrêté", etat["reference"]))
    travaux = sc.libelle_mesure(m)
    if m["type"] == "alternat":
        travaux += f", zone de {N._nombre(m['longueur_m'])} m"
    ident += [("Travaux", f"{travaux}, de {m['heure_debut']} à {m['heure_fin']}"),
              ("Trafic retenu", f"{N._nombre(t['tmja_retenu'])} véhicules par jour — {t['badge_libelle']}")]
    e.append(N._tableau_cle_valeur(ident, st, 38 * mm))
    e.append(Spacer(1, 6))
    v = c["verdict"]
    texte = f"<font size=12><b>{N._txt(v['phrase'])}</b></font>"
    if v["motifs"]:
        texte += "<br/>" + N._txt(" ; ".join(v["motifs"]))
    e.append(_encadre([Paragraph(texte, st["corps"])], FONDS_VERDICT[v["couleur"]], COULEURS_VERDICT[v["couleur"]]))
    e.append(Spacer(1, 5))
    e.append(_chiffres(c, st))
    e.append(Spacer(1, 4))
    if not f.get("sans_objet"):
        e.append(Paragraph(f"<b>Meilleurs horaires</b> pour {N._duree(f['duree_min'])} de travaux : "
                           f"{N._txt(_s.heures_conseillees(f['creneaux'], f['duree_min']))}.", st["corps"]))
    series = r["series"]
    actif = [max(col) for col in zip(*(x["actif"] for x in series["sens"]))]
    e.append(N._graphique([x["file_m"] for x in series["sens"]], [x["libelle"] for x in series["sens"]],
                          actif, series["pas_min"], "file (m)"))
    e.append(Paragraph("Longueur de file au fil de la journée ; la bande jaune marque les travaux.", st["petit"]))
    e.append(Spacer(1, 4))
    e.append(KeepTogether([_encadre(
        [Paragraph("<b>Ce que ce calcul ne dit pas</b>", st["corps"])]
        + [Paragraph("• " + N._txt(x), st["cellule"]) for x in c["limites"]],
        colors.HexColor("#f0f9ff"), CIEL)]))

    # ── Page 2 : données ───────────────────────────────────────────────
    e.append(PageBreak())
    e.append(Paragraph("Données retenues", st["h1"]))
    e.append(Paragraph("Trafic", st["h2"]))
    e.append(N._tableau_cle_valeur(r["parametres"]["source"]
                                   + ([("Mention", t["mention"])] if t.get("mention") else [])
                                   + [("Fiabilité", t["badge_libelle"])], st))
    for msg in t.get("messages") or []:
        e.append(Paragraph("• " + N._txt(msg), st["petit"]))
    e.append(Spacer(1, 3))
    e.append(N._tableau_cle_valeur(r["parametres"]["trafic"], st))
    e.append(Paragraph("Débits horaires retenus et conversion en UVP", st["h2"]))
    e += N._trafic_horaire(donnees, st)
    if m["type"] == "deviation":
        e.append(Paragraph("Trafic propre de la route de déviation", st["h2"]))
        if r["parametres"].get("source_deviation"):
            e.append(N._tableau_cle_valeur(r["parametres"]["source_deviation"], st))
        # Ses débits heure par heure sont dans le classeur Excel (note tenue en 4 pages).
    e.append(CondPageBreak(40 * mm))
    e.append(Paragraph("Voie et capacité", st["h2"]))
    e.append(N._tableau_cle_valeur(r["parametres"]["voie"], st))
    e.append(Paragraph("Travaux", st["h2"]))
    e.append(N._tableau_cle_valeur(r["parametres"]["mesure"], st))

    # ── Détail heure par heure : nouvelle page sauf s'il reste la place ─
    e.append(CondPageBreak(150 * mm))
    e.append(Paragraph("Détail heure par heure", st["h1"]))
    entetes = ["Heure"]
    for s in c["par_heure"]:
        court = s["libelle"][:16]
        entetes += [f"{court} : véh.", "file max (m)", "attente max (min)", "temps perdu (véh·h)"]
    lignes = []
    for h in range(24):
        ligne = [f"{h} h – {h + 1} h"]
        for s in c["par_heure"]:
            x = s["heures"][h]
            ligne += [N._nombre(x["vehicules"]), N._nombre(_arrondi(x["file_max_m"], 10)),
                      N._nombre(x["attente_max_min"], 0), N._nombre(x["temps_perdu_vh"], 1)]
        lignes.append(ligne)
    n = len(c["par_heure"])
    larg_h = 20 * mm
    e.append(N._tableau(entetes, lignes, [larg_h] + [(N.LARGEUR_UTILE - larg_h) / (4 * n)] * (4 * n), st, "annexe"))
    if not f.get("sans_objet"):
        e.append(CondPageBreak(70 * mm))
        e.append(Paragraph("Meilleurs horaires", st["h2"]))
        e.append(Paragraph(
            f"Chaque heure de début, de 0 h à 24 h au pas de {f['pas_min']} minutes, est essayée pour "
            f"{N._duree(f['duree_min'])} de travaux. « Recommandé » : tous les critères tiennent même avec "
            f"{f['seuils']['tolerance_pct']} % de trafic en plus ; « à la limite » : ils ne tiennent qu'au "
            "trafic prévu ; « déconseillé » sinon.", st["corps"]))
        e.append(N._frise(f["creneaux"], f["pas_min"]))
        e.append(N._tableau(["Heures de début", "Statut", "Motif (cas le plus défavorable)"],
                            N._groupes_fenetre(f["creneaux"]),
                            [36 * mm, 26 * mm, N.LARGEUR_UTILE - 62 * mm], st))
    # Allégé (2 à 4 pages) : ni le tableau des indicateurs par sens (repris page 1), ni la courbe
    # demande / capacité (dans le classeur Excel et la note complète d'origine).

    # ── Méthode, à la suite si la place le permet ──────────────────────
    e.append(CondPageBreak(90 * mm))
    e.append(Paragraph("Méthode et hypothèses", st["h1"]))
    for h in r["hypotheses"]:
        e.append(Paragraph(N._txt(h), st["puce"], bulletText="•"))
    if r["avertissements"]:
        e.append(Paragraph("Avertissements", st["h2"]))
        for a in r["avertissements"]:
            e.append(Paragraph(N._txt(a), st["puce"], bulletText="•"))
    e.append(Paragraph("Lexique", st["h2"]))
    for terme, definition in LEXIQUE:
        e.append(Paragraph(f"<b>{N._txt(terme)}</b> : {N._txt(definition)}", st["puce"], bulletText="•"))
    e.append(Spacer(1, 8))
    e.append(_encadre([Paragraph(f"<b>{N._txt(MENTION_FINALE)}</b>", st["corps"])],
                      colors.HexColor("#f8fafc"), N.BLEU_NUIT))
    e.append(Paragraph(f"Calcul du {N._txt(r['calcule_le'])}, moteur InfraTrafic {N._txt(r.get('version', ''))}, "
                       f"note produite le {datetime.now().strftime('%d/%m/%Y')} dans le navigateur de l'usager.",
                       st["petit"]))

    doc.build(e, canvasmaker=N._CanevasNumerote)
    return tampon.getvalue()
