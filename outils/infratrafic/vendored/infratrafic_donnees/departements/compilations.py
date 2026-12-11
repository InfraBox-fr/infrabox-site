"""
compilations — sources départementales tirées des compilations régionales.

Trois services de l'État republient sous Licence Ouverte 2.0 les comptages de
gestionnaires de voirie, dont plusieurs départements qui ne les publient pas
eux-mêmes, ou sans licence. Les deux premiers jeux sont servis en WFS par
Géo-IDE (la plateforme cartographique des services de l'État, MapServer, GML
seulement), le troisième par SIGENA (plateforme régionale de Nouvelle-Aquitaine,
MapServer) ; vérifiés le 10 décembre 2026 :

- démarche CoMPTAGE de la DREAL Grand Est : un jeu par année, publié l'année
  suivante, avec les TMJA de l'année et de la précédente des gestionnaires
  signataires de la convention d'ouverture : huit départements, la
  Collectivité européenne d'Alsace (CeA), la ville de Metz et la DIR Est ;
  3 240 points en 2025, un par point de comptage, TMJA tous sens confondus ;
- compilation de la DRIEAT Île-de-France (comptages 2022 à 2024) : les huit
  départements, la Ville de Paris et la DIRIF ; 3 548 lignes, une par sens
  de comptage le plus souvent ;
- observatoire des trafics de la DREAL Nouvelle-Aquitaine : les douze
  départements de la région, les DIR, les sociétés d'autoroutes et quatre
  agglomérations ; deux couches de points, TMJA 2024 (1 623 points) et TMJA
  2019 à 2023 (1 566 points), tous sens confondus.

Une source par département, rangée dans le module du département (d55.py…)
et filtrée côté serveur sur le gestionnaire de la voirie : le réseau national
(DIR Est, DIRIF) est couvert par les sources de l'État, et un département qui
publie lui-même garde sa source (Marne, Haute-Marne, Hauts-de-Seine).
Détail : documentation/04_donnees/departements_wfs.md.
"""

from infratrafic_donnees.sources_parametrees import SourceParametree

# ── Démarche CoMPTAGE (DREAL Grand Est) ───────────────────────────────

# Millésime 2025. Chaque année la DREAL publie un nouveau jeu, à une nouvelle
# adresse : changer GRAND_EST_SERVICE, GRAND_EST_COUCHE, GRAND_EST_PAGE et
# GRAND_EST_RECENSEMENT ; les champs suivent l'année (TMJA25, TMJA24…) et les
# gabarits « {aa} » s'y font.
# Le service du millésime 2024 répondait par une erreur 500 le 10/12/2026.
GRAND_EST_SERVICE = ("https://ogc.geo-ide.developpement-durable.gouv.fr/wxs?map=/opt/data/stack/"
                     "mapfiles/1.4/org_5443264/e15d7316-86e5-4dea-9b27-e05551fd8457.internet.map")
GRAND_EST_COUCHE = "ms:Comptage_tmja_2025_p_r44"
GRAND_EST_PAGE = ("https://www.data.gouv.fr/datasets/"
                  "demarche-comptage-donnees-de-trafic-routier-dans-le-grand-est-annee-2025")
GRAND_EST_MILLESIME = "2025"
# La ligne du recensement de la démarche, et les deux fiches data.gouv.fr du millésime.
GRAND_EST_RECENSEMENT = "DEP-012|DG-6a86881f12d905965ba0720b|DG-6a9114346b9241386a06cfc9"
# Les routes à chaussées séparées de la Moselle comptent chaque chaussée comme
# une route (« D14 » et « G14 », « A320D » et « A320G ») : un seul sens.
_CHAUSSEES_SEPAREES = ("Route à chaussées séparées: chaque sens est considéré comme une route "
                       "à part entière")
# Un gestionnaire peut reconduire d'un millésime à l'autre le dernier comptage
# connu d'un point : la Moselle le fait pour les trois quarts de ses points
# (747 TMJA 2025 identiques au TMJA 2024, au véhicule près ; 555 valeurs 2025
# déjà publiées au millésime 2023). Une année qui reprend exactement la valeur
# de la précédente est écartée (règle « valeurs_reportees » de l'adaptateur).


