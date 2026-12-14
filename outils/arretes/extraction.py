"""Extraction à règles des champs d'un arrêté de voirie ou de circulation, sans modèle de langage.

Reprise des règles du prototype de l'équipe (epreuve/releve_arretes.py du 12/12/2026, complétées par la variante OCR
du 14/12/2026 : n° de Meyreuil et de Rousset, « ARRETONS », coupe à « Pour extrait conforme », mots qui arrêtent un
nom de voie, alternat « provisoirement »). Ajouts du module :
  - les valeurs d'une mesure (vitesse en km/h, tonnage en t, sens unique ou double sens), pour les règles R3, R4, R11 ;
  - un filtre « hors voirie » (aucun mot de circulation ni de stationnement dans le dispositif : délégations,
    animaux, eau…), recommandé par le bilan OCR ;
  - la normalisation « No / N9 » → « N° » des lectures OCR.
Aucune fonction ne renvoie le titre, l'objet ni les considérants : ils citent souvent le demandeur.
"""
import datetime
import re
import unicodedata

MOIS = {m: i + 1 for i, m in enumerate("janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split())}
MOIS.update({"fevrier": 2, "aout": 8, "decembre": 12})
DATE_NUM = r"(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})"
DATE_TXT = r"(\d{1,2})\s?(?:er)?\s+(janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)\s+(\d{4})"
DATE = rf"(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+)?(?:{DATE_NUM}|{DATE_TXT})"


def normaliser(t):
    t = unicodedata.normalize("NFKC", t).replace(" ", " ").replace("’", "'").replace("\f", "\n")
    lignes = []
    for ligne in t.split("\n"):
        jet = ligne.split(" ")
        if len(jet) > 8 and sum(len(x) == 1 for x in jet) / len(jet) > 0.6:  # texte espacé lettre à lettre
            ligne = re.sub(r"(?<=\S) (?=\S)", "", re.sub(r"  +", "  ", ligne)).replace("  ", " ")
        lignes.append(ligne)
    t = "\n".join(lignes)
    if re.search(r"\b(?:réglementa|sta|circula|déléga|collec) (?:on|vit)", t):  # ligature « ti » perdue
        t = re.sub(r"(?<=[a-zéèêàâîôûç]) (?=(?:on|ons|onn\w*|ve|ves|vit\w*|cle|cles|que|ques|f|fs)\b|onn)", "ti", t)
    t = re.sub(r"\bN[o9](?=\s?\d)", "N°", t)  # lecture OCR de « N° »
    return t


def decouper(t):
    """(objet, dispositif). L'objet ne sert qu'aux règles : il n'est jamais écrit en sortie."""
    m = re.search(r"(?:OBJET|Objet)\s*:?\s*(.{10,600}?)(?:\n\s*\n|\bLe Maire\b|\bLE MAIRE\b|\bNous\b|\bVu\b|\bVU\b)", t, re.S)
    objet = m.group(1) if m else ""
    if not objet:
        m = re.search(r"((?:Portant|portant|Réglementation|REGLEMENTATION)\b.{10,300}?)\n\s*\n", t, re.S)
        objet = m.group(1) if m else t[:400]
    d = (re.search(r"\n\s*(?:ARR[ÊEÉ]T[EÉ]|A\s?R\s?R\s?[ÊE]\s?T\s?E|ARR[ÊE]TONS)\s*:?\s*\n", t)
         or re.search(r"\bARR[ÊE]TONS\b|\bARR[ÊE]TE\b\s*:?", t))
    dispo = t[d.end():] if d else t
    dispo = re.split(r"\bFait\s+(?:à|en)\s|\bPour extrait conforme|\bOriginal du présent arrêté", dispo)[0]
    dispo = re.split(r"\n\s*ARTICLE\s*\d+\s*[–:-]?\s*(?:Recours|Ex[ée]cution|Sanctions|Publicit)", dispo, flags=re.I)[0]
    return re.sub(r"\s+", " ", objet).strip(), dispo


def date_iso(g):
    try:
        if g[0]:
            j, m, a = int(g[0]), int(g[1]), int(g[2])
            a += 2000 if a < 100 else 0
        else:
            j, m, a = int(g[3]), MOIS[g[4].lower()], int(g[5])
        return datetime.date(a, m, j).isoformat()
    except Exception:
        return None


def dates(x):
    """(début, fin, forme) ; forme : « plage », « à compter », « jour » ou None."""
    d = re.sub(r"\s+", " ", x)
    d = re.sub(rf"(?:en date du|du|le)\s+{DATE}(?=\s*(?:\)|,)?\s*(?:portant|donnant|relati|approuvant|qui abroge|par laquelle))", " ", d, flags=re.I)
    d = re.sub(rf"(?:arr[êe]t[ée]|délibération)\s+(?:n\s*°\s*)?[\w./-]+\s+(?:en date\s+)?du\s+{DATE}", " ", d, flags=re.I)
    # Mentions administratives (envoi au contrôle de légalité, publication, signature) : ce ne sont pas des dates d'effet.
    d = re.sub(rf"(?:envoy[ée]e?|re[çc]ue?|transmise?|d[ée]pos[ée]e?)\s+(?:en|à la)\s+(?:sous-)?pr[ée]fecture\s+le\s+{DATE}"
               rf"|(?:publi[ée]e?|affich[ée]e?|mise? en ligne|certifi[ée]e? exécutoire|sign[ée]e?)\b[^.\n]{{0,40}}?\ble\s+{DATE}"
               rf"|fait\s+à\s+[^,.\n]{{1,40}}?,?\s+le\s+{DATE}", " ", d, flags=re.I)
    m = re.search(rf"{DATE}.{{0,60}}?(?:\bau|jusqu'au|jusqu'à|et le)\s+{DATE}", d, re.I)
    if m:
        return date_iso(m.groups()[:6]), date_iso(m.groups()[6:12]), "plage"
    m = re.search(rf"(?:à compter du|à partir du|dès le)\s+{DATE}", d, re.I)
    if m:
        return date_iso(m.groups()[:6]), None, "à compter"
    m = re.search(rf"(?:\ble\b|journée du|autorisée)\s+{DATE}|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+(?:{DATE_NUM}|{DATE_TXT})", d, re.I)
    if m:
        g = list(m.groups())
        g = g[:6] if any(g[:6]) else g[6:12]
        x = date_iso(g)
        return x, x, "jour"
    return None, None, None


# Les 12 familles de mesures du prototype (mêmes libellés que la page : js/regles.mjs).
MESURES = [
    ("interdiction de stationner", r"stationnement\s+(?:sera\s+|est\s+)?(?:strictement\s+)?interdit|interdiction\s+de\s+station|stationnement\s+(?:interdit|gênant)"),
    ("stationnement réglementé", r"zone bleue|stationnement\s+(?:limité|réservé|payant)|emplacements?\s+réservés?|places?\s+(?:PMR|réservées?)|livraisons?|arrêt[- ]minute"),
    ("circulation interdite / fermeture", r"circulation\s+(?:sera\s+|est\s+)?(?:totalement\s+)?interdite|fermeture\s+(?:de\s+la\s+)?(?:voie|route|rue|à la circulation)|barrée|route\s+fermée|fermée\s+à\s+la\s+circulation|voie\s+fermée|est fermée"),
    ("circulation alternée", r"alternat|circulation\s+(?:sera\s+)?(?:provisoirement\s+)?alternée|feux\s+tricolores|piquets?\s+K10"),
    ("rétrécissement / restriction", r"rétrécissement|chaussée\s+rétrécie|neutralisation|circulation\s+(?:sera\s+)?(?:restreinte|réduite|perturbée|réglementée)|largeur de la chaussée|léger\s+empiètement"),
    ("limitation de vitesse", r"vitesse\s+(?:sera\s+|est\s+)?limitée|limitation\s+de\s+(?:la\s+)?vitesse|\b(?:30|20|50|70)\s*km\s*/\s*h|zone\s+30|zone\s+de\s+rencontre"),
    ("sens unique / sens interdit", r"sens\s+unique|sens\s+interdit|mise\s+en\s+sens|double\s+sens\s+cyclable"),
    ("poids lourds / tonnage", r"tonnage|poids\s+lourds|\b\d+[,.]?\d*\s*(?:t|tonnes)\b|PTAC"),
    ("priorité / stop / cédez", r"\bSTOP\b|cédez[- ]le[- ]passage|priorité\s+(?:à|aux)|AB\s?[346]\b|chicanes?|écluses?"),
    ("déviation", r"déviation|dévié"),
    ("piétonnisation / aire piétonne", r"piéton(?:ne|nisation)|aire\s+piétonne"),
    ("interdiction de tourner", r"interdiction\s+de\s+tourner|tourne[- ]à[- ](?:gauche|droite)"),
]
FAMILLES = [n for n, _ in MESURES]


def mesures(x):
    return [n for n, p in MESURES if re.search(p, x, re.I)]


def valeurs(x):
    """Valeurs portées par les mesures : vitesses (km/h), tonnages (t), sens (« unique », « double »)."""
    t = re.sub(r"\s+", " ", x)
    v = sorted({int(a) for a in re.findall(r"\b(10|15|20|30|40|50|60|70|80|90)\s*km\s*/\s*h", t, re.I)})
    v += [30] if re.search(r"zone\s+30", t, re.I) and 30 not in v else []
    v += [20] if re.search(r"zone\s+de\s+rencontre", t, re.I) and 20 not in v else []
    ton = sorted({float(a.replace(",", ".")) for a in re.findall(r"\b(\d{1,2}(?:[,.]\d)?)\s*(?:t|tonnes)\b", t, re.I)
                  if 0 < float(a.replace(",", ".")) <= 44})
    sens = []
    if re.search(r"(?<!double )sens\s+unique|mise\s+en\s+sens\s+unique", t, re.I):
        sens.append("unique")
    if re.search(r"(?:mise\s+(?:à|en)\s+)?double\s+sens(?!\s+cyclable)|deux\s+sens\s+de\s+circulation", t, re.I):
        sens.append("double")
    out = {}
    if v: out["vitesse_kmh"] = sorted(set(v))
    if ton: out["tonnage_t"] = ton
    if sens: out["sens"] = sens
    return out


def voirie(dispo):
    """Faux pour un arrêté hors voirie (délégation, animaux, eau, bruit…) : aucun mot de circulation ni de stationnement."""
    return bool(re.search(r"circulation|stationnement|stationner|chaussée|véhicules?|vitesse|voie publique|sens unique|piéton|"
                          r"déviation|alternat|tonnage|poids lourds|trottoir|emprise|échafaudage|benne|travaux", dispo, re.I))


TYPES_VOIE = r"(?i:rue|ruelle|avenue|av\.|boulevard|bd|chemin|ch\.|route|impasse|allées?|place|placette|cours|quai|traverse|montée|lotissement|rond-point|giratoire|square|passage|esplanade|parking|promenade|faubourg|carrefour|véloroute|veloroute)"
PART = r"(?:(?i:de|du|des|la|le|les|saint|sainte|st|ste)\s|(?i:l|d)')"
MAJ = (r"(?:(?!ARTICLE\b|Article\b|VU\b|Vu\b|Commune\b|Département\b|Canton\b|Motif\b|MEYREUIL\b|ROUSSET\b|PERTUIS\b|Cette\b|CONSID|"
       r"Considérant|Samedi|Dimanche|Lundi|Mardi|Mercredi|Jeudi|Vendredi|À\b|Chicane|L'|Afin|Ils\b|Les\b|Le\b|La\b|Madame|Monsieur|"
       r"Mme\b|Mr\b|M\.|(?i:rue|ruelle|avenue|boulevard|chemin|route|impasse|allées?|place|placette|cours|quai|traverse|montée|parking|"
       r"square|passage)\b)[A-ZÉÈÊÀÂÎÔÛÇ][\w'-]*|\d{1,2}(?:er)?(?=\s(?:[A-ZÉ]|janvier|février|mars|avril|mai|juin|juillet|août|"
       r"septembre|octobre|novembre|décembre)))")
NOM = rf"(?:{PART})*{MAJ}(?:\s(?:{PART})*{MAJ})*"

ABREV = {"av": "avenue", "bd": "boulevard", "ch": "chemin", "che": "chemin", "r": "rue", "rle": "ruelle", "rpt": "rondpoint",
         "imp": "impasse", "pl": "place", "rte": "route", "all": "allee", "trav": "traverse", "crs": "cours", "fg": "faubourg",
         "sq": "square", "mte": "montee", "rd": "route departementale"}


def cle(v):
    """Clé de rapprochement d'un nom de voie (même calcul que la page : js/regles.mjs, cleVoie)."""
    k = unicodedata.normalize("NFKD", (v or "").lower()).encode("ascii", "ignore").decode()
    k = re.sub(r"rond[- ]point", "rondpoint", k)
    k = re.sub(r"[^a-z0-9 ]", " ", k)
    w = [ABREV.get(x, x) for x in k.split()]
    return " ".join(x for x in w if x not in ("de", "du", "des", "la", "le", "les", "l", "d", "st", "saint", "ste", "sainte"))


def voies(x):
    t = re.sub(r"\s+", " ", x)
    out = []
    for m in re.finditer(r"\b(?:[Rr]oute [Dd]épartementale|RD|R\.D\.|CD|[Rr]oute [Nn]ationale|RN)\s?n?°?\s?(\d{1,4}[a-z]?)\b", t):
        nat = "ationale" in m.group(0) or m.group(0).upper().startswith("RN")
        out.append(("RN " if nat else "RD ") + m.group(1).upper())
    for m in re.finditer(rf"\b({TYPES_VOIE})\s({NOM})", t):
        if re.match(r"\s*,?\s*\d{5}\b", t[m.end():m.end() + 8]):
            continue  # adresse postale (siège d'une entreprise, mairie)
        if re.match(r"\s*L\s?\d{3}", m.group(2)):
            continue  # « route L325-1 » : un article du code de la route
        out.append(couper_numero(re.sub(r"\s+", " ", f"{m.group(1)} {m.group(2)}").strip()))
    vus, res = set(), []
    for v in out:
        k = cle(v)
        if k and k not in vus:
            vus.add(k)
            res.append(v)
    return res


# Aucun n° de maison n'est publié (revue du 14/12/2026) : « au droit du n° 24 » désigne souvent un domicile, et une place
# PMR devant un domicile laisse déduire une donnée de santé. On ne garde que la PORTÉE de la mesure, sans le n°.
EMPLACEMENT = r"(?:au droit|au niveau|en face|devant|face)\s+(?:du|au)?\s*(?:n\s*°|num[ée]ro)\s*\d"
PORTION = r"(?:entre|du|depuis)\s+(?:le\s+)?(?:n\s*°|num[ée]ro)\s*\d+\w?\s+(?:et|au|jusqu'au)\s+(?:le\s+)?(?:n\s*°|num[ée]ro)?\s*\d"


def portee(x):
    """« emplacement » (au droit d'un n°), « portion » (entre deux n°), sinon « voie ». Le n° lui-même n'est jamais rendu."""
    t = re.sub(r"\s+", " ", x)
    if re.search(EMPLACEMENT, t, re.I):
        return "emplacement"
    if re.search(PORTION, t, re.I):
        return "portion"
    return "voie"


def troncons(x):
    """Plus aucun tronçon tiré du texte d'un acte : ils portaient des n° de maison (voir `portee`)."""
    return []


_REPERES = re.compile(r"\b(?:RD|RN|D|N|A|PR|CD)\s?\d+(?:\s?\+\s?\d+)?\b|\b(?:19|20)\d{2}\b|\b\d+\s?(?:km|m)\b", re.I)


def sans_numero_de_maison(s):
    """Un libellé de tronçon publiable : aucun chiffre hors repères routiers (RD 7, PR 12+300), années et distances."""
    return s if s and not re.search(r"\d", _REPERES.sub(" ", s)) and not re.search(r"\bn\s*°|num[ée]ro", s, re.I) else None


MOIS_RE = r"(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)"


def couper_numero(nom):
    """« Boulevard Jules Ferry 1 Saint Domingue 8 » → « Boulevard Jules Ferry » : un nombre de 1 à 3 chiffres qui n'est
    pas suivi d'un mois (« Avenue du 8 Mai 1945 ») est un n° de maison ; le nom s'arrête avant."""
    m = re.search(rf"\s\d{{1,3}}\s?(?:bis|ter|[a-dA-D])?\b(?!\s*{MOIS_RE})", nom, re.I)
    return nom[:m.start()].strip(" ,-") if m else nom


NUM_ARR = r"(\d{2}\s?[./-]\s?[A-Z]{2,5}\s?[./-]?\s?\d{2,5}|\d{2}-A[TP]-\d{3,4}|\d{4}[/_-][A-Z_/-]*\d{2,5})"
# Phrases qui mettent fin à un acte antérieur : abrogation, « annule et remplace », « remplacé par le présent arrêté ».
ABROGE = (r"abrog\w*|annul\w*\s+et\s+remplac\w*|remplac\w*\s+(?:par\s+)?le\s+pr[ée]sent|"
          r"(?:est|sont)\s+(?:ainsi\s+)?remplac[ée]s?|cess\w*\s+de\s+produire")


def abroges(dispo):
    """N° des arrêtés abrogés ou remplacés : tous les n° de chaque phrase du dispositif qui abroge (une liste longue,
    coupée par des sauts de ligne, compte entière)."""
    t = re.sub(r"\s+", " ", dispo.replace("’", "'"))
    phrases = re.split(r"(?<=[a-zàâçéèêëîïôûù)\]])\.\s+(?=[A-ZÀÂÉÈ«])|\s(?=Article\s*\d)|\s(?=ARTICLE\s*\d)", t)
    out = []
    for ph in phrases:
        if not re.search(ABROGE, ph, re.I) or re.match(r"\s*(?:vu|consid[ée]rant)\b", ph, re.I):
            continue
        for a in re.findall(NUM_ARR, ph):
            a = re.sub(r"\s", "", a)
            a = re.sub(r"^(\d{2})[./-]?([A-Z]{2,5})[./-]?(\d{2,5})$", r"\1.\2.\3", a)  # « 21.DST 334 » → 21.DST.334
            if a not in out:
                out.append(a)
    return out


def numero(t):
    tete = t[:1500]
    for p in [r"\b(\d{2}\s?\.\s?D\s?[A-Z]{1,4}\s?\.\s?\d{2,5})\b", r"\b(\d{2}-A[TP]-\d{3,4})\b",
              r"\b(20\d{2}\s?/\s?ST\s?/\s?AR\s?/\s?\d{1,4})\b",  # Meyreuil
              r"\b(?:AR|ARR|N°)[\s.-]*(\d{1,4}\s?[-/]\s?20\d{2})\b",  # Rousset
              r"\b(AV\s?-?\s?\d{1,3}\s?-\s?20\d{2})\b",
              r"(?:arr[êe]t[ée]\s+(?:municipal\s+|temporaire\s+|permanent\s+)?|AR\s?)n\s*°\s*([A-Z0-9][\w/.-]{2,25})"]:
        m = re.search(p, tete, re.I)
        if m:
            return re.sub(r"\s", "", m.group(1))
    return None


def type_arrete(objet, dispo, deb, fin):
    o = objet.lower()
    if "permanent" in o: return "permanent"
    if re.search(r"temporaire|provisoire", o): return "temporaire"
    if re.search(r"\b(?:temporaire|provisoire)", dispo[:1500], re.I): return "temporaire"
    if fin: return "temporaire"
    if re.search(r"permanent|jusqu'à nouvel ordre", dispo, re.I) or deb: return "permanent"
    if re.search(r"réglement|création|instaur|institu|zone bleue", objet + dispo[:800], re.I): return "permanent"
    return "inconnu"


def extraire(texte):
    """Champs d'un arrêté à partir de son texte. Ne renvoie jamais le titre, l'objet ni les considérants."""
    t = normaliser(texte)
    objet, dispo = decouper(t)
    deb, fin, forme = dates(objet)
    if not deb or forme == "jour":
        d2 = dates(dispo)
        if d2[0]:
            deb, fin, forme = d2
    z = objet + "\n" + dispo
    return {"numero": numero(t), "type": type_arrete(objet, dispo, deb, fin), "debut": deb, "fin": fin,
            "mesures": mesures(z), "valeurs": valeurs(dispo), "voies": voies(z), "troncons": [],
            "portee": portee(dispo), "abroge": abroges(dispo), "voirie": voirie(dispo)}


def depuis_titre(titre, categorie=""):
    """Repli pour un scan sans OCR : on ne lit que le titre de la liste (jamais écrit en sortie)."""
    t = normaliser(titre or "")
    deb, fin, _ = dates(t)
    typ = "permanent" if "permanent" in categorie else ("temporaire" if "temporaire" in categorie else "inconnu")
    m = re.search(r"\b(\d{2})\s?\.?\s?(D[A-Z]{1,4})\s?\.?\s?(\d{2,5})", t[:30])
    return {"numero": f"{m.group(1)}.{m.group(2)}.{m.group(3)}" if m else None, "type": typ, "debut": deb, "fin": fin,
            "mesures": mesures(t), "valeurs": valeurs(t), "voies": voies(t), "troncons": [], "portee": "voie", "abroge": [], "voirie": True}


def cle_num(n):
    return re.sub(r"[^0-9A-Z]", "", (n or "").upper())
