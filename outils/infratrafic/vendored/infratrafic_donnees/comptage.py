"""
comptage.py — comptages propres à une collectivité : du fichier du compteur
aux débits horaires du jour type, par sens (cahier des charges § 3.4,
source n° 2).

Une collectivité a souvent ses propres comptages : compteurs à tubes posés
une ou deux semaines, boucles électromagnétiques. Chaque logiciel de
compteur exporte à sa façon, en CSV ou en XLSX. Plutôt que d'imposer un
modèle de fichier, on lit les variantes courantes et l'on dit ce que l'on
a compris :

1. lire()        le fichier devient un Tableau, des lignes de cellules texte,
                 quel que soit le format : CSV (« ; », « , » ou tabulation ;
                 UTF-8 avec ou sans BOM, Windows-1252, UTF-16) ou XLSX ;
2. analyser()    trouve l'en-tête sous les lignes de titre, le rôle de chaque
                 colonne (date, heure, sens, débits tous véhicules, VL, PL,
                 part de PL), le pas de temps et la disposition — « large » :
                 une colonne par sens ; « long » : une ligne par période et
                 par sens —, puis cumule les débits de chaque heure de chaque
                 jour, sens par sens ;
3. Analyse.profil()  ramène un sens du fichier, ou la somme de plusieurs
                 (deux voies d'un même sens), au jour type par
                 agregation.profils_depuis_horaires : 24 débits horaires
                 moyens par type de jour et la part de PL de chaque heure.

Toute détection incertaine est dite dans les avertissements et se corrige
par des Reglages : ce que l'utilisateur impose l'emporte sur ce qui est
deviné. Python pur, sans Flask, comme le reste du paquet.

Règles détaillées et limites : documentation/04_donnees/comptages.md.
"""

import codecs
import csv
import io
import re
import unicodedata
import warnings
import zipfile
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from infratrafic_donnees.agregation import DEBIT_MAX, HEURES_MIN_PAR_JOUR, profils_depuis_horaires
from infratrafic_donnees.calendrier import type_jour as type_du_jour
from infratrafic_donnees.pivot import TYPES_JOUR, ProfilHoraire

# ══════════════════════════════════════════════════════════════════════
#  Vocabulaire
# ══════════════════════════════════════════════════════════════════════

ROLES: dict[str, str] = {
    "": "Ignorée",
    "horodatage": "Date et heure",
    "date": "Date",
    "heure": "Heure",
    "sens": "Sens (une ligne par sens)",
    "categorie": "Catégorie de véhicules (une ligne par catégorie)",
    "tv": "Débit tous véhicules",
    "vl": "Débit des véhicules légers",
    "pl": "Débit des poids lourds",
    "part_pl": "Part de poids lourds",
}
ROLES_TEMPS = ("horodatage", "date", "heure")
ROLES_DEBIT = ("tv", "vl", "pl", "part_pl")

CONVENTIONS: dict[str, str] = {
    "debut": "le début de la période",
    "fin": "la fin de la période",
}
UNITES: dict[str, str] = {
    "vehicules": "véhicules comptés pendant la période",
    "debit_horaire": "débits en véh/h (moyenne sur l'heure)",
}
ORDRES_DATE: dict[str, str] = {
    "jma": "jour/mois/année (14/05/2026)",
    "mja": "mois/jour/année (05/14/2026)",
}
DOUBLONS: dict[str, str] = {
    "additionner": "additionner leurs valeurs (plusieurs voies d'un même sens)",
    "derniere": "garder la dernière valeur (lignes répétées par erreur)",
}

# Le pas doit diviser l'heure : une heure se reconstitue alors en cumulant
# un nombre entier de périodes.
PAS_POSSIBLES = (1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60)

# Garde-fous : l'application limite le dépôt à 2 Mo, mais un classeur XLSX
# est une archive compressée, et ce module peut servir ailleurs.
LIGNES_MAX = 300_000
COLONNES_MAX = 200
TAILLE_XLSX_DEPLIEE_MAX = 80 * 1024 * 1024

# Date fictive des fichiers sans date (une journée type déjà calculée).
JOUR_FICTIF = date(2001, 1, 1)


class FichierIllisible(ValueError):
    """Fichier qu'aucune lecture n'exploite ; le message dit pourquoi et que
    faire."""


# ══════════════════════════════════════════════════════════════════════
#  1. Lecture : du fichier à un tableau de cellules texte
# ══════════════════════════════════════════════════════════════════════

@dataclass
class Tableau:
    """Contenu d'un fichier, ramené à des lignes de cellules texte. Un CSV a
    une seule feuille, sans nom ; un classeur, une par feuille de calcul."""
    nom: str
    format: str                                     # « csv » ou « xlsx »
    feuilles: list[tuple[str, list[list[str]]]]
    encodage: str = ""
    separateur: str = ""

    def en_dict(self) -> dict:
        return {"nom": self.nom, "format": self.format, "encodage": self.encodage,
                "separateur": self.separateur,
                "feuilles": [[nom, lignes] for nom, lignes in self.feuilles]}

    @classmethod
    def depuis_dict(cls, d: dict) -> "Tableau":
        try:
            feuilles = [(str(nom), [[str(c) for c in ligne] for ligne in lignes])
                        for nom, lignes in d["feuilles"]]
            return cls(nom=str(d.get("nom", "")), format=str(d.get("format", "")),
                       feuilles=feuilles, encodage=str(d.get("encodage", "")),
                       separateur=str(d.get("separateur", "")))
        except (KeyError, TypeError, ValueError) as exc:
            raise FichierIllisible("Aperçu illisible : déposez de nouveau le fichier.") from exc


def lire(contenu: bytes, nom: str = "") -> Tableau:
    """Lit un fichier de comptage, CSV ou XLSX, reconnu à son contenu plutôt
    qu'à son extension (un export « .xls » est souvent un CSV)."""
    if not contenu:
        raise FichierIllisible("Le fichier est vide.")
    if contenu.startswith(b"PK\x03\x04"):
        return _lire_xlsx(contenu, nom)
    if contenu.startswith(b"\xd0\xcf\x11\xe0"):
        raise FichierIllisible("Classeur Excel 97-2003 (.xls) : enregistrez-le au format .xlsx "
                               "ou .csv depuis votre tableur, puis déposez-le de nouveau.")
    if contenu.startswith(b"%PDF"):
        raise FichierIllisible("Un PDF ne se lit pas : exportez le comptage en CSV ou en XLSX "
                               "depuis le logiciel du compteur.")
    return _lire_csv(contenu, nom)


def _rogner(lignes: list[list[str]]) -> list[list[str]]:
    """Retire les cellules vides en fin de ligne et les lignes vides finales."""
    for ligne in lignes:
        while ligne and not ligne[-1]:
            ligne.pop()
    while lignes and not lignes[-1]:
        lignes.pop()
    return lignes


def _decoder(contenu: bytes) -> tuple[str, str]:
    if contenu.startswith(codecs.BOM_UTF8):
        return contenu[3:].decode("utf-8", errors="replace"), "UTF-8 avec BOM"
    if contenu.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return contenu.decode("utf-16", errors="replace"), "UTF-16"
    debut = contenu[:4000]
    if b"\x00" in debut:
        # UTF-16 sans BOM (export « texte Unicode » de certains tableurs).
        pairs, impairs = debut[0::2].count(0), debut[1::2].count(0)
        if max(pairs, impairs) > len(debut) / 4:
            sorte = "utf-16-le" if impairs > pairs else "utf-16-be"
            return contenu.decode(sorte, errors="replace"), "UTF-16"
        raise FichierIllisible("Fichier binaire : ni CSV ni XLSX.")
    try:
        return contenu.decode("utf-8"), "UTF-8"
    except UnicodeDecodeError:
        pass
    try:
        return contenu.decode("cp1252"), "Windows-1252"
    except UnicodeDecodeError:
        return contenu.decode("latin-1"), "ISO-8859-1"


_RE_SEP_EXCEL = re.compile(r"^\s*sep\s*=\s*(.)\s*$", re.I)


def _separateur(lignes: list[str]) -> str:
    """Le séparateur qui explique le plus de coupures régulières : nombre de
    lignes découpées en un même nombre de champs, fois ce nombre moins un.
    Dans un fichier à « ; » et virgule décimale, la virgule découpe aussi
    chaque ligne régulièrement, mais en moins de champs (une valeur au plus
    par colonne de nombres). À égalité, « ; », puis la tabulation."""
    meilleur, score_max = ";", None
    for rang, sep in enumerate((";", "\t", ",", "|")):
        largeurs = Counter(len(r) for r in csv.reader(lignes, delimiter=sep) if len(r) > 1)
        if not largeurs:
            continue
        largeur, nombre = largeurs.most_common(1)[0]
        score = (nombre * (largeur - 1), -rang)
        if score_max is None or score > score_max:
            meilleur, score_max = sep, score
    return meilleur


def _lire_csv(contenu: bytes, nom: str) -> Tableau:
    texte, encodage = _decoder(contenu)
    controles = sum(1 for c in texte[:20000] if ord(c) < 32 and c not in "\t\r\n")
    if controles > len(texte[:20000]) / 100:
        raise FichierIllisible("Fichier binaire : ni CSV ni XLSX.")
    premieres = [l for l in texte.splitlines()[:400] if l.strip()]
    if not premieres:
        raise FichierIllisible("Le fichier est vide.")
    sep_excel = _RE_SEP_EXCEL.match(premieres[0])
    sep = sep_excel.group(1) if sep_excel else _separateur(premieres)
    try:
        lignes = []
        for n, ligne in enumerate(csv.reader(io.StringIO(texte, newline=""), delimiter=sep)):
            if n >= LIGNES_MAX:
                raise FichierIllisible(f"Plus de {LIGNES_MAX:,} lignes : ne gardez que la période "
                                       "utile, deux semaines suffisent.".replace(",", " "))
            lignes.append([c.strip() for c in ligne[:COLONNES_MAX]])
    except csv.Error as exc:
        raise FichierIllisible(f"CSV illisible : {exc}.") from exc
    if sep_excel:
        # Première ligne « sep=; » écrite par certains tableurs : à sauter.
        for i, ligne in enumerate(lignes):
            if any(ligne):
                lignes[i] = []
                break
    nom_sep = {";": "point-virgule", ",": "virgule", "\t": "tabulation", "|": "barre verticale"}
    return Tableau(nom=nom, format="csv", feuilles=[("", _rogner(lignes))], encodage=encodage,
                   separateur=nom_sep.get(sep, sep))


