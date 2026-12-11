"""
sources_parametrees.py — catalogue des sources prêtes à collecter.

Le catalogue est tenu à la main et versionné (cahier des charges § 4.1) ;
il est amorcé par le recensement (documentation/02_sources_donnees/), dont
chaque ligne garde la référence. Une source, c'est un adaptateur et ses
paramètres : pour un portail (OpenDataSoft, ArcGIS), l'adresse du jeu et la
correspondance de ses champs avec le format pivot.

Chaque réglage ci-dessous a été vérifié sur le service le 10 décembre 2026 :
fiche du jeu (champs, licence), filtres côté serveur, lecture complète du jeu
par l'adaptateur. Détail, pièges et manques :
documentation/04_donnees/etat_et_portails.md.

Usages :
- sources() rend les SourceParametree, lues par l'amorçage du catalogue
  (infratrafic_web.collecte) ; parametres_adaptateur() donne des paramètres
  complets (code de la source, licence, textes de describe()), car la
  collecte instancie l'adaptateur avec les seuls paramètres relus de la table ;
- en_dict() donne la ligne entière, avec nature, format et conditions de
  service tirés de describe() de l'adaptateur réglé ;
- instancier() rend l'adaptateur réglé d'une source.

Les tests vérifient, sans réseau, que chaque source s'instancie, a une
licence reconnue, et que sa correspondance ne lit que des champs du jeu
archivé dans les échantillons.
"""

from dataclasses import dataclass

from infratrafic_donnees.contrat import Adaptateur, ErreurSource, adaptateur

FIABILITES = ("A", "B", "C")


@dataclass(frozen=True)
class SourceParametree:
    """Une source prête à collecter : un adaptateur et ses paramètres."""
    code: str                   # unique et stable : clé de la source au catalogue
    nom: str
    fournisseur: str
    adaptateur: str             # code de l'adaptateur (contrat.REGISTRE)
    parametres: dict            # propres à la source : jeu, correspondance des champs…
    licence: str                # libellé, lu par contrat.licence_depuis_texte
    couverture: str
    territoire: str             # « FR », « D34 »… (codes du recensement)
    fiabilite: str              # A, B ou C, comme le recensement
    page: str = ""              # page du jeu, pour l'utilisateur
    frequence: str = ""
    recensement: str = ""       # identifiant(s) de ligne du recensement, séparés par « | »
    remarques: str = ""
    actif: bool = True

    def __post_init__(self):
        if self.fiabilite not in FIABILITES:
            raise ValueError(f"Source {self.code} : fiabilité A, B ou C.")

    def parametres_adaptateur(self) -> dict:
        """Tout ce que l'adaptateur reçoit : les paramètres de la source, plus
        son code (pivot.Station.source), sa licence et les textes de describe()."""
        return {
            **self.parametres,
            "source": self.code, "licence": self.licence, "nom": self.nom,
            "fournisseur": self.fournisseur, "couverture": self.couverture,
            "fiabilite": self.fiabilite, "frequence": self.frequence, "page": self.page,
        }

    def en_dict(self) -> dict:
        """Ligne de la table des sources : nature, format et conditions de
        service viennent de describe() de l'adaptateur réglé, la licence de
        licence(), en dict à trois états."""
        a = adaptateur(self.adaptateur, **self.parametres_adaptateur())
        d = a.describe()
        return {
            "code": self.code, "nom": self.nom, "fournisseur": self.fournisseur,
            "nature": d.nature, "url": self.page or d.url, "adaptateur": self.adaptateur,
            "parametres": self.parametres_adaptateur(), "licence": a.licence().en_dict(),
            "couverture": self.couverture, "territoire": self.territoire,
            "frequence": self.frequence or d.frequence, "format": d.format,
            "fiabilite": self.fiabilite, "conditions": d.conditions, "origine": "parametree",
            "recensement": self.recensement, "remarques": self.remarques, "actif": self.actif,
        }


# ── Les sources ───────────────────────────────────────────────────────