def grand_est(departement: str, gestionnaire: str, sigle: str, *, code: str, couverture: str,
              identifiant: str = "{ROUTE} PR {PR_CPT}", nom: str = "", insee: str = "",
              remarques: str = "") -> SourceParametree:
    """Source d'un gestionnaire de la démarche CoMPTAGE.

    sigle : valeur du champ SOURCE (« CD55 », « CEA ») ; insee : début du code
    INSEE de la commune, pour un gestionnaire de plusieurs départements (la
    CeA) ; identifiant : gabarit de l'identifiant de station, route et PR par
    défaut (stable d'un millésime à l'autre, contrairement au rang « gid ») ;
    nom : gabarit du nom (défaut : route et PR)."""
    filtre = {"SOURCE": sigle}
    if insee:
        filtre["INSEE_COM"] = f"{insee}*"
    champs = {
        "identifiant": identifiant,
        "annee": "annee_colonne",
        "tmja": "tmja",
        "tmja_pl": "napl",
        "axe": "ROUTE",
        "pr": "PR_CPT",
        "sens": "OBS",
        "commune": "NOM_COM_M",
        "departement": {"constante": departement},
        "gestionnaire": {"constante": gestionnaire},
        "type_reseau": {"constante": "departemental"},
    }
    if nom:
        champs["nom"] = nom
    return SourceParametree(
        code=code,
        nom=f"Comptages routiers ({gestionnaire}), démarche CoMPTAGE de la DREAL Grand Est",
        fournisseur=f"DREAL Grand Est, d'après les comptages du gestionnaire ({gestionnaire})",
        adaptateur="wfs",
        parametres={
            "service": GRAND_EST_SERVICE,
            "couche": GRAND_EST_COUCHE,
            "filtre": filtre,
            "tri": "gid",
            # TMJA25, NAPL25… : une ligne par année (2025, et 2024 quand elle est donnée).
            "colonnes_annuelles": {"tmja": "TMJA{aa}", "napl": "NAPL{aa}", "nopl": "NOPL{aa}"},
            "valeurs_reportees": "ecarter",
            "champs": champs,
            # TMJA « tous sens confondus », sauf chaussées séparées : un sens.
            "valeurs_sens": {"": "deux_sens", _CHAUSSEES_SEPAREES: "1"},
            "champs_extra": {
                "type_comptage": "TYP_CPTGE", "tmjo_pl": "nopl", "observation": "OBS",
                "commune_insee": "INSEE_COM", "troncon_bd_topo": "ID",
            },
        },
        licence="Licence Ouverte 2.0 (Etalab)",
        couverture=couverture,
        territoire=f"D{departement}",
        fiabilite="A",
        page=GRAND_EST_PAGE,
        frequence="annuelle (un jeu par année, publié l'année suivante)",
        recensement=GRAND_EST_RECENSEMENT,
        remarques=(f"Millésime {GRAND_EST_MILLESIME} de la démarche CoMPTAGE (TMJA {GRAND_EST_MILLESIME} "
                   "et de l'année précédente). Type de comptage (P permanent, T temporaire, "
                   "A exceptionnel), PL des jours ouvrés et observation dans extra. Une année "
                   "qui reprend exactement le TMJA de la précédente est écartée (valeur "
                   "reconduite). " + remarques).strip(),
    )


# ── Compilation de la DRIEAT Île-de-France ────────────────────────────

IDF_SERVICE = ("https://ogc.geo-ide.developpement-durable.gouv.fr/wxs?map=/opt/data/stack/"
               "mapfiles/1.4/org_3954051/bbaa9a88-7aac-4ff4-aa76-b73160ac9e71.internet.map")
IDF_COUCHE = "ms:L_TRAFIC_ROUTIER_TMJ_R11"
IDF_PAGE = ("https://www.data.gouv.fr/datasets/trafic-routier-moyen-journalier-des-vehicules-"
            "legers-et-poids-lourds-en-ile-de-france-2022-2024-1")
IDF_RECENSEMENT = "DEP-099|DG-6acd76efb4375ca63e4ef0eb|DG-6a46fd983c5478a152b55a2c"
# Un même poste compté par un capteur permanent et par une campagne la même
# année (trois postes du Val-de-Marne, quatre postes et sens) : le permanent l'emporte.
_CAMPAGNES = ["Perm_2023", "SITER_2023", "DRIEAT_Occ_2024", "Occ_2023", "Occ_2022-2023",
              "Occ_2022"]
# « D499 - Route de la Brie », « RD902 (Ex-RN302) », « RD 6 », « rd50-république »,
# « RD_007_PR_0_300 » (identifiant de l'EPI 78-92) : la route en tête.
_AXE_IDF = r"(?i)^R?(?P<lettres>[DNA])[\s_]*0*(?P<numero>\d+)(?P<branche>[A-Z]?)(?![0-9])"


