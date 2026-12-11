"""
d06.py — Alpes-Maritimes : comptages routiers du Département, en fichiers CSV.

Deux jeux sur data.gouv.fr (fichiers hébergés par DataSud), Licence Ouverte
2.0 :
- comptages permanents : une ligne par station (50), une colonne par année
  (« tmja_2012 » à « tmja_2025 », sans 2018), avec les deux sens à part
  (« tmja_AAAA_s1 », « _s2 ») et les PL par jour (« nb_pl_AAAA ») ; 0 veut dire
  « pas de comptage » ;
- comptages temporaires : une ligne par campagne d'une à deux semaines (1 531,
  de 2004 à 2026), TMJ des jours comptés, sans redressement annuel.

Vérifié le 10 décembre 2026 (fichiers du 20 mai 2026). Détail, pièges et
chiffres : documentation/04_donnees/departements_fichiers.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

_PAGE = "https://www.data.gouv.fr/datasets/{}/"
_GESTIONNAIRE = {"constante": "Département des Alpes-Maritimes"}

SOURCES = (
    SourceParametree(
        code="cd06-comptages-permanents",
        nom="Comptages routiers permanents (Alpes-Maritimes)",
        fournisseur="Département des Alpes-Maritimes",
        adaptateur="fichier",
        parametres={
            "fichiers": [{"datagouv": "68108b02b49b7c6c559e6b71", "ressource": {"format": "csv"}}],
            # Une colonne par année : dépliée en une ligne par station et par année.
            "colonnes_annuelles": {"tmja": "tmja_{annee}", "tmja_s1": "tmja_{annee}_s1",
                                   "tmja_s2": "tmja_{annee}_s2", "nb_pl": "nb_pl_{annee}"},
            "valeurs_absentes": [0],
            # Une station hors service garde sa dernière valeur plusieurs années
            # (station 9 : 13 394 de 2019 à 2023, « Donnée TMJA 2010 ») : la
            # répétition exacte d'une année sur l'autre est écartée.
            "valeurs_reportees": "ecarter",
            "champs": {
                "identifiant": "id",
                "nom": "{route} {localisation}",
                "position": {"latitude": "lat", "longitude": "lon"},
                "axe": "route",                         # « RD2085 » → « D2085 »
                "sens": {"constante": "deux_sens"},
                "annee": "annee_colonne",
                "tmja": "tmja",
                "tmja_pl": "nb_pl",                     # PL par jour, deux sens
                "commune": "commune",
                "departement": {"constante": "06"},
                "gestionnaire": _GESTIONNAIRE,
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"tmja_sens_1": "tmja_s1", "tmja_sens_2": "tmja_s2",
                             "libelle_sens_1": "sens1", "libelle_sens_2": "sens2",
                             "code_station": "code_station", "type_station": "type_station"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Alpes-Maritimes, routes départementales : 50 stations de comptage "
                    "permanent, 2012-2025 (sans 2018)"),
        territoire="D06",
        fiabilite="A",
        page=_PAGE.format("68108b02b49b7c6c559e6b71"),
        frequence="annuelle (colonnes ajoutées chaque année)",
        recensement="DEP-009|DG-68108b02b49b7c6c559e6b71",
        remarques=("TMJA deux sens par station et par année, PL par jour ; TMJA de chaque sens "
                   "et libellés des sens dans extra. 0 = pas de comptage. Un TMJA identique à "
                   "celui de l'année précédente est lu comme reporté (station hors service) "
                   "et écarté. Position en WGS84 (colonnes lat, lon)."),
    ),
    SourceParametree(
        code="cd06-comptages-temporaires",
        nom="Comptages routiers temporaires (Alpes-Maritimes)",
        fournisseur="Département des Alpes-Maritimes",
        adaptateur="fichier",
        parametres={
            "fichiers": [{"datagouv": "68108b06b49b7c6c559e6b76", "ressource": {"format": "csv"}}],
            # Routes départementales seules : le fichier compte aussi des voies
            # communales, métropolitaines (RM) et l'autoroute.
            "filtre": {"route": r"^RD\d"},
            "champs": {
                # Pas de code de poste : un poste est une route et une position ;
                # une campagne refaite au même point (118 points) rejoint la même
                # station.
                "identifiant": "{route} {lat},{lon}",
                "nom": "{route}, {commune}",
                "position": {"latitude": "lat", "longitude": "lon"},
                "axe": "route",
                "sens": {"constante": "deux_sens"},
                "annee": "annee",
                "tmja": "tmj_tv",           # TMJ des jours de la campagne, deux sens
                "tmja_pl": "nb_pl",
                "commune": "commune",
                "departement": {"constante": "06"},
                "gestionnaire": _GESTIONNAIRE,
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {
                "mesure": {"constante": "TMJ de la campagne de comptage (une à deux semaines), "
                                        "non redressé en moyenne annuelle"},
                "periode": "periode", "tmj_sens_1": "tmj_tv_s1", "tmj_sens_2": "tmj_tv_s2",
                "libelle_sens_1": "sens1", "libelle_sens_2": "sens2",
                "type_station": "type_station",
            },
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Alpes-Maritimes, routes départementales : environ 1 300 postes de "
                    "comptage temporaire, 2004-2026"),
        territoire="D06",
        fiabilite="A",
        page=_PAGE.format("68108b06b49b7c6c559e6b76"),
        frequence="au fil des campagnes (fichier republié plusieurs fois par an)",
        recensement="DEP-010|DG-68108b06b49b7c6c559e6b76",
        remarques=("Campagnes d'une à deux semaines : la valeur est le trafic moyen des jours "
                   "comptés, pas un TMJA redressé (période et nature dans extra). Deux "
                   "campagnes au même point la même année sont moyennées. Routes "
                   "départementales seules (« RD… »)."),
    ),
)
