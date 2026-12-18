#!/usr/bin/env python3
"""Relevé des arrêtés de voirie et de circulation d'une commune, pour le module « Arrêtés de voirie » du site.

Aucun modèle de langage : des règles (extraction.py) et, pour les scans, une reconnaissance de caractères (ocr.py).
Trois étages, selon ce que la commune publie :
  1. sources structurées : DiaLog (Licence Ouverte 2.0), filtré par la géométrie de la commune ;
  2. PDF en texte : lecteur de liste propre à l'éditeur du site (DOCman, page de liens), puis règles ;
  3. scans : OCR (Apple Vision sur un Mac pour le pilote ; Tesseract sur le serveur), puis LES MÊMES règles, avec une
     fiabilité par champ (« texte natif », « OCR sûr », « OCR douteux ») ; le type et la mesure lus par OCR restent
     « OCR douteux » (à confirmer) tant que les règles de la commune n'ont pas fait leurs preuves (ocr/BILAN.md, § 3).
Les voies sont rattachées à la BD TOPO (lignes), sinon à la BAN par le géocodeur de la Géoplateforme (point).

Sortie (dans site/modules/arretes/donnees/ par défaut) : `<insee>.json`, les extraits d'image des champs lus par OCR
(`extraits/<insee>/`), et la ligne de la commune dans `index.json`. Le format est décrit dans LISEZ-MOI.md.
L'état d'un arrêté (vivant présumé, échu constaté, inconnu) et les signalements ne sont PAS écrits ici : la page les
calcule à la date du jour (js/regles.mjs), avec les confirmations de l'agent.

Données personnelles : ni titre, ni objet, ni considérants, ni nom de fichier ; n° de rue retirés des temporaires ;
lien de la rubrique (et non du PDF) quand le nom du PDF peut citer un demandeur ; toute chaîne qui ressemble à un nom
de personne est retirée avant l'écriture (personnes.py). Le texte lu n'est jamais écrit, ni en sortie ni en cache.

Exemples : voir LISEZ-MOI.md.
"""
import argparse
import datetime
import hashlib
import io
import json
import os
import re
import sys
import time
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extraction as X  # noqa: E402
import personnes  # noqa: E402
import sources as S  # noqa: E402
from referentiels import BDTopo, Geocodeur  # noqa: E402

FORMAT = "infrabox-arretes/1"
RACINE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DONNEES = os.path.join(RACINE, "site", "modules", "arretes", "donnees")
AUJOURDHUI = datetime.date.today().isoformat()
FORMATS_NUM = {"13060": r"^20\d{2}/ST/AR/\d{1,4}$", "13087": r"^\d{1,4}[-/]20\d{2}$|^AV-?\d{1,3}-20\d{2}$",
               "84089": r"^\d{2}\.D[A-Z]{1,4}\.\d{2,5}$"}
SOURCES_PUBLIEES = {
    "dialog": {"nom": "DiaLog — base nationale de la réglementation de circulation (DGITM)", "url": "https://dialog.beta.gouv.fr/",
               "licence": "Licence Ouverte 2.0", "mention": "DiaLog (DGITM), Licence Ouverte 2.0. Les restrictions de DiaLog n'ont pas de valeur juridique : seul l'arrêté fait foi."},
    "docman": {"nom": "Arrêtés municipaux publiés sur le site de la commune", "licence": "actes publics réutilisables (CRPA L321-1, L322-1)",
               "mention": "Actes de la commune publiés sur son site, réutilisés avec la source, la date du relevé et le lien vers l'acte (CRPA L322-1)."},
    "pagepdf": {"nom": "Arrêtés municipaux publiés sur le site de la commune", "licence": "actes publics réutilisables (CRPA L321-1, L322-1)",
                "mention": "Actes de la commune publiés sur son site, réutilisés avec la source, la date du relevé et le lien vers la rubrique (CRPA L322-1)."},
    "bdtopo": {"nom": "BD TOPO (IGN), tronçons de route", "url": "https://geoservices.ign.fr/bdtopo", "licence": "Licence Ouverte 2.0",
               "mention": "© IGN — BD TOPO, Licence Ouverte 2.0"},
    "pr": {"nom": "BD TOPO (IGN), points de repère (PR) et sections de PR des routes départementales", "url": "https://geoservices.ign.fr/bdtopo",
           "licence": "Licence Ouverte 2.0", "mention": "© IGN — BD TOPO, Licence Ouverte 2.0 ; tronçon placé par ses PR, chaussée par chaussée"},
    "ban": {"nom": "Base adresse nationale, géocodeur de la Géoplateforme", "url": "https://data.geopf.fr/geocodage", "licence": "Licence Ouverte 2.0",
            "mention": "Base adresse nationale (géocodeur de la Géoplateforme), Licence Ouverte 2.0"},
}


# ---------------------------------------------------------------- fiabilité des lectures OCR
def _cle_txt(x):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", (x or "").lower()).encode("ascii", "ignore").decode())


