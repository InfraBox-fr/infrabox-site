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
# « 17avril 2026 » : jour collé au mois par l'OCR (Meyreuil, relecture du 15/12/2026) ; jamais la fin d'une année.
DATE_TXT = r"(?<!\d)(\d{1,2})\s?(?:er)?\s*(janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)\s+(\d{4})"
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
    # Articles AVANT l'en-tête (relecture du 15/12/2026 : PDF de Pertuis dont le texte donne le dispositif en premier,
    # puis le n°, l'objet et les visas) : l'article 1 manque après « ARRETE » mais figure plus haut ; on le reprend,
    # jusqu'au début de l'en-tête (n°, objet, « Le Maire », visas).
    if d and not re.search(r"(?:^|\n)\s*ART(?:ICLE|\.)\s*(?:1\b|1\s*er|premier)", dispo, re.I):
        m1 = re.search(r"(?:^|\n)\s*ART(?:ICLE|\.)\s*(?:1\b|1\s*er|premier)", t[:d.start()], re.I)
        if m1:
            avant = re.split(r"\n\s*(?:N\s*°|OBJET|Objet\s*:|Le Maire|LE MAIRE|VU\b|Vu\b)", t[m1.start():d.start()])[0]
            dispo = avant + "\n" + dispo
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


JOUR_SEM = r"(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?"
MOIS_N = r"(?:janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)"
# Plage dont le premier jour est elliptique (relecture du 15/12/2026) : « du 9 au 11 septembre 2022 », « du lundi 7 au
# vendredi 11 décembre », « du 30 novembre au 4 décembre 2026 », « du 07/12 au 11/12/2026 ». Mois et année du premier
# jour : ceux du second (l'année d'avant si le mois du premier est plus grand).
# Meyreuil : une heure peut suivre le premier jour (« à compter du mardi 2 septembre à 8h30 jusqu'au vendredi 5 septembre 2025 »).
_HEURE = r"(?:(?:à|dès|de)\s+\d{1,2}\s*h\s*\d{0,2}\s+)?"
PLAGE_ELLIPSE = (rf"\b(?:du|entre\s+le)\s+(?:{JOUR_SEM}\s+)?(\d{{1,2}})(?:er)?(?:\s+({MOIS_N}))?(?:\s+(\d{{4}}))?\s+(?:inclus\s+)?{_HEURE}"
                 rf"(?:au|et\s+le|jusqu'au)\s+(?:{JOUR_SEM}\s+)?(\d{{1,2}})(?:er)?\s+({MOIS_N})\s+(\d{{4}})")
PLAGE_ELLIPSE_NUM = (rf"\b(?:du|entre\s+le)\s+(?:{JOUR_SEM}\s+)?(\d{{1,2}})[/.](\d{{1,2}})(?:[/.](\d{{2,4}}))?\s+(?:inclus\s+)?"
                     rf"(?:au|et\s+le|jusqu'au)\s+(?:{JOUR_SEM}\s+)?(\d{{1,2}})[/.](\d{{1,2}})[/.](\d{{2,4}})")
# « entre le 15 et 19 décembre 2025 » : une plage, pas deux jours (correction faite après la mesure de l'épreuve)
PLAGE_ENTRE = (rf"\bentre\s+(?:le\s+)?(?:{JOUR_SEM}\s+)?(\d{{1,2}})(?:er)?(?:\s+({MOIS_N}))?(?:\s+(\d{{4}}))?\s+et\s+(?:le\s+)?"
               rf"(?:{JOUR_SEM}\s+)?(\d{{1,2}})(?:er)?\s+({MOIS_N})\s+(\d{{4}})")
# Jours cités en liste (relecture du 15/12/2026, 26.DST.982 : « les samedis 19 et 26 décembre 2026 ») : deux jours ou plus,
# séparés par « , », « et » ou « & », le dernier portant le mois et l'année ; un jour sans mois prend ceux du suivant.
_ITEM = rf"(?:{JOUR_SEM}\s+)?\d{{1,2}}(?:er)?(?:\s+{MOIS_N})?(?:\s+\d{{4}})?"
LISTE_JOURS = rf"\b(?:les|le|du|des)\s+{_ITEM}(?:\s*(?:,|\bet\b|&)\s*(?:(?:le|les)\s+)?{_ITEM})+"


