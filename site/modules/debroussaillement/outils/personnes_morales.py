#!/usr/bin/env python3
"""Précalcul des propriétaires personnes morales, par commune, pour le module de débroussaillement.

Source : DGFiP, « Fichiers des locaux et des parcelles des personnes morales » (data.economie.gouv.fr, repris sur
data.gouv.fr), Licence Ouverte 2.0, un millésime par an (situation au 1er janvier). Le fichier des parcelles est
servi en trois archives ZIP (environ 130 à 150 Mo chacune), un CSV « ; » en UTF-8 par département
(PM_<aa>_NB_<dep>0.csv), une ligne par subdivision fiscale et par droit. Le serveur ne sert pas ces pièces jointes
avec CORS : la page ne peut pas les lire elle-même, d'où ce précalcul.

Aucune archive n'est téléchargée en entier : le répertoire central du ZIP est lu par requête partielle (Range),
puis seuls les CSV des départements demandés sont téléchargés et décompressés au fil de l'eau, sans rien écrire
de brut sur le disque.

Sortie : <sortie>/<dep>/<insee>.json, un fichier par commune :
    {"millesime": 2026, "insee": "13040",
     "proprietaires": [[dénomination, siren, forme, groupe], …],    # sans nom de personne physique (voir plus bas)
     "parcelles": {"13040000AB0012": [3, [7, "G"]], …}}
Chaque parcelle renvoie à ses titulaires par leur rang dans « proprietaires » : un entier seul pour le droit
« P » (propriétaire), [rang, code du droit] sinon. Le dictionnaire divise la taille par trois (une commune ou un
département possèdent des milliers de parcelles).
(groupe de personne de la DGFiP : 0 non remarquable, 1 État, 2 région, 3 département, 4 commune, 5 office HLM,
6 SEM, 7 copropriétaires, 8 associés, 9 établissement public ; il sert à reconnaître les personnes publiques)
et <sortie>/index.json (millésime, source, départements traités, tailles).
Marseille, Lyon et Paris : les arrondissements sont regroupés sous le code INSEE de la commune (13055, 69123,
75056), comme le fait le Parcellaire Express de l'IGN (l'identifiant de parcelle garde le code d'arrondissement).

Usage (à relancer chaque année, après la publication du nouveau millésime) :
    python3 -I outils/personnes_morales.py --departements 13 84
    python3 -I outils/personnes_morales.py --tout                  # toute la France (≈ voir --estimer)
    python3 -I outils/personnes_morales.py --estimer               # taille estimée pour la France, sans rien écrire
    python3 -I outils/personnes_morales.py --archives DOSSIER --departements 13   # depuis des ZIP déjà téléchargés, sans réseau
    python3 -I outils/personnes_morales.py --verifier              # aucun nom de personne dans les fichiers écrits (code 1 sinon)
    python3 -I outils/personnes_morales.py --relire                # dénominations sans SIREN à relire à l'œil, à chaque millésime
Options : --annee 2026 (sinon le plus récent), --sortie DOSSIER (défaut : donnees/personnes-morales du module).
Bibliothèque standard seule.
"""

import argparse
import csv
import glob
import hashlib
import json
import os
import re
import shutil
import struct
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import zipfile
import zlib
from datetime import date

ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE_DEFAUT = os.path.join(ICI, '..', 'donnees', 'personnes-morales')
JEU = 'fichiers-des-locaux-et-des-parcelles-des-personnes-morales'
API = f'https://data.economie.gouv.fr/api/v2/catalog/datasets/{JEU}/attachments'
PAGE = f'https://data.economie.gouv.fr/explore/dataset/{JEU}/'
ENTETES = {'User-Agent': 'client-generique/1.0'}
ARRONDISSEMENTS = {'13': (201, 216, '13055'), '69': (381, 389, '69123'), '75': (101, 120, '75056')}


# ---------------------------------------------------------------------------------------------------------------
# Aucun nom de personne physique dans les fichiers servis par le site
# ---------------------------------------------------------------------------------------------------------------
# Le fichier de la DGFiP ne porte que sur des personnes morales, mais des noms de personnes s'y glissent : titulaires
# sans SIREN enregistrés sous « autre personne morale », indivisions, successions, gérants écrits à la suite d'une
# société. La règle, appliquée à chaque dénomination avant l'écriture :
#   1. sans SIREN valide, la dénomination doit prouver qu'elle désigne autre chose qu'une personne (forme de société,
#      association, copropriété, lotissement, parcelle, voie, administration…) ; sinon « Propriétaire non nommé ici ».
#      Le groupe de personne ne suffit pas : des noms seuls figurent aussi dans le groupe « établissement public » ;
#   2. indivision, consorts, succession, hoirie, héritiers suivis d'un nom : l'espèce reste, le nom part ;
#   3. partout, même avec un SIREN : la dénomination est coupée au gérant ou à la civilité que suit un nom ;
#   4. l'identifiant provisoire de la DGFiP, propre à chaque titulaire, part avec le nom.
# Les raisons sociales restent, même avec un patronyme dedans. Le rang de chaque titulaire ne change pas.
# Dans le doute, on masque : un nom de société perdu gêne moins qu'un nom de personne publié.
NON_NOMME = 'Propriétaire non nommé ici'
SANS_NOM = '(nom non affiché)'
INDIVISION, SUCCESSION = f'Indivision {SANS_NOM}', f'Succession {SANS_NOM}'

# Formes juridiques abrégées de la DGFiP qui ne disent rien du titulaire (« autre personne morale », etc.) : la
# dénomination doit alors faire la preuve à elle seule. Une forme inconnue est traitée de même.
FORMES_SURES = set('''SCI SC SARL SA SAS SNC GFA GFR GFO GAF SCEA EARL GAEC SCA SCOM SCPI SCCP SCM SCOP SEM SE SAM SLRL GIE
GIP COAG CUMA SICA OPRO MUT MSA ASS FON SYCO AFU AFR AUEP COM COME COMU DEPT REGI COLL ETAT MET CCOM CCAM CCMU CCAS SIVU
SIVO SYMC SYMI SDIS EPA EPIC EPLS EP EN HOSP SAFR SSRG SSRS BDF CCM ORGI'''.split())