def _texte_xlsx(v) -> str:
    """Cellule de classeur → texte, dates en ISO. Une date-heure à minuit
    s'écrit comme une date seule : une colonne de dates reste une colonne de
    dates, et l'heure 00:00 d'un horodatage se relit comme minuit."""
    if v is None:
        return ""
    if isinstance(v, datetime):
        if v.microsecond:
            v = (v + timedelta(microseconds=500_000)).replace(microsecond=0)
        if v.time() == time(0):
            return v.date().isoformat()
        return v.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, time):
        secondes = round(v.hour * 3600 + v.minute * 60 + v.second + v.microsecond / 1e6)
        return f"{secondes // 3600:02d}:{secondes % 3600 // 60:02d}:{secondes % 60:02d}"
    if isinstance(v, timedelta):
        secondes = round(v.total_seconds())
        return f"{secondes // 3600:02d}:{secondes % 3600 // 60:02d}:{secondes % 60:02d}"
    if isinstance(v, bool):
        return str(int(v))
    if isinstance(v, (int, float)):
        return str(int(v)) if float(v).is_integer() else repr(float(v))
    return str(v).strip()


def _lire_xlsx(contenu: bytes, nom: str) -> Tableau:
    try:
        with zipfile.ZipFile(io.BytesIO(contenu)) as archive:
            noms = set(archive.namelist())
            if "xl/workbook.xml" not in noms:
                if "content.xml" in noms:
                    raise FichierIllisible("Classeur OpenDocument (.ods) : enregistrez-le au format "
                                           ".xlsx ou .csv, puis déposez-le de nouveau.")
                raise FichierIllisible("Archive ZIP qui n'est pas un classeur XLSX.")
            if sum(i.file_size for i in archive.infolist()) > TAILLE_XLSX_DEPLIEE_MAX:
                raise FichierIllisible("Classeur trop volumineux une fois décompressé : ne gardez que "
                                       "la feuille du comptage, sur la période utile.")
    except zipfile.BadZipFile as exc:
        raise FichierIllisible("Classeur XLSX endommagé.") from exc

    import openpyxl     # import tardif : seul le XLSX en a besoin

    vide: list[str] = []
    feuilles = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            classeur = openpyxl.load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
        except Exception as exc:                            # noqa: BLE001
            raise FichierIllisible(f"Classeur XLSX illisible ({type(exc).__name__}).") from exc
        try:
            lues = 0
            for ws in classeur.worksheets:
                # Les dimensions déclarées sont parfois fausses : on lit les
                # lignes telles qu'elles sont.
                ws.reset_dimensions()
                lignes = []
                for valeurs in ws.iter_rows(values_only=True):
                    lues += 1
                    if lues > LIGNES_MAX:
                        raise FichierIllisible(
                            f"Plus de {LIGNES_MAX:,} lignes : ne gardez que la feuille du comptage, "
                            "sur la période utile.".replace(",", " "))
                    cellules = [_texte_xlsx(v) for v in valeurs[:COLONNES_MAX]]
                    lignes.append(cellules if any(cellules) else vide)
                feuilles.append((ws.title, _rogner([list(l) for l in lignes])))
        except FichierIllisible:
            raise
        except Exception as exc:                            # noqa: BLE001
            raise FichierIllisible(f"Classeur XLSX illisible ({type(exc).__name__}).") from exc
        finally:
            classeur.close()
    if not feuilles:
        raise FichierIllisible("Le classeur ne contient aucune feuille de calcul.")
    return Tableau(nom=nom, format="xlsx", feuilles=feuilles)


# ══════════════════════════════════════════════════════════════════════
#  2. Cellules : nombres, dates, heures
# ══════════════════════════════════════════════════════════════════════

_ESPACES = str.maketrans({" ": " ", " ": " ", " ": " ", "\t": " "})
VALEURS_ABSENTES = {"", "-", "--", "—", "–", "na", "n/a", "nd", "n.d.", "n.d", "#n/a", "#na",
                    "null", "none", "nan", "x", "?", "#valeur!", "#value!", "#ref!", "#div/0!"}
_RE_NOMBRE = re.compile(r"^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$")


def lire_nombre(texte: str) -> float | None:
    """« 1 234 », « 12,5 », « 12.5 », « 1.234,5 », « 6,5 % » ; None si absent
    ou illisible."""
    if texte.isdigit() and texte.isascii():
        return float(texte)                 # le cas courant : « 123 »
    t = texte.translate(_ESPACES).replace(" ", "")
    if t.endswith("%"):
        t = t[:-1]
    if t.lower() in VALEURS_ABSENTES:
        return None
    if "," in t and "." in t:
        # Le dernier des deux est le séparateur décimal, l'autre sépare les milliers.
        t = t.replace(".", "") if t.rfind(",") > t.rfind(".") else t.replace(",", "")
    if not _RE_NOMBRE.match(t):
        return None
    return float(t.replace(",", "."))


def _h(p: str) -> str:
    """Motif d'une heure : 08:15, 8h15, 8h, 08:15:00, 8:15 am."""
    return (rf"(?P<{p}h>\d{{1,2}})\s*(?::|h)\s*(?P<{p}m>\d{{2}})?"
            rf"(?:\s*:\s*(?P<{p}s>\d{{2}})(?:[.,]\d+)?)?(?:\s*(?P<{p}ap>am|pm))?")


_JOURS_SEMAINE = (r"(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lun|mar|mer|jeu|ven|"
                  r"sam|dim|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|"
                  r"wed|thu|fri|sat|sun)\.?")
_RE_PREFIXE_JOUR = re.compile(rf"^{_JOURS_SEMAINE}\s*,?\s+")
_RE_HEURE = re.compile(rf"^{_h('a')}$")
_RE_INTERVALLE = re.compile(rf"^(?:de\s+)?{_h('a')}\s*(?:-|–|—|à|a|au|/|>)\s*{_h('b')}$")
_SEP_DH = r"(?:\s*[t,]\s*|\s+à\s+|\s+a\s+|\s+)"
_FUSEAU = r"\s*(?P<tz>z|utc|gmt|[+-]\d{2}:?\d{2})?"
_RE_DATE_ISO = re.compile(
    rf"^(?P<d1>\d{{4}})[/.\-](?P<d2>\d{{1,2}})[/.\-](?P<d3>\d{{1,2}})(?:{_SEP_DH}{_h('a')})?{_FUSEAU}$")
_RE_DATE_NUM = re.compile(
    rf"^(?P<d1>\d{{1,2}})[/.\-](?P<d2>\d{{1,2}})[/.\-](?P<d3>\d{{4}}|\d{{2}})(?:{_SEP_DH}{_h('a')})?"
    rf"{_FUSEAU}$")
_RE_DATE_TXT = re.compile(
    rf"^(?P<d1>\d{{1,2}})(?:er)?[\s\-]+(?P<d2>[a-zéèûôîäë]+)\.?[\s\-]+(?P<d3>\d{{4}})"
    rf"(?:{_SEP_DH}{_h('a')})?{_FUSEAU}$")
_RE_DATE_NUMERIQUE = re.compile(r"^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})(?!\d)")
_MOIS = {"janvier": 1, "janv": 1, "jan": 1, "fevrier": 2, "février": 2, "fevr": 2, "févr": 2,
         "fev": 2, "fév": 2, "mars": 3, "mar": 3, "avril": 4, "avr": 4, "mai": 5, "juin": 6,
         "juillet": 7, "juil": 7, "aout": 8, "août": 8, "septembre": 9, "sept": 9, "sep": 9,
         "octobre": 10, "oct": 10, "novembre": 11, "nov": 11, "decembre": 12, "décembre": 12,
         "dec": 12, "déc": 12}
_UTC = {"z", "utc", "gmt", "+00:00", "+0000", "-00:00", "-0000"}


@dataclass(frozen=True)
class Temps:
    """Ce qu'une cellule dit du temps. minutes : depuis minuit, 1440 pour
    « 24:00 » ; fin : fin d'un intervalle « 08:00-08:15 »."""
    nature: str                     # horodatage, date, heure ou intervalle
    jour: date | None = None
    minutes: float | None = None
    fin: float | None = None
    utc: bool = False


def _minutes(m: re.Match, p: str) -> float | None:
    h, mi, s = int(m.group(p + "h")), int(m.group(p + "m") or 0), int(m.group(p + "s") or 0)
    ap = m.group(p + "ap")
    if ap:
        if not 1 <= h <= 12:
            return None
        h = h % 12 + (12 if ap == "pm" else 0)
    if mi > 59 or s > 59 or h > 24 or (h == 24 and (mi or s)):
        return None
    return h * 60 + mi + s / 60


def _date(annee: int, mois: int | None, jour: int) -> date | None:
    if mois is None:
        return None
    if annee < 100:
        annee += 2000
    try:
        return date(annee, mois, jour)
    except ValueError:
        return None


def lire_temps(texte: str, ordre: str = "jma") -> Temps | None:
    """« 14/05/2026 08:15 », « 2026-05-14T08:15:00Z », « 14/05/2026 »,
    « jeudi 14 mai 2026 », « 08:15 », « 8h15 », « 08:00-08:15 »…
    ordre : « jma » (jour/mois, usage français) ou « mja » (mois/jour)."""
    t = texte.translate(_ESPACES).strip().lower()
    if not t or len(t) > 40:
        return None
    t = _RE_PREFIXE_JOUR.sub("", t)
    m = _RE_INTERVALLE.match(t)
    if m:
        debut, fin = _minutes(m, "a"), _minutes(m, "b")
        return None if debut is None or fin is None else Temps("intervalle", minutes=debut, fin=fin)
    m = _RE_HEURE.match(t)
    if m:
        v = _minutes(m, "a")
        return None if v is None else Temps("heure", minutes=v)
    for motif in (_RE_DATE_ISO, _RE_DATE_NUM, _RE_DATE_TXT):
        m = motif.match(t)
        if not m:
            continue
        d1, d2, d3 = m.group("d1"), m.group("d2"), m.group("d3")
        if motif is _RE_DATE_ISO:
            jour = _date(int(d1), int(d2), int(d3))
        elif motif is _RE_DATE_NUM:
            jour = (_date(int(d3), int(d2), int(d1)) if ordre == "jma"
                    else _date(int(d3), int(d1), int(d2)))
        else:
            jour = _date(int(d3), _MOIS.get(d2), int(d1))
        if jour is None:
            return None
        if m.group("ah") is None:
            return Temps("date", jour=jour)
        v = _minutes(m, "a")
        if v is None:
            return None
        return Temps("horodatage", jour=jour, minutes=v, utc=(m.group("tz") or "") in _UTC)
    return None