def _jour(j, m, a):
    try:
        return datetime.date(int(a), m if isinstance(m, int) else MOIS[m.lower()], int(j)).isoformat()
    except Exception:
        return None


def _liste(span):
    """Jours d'une énumération « les 19 et 26 décembre 2026 » ; None si elle ne finit pas par un mois et une année."""
    items = re.findall(rf"(\d{{1,2}})(?:er)?(?:\s+({MOIS_N}))?(?:\s+(\d{{4}}))?", re.sub(rf"\b{JOUR_SEM}\b", " ", span, flags=re.I))
    if len(items) < 2 or not (items[-1][1] and items[-1][2]):
        return None
    out, mois, an = [], None, None
    for j, m, a in reversed(items):
        mois, an = (m or mois), (a or an)
        out.append(_jour(j, mois, an))
    return None if None in out else sorted(set(out))


def _plage_ellipse(m, numerique=False):
    j1, m1, a1, j2, m2, a2 = m.groups()
    if numerique:
        m1, m2 = int(m1), int(m2)
        a2 = int(a2) + (2000 if int(a2) < 100 else 0)
        a1 = (int(a1) + (2000 if int(a1) < 100 else 0)) if a1 else None
    else:
        m2 = MOIS[m2.lower()]
        m1 = MOIS[m1.lower()] if m1 else None
    m1 = m1 or m2
    a1 = a1 or (int(a2) if m1 <= m2 else int(a2) - 1)
    return _jour(j1, m1, a1), _jour(j2, m2, a2)