SOCIETES = set('''STE SOC SOCIETE SOCIETES SOCIET SCI SCIA SC SCP SCF SCEA SCE SCG SARL SAS SASU SA SNC SCA SCCV SCPI SCIC SCM SCOP SEM
SELARL SELAS SRL SPRL BVBA BV NV AG AB APS GMBH LTD LIMITED LLC INC UAB LDA PTY LP PLC CORP CORPORATION EURL EIRL GFA GFR GFV
GAF GAEC EARL GIE GIP CUMA SICA CIE COMPAGNIE COMPAGNY COMPANY ETS ETABLISSEMENT ETABLISSEMENTS ENT ENTREPRISE ENTREPRISES
CABINET AGENCE GROUPE GROUP HOLDING HOLDINGS INVEST INVESTMENT INVESTMENTS INVESTISSEMENT INVESTISSEMENTS IMMO IMMOB
IMMOBILIER IMMOBILIERE IMMOBILIERS IMMOBILIERES FONCIER FONCIERE FINANCIERE PROMOTION PROMOTIONS PROPERTY PROPERTIES PATRIMOINE
GESTION GERANCE FIDUCIAIRE NOTAIRES COOPERATIVE COOP CAVE CELLIER MUTUELLE MUTUALITE BANQUE CREDIT ASSURANCE ASSURANCES
FOUNDATION STIFTUNG KULTURSTIFTUNG TRUST FORVALTNING SOCIEDAD CONSULTING SERVICES TRAVAUX CONSTRUCTION CONSTRUCTIONS REALISATION
REALISATIONS AMENAGEMENT AMENAGEMENTS EQUIPEMENT EXPLOITATION INDUSTRIE INDUSTRIES CARRIERE CARRIERES PAPETERIES CHANTIERS
FONCIA NEXITY CITYA TAGERIM URBANIA ORPI LAFORET ICADE EDF ERDF ENEDIS GRDF GDF GRT RTE ENGIE AREVA SNCF RFF ASF ESCOTA
COFIROUTE SANEF APRR VINCI TOTAL ORANGE TELECOM GAZ ELECTRICITE AUTOROUTE AUTOROUTES TRAMWAYS TRANSPORTS BTP BETONS AGREGATS SALINS
PARTICIPATIONS MOTOR PHARMA SEAFOOD ATELIER ATELIERS DEVELOPPEMENT HOTEL RESTAURANT BOULANGERIE PHARMACIE CAMPING'''.split())
GROUPEMENTS = set('''ASSOCIATION ASSOCIATIONS ASSOCIATIO ASSOCIATIN ASSOCIAT ASSOC ASSO ASS ASSION ASOCIATION ASSOTIATION ASSLL ASL ASA
ASCO AFUL AFU AFR AFP SYNDICAT SYNDICATS SYNDICALE SYNDICAL SYNDIC SYND SYNDI SDC SIVOM SIVU SMIC UNION FEDERATION
CONFEDERATION FEDE LIGUE COMITE CLUB CERCLE AMICALE MISSION CONGREGATION CONFRERIE ARCHICONFRERIE COMMUNAUTE COMMUNION
MONASTERE CARMEL ABBAYE COUVENT SOEURS PENITENTS EGLISE EVECHE DIOCESE DIOCESAINE PAROISSE PAROISSIALE PAROISSIALES CONSISTOIRE
PATRIARCAT TEMPLE MOSQUEE SYNAGOGUE FABRIQUE OEUVRE OEUVRES FONDATION FONDS INSTITUTION INSTITUT ACADEMIE
ORDRE CROIX SECOURS OGEC UDAF UDAPEI ADAPEI APEI ORGANISME ORGANISATION GROUPEMENT GROUPEMENTDE COLLECTIF SECTION
SECTIONNAIRES HABITANTS ARROSANTS ARROSAGE ARROSAGES USAGERS PECHEURS CHASSEURS CHASSE PATRONS RIVERAINS COLOTIS ASSOCIES
ACTIONNAIRES CORPORATION INTERPROFESSION PROVINCE BOULE TENNIS RUGBY FOOTBALL SPORTS SPORTIVE SPORTIF
ARTS BALLET SCHOOL ORGANIZATION ACTION INSERTION REINSERTION PROTECTION MGEN'''.split())
PUBLICS = set('''ETAT ETATS REPUBLIQUE ROYAUME AMBASSADE CONSULAT GOUVERNEMENT MINISTERE MINIST MIN PREFECTURE DIRECTION DIR DDE DDT DDTM DDA
DREAL DRAF ONF ONCFS INRA INRAE IRSTEA CNRS IGN BRGM INSERM INSTITUTEUR SECRETARIAT ADMINISTRATION ADM DOMAINES
COMMUNE COMMUNES COM VILLE MAIRIE DISTRICT DEPARTEMENT DEPARTEMENTALE DEPARTEMENTAL REGION REGIONAL REGIONALE METROPOLE AGGLOMERATION
CONSEIL TERRITOIRE COLLECTIVITE OFFICE OOFICE OPHLM OPAC HLM HABITAT REGIE SERVICE CENTRE CTRE CCAS CIAS CENTRAL
BUREAU BIENFAISANCE HOSPICE HOSPICES HOPITAL HOPITAUX HOSPITALIER CHU EHPAD EPHAD MAISON FOYER ORPHELINAT CRECHE ECOLE ECOLES
COLLEGE LYCEE UNIVERSITE UNIVERSITES CAISSE CAF CPAM MSA CMCAS CHAMBRE CCI CONSERVATOIRE CEN PARC PORT PORTS CANAL RIVIERE POSTE
GENDARMERIE POLICE ARMEE DEFENSE GENIE PONTS EAUX FORETS MUSEE MUSEUM MONUMENTS AEROPORT AERODROME BASE NAVIGABLES
NAVIGATION OLEODUCS SAFER EPF SDIS SMTC ASSISTANCE CIMETIERE CHAPELLE CENTRALE SAUVETAGE LOGEMENT IME FAM CFA FRANCE DOMAINE DOM'''.split())
LIEUX = set('''PARCELLE PARCELLES PARCRLLE PARECLLE PARCELLLE PARCELLEE PCELLE PLLE CADASTRE CADASTREE CADASTREES BND BIEN BIENS LOTISSEMENT
LOTISSEMENTS LOTISSEMT LOTISSEMEN LOTISSEME LOTISS LOTISSEM LOTIS LOTI LOT LOTS ZAC ZA ZI RESIDENCE RESIDENCES RES RESID RCE COPROPRIETE
COPROPRIETES COPRO COPROS COPROP COPROPR IMMEUBLE IMMEUBLES IMM IMMEUB ENSEMBLE BATIMENT BATIMENTS BAT TOUR TOURS VILLA VILLAS
PAVILLON PAVILLONS CLOS HAMEAU HAMEAUX HAM VILLAGE MAS BASTIDE BASTIDES CAMPAGNE CITE QUARTIER QUART LIEUDIT PLACE PLACETTE
PL SQUARE COUR COURS COURETTE PASSAGE PASSAGES PASSE ALLEE ALLEES AVENUE AVE AV BOULEVARD BLD BD RUE RUELLE ROUTE RTE
CHEMIN CHEMINS CHEMEIN CHELIN CHEM CHE CH IMPASSE IMP TRAVERSE TRSE TRS TRA TRE MONTEE MTEE ESPLANADE PONT VOIE VOIES VOIRIE VOIRIES
VOIERIE VOIS DROIT DROITS ACCES ESPACE ESPACES ESP PARKING PARKINGS GARAGE GARAGES PISCINE LOCAL JARDIN JARDINS TERRAIN TERRAINS
TERRE TERRES SOL BASSIN BASSINS PUITS SOURCE SOURCES FONTAINE FORAGE FOUR AIRE AIRES ILOT BERGE BERGES ETANG ETANGS MARAIS
PRE PRES JARDINET CHATAIGNERAIE VERGER VERGERS VIGNE VIGNES BOIS FORET PINEDE PINS OLIVIERS CHENES AMANDIERS TERRASSES RESTANQUES HAUTS VALLON
VAL PLAN PLAINE PLAINES COLLINE COLLINES COTEAUX ZONE SECTEUR PROPRIETE PROPRIETES MOULIN CHATEAU'''.split())
# Mots courants qui, seuls, ne prouvent rien mais ne sont pas des noms de personne.
COURANTS = set('''SAINT SAINTE ST STE NOTRE DAME DAMES GRAND GRANDE GRANDS PETIT PETITE VIEUX VIEILLE NEUF NEUVE HAUT HAUTE BAS BASSE NORD SUD EST
OUEST SOLEIL MER MONTAGNE PHARMACIE HOTEL RESTAURANT BOULANGERIE CAMPING GARAGES MARTELIERES LIBRE LIBRES PROVENCE
PROVENCALE PROVENCAL MEDITERRANEE MARSEILLE AIX AVIGNON ARLES VAUCLUSE COMTAT ALPES RHONE LUBERON DURANCE CAMARGUE CRAU
FRANCAISE FRANCAIS NATIONAL NATIONALE GENERAL GENERALE CULTURE CULTUREL CULTURELLE FAMILY LOGIS CENTER CAPITAL FINANCE
BATI BTP MARITIME AGRICOLE AGRICOLES RURAL RURALE COMMUN COMMUNS COMMUNALE PRIVE PRIVEE INCONNU INCONNUS INTERNATIONAL
EUROPE EURO TROIS DEUX QUATRE UN UNE NOUVEAU NOUVELLE NOUVELLES WORLD FUND
EXTERNALISATION REVE MOONLIGHT'''.split())
PREUVES = SOCIETES | GROUPEMENTS | PUBLICS | LIEUX
OUTILS = set('''LE LA LES L D DE DU DES ET EN A AU AUX SUR SOUS PAR POUR DANS SIS SISE SITUE SITUEE DIT DITE EX N NO NUM OU'''.split())
COPROPRIETAIRES = re.compile(r'^(?:C?CO)?(?:P?R?O?P?R|O)[OPRI2]+[ETAIRSZ]{4,}$|PROPRI|^COPR?O|^PROP$|^PROPR$')
INDIVIS = re.compile(r'^(?:CO)?(?:INDIV|INDIS|INDV|INDVI|NDIVIS|IINDIV)[A-Z0-9]*$|^CO[IN]+DIV[A-Z]*$')
SUCCESSIONS = set('HOIRIE HOIRIES HOIR HOIRS SUCCESSION SUCCESSIONS HERITIER HERITIERS'.split())
CONSORTS = set('CONSORT CONSORTS CTS'.split())
# Gérant ou civilité : la dénomination est coupée là, si un nom suit. « M » et « MM », trop souvent de simples sigles,
# demandent un indice de plus.
CIVILITES = set('''MR MRS MME MMES MONSIEUR MESSIEURS MADAME MESDAMES GERANT GERANTE GERANTS GERANTES'''.split())
CIVILITES_SANS_SIREN = set('MLLE MLE MADEMOISELLE DOCTEUR MAITRE VEUVE VVE EPOUX EPOUSE'.split())
# Mots laissés en suspens par la coupe : « … PAR », « … CHEZ », « … C O », « … CO GERANTS ».
EN_SUSPENS = set('PAR CHEZ C O CO ET DE D DU DES A AU LE LA L REPRESENTE REPRESENTEE REPR REP GERE GEREE ASSOCIE POUR EP NEE'.split())
# Mots de lieu qui sont aussi des patronymes courants : ils ne prouvent qu'en tête, et sans prénom à côté.
AMBIGUS = set('''BOIS MAS MOULIN PONT CHATEAU VIGNE VIGNES FOUR PRE PRES VERGER VERGERS CHENES PLAINE PLAINES PLAN VAL TOUR TOURS CROIX PORT
VILLE MARAIS FORET FONTAINE COLLINE VALLON CLOS PLACE BASTIDE CAMPAGNE JARDIN JARDINS BASSIN PUITS SOURCE CAVE CELLIER
CARRIERE COURS COUR CHAPELLE MAISON CITE TEMPLE ABBAYE PARC CHASSE CHASSEURS BOULE TERRE TERRES PINS LOCAL DOM MIN COM FABRIQUE
DROIT RIVIERE POSTE GENIE BASE TOTAL ORANGE FRANCE CENTRAL CREDIT BIEN LOTIS SOL RES IMP TRE TRA CH CHE AB AG LP SA'''.split())
PRENOMS = set('''AARON ABDEL ABDELKADER ABDELLAH ABEL ABRAHAM ADAM ADELAIDE ADELE ADELINE ADOLPHE ADRIEN ADRIENNE AGATHE AGNES AHMED AICHA AIME AIMEE AIME ALAIN
ALBAN ALBERT ALBERTE ALBERTINE ALDO ALEX ALEXANDRA ALEXANDRE ALEXIA ALEXIS ALFONSE ALFRED ALI ALICE ALINE ALOIS ALPHONSE AMANDINE AMBROISE
AMEDEE AMELIE AMINA ANAIS ANATOLE ANDRE ANDREA ANDREE ANDRES ANGE ANGELA ANGELE ANGELINE ANGELIQUE ANGELO ANITA ANNA ANNE ANNICK
ANNIE ANTHONY ANTOINE ANTOINETTE ANTON ANTONIA ANTONIN ANTONIO ARISTIDE ARLETTE ARMAND ARMANDE ARMEL ARMELLE ARNAUD ARSENE ARTHUR
ASTRID AUDE AUDREY AUGUSTA AUGUSTE AUGUSTIN AUGUSTINE AURELIA AURELIE AURELIEN AURORE AXEL AYMERIC BAPTISTE BARBARA BARTHELEMY
BASILE BASTIEN BEATRICE BENEDICTE BENJAMIN BENOIT BERANGERE BERENGERE BERNADETTE BERNARD BERTHE BERTRAND BLAISE BLANDINE BORIS BRICE
BRIGITTE BRUNO CAMILLE CARINE CARLA CARLO CARLOS CARMEN CAROLE CAROLINE CATHERINE CATHY CECILE CEDRIC CELESTE CELESTIN CELESTINE CELIA
CELINE CESAR CHANTAL CHARLES CHARLOTTE CHLOE CHRISTEL CHRISTELLE CHRISTIAN CHRISTIANE CHRISTINE CHRISTOPHE CLAIRE CLARA CLARISSE
CLAUDE CLAUDETTE CLAUDINE CLEMENCE CLEMENT CLEMENTINE CLOTILDE COLETTE COLIN CORALIE CORINNE CYNTHIA CYPRIEN CYRIL CYRILLE DAMIEN DANIEL
DANIELE DANIELLE DANY DAVID DEBORAH DELPHINE DENIS DENISE DESIRE DESIREE DIDIER DIEGO DOLORES DOMINIQUE DONATIEN DORIS DOROTHEE
EDGAR EDGARD EDITH EDMEE EDMOND EDMONDE EDOUARD EDWIGE ELEONORE ELIANE ELIE ELISA ELISABETH ELISE ELODIE ELOISE ELSA ELVIRE EMELINE EMILE
EMILIE EMILIEN EMILIENNE EMMA EMMANUEL EMMANUELLE ERIC ERICK ERNEST ERNESTINE ERWAN ESTELLE ESTHER ETIENNE ETIENNETTE EUGENE EUGENIE EVA
EVELYNE FABIEN FABIENNE FABRICE FANNY FATIHA FATIMA FATMA FELICIE FELICIEN FELIX FERDINAND FERNAND FERNANDE FIRMIN FLAVIE FLORENCE
FLORENT FLORIAN FRANCESCO FRANCINE FRANCIS FRANCISCO FRANCISQUE FRANCK FRANCOIS FRANCOISE FRANK FRED FREDERIC FREDERIQUE
GABRIEL GABRIELLE GAEL GAELLE GAETAN GASPARD GASTON GAUTHIER GAUTIER GENEVIEVE GEOFFROY GEORGES GEORGETTE GERALD GERALDINE GERARD
GERMAIN GERMAINE GHISLAIN GHISLAINE GILBERT GILBERTE GILLES GINETTE GINO GIOVANNI GISELE GIUSEPPE GREGOIRE GREGORY GUILHEM GUILLAUME GUSTAVE
GUY GUYLAINE GWENAELLE HASSAN HECTOR HELENE HENRI HENRIETTE HENRY HERVE HILAIRE HIPPOLYTE HONORE HONORINE HORTENSE HUBERT HUGO HUGUES
HUGUETTE HUSSEIN HYACINTHE IDA IGNACE INES INGRID IRENE IRENEE IRMA ISAAC ISABELLE ISIDORE IVAN JACK JACKIE JACKY JACQUELINE JACQUES
JACQUY JAMES JANINE JEAN JEANINE JEANNE JEANNETTE JEANNINE JENNIFER JEREMIE JEREMY JEROME JESSICA JOACHIM JOEL JOELLE JOHN JOHNNY JONATHAN
JORDAN JORGE JOSE JOSEE JOSEPH JOSEPHA JOSEPHE JOSEPHINE JOSETTE JOSIANE JOSIE JOSUE JUAN JUDITH JULES JULIA JULIE JULIEN JULIENNE JULIETTE
JULIO JUSTIN JUSTINE KARIM KARINE KARL KATIA KEVIN KHALED LAETITIA LAURA LAURE LAURENCE LAURENT LAURENTINE LAZARE LEA LEILA LEON LEONARD LEONCE
LEONIE LEONTINE LEOPOLD LILIAN LILIANE LILY LINDA LIONEL LISE LOIC LORENZO LOUIS LOUISE LOUISETTE LUC LUCETTE LUCIE LUCIEN LUCIENNE LUDOVIC LUIGI
LUIS LYDIA LYDIE MADELEINE MAGALI MAGDELEINE MALIKA MANON MANUEL MARC MARCEAU MARCEL MARCELIN MARCELLE MARGOT MARGUERITE MARIA MARIANNE
MARIE MARIEN MARIETTE MARILYNE MARINE MARIO MARION MARIUS MARLENE MARTHE MARTINE MARYLINE MARYSE MARYVONNE MATHIEU MATHILDE MATHIS
MATTHIEU MAUD MAURICE MAURICETTE MAX MAXENCE MAXIME MAXIMILIEN MEDERIC MELANIE MELISSA MERCEDES MICHAEL MICHEL MICHELE MICHELINE MICHELLE
MIGUEL MIKAEL MIREILLE MIRELLA MIRELLE MOHAMED MOHAMMED MONELLE MONIQUE MOUSSA MURIEL MUSTAPHA MYLENE MYRIAM NADEGE NADIA NADINE NARCISSE NATACHA NATHALIE NATHAN
NELLY NICOLAS NICOLE NOEL NOELLE NOEMIE NORBERT ODETTE ODILE OLGA OLIVIER OMAR OSCAR PASCAL PASCALE PATRICE PATRICIA PATRICK PAUL PAULE
PAULETTE PAULIN PAULINE PEDRO PERRINE PHILIBERT PHILIPPE PHILOMENE PIERRE PIERRETTE PIERRICK PIETRO PROSPER QUENTIN RACHEL RACHID
RALPH RAOUL RAPHAEL RAPHAELLE RAYMOND RAYMONDE REBECCA REGINE REGIS REINE REJANE REMI REMY RENAUD RENE RENEE RICHARD RITA ROBERT ROBERTE
ROBERTO ROCH RODOLPHE ROGER ROLAND ROLANDE ROMAIN ROMUALD RONALD ROSA ROSALIE ROSE ROSELYNE ROSETTE ROSINE RUDY SABINE SABRINA SAID
SALVADOR SALVATORE SAMIR SAMUEL SANDRA SANDRINE SARAH SEBASTIEN SERGE SERGIO SEVERIN SEVERINE SIDONIE SIMON SIMONE SOLANGE SONIA SOPHIE STANISLAS
STEPHAN STEPHANE STEPHANIE STEVE SUZANNE SUZETTE SYLVAIN SYLVESTRE SYLVETTE SYLVIA SYLVIANE SYLVIE TANGUY TERESA THEO THEODORE THEOPHILE
THERESE THIBAUD THIBAULT THIBAUT THIERRY THOMAS TIMOTHEE URBAIN URSULE VALENTIN VALENTINE VALERIE VALERY VANESSA VERA VERONIQUE VICTOR
VICTOIRE VICTORIA VICTORIN VINCENT VINCENTE VIOLETTE VIRGILE VIRGINIE VITAL VIVIANE VIVIEN VLADIMIR WALTER WILFRIED WILLIAM WILLY XAVIER YAN YANN
YANNICK YASMINA YOLANDE YOUSSEF YVAN YVES YVETTE YVON YVONNE ZOE OTTO HADJ'''.split())
# Formes écrites en fin de dénomination : « EXEMPLE ET CIE », « EXEMPLE SA » sont des raisons sociales.
SUFFIXES = set('SA SARL SAS SCI SC SNC SRL SPRL BV NV AB AG APS GMBH LTD LIMITED LLC INC CIE COMPAGNIE COMPANY COMPAGNY'.split())
# Dénominations relues à l'œil où un nom de personne se cache sans aucun signe reconnaissable : seule leur empreinte
# (SHA-256 des mots, 12 premiers caractères) est écrite ici. À compléter à chaque millésime (voir --relire).
RELUES = set('61a49eda0e9c 65a8e6b847e2 c10fd4d126fa 46fdd78d0628'.split())


