"""
tmja_rrn.py — TMJA du réseau routier national (DGITM), sur data.gouv.fr.

Jeu « Trafic moyen journalier annuel sur le réseau routier national »
(598892dcc751df3eae8bd6ec), ministère chargé des transports. Un CSV et un
shapefile par millésime : 2007 à 2019 pour tout le réseau national (concédé et
non concédé), puis 2022, 2023 et 2024 pour les seules autoroutes concédées
(fichiers « TMJA_RRNc »). 2020 et 2021 n'existent pas.

L'unité est la section de route, entre un PR de début et un PR de fin, avec le
TMJA tous sens confondus de la station qui la représente et sa part de PL.
D'où, au format pivot :
- une station par section, identifiée par sa route et ses deux PR
  (« A0001_95PR19+000_95PR20+499 ») : le jeu ne donne pas d'identifiant, et
  les sections sont redécoupées d'un millésime à l'autre ;
- sa position au milieu de la corde début-fin (Lambert-93 → WGS84), les deux
  extrémités dans extra pour mesurer une distance à la section ;
- par millésime, une mesure « tmja » et une mesure « pct_pl », sens
  « deux_sens ». La période est le millésime ; l'année réelle de la mesure,
  parfois antérieure (2024 : 288 sections mesurées en 2022), va dans extra.

Formats des millésimes, tous gérés (vérifiés le 10 décembre 2026) :
- 2007 à 2018 : tabulation, dates ISO, part de PL « RatioPL » (« ratioPL » en
  2018) ; type de comptage en clair jusqu'en 2017 (« Permanent horaire »,
  colonne « TypeComptageTrafic » en 2013-2014), en code en 2018 (1, 8) ;
  2015 sans « cumulD » ;
- 2019 : point-virgule, dates jj/mm/aaaa, code et libellé du type, « ratio_PL » ;
- 2022 à 2024 : comme 2019, plus la colonne « cote » (toujours « I »).
Partout : virgule décimale, coordonnées en Lambert-93, fins de ligne CRLF.

Pièges traités :
- 2019 donne la part de PL en pour mille sur les sections non concédées
  (valeurs entières) et en pour cent ailleurs (voir _diviseurs_pl) ;
- TMJA nul (2012 à 2016) ou vide : absent ; part de PL nulle : non mesurée ;
- part de PL de 60 % ou plus : écartée. Aucune section crédible n'en
  approche : le maximum vraisemblable des seize millésimes est de 50,6 % (A43
  en Maurienne, 2007), la RCEA (A79) plafonne à 48,5 %. Sont ainsi écartées la
  sentinelle « 100 » de 2014 (21 sections), les six sections de l'A43 à
  6 285 – 12 724 de 2022-2024, et neuf valeurs de 66 à 99 % (2011, 2017, 2019)
  que les millésimes voisins démentent (A621 : 3,4 % en 2018, 90,1 % en 2019) ;
- « anneeMesureTrafic » à 0 ou vide : inconnue.
"""

import csv
import io
import json
import re
import statistics
from collections import Counter

from infratrafic_donnees import geo
from infratrafic_donnees.adaptateurs.opendatasoft import controle_licence, maintenant
from infratrafic_donnees.contrat import (
    LICENCES, Adaptateur, Brut, Description, ErreurSource, Licence, Zone, enregistrer,
    licence_depuis_texte,
)
from infratrafic_donnees.http import obtenir
from infratrafic_donnees.pivot import Lot, Mesure, Station

JEU = "598892dcc751df3eae8bd6ec"
PAGE = ("https://www.data.gouv.fr/datasets/"
        "trafic-moyen-journalier-annuel-sur-le-reseau-routier-national")
API_JEU = "https://www.data.gouv.fr/api/1/datasets/{jeu}/"
LICENCE_PAR_DEFAUT = LICENCES["etalab-1.0"].nom
ANNEE_MIN_PAR_DEFAUT = 2019      # dernier millésime complet, puis les concédés