def dates_et_jours(x, union=False):
    """(début, fin, forme, jours) ; forme : « plage », « jours » (jours cités en liste : début = le premier, fin = le
    dernier), « à compter », « jour » ou None ; jours : la liste des jours cités, seulement pour « jours ».
    union : toutes les plages et listes du texte sont réunies (du premier jour au dernier) au lieu de garder la première ;
    pour l'objet seulement (« Marché de Noël du 4 au 20 décembre ; mesures préparatoires du 30 novembre au 24 décembre »)."""
    d = re.sub(r"\s+", " ", x)
    d = re.sub(rf"(?:en date du|du|le)\s+{DATE}(?=\s*(?:\)|,)?\s*(?:portant|donnant|relati|approuvant|qui abroge|par laquelle))", " ", d, flags=re.I)
    d = re.sub(rf"(?:arr[êe]t[ée]|délibération)\s+(?:n\s*°\s*)?[\w./-]+\s+(?:en date\s+)?du\s+{DATE}", " ", d, flags=re.I)
    # Mentions administratives (envoi au contrôle de légalité, publication, signature) : ce ne sont pas des dates d'effet.
    # « Requ », « Regu », « Recu » : lectures OCR de « Reçu » (relecture du 15/12/2026).
    d = re.sub(rf"(?:envoy[ée]e?|re[çcq]ue?|regue?|transmise?|d[ée]pos[ée]e?)\s+(?:en|à la)\s+(?:sous-)?pr[ée]fecture\s+le\s+{DATE}"
               rf"|(?:publi[ée]e?|affich[ée]e?|mise? en ligne|certifi[ée]e? exécutoire|sign[ée]e?)\b[^.\n]{{0,40}}?\ble\s+{DATE}"
               rf"|fait\s+à\s+[^,.\n]{{1,40}}?,?\s+le\s+{DATE}", " ", d, flags=re.I)
    # Plages et listes : la première dans le texte l'emporte.
    cands = []
    for m in re.finditer(rf"{DATE}.{{0,60}}?(\bau|jusqu'au|jusqu'à|et le|au plus tard le)\s+{DATE}", d, re.I):
        g = m.groups()
        a, b = date_iso(g[:6]), date_iso(g[7:13])
        # « le 19 décembre 2026 et le 26 décembre 2026 » : deux jours ; « entre le … et le … » : une plage
        if g[6].lower() == "et le" and not re.search(r"\bentre\s+(?:le\s+)?$", d[max(0, m.start() - 12):m.start()], re.I) and a and b:
            cands.append((m.start(), min(a, b), max(a, b), "jours", sorted({a, b})))
        else:
            cands.append((m.start(), a, b, "plage", []))
    for motif, num in ((PLAGE_ELLIPSE, False), (PLAGE_ELLIPSE_NUM, True), (PLAGE_ENTRE, False)):
        for m in re.finditer(motif, d, re.I):
            a, b = _plage_ellipse(m, num)
            if a and b and a <= b:
                cands.append((m.start(), a, b, "plage", []))
    for m in re.finditer(LISTE_JOURS, d, re.I):
        if re.search(r"\bentre\s*$", d[max(0, m.start() - 8):m.start()], re.I):
            continue
        js = _liste(m.group(0))
        if js and len(js) >= 2:
            cands.append((m.start(), js[0], js[-1], "jours", js))
    cands = [c for c in cands if c[1] and c[2]]
    if cands and union and len(cands) > 1:
        tous = [c for c in cands if c[3] == "plage"]
        if not tous:   # des listes seules : leurs jours réunis
            js = sorted({j for c in cands for j in c[4]})
            return js[0], js[-1], "jours", js
        return min(c[1] for c in cands), max(c[2] for c in cands), "plage", []
    if cands:
        _, a, b, forme, js = min(cands, key=lambda c: c[0])
        return a, b, forme, js
    # « ne pourra excéder 26 jours à compter du 17 mars 2025 » (Meyreuil, relecture du 15/12/2026) : le premier jour compte,
    # la fin est le 26e jour (11 avril), comme le dit la demande citée dans les considérants.
    m = re.search(rf"(?:excéder|durée\s+(?:maximale\s+)?d[e']|pendant)\s*(\d{{1,3}})\s+jours?\s+(?:consécutifs\s+|calendaires\s+)?"
                  rf"(?:à compter du|à partir du)\s+{DATE}", d, re.I)
    if m and date_iso(m.groups()[1:7]):
        a = date_iso(m.groups()[1:7])
        b = (datetime.date.fromisoformat(a) + datetime.timedelta(days=int(m.group(1)) - 1)).isoformat()
        return a, b, "plage", []
    m = re.search(rf"(?:à compter du|à partir du|dès le)\s+{DATE}", d, re.I)
    if m:
        return date_iso(m.groups()[:6]), None, "à compter", []
    m = re.search(rf"(?:\ble\b|journée du|autorisée)\s+{DATE}|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+(?:{DATE_NUM}|{DATE_TXT})", d, re.I)
    if m:
        g = list(m.groups())
        g = g[:6] if any(g[:6]) else g[6:12]
        x = date_iso(g)
        return x, x, "jour", []
    return None, None, None, []


def dates(x):
    """(début, fin, forme) ; forme : « plage », « jours », « à compter », « jour » ou None (voir dates_et_jours)."""
    return dates_et_jours(x)[:3]