def siren_valide(s):
    """Neuf chiffres et clé de contrôle juste : l'identifiant provisoire de la DGFiP (« U… ») n'en est pas un."""
    s = str(s or '')
    if not re.fullmatch(r'\d{9}', s) or s == '0' * 9:
        return False
    return sum((d - 9 if d > 9 else d) for d in (int(c) * (1 + i % 2) for i, c in enumerate(reversed(s)))) % 10 == 0


def mots_de(denom):
    """Mots en capitales, sans accent ; un sigle écrit lettre par lettre est recollé s'il est connu (« S C I »)."""
    t = unicodedata.normalize('NFD', str(denom or '').upper().replace('Œ', 'OE'))
    t = re.sub(r'[^A-Z0-9]+', ' ', ''.join(c for c in t if not unicodedata.combining(c))).strip()
    return re.sub(r'(?<!\S)[A-Z](?: [A-Z])+(?!\S)', lambda m: next(
        (x for x in [m.group().replace(' ', '')] if x in PREUVES), m.group()), t).split()


def empreinte(denom):
    return hashlib.sha256(' '.join(mots_de(denom)).encode()).hexdigest()[:12]


def connu(m):
    """Mot qui n'est sûrement pas un nom de personne : vocabulaire, article, nombre, sigle, référence cadastrale."""
    return (m in PREUVES or m in COURANTS or m in OUTILS or len(m) < 3 or any(c.isdigit() for c in m)
            or bool(COPROPRIETAIRES.search(m)) or bool(INDIVIS.search(m)))