# Identifiants de licence de data.gouv.fr → libellé lisible par
# contrat.licence_depuis_texte. « fr-lo » est la Licence Ouverte 1.0 (2014) :
# son titre (« Licence Ouverte / Open Licence ») ne dit pas la version.
LICENCES_DATAGOUV = {
    "fr-lo": "Licence Ouverte 1.0 (Etalab)",
    "lov2": "Licence Ouverte 2.0 (Etalab)",
    "odc-odbl": "Open Database License (ODbL)",
    "notspecified": "",
}

# Colonne du pivot → noms possibles dans les fichiers (en minuscules).
COLONNES = {
    "route": ("route",),
    "longueur": ("longueur",),
    "prd": ("prd",), "depprd": ("depprd",), "concessionprd": ("concessionprd",),
    "absd": ("absd",), "xd": ("xd",), "yd": ("yd",),
    "prf": ("prf",), "depprf": ("depprf",), "concessionprf": ("concessionprf",),
    "absf": ("absf",), "xf": ("xf",), "yf": ("yf",),
    "date": ("datereferentiel",),
    "annee_mesure": ("anneemesuretrafic",),
    "type_comptage": ("typecomptagetrafic_lib", "typecomptagetrafic"),
    "tmja": ("tmja",),
    "ratio_pl": ("ratio_pl", "ratiopl"),
}
OBLIGATOIRES = ("route", "prd", "depprd", "absd", "xd", "yd",
                "prf", "depprf", "absf", "xf", "yf", "tmja")
TYPES_COMPTAGE = {"1": "Permanent horaire", "8": "Temporaire journalier"}
PART_PL_MAX = 0.6                # au-delà : erreur de saisie (voir en tête)

_ANNEE = re.compile(r"(?<!\d)(?:19|20)\d{2}(?!\d)")
_ROUTE = re.compile(r"^([AN])0*(\d+)(.*)$")


def licence_datagouv(identifiant: str) -> str:
    """Libellé d'une licence de data.gouv.fr, à partir de son identifiant."""
    return LICENCES_DATAGOUV.get(identifiant or "", identifiant or "")


def _nombre(texte: str | None) -> float | None:
    t = (texte or "").strip().replace(",", ".")
    if not t:
        return None
    try:
        return float(t)
    except ValueError:
        return None


def _entier(texte: str | None) -> int | None:
    v = _nombre(texte)
    return None if v is None else int(round(v))


def _departement(texte: str | None) -> str:
    t = (texte or "").strip().upper()
    return t.zfill(2) if t.isdigit() else t


def _pr(pr: int, abscisse: int) -> str:
    """« 19+000 » ; une abscisse négative (avant le PR) s'écrit « 2-981 »."""
    return f"{pr}+{abscisse:03d}" if abscisse >= 0 else f"{pr}-{-abscisse:03d}"


def axe_route(route: str) -> str:
    """« A0001 » → « A1 », « N0007 » → « N7 » ; les autres noms tels quels
    (« BPNL », « 31D0044 »)."""
    m = _ROUTE.match(route)
    return f"{m.group(1)}{int(m.group(2))}{m.group(3)}" if m else route


def millesimes_disponibles(fiche: dict) -> dict[int, dict]:
    """Millésime → ressource CSV de la fiche data.gouv.fr du jeu.

    Le millésime est l'année du titre (« TMJA_RRNc_2024 », « TMJA 2015 »,
    « TMJA_2017.csv ») ou, à défaut, du nom de fichier ; les shapefiles sont
    ignorés. Deux CSV pour la même année : le plus récent l'emporte."""
    trouves: dict[int, dict] = {}
    for r in fiche.get("resources") or []:
        url = r.get("url") or ""
        if (r.get("format") or "").lower() != "csv" and not url.lower().endswith(".csv"):
            continue
        m = _ANNEE.search(r.get("title") or "") or _ANNEE.search(url.rsplit("/", 1)[-1])
        if not m:
            continue
        annee = int(m.group(0))
        ressource = {
            "url": url, "titre": r.get("title") or "",
            "modifie_le": r.get("last_modified") or "",
            "perimetre": ("autoroutes concédées"
                          if "rrnc" in f"{r.get('title')} {url}".lower() else "réseau national"),
        }
        if annee not in trouves or ressource["modifie_le"] > trouves[annee]["modifie_le"]:
            trouves[annee] = ressource
    return dict(sorted(trouves.items()))