# Les 12 familles de mesures du prototype (mêmes libellés que la page : js/regles.mjs).
MESURES = [
    # « le stationnement des véhicules sera interdit », « aucun stationnement ne sera autorisé » (Meyreuil, 15/12/2026)
    ("interdiction de stationner", r"stationnement(?:\s+des\s+véhicules|\s+de\s+tout\s+véhicule)?\s+(?:sera\s+|est\s+)?(?:strictement\s+)?interdit"
     r"|aucun\s+stationnement\s+ne\s+sera\s+(?:autorisé|toléré)|interdiction\s+de\s+station|stationnement\s+(?:interdit|gênant)"),
    ("stationnement réglementé", r"zones?\s+bleues?|stationnement\s+(?:limité|réservé|payant)|emplacements?\s+réservés?|places?\s+(?:PMR|réservées?)|(?:occuper|réserv\w*)\b[^.;]{0,80}?\bplaces?\s+de\s+stationnement|livraisons?|arrêt[- ]minute"),
    ("circulation interdite / fermeture", r"circulation\s+(?:sera\s+|est\s+)?(?:totalement\s+)?interdite|fermeture\s+(?:de\s+la\s+)?(?:voie|route|rue|à la circulation)|barrée|route\s+fermée|fermée\s+à\s+la\s+circulation|voie\s+fermée|est fermée|interdite?s?\s+à\s+(?:la\s+|toute\s+)?circulation"),
    ("circulation alternée", r"alternat|circulation\s+(?:sera\s+)?(?:provisoirement\s+)?alternée|feux\s+tricolores|piquets?\s+K10"),
    ("rétrécissement / restriction", r"rétrécissement|chaussée\s+rétrécie|neutralisation|circulation\s+(?:sera\s+|est\s+)?(?:provisoirement\s+)?(?:restreinte|réduite|perturbée)|largeur de la chaussée|léger\s+empiètement"),
    ("limitation de vitesse", r"vitesse\s+(?:sera\s+|est\s+)?limitée|limitation\s+de\s+(?:la\s+)?vitesse|\b(?:30|20|50|70)\s*km\s*/\s*h|zone\s+30|zone\s+de\s+rencontre"),
    ("sens unique / sens interdit", r"sens\s+unique|sens\s+interdit|mise\s+en\s+sens|double\s+sens\s+cyclable"),
    ("poids lourds / tonnage", r"tonnage|poids\s+lourds|\b\d+[,.]?\d*\s*(?:t|tonnes)\b|PTAC"),
    ("priorité / stop / cédez", r"\bSTOP\b|cédez[- ]le[- ]passage|priorité\s+(?:à|aux)|AB\s?[346]\b|chicanes?|écluses?"),
    ("déviation", r"déviation|dévié"),
    # pas « la circulation piétonne » (« aucune gêne à la circulation piétonne » d'une permission de voirie, 15/12/2026)
    ("piétonnisation / aire piétonne", r"piétonnisation|(?:aire|zone|rue|voie|secteur|espace|plateau)s?\s+piétonn(?:e|ier)s?"),
    ("interdiction de tourner", r"interdiction\s+de\s+tourner|tourne[- ]à[- ](?:gauche|droite)"),
]
FAMILLES = [n for n, _ in MESURES]


# Sujet coordonné (relecture du 15/12/2026, 26.DST.982) : « le stationnement et la circulation sont interdits » se lit
# comme deux phrases, « le stationnement est interdit ; la circulation est interdite », avant les motifs des familles.
COORDINATION = (r"\b(stationnement|circulation)\s+et\s+(?:le\s+|la\s+|du\s+|de\s+la\s+)?(stationnement|circulation)\s+"
                r"(?:sont|seront|restent|resteront|demeurent)\s+((?:\w+\s+){0,2}?)"
                r"(interdit|r[éèe]glement[ée]|altern[ée]|autoris[ée]|limit[ée])(?:e?s)?\b")


def developper(x):
    def un(m):
        a, b, adv, part = m.group(1), m.group(2), m.group(3) or "", m.group(4)
        acc = lambda w: part + ("e" if w.lower() == "circulation" and not part.endswith("e") else "")
        return f"{a} est {adv}{acc(a)} ; {b} est {adv}{acc(b)}"
    return re.sub(COORDINATION, un, x, flags=re.I)


# « La circulation est (sera provisoirement) réglementée » : formule d'en-tête, qui ne compte comme restriction que si
# l'acte ne détaille aucune autre mesure de circulation (relecture du 15/12/2026 : seule mesure d'un arrêté de défilé à
# Pertuis ; en-tête de 141 arrêtés de chantier de Meyreuil, qui détaillent ensuite alternat, vitesse…).
CIRCULATION_REGLEMENTEE = r"circulation\s+(?:sera\s+|est\s+)?(?:provisoirement\s+)?r[éèe]glement[ée]e"
_FAMILLES_CIRCULATION = {n for n, _ in MESURES} - {"interdiction de stationner", "stationnement réglementé"}


def mesures(x):
    x = developper(x)
    lues = [n for n, p in MESURES if re.search(p, x, re.I)]
    if not _FAMILLES_CIRCULATION & set(lues) and re.search(CIRCULATION_REGLEMENTEE, x, re.I):
        lues = [n for n, _ in MESURES if n in lues or n == "rétrécissement / restriction"]
    return lues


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