def est_prenom(m):
    return m in PRENOMS or bool(re.match(r'ABD(?:EL|UL|AL)', m))


def est_nom(m):
    return m.isalpha() and len(m) > 2 and (est_prenom(m) or not connu(m))


def nom_suit(suite):
    """Vrai si ce qui suit une civilité est un nom (et non « INVEST », « SYNDIC », « LE PRINCE » ou la fin)."""
    s = [m for m in suite if m not in CIVILITES and m not in CIVILITES_SANS_SIREN and m not in EN_SUSPENS]
    return bool(s) and (est_nom(s[0]) or est_prenom(s[0]) or (len(s[0]) < 3 and len(s) > 1 and est_nom(s[1])))


def couper(denom, sans_siren):
    """Dénomination coupée au gérant ou à la civilité que suit un nom ; identique sinon."""
    brut = re.split(r'(?<=\s)', denom)  # morceaux qui, recollés, rendent la dénomination telle quelle
    mots = [' '.join(mots_de(b)) for b in brut]
    for i, m in enumerate(mots):
        suite = ' '.join(mots[i + 1:]).split()
        civil = m in CIVILITES or (sans_siren and m in CIVILITES_SANS_SIREN)
        if m in ('M', 'MM'):  # « … M EXEMPLE JEAN », « … M DE … » en cours de dénomination seulement
            noms = [x for x in suite if x not in OUTILS]
            avant = [x for x in ' '.join(mots[:i]).split() if len(x) > 2]
            # « O M » (ordures ménagères), « ST M … » : le M abrège un mot, il n'annonce personne.
            abrege = m == 'M' and i and mots[i - 1] in ('O', 'ST', 'STE', 'SAINT', 'SAINTE')
            civil = not abrege and bool(avant) and bool(noms) and est_nom(noms[0]) and len(noms[0]) > 3 and (
                    suite[0] not in OUTILS or suite[0] in ('DE', 'DU')) and (
                sans_siren or suite[0] in ('DE', 'DU') or any(est_prenom(x) for x in noms[1:3]))
        if not civil or not nom_suit(suite):
            continue
        if i and mots[i - 1] in ('RUE', 'AVENUE', 'AV', 'BD', 'PLACE', 'CHEMIN', 'JAS', 'MAS', 'CLOS'):
            continue
        avant = mots[:i]
        while avant and (not avant[-1] or avant[-1] in EN_SUSPENS or avant[-1] in CIVILITES):
            if len(avant[-1]) == 1 and len(avant) > 2 and avant[-1] not in 'CO' and len(avant[-2]) == 1:
                break  # sigle écrit lettre par lettre
            avant.pop()
        reste = ''.join(brut[:len(avant)]).strip(' -,;:/(')
        if any(x not in SOCIETES and x not in OUTILS for x in mots_de(reste)):
            return reste
        return f'{reste} {SANS_NOM}' if reste else NON_NOMME
    return denom


