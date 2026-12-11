"""
d28 — Eure-et-Loir : jeu « Localisation des compteurs de trafic routier » du
portail OpenDataSoft du Département (data.eurelien.fr).

Vérifié sur le service le 10 décembre 2026. Le Département publie deux jeux
jumeaux : les sections de comptage (870 lignes, géométrie de la section) et les
compteurs (866 points). Ils portent pour l'essentiel les mêmes comptages (857
en commun) ; le jeu des compteurs est retenu parce qu'il donne la position du
poste, là où la mesure est faite, pour un export dix fois plus léger.
Chaque poste n'a qu'un enregistrement, son dernier comptage (2021 à 2025) :
l'historique se construit au fil des collectes (identifiant stable).
Détail et pièges : documentation/04_donnees/departements_ods1.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

SOURCES = (
    SourceParametree(
        code="cd28-comptages",
        nom="Localisation des compteurs de trafic routier (Eure-et-Loir)",
        fournisseur="Département d'Eure-et-Loir",
        adaptateur="opendatasoft",
        parametres={
            "domaine": "data.eurelien.fr",
            "jeu": "compteur_trafic_routier",
            # Deux postes sur des routes de l'Orne (« 61_D0923 », « 61_D0928 »),
            # comptés par ce département : écartés.
            "filtre": "startswith(axe, '28_')",
            "champs": {
                # Pas d'identifiant de poste ; « section_p2 » est partagée par
                # deux postes à deux endroits. Route et PR du poste : uniques.
                "identifiant": "{axe}-PR{plod}+{absd}",
                "nom": "{origine_se} – {fin_sectio}",
                "position": "geo_point_2d",
                "axe": "axe",                         # « 28_D0011 1 » : voir motif_axe
                "pr": "{plod}+{absd:03d}",
                "sens": {"constante": "deux_sens"},
                "annee": "annee_comp",
                "tmja": "mja_tv",
                "tmja_pl": "mja_pl",
                # Pas de pct_pl : « pourcentag » est arrondi à l'entier (et vaut
                # 119 une fois) ; la part est recalculée par mja_pl / mja_tv.
                "departement": {"constante": "28"},
                "gestionnaire": {"constante": "Département d'Eure-et-Loir"},
                "type_reseau": {"constante": "departemental"},
            },
            # Axe sur une largeur fixe : « 28_ », lettre, quatre chiffres, puis
            # deux caractères de branche (« 28_D0011 1 » : D11-1 ; « 28_D013711 » :
            # D137-11 ; « 28_D0116 A » : D116A). La forme générale lirait la
            # branche collée comme une autre route (« D13711 », « D610 » pour la
            # D6-10 : 22 postes). Un axe hors de ce schéma (« 28_B0923052 ») passe
            # par la normalisation ordinaire.
            "motif_axe": r"^28_(?P<lettres>D)(?P<numero>\d{4})(?P<branche>[ 0-9A-Z]{0,2})$",
            "champs_extra": {"type_comptage": "type_compt", "section": "section_p2",
                             "pct_pl_publie": "pourcentag", "observations": "observatio"},
        },
        licence="Licence Ouverte v2.0 (Etalab)",
        couverture=("Eure-et-Loir, routes départementales : 864 postes, dernier comptage de "
                    "chaque poste (2021-2025)"),
        territoire="D28",
        fiabilite="A",
        page="https://data.eurelien.fr/explore/dataset/compteur_trafic_routier/",
        frequence="annuelle (dernier comptage de chaque poste ; mise à jour irrégulière)",
        recensement="DEP-039|DG-5eb1fe605d6996fdf17629b4",
        remarques=("Postes permanents (76) et tournants (788) ; un seul enregistrement par "
                   "poste, son dernier comptage. Part de PL recalculée (mja_pl / mja_tv), la "
                   "part publiée, arrondie, reste dans extra. 19 postes en limite reprennent la "
                   "mesure d'un département voisin (extra « observations »). Axes gardés tels "
                   "que publiés (« 28_D0011 1 » pour la D11-1)."),
    ),
)