def ile_de_france(departement: str, gestionnaire: str, gvo: str, *, code: str, couverture: str,
                  axe: str = "{route_ou_r}", nom: str = "{route_ou_r} {commune}",
                  pr: str = "", remarques: str = "") -> SourceParametree:
    """Source d'un gestionnaire de la compilation de la DRIEAT.

    gvo : valeur du champ gvo (gestionnaire de la voirie comptée, « CD77 ») ;
    le filtre garde aussi le département, l'EPI 78-92 gérant deux départements.
    Une station par poste et par sens : le TMJA d'un sens, comme pour les
    Hauts-de-Seine ; la campagne n'entre pas dans l'identifiant, pour qu'un
    poste recompté plus tard reste la même station. pr : champ du PR, quand un
    gestionnaire l'écrit dans un champ de la compilation (l'Essonne : adresse)."""
    return SourceParametree(
        code=code,
        nom=f"Trafics moyens journaliers ({gestionnaire}), compilation de la DRIEAT Île-de-France",
        fournisseur=f"DRIEAT Île-de-France, d'après les comptages du gestionnaire ({gestionnaire})",
        adaptateur="wfs",
        parametres={
            "service": IDF_SERVICE,
            "couche": IDF_COUCHE,
            "filtre": {"gvo": gvo, "departemen": departement},
            "tri": "id_unique",
            "champs": {
                "identifiant": "{proprietai}-{id_court}-S{sens}",
                "nom": nom,
                "annee": "date_fin",
                "tmja": "tmj",
                "tmjo": "tmjo",
                "tmja_pl": "tmj_pl",
                "pct_pl": "taux_pl_tm",
                "axe": axe,
                **({"pr": pr} if pr else {}),
                "sens": "sens",
                "libelle_sens": "sens_lettr",
                "commune": "commune",
                "departement": "departemen",
                "gestionnaire": {"constante": gestionnaire},
                "type_reseau": {"constante": "departemental"},
            },
            # « 0 » : un sens unique ou un cumul, la compilation ne le dit pas.
            "valeurs_sens": {"1": "1", "2": "2", "0": ""},
            "unite_pct_pl": "fraction",
            "motif_axe": _AXE_IDF,
            "priorite": {"champ": "campagne", "ordre": _CAMPAGNES},
            "champs_extra": {
                "campagne": "campagne", "producteur": "proprietai", "poste": "id",
                "direction": "direction", "adresse": "adresse", "tmjo_pl": "tmjo_pl",
                "debut": "date_debut", "fin": "date_fin", "note_qualite": "note",
            },
        },
        licence="Licence Ouverte 2.0 (Etalab)",
        couverture=couverture,
        territoire=f"D{departement}",
        fiabilite="A",
        page=IDF_PAGE,
        frequence="ponctuelle (compilation des comptages 2022 à 2024)",
        recensement=IDF_RECENSEMENT,
        remarques=("Une station par poste et par sens (TMJA d'un sens, sens « 0 » non précisé). "
                   "Comptages 2022 à 2024 recueillis par la DRIEAT pour le modèle régional de "
                   "trafic ; campagne, producteur et note de qualité dans extra. "
                   + remarques).strip(),
    )


# ── Observatoire des trafics de la DREAL Nouvelle-Aquitaine ───────────

# Deux couches de points de comptage, de mêmes identifiants et positions : les
# TMJA 2024 (sans PR), et ceux de 2019 à 2023 (avec PR et abscisse). Une seule
# source les lit toutes deux (autres_couches) : une station par point, avec
# toutes ses années. Les Deux-Sèvres comptent par roulement : 38 de leurs 205
# points comptés ont un TMJA 2024, les autres un TMJA de 2019 à 2023.
# Chaque année un nouveau millésime : vérifier les noms des couches.
NA_SERVICE = "https://datacarto.sigena.fr/wfs"
NA_COUCHE = "ms:l_tmja_2024_p_r75"
NA_AUTRES_COUCHES = ["ms:l_comptage_trafic_p_r75"]
NA_PAGE = ("https://www.data.gouv.fr/datasets/nouvelle-aquitaine-trafic-routier-2024-des-reseaux-"
           "autoroutiers-non-concede-national-et-departemental-localisation-ponctuel")