def ressemble_a_une_personne(mots, forme):
    """Prénom et nom, dans un sens ou dans l'autre, en tête de la dénomination (« NOM PRENOM », « PRENOM NOM »)."""
    m = [x for x in mots if x not in OUTILS and len(x) > 1]
    sure = forme in FORMES_SURES
    if len(m) < 2 or mots[-1] in SUFFIXES or mots[0] in (('LE', 'LA', 'LES', 'L') if sure else ('LES', 'L')):
        return False
    a, b = m[0], m[1]
    colles = mots.index(b) == mots.index(a) + 1  # sans article entre les deux : « MOULIN JEANNE », non « CHATEAU DE LA ROSE »
    prenom = lambda x: est_prenom(x) or (x == 'FRANCE' and not sure and colles)  # noqa: E731
    nom = lambda x: est_prenom(x) or est_nom(x) or (x in AMBIGUS and not sure and colles)  # noqa: E731
    return (prenom(a) and nom(b)) or (prenom(b) and nom(a))


def fait_la_preuve(mots, forme):
    """La dénomination, sans SIREN, désigne-t-elle sûrement autre chose qu'une personne ?"""
    if ressemble_a_une_personne(mots, forme):
        return False
    if forme in FORMES_SURES or mots[0] == 'LES' or mots[-1] in SUFFIXES:
        return True
    if any((m in PREUVES and m not in AMBIGUS) or COPROPRIETAIRES.search(m) or INDIVIS.search(m)
           or re.fullmatch(r'\d*[A-Z]{1,2}\d+[A-Z]*\d*|\d{3,}', m) for m in mots):  # vocabulaire, référence cadastrale
        return True
    tete = [m for m in mots if m not in OUTILS]
    return bool(tete) and tete[0] in AMBIGUS and len(mots) > 1