def lignes_porteuses(lignes, formes):
    return [L for L in lignes if any(f and f in _cle_txt(L["t"]) for f in formes)]


def formes_date(iso):
    if not iso:
        return []
    a, m, j = iso.split("-")
    noms = [k for k, v in X.MOIS.items() if v == int(m)]
    f = [f"{j}{m}{a}", f"{int(j)}{m}{a}", f"{j}{m}{a[2:]}"]
    f += [_cle_txt(f"{x}{n}{a}") for n in noms for x in (j, str(int(j)), f"{int(j)}er")]
    return f


def date_acte(texte):
    """(date de signature, date du tampon de publication). La date de l'acte est celle de la signature (« Fait à …,
    le … », ou la date du registre) ; le tampon « Publié sur le site … le … » n'est qu'une date de publication."""
    t = re.sub(r"\s+", " ", texte)

    def chercher(motifs):
        for p in motifs:
            m = re.search(p, t, re.I)
            if m:
                d = X.date_iso(list(m.groups())[:6])
                if d:
                    return d
        return None
    return (chercher((rf"Fait\s+(?:à|en)\s+[\w' -]{{2,40}}?,?\s+le\s+{X.DATE}", rf"REGISTRE DES ARR[ÊE]T[ÉE]S.{{0,60}}?DU\s+{X.DATE}")),
            chercher((rf"Publié sur le site.{{0,40}}?le\s+{X.DATE}",)))


def fiabilites_ocr(r, lignes, seuil, insee, date_ref, num_fichier):
    """Un niveau par champ lu par OCR, avec la ligne qui porte la valeur (pour l'extrait d'image)."""
    out, porte = {}, {}

    def poser(champ, ls, coherent, motif):
        c = min((L["c"] for L in ls), default=None)
        out[champ] = {"niveau": "OCR sûr" if c is not None and c >= seuil and coherent else "OCR douteux",
                      "conf": None if c is None else round(c, 2), "motif": motif}
        if ls:
            porte[champ] = max(ls, key=lambda L: L["c"])

    n = r.get("numero")
    if n:
        fmt = bool(re.match(FORMATS_NUM.get(insee, r"."), n))
        accord = num_fichier is None or re.sub(r"\D", "", num_fichier).lstrip("0") in re.sub(r"\D", "", n)
        poser("numero", lignes_porteuses(lignes, [_cle_txt(n)]), fmt and accord,
              ("format de la commune " + ("reconnu" if fmt else "inattendu")) +
              ("" if num_fichier is None else ", nom de fichier " + ("d'accord" if accord else "en désaccord")))
    an = datetime.date.today().year
    for ch in ("debut", "fin"):
        d = r.get(ch)
        if not d:
            continue
        ok = 2010 <= int(d[:4]) <= an + 1
        if r.get("debut") and r.get("fin"):
            ok = ok and 0 <= (datetime.date.fromisoformat(r["fin"]) - datetime.date.fromisoformat(r["debut"])).days <= 366
        if date_ref:
            ecart = (datetime.date.fromisoformat(d) - datetime.date.fromisoformat(date_ref)).days
            ok = ok and (-45 <= ecart <= 400 if r.get("type") == "temporaire" else abs(ecart) <= 730)
        poser(ch, lignes_porteuses(lignes, formes_date(d)), ok, "date plausible" if ok else "date peu plausible")
    if r.get("date"):
        d = r["date"]
        ok = 2000 <= int(d[:4]) <= an and (not r.get("fin") or d <= r["fin"])
        poser("date", lignes_porteuses(lignes, formes_date(d)), ok, "date de signature plausible" if ok else "date de signature peu plausible")
    # type et mesure : l'OCR lit juste, ce sont les règles qui se trompent ; rien ne le voit → à confirmer
    for ch in ("type", "mesure"):
        out[ch] = {"niveau": "OCR douteux", "conf": None, "motif": "lu par OCR : règles non éprouvées sur cette commune, à confirmer"}
    if r.get("abroge"):
        ls = lignes_porteuses(lignes, [_cle_txt(a) for a in r["abroge"]])
        poser("abroge", ls, len(ls) >= 1, "n° cité dans le dispositif")
    return out, porte


def conf_voie(lignes, v):
    ls = lignes_porteuses(lignes, [_cle_txt(v)])
    return min((L["c"] for L in ls), default=None)


# ---------------------------------------------------------------- extraits d'image (champs lus par OCR)
CHAMPS_EXTRAITS = ("numero", "debut", "fin")