def heure_legale_depuis_utc(instant: datetime) -> datetime:
    """Temps universel → heure légale de la France métropolitaine : UTC+2 du
    dernier dimanche de mars au dernier dimanche d'octobre (1 h UTC), UTC+1
    sinon. Écrit à la main : le fuseau horaire de Python demande, sous
    Windows, un paquet que l'application n'embarque pas."""
    def dernier_dimanche(mois: int) -> datetime:
        d = date(instant.year, mois, 31)
        return datetime.combine(d - timedelta(days=(d.weekday() + 1) % 7), time(1))
    ete = dernier_dimanche(3) <= instant < dernier_dimanche(10)
    return instant + timedelta(hours=2 if ete else 1)


# ══════════════════════════════════════════════════════════════════════
#  3. En-têtes : mots-clés
# ══════════════════════════════════════════════════════════════════════

def normaliser(texte: str) -> str:
    """Minuscules sans accents, ponctuation en espaces (sauf « % »)."""
    t = unicodedata.normalize("NFKD", texte or "").encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z0-9%]+", " ", t.replace("%", " % ")).split())


_JETON_PROTEGE = re.compile(r"^(?:2rm?|v\d{2}|\d+(?:er|e|eme)?)$")


def jetons(texte: str) -> list[str]:
    """Mots d'un en-tête ; lettres et chiffres collés sont séparés (« PL1 »
    → « pl », « 1 »), sauf « 2R » ou « V85 »."""
    sortie = []
    for mot in normaliser(texte).split():
        if _JETON_PROTEGE.match(mot):
            sortie.append(mot)
        else:
            sortie += re.sub(r"(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])", " ", mot).split()
    return sortie


_MOTS_PL = {"pl", "lourd", "lourds", "camion", "camions", "hgv", "truck", "trucks", "heavy", "bus",
            "autocar", "autocars", "autobus", "tracteur", "tracteurs"}
_MOTS_VL = {"vl", "leger", "legers", "vul", "2r", "2rm", "moto", "motos", "motocycles", "light",
            "voiture", "voitures", "vp"}
_MOTS_TV = {"tv", "total", "totaux", "tous", "debit", "debits", "nombre", "nb", "q", "volume",
            "volumes", "trafic", "comptage", "comptages", "count", "counts", "flow", "valeur",
            "valeurs", "vehicule", "vehicules", "veh", "vh", "passages", "qte", "quantite",
            "effectif", "poids"}
_MOTS_PART = {"%", "part", "taux", "pourcentage", "pct", "ratio", "proportion"}
_MOTS_VIDES = {"de", "des", "du", "d", "en", "par", "dont", "et", "la", "le", "les", "l", "h",
               "uvp", "moyen", "moyenne", "horaire", "deux", "roues"}
_MOTS_IGNORES = {"vitesse", "vitesses", "speed", "kmh", "km", "vmoy", "occupation", "occ",
                 "velo", "velos", "cycles", "cyclistes", "bicyclette", "bicyclettes", "pieton",
                 "pietons", "jour", "jours", "mois", "annee", "annees", "an", "semaine",
                 "semaines", "minute", "minutes", "seconde", "secondes", "year", "month", "day",
                 "week", "weekday", "trimestre", "vacances", "ferie", "feries", "commentaire",
                 "commentaires", "remarque", "remarques", "observation", "observations", "statut",
                 "etat", "qualite", "validite", "fiabilite", "flag", "temperature", "meteo",
                 "longueur", "duree", "intervalle", "index", "rang", "ligne"}
_MOTS_STATION = {"station", "stations", "poste", "postes", "point", "compteur", "compteurs",
                 "site", "sites", "capteur", "capteurs", "equipement", "identifiant", "id",
                 "code", "numero", "num", "reference", "ref", "nom", "libelle", "lieu",
                 "localisation", "adresse", "commune", "route", "axe", "pr", "emplacement"}
_MOTS_SENS = {"sens", "direction", "directions", "dir", "orientation", "voie", "voies", "lane",
              "lanes", "chaussee", "file", "files"}
_MOTS_HEURE = {"heure", "heures", "hour", "hours", "horaire", "tranche", "h"}
# Ces deux motifs s'appliquent au texte normalisé, où « / » est devenu une espace.
_RE_VITESSE = re.compile(r"\bv\d{2}\b|\bkm h\b|\bkmh\b|\bvitesses?\b|\bspeed\b|\bvmoy")
_RE_DEBIT_HORAIRE = re.compile(r"\b(?:veh|vh|uvp|vehicules?) h\b|\bpar heure\b|"
                               r"\bdebits? horaires?\b|\bper hour\b")
_VALEURS_CATEGORIE = _MOTS_PL | _MOTS_VL | {"tv", "total", "tous", "ensemble", "all", "autres",
                                            "autre", "vehicules", "lourds", "legers"}
_VALEURS_JOUR = {"lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche", "lun",
                 "mar", "mer", "jeu", "ven", "sam", "dim", "jo", "sa", "di", "jf", "ouvre",
                 "ouvres", "ferie", "feries", "vacances", "hors vacances", "we", "week end"}
_RE_UNITE = re.compile(r"^(?:veh\.?|vh|vehicules?|nb|nombre|u|uvp|%|km/?h|(?:veh|vh|uvp)\.?/h|/h|"
                       r"\(.*\)|\[.*\])$")


def _est_unite(cellule: str) -> bool:
    """« véh », « % », « véh/h », « (km/h) » : une ligne d'unités sous l'en-tête."""
    t = unicodedata.normalize("NFKD", cellule).encode("ascii", "ignore").decode().lower()
    return bool(_RE_UNITE.match(t.replace(" ", "")))


def classe_categorie(valeur: str) -> str:
    """Catégorie de véhicules d'une ligne (format long par catégorie) :
    « tv », « pl », « vl » ou « autre »."""
    mots = set(jetons(valeur))
    if mots & {"tv", "total", "tous", "ensemble", "all"}:
        return "tv"
    if mots & _MOTS_PL:
        return "pl"
    if mots & _MOTS_VL:
        return "vl"
    return "autre"


def role_d_apres_libelle(libelle: str) -> str | None:
    """Rôle qu'annonce l'en-tête d'une colonne de nombres : part_pl, pl, vl,
    tv ; « » si la colonne est à ignorer (vitesse, occupation, cycles…) ;
    None s'il n'annonce rien (la colonne sera lue comme un débit)."""
    mots = set(jetons(libelle))
    texte = normaliser(libelle)
    # « v » et « t » seuls : vitesse et taux d'occupation des stations à
    # boucles (colonnes Q, T, V).
    if _RE_VITESSE.search(texte) or mots & _MOTS_IGNORES or texte in ("v", "t", "to", "tx"):
        return ""
    if mots & _MOTS_PART:
        return "part_pl" if mots & _MOTS_PL else ""
    if mots & _MOTS_PL:
        return "pl"
    if mots & _MOTS_VL:
        return "vl"
    if mots & _MOTS_TV:
        return "tv"
    return None


def _cle_groupe(libelle: str) -> str:
    """Ce qui reste d'un en-tête de débit une fois retirés les mots de
    catégorie et d'unité : « Vers Lyon VL » et « Vers Lyon PL » donnent la
    même clé, donc le même sens."""
    retires = _MOTS_PL | _MOTS_VL | _MOTS_TV | _MOTS_PART | _MOTS_VIDES
    return " ".join(m for m in jetons(libelle) if m not in retires)


def _nom_groupe(libelle: str) -> str:
    """Nom lisible d'un sens tiré d'un en-tête : la clé, mais avec la casse
    et les accents d'origine (« Débit vers Lyon VL » → « vers Lyon »)."""
    retires = _MOTS_PL | _MOTS_VL | _MOTS_TV | _MOTS_PART | {"dont", "h", "uvp"}
    morceaux = []
    for mot in re.split(r"[\s_/()\[\]]+", libelle.strip()):
        if not mot:
            continue
        parties = ([mot] if _JETON_PROTEGE.match(normaliser(mot))
                   else re.split(r"(?<=[^\W\d_])(?=\d)|(?<=\d)(?=[^\W\d_])", mot))
        for partie in parties:
            if normaliser(partie) and normaliser(partie) not in retires:
                morceaux.append(partie.strip(" -:;,."))
    nom = " ".join(m for m in morceaux if m)
    for prefixe in ("de ", "du ", "des ", "d'"):
        if nom.lower().startswith(prefixe):
            nom = nom[len(prefixe):]
    return nom[:1].upper() + nom[1:] if nom else ""


def nom_de_sens(valeur: str) -> str:
    """« 1 » → « Sens 1 » ; une valeur parlante reste telle quelle."""
    v = valeur.strip()
    return f"Sens {v}" if re.fullmatch(r"\d{1,2}", v) else v


def lettre_colonne(indice: int) -> str:
    lettres = ""
    n = indice + 1
    while n:
        n, reste = divmod(n - 1, 26)
        lettres = chr(65 + reste) + lettres
    return lettres


# ══════════════════════════════════════════════════════════════════════
#  4. Analyse
# ══════════════════════════════════════════════════════════════════════

@dataclass
class Reglages:
    """Corrections de l'utilisateur ; None : détection automatique."""
    feuille: str | None = None
    roles: dict[int, str] | None = None     # rôle de chaque colonne (indice → clé de ROLES)
    pas_min: int | None = None
    convention: str | None = None           # clé de CONVENTIONS
    unite: str | None = None                # clé de UNITES
    ordre_date: str | None = None           # clé de ORDRES_DATE
    doublons: str | None = None             # clé de DOUBLONS


@dataclass
class Colonne:
    indice: int
    lettre: str
    libelle: str
    role: str = ""
    exemples: list[str] = field(default_factory=list)
    sens: str = ""          # sens du fichier d'une colonne de débit


@dataclass
class SensFichier:
    """Un sens du fichier : un groupe de colonnes (disposition large), une
    valeur de la colonne « sens » (disposition longue), ou une voie."""
    cle: str
    nom: str
    horaires: dict[datetime, tuple[float, float | None]] = field(default_factory=dict)
    profils: dict[str, ProfilHoraire] = field(default_factory=dict)
    avec_pl: bool = False
    jours_lus: int = 0

    def jours(self, type_jour: str) -> int:
        p = self.profils.get(type_jour)
        return p.jours if p else 0


@dataclass
class ProfilSens:
    """Jour type prêt à écrire dans un scénario : véh/h entiers, parts de PL
    en fraction, None pour une heure qu'aucun jour retenu n'a observée."""
    debits: list[int | None]
    pl: list[float | None]
    jours: int
    debut: str
    fin: str
    manquantes: list[int]

    @property
    def total(self) -> int:
        return sum(d or 0 for d in self.debits)

    @property
    def part_pl(self) -> float | None:
        """Part de PL de la journée, pondérée par les débits."""
        avec = [(d, p) for d, p in zip(self.debits, self.pl) if d is not None and p is not None]
        total = sum(d for d, _ in avec)
        return round(sum(d * p for d, p in avec) / total, 4) if avec and total else None