def denomination_publiable(denom, siren, forme):
    """(dénomination, identifiant) à écrire dans le fichier public. Appliquée deux fois, la règle ne change rien."""
    if not denom or denom == NON_NOMME or denom.endswith(SANS_NOM):
        return denom, siren
    mots = mots_de(denom)
    if not mots:
        return NON_NOMME, ''
    if siren_valide(siren):
        # « Autre personne morale » (AUPM, AUPE) dont la dénomination ne prouve rien, ou au nom et au prénom d'une personne :
        # masquée aussi, et sans son SIREN, qui mènerait au nom.
        if forme not in FORMES_SURES and (ressemble_a_une_personne(mots, forme) or (
                forme in ('AUPM', 'AUPE') and not fait_la_preuve(mots, forme))):
            return NON_NOMME, ''
        return couper(denom, False), siren
    if empreinte(denom) in RELUES:
        return (INDIVISION if any(INDIVIS.search(m) for m in mots) else NON_NOMME), ''
    i = next((k for k, m in enumerate(mots) if m in SUCCESSIONS), None)
    if i is not None and any(est_nom(m) for m in mots[i + 1:]):
        return SUCCESSION, ''
    societe = mots[0] in SOCIETES
    i = next((k for k, m in enumerate(mots) if m in CONSORTS), None)
    if i is not None and not societe and any(est_nom(m) for m in mots[i + 1:]):
        return INDIVISION, ''
    # Indivision sans parcelle, ni voie, ni lieu, ni société : ce qui reste est un nom.
    if any(INDIVIS.search(m) for m in mots) and any(est_nom(m) or m in AMBIGUS for m in mots) and not any(
            any(c.isdigit() for c in m) or (m in PREUVES and m not in ('IMMOBILIERE', 'IMMOBILIER') and (
                m not in AMBIGUS or (k and mots[k - 1] in OUTILS))) for k, m in enumerate(mots)):
        return INDIVISION, ''
    if mots[0] in ('CABINET', 'ETUDE') and forme not in FORMES_SURES and ressemble_a_une_personne(mots[1:], forme):
        return f'{"Étude" if mots[0] == "ETUDE" else "Cabinet"} {SANS_NOM}', ''
    coupe = couper(denom, True)
    if coupe == NON_NOMME or coupe.endswith(SANS_NOM):
        return coupe, '' if coupe == NON_NOMME else siren
    return (coupe, siren) if fait_la_preuve(mots_de(coupe), forme) else (NON_NOMME, '')


ECART_S = 2.1     # entre deux requêtes au portail, une seule à la fois
_derniere = [0.0]