def ecrire_extrait(images, ligne, chemin):
    """Découpe la ligne qui porte la valeur, à 150 dpi environ. Refusé si la ligne est longue ou semble nommer une
    personne : on ne publie que la ligne du n° ou des dates, jamais un considérant."""
    if not ligne or len(ligne["t"]) > 90 or personnes.contient_personne(ligne["t"]):
        return False
    im = images.get(ligne["page"])
    if im is None:
        return False
    x0, y0, x1, y1 = ligne["b"]
    px, py = 10, -max(1, int(0.08 * (y1 - y0)))  # cadrage resserré en hauteur : rien des lignes voisines
    boite = (max(0, int(x0) - px), max(0, int(y0) - py), min(im.width, int(x1) + px), min(im.height, int(y1) + py))
    if boite[2] - boite[0] < 20 or boite[3] - boite[1] < 8:
        return False
    c = im.crop(boite)
    c = c.resize((max(1, c.width // 2), max(1, c.height // 2)))
    c = c.quantize(colors=16) if c.mode != "P" else c
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    c.save(chemin, optimize=True)
    return True


# ---------------------------------------------------------------- lecture d'un document
def lire_document(net, doc, a, moteur, seuil, dossier_extraits, rel_extraits):
    """Champs d'un document de mairie (PDF). Rien du texte n'est gardé."""
    octets = net.get(doc["pdf"])
    from pypdf import PdfReader
    import logging
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    rd = PdfReader(io.BytesIO(octets))
    t = "\n\f".join((p.extract_text() or "") for p in rd.pages)
    pages = len(rd.pages)
    car = len(t.strip())
    nature = ("scan" if car / max(pages, 1) < 200 else
              "texte illisible" if len(re.findall(r"(?i)arr[êe]t[ée]|article|maire|circulation|stationnement", t)) < 3 else "texte")
    info = {"pages": pages, "pages_ocr": 0, "secondes_ocr": 0.0}
    if nature == "texte":
        r = X.extraire(t)
        r["_nums"] = sorted({X.cle_num(n) for n in re.findall(X.NUM_ARR, X.normaliser(t))})  # n° cités (cache seul)
        r["lecture"] = "texte natif"
        r["date"], r["_tampon"] = date_acte(X.normaliser(t))
        r["fiabilite"] = {k: {"niveau": "texte natif"} for k in ("numero", "type", "debut", "fin", "mesure", "abroge")}
        if r["date"]:
            r["fiabilite"]["date"] = {"niveau": "texte natif", "motif": "date de signature"}
        r["voies_lues"] = [{"lu": v, "conf": None} for v in r.pop("voies")]
        # page qui porte le n° (texte natif : lien vers la page du PDF)
        r["pages"] = {}
        for i, p in enumerate(rd.pages):
            tx = _cle_txt(p.extract_text() or "")
            for ch in ("numero", "debut", "fin"):
                v = r.get(ch)
                if v and ch not in r["pages"] and any(f in tx for f in ([_cle_txt(v)] if ch == "numero" else formes_date(v))):
                    r["pages"][ch] = i + 1
        return r, info
    if nature == "scan" and moteur is not None:
        import ocr
        t0 = time.time()
        lignes, images, n = ocr.lire_pdf(octets, moteur, a.pages_max)
        info.update(pages_ocr=min(n, a.pages_max), secondes_ocr=round(time.time() - t0, 1))
        brut = "\n".join(L["t"] for L in lignes)
        BRUIT = re.compile(r"(?i)publié sur le site|\bt[ée]l\s?[.:]|\bfax\b|https?:|www\.|@|hôtel de ville\s*-|^page\s*\d+\s*/\s*\d+$|label de qualit")
        lignes = [L for L in lignes if not BRUIT.search(L["t"])]
        r = X.extraire("\n".join(L["t"] for L in lignes))
        r["_nums"] = sorted({X.cle_num(n) for n in re.findall(X.NUM_ARR, X.normaliser(brut))})
        r["lecture"] = "OCR " + moteur.nom
        r["date"], r["_tampon"] = date_acte(brut)
        num_f = S.num_du_nom(doc.get("_titre"))
        r["fiabilite"], porte = fiabilites_ocr(r, lignes, seuil, a.commune, doc.get("date_pub") or r["date"], num_f)
        r["voies_lues"] = [{"lu": v, "conf": conf_voie(lignes, v)} for v in r.pop("voies")]
        r["pages"] = {ch: L["page"] for ch, L in porte.items() if ch in CHAMPS_EXTRAITS}
        r["extraits"] = {}
        for ch in CHAMPS_EXTRAITS:
            if ch in porte:
                nom = f"{doc['id_doc']}-{ch}.png"
                if ecrire_extrait(images, porte[ch], os.path.join(dossier_extraits, nom)):
                    r["extraits"][ch] = f"{rel_extraits}/{nom}"
        r["_seuil"] = seuil
        return r, info
    r = X.depuis_titre(doc.get("_titre"), doc.get("categorie", ""))
    r["lecture"] = "titre seul" if nature == "scan" else "texte illisible"
    r["date"] = None
    r["fiabilite"] = {k: {"niveau": "titre seul"} for k in ("numero", "type", "debut", "fin", "mesure")}
    r["voies_lues"] = [{"lu": v, "conf": None} for v in r.pop("voies")]
    return r, info


# ---------------------------------------------------------------- RD citées par PR (brique PR des réseaux, 18/12/2026)
class ReferentielPR:
    """Une RD citée avec ses PR (« RD 7 du PR 12+300 au PR 12+800 ») est placée sur la BD TOPO par référencement
    linéaire (`pr.py`, la brique des réseaux : PR et sections du département, tous gestionnaires, chaussée par chaussée).
    Le tronçon placé remplace, pour cet arrêté, la RD entière dans la commune : la carte trace la portion visée au lieu
    de toute la route. Une RD non placée (PR absent, PR + distance hors de la section, route absente) garde le
    rattachement par nom, comme avant."""

    def __init__(self, net, insee, cache):
        import pr as P
        self.P = P
        dep = insee[:3] if insee.startswith("97") else insee[:2]
        obtenir = lambda u: (net.get(u, pas=1.0), None, u)  # même client poli que le relevé (robots.txt, en-tête, pas)
        try:
            self.reseau = P.referentiel(dep, cache=os.path.join(cache, "bdtopo-pr"), obtenir=obtenir)
        except Exception as e:  # noqa: BLE001 : sans référentiel, le rattachement par nom reste
            print(f"référentiel des PR illisible ({type(e).__name__}) : RD rattachées par leur nom", file=sys.stderr)
            self.reseau = None
        self.utilise = False

    def rattacher(self, r, refs, voies_pub, exemptes, stats):
        for loc in r["pr"]:
            stats["PR lus"] += 1
            if self.reseau is None:
                continue
            texte = "%s %s" % (loc["route"], X.texte_pr(loc))
            places, motif = self.P.placer(self.reseau, texte)
            if not places:
                continue
            stats["PR placés"] += 1
            self.utilise = True
            nom_rd = "RD " + loc["route"][1:]
            libelle = X.texte_pr(loc)
            nom = f"{nom_rd}, {libelle[3:] if libelle.startswith('du ') else libelle}"
            k = X.cle(nom)
            geoms = [g for _, _, g, _ in places]
            lignes = [g["coordinates"] for g in geoms if g["type"] == "LineString"]
            geom = ({"type": "MultiLineString", "coordinates": lignes} if len(lignes) > 1 else
                    {"type": "LineString", "coordinates": lignes[0]} if lignes else geoms[0])
            voies_pub.setdefault(k, {"nom": nom, "rattachement": "PR (BD TOPO)", "geom": geom})
            exemptes.update({nom, libelle})
            # la RD entière cède la place au tronçon (même fiabilité de lecture)
            cle_rd = X.cle(nom_rd)
            fi = next((x["fiabilite"] for x in refs if x["cle"] == cle_rd), None)
            refs[:] = [x for x in refs if x["cle"] != cle_rd]
            if not any(x["cle"] == k for x in refs):
                refs.append({"cle": k, "fiabilite": fi or ("texte natif" if r["lecture"] == "texte natif" else "OCR douteux")})
            if libelle not in r["troncons"]:
                r["troncons"].append(libelle)


# ---------------------------------------------------------------- DiaLog → arrêtés
def depuis_dialog(uuid, lignes, insee):
    r0 = lignes[0]
    titre = r0.get("arrete_titre") or ""  # jamais écrit ; sert au n° et à la vitesse
    m = re.match(r"^[A-Za-zÀ-ÿ'_ -]+?[_ ](\d[\w/.-]*(?:[_-]\w+)*)$", titre.strip())
    num = m.group(1).replace("_", "-") if m and len(m.group(1)) <= 25 else None
    if not num:
        m = re.search(r"n\s*°\s*([A-Z0-9][\w/.-]{2,25})", titre, re.I)
        num = m.group(1) if m else None
    if not num or personnes.contient_personne(num):
        num = "DiaLog-" + uuid[:8]
    typ = {"Réglementation permanente": "permanent", "Réglementation temporaire": "temporaire"}.get(r0.get("arrete_categorie"), "inconnu")
    mes, val, voies, vus = [], {}, [], set()
    for L in lignes:
        f = S.DIALOG_MESURES.get(L.get("type_restriction"), "(mesure de DiaLog : " + (L.get("type_restriction") or "?") + ")")
        if re.search(r"tonne", L.get("types_vehicules") or "", re.I) and f == "circulation interdite / fermeture":
            f = "poids lourds / tonnage"
            for t in re.findall(r"(\d+(?:[.,]\d+)?)\s*tonne", L["types_vehicules"], re.I):
                val.setdefault("tonnage_t", [])
                if float(t.replace(",", ".")) not in val["tonnage_t"]:
                    val["tonnage_t"].append(float(t.replace(",", ".")))
        if f not in mes:
            mes.append(f)
        if f == "limitation de vitesse":
            for v in re.findall(r"(\d{2,3})\s*km\s*/?\s*h", titre, re.I):
                val.setdefault("vitesse_kmh", [])
                if int(v) not in val["vitesse_kmh"]:
                    val["vitesse_kmh"].append(int(v))
        if (L.get("sens_circulation") or "").lower().startswith("sens unique"):
            val.setdefault("sens", ["unique"])
        lib = re.sub(r",\s*[^,]+\(\d{5}\)\s*$", "", (L.get("emprise_libelle") or "").strip())
        if lib and lib not in vus:
            vus.add(lib)
            voies.append({"lu": lib, "geom": L["_geo"]})
    lien = (r0.get("lien_pdf") or "").strip() or None
    if lien and personnes.contient_personne(lien):
        lien = None
    return {"numero": num, "type": typ, "debut": r0.get("date_debut") or None, "fin": r0.get("date_fin") or None,
            "date": r0.get("date_debut") or None, "mesures": mes, "valeurs": val, "troncons": [], "abroge": [], "voirie": True,
            "lecture": "DiaLog", "lien": lien, "lien_page": bool(lien), "id_doc": uuid[:13], "source": "dialog",
            "fiabilite": {k: {"niveau": "donnée structurée"} for k in ("numero", "type", "debut", "fin", "mesure")},
            "voies_dialog": voies, "organisation": r0.get("organisation")}


# ---------------------------------------------------------------- géométrie
def arrondir(g, nd=5):
    if g is None:
        return None
    if "geometries" in g:
        return {"type": g["type"], "geometries": [arrondir(x, nd) for x in g["geometries"]]}

    def rec(c):
        return [round(c[0], nd), round(c[1], nd)] if isinstance(c[0], (int, float)) else [rec(z) for z in c]
    return {"type": g["type"], "coordinates": rec(g["coordinates"])}


def multiligne(lignes):
    co = []
    for g in lignes:
        co += [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
    return {"type": "MultiLineString", "coordinates": co}


# ---------------------------------------------------------------- programme
def main():
    ap = argparse.ArgumentParser(description="Relevé des arrêtés de voirie d'une commune (module Arrêtés de voirie)")
    ap.add_argument("--commune", required=True, help="code INSEE")
    ap.add_argument("--nom", required=True, help="nom de la commune (affiché)")
    ap.add_argument("--lecteur", choices=["dialog", "docman", "pagepdf", "litteralis"], action="append", required=True,
                    help="source à lire ; peut être répété (p. ex. --lecteur dialog --lecteur docman)")
    ap.add_argument("--url", help="docman : URL de la rubrique (finit par /) ; pagepdf : URL de la page")
    ap.add_argument("--categories", nargs="*", default=[], help="docman : categorie[:publié depuis AAAA-MM-JJ]")
    ap.add_argument("--motif", default=r"\.pdf$", help="pagepdf : motif des liens à garder")
    ap.add_argument("--ocr", choices=["aucun", "vision", "tesseract"], default="aucun", help="moteur d'OCR des scans")
    ap.add_argument("--pages-max", type=int, default=3, help="pages lues par OCR (n°, objet, dispositif)")
    ap.add_argument("--sans-pr", action="store_true", help="ne pas placer par PR les RD citées avec leurs PR (rattachement par nom seul)")
    ap.add_argument("--agence", help="litteralis : idAgence (essai seulement)")
    ap.add_argument("--litteralis-essai", action="store_true",
                    help="autorise le lecteur Litteralis pour un essai ; rien n'est alors écrit dans le dossier publié")
    ap.add_argument("--max", type=int, default=0, help="n'importe que les N premiers documents (essai)")
    ap.add_argument("--perimetre", default="", help="phrase qui décrit le périmètre relevé (affichée sur la page)")
    ap.add_argument("--cache", required=True, help="dossier de travail (BD TOPO, géocodage, champs extraits ; aucun texte)")
    ap.add_argument("--sortie", default=DONNEES, help="dossier des données publiées")
    ap.add_argument("--verbeux", action="store_true")
    a = ap.parse_args()
    S.VERBEUX = a.verbeux
    if "litteralis" in a.lecteur:
        if not a.litteralis_essai:
            sys.exit("Le lecteur Litteralis est éteint : ses conditions de réutilisation ne sont pas claires (LISEZ-MOI.md). "
                     "--litteralis-essai pour un essai local, qui n'écrit rien dans le dossier publié.")
        a.sortie = os.path.join(a.cache, "essai-litteralis")
    os.makedirs(a.cache, exist_ok=True)
    os.makedirs(a.sortie, exist_ok=True)
    t_debut = time.time()
    net = S.Reseau(2.0)
    moteur, seuil = None, None
    if a.ocr != "aucun":
        import ocr
        moteur, seuil = ocr.MOTEURS[a.ocr](), ocr.SEUILS[a.ocr]
    rel_extraits = f"extraits/{a.commune}"
    dossier_extraits = os.path.join(a.sortie, "extraits", a.commune)
    bd, ban = None, None
    stats = {"documents": 0, "texte natif": 0, "OCR": 0, "titre seul": 0, "texte illisible": 0, "DiaLog": 0, "erreurs": 0,
             "pages OCR": 0, "secondes OCR": 0.0, "hors voirie": 0, "n° texte ≠ n° liste": 0,
             "PR lus": 0, "PR placés": 0}
    arretes, sources_utilisees, date_dialog = [], [], None

    for lecteur in a.lecteur:
        if lecteur == "dialog":
            groupes, date_dialog = S.lire_dialog(net, a.commune, a.cache)
            sources_utilisees.append(dict(SOURCES_PUBLIEES["dialog"], collecte=date_dialog))
            for uuid, lignes in groupes.items():
                stats["documents"] += 1
                stats["DiaLog"] += 1
                arretes.append(depuis_dialog(uuid, lignes, a.commune))
            continue
        if lecteur == "litteralis":
            liste = S.lire_litteralis(net, a.agence)
            print(f"essai Litteralis : {len(liste)} publications listées ; rien n'est publié", file=sys.stderr)
            continue
        liste = S.lire_docman(net, a.url, a.categories) if lecteur == "docman" else S.lire_pagepdf(net, a.url, a.motif)
        if a.max:
            liste = liste[:a.max]
        print(f"{lecteur} : {len(liste)} documents listés", file=sys.stderr)
        sources_utilisees.append(dict(SOURCES_PUBLIEES[lecteur], url=a.url, collecte=AUJOURDHUI))
        for n, doc in enumerate(liste):
            stats["documents"] += 1
            fc = os.path.join(a.cache, "extraits", f"{a.commune}-{doc['id_doc']}.json")
            try:
                if os.path.exists(fc):
                    r, info = json.load(open(fc)), {"pages_ocr": 0, "secondes_ocr": 0}
                else:
                    r, info = lire_document(net, doc, a, moteur, seuil, dossier_extraits, rel_extraits)
                    os.makedirs(os.path.dirname(fc), exist_ok=True)
                    json.dump(r, open(fc, "w"), ensure_ascii=False)  # champs seuls, jamais le texte
                    stats["pages OCR"] += info["pages_ocr"]
                    stats["secondes OCR"] += info["secondes_ocr"]
            except PermissionError as e:
                stats["erreurs"] += 1
                print("refus d'accès (non contourné)", doc["id_doc"], e, file=sys.stderr)
                continue
            except Exception as e:
                stats["erreurs"] += 1
                print("erreur", doc["id_doc"], type(e).__name__, e, file=sys.stderr)
                continue
            lec = r["lecture"]
            stats["OCR" if lec.startswith("OCR") else lec] = stats.get("OCR" if lec.startswith("OCR") else lec, 0) + 1
            # la liste de l'éditeur : le n° de la liste fait foi, la catégorie donne le type (prototype)
            dt = X.depuis_titre(doc.get("_titre"), doc.get("categorie", ""))
            if lec != "titre seul":
                if (dt["numero"] and r.get("numero") and X.cle_num(dt["numero"]) != X.cle_num(r["numero"])
                        and X.cle_num(dt["numero"]) not in (r.get("_nums") or [])):
                    stats["n° texte ≠ n° liste"] += 1
                if not r["voies_lues"]:
                    r["voies_lues"] = [{"lu": v, "conf": None} for v in dt["voies"]]
                    r["fiabilite"]["voies_titre"] = True
                if r["type"] == "inconnu" and dt["type"] != "inconnu":
                    r["type"] = dt["type"]
                    r["fiabilite"]["type"] = {"niveau": "texte natif", "motif": "catégorie de la liste"}
            if dt["numero"]:
                lu = r.get("numero")
                niv_lu = (r["fiabilite"].get("numero") or {}).get("niveau")
                if lec == "titre seul" or not lu:
                    r["numero"] = dt["numero"]
                    r["fiabilite"]["numero"] = {"niveau": "texte natif", "motif": "n° de la liste du site"}
                elif X.cle_num(dt["numero"]) == X.cle_num(lu):
                    r["numero"] = dt["numero"]
                    r["fiabilite"]["numero"] = {"niveau": "texte natif", "motif": "n° de l'acte, identique à celui de la liste du site"}
                elif X.cle_num(dt["numero"]) in (r.get("_nums") or []):
                    # le n° de la liste figure dans l'acte : c'est le sien ; le premier n° lu était un acte cité (« Vu … »)
                    r["numero"] = dt["numero"]
                    r["fiabilite"]["numero"] = {"niveau": "texte natif", "motif": "n° de la liste du site, présent dans l'acte"}
                else:
                    # Désaccord : le n° lu dans l'acte prime s'il est lu de façon sûre ; l'autre est publié, et le champ
                    # est « à confirmer ».
                    garde_acte = niv_lu in ("texte natif", "OCR sûr")
                    r["numero"], autre = (lu, dt["numero"]) if garde_acte else (dt["numero"], lu)
                    r["numero_liste"] = dt["numero"]
                    r["fiabilite"]["numero"] = {"niveau": "à confirmer",
                                                "motif": (f"n° lu dans l'acte ({lu}) différent de celui de la liste du site ({dt['numero']}) ; "
                                                          + ("celui de l'acte est retenu" if garde_acte else "celui de la liste est retenu, l'acte étant lu par OCR douteux"))}
            r.update({"id_doc": doc["id_doc"], "lien": doc["lien"], "lien_page": doc.get("lien_page", False),
                      "source": lecteur, "date_publication": doc.get("date_pub")})
            if not r.get("date_publication") and r.get("_tampon"):
                r["date_publication"] = r["_tampon"]
            arretes.append(r)
            if n % 20 == 0:
                print(f"  {n + 1}/{len(liste)}", file=sys.stderr, flush=True)

    # ---- rattachement des voies
    voies_pub = {}
    ref_pr = None
    exemptes = set()
    for r in arretes:
        refs = []
        if bd is None:
            bd, ban = BDTopo(net, a.commune, a.cache), Geocodeur(net, a.cache)
            sources_utilisees += [dict(SOURCES_PUBLIEES["bdtopo"], collecte=AUJOURDHUI), dict(SOURCES_PUBLIEES["ban"], collecte=AUJOURDHUI)]
        if r.get("source") == "dialog":
            # L'emprise de DiaLog (géométrie exacte) est gardée ; le nom est rapproché de la BD TOPO pour que deux arrêtés
            # sur la même voie se retrouvent (règles R3 à R9), et pour son classement (R10, R11).
            for v in r.pop("voies_dialog"):
                lus = X.voies(v["lu"])
                g = bd.chercher(lus[0]) if lus else None
                nom = g["nom"] if g else v["lu"]
                k = X.cle(nom) or ("dialog " + r["id_doc"])
                e = voies_pub.setdefault(k, {"nom": nom, "rattachement": "DiaLog", "geom": None, "_g": []})
                if g:
                    e.update(classement=g["classement"], urbain=round(g["urbain"] / max(g["n"], 1), 2))
                e.setdefault("_g", []).append(v["geom"])
                exemptes.update({v["lu"], nom})
                reste = v["lu"][len(lus[0]):].strip(" ,") if lus and v["lu"].startswith(lus[0]) else ""
                reste = X.sans_numero_de_maison(reste)
                if reste and r["type"] == "permanent" and reste not in r["troncons"]:
                    r["troncons"].append(reste)
                    exemptes.add(reste)
                if not any(x["cle"] == k for x in refs):
                    refs.append({"cle": k, "fiabilite": "donnée structurée"})
            r["voies"] = refs
            continue
        for vl in r.pop("voies_lues")[:80]:
            v = vl["lu"]
            g = bd.chercher(v)
            if g:
                k = X.cle(g["nom"])
                voies_pub.setdefault(k, {"nom": g["nom"], "rattachement": "BD TOPO", "classement": g["classement"],
                                         "urbain": round(g["urbain"] / max(g["n"], 1), 2), "geom": multiligne(g["lignes"])})
                rat = "BD TOPO"
            else:
                b = ban.chercher(v, a.commune)
                if b:
                    k = X.cle(b["nom"])
                    voies_pub.setdefault(k, {"nom": b["nom"], "rattachement": "BAN " + b["statut"], "geom": {"type": "Point", "coordinates": b["xy"]}})
                    rat = "BAN " + b["statut"]
                else:
                    k = X.cle(v)
                    voies_pub.setdefault(k, {"nom": v, "rattachement": "aucun", "geom": None})
                    rat = "aucun"
            if rat != "aucun":
                exemptes.add(voies_pub[k]["nom"])
            if r["lecture"] == "texte natif":
                fi = "titre seul" if r["fiabilite"].get("voies_titre") else "texte natif"
            elif r["lecture"].startswith("OCR"):
                c = vl.get("conf")
                fi = ("titre seul" if r["fiabilite"].get("voies_titre") else
                      "OCR sûr" if c is not None and c >= r.get("_seuil", 0.5) and rat in ("BD TOPO", "BAN sûr") else "OCR douteux")
            else:
                fi = "titre seul"
            if not any(x["cle"] == k for x in refs):
                refs.append({"cle": k, "fiabilite": fi})
        if r.get("pr") and not a.sans_pr:
            if ref_pr is None:
                ref_pr = ReferentielPR(net, a.commune, a.cache)
            ref_pr.rattacher(r, refs, voies_pub, exemptes, stats)
            if ref_pr.utilise and not any(s.get("nom") == SOURCES_PUBLIEES["pr"]["nom"] for s in sources_utilisees):
                sources_utilisees.append(dict(SOURCES_PUBLIEES["pr"], collecte=AUJOURDHUI))
        r.pop("pr", None)
        r["voies"] = refs
        r["fiabilite"].pop("voies_titre", None)
    for k, e in voies_pub.items():
        if "_g" in e:
            gs = e.pop("_g")
            co = []
            for g in gs:
                if g["type"] == "MultiLineString": co += g["coordinates"]
                elif g["type"] == "LineString": co.append(g["coordinates"])
            e["geom"] = {"type": "MultiLineString", "coordinates": co} if co else (gs[0] if gs else None)
        e["geom"] = arrondir(e["geom"])

    # ---- objets publiés : uniquement les champs permis
    publies, ids = [], set()
    for r in arretes:
        if not r.get("voirie", True):
            stats["hors voirie"] += 1
        # aucun n° de maison publié, permanents compris (revue du 14/12/2026) : seuls des libellés sans n° restent
        r["troncons"] = [t for t in (X.sans_numero_de_maison(t) for t in r.get("troncons") or []) if t]
        ident = f"{r['source']}-{r['id_doc']}"
        if ident in ids:
            continue
        ids.add(ident)
        o = {"id": ident, "numero": r.get("numero") or f"doc-{r['id_doc']}", "date": r.get("date"),
             "date_publication": r.get("date_publication"), "type": r.get("type") or "inconnu",
             "mesures": r.get("mesures") or [], "valeurs": r.get("valeurs") or {}, "debut": r.get("debut"), "fin": r.get("fin"),
             "voies": r.get("voies") or [], "troncons": r.get("troncons") or [], "portee": r.get("portee") or "voie",
             "abroge": r.get("abroge") or [],
             "voirie": r.get("voirie", True), "lien": r.get("lien"), "lien_page": r.get("lien_page", False),
             "source": r["source"], "lecture": r["lecture"],
             "fiabilite": {k: (v if isinstance(v, dict) else {"niveau": v}) for k, v in (r.get("fiabilite") or {}).items()},
             "pages": r.get("pages") or {}, "extraits": r.get("extraits") or {}}
        if r.get("source") == "dialog":
            o["organisation"] = r.get("organisation")
        if r.get("numero_liste"):
            o["numero_liste"] = r["numero_liste"]
        # Relecture du 15/12/2026 : jours cités en liste (« les samedis 19 et 26 décembre » : début = le premier, fin = le
        # dernier) et cadre « événement » (marché, fête, manifestation…) ; jamais l'objet lui-même.
        if len(r.get("jours") or []) > 1:
            o["jours"] = r["jours"]
        if r.get("cadre"):
            o["cadre"] = r["cadre"]
        publies.append(o)

    retraits = []
    doc_commune = personnes.nettoyer({
        "format": FORMAT, "commune": {"insee": a.commune, "nom": a.nom},
        "releve": {"date": AUJOURDHUI, "perimetre": a.perimetre, "lecteurs": a.lecteur, "ocr": a.ocr,
                   "sources": sources_utilisees, "stats": dict(stats, **{"secondes OCR": round(stats["secondes OCR"], 1)}),
                   "duree_s": round(time.time() - t_debut), "requetes": net.requetes},
        "voies": voies_pub, "arretes": publies}, exemptes=frozenset(exemptes), retraits=retraits)
    if retraits:
        print(f"garde des données personnelles : {len(retraits)} chaîne(s) retirée(s)", file=sys.stderr)
        for x in retraits[:30]:
            print("   ", x, file=sys.stderr)
    # Une voie dont le nom a été retiré (« Passage … SAS X » lu comme une voie) disparaît tout entière : sa clé, tirée
    # du même nom, le porterait encore. Les arrêtés perdent la référence.
    retirees = {k for k, v in doc_commune["voies"].items() if not v.get("nom")}
    for k in retirees:
        del doc_commune["voies"][k]
        retraits.append(f".voies (clé d'une voie retirée)")
    for o in doc_commune["arretes"]:
        o["voies"] = [v for v in o["voies"] if v.get("cle") not in retirees]
    doc_commune["releve"]["retraits_donnees_personnelles"] = len(retraits)
    f = os.path.join(a.sortie, f"{a.commune}.json")
    json.dump(doc_commune, open(f, "w"), ensure_ascii=False, separators=(",", ":"))

    # ---- index des communes relevées
    fi = os.path.join(a.sortie, "index.json")
    idx = json.load(open(fi)) if os.path.exists(fi) else {"format": FORMAT, "communes": []}
    idx["communes"] = [c for c in idx["communes"] if c["insee"] != a.commune]
    n_ocr_doc = sum(1 for o in publies if o["lecture"].startswith("OCR"))
    idx["communes"].append({"insee": a.commune, "nom": a.nom, "fichier": f"{a.commune}.json", "releve": AUJOURDHUI,
                            "perimetre": a.perimetre, "arretes": len(publies), "lecteurs": a.lecteur,
                            "lecture": {k: sum(1 for o in publies if (o["lecture"].startswith("OCR") and k == "OCR") or o["lecture"] == k)
                                        for k in ("DiaLog", "texte natif", "OCR", "titre seul", "texte illisible")},
                            "taille_ko": round(os.path.getsize(f) / 1024), "duree_s": doc_commune["releve"]["duree_s"],
                            "pages_ocr": stats["pages OCR"], "arretes_ocr": n_ocr_doc})
    idx["communes"].sort(key=lambda c: c["nom"])
    idx["mis_a_jour"] = AUJOURDHUI
    json.dump(idx, open(fi, "w"), ensure_ascii=False, indent=1)
    print(json.dumps({"commune": a.commune, "arretes": len(publies), "voies": len(voies_pub), "stats": doc_commune["releve"]["stats"],
                      "duree_s": doc_commune["releve"]["duree_s"], "fichier_ko": round(os.path.getsize(f) / 1024)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