@dataclass
class Analyse:
    fichier: str
    format: str
    encodage: str = ""
    separateur: str = ""
    feuille: str = ""
    feuilles: list[str] = field(default_factory=list)
    ligne_entete: int | None = None         # numéros de ligne du fichier, à partir de 1
    premiere_ligne: int | None = None
    titres: list[str] = field(default_factory=list)
    colonnes: list[Colonne] = field(default_factory=list)
    disposition: str = ""                   # « large » ou « long »
    sans_date: bool = False                 # journée type déjà calculée, sans date
    pas_min: int | None = None
    convention: str = "debut"
    unite: str = "vehicules"
    ordre_date: str = "jma"
    dates_numeriques: bool = False          # des dates « jj/mm/aaaa » : l'ordre compte
    doublons: str = ""                      # vide : aucune période en double
    auto: dict = field(default_factory=dict)    # valeurs détectées, pour les listes de choix
    debut: datetime | None = None
    fin: datetime | None = None
    lignes_lues: int = 0
    lignes_ecartees: int = 0
    heures_incompletes: int = 0
    point: str = ""                         # identifiant du poste de comptage, s'il est unique
    sens: list[SensFichier] = field(default_factory=list)
    infos: list[str] = field(default_factory=list)            # ce qui a été compris
    avertissements: list[str] = field(default_factory=list)   # incertain ou écarté
    erreurs: list[str] = field(default_factory=list)          # bloquant

    @property
    def valide(self) -> bool:
        return not self.erreurs and bool(self.sens)

    def sens_du_fichier(self, cle: str) -> SensFichier | None:
        return next((s for s in self.sens if s.cle == cle), None)

    def jours_par_type(self) -> dict[str, int]:
        """Pour chaque type de jour, le plus grand nombre de jours retenus
        parmi les sens du fichier."""
        return {t: max((s.jours(t) for s in self.sens), default=0) for t in TYPES_JOUR}

    def profil(self, cles: list[str], type_jour: str) -> ProfilSens | None:
        """Jour type d'un sens du scénario, somme des sens du fichier `cles`.
        On additionne heure par heure, sur les seules heures que tous ont
        observées, avant de faire la moyenne des jours : additionner des
        moyennes faites sur des jours différents mêlerait les journées."""
        choisis = [s for s in (self.sens_du_fichier(c) for c in cles) if s]
        if not choisis or type_jour not in TYPES_JOUR:
            return None
        series = [s.horaires for s in choisis]
        communes = set(series[0]).intersection(*series[1:])
        releves = []
        for h in sorted(communes):
            valeurs = [serie[h] for serie in series]
            pls = [p for _, p in valeurs]
            releves.append((h, sum(v for v, _ in valeurs),
                            None if any(p is None for p in pls) else sum(pls)))
        profils = profils_depuis_horaires(" + ".join(s.nom for s in choisis), releves,
                                          types=(type_jour,))
        if not profils:
            return None
        p = profils[0]
        couverture = _couverture(releves, type_jour)
        return ProfilSens(
            debits=[int(round(v)) if couverture[h] else None for h, v in enumerate(p.debits)],
            pl=[p.pl[h] if couverture[h] else None for h in range(24)],
            jours=p.jours, debut=p.debut, fin=p.fin,
            manquantes=[h for h in range(24) if not couverture[h]])

    def correspondance_defaut(self, libelles: dict[int, str]) -> dict[int, list[str]]:
        """Sens du fichier proposés pour chaque sens du scénario (indice →
        clés) : même nom, sinon même numéro, sinon dans l'ordre du fichier.
        Quand le fichier a plus de sens que le scénario (une colonne par
        voie), on regroupe par la première partie du nom (« Nord · Voie 1 »
        et « Nord · Voie 2 » → Nord), si elle prend autant de valeurs qu'il
        y a de sens à remplir."""
        indices = sorted(libelles)
        resultat: dict[int, list[str]] = {i: [] for i in indices}
        restants = list(self.sens)
        if len(restants) > len(indices) > 0 and all(" · " in s.nom for s in restants):
            premiers = list(dict.fromkeys(s.nom.split(" · ")[0] for s in restants))
            if len(premiers) == len(indices):
                for i, premier in zip(indices, premiers):
                    resultat[i] = [s.cle for s in restants if s.nom.split(" · ")[0] == premier]
                return resultat
        for i in indices:
            cible = normaliser(libelles[i])
            trouve = next((s for s in restants if cible and normaliser(s.nom) == cible), None)
            if trouve:
                resultat[i] = [trouve.cle]
                restants.remove(trouve)
        for i in indices:
            if not resultat[i]:
                trouve = next((s for s in restants if _numero(s.nom) == i + 1), None)
                if trouve:
                    resultat[i] = [trouve.cle]
                    restants.remove(trouve)
        for i in indices:
            if not resultat[i] and restants:
                resultat[i] = [restants.pop(0).cle]
        return resultat


def _numero(nom: str) -> int | None:
    nombres = [m for m in jetons(nom) if m.isdigit()]
    return int(nombres[0]) if len(nombres) == 1 else None


def _couverture(releves, type_jour: str) -> list[int]:
    """Pour chaque heure, le nombre de jours retenus qui l'ont observée,
    selon les règles d'agregation (valeur admise, au moins
    HEURES_MIN_PAR_JOUR heures dans le jour)."""
    par_jour: dict[date, set[int]] = defaultdict(set)
    for instant, vehicules, _ in releves:
        if vehicules is not None and 0 <= vehicules <= DEBIT_MAX:
            par_jour[instant.date()].add(instant.hour)
    retenus = [heures for jour, heures in par_jour.items()
               if len(heures) >= HEURES_MIN_PAR_JOUR
               and (type_jour == "tous" or type_du_jour(jour) == type_jour)]
    return [sum(1 for heures in retenus if h in heures) for h in range(24)]


def _pluriel(n: int, singulier: str, pluriel: str | None = None) -> str:
    return f"{n} {singulier if n == 1 else (pluriel or singulier + 's')}"


def resume_periode(profil: ProfilSens, type_jour: str) -> str:
    """« du 11/05/2026 au 15/05/2026, 4 jours ouvrés »."""
    noms = {"jo": ("jour ouvré", "jours ouvrés"), "sa": ("samedi", "samedis"),
            "di": ("dimanche ou jour férié", "dimanches et jours fériés"),
            "tous": ("jour", "jours")}
    singulier, pluriel = noms.get(type_jour, ("jour", "jours"))
    debut = date.fromisoformat(profil.debut).strftime("%d/%m/%Y")
    fin = date.fromisoformat(profil.fin).strftime("%d/%m/%Y")
    periode = f"le {debut}" if debut == fin else f"du {debut} au {fin}"
    return f"{periode}, {profil.jours} {singulier if profil.jours == 1 else pluriel}"


@dataclass
class _Profil:
    """Ce que contient une colonne, sur un échantillon de lignes de données."""
    n: int = 0
    natures: Counter = field(default_factory=Counter)
    valeurs: Counter = field(default_factory=Counter)   # 60 valeurs distinctes au plus
    textes: Counter = field(default_factory=Counter)
    mini: float | None = None
    maxi: float | None = None
    entiers: bool = True
    suite: bool = True              # 1, 2, 3… : un numéro de ligne
    precedent: float | None = None
    pourcent: bool = False
    minuit: int = 0                 # horodatages à 00:00

    def part(self, *natures: str) -> float:
        return sum(self.natures[n] for n in natures) / self.n if self.n else 0.0


@dataclass
class _Groupe:
    """Colonnes de débit d'un même sens du fichier."""
    numero: int
    nom: str
    colonnes: list[tuple[int, str]] = field(default_factory=list)   # (indice, rôle)


def analyser(tableau: Tableau, reglages: Reglages | None = None) -> Analyse:
    """Détecte la structure du fichier, puis cumule les débits de chaque
    heure de chaque jour, sens par sens. Un fichier mal compris ne lève
    rien : ses erreurs bloquantes vont dans Analyse.erreurs.

    Classeur : la feuille demandée, sinon la première ; si elle ne contient
    pas de comptage lisible (une feuille de synthèse ou de graphique), la
    première qui en contient, en le disant."""
    reglages = reglages or Reglages()
    noms = [nom for nom, _ in tableau.feuilles]

    def nouvelle(nom: str) -> Analyse:
        return Analyse(fichier=tableau.nom, format=tableau.format, encodage=tableau.encodage,
                       separateur=tableau.separateur, feuille=nom, feuilles=list(noms))

    if not noms:
        a = nouvelle("")
        a.erreurs.append("Le classeur ne contient aucune feuille.")
        return a
    if reglages.feuille is not None and reglages.feuille in noms:
        rangs = [noms.index(reglages.feuille)]
    else:
        rangs = list(range(len(noms)))
    premier = None
    for rang in rangs:
        nom, lignes = tableau.feuilles[rang]
        lecteur = _Lecteur(nouvelle(nom), lignes, reglages)
        if reglages.feuille is not None and reglages.feuille not in noms:
            lecteur.a.avertissements.append(f"Feuille « {reglages.feuille} » absente du "
                                            "classeur : lecture des autres feuilles.")
        if lecteur.premiere_ligne() is not None:
            if rang != rangs[0]:
                lecteur.a.avertissements.append(
                    f"La feuille « {noms[rangs[0]]} » ne contient pas de comptage lisible : "
                    f"feuille « {nom} » retenue.")
            lecteur.executer()
            return lecteur.a
        premier = premier or lecteur
    return premier.a