def requete(url, debut=None, fin=None, essais=3):
    h = dict(ENTETES)
    if debut is not None:
        h['Range'] = f'bytes={debut}-{"" if fin is None else fin}'
    for k in range(essais):
        time.sleep(max(0.0, ECART_S - (time.time() - _derniere[0])))
        _derniere[0] = time.time()
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=120)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429):   # refus du portail : on s'arrête, sans insister
                raise SystemExit(f'Refus du portail ({e.code}) : arrêt.')
            if k == essais - 1:
                raise
            print(f'  nouvel essai après : {e}', file=sys.stderr)
            time.sleep(3 ** k)
        except Exception as e:  # noqa: BLE001 — réseau : trois essais espacés
            if k == essais - 1:
                raise
            print(f'  nouvel essai après : {e}', file=sys.stderr)
            time.sleep(3 ** k)


def archives(annee=None):
    """Pièces jointes « parcelles » (ZIP) du millésime demandé, ou du plus récent."""
    att = json.load(requete(API))['attachments']
    par_an = {}
    for a in att:
        t = a['metas']['title']
        m = re.search(r'situation (20\d\d)', t)
        if m and 'parcelles' in t.lower() and t.lower().endswith('zip'):
            par_an.setdefault(int(m.group(1)), []).append((t, a['href']))
    an = annee or max(par_an)
    if an not in par_an:
        raise SystemExit(f'Millésime {an} introuvable ; disponibles : {sorted(par_an)}')
    return an, par_an[an]


def repertoire(url):
    """Membres du ZIP distant : nom, méthode, tailles, position de l'en-tête local (requêtes partielles)."""
    if os.path.exists(url):
        with zipfile.ZipFile(url) as z:
            return [{'nom': i.filename, 'taille': i.file_size} for i in z.infolist()]
    r = requete(url, 0, 0)
    total = int(r.headers['Content-Range'].split('/')[-1])
    r.close()
    q = requete(url, max(0, total - 65557), total - 1).read()
    i = q.rfind(b'PK\x05\x06')
    if i < 0:
        raise RuntimeError('fin de répertoire ZIP introuvable')
    _, _, _, _, n, taille_cd, debut_cd, _ = struct.unpack('<4s4H2LH', q[i:i + 22])
    if debut_cd == 0xFFFFFFFF:
        raise RuntimeError('ZIP64 non pris en charge')
    cd = requete(url, debut_cd, debut_cd + taille_cd - 1).read()
    membres, p = [], 0
    for _ in range(n):
        (_, _, _, fl, meth, _, _, _, cs, us, nl, el, cl, _, _, _, off) = struct.unpack('<4s6H3L5H2L', cd[p:p + 46])
        nom = cd[p + 46:p + 46 + nl].decode('utf-8' if fl & 0x800 else 'cp437')
        membres.append({'nom': nom, 'methode': meth, 'compresse': cs, 'taille': us, 'offset': off})
        p += 46 + nl + el + cl
    return membres


def dep_du_membre(nom):
    m = re.search(r'PM_\d\d_NB_([0-9AB]{3})\.csv$', nom)
    if not m:
        return None
    c = m.group(1)
    return c if c.startswith('97') else c[:2]


def archives_locales(dossier):
    """Comme archives(), depuis des ZIP déjà téléchargés : le millésime est lu dans le nom des CSV."""
    zips = [(os.path.basename(f), f) for f in sorted(glob.glob(os.path.join(dossier, '*.zip')))]
    ans = {2000 + int(m.group(1)) for _, f in zips for x in repertoire(f) if (m := re.search(r'PM_(\d\d)_NB_', x['nom']))}
    if len(ans) != 1:
        raise SystemExit(f'un seul millésime attendu dans {dossier} : {sorted(ans) or "aucun CSV"}')
    return ans.pop(), zips


def lignes_du_membre(url, m):
    """Lignes texte du CSV, décompressé au fil du téléchargement (ou de la lecture d'une archive locale)."""
    if os.path.exists(url):
        with zipfile.ZipFile(url) as z, z.open(m['nom']) as brut:
            for b in brut:
                yield texte(b.rstrip(b'\n'))
        return
    entete = requete(url, m['offset'], m['offset'] + 29).read()
    nl, el = struct.unpack('<2H', entete[26:30])
    debut = m['offset'] + 30 + nl + el
    flux = requete(url, debut, debut + m['compresse'] - 1)
    dec = zlib.decompressobj(-15) if m['methode'] == 8 else None
    reste, recus = b'', 0
    while True:
        bloc = flux.read(1 << 20)
        if not bloc:
            break
        clair = dec.decompress(bloc) if dec else bloc
        recus += len(clair)
        reste += clair
        *pleines, reste = reste.split(b'\n')
        for b in pleines:
            yield texte(b)
    if dec:
        fin = dec.flush()
        recus += len(fin)
        reste += fin
    if recus != m['taille']:   # connexion coupée : mieux vaut s'arrêter que d'écrire un fichier incomplet
        raise RuntimeError(f"{m['nom']} : {recus} octets reçus sur {m['taille']}")
    if reste.strip():
        yield texte(reste)


def texte(b):
    try:
        return b.decode('utf-8').rstrip('\r')
    except UnicodeDecodeError:
        return b.decode('latin-1').rstrip('\r')


def idu_de(dep, com, prefixe, section, plan):
    """Identifiant de parcelle au format du Parcellaire Express (14 caractères) :
    département (2) + commune (3) + préfixe (3, « 000 » si vide) + section (2, complétée par « 0 ») + numéro (4)."""
    pre = (prefixe or '').strip().replace(' ', '0').rjust(3, '0') or '000'
    sec = (section or '').strip().replace(' ', '0').upper().rjust(2, '0')
    num = (plan or '').strip().rjust(4, '0')
    return f'{dep[:2]}{com.strip().rjust(3, "0")}{pre}{sec}{num}'


def insee_de(dep, com):
    dep2, c = dep[:2], com.strip().rjust(3, '0')
    a = ARRONDISSEMENTS.get(dep2)
    if a and c.isdigit() and a[0] <= int(c) <= a[1]:
        return a[2]
    return dep2 + c if len(dep) <= 2 else dep[:2] + c