def _decoder(octets: bytes) -> str:
    for encodage in ("utf-8-sig", "cp1252"):
        try:
            return octets.decode(encodage)
        except UnicodeDecodeError:
            continue
    return octets.decode("latin-1")


def _lire_csv(octets: bytes) -> tuple[dict[str, int], list[list[str]]]:
    """En-tête (nom en minuscules → rang) et lignes d'un millésime ; le
    séparateur (tabulation jusqu'en 2018, point-virgule ensuite) se lit sur
    l'en-tête."""
    texte = _decoder(octets)
    premiere = texte.split("\n", 1)[0]
    separateur = max((";", "\t", ","), key=premiere.count)
    lignes = list(csv.reader(io.StringIO(texte, newline=""), delimiter=separateur))
    if not lignes:
        return {}, []
    entete = {nom.strip().lower(): rang for rang, nom in enumerate(lignes[0])}
    return entete, [l for l in lignes[1:] if any(c.strip() for c in l)]


def _diviseurs_pl(lignes: list[dict]) -> dict[str, int]:
    """Diviseur des parts de PL écrites sans décimale, par type de section.

    Le millésime 2019 donne la part de PL en pour mille sur les sections non
    concédées (valeurs entières, médiane 109) et en pour cent ailleurs (valeurs
    à décimales, médiane 13,7) : comparées aux mêmes sections en 2018, ses
    valeurs entières sont dix fois plus grandes (médiane du rapport : 10,08 sur
    1 689 sections). Plutôt que de viser l'année 2019 en dur, on examine chaque
    millésime : au moins 20 valeurs entières de médiane supérieure à 40 sont des
    pour mille, aucune part de PL médiane du réseau n'approchant 40 %."""
    entieres: dict[str, list[float]] = {}
    for l in lignes:
        brut = l["ratio_pl"]
        v = _nombre(brut)
        if v is not None and "," not in brut and "." not in brut:
            entieres.setdefault(l.get("concessionprd", ""), []).append(v)
    return {cle: 1000 if len(vals) >= 20 and statistics.median(vals) > 40 else 100
            for cle, vals in entieres.items()}