# Objets d'actes de police qui ne règlent ni la circulation ni le stationnement (relecture du 15/12/2026 : délégations
# de fonction qui citent « circulation » parmi les matières déléguées, chiens « circulant sur la voie publique », eau de
# la nappe, pigeons, dépôts de déchets…). L'objet suffit, sauf s'il parle aussi de stationnement, de circulation des
# véhicules, de travaux ou de chantier.
HORS_VOIRIE_OBJET = (r"d[ée]l[ée]gations?\s+(?:de\s+)?(?:fonction|signature)|\bchiens?\b|animaux|pigeons|nappe|usages?\s+de\s+l'eau|"
                     r"d[ée]chets|d[ée]p[oô]ts?\s+sauvages?|mendicit|alcool|nuisances?\s+sonores|\bbruit|"
                     # reprise de concessions au cimetière (Pertuis, revue des écarts hors population, 15/12/2026) ; pas
                     # « cimetière » seul : « Parking du Cimetière Paysager » est une voie (Meyreuil)
                     r"concessions?\s+fun[ée]raires?|reprise\s+de\s+concessions|police\s+(?:des\s+|du\s+)?cimeti[èe]res?")


def voirie(dispo, objet=""):
    """Faux pour un arrêté hors voirie (délégation, animaux, eau, bruit…) : objet d'un autre domaine, ou aucun mot de
    circulation ni de stationnement dans le dispositif. « voie publique » seul ne suffit plus (chiens, pigeons, déchets)."""
    if re.search(HORS_VOIRIE_OBJET, objet, re.I) and not re.search(
            r"stationnement|circulation\s+(?:des\s+|de\s+tous\s+)?(?:v[ée]hicules|routi[èe]re|automobile)|travaux|chantier|"
            r"r[ée]glementation\s+(?:provisoire\s+|temporaire\s+|permanente\s+)?de\s+la\s+circulation", objet, re.I):
        return False
    return bool(re.search(r"circulation|stationnement|stationner|chaussée|véhicules?|vitesse|sens unique|piéton|"
                          r"déviation|alternat|tonnage|poids lourds|trottoir|emprise|échafaudage|benne|travaux|sans issue", dispo, re.I))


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


# Localisation par points de repère d'une route départementale citée par un arrêté communal (brique PR des réseaux,
# branchée le 18/12/2026) : « sur la RD 7 du PR 12+300 au PR 12+800 », « RD 96, entre les PR 3+150 et 3+420 »,
# « route départementale n° 6 au PR 4+200 ». Seules les RD (et CD) : une route nationale ou une autoroute n'est pas de la
# compétence du maire. Le texte entre la route et les PR est court (130 signes) et ne doit pas citer une autre route ;
# une route citée juste avant (« RD58j et RD7n dites : … ») rend l'attribution des PR incertaine : rien n'est lu.
_PR_LOC = re.compile(
    r"\b(?:[Rr]oute\s+[Dd][ée]partementale|R\.?D\.?|C\.?D\.?)\s?(?:n\s?°\s?)?(?P<num>\d{1,4}[A-Za-z]?)\b"
    r"(?P<entre>[^\n]{0,130}?)\bP\.?R\.?\s?(?:n\s?°\s?)?(?P<p1>\d{1,3})\s?\+\s?(?P<d1>\d{1,4})\b"
    r"(?:\s*(?:\([^)]{0,20}\)\s*)?(?:au|à|a|et|jusqu'au|-)\s+(?:le\s+)?(?:P\.?R\.?\s?)?(?:n\s?°\s?)?(?P<p2>\d{1,3})\s?\+\s?(?P<d2>\d{1,4})\b)?")
_AUTRE_ROUTE = re.compile(r"\b(?:[Rr]oute|R\.?[DN]\.?|C\.?D\.?|[Aa]utoroute)\s?(?:n\s?°\s?)?\d", re.I)