def traiter(url, m, dep, sortie, millesime):
    communes = {}
    entete, lignes = None, 0
    for ligne in lignes_du_membre(url, m):
        if not ligne:
            continue
        champs = next(csv.reader([ligne], delimiter=';'))
        if entete is None:
            entete = champs
            continue
        if len(champs) < 24:
            continue
        lignes += 1
        d, com, pre, sec, plan = champs[0], champs[2], champs[4], champs[5], champs[6]
        droit = champs[17].strip()[:1]
        siren, forme, denom = champs[19].strip(), champs[22].strip(), re.sub(r'\s+', ' ', champs[23]).strip()
        groupe = champs[20].strip()[:1]
        idu = idu_de(d, com, pre, sec, plan)
        p = communes.setdefault(insee_de(d, com), {}).setdefault(idu, [])
        e = (denom, siren, forme, groupe, droit)
        if e not in p:
            p.append(e)
    dossier = os.path.join(sortie, dep)
    if os.path.isdir(dossier):
        shutil.rmtree(dossier)
    os.makedirs(dossier)
    octets = 0
    for insee, parcelles in sorted(communes.items()):
        f = os.path.join(dossier, f'{insee}.json')
        props, rang, par = [], {}, {}
        for idu, titulaires in sorted(parcelles.items()):
            liste = []
            for denom, siren, forme, groupe, droit in titulaires:
                k = (denom, siren, forme, groupe)
                if k not in rang:
                    rang[k] = len(props)
                    props.append([*denomination_publiable(denom, siren, forme), forme, groupe])
                liste.append(rang[k] if droit == 'P' else [rang[k], droit])
            par[idu] = liste
        with open(f + '.tmp', 'w', encoding='utf-8') as s:
            json.dump({'millesime': millesime, 'insee': insee, 'proprietaires': props, 'parcelles': par}, s,
                      ensure_ascii=False, separators=(',', ':'))
        os.replace(f + '.tmp', f)
        octets += os.path.getsize(f)
    return {'communes': len(communes), 'parcelles': sum(len(p) for p in communes.values()), 'lignes': lignes,
            'octets': octets, 'csv_octets': m['taille']}


def controler(sortie, relire):
    """Relit les fichiers déjà écrits. Sans « relire » : nombre de dénominations que la règle changerait encore, sans les
    citer. Avec : affiche, pour l'œil, celles qui n'ont pas de SIREN et dont le premier mot est inconnu (à faire à chaque
    millésime, sur sa machine ; la liste ne se publie pas)."""
    fautes, fichiers, a_lire = 0, 0, set()
    for f in sorted(glob.glob(os.path.join(sortie, '*', '*.json'))):
        with open(f, encoding='utf-8') as s:
            props = json.load(s)['proprietaires']
        fichiers += 1
        for denom, siren, forme, _ in props:
            fautes += denomination_publiable(denom, siren, forme) != (denom, siren)
            if relire and not siren_valide(siren) and denom != NON_NOMME and not connu((mots_de(denom) or [''])[0]):
                a_lire.add(f'{denom} [{forme}]')
    if relire:
        print('\n'.join(sorted(a_lire)))
    print(f'{fichiers} fichiers relus, {fautes} dénomination(s) à masquer ou à couper')
    return fichiers > 0 and not fautes


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--departements', nargs='*', default=[])
    ap.add_argument('--tout', action='store_true')
    ap.add_argument('--estimer', action='store_true')
    ap.add_argument('--annee', type=int)
    ap.add_argument('--sortie', default=SORTIE_DEFAUT)
    ap.add_argument('--archives', metavar='DOSSIER')
    ap.add_argument('--verifier', action='store_true')
    ap.add_argument('--relire', action='store_true')
    a = ap.parse_args()
    if a.verifier or a.relire:
        raise SystemExit(0 if controler(a.sortie, a.relire) else 1)
    millesime, zips = archives_locales(a.archives) if a.archives else archives(a.annee)
    print(f'Millésime {millesime} : {len(zips)} archive(s)')
    sortie = os.path.abspath(a.sortie)
    voulus = {d.upper().rjust(2, '0') for d in a.departements}
    index_f = os.path.join(sortie, 'index.json')
    index = json.load(open(index_f, encoding='utf-8')) if os.path.exists(index_f) else {}
    if index.get('millesime') != millesime:
        index = {'departements': {}}
    total_csv = 0
    for titre, url in zips:
        for m in repertoire(url):
            dep = dep_du_membre(m['nom'])
            if not dep:
                continue
            total_csv += m['taille']
            if a.estimer or not (a.tout or dep in voulus):
                continue
            t0 = time.time()
            r = traiter(url, m, dep, sortie, millesime)
            index['departements'][dep] = r
            print(f'  {dep} : {r["communes"]} communes, {r["parcelles"]} parcelles, {r["octets"] / 1e6:.1f} Mo '
                  f'(CSV {r["csv_octets"] / 1e6:.1f} Mo) en {time.time() - t0:.0f} s')
    faits = index['departements']
    if faits:
        ratio = sum(r['octets'] for r in faits.values()) / sum(r['csv_octets'] for r in faits.values())
        print(f'Taille estimée pour la France : {total_csv * ratio / 1e6:.0f} Mo '
              f'(CSV {total_csv / 1e6:.0f} Mo × {ratio:.3f}, rapport mesuré sur {", ".join(sorted(faits))})')
    else:
        print(f'CSV de la France : {total_csv / 1e6:.0f} Mo (traitez un département pour estimer la sortie)')
    if a.estimer:
        return
    index.update({'millesime': millesime, 'extrait_le': date.today().isoformat(), 'source': (
        'DGFiP, Fichiers des locaux et des parcelles des personnes morales (fichier des parcelles), '
        f'situation au 1er janvier {millesime}'), 'page': PAGE, 'licence': 'Licence Ouverte 2.0 (Etalab)',
        'format': 'proprietaires : [[dénomination, SIREN, forme juridique abrégée, groupe de personne]] ; '
                  'parcelles : idu → [rang (droit P) ou [rang, code du droit]]'})
    os.makedirs(sortie, exist_ok=True)
    with open(index_f, 'w', encoding='utf-8') as s:
        json.dump(index, s, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