@enregistrer
class TmjaRrn(Adaptateur):
    """TMJA du réseau routier national, millésime par millésime.

    Paramètres : jeu (défaut : JEU), millesimes (liste d'années à prendre),
    annee_min (défaut 2019, quand ni millesimes ni depuis ne sont donnés),
    licence (défaut : Licence Ouverte 1.0, celle du jeu), source (code de la
    source dans le catalogue), et pour describe() : nom, fournisseur,
    couverture, fiabilite, frequence, page."""

    code = "tmja_rrn"

    def __init__(self, **parametres):
        super().__init__(**parametres)
        self.jeu = parametres.get("jeu") or JEU
        self.source = parametres.get("source") or self.code

    def describe(self) -> Description:
        p = self.parametres
        return Description(
            code=self.code,
            nom=p.get("nom") or "TMJA du réseau routier national",
            fournisseur=p.get("fournisseur") or "Ministère chargé des transports (DGITM)",
            nature="fichier",
            url=p.get("page") or PAGE,
            couverture=p.get("couverture") or (
                "France métropolitaine hors Corse : réseau national complet de 2007 à 2019, "
                "autoroutes concédées seules en 2022-2024"),
            frequence=p.get("frequence") or "annuelle, irrégulière",
            format="CSV (point-virgule ou tabulation, virgule décimale, Lambert-93)",
            fiabilite=p.get("fiabilite") or "A",
            conditions=("Fichiers statiques de data.gouv.fr, sans compte ni quota annoncé. Une "
                        "collecte : la fiche du jeu par l'API, puis un CSV par millésime "
                        "(160 à 740 Ko), une seconde au moins entre deux requêtes."),
        )

    def licence(self) -> Licence:
        return licence_depuis_texte(self.parametres.get("licence") or LICENCE_PAR_DEFAUT)

    def _millesimes_choisis(self, disponibles: dict[int, dict], depuis: str | None) -> list[int]:
        demandes = self.parametres.get("millesimes")
        if demandes:
            choisis = sorted(int(a) for a in demandes if int(a) in disponibles)
            manquants = sorted(set(int(a) for a in demandes) - set(disponibles))
            if manquants and not choisis:
                raise ErreurSource(f"TMJA RRN : millésime(s) {manquants} absent(s) du jeu "
                                   f"(disponibles : {sorted(disponibles)}).")
            return choisis
        m = _ANNEE.search(depuis or "")
        annee_min = int(m.group(0)) if m else int(self.parametres.get("annee_min")
                                                   or ANNEE_MIN_PAR_DEFAUT)
        return [a for a in disponibles if a >= annee_min]

    def fetch(self, zone: Zone | None = None, depuis: str | None = None) -> Brut:
        url_api = API_JEU.format(jeu=self.jeu)
        reponse = obtenir(url_api)
        try:
            fiche = json.loads(reponse.contenu)
        except ValueError as exc:
            raise ErreurSource(f"TMJA RRN : fiche du jeu illisible ({url_api}).") from exc
        disponibles = millesimes_disponibles(fiche)
        choisis = self._millesimes_choisis(disponibles, depuis)
        if not choisis:
            raise ErreurSource(f"TMJA RRN : aucun millésime CSV à collecter "
                               f"(disponibles : {sorted(disponibles)}).")
        fichiers = {"jeu.json": reponse.contenu}
        for annee in choisis:
            fichiers[f"tmja_{annee}.csv"] = obtenir(disponibles[annee]["url"]).contenu
        return Brut(
            fichiers=fichiers, url=url_api, recupere_le=maintenant(),
            meta={
                "jeu": self.jeu,
                "licence_source": licence_datagouv(fiche.get("license") or ""),
                "modifie_le": fiche.get("last_modified") or "",
                "millesimes": {str(a): disponibles[a] for a in choisis},
                "zone": [zone.sud, zone.ouest, zone.nord, zone.est] if zone else None,
                "depuis": depuis,
            },
        )

    # ── Normalisation ─────────────────────────────────────────────────

    def _lignes(self, nom: str, octets: bytes) -> tuple[int, list[dict]]:
        """Millésime et lignes d'un fichier, colonnes ramenées aux noms du pivot."""
        entete, lignes = _lire_csv(octets)
        rangs = {}
        for cle, noms in COLONNES.items():
            rang = next((entete[n] for n in noms if n in entete), None)
            if rang is not None:
                rangs[cle] = rang
        manquantes = [c for c in OBLIGATOIRES if c not in rangs]
        if manquantes:
            raise ErreurSource(f"TMJA RRN, {nom} : colonne(s) absente(s) : "
                               f"{', '.join(manquantes)} (en-tête lu : {', '.join(entete)}).")
        lues = [{cle: (l[r] if r < len(l) else "").strip() for cle, r in rangs.items()}
                for l in lignes]
        dates = Counter(m.group(0) for l in lues
                        if (m := _ANNEE.search(l.get("date", ""))))
        m = _ANNEE.search(nom)
        if dates:
            annee = int(dates.most_common(1)[0][0])
        elif m:
            annee = int(m.group(0))
        else:
            raise ErreurSource(f"TMJA RRN, {nom} : millésime introuvable (ni date de "
                               f"référence, ni année dans le nom du fichier).")
        return annee, lues

    def normalize(self, brut: Brut) -> Lot:
        lot = Lot()
        if "jeu.json" in brut.fichiers:
            fiche = json.loads(brut.fichiers["jeu.json"])
            lot.avertissements += controle_licence(
                licence_datagouv(fiche.get("license") or ""), self.licence(), "data.gouv.fr")
        millesimes = sorted((self._lignes(nom, octets) for nom, octets in brut.fichiers.items()
                             if nom.lower().endswith(".csv")), key=lambda m: m[0])
        if not millesimes:
            raise ErreurSource("TMJA RRN : aucun fichier CSV dans le brut.")
        zone = Zone(*brut.meta["zone"]) if brut.meta.get("zone") else None
        # Périmètre de chaque millésime : relu dans la fiche archivée, sinon
        # dans les métadonnées de la collecte.
        perimetres = {int(a): r.get("perimetre", "")
                      for a, r in (brut.meta.get("millesimes") or {}).items()}
        if "jeu.json" in brut.fichiers:
            perimetres.update({a: r["perimetre"] for a, r in millesimes_disponibles(fiche).items()})

        stations: dict[str, Station] = {}
        millesimes_station: dict[str, list[int]] = {}
        vues: set[tuple] = set()
        for annee, lignes in millesimes:
            c = Counter()
            exemples_aberrants = []
            diviseurs = _diviseurs_pl(lignes) if lignes and "ratio_pl" in lignes[0] else {}
            for l in lignes:
                route = l["route"]
                pr_d, abs_d, pr_f, abs_f = (_entier(l[k]) for k in ("prd", "absd", "prf", "absf"))
                dep_d, dep_f = _departement(l["depprd"]), _departement(l["depprf"])
                if not route or None in (pr_d, abs_d, pr_f, abs_f) or not dep_d or not dep_f:
                    c["sans_reperage"] += 1
                    continue
                identifiant = f"{route}_{dep_d}PR{_pr(pr_d, abs_d)}_{dep_f}PR{_pr(pr_f, abs_f)}"

                # Mesures
                valeurs = {}
                tmja = _nombre(l["tmja"])
                if tmja is not None and tmja > 0:
                    valeurs["tmja"] = tmja
                elif tmja is not None:
                    c["tmja_nul"] += 1
                ratio = _nombre(l.get("ratio_pl"))
                if ratio is not None:
                    brut_ratio = l["ratio_pl"]
                    entier = "," not in brut_ratio and "." not in brut_ratio
                    diviseur = diviseurs.get(l.get("concessionprd", ""), 100) if entier else 100
                    part = round(ratio / diviseur, 6)
                    if diviseur == 1000:
                        c["pour_mille"] += 1
                    if part == 0:
                        c["pl_nul"] += 1
                    elif not 0 < part < PART_PL_MAX:
                        c["pl_aberrant"] += 1
                        if len(exemples_aberrants) < 3:
                            exemples_aberrants.append(f"{route} {dep_d}PR{pr_d} ({brut_ratio})")
                    else:
                        valeurs["pct_pl"] = part
                if not valeurs:
                    c["sans_mesure"] += 1
                    continue

                # Position : milieu de la corde, extrémités dans extra
                xd, yd, xf, yf = (_nombre(l[k]) for k in ("xd", "yd", "xf", "yf"))
                debut = fin = milieu = None
                if None not in (xd, yd, xf, yf) and min(xd, yd, xf, yf) > 0:
                    milieu = geo.lambert93_vers_wgs84((xd + xf) / 2, (yd + yf) / 2)
                    if geo.dans_la_france(*milieu):
                        debut = geo.lambert93_vers_wgs84(xd, yd)
                        fin = geo.lambert93_vers_wgs84(xf, yf)
                    else:
                        milieu = None
                        c["hors_france"] += 1
                else:
                    c["sans_position"] += 1
                if zone is not None:
                    if debut is None or not _coupe_la_zone(debut, fin, zone):
                        c["hors_zone"] += 1
                        continue

                cle = (identifiant, annee)
                if cle in vues:
                    c["doublon"] += 1
                    continue
                vues.add(cle)

                concede = l.get("concessionprd", "").upper() == "C"
                extra_mesure = {}
                annee_mesure = _entier(l.get("annee_mesure"))
                if annee_mesure and annee_mesure > 1900:
                    extra_mesure["annee_mesure"] = annee_mesure
                    if annee_mesure != annee:
                        c["mesure_anterieure"] += 1
                type_comptage = l.get("type_comptage", "")
                if type_comptage:
                    extra_mesure["type_comptage"] = TYPES_COMPTAGE.get(type_comptage, type_comptage)
                for grandeur, valeur in valeurs.items():
                    lot.mesures.append(Mesure(identifiant, grandeur, "annee", str(annee), valeur,
                                              sens="deux_sens", extra=dict(extra_mesure)))

                axe = axe_route(route)
                lieu = (f"du PR {_pr(pr_d, abs_d)} au PR {_pr(pr_f, abs_f)} ({dep_d})"
                        if dep_d == dep_f else
                        f"du PR {_pr(pr_d, abs_d)} ({dep_d}) au PR {_pr(pr_f, abs_f)} ({dep_f})")
                millesimes_station.setdefault(identifiant, []).append(annee)
                stations[identifiant] = Station(   # le millésime le plus récent l'emporte
                    source=self.source, identifiant=identifiant, nom=f"{axe}, {lieu}",
                    latitude=round(milieu[0], 7) if milieu else None,
                    longitude=round(milieu[1], 7) if milieu else None,
                    axe=axe, pr=_pr(pr_d, abs_d), sens="deux_sens",
                    libelle_sens="tous sens confondus",
                    gestionnaire="Société concessionnaire d'autoroute" if concede else "État",
                    type_reseau="autoroute_concedee" if concede else "national",
                    departement=dep_d,
                    extra={
                        "route": route,
                        "longueur_m": _nombre(l.get("longueur")),
                        "debut": _extremite(debut, dep_d, _pr(pr_d, abs_d), l.get("concessionprd")),
                        "fin": _extremite(fin, dep_f, _pr(pr_f, abs_f), l.get("concessionprf")),
                        "millesimes": millesimes_station[identifiant],
                    },
                )
            lot.avertissements += _avertissements(annee, c, exemples_aberrants,
                                                  perimetres.get(annee, ""))
        lot.stations = sorted(stations.values(), key=lambda s: s.identifiant)
        return lot