# Le MapServer de SIGENA ne cherche les objets d'une requête filtrée que dans
# l'emprise de sa carte, qui laisse de côté le sud de la région (rien dans les
# Landes, le Lot-et-Garonne et les Pyrénées-Atlantiques, une partie seulement
# de la Gironde et de la Charente-Maritime) : le filtre porte donc l'emprise de
# la région, qui rend les comptes justes.
NA_EMPRISE = [42.7, -2.0, 47.3, 2.7]
# La ligne du recensement de l'observatoire, et les fiches data.gouv.fr des deux couches.
NA_RECENSEMENT = "DEP-023|DG-6a0f9ff44f9184432787daa3|DG-686252d0b6576ee57df61356"
# La licence n'est ni sur la fiche du jeu (catalogue SIGENA : contrainte d'usage
# « manquante ») ni sur data.gouv.fr (« notspecified ») : elle vient des mentions
# légales de SIGENA, qui mettent ses informations à disposition « par défaut selon
# les termes de la licence ouverte 2.0 ». Les millésimes 2011-2015 et 2015-2019 de
# la même série sont publiés sous cette licence.
_NA_LICENCE = ("Licence : mentions légales de SIGENA (Licence Ouverte 2.0 par défaut) ; la fiche "
               "du jeu n'en précise pas.")


def nouvelle_aquitaine(departement: str, gestionnaire: str, sigle: str, *, code: str,
                       couverture: str, remarques: str = "") -> SourceParametree:
    """Source d'un Département dans l'observatoire des trafics de la DREAL
    Nouvelle-Aquitaine. sigle : valeur du champ gestionnai (« CD16 »).

    Le filtre garde le réseau départemental (la Haute-Vienne gère aussi trois
    voies communales) et les points sous convention (« T ») : le sens du champ
    n'est pas documenté ; deux points des Deux-Sèvres seulement sont « F ».
    TMJA tous sens confondus : sur le réseau national, la compilation donne
    exactement le TMJA 2019 de la DGITM (167 points rapprochés, rapport médian
    1,0)."""
    return SourceParametree(
        code=code,
        nom=(f"Comptages routiers ({gestionnaire}), observatoire des trafics de la DREAL "
             "Nouvelle-Aquitaine"),
        fournisseur=(f"DREAL Nouvelle-Aquitaine (SIGENA), d'après les comptages du gestionnaire "
                     f"({gestionnaire})"),
        adaptateur="wfs",
        parametres={
            "service": NA_SERVICE,
            "couche": NA_COUCHE,
            "autres_couches": NA_AUTRES_COUCHES,
            "filtre": {"gestionnai": sigle, "reseau": "RD", "convention": "T"},
            "emprise": NA_EMPRISE,
            "tri": "id_comptag",
            # tmja_2024 et pc_pl_2024 ; tmja_2019 à tmja_2023 dans l'autre couche.
            "colonnes_annuelles": {"tmja": "tmja_{annee}", "pc_pl": "pc_pl_{annee}"},
            # Deux routes de Gironde comptées à 5-7 % de PL de 2019 à 2023 ont 91 et 93 %
            # en 2024 : la part de VL, sans doute. Les routes de transit de la région
            # (D951 de la Charente, D933 des Landes) dépassent à peine 45 %.
            "pct_pl_max": 80,
            "champs": {
                "identifiant": "id_comptag",
                "annee": "annee_colonne",
                "tmja": "tmja",
                "pct_pl": "pc_pl",
                "axe": "route",
                # PR et abscisse : dans la couche 2019-2023 seulement. Écrit comme dans
                # l'identifiant de l'observatoire : « 42+70 », 70 m après le PR 42.
                "pr": "{pr}+{abs}",
                "sens": {"constante": "deux_sens"},
                "departement": {"constante": departement},
                "gestionnaire": {"constante": gestionnaire},
                "type_reseau": {"constante": "departemental"},
            },
            "champs_extra": {"type_poste": "type_poste", "geolocalisation": "src_geo"},
        },
        licence="Licence Ouverte 2.0 (Etalab)",
        couverture=couverture,
        territoire=f"D{departement}",
        fiabilite="A",
        page=NA_PAGE,
        frequence="annuelle (un millésime par année, publié l'année suivante)",
        recensement=NA_RECENSEMENT,
        remarques=("TMJA tous sens confondus et part de PL, de 2019 à 2024 (deux couches du "
                   "service, réunies par point). Type de poste (permanent, tournant) dans extra. "
                   + _NA_LICENCE + " " + remarques).strip(),
    )