SOURCES: tuple[SourceParametree, ...] = (
    SourceParametree(
        code="dgitm-tmja-rrn",
        nom="TMJA du réseau routier national",
        fournisseur="Ministère chargé des transports (DGITM)",
        adaptateur="tmja_rrn",
        parametres={"jeu": "598892dcc751df3eae8bd6ec", "annee_min": 2019},
        licence="Licence Ouverte 1.0 (Etalab)",       # « fr-lo » sur data.gouv.fr
        couverture=("France métropolitaine hors Corse : réseau national complet jusqu'en 2019 "
                    "(4 695 sections), autoroutes concédées seules en 2022-2024 (1 100 sections)"),
        territoire="FR",
        fiabilite="A",
        page="https://www.data.gouv.fr/datasets/"
             "trafic-moyen-journalier-annuel-sur-le-reseau-routier-national",
        frequence="annuelle, irrégulière (2020 et 2021 manquent)",
        recensement="DG-598892dcc751df3eae8bd6ec",
        remarques=("Section de route, TMJA tous sens confondus et part de PL. Par défaut, "
                   "millésimes 2019 et suivants ; annee_min ou millesimes pour remonter à 2007."),
    ),
    SourceParametree(
        code="cd34-comptages",
        nom="Trafic de l'Hérault — données de comptage",
        fournisseur="Département de l'Hérault",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "www.herault-data.fr",
            "jeu": "trafic-de-l-herault-donnees-de-comptage",
            "champs": {
                "identifiant": "site_id",
                "nom": "lib",
                "position": {"latitude": "latitude", "longitude": "longitude"},
                "axe": "route_id",
                "pr": "{prc}+{abc:03d}",
                "sens": "sens",                       # 3 partout : les deux sens
                "annee": "annee",
                "tmja": "mja_tv_tcj",
                "tmja_pl": "mja_pl_tcj",
                "pct_pl": "mja_ppl_tcj",
                "commune": "commune",
                "departement": {"constante": "34"},
                "gestionnaire": {"constante": "Département de l'Hérault"},
                "type_reseau": {"constante": "departemental"},
            },
            # mje_tv_tcj est la moyenne estivale (juillet-août), pas les jours
            # ouvrés : vérifié sur les 1 080 lignes qui ont les deux mois.
            "champs_extra": {"type_poste": "type", "tmje": "mje_tv_tcj",
                             "section": "{prd}+{abd:03d} à {prf}+{abf:03d}"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture="Hérault, routes départementales : 245 sections, 2014-2025",
        territoire="D34",
        fiabilite="A",
        page="https://www.herault-data.fr/explore/dataset/trafic-de-l-herault-donnees-de-comptage/",
        frequence="annuelle",
        recensement="DEP-050",
        remarques=("Un poste par section (site_id), position du compteur. Moyennes mensuelles "
                   "(mjm_*) disponibles mais sans grandeur du pivot pour les recevoir."),
    ),
    SourceParametree(
        code="cd31-comptages",
        nom="Comptage routier sur la voirie départementale en Haute-Garonne",
        fournisseur="Département de la Haute-Garonne",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "data.haute-garonne.fr",
            "jeu": "comptage-routier-sur-la-voirie-departementale",
            "champs": {
                # Pas d'identifiant de poste : « id » change à chaque ligne.
                "identifiant": "{route}-PR{prd}+{abd}",
                "nom": "{lib_rte} PR {prd}+{abd:03d}",
                "position": "geo_point_2d",
                "axe": "route",
                "pr": "{prd}+{abd:03d}",
                "sens": {"constante": "deux_sens"},
                "annee": "annee_tra",
                "tmja": "tmja_tra",
                "pct_pl": "pl_tra",
                "departement": {"constante": "31"},
                "gestionnaire": {"constante": "Département de la Haute-Garonne"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"type_comptage": "etat_tra", "debut_periode": "deb_period_tra",
                             "fin_periode": "fin_period_tra"},
            "priorite": {"champ": "etat_tra", "ordre": ["Permanent", "Tournant", "Exceptionnel"]},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture="Haute-Garonne, routes départementales : 3 879 points, 2005-2025",
        territoire="D31",
        fiabilite="A",
        page="https://data.haute-garonne.fr/explore/dataset/"
             "comptage-routier-sur-la-voirie-departementale/",
        frequence="annuelle (fiche régénérée chaque nuit)",
        recensement="DEP-042",
        remarques=("Comptages permanents, tournants et exceptionnels (campagnes de 7 à 15 "
                   "jours) : plusieurs la même année au même PR sont moyennés, le permanent "
                   "d'abord. Part de PL nulle avant 2013 : non mesurée."),
    ),
    SourceParametree(
        code="cd01-comptages",
        nom="RD Pt de comptage (Ain)",
        fournisseur="Département de l'Ain",
        adaptateur="arcgis",
        parametres={
            "couche": "https://geodata.ain.fr/server/rest/services/Hosted/"
                      "externe_BDR_RD_AXE/FeatureServer/3",
            "champs": {
                # « identifiant » change à chaque ligne ; « section » est la
                # section de référence, que plusieurs postes successifs
                # partagent (jusqu'à 50 km d'écart) : on garde le poste.
                "identifiant": "{axe}-PR{plod}+{absd}",
                "nom": "{axe} PR {plod}+{absd:03d}",
                "axe": "axe",
                "pr": "{plod}+{absd:03d}",
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "mja_tv",
                "tmja_pl": "mja_pl",                  # 0 : PL non comptés (fiche du jeu)
                "departement": {"constante": "01"},
                "gestionnaire": {"constante": "Département de l'Ain"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"section": "section", "classe": "classe", "type_poste": "type",
                             "observations": "observations"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",       # « lov2 » sur data.gouv.fr
        couverture="Ain, routes départementales : 1 441 postes, 1999-2025",
        territoire="D01",
        fiabilite="A",
        page="https://www.data.gouv.fr/datasets/rd-pt-de-comptage-3",
        frequence="annuelle",
        recensement="DEP-001",
        remarques=("Moyenne journalière annualisée, deux sens. Millésime 2020 chargé deux "
                   "fois dans la couche : doublons exacts, regroupés."),
    ),
)


# Sources départementales : un module par département dans
# infratrafic_donnees/departements/ (voir son __init__). Importées ici, en fin
# de définition, pour que chaque module trouve SourceParametree.
from infratrafic_donnees import departements as _departements  # noqa: E402

SOURCES = SOURCES + _departements.sources()


def sources(actives_seulement: bool = True) -> list[SourceParametree]:
    """Les sources prêtes à collecter, dans l'ordre de branchement."""
    return [s for s in SOURCES if s.actif or not actives_seulement]


def source(code: str) -> SourceParametree:
    for s in SOURCES:
        if s.code == code:
            return s
    raise ErreurSource(f"Aucune source « {code} » au catalogue.")


def instancier(source_ou_code: "SourceParametree | dict | str") -> Adaptateur:
    """L'adaptateur d'une source, réglé par ses paramètres. Accepte un code,
    une SourceParametree ou une ligne rendue par en_dict()."""
    if isinstance(source_ou_code, dict):
        return adaptateur(source_ou_code["adaptateur"], **source_ou_code["parametres"])
    s = source(source_ou_code) if isinstance(source_ou_code, str) else source_ou_code
    return adaptateur(s.adaptateur, **s.parametres_adaptateur())