def _coupe_la_zone(debut: tuple, fin: tuple, zone: Zone) -> bool:
    """La boîte de la section (début, fin) touche-t-elle la zone ? Large, mais
    une section de plusieurs kilomètres qui traverse une petite zone, extrémités
    dehors, n'est pas perdue."""
    sud, nord = min(debut[0], fin[0]), max(debut[0], fin[0])
    ouest, est = min(debut[1], fin[1]), max(debut[1], fin[1])
    return sud <= zone.nord and nord >= zone.sud and ouest <= zone.est and est >= zone.ouest


def _extremite(position: tuple | None, departement: str, pr: str, concession: str | None) -> dict:
    return {
        "latitude": round(position[0], 7) if position else None,
        "longitude": round(position[1], 7) if position else None,
        "departement": departement, "pr": pr, "concession": (concession or "").upper(),
    }


def _avertissements(annee: int, c: Counter, exemples: list[str], perimetre: str) -> list[str]:
    phrases = {
        "sans_reperage": "{n} ligne(s) sans route ou sans PR, ignorée(s).",
        "tmja_nul": "{n} TMJA nul(s), lu(s) comme absent(s).",
        "sans_mesure": "{n} section(s) sans TMJA ni part de PL, ignorée(s).",
        "pour_mille": "{n} part(s) de PL écrite(s) en pour mille (valeurs entières), "
                      "converties.",
        "pl_nul": "{n} part(s) de PL nulle(s), lue(s) comme non mesurée(s).",
        "pl_aberrant": "{n} part(s) de PL de 60 % ou plus, écartée(s)",
        "hors_france": "{n} section(s) aux coordonnées hors de France, sans position.",
        "sans_position": "{n} section(s) sans coordonnées.",
        "hors_zone": "{n} section(s) hors de la zone, écartée(s).",
        "doublon": "{n} section(s) en double, seule la première est gardée.",
        "mesure_anterieure": "{n} section(s) mesurée(s) avant le millésime (année de mesure "
                             "dans extra).",
    }
    lignes = []
    if perimetre == "autoroutes concédées":
        lignes.append(f"TMJA {annee} : millésime limité aux autoroutes concédées.")
    for motif, phrase in phrases.items():
        if c.get(motif):
            texte = phrase.format(n=c[motif])
            if motif == "pl_aberrant":
                texte += f" : {', '.join(exemples)}{'…' if c[motif] > len(exemples) else ''}."
            lignes.append(f"TMJA {annee} : {texte}")
    return lignes