def localisations_pr(x):
    """[{route: 'D7', debut: [12, 300], fin: [12, 800]}] : chaque RD citée avec ses PR (un seul PR : début = fin)."""
    t = re.sub(r"[ \t]+", " ", x or "")
    out, vus = [], set()
    for m in _PR_LOC.finditer(t):
        if _AUTRE_ROUTE.search(m.group("entre")):
            continue  # une autre route est citée entre la RD et le PR : le PR est peut-être le sien
        if _AUTRE_ROUTE.search(t[max(0, m.start() - 25):m.start()]):
            continue  # « RD58j et RD7n dites : … du PR 2+682 … » : liste de routes, à qui est le PR ? non lu
        deb = [int(m.group("p1")), int(m.group("d1"))]
        fin = [int(m.group("p2")), int(m.group("d2"))] if m.group("p2") else list(deb)
        k = ("D" + m.group("num").upper(), tuple(deb), tuple(fin))
        if k not in vus:
            vus.add(k)
            out.append({"route": k[0], "debut": deb, "fin": fin})
    return out


def texte_pr(loc):
    """Libellé publiable d'une localisation par PR : « du PR 12+300 au PR 12+800 » (ou « au PR 12+300 »)."""
    a, b = loc["debut"], loc["fin"]
    return "au PR %d+%03d" % tuple(a) if a == b else "du PR %d+%03d au PR %d+%03d" % (a[0], a[1], b[0], b[1])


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


# Cadre d'un acte (relecture du 15/12/2026) : « événement » quand l'objet parle d'un marché, d'une fête, d'une
# manifestation…, ou, si l'objet ne dit rien de ce que fait l'acte (travaux, livraison, tonnage…), le début du dispositif. Seul ce mot est publié,
# jamais l'objet (il peut nommer un demandeur). Les « marchés » publics ou de travaux n'en sont pas.
EVENEMENT = (r"\bmarch[ée]s?\b(?!\s+(?:arri[èe]re|avant))|brocante|vide[- ]greniers?|braderie|\bf[êe]tes?\b|festival|feux?\s+d'artifice|d[ée]fil[ée]|p[ée]goulade|"
             r"carnaval|corso|procession|c[ée]r[ée]monie|comm[ée]moration|concert|spectacle|animations?\b|manifestations?\b|"
             r"forum|foire|kermesse|\bvogue|f[ée]ria|course\s+(?:p[ée]destre|cycliste|à\s+pied|hippique)|marathon|\btrail\b|"
             r"randonn[ée]e|rassemblement|tournage|exposition|man[èe]ge|cirque|t[ée]l[ée]thon|\bbal\b|soir[ée]e\s+festive|"
             r"festivit[ée]s?|f[êe]te\s+foraine")
_PAS_EVENEMENT = (r"(?i)march[ée]s?\s+(?:publics?|de\s+travaux|à\s+bons?\s+de\s+commande|n\s*°)|"
                  r"(?:manifestations?|rassemblements?)\s+(?:et\s+rassemblements?\s+)?revendicati\w*")
# Un objet qui dit déjà ce que fait l'acte (travaux, livraison, tonnage…) : le dispositif n'est pas consulté.
_OBJET_PARLANT = r"travaux|chantier|livraison|tonnage|d[ée]rogation|d[ée]m[ée]nagement|emm[ée]nagement|[ée]chafaudage|benne|r[ée]seau"


# Permission de voirie (relecture du 15/12/2026, Meyreuil : 37 des 46 arrêtés « sans mesure » de la moitié de réglage) :
# autorisation d'occuper le domaine public ou d'y faire des travaux (raccordement, coffret, accès, échafaudage, grue…),
# qui le plus souvent renvoie à un arrêté de circulation à part. Le relevé n'y lit aucune mesure parce qu'il n'y en a pas.
PERMISSION_OBJET = (r"occupation\s+(?:temporaire\s+)?du\s+domaine\s+public|autorisation\s+de\s+voirie|permission\s+de\s+voirie|"
                    r"permis\s+de\s+stationnement|autorisation\s+d'(?:installation|occupation|occuper)|"
                    r"autorisation\s+de\s+(?:montage|mise\s+en\s+service|travaux|raccordement|branchement)")