class _Lecteur:
    """Analyse d'une feuille, étape par étape. Chaque étape complète
    l'Analyse ou y inscrit une erreur, qui arrête la suite."""

    def __init__(self, analyse: Analyse, lignes: list[list[str]], reglages: Reglages):
        self.a, self.lignes, self.r = analyse, lignes, reglages
        self._temps: dict[str, Temps | None] = {}
        self.ordre = "jma"
        self.heures_entieres: set[int] = set()      # colonnes « Heure » en nombres entiers
        self.d0: int | None = None
        self._d0_cherche = False
        self.largeur = 0
        self.rangs: list[int] = []                  # lignes de données non vides
        self.unites: dict[int, str] = {}
        self.profils: dict[int, _Profil] = {}
        self.instants: list[datetime | None] = []   # un par ligne de self.rangs
        self.colonnes_sens: list[int] = []
        self.candidats_sens: list[Colonne] = []
        self.candidats_categorie: list[Colonne] = []
        self.colonnes_station: list[Colonne] = []
        self.groupes: list[_Groupe] = []
        self.sans_entete: set[int] = set()          # colonnes sans en-tête
        self.fin_vue = False                        # « 24:00 » : fin de période
        self.intervalles: Counter = Counter()       # durées des « 08:00-08:15 »
        self.utc = 0
        self._noms: dict[str, str] = {}
        self._par_heure: dict[tuple, list] = {}
        self.determiner_ordre()

    def executer(self) -> None:
        if self.premiere_ligne() is None:
            return
        for etape in (self.entete, self.profiler, self.attribuer_roles, self.lire_instants,
                      self.structure, self.former_groupes, self.pas, self.convention,
                      self.cumuler, self.bilan):
            etape()
            if self.a.erreurs:
                return

    # ── Cellules ──────────────────────────────────────────────────────

    def temps(self, cellule: str) -> Temps | None:
        if cellule not in self._temps:
            self._temps[cellule] = lire_temps(cellule, self.ordre)
        return self._temps[cellule]

    def nature(self, cellule: str, j: int) -> str:
        """vide, horodatage, date, heure, intervalle, nombre ou texte."""
        if not cellule or cellule.lower() in VALEURS_ABSENTES:
            return "vide"
        if j in self.heures_entieres and re.fullmatch(r"\d{1,2}", cellule) and int(cellule) <= 24:
            return "heure"
        t = self.temps(cellule)
        if t is not None:
            return t.nature
        return "nombre" if lire_nombre(cellule) is not None else "texte"

    def _ligne_donnees(self, ligne: list[str]) -> bool:
        natures = [self.nature(c, j) for j, c in enumerate(ligne)]
        return (any(n in ("horodatage", "date", "heure", "intervalle") for n in natures)
                and "nombre" in natures)

    def _cellule(self, i: int, j: int | None) -> str:
        ligne = self.lignes[i]
        return ligne[j].strip() if j is not None and j < len(ligne) else ""

    # ── Ordre des dates, première ligne, en-tête ──────────────────────

    def determiner_ordre(self) -> None:
        """Jour/mois ou mois/jour : un premier nombre au-delà de 12 tranche
        pour jour/mois, un second pour mois/jour. Sinon, l'ordre qui donne
        des jours consécutifs ; à égalité, l'usage français, en le disant."""
        triplets = set()
        pas = max(1, len(self.lignes) // 4000)
        for ligne in self.lignes[::pas]:
            for c in ligne:
                if 6 <= len(c) <= 40:
                    m = _RE_DATE_NUMERIQUE.match(_RE_PREFIXE_JOUR.sub("", c.strip().lower()))
                    if m:
                        triplets.add((int(m.group(1)), int(m.group(2)), int(m.group(3))))
        self.a.dates_numeriques = bool(triplets)
        ordre, certain = "jma", True
        if triplets:
            jour_premier = any(p1 > 12 for p1, _, _ in triplets)
            mois_premier = any(p2 > 12 for _, p2, _ in triplets)
            if mois_premier and not jour_premier:
                ordre = "mja"
            elif not jour_premier and not mois_premier:
                def suites(o: str) -> int:
                    jours = sorted({d for d in ((_date(an, m, j) if o == "jma" else _date(an, j, m))
                                                for j, m, an in triplets) if d})
                    return sum(1 for x, y in zip(jours, jours[1:]) if (y - x).days == 1)
                s_jma, s_mja = suites("jma"), suites("mja")
                ordre = "mja" if s_mja > s_jma else "jma"
                certain = s_jma != s_mja
        self.a.auto["ordre_date"] = ordre
        if self.r.ordre_date in ORDRES_DATE:
            ordre = self.r.ordre_date
        elif not certain:
            self.a.avertissements.append(
                "Ordre du jour et du mois incertain : dates lues jour/mois/année (usage français). "
                "Si le fichier écrit mois/jour/année, corrigez « Ordre des dates ».")
        elif ordre == "mja":
            self.a.infos.append("Dates écrites mois/jour/année (usage américain) : lues comme "
                                "telles.")
        self.ordre = self.a.ordre_date = ordre

    def premiere_ligne(self) -> int | None:
        """Première ligne de données : une date ou une heure et au moins un
        nombre, suivie de lignes semblables. Repli : sous un en-tête
        « Heure », des heures en nombres entiers (journée type sans date)."""
        if self._d0_cherche:
            return self.d0
        self._d0_cherche = True
        lignes = self.lignes
        for i, ligne in enumerate(lignes):
            if not any(ligne) or not self._ligne_donnees(ligne):
                continue
            suivantes = [l for l in lignes[i + 1:i + 40] if any(l)][:5]
            if not suivantes or sum(map(self._ligne_donnees, suivantes)) >= 0.6 * len(suivantes):
                self.d0 = i
                return i
        for h, ligne in enumerate(lignes[:200]):
            for j, c in enumerate(ligne):
                mots = jetons(c)
                if not (c and set(mots) & _MOTS_HEURE and len(mots) <= 3):
                    continue
                self.heures_entieres = {j}
                suite = [k for k in range(h + 1, min(len(lignes), h + 40)) if any(lignes[k])][:5]
                if suite and all(self._ligne_donnees(lignes[k]) for k in suite):
                    self.d0 = suite[0]
                    return self.d0
                self.heures_entieres = set()
        self.a.erreurs.append(
            "Aucune ligne de comptage reconnue : il faut une ligne par période, avec sa date et "
            "son heure (ou son horodatage) et ses débits.")
        return None

    def _est_texte(self, ligne: list[str]) -> bool:
        pleines = [(j, c) for j, c in enumerate(ligne) if c]
        textes = sum(1 for j, c in pleines if self.nature(c, j) == "texte")
        return bool(pleines) and textes >= 1 and textes >= 0.5 * len(pleines)

    def _est_groupe(self, ligne: list[str], entete: list[str]) -> bool:
        """Ligne de regroupement au-dessus de l'en-tête : « Sens 1 » au-dessus
        de « VL » et « PL »."""
        pleines = [(j, c) for j, c in enumerate(ligne) if c]
        return (bool(pleines) and all(self.nature(c, j) == "texte" for j, c in pleines)
                and len(pleines) < sum(1 for c in entete if c)
                and (len(pleines) >= 2 or pleines[0][0] >= 1))

    def entete(self) -> None:
        """En-tête : la ligne de textes juste au-dessus des données. Une ligne
        d'unités (« véh », « % ») entre les deux est reconnue ; une ligne de
        regroupement au-dessus (« Sens 1 » couvrant « VL » et « PL ») est
        reportée sur les colonnes qu'elle couvre. Au-dessus : des titres."""
        lignes, d0 = self.lignes, self.d0
        self.largeur = max((len(l) for l in lignes[d0:d0 + 500]), default=0)
        dessus = next((i for i in range(d0 - 1, max(-1, d0 - 4), -1) if any(lignes[i])), None)
        h = entete = unites = groupe = None
        if dessus is not None and self._est_texte(lignes[dessus]):
            h = dessus
            if (all(_est_unite(c) for c in lignes[h] if c) and h > 0
                    and self._est_texte(lignes[h - 1])):
                unites, h = lignes[h], h - 1
            if sum(1 for c in lignes[h] if c) >= 2 or self.largeur <= 2:
                entete = lignes[h]
            else:
                h, unites = None, None
        fin_titres = d0
        if entete is not None:
            fin_titres = h
            if h > 0 and any(lignes[h - 1]) and self._est_groupe(lignes[h - 1], entete):
                groupe, fin_titres = lignes[h - 1], h - 1
        self.a.ligne_entete = h + 1 if entete is not None else None
        self.a.premiere_ligne = d0 + 1
        self.a.titres = [" ".join(c for c in l if c)[:150] for l in lignes[:fin_titres] if any(l)][:6]

        report, courant = [], ""
        for j in range(self.largeur):
            v = groupe[j] if groupe and j < len(groupe) else ""
            if v:
                courant = v
            elif not (entete and j < len(entete) and entete[j]):
                courant = ""
            report.append(courant)
        self.a.colonnes = []
        for j in range(self.largeur):
            base = entete[j] if entete and j < len(entete) else ""
            libelle = " ".join(x for x in (report[j], base) if x).strip()
            self.unites[j] = unites[j] if unites and j < len(unites) else ""
            if not libelle:
                self.sans_entete.add(j)
            self.a.colonnes.append(Colonne(indice=j, lettre=lettre_colonne(j),
                                           libelle=libelle or f"Colonne {lettre_colonne(j)}"))

    def profiler(self) -> None:
        """Nature des cellules de chaque colonne, sur un échantillon réparti
        dans tout le fichier."""
        lignes = self.lignes
        self.rangs = [i for i in range(self.d0, len(lignes)) if any(lignes[i])]
        echantillon = self.rangs
        if len(echantillon) > 800:
            pas = len(echantillon) // 600
            echantillon = sorted(set(echantillon[:100] + echantillon[::pas] + echantillon[-50:]))
        self.profils = {j: _Profil() for j in range(self.largeur)}
        for i in echantillon:
            for j in range(self.largeur):
                c = self._cellule(i, j)
                n = self.nature(c, j)
                if n == "vide":
                    continue
                p = self.profils[j]
                p.n += 1
                p.natures[n] += 1
                if len(p.valeurs) < 60 or c in p.valeurs:
                    p.valeurs[c] += 1
                if n == "texte":
                    if len(p.textes) < 60 or c in p.textes:
                        p.textes[c] += 1
                elif n == "nombre":
                    v = lire_nombre(c)
                    p.mini = v if p.mini is None else min(p.mini, v)
                    p.maxi = v if p.maxi is None else max(p.maxi, v)
                    p.entiers = p.entiers and float(v).is_integer()
                    p.suite = p.suite and (p.precedent is None or v == p.precedent + 1)
                    p.precedent = v
                    p.pourcent = p.pourcent or c.endswith("%")
                elif n == "horodatage" and self.temps(c).minutes == 0:
                    p.minuit += 1
        for colonne in self.a.colonnes:
            exemples: list[str] = []
            for i in self.rangs[:60]:
                c = self._cellule(i, colonne.indice)
                if c and c[:25] not in exemples:
                    exemples.append(c[:25])
                if len(exemples) == 3:
                    break
            colonne.exemples = exemples

    # ── Rôles des colonnes ────────────────────────────────────────────

    def attribuer_roles(self) -> None:
        a = self.a
        if self.r.roles is not None:
            for c in a.colonnes:
                role = self.r.roles.get(c.indice, "")
                c.role = role if role in ROLES else ""
                if c.role == "heure" and self.profils[c.indice].part("nombre") > 0.5:
                    self.heures_entieres.add(c.indice)
            self.colonnes_sens = [c.indice for c in a.colonnes if c.role == "sens"]
        else:
            self._roles_temps()
            for c in a.colonnes:
                if c.role in ROLES_TEMPS:
                    continue
                c.role = ""
                p = self.profils[c.indice]
                if p.part("nombre") >= 0.8:
                    self._role_nombres(c, p)
                elif p.part("texte") >= 0.8:
                    self._role_textes(c, p)
        # Identifiant du poste : une colonne ignorée dont l'en-tête le dit,
        # que les rôles soient détectés ou corrigés.
        self.colonnes_station = []
        for c in a.colonnes:
            mots = set(jetons(c.libelle))
            if (c.role == "" and self.profils[c.indice].n and mots & _MOTS_STATION
                    and not mots & _MOTS_SENS):
                self.colonnes_station.append(c)
                if len(self.profils[c.indice].valeurs) == 1 and not self.a.point:
                    self.a.point = next(iter(self.profils[c.indice].valeurs))[:80]
        self._controler_roles()

    def _roles_temps(self) -> None:
        """Horodatage, ou date et heure séparées, ou heure seule (journée type
        sans date). Une colonne d'horodatages toujours à minuit, à côté d'une
        colonne d'heures, n'est qu'une colonne de dates."""
        colonnes, P = self.a.colonnes, self.profils

        def mots(c: Colonne) -> set[str]:
            return set(jetons(c.libelle))

        horodatages = [c for c in colonnes if P[c.indice].part("horodatage", "date") >= 0.9
                       and P[c.indice].part("horodatage") >= 0.3]
        dates = [c for c in colonnes if P[c.indice].part("date", "horodatage") >= 0.9
                 and c not in horodatages]
        heures = [c for c in colonnes if P[c.indice].part("heure", "intervalle") >= 0.9]
        if not heures:
            heures = [c for c in colonnes if mots(c) & _MOTS_HEURE and P[c.indice].n
                      and P[c.indice].part("nombre", "heure") >= 0.95 and P[c.indice].entiers
                      and 0 <= (P[c.indice].mini or 0) and (P[c.indice].maxi or 0) <= 24]
            self.heures_entieres |= {c.indice for c in heures}
        for c in list(horodatages):
            if heures and P[c.indice].minuit >= P[c.indice].natures["horodatage"]:
                horodatages.remove(c)
                dates.insert(0, c)

        def preferee(liste: list[Colonne]) -> Colonne:
            debut = [c for c in liste if mots(c) & {"debut", "start", "begin"}]
            return (debut or liste)[0]

        if horodatages:
            preferee(horodatages).role = "horodatage"
        elif dates and heures:
            preferee(dates).role = "date"
            preferee(heures).role = "heure"
        elif heures:
            preferee(heures).role = "heure"
        elif dates:
            preferee(dates).role = "date"

    def _role_nombres(self, c: Colonne, p: _Profil) -> None:
        """Colonne de nombres : un débit, d'après l'en-tête ou à défaut son
        contenu ; ou peut-être un sens codé (1, 2), que la structure du
        fichier départagera."""
        mots = set(jetons(c.libelle))
        d_apres = role_d_apres_libelle(c.libelle)
        petits = p.entiers and p.maxi is not None and p.mini >= 0 and p.maxi <= 12
        # « Sens », « Voie », « Direction » seuls annoncent une colonne de
        # sens ; « Sens 1 » ou « Voie Nord » nomment une colonne de débits.
        en_tete_de_sens = bool(mots & _MOTS_SENS) and not (
            mots - _MOTS_SENS - _MOTS_VIDES - {"circulation", "code", "num", "numero", "n"})
        if mots & _MOTS_STATION and not mots & _MOTS_SENS and d_apres is None:
            pass                                    # numéro du poste de comptage
        elif en_tete_de_sens and d_apres in (None, "tv") and petits:
            self.candidats_sens.append(c)           # « Sens » 1/2, « Voie » 1 à 4
        elif d_apres is not None:
            c.role = d_apres
        elif (p.suite and p.entiers and p.n > 3
              and (p.mini in (0, 1) or mots & {"n", "no", "num", "numero", "index", "rang"})):
            pass                                    # numéro de ligne
        else:
            c.role = "tv"
            if petits and len(p.valeurs) <= 4 and c.indice in self.sans_entete:
                self.candidats_sens.append(c)       # sens codé, sans en-tête ?

    def _role_textes(self, c: Colonne, p: _Profil) -> None:
        mots = set(jetons(c.libelle))
        valeurs = {normaliser(v) for v in p.textes}
        if len(valeurs) >= 2 and all(set(v.split()) & _VALEURS_CATEGORIE for v in valeurs):
            self.candidats_categorie.append(c)
        elif mots & _MOTS_STATION and not mots & _MOTS_SENS:
            pass                                    # nom ou code du poste de comptage
        elif sum(1 for v in valeurs if v in _VALEURS_JOUR) >= 0.8 * len(valeurs):
            pass                                    # jour de la semaine, type de jour
        elif mots & {"jour", "jours", "vacances", "ferie", "type", "periode", "commentaire",
                     "remarque", "statut", "observation"} and not mots & _MOTS_SENS:
            pass
        elif 1 <= len(p.textes) <= 20:
            self.candidats_sens.append(c)

    def _controler_roles(self) -> None:
        a = self.a
        for role in ("horodatage", "date", "heure", "categorie"):
            for c in [c for c in a.colonnes if c.role == role][1:]:
                a.avertissements.append(f"Colonne {c.lettre} : un seul rôle « {ROLES[role]} » est "
                                        "lu ; celle-ci est ignorée.")
                c.role = ""
        roles = {c.role for c in a.colonnes}
        if "horodatage" in roles:
            for c in a.colonnes:
                if c.role in ("date", "heure"):
                    a.avertissements.append(f"Colonne {c.lettre} : l'horodatage donne déjà la date "
                                            "et l'heure ; elle est ignorée.")
                    c.role = ""
        roles = {c.role for c in a.colonnes}
        if "horodatage" not in roles and "heure" not in roles:
            if "date" in roles:
                a.erreurs.append("Le fichier ne donne que des dates, sans heure : il faut des "
                                 "débits au moins horaires. Pour un trafic journalier, utilisez "
                                 "l'estimation à partir du TMJA.")
            else:
                a.erreurs.append("Aucune colonne de date ni d'heure : indiquez-la dans le tableau "
                                 "des colonnes.")
        if not roles & {"tv", "vl"} and not ("categorie" in roles and roles & set(ROLES_DEBIT)):
            a.erreurs.append("Aucune colonne de débit (tous véhicules ou VL) : indiquez-la dans "
                             "le tableau des colonnes.")
        self.colonnes_sens = [c.indice for c in a.colonnes if c.role == "sens"]

    # ── Instant de chaque ligne ───────────────────────────────────────

    def lire_instants(self) -> None:
        """Instant de chaque ligne de données, None s'il est illisible. Une
        date vide reprend la précédente (cellules fusionnées d'un tableur)."""
        a = self.a
        role = {c.role: c.indice for c in reversed(a.colonnes) if c.role in ROLES_TEMPS}
        j_horo, j_date, j_heure = role.get("horodatage"), role.get("date"), role.get("heure")
        a.sans_date = j_horo is None and j_date is None
        instants, ecartees, derniere = [], [], None
        for i in self.rangs:
            instant = None
            if j_horo is not None:
                t = self.temps(self._cellule(i, j_horo))
                if t is not None and t.jour is not None:
                    instant = datetime.combine(t.jour, time()) + timedelta(minutes=t.minutes or 0)
                    if t.utc:
                        instant = heure_legale_depuis_utc(instant)
                        self.utc += 1
                    self._indices(t)
            else:
                jour = JOUR_FICTIF
                if j_date is not None:
                    texte = self._cellule(i, j_date)
                    t = self.temps(texte) if texte else None
                    if t is not None and t.jour is not None:
                        jour = derniere = t.jour
                    else:
                        jour = None if texte else derniere
                minutes = self._minutes(self._cellule(i, j_heure), j_heure)
                if jour is not None and minutes is not None:
                    instant = datetime.combine(jour, time()) + timedelta(minutes=minutes)
            instants.append(instant)
            if instant is None:
                ecartees.append(i)
        self.instants = instants
        a.lignes_lues = len(self.rangs) - len(ecartees)
        a.lignes_ecartees = len(ecartees)
        if ecartees:
            exemples = ", ".join(f"{i + 1} (« {next((c for c in self.lignes[i] if c), '')[:20]} »)"
                                 for i in ecartees[:3])
            une = len(ecartees) == 1
            a.avertissements.append(
                f"{_pluriel(len(ecartees), 'ligne')} sans date ou heure lisible "
                f"{'écartée' if une else 'écartées'} : {'ligne' if une else 'lignes'} {exemples}"
                f"{' …' if len(ecartees) > 3 else ''}.")
        if not a.lignes_lues:
            a.erreurs.append("Aucune ligne n'a une date et une heure lisibles avec les colonnes "
                             "choisies.")
        if self.utc:
            a.infos.append("Horodatage en temps universel (UTC) : converti à l'heure légale "
                           "française.")

    def _minutes(self, texte: str, j: int | None) -> float | None:
        if not texte:
            return None
        if j in self.heures_entieres and re.fullmatch(r"\d{1,2}", texte):
            h = int(texte)
            if h > 24:
                return None
            self.fin_vue = self.fin_vue or h == 24
            return h * 60.0
        t = self.temps(texte)
        if t is None or t.minutes is None or t.jour is not None and t.nature == "horodatage":
            return None
        self._indices(t)
        return t.minutes

    def _indices(self, t: Temps) -> None:
        """Ce qu'une cellule dit de la convention et du pas."""
        if t.minutes == 1440:
            self.fin_vue = True
        if t.nature == "intervalle":
            ecart = round((t.fin - t.minutes) % 1440)
            if ecart:
                self.intervalles[ecart] += 1

    # ── Disposition : large ou longue ─────────────────────────────────

    def structure(self) -> None:
        """Si une même période revient sur plusieurs lignes, le fichier est
        « long » : on cherche la colonne (ou les deux colonnes) dont les
        valeurs distinguent ces lignes — sens, voie, catégorie de
        véhicules."""
        a = self.a
        if self.r.roles is not None:
            a.disposition = "long" if self.colonnes_sens else "large"
            return
        lignes_ok = [(i, t) for i, t in zip(self.rangs, self.instants) if t is not None]
        repetition = len(lignes_ok) / len({t for _, t in lignes_ok})

        def unicite(colonnes: list[Colonne]) -> float:
            cles = {(t, *(self._cellule(i, c.indice) for c in colonnes)) for i, t in lignes_ok}
            return len(cles) / len(lignes_ok)

        def rang(c: Colonne) -> int:
            mots = set(jetons(c.libelle))
            if mots & {"sens", "direction", "directions", "dir", "orientation"}:
                return 2
            return 1 if mots & _MOTS_SENS else 0

        if repetition < 1.2:
            # Disposition large. Une colonne « Sens » à valeur unique nomme le sens.
            for c in self.candidats_sens:
                if rang(c) and len(self.profils[c.indice].valeurs) == 1:
                    c.role = "sens"
        else:
            choisies: list[Colonne] = []
            for c in self.candidats_categorie:
                if unicite([c]) > unicite([]):
                    c.role = "categorie"
                    choisies.append(c)
                    break
            sens: list[Colonne] = []
            base = unicite(choisies)
            restants = [c for c in self.candidats_sens]
            while base < 0.98 and restants and len(sens) < 2:
                meilleur = max(restants, key=lambda c: (unicite(choisies + sens + [c]), rang(c)))
                u = unicite(choisies + sens + [meilleur])
                if u <= base + 0.05:
                    break
                sens.append(meilleur)
                restants.remove(meilleur)
                base = u
            if sens:
                # Une colonne « Sens » qui ne fait que nommer les voies déjà
                # distinguées (« Nord » pour les voies 1 et 2) s'ajoute au nom.
                for c in restants:
                    if rang(c) == 2 and unicite(choisies + sens + [c]) == base:
                        sens.append(c)
            for c in sens:
                c.role = "sens"
        sens = sorted((c for c in a.colonnes if c.role == "sens"), key=lambda c: (-rang(c), c.indice))
        self.colonnes_sens = [c.indice for c in sens]
        a.disposition = "long" if self.colonnes_sens else "large"

    def former_groupes(self) -> None:
        """Regroupe les colonnes de débit par sens, d'après leurs en-têtes :
        « Vers Lyon VL » et « Vers Lyon PL » vont ensemble. Si un même rôle
        revient dans un groupe, la colonne en ouvre un nouveau : « TV ; PL ;
        TV ; PL » donne deux sens."""
        a = self.a
        groupes: list[_Groupe] = []
        par_cle: dict[str, _Groupe] = {}
        for c in a.colonnes:
            c.sens = ""
            if c.role not in ROLES_DEBIT:
                continue
            cle = _cle_groupe(c.libelle)
            g = par_cle.get(cle)
            if g is None or any(role == c.role for _, role in g.colonnes):
                nom = _nom_groupe(c.libelle)
                if g is not None and nom:
                    nom = f"{nom} ({c.lettre})"
                g = _Groupe(numero=len(groupes), nom=nom)
                groupes.append(g)
                par_cle[cle] = g
            g.colonnes.append((c.indice, c.role))
        categorie = any(c.role == "categorie" for c in a.colonnes)
        self.groupes = []
        for g in groupes:
            if categorie or any(role in ("tv", "vl") for _, role in g.colonnes):
                self.groupes.append(g)
            else:
                lettres = ", ".join(a.colonnes[j].lettre for j, _ in g.colonnes)
                a.avertissements.append(f"Colonne(s) {lettres} : pas de débit tous véhicules ni "
                                        "VL pour le même sens, ignorée(s).")
        # Disposition longue : le sens d'une ligne vient de la colonne « sens ».
        selon = ("selon la colonne " + ", ".join(a.colonnes[j].lettre for j in self.colonnes_sens)
                 if self.colonnes_sens else "")
        for g in self.groupes:
            nom = self._nom_groupe(g)
            for j, _ in g.colonnes:
                if not selon:
                    a.colonnes[j].sens = nom
                else:
                    a.colonnes[j].sens = selon + (f" · {nom}" if len(self.groupes) > 1 else "")
        if not self.groupes:
            a.erreurs.append("Aucune colonne de débit utilisable.")

    def _nom_groupe(self, g: _Groupe) -> str:
        if g.nom:
            return nom_de_sens(g.nom)
        if len(self.groupes) == 1 or self.colonnes_sens:
            return "Ensemble"
        return f"Colonne {self.a.colonnes[g.colonnes[0][0]].lettre}"

    def _sens(self, g: _Groupe, valeurs: tuple[str, ...]) -> tuple[str, str]:
        """Clé stable et nom d'un sens du fichier."""
        if not valeurs:
            return f"g{g.numero}", self._nom_groupe(g)
        morceaux = []
        for j, v in zip(self.colonnes_sens, valeurs):
            libelle = self.a.colonnes[j].libelle
            if re.fullmatch(r"\d{1,2}", v):
                prefixe = libelle if len(libelle) <= 20 and not libelle.startswith("Colonne ") \
                    else "Sens"
                morceaux.append(f"{prefixe[:1].upper()}{prefixe[1:]} {v}")
            else:
                morceaux.append(v)
        nom = " · ".join(morceaux)
        if len(self.groupes) > 1:
            nom = f"{nom} · {self._nom_groupe(g)}"
        return f"g{g.numero}:" + "|".join(valeurs), nom

    # ── Pas de temps et convention ────────────────────────────────────

    def pas(self) -> None:
        """Le pas est l'écart le plus fréquent entre deux périodes successives
        (ou la durée des intervalles « 08:00-08:15 »)."""
        a = self.a
        uniques = sorted({t for t in self.instants if t is not None})
        ecarts = [e for e in (round((y - x).total_seconds() / 60) for x, y in zip(uniques, uniques[1:]))
                  if e > 0]
        if self.intervalles:
            detecte = self.intervalles.most_common(1)[0][0]
        elif ecarts:
            detecte = Counter(ecarts).most_common(1)[0][0]
        else:
            detecte = None
        a.auto["pas_min"] = detecte
        pas = self.r.pas_min if self.r.pas_min in PAS_POSSIBLES else detecte
        if pas is None:
            a.erreurs.append("Une seule période dans le fichier : impossible de reconstituer "
                             "des débits horaires.")
            return
        if pas not in PAS_POSSIBLES:
            if pas % 1440 == 0:
                a.erreurs.append("Le fichier donne un total par jour : il faut des débits au moins "
                                 "horaires. Pour un trafic journalier, utilisez l'estimation à "
                                 "partir du TMJA.")
            elif pas > 60:
                a.erreurs.append(f"Pas de {pas} min : il faut des débits au moins horaires.")
            else:
                a.erreurs.append(f"Pas de {pas} min non reconnu : il doit diviser l'heure (5, 6, "
                                 "10, 15, 20, 30 ou 60 min). Corrigez « Pas de temps ».")
            return
        a.pas_min = pas
        if ecarts and self.r.pas_min not in PAS_POSSIBLES:
            reguliers = sum(1 for e in ecarts if e == pas) / len(ecarts)
            if reguliers < 0.9:
                a.avertissements.append(
                    f"Pas irrégulier : {round((1 - reguliers) * 100)} % des écarts entre périodes "
                    f"diffèrent de {pas} min (trous dans le comptage, ou pas mal détecté).")

    def convention(self) -> None:
        """L'heure d'une ligne marque-t-elle le début ou la fin de sa période ?
        « 24:00 » tranche pour la fin, un intervalle « 08:00-08:15 » pour le
        début. Sinon, un comptage qui commence à 00:15 et finit à 00:00 se
        lit en fin de période ; à défaut d'indice, en début, en le disant.
        Les instants sont ensuite calés sur la grille du pas (une seconde
        d'écart ne doit pas créer une période) et ramenés au début de
        période."""
        a = self.a
        pas = a.pas_min
        mots = set(jetons(" ".join(c.libelle for c in a.colonnes if c.role in ROLES_TEMPS)))
        uniques = sorted({t for t in self.instants if t is not None})
        certaine, detectee = True, "debut"
        if self.fin_vue:
            detectee = "fin"
        elif self.intervalles:
            detectee = "debut"
        elif mots & {"fin", "end"}:
            detectee = "fin"
        elif mots & {"debut", "start", "begin"}:
            detectee = "debut"
        elif uniques:
            premier = uniques[0].hour * 60 + uniques[0].minute
            dernier = uniques[-1].hour * 60 + uniques[-1].minute
            if premier == 0 or dernier == 1440 - pas:
                certaine = not (premier == pas or dernier == 0)
            elif premier == pas or dernier == 0:
                detectee = "fin"
                a.infos.append(f"Le comptage commence à {uniques[0]:%H:%M} et finit à "
                               f"{uniques[-1]:%H:%M} : chaque heure marque la fin de sa période.")
            else:
                certaine = False
        a.auto["convention"] = detectee
        reglee = self.r.convention in CONVENTIONS
        a.convention = self.r.convention if reglee else detectee
        if not reglee and not certaine:
            fin = 480 + pas
            a.avertissements.append(
                "Rien dans le fichier ne dit si l'heure d'une ligne marque le début ou la fin de "
                f"sa période : lue comme le début (« 08:00 » = de 08:00 à {fin // 60:02d}:"
                f"{fin % 60:02d}). Si elle en marque la fin, corrigez « Les heures marquent ».")
        decalage = timedelta(minutes=pas if a.convention == "fin" else 0)
        finaux: list[datetime | None] = []
        for t in self.instants:
            if t is not None:
                m = t.hour * 60 + t.minute + t.second / 60
                arrondi = round(m / pas) * pas
                if abs(m - arrondi) <= pas / 4:
                    t = datetime.combine(t.date(), time()) + timedelta(minutes=arrondi)
                t -= decalage
                if a.sans_date:
                    t = datetime.combine(JOUR_FICTIF, t.time())
            finaux.append(t)
        self.instants = finaux
        valides = [t for t in finaux if t is not None]
        a.debut, a.fin = min(valides), max(valides) + timedelta(minutes=pas)

    # ── Cumul par heure ───────────────────────────────────────────────

    def cumuler(self) -> None:
        """Lignes → périodes → heures. Une ligne répétée à l'identique compte
        une fois. Une période en double (même instant, même sens, même
        colonne) est additionnée si les doublons sont la règle (voies d'un
        même sens que rien ne distingue), sinon la dernière valeur
        l'emporte ; l'utilisateur peut trancher autrement.

        Écrit pour la vitesse : un fichier de 2 Mo compte 75 000 lignes, et
        l'aperçu se recalcule à chaque correction."""
        a = self.a
        j_cat = next((c.indice for c in a.colonnes if c.role == "categorie"), None)
        # Ce qui ne dépend pas de la ligne : colonnes de chaque groupe, avec le
        # diviseur des parts de PL données en pourcentage.
        groupes = []
        for g in self.groupes:
            colonnes = []
            for j, role in g.colonnes:
                diviseur = 1.0
                if role == "part_pl" and (self.profils[j].pourcent or (self.profils[j].maxi or 0) > 1):
                    diviseur = 100.0
                colonnes.append((j, role, diviseur, (role, j, "")))
            groupes.append((g, colonnes))
        cols_sens = self.colonnes_sens
        noms_sens: dict[tuple, tuple[str, str]] = {}
        somme: dict[tuple, dict] = {}
        derniere: dict[tuple, dict] = {}
        attendues: dict[str, set] = defaultdict(set)
        en_double: set = set()
        vues: set = set()
        identiques = sans_sens = 0
        for i, instant in zip(self.rangs, self.instants):
            if instant is None:
                continue
            ligne = self.lignes[i]
            n = len(ligne)
            # L'instant entre dans l'empreinte : sous des dates fusionnées, deux
            # lignes au texte identique peuvent être deux jours différents.
            empreinte = (instant, tuple(ligne))
            if empreinte in vues:
                identiques += 1
                continue
            vues.add(empreinte)
            valeurs_sens = tuple(ligne[j] if j < n else "" for j in cols_sens)
            categorie = None
            if j_cat is not None:
                texte = ligne[j_cat] if j_cat < n else ""
                categorie = (classe_categorie(texte), normaliser(texte)) if texte else None
            if not all(valeurs_sens) or (j_cat is not None and categorie is None):
                sans_sens += 1
                continue
            for g, colonnes in groupes:
                cle_nom = noms_sens.get((g.numero, valeurs_sens))
                if cle_nom is None:
                    cle_nom = noms_sens[(g.numero, valeurs_sens)] = self._sens(g, valeurs_sens)
                    self._noms.setdefault(*cle_nom)
                cle = cle_nom[0]
                cle_periode = (cle, instant)
                s = somme.get(cle_periode)
                if s is None:
                    s, d = somme[cle_periode], derniere[cle_periode] = {}, {}
                else:
                    d = derniere[cle_periode]
                prevues = attendues[cle]
                for j, role, diviseur, case in colonnes:
                    v = lire_nombre(ligne[j]) if j < n else None
                    if v is not None and diviseur != 1.0:
                        v /= diviseur
                    if categorie is not None:
                        case = (categorie[0] if role == "tv" else role, j, categorie[1])
                    if case in s:
                        en_double.add(cle_periode)
                        if v is not None:
                            s[case] = v if s[case] is None else s[case] + v
                        d[case] = v
                    else:
                        s[case] = d[case] = v
                        prevues.add(case)
        if identiques:
            a.infos.append(f"{_pluriel(identiques, 'ligne répétée', 'lignes répétées')} à "
                           f"l'identique, {'comptée' if identiques == 1 else 'comptées'} une "
                           "seule fois.")
        if sans_sens:
            a.avertissements.append(f"{_pluriel(sans_sens, 'ligne')} sans sens ou sans catégorie, "
                                    f"{'écartée' if sans_sens == 1 else 'écartées'}.")
        a.doublons = ""
        if en_double and a.sans_date:
            # Sans date, des heures répétées sont des jours différents : les
            # additionner ou n'en garder qu'un fausserait la journée type.
            a.erreurs.append("Sans colonne de date, chaque heure ne doit figurer qu'une fois par "
                             "sens : le fichier couvre plusieurs jours. Indiquez la colonne de "
                             "date dans le tableau des colonnes.")
            return
        if en_double:
            auto = "additionner" if len(en_double) > 0.5 * len(somme) else "derniere"
            a.auto["doublons"] = auto
            a.doublons = self.r.doublons if self.r.doublons in DOUBLONS else auto
            n = len({instant for _, instant in en_double})
            effet = ("leurs valeurs sont additionnées" if a.doublons == "additionner"
                     else "la dernière valeur est gardée")
            a.avertissements.append(
                f"{_pluriel(n, 'période revient', 'périodes reviennent')} plusieurs fois pour un "
                f"même sens : {effet}. Corrigez « Périodes en double » si besoin, ou désignez la "
                "colonne qui distingue ces lignes.")
        retenues = somme if a.doublons == "additionner" else derniere
        # Cases attendues de chaque sens, rangées par classe une fois pour toutes.
        classes: dict[str, dict[str, list]] = {}
        for cle, cases in attendues.items():
            rangees: dict[str, list] = defaultdict(list)
            for case in cases:
                rangees[case[0]].append(case)
            classes[cle] = rangees
        debut_heure: dict[datetime, datetime] = {}
        par_heure: dict[tuple, list] = defaultdict(list)
        for (cle, instant), cases in retenues.items():
            total, pl = _total_et_pl(cases, classes[cle])
            if total is None:
                continue
            heure = debut_heure.get(instant)
            if heure is None:
                heure = debut_heure[instant] = instant.replace(minute=0, second=0, microsecond=0)
            par_heure[(cle, heure)].append((total, pl))
        self._par_heure = par_heure
        self._unite()

    def _horaires(self, unite: str) -> tuple[dict[str, dict], int]:
        """Débit de chaque heure complète : somme des périodes (véhicules
        comptés) ou leur moyenne (débits en véh/h)."""
        attendu = 60 // self.a.pas_min
        horaires: dict[str, dict] = defaultdict(dict)
        incompletes: set[datetime] = set()      # une heure compte une fois, tous sens confondus
        for (cle, heure), periodes in self._par_heure.items():
            if len(periodes) != attendu:
                incompletes.add(heure)
                continue
            n = len(periodes) if unite == "debit_horaire" else 1
            pls = [p for _, p in periodes]
            horaires[cle][heure] = (sum(t for t, _ in periodes) / n,
                                    None if any(p is None for p in pls) else sum(pls) / n)
        return horaires, len(incompletes)

    def _unite(self) -> None:
        """Véhicules comptés (somme des périodes) ou débits en véh/h
        (moyenne) : l'en-tête le dit parfois (« véh/h ») ; sinon, des heures
        au-delà de 10 000 véh/h une fois les périodes additionnées
        trahissent des débits horaires."""
        a = self.a
        raison = ""
        if a.pas_min == 60:
            detectee = "vehicules"
        else:
            textes = " ".join(normaliser(f"{c.libelle} {self.unites.get(c.indice, '')}")
                              for c in a.colonnes if c.role in ROLES_DEBIT)
            if _RE_DEBIT_HORAIRE.search(textes):
                detectee = "debit_horaire"
            else:
                horaires, _ = self._horaires("vehicules")
                valeurs = [v for serie in horaires.values() for v, _ in serie.values()]
                trop = sum(1 for v in valeurs if v > DEBIT_MAX)
                detectee = "debit_horaire" if valeurs and trop > 0.05 * len(valeurs) else "vehicules"
                raison = "valeurs" if detectee == "debit_horaire" else ""
        a.auto["unite"] = detectee
        reglee = self.r.unite in UNITES and a.pas_min != 60
        a.unite = self.r.unite if reglee else detectee
        if not reglee and raison == "valeurs":
            a.avertissements.append(
                "Une fois additionnées, les périodes dépasseraient souvent 10 000 véh/h : les "
                "valeurs sont lues comme des débits en véh/h, moyennés sur l'heure. Corrigez "
                "« Valeurs » si ce sont des véhicules comptés.")
        elif not reglee and a.unite == "vehicules" and a.pas_min == 6:
            a.avertissements.append(
                "Pas de 6 min, courant pour les stations à boucles, qui donnent souvent des débits "
                "en véh/h : les valeurs sont lues comme des véhicules comptés pendant chaque "
                "période. Si ce sont des débits en véh/h, corrigez « Valeurs ».")
        horaires, a.heures_incompletes = self._horaires(a.unite)
        types = ("tous",) if a.sans_date else ("jo", "sa", "di", "tous")
        a.sens = []
        for cle, nom in self._noms.items():
            serie = horaires.get(cle)
            if not serie:
                continue
            releves = [(h, v, p) for h, (v, p) in sorted(serie.items())]
            a.sens.append(SensFichier(
                cle=cle, nom=nom, horaires=serie,
                profils={p.type_jour: p for p in profils_depuis_horaires(nom, releves, types=types)},
                avec_pl=any(p is not None for _, p in serie.values()),
                jours_lus=len({h.date() for h in serie})))

    # ── Bilan ─────────────────────────────────────────────────────────

    def bilan(self) -> None:
        a = self.a
        if not a.sens:
            a.erreurs.append("Aucune heure complète dans le fichier : vérifiez les colonnes de "
                             "date, d'heure et de débit, et le pas de temps.")
            return
        if a.heures_incompletes:
            une = a.heures_incompletes == 1
            a.avertissements.append(
                f"{_pluriel(a.heures_incompletes, 'heure incomplète', 'heures incomplètes')} "
                f"(périodes manquantes) {'écartée' if une else 'écartées'}.")
        if not any(s.profils.get("tous") for s in a.sens):
            a.erreurs.append(
                f"Aucun jour complet : un jour n'est retenu qu'avec au moins {HEURES_MIN_PAR_JOUR} "
                "heures complètes. Le comptage doit couvrir au moins une journée entière.")
            return
        ecartes = max(s.jours_lus - s.jours("tous") for s in a.sens)
        if ecartes and not a.sans_date:
            a.infos.append(f"{_pluriel(ecartes, 'jour incomplet', 'jours incomplets')} (moins de "
                           f"{HEURES_MIN_PAR_JOUR} heures complètes : souvent la pose et la dépose "
                           f"du compteur) {'écarté' if ecartes == 1 else 'écartés'}.")
        if not any(s.avec_pl for s in a.sens):
            a.infos.append("Le fichier ne distingue pas les PL : la part de PL de chaque heure "
                           "restera vide, et la part globale de l'étape trafic s'appliquera.")
        for c in self.colonnes_station:
            if len(self.profils[c.indice].valeurs) > 1:
                a.avertissements.append(
                    f"La colonne « {c.libelle} » prend plusieurs valeurs : le fichier semble réunir "
                    "plusieurs points de comptage. Ne gardez que celui du chantier.")
                break


def _somme_cases(cases: dict, prevues: list) -> float | None:
    """Somme des cases prévues ; None si l'une manque."""
    total = 0.0
    for case in prevues:
        v = cases.get(case)
        if v is None:
            return None
        total += v
    return total


def _total_et_pl(cases: dict, classes: dict[str, list]) -> tuple[float | None, float | None]:
    """Débit d'une période et, s'il est connu, dont PL. classes : les cases
    attendues du sens, rangées par classe (tv, vl, pl, autre, part_pl). Un
    total recomposé (VL + PL) exige toutes ses composantes : une case vide
    rend la période inconnue plutôt que de la sous-estimer."""
    if classes.get("tv"):
        total = _somme_cases(cases, classes["tv"])
    else:
        composantes = [classes[k] for k in ("vl", "pl", "autre") if classes.get(k)]
        total = 0.0 if composantes else None
        for prevues in composantes:
            v = _somme_cases(cases, prevues)
            if v is None:
                total = None
                break
            total += v
    if classes.get("pl"):
        pl = _somme_cases(cases, classes["pl"])
    elif classes.get("part_pl") and total is not None:
        part = _somme_cases(cases, classes["part_pl"])
        pl = None if part is None else total * part
    else:
        pl = None
    return total, pl
