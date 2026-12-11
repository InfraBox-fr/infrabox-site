"""
d37.py — Indre-et-Loire : comptages routiers du Département, millésime 2025.

Service ArcGIS Online « OD_Routes » du Département (Direction des routes et
des mobilités), deux couches de polylignes, une par série :
- 33 : « Comptages routiers permanents (2025) », 76 sections ;
- 34 : « Comptages routiers temporaires (2025) », 254 sections.
Les millésimes 2010 à 2024 sont dans des services distincts
(« Comptages_routiers_permanents_(AAAA) », « …temporaires_(AAAA) ») ; les
sections sont les mêmes d'une année à l'autre (246 des 254 sections
temporaires de 2025 ont leur milieu à moins de 50 m d'une section de 2024) :
le dernier millésime couvre le réseau suivi.

Vérifié sur le service le 10 décembre 2026 (fiche des couches, lecture
complète). Licence : « Licence Ouverte v2.0 » sur l'item ArcGIS de chaque
couche (licenseInfo). Détail, pièges et chiffres :
documentation/04_donnees/departements_arcgis.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

_SERVICE = ("https://services-eu1.arcgis.com/pN4r55LW9lt5IhRc/arcgis/rest/services/"
            "OD_Routes/FeatureServer")
_ITEM = "https://www.arcgis.com/home/item.html?id="


def _parametres(couche: int) -> dict:
    return {
        "couche": f"{_SERVICE}/{couche}",
        "champs": {
            # En 2025, « sect », « origine » et « extremite » sont vides : pas
            # d'identifiant de section. La route et la longueur de la section
            # (au mètre, Lambert CC47) n'ont aucun doublon et ne changent pas
            # si la couche est republiée, contrairement à objectid_1.
            "identifiant": "{idroute}-L{Shape__Length:.0f}",
            "nom": "{idroute}, section de {Shape__Length:.0f} m",
            "axe": "idroute",                     # « 37_D943 », laissé tel quel
            "sens": {"constante": "deux_sens"},   # TMJA deux sens cumulés
            "annee": "annee",                     # texte : filtré à la normalisation
            "tmja": "mja",
            "tmja_pl": "pl",                      # PL par jour ; 0 partout en temporaire
            "departement": {"constante": "37"},
            "gestionnaire": {"constante": "Département d'Indre-et-Loire"},
            "type_reseau": {"constante": "departemental"},
        },
        "champs_extra": {"type_comptage": "typecomp", "evolution_pct": "evolution",
                         "longueur_m": "{Shape__Length:.0f}"},
    }


SOURCES = (
    SourceParametree(
        code="cd37-comptages-permanents",
        nom="Comptages routiers permanents 2025 (Indre-et-Loire)",
        fournisseur="Département d'Indre-et-Loire",
        adaptateur="arcgis",
        parametres=_parametres(33),
        licence="Licence Ouverte v2.0",
        couverture="Indre-et-Loire, routes départementales : 76 sections à comptage permanent, 2025",
        territoire="D37",
        fiabilite="A",
        page=_ITEM + "a748089c395842698d67fddf6efc4477",
        frequence="annuelle (une couche par millésime)",
        recensement="DEP-056",
        remarques=("Section de route (polyligne), position au milieu de la section. TMJA et "
                   "PL par jour, deux sens cumulés ; évolution sur un an dans extra. "
                   "Identifiant : route et longueur de la section, faute de code de section "
                   "en 2025."),
    ),
    SourceParametree(
        code="cd37-comptages-temporaires",
        nom="Comptages routiers temporaires 2025 (Indre-et-Loire)",
        fournisseur="Département d'Indre-et-Loire",
        adaptateur="arcgis",
        parametres=_parametres(34),
        licence="Licence Ouverte v2.0",
        couverture="Indre-et-Loire, routes départementales : 254 sections à comptage temporaire, 2025",
        territoire="D37",
        fiabilite="A",
        page=_ITEM + "937ac3180d7c426d9825e07dc610eabe",
        frequence="annuelle (une couche par millésime)",
        recensement="DEP-057",
        remarques=("Mesures de courte durée ramenées à une moyenne journalière annuelle, deux "
                   "sens cumulés ; PL jamais comptés (« pl » vaut 0 partout). Section de "
                   "route, position au milieu de la section."),
    ),
)
