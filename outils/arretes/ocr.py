"""Reconnaissance de caractères (OCR) des arrêtés scannés, derrière une même interface.

    moteur.lire(image PIL) -> [{"t": texte, "c": confiance 0-1, "b": [x0, y0, x1, y1] en pixels}]

Deux moteurs :
  - « vision » : Apple Vision par `ocrmac` (MIT), macOS seulement. Le meilleur et le plus rapide mesuré sur ce Mac
    (ocr/BILAN.md : 0,3 s par page) ; sert au pilote. Ne rend que trois confiances : 0,3 / 0,5 / 1,0.
  - « tesseract » : Tesseract 5 (Apache-2.0) par sa commande `tesseract` (sortie TSV), pour le serveur Linux de la mise
    en ligne. Il n'est PAS installé sur le Mac du pilote : l'interface est écrite et essayée sur une sortie TSV
    fabriquée (tests/test_releve.py), pas sur le moteur lui-même. Paquet Debian : `tesseract-ocr tesseract-ocr-fra`.
Les seuils « OCR sûr » viennent du banc à vérité connue de l'équipe (ocr/outils/calibrer.py) : Vision 0,5 ;
tesseract.js 0,75 (même moteur que Tesseract natif, à recalibrer sur le serveur).
"""
import os
import shutil
import subprocess
import tempfile

SEUILS = {"vision": 0.5, "tesseract": 0.75}


class Vision:
    nom = "vision"

    def __init__(self):
        from ocrmac import ocrmac  # macOS seulement
        self.m = ocrmac

    def lire(self, im):
        w, h = im.size
        r = self.m.OCR(im, recognition_level="accurate", language_preference=["fr-FR"]).recognize()
        return [{"t": t, "c": float(c), "b": [x * w, (1 - y - bh) * h, (x + bw) * w, (1 - y) * h]}  # origine en bas à gauche
                for t, c, (x, y, bw, bh) in r]


class Tesseract:
    """Tesseract natif : `tesseract image - -l fra tsv`. Confiance par mot (0-100) ramenée à 0-1."""
    nom = "tesseract"

    def __init__(self, commande="tesseract", langue="fra"):
        self.commande, self.langue = shutil.which(commande), langue
        if not self.commande:
            raise RuntimeError("Tesseract n'est pas installé sur cette machine (paquets tesseract-ocr et tesseract-ocr-fra "
                               "sur le serveur) ; sur un Mac, prendre --ocr vision.")

    def lire(self, im):
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
            im.save(tf.name)
        try:
            tsv = subprocess.run([self.commande, tf.name, "-", "-l", self.langue, "--psm", "3", "tsv"],
                                 check=True, capture_output=True, text=True).stdout
        finally:
            os.unlink(tf.name)
        return lire_tsv(tsv)


def lire_tsv(tsv):
    """Sortie TSV de Tesseract → fragments (un par mot ; niveau 5)."""
    out = []
    lignes = tsv.splitlines()
    if not lignes:
        return out
    tete = lignes[0].split("\t")
    for L in lignes[1:]:
        c = dict(zip(tete, L.split("\t")))
        if c.get("level") != "5" or not (c.get("text") or "").strip():
            continue
        x, y, w, h = (int(c[k]) for k in ("left", "top", "width", "height"))
        out.append({"t": c["text"], "c": max(0.0, float(c["conf"])) / 100, "b": [x, y, x + w, y + h]})
    return out


MOTEURS = {"vision": Vision, "tesseract": Tesseract}


def en_lignes(frags):
    """Regroupe les fragments en lignes (recouvrement vertical), de haut en bas puis de gauche à droite.
    Chaque ligne garde sa boîte (union des fragments), pour l'extrait d'image de la page."""
    fr = sorted([f for f in frags if f["t"].strip()], key=lambda f: (f["b"][1] + f["b"][3]) / 2)
    groupes = []
    for f in fr:
        cy, hh = (f["b"][1] + f["b"][3]) / 2, max(f["b"][3] - f["b"][1], 1)
        for g in groupes:
            if abs(g["cy"] - cy) < 0.5 * min(g["h"], hh):
                g["f"].append(f)
                g["cy"] = (g["cy"] * (len(g["f"]) - 1) + cy) / len(g["f"])
                break
        else:
            groupes.append({"cy": cy, "h": hh, "f": [f]})
    groupes.sort(key=lambda g: g["cy"])
    res = []
    for g in groupes:
        fs = sorted(g["f"], key=lambda f: f["b"][0])
        res.append({"t": " ".join(f["t"] for f in fs), "c": min(f["c"] for f in fs),
                    "b": [min(f["b"][0] for f in fs), min(f["b"][1] for f in fs), max(f["b"][2] for f in fs), max(f["b"][3] for f in fs)]})
    return res


def lire_pdf(octets, moteur, pages_max=3, dpi=300):
    """Rend les pages 1 à `pages_max` et les lit. Une page mal lue est retentée couchée d'un quart de tour (les scans de
    Rousset le sont souvent). Renvoie (lignes [{t, c, b, page, rot}], images {page: image dans le sens lu}, nb de pages)."""
    import pypdfium2 as pdfium
    doc = pdfium.PdfDocument(octets)
    lignes, images = [], {}
    for i in range(min(len(doc), pages_max)):
        im = doc[i].render(scale=dpi / 72).to_pil().convert("L")
        meilleur = None
        for rot in (0, 90, 270):
            imr = im if rot == 0 else im.rotate(rot, expand=True)
            fr = moteur.lire(imr)
            score = sum(len(f["t"]) for f in fr if f["c"] >= 0.5)
            if meilleur is None or score > meilleur[0]:
                meilleur = (score, fr, rot, imr)
            if score > 400:
                break  # page lisible dans ce sens
        for L in en_lignes(meilleur[1]):
            lignes.append(dict(L, page=i + 1, rot=meilleur[2]))
        images[i + 1] = meilleur[3]
    n = len(doc)
    doc.close()
    return lignes, images, n
