"""
d92 — Hauts-de-Seine : comptages routiers sur la voirie départementale.

Jeu « Comptages routiers sur la voirie départementale »,
opendata.hauts-de-seine.fr (Opendatasoft), vérifié le 10 décembre 2026.
Détail : documentation/04_donnees/departements_ods2.md.

- Licence : la fiche dit « Licence Ouverte (Etalab) », sans version, mais son
  lien mène au document de 2014 (version 1.0) et data.gouv.fr donne « fr-lo » :
  Licence Ouverte 1.0. Le contrôle de licence de l'adaptateur, qui ne lit que
  le libellé, la prend pour la 2.0 et avertit à chaque collecte.
- Réseau mêlé : 349 sections de routes départementales et 19 du « réseau
  magistral » de l'État (A13, A14, A15, A86, RN13, RN118, boucles de la
  DIRIF) ; le filtre côté serveur ne garde que les « RD ». Les RD sont
  urbaines (50 km/h pour la plupart) mais bien départementales.
- Une section par enregistrement, dernier comptage seulement. Le TMJA tous
  sens (tmja) vaut exactement tmja_s1 + tmja_s2 ; les parts de PL et les TMJO
  ne sont publiés que PAR SENS, et 50 sections (rues à sens unique, chaussées
  séparées) n'ont qu'un sens. D'où deux sources, une par sens : chaque section
  donne une station par sens compté, avec son TMJA, son TMJO et sa part de PL.
- Pas d'identifiant : route, commune(s) et longueur de la section au mètre,
  seule combinaison unique (l'adresse du compteur se répète : deux sections de
  l'avenue de la République à Nanterre).
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

DOMAINE = "opendata.hauts-de-seine.fr"
JEU = "comptages-routiers-sur-la-voirie-departementale"


def _source(sens: str) -> SourceParametree:
    s = f"s{sens}"
    return SourceParametree(
        code=f"cd92-comptages-sens{sens}",
        nom=f"Comptages routiers sur la voirie départementale (Hauts-de-Seine), sens {sens}",
        fournisseur="Département des Hauts-de-Seine",
        adaptateur="opendatasoft",
        parametres={
            "domaine": DOMAINE,
            "jeu": JEU,
            # Routes départementales comptées dans ce sens ; filtre en ASCII :
            # un accent mal encodé dans « infrastructure_type != … » ne filtre rien.
            "filtre": f"startswith(nom_voie, 'RD') and tmja_{s} is not null",
            "champs": {
                "identifiant": "{nom_voie} {commune} L{st_length_shape:.0f}",
                "nom": "{nom_voie}, {adresse_compteur} ({commune})",
                "position": "geo_point_2d",           # centroïde de la section
                "axe": "nom_voie",
                "sens": {"constante": sens},
                "libelle_sens": f"{{{s}_origine}} > {{{s}_destination}}",
                "annee": "annee_comptage",
                "tmja": f"tmja_{s}",
                "tmjo": f"tmjo_{s}",
                "pct_pl": f"pourcentage_pl_{s}",      # en %
                "commune": "commune",
                "departement": {"constante": "92"},
                "gestionnaire": {"constante": "Département des Hauts-de-Seine"},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {
                "tmja_tous_sens": "tmja", "type_comptage": "type_comptage",
                "type_compteur": "type_compteur", "mois": "mois_comptage",
                "periodicite": "periodicite", "classement": "infrastructure_type",
                "vitesse_limite": "vitesse_limite",
                "heure_pointe_matin": f"hpm_{s}", "trafic_pointe_matin": f"t_hpm_{s}",
                "heure_pointe_soir": f"hps_{s}", "trafic_pointe_soir": f"t_hps_{s}",
            },
        },
        licence="Licence Ouverte 1.0 (Etalab)",        # « fr-lo » sur data.gouv.fr
        couverture=(f"Hauts-de-Seine, routes départementales, sens {sens} : "
                    + ("308" if sens == "1" else "306") + " sections, 2006-2023"),
        territoire="D92",
        fiabilite="A",
        page=f"https://{DOMAINE}/explore/dataset/{JEU}/",
        frequence="annuelle (axes principaux comptés chaque année, les autres tous les 3 ans)",
        recensement="DG-57868e83a3a7295d371adce2|DEP-113",
        remarques=(f"Sens {sens} de chaque section (libellé : origine > destination). Le TMJA "
                   "tous sens est dans extra (tmja_tous_sens) ; la part de PL n'existe que "
                   "par sens. Réseau magistral de l'État écarté. Dernier comptage de chaque "
                   "section seulement."),
    )


SOURCES = (_source("1"), _source("2"))