PERMISSION_DISPO = (r"permission\s+de\s+voirie|autoris[ée]e?\s+à\s+occuper\s+le\s+domaine\s+public|autorisation\s+d'occuper\s+le\s+domaine\s+public|"
                    r"devra\s+obtenir\s+un\s+arrêté\s+de\s+circulation")


def cadre(objet, dispo):
    """« événement » (marché, fête, manifestation… ; voir EVENEMENT), sinon « permission de voirie » (voir
    PERMISSION_OBJET), sinon None. Seul ce mot est publié, jamais l'objet (il peut nommer un demandeur)."""
    o = re.sub(_PAS_EVENEMENT, " ", objet)
    if re.search(EVENEMENT, o, re.I):
        return "événement"
    # pas de repli sur le dispositif quand l'objet écarte lui-même l'événement (« interdiction des manifestations
    # revendicatives », 22.DAJC.458 : correction faite APRÈS la mesure de l'épreuve, sur un arrêté du réglage)
    if (not re.search(_OBJET_PARLANT, o, re.I) and not re.search(_PAS_EVENEMENT, objet)
            and re.search(EVENEMENT, re.sub(_PAS_EVENEMENT, " ", dispo[:600]), re.I)):
        return "événement"
    if re.search(PERMISSION_OBJET, objet, re.I) or re.search(PERMISSION_DISPO, dispo, re.I):
        return "permission de voirie"
    return None


def type_arrete(objet, dispo, deb, fin):
    o = objet.lower()
    if "permanent" in o: return "permanent"
    if re.search(r"temporaire|provisoire", o): return "temporaire"
    # « les arrêts temporaires sont autorisés » (règlement d'une zone piétonne) ne fait pas un acte temporaire
    if re.search(r"\b(?:temporaire|provisoire)", re.sub(r"(?i)arr[êe]ts?\s+temporaires?", " ", dispo[:1500]), re.I): return "temporaire"
    if fin: return "temporaire"
    if re.search(r"permanent|jusqu'à nouvel ordre", dispo, re.I) or deb: return "permanent"
    if re.search(r"réglement|création|instaur|institu|zone bleue", objet + dispo[:800], re.I): return "permanent"
    return "inconnu"


def extraire(texte):
    """Champs d'un arrêté à partir de son texte. Ne renvoie jamais le titre, l'objet ni les considérants."""
    t = normaliser(texte)
    objet, dispo = decouper(t)
    deb, fin, forme, js = dates_et_jours(objet, union=True)
    if not deb or forme == "jour":
        d2 = dates_et_jours(dispo)
        if d2[0]:
            deb, fin, forme, js = d2
    z = objet + "\n" + dispo
    return {"numero": numero(t), "type": type_arrete(objet, dispo, deb, fin), "debut": deb, "fin": fin, "jours": js,
            "cadre": cadre(objet, dispo),
            "mesures": mesures(z), "valeurs": valeurs(dispo), "voies": voies(z), "troncons": [], "pr": localisations_pr(z),
            "portee": portee(dispo), "abroge": abroges(dispo), "voirie": voirie(dispo, objet)}


def depuis_titre(titre, categorie=""):
    """Repli pour un scan sans OCR : on ne lit que le titre de la liste (jamais écrit en sortie)."""
    t = normaliser(titre or "")
    deb, fin, _, js = dates_et_jours(t)
    typ = "permanent" if "permanent" in categorie else ("temporaire" if "temporaire" in categorie else "inconnu")
    m = re.search(r"\b(\d{2})\s?\.?\s?(D[A-Z]{1,4})\s?\.?\s?(\d{2,5})", t[:30])
    return {"numero": f"{m.group(1)}.{m.group(2)}.{m.group(3)}" if m else None, "type": typ, "debut": deb, "fin": fin,
            "jours": js, "cadre": cadre(t, ""),
            "mesures": mesures(t), "valeurs": valeurs(t), "voies": voies(t), "troncons": [], "portee": "voie", "abroge": [], "voirie": True}


def cle_num(n):
    return re.sub(r"[^0-9A-Z]", "", (n or "").upper())
