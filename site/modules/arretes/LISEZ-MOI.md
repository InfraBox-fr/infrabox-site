# Module « Arrêtés de voirie et de circulation »

Pour une commune, le module montre sur une carte les arrêtés de voirie et de circulation publiés, avec leur état
(« vivant présumé », « échu constaté », « échu présumé », « inconnu »), et signale ce qu'il faut vérifier : arrêtés abrogés encore
publiés, temporaires échus, doublons et incompatibilités possibles (règles R1 à R14). L'agent confirme ou corrige
chaque valeur d'un clic ; ses avis restent dans son navigateur et s'exportent en CSV.

**Aucun modèle de langage** : des règles déterministes, et une reconnaissance de caractères (OCR) pour les scans, dont la
fiabilité, plus basse, est affichée champ par champ. C'est une **aide à la décision** : seul l'arrêté fait foi, et
seule l'autorité compétente peut l'abroger ou le modifier.

Cadre : `CADRE-JURIDIQUE.md`, `SOURCES.md`, `epreuve/BILAN.md` et `ocr/BILAN.md` du dossier de l'équipe
(`vision/donnees/equipe/arretes-voirie/`).

## L'essayer

```
cd site/modules/arretes
python3 -m http.server 8791
```

Puis ouvrir `http://localhost:8791/` (ou `http://localhost:8791/#insee=84089`, ou avec un filtre de natures :
`#insee=84089&natures=circulation,vitesse`). Il faut un serveur : les modules JavaScript ne se chargent pas en `file://`.

```
node outils/essais-arretes.mjs                                  # depuis la racine du dépôt
python3 -m pytest -q -p no:cacheprovider outils/arretes/tests
```

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `css/module.css` | La page (mêmes couleurs et composants que le module débroussaillement). |
| `js/app.mjs` | Interface : commune (API Géo, ou liste des communes relevées), carte, liste filtrable, fiche, signalements, exports. |
| `js/regles.mjs` | Pur : états, confirmations appliquées, règles R1 à R14. Employé tel quel par la page et par les essais. |
| `js/affichage.mjs` | Pur : nature de chaque arrêté (filtre), lecture et écriture du filtre dans l'adresse, trait des voies sur la carte. |
| `js/personnes.mjs` | Garde des noms de personnes (même motif que le relevé Python). |
| `js/confirmations.mjs` | Avis de l'agent : stockage local, export CSV. |
| `js/terrain.mjs`, `css/terrain.css` | Écran « terrain » du téléphone (passe mobile, lot 2) : sous 1 024 px, carte plein écran, panneau glissant, liste en fiches, filtres en feuille, « Autour de moi » (200 m), « Sur place, c'est juste ? », partage d'une fiche (`#insee=…&arrete=…`). Au bureau, jamais affiché. |
| `js/dialog.mjs` | Pur : remise en forme des fichiers de `donnees/dialog/`, mots de DiaLog, index et recherche. Lu aussi par l'accueil du site. |
| `js/reseau-decoupe.mjs` | Pur : réseau découpé (tête, paquets de tracés exacts chargés par zone, arrêtés échus à part), masque des échus. Essais : `outils/essais-arretes.mjs` (section 5 ter). |
| `js/terrain-calcul.mjs` | Pur : distances d'une position aux voies, voies à moins de 200 m, tri, période. Essais : `outils/essais-arretes-terrain.mjs`. |
| `donnees/index.json` | Les communes relevées (date, périmètre, volumes, durée, taille). |
| `donnees/<insee>.json` | Le relevé d'une commune (format ci-dessous). |
| `donnees/dialog/` | Hors de git : tout DiaLog, un fichier par commune et un par organisation (voir « Tout DiaLog »). |
| `donnees/reseau-13000176100365.json` | La DIR Méditerranée, gardée pour ses restrictions programmées et en repli si `donnees/dialog/` manque. |
| `donnees/restrictions-dirmed.json` | Restrictions programmées de la DIR Méditerranée (planning hebdomadaire). |
| `donnees/extraits/<insee>/` | Extraits d'image des champs lus par OCR (ligne du n° ou des dates seulement). |
| `lib/leaflet-1.9.4/` | Leaflet 1.9.4 (BSD-2), copie de celle du module débroussaillement. Aucun CDN. Version dans le nom du dossier : les navigateurs le gardent un an (`netlify.toml`) ; une autre version va dans un autre dossier. |
| `../../../outils/arretes/` | Le relevé (Python), voir son `LISEZ-MOI.md` pour le relancer. |
| `../../../outils/essais-arretes.mjs` | Les essais. |

## Le relevé, en trois étages

1. **Sources structurées.** **DiaLog** (DGITM), base nationale de la réglementation de circulation, Licence Ouverte
   2.0 : export CSV public (`/api/regulations/csv?status=all`, environ 70 Mo, une requête par jour), **filtré par la
   géométrie** de la commune (contour de l'API Géo : la majorité des points de l'emprise dans la commune). Le filtre
   `inseeCode` de l'API rend 0 pour la plupart des collectivités (il ne retient que les emprises « voie nommée » ou
   « ville entière ») : vérifié le 14/12/2026, 0 pour Bouc-Bel-Air par le code, 11 par la géométrie. Les titres de DiaLog
   ne sont jamais publiés (ils peuvent nommer un demandeur) ; seuls le n° qu'on en tire, les dates, les mesures, les
   tonnages et l'emprise exacte le sont. **Litteralis** : éteint, voir plus bas.
2. **PDF en texte.** Un lecteur de liste par éditeur de site : **DOCman** (Joomla, Pertuis : pages de 20 documents, n°
   et date dans la page) et **page de liens** (Meyreuil, Rousset). Puis les règles d'extraction du prototype de
   l'équipe, avec trois ajouts : valeurs des mesures (km/h, tonnes, sens), filtre « hors voirie », lecture « No » →
   « N° » de l'OCR.
3. **Scans.** OCR des pages 1 à 3 (n°, objet, dispositif), page couchée redressée, en-têtes et pieds retirés, puis
   **les mêmes règles**. Moteur du pilote : **Apple Vision** (`ocrmac`, macOS). Moteur de la mise en ligne :
   **Tesseract** natif (interface écrite dans `outils/arretes/ocr.py`, non installée ni mesurée ici ; seuil à recalibrer
   sur le serveur, 0,75 pour tesseract.js d'après le banc de l'équipe).

Rattachement des voies : **BD TOPO** (WFS de l'IGN, lignes, classement administratif, part des tronçons en
agglomération), sinon **BAN** par le géocodeur de la Géoplateforme (`data.geopf.fr/geocodage`, un point). Jamais
`api-adresse.data.gouv.fr` (son robots.txt interdit tout robot ; le relevé refuse l'adresse).

### Fiabilité par champ

| Niveau | Sens | Affichage |
|---|---|---|
| `texte natif` | lu dans un PDF en texte, ou n° et type pris dans la liste de l'éditeur | pastille grise |
| `donnée structurée` | champ de DiaLog | pastille grise |
| `OCR sûr` | lu par OCR, confiance des lignes au-dessus du seuil du moteur **et** contrôle de cohérence (n° au format de la commune et d'accord avec le nom du fichier ; date plausible ; voie retrouvée dans la BD TOPO ou sûre dans la BAN) | pastille verte |
| `OCR douteux` | lu par OCR sans passer ces contrôles ; **le type et la mesure lus par OCR le sont toujours** (l'OCR lit juste, ce sont les règles qui se trompent : `ocr/BILAN.md`, § 3) | « OCR douteux : à confirmer », pointillé sur la carte |
| `titre seul` | scan non lu : seul le titre de la liste a servi | pastille rouge, pointillé |
| `confirmé par l'agent`, `corrigé par l'agent`, `à corriger` | avis de l'agent dans ce navigateur | pastille violette |

Une valeur `OCR douteux`, `à confirmer` ou `titre seul` ne permet jamais de **constater** : une échéance qui en dépend
est « échu présumé » tant que l'agent ne l'a pas confirmée. Un champ sans fiabilité connue n'est réputé fiable que dans
un acte lu en texte natif ou venu de DiaLog. Le niveau `à confirmer` sert aussi au **n° en désaccord** : quand le n° lu
dans l'acte diffère de celui de la liste du site, le n° de l'acte est retenu (s'il est lu en texte natif ou par OCR sûr),
l'autre est publié dans `numero_liste`, et les abrogations sont cherchées sous les deux.

**Extraits d'image.** Pour le n°, le début et la fin lus par OCR, la fiche montre la ligne du scan qui porte la valeur
(découpée à la boîte de la ligne, 150 dpi, 16 niveaux de gris). L'extrait n'est écrit que si la ligne fait moins de 90
caractères et ne contient aucune civilité ni forme de société : jamais un considérant ni un demandeur. Les voies et la
mesure n'ont pas d'extrait (la ligne peut citer une adresse) : la fiche donne alors le lien vers l'acte, et vers sa
page (`#page=N`) quand le lien mène au PDF lui-même (Pertuis, DiaLog).

## L'état d'un arrêté (calculé dans la page, à la date du jour)

D'après `CADRE-JURIDIQUE.md`, § 2.3. Les avis de l'agent sont appliqués d'abord.

| État | Quand |
|---|---|
| **échu constaté** | abrogé ou remplacé par un arrêté postérieur lu (n° cité dans une phrase d'abrogation de son dispositif : « abroge », « annule et remplace », « est remplacé par le présent arrêté »), n° et abrogation fiables ; ou temporaire dont la date de fin dépassée **et** le type sont fiables |
| **échu présumé** | la même échéance, mais au moins un champ dont elle dépend est à confirmer (type lu par OCR, date de fin ou abrogation lue par OCR douteux, n° en désaccord avec la liste) ; un clic de l'agent la fait « constater » |
| **vivant présumé** | permanent dont la date d'effet est passée et pour lequel aucune abrogation n'est trouvée parmi les actes publiés consultés ; temporaire en cours |
| **inconnu** | temporaire sans date de fin ; date absente ; pas encore en vigueur ; type non trouvé |

Ce sont les noms du calcul. À l'écran (`MOTS_ETATS`, `js/dialog.mjs`) : « en vigueur, d'après les dates », « échu », « échu, à
confirmer », « état inconnu ». De même, un n° de règle ou un repère interne (« doc-3702 ») ne s'affiche pas.

« Vivant » s'entend toujours « d'après les actes publiés consultés à la date du relevé ». La **date de l'acte** est sa
date de signature (« Fait à …, le … », ou la date du registre) ; le tampon « Publié sur le site … le … » est rangé dans
`date_publication` et ne sert de repère (ordre des actes, ancienneté) qu'à défaut de signature.

## Filtre par nature et lisibilité de la carte (15/12/2026)

**Nature.** Chaque arrêté est rangé dans **une seule** nature (`affichage.natureDe`), d'après les mesures lues, son type
et le **cadre** lu par le relevé ; la fiche et la liste gardent toutes ses mesures. Dans l'ordre : temporaire dont le cadre
est « événement » (marché, fête, défilé, manifestation, forum, manège… lus dans l'objet) → « Marchés, fêtes et
manifestations », quelles que soient ses mesures ; aucune mesure lue → « Permissions de voirie, sans mesure de
circulation » si le cadre est « permission de voirie » (autorisation d'occuper le domaine public ou d'y faire des travaux :
raccordement, accès, échafaudage, grue…), « Aucune mesure lue (à confirmer) » sinon ; stationnement seul →
« Stationnement » (un tonnage lu dans le **texte** d'un tel acte compte comme une condition du stationnement : livraisons,
poids lourds en stationnement ; dans DiaLog, un tonnage vient toujours d'une « circulation interdite ») ; sinon,
temporaire → « Chantiers et autres temporaires » ; sinon la première trouvée parmi aire piétonne (« Circulation »),
tonnage (« Poids lourds »), vitesse, autre mesure de circulation (sens, fermeture, priorités…) ; une mesure inconnue seule
→ « Autres mesures ». Le cadre est un mot fixe : l'objet de l'acte n'est jamais publié (il peut nommer un demandeur). Pas de
« gabarit » : le relevé ne lit ni hauteur ni largeur. Relecture des natures du 15/12/2026 (arrêtés lus un par un, mesure
sur une moitié tirée au hasard) : `vision/donnees/equipe/arretes-voirie/module/analyse/` du dépôt patrimoine-territorial.

| Commune (relevé) | Stationnement | Circulation | Vitesse | Poids lourds | Chantiers et autres temporaires | Marchés, fêtes et manifestations | Permissions de voirie | Aucune mesure lue |
|---|---|---|---|---|---|---|---|---|
| Pertuis (15/12 ; 168, dont 35 hors voirie) | 47 | 33 | 10 | 9 | 28 | 10 | 0 | 31 (dont 25 hors voirie) |
| Meyreuil (15/12 ; 344) | 8 | 1 | 0 | 0 | 253 | 2 | 80 | 0 |
| Bouc-Bel-Air (14/12 ; 11) | 0 | 0 | 0 | 11 | 0 | 0 | 0 | 0 |
| Salon-de-Provence (14/12 ; 26) | 0 | 0 | 0 | 26 | 0 | 0 | 0 | 0 |

Avant la relecture du 15/12 (mêmes documents, règles d'avant) : Pertuis 42 / 31 / 10 / 9 / 31 chantiers et événements /
45 sans mesure lue (27 hors voirie) ; Meyreuil 0 / 4 / 0 / 0 / 255 / 85 sans mesure lue. Bouc-Bel-Air et Salon ne sont pas
relus le 15/12 : l'export de DiaLog était vide ce jour-là ; leur lecture ne dépend pas des règles touchées.

Les cases (section 2) agissent sur la carte, la liste, les chiffres et les signalements, et se combinent avec les filtres
de la liste ; chaque case montre le nombre d'arrêtés qu'elle afficherait compte tenu de ces filtres ; « seule » n'affiche
qu'une nature. Dès qu'un filtre masque des arrêtés de voirie, chaque chiffre se lit « n sur N » (affichés sur relevés). Le
choix est gardé dans l'adresse : `#insee=84089&natures=stationnement,vitesse` (absent : toutes ; `natures=aucune` :
aucune ; nature inconnue ignorée), et un lien collé dans le même onglet est relu.

**Trait des voies.** La ligne tracée est toujours celle de la voie citée, jamais une portion devinée. Or la portée « voie »
est aussi la valeur par défaut quand aucun n° n'est lu : elle ne certifie pas que toute la voie est visée (un chantier
de 100 m colorait toute la RD 6 de Meyreuil, 6,2 km). D'où `affichage.traitVoie` : **trait épais** pour une voie de 1 km au
plus ou une emprise exacte (DiaLog) ; **trait fin et pâle** pour une voie plus longue, ou quand tous les arrêtés affichés
sur la voie sont ponctuels ou sur une portion ; les traits épais sont dessinés par-dessus, et la bulle de la voie dit
pourquoi le trait est fin. Au relevé du 14/12 : Pertuis 38 voies fines sur 136 (54 km sur 77), Meyreuil 16 sur 71 (47 km
sur 70) ; Bouc-Bel-Air et Salon (DiaLog) : aucune. **Arrêté choisi** (liste ou bulle) : ses voies sont surlignées (halo
sombre, couleur de son propre état), les autres pâlissent ; « Fermer » sur la fiche rend la carte entière. Écartés :
épaisseur proportionnelle à la longueur (une vraie mesure sur toute une longue voie, l'interdiction des poids lourds sur
une départementale, paraîtrait secondaire) et tout tracé partiel (aucune position publiée ne le permet).

## Les signalements R1 à R14

Ils montrent les pièces et ne tranchent jamais. Aucun message n'écrit « illégal », « caduc » ou « obsolète » (les essais
le vérifient). Seuls les arrêtés de voirie y entrent (les arrêtés présumés hors voirie en sont exclus).

**Règle des paires (R3, R4, R5, R6, R9, R14), depuis la revue du 14/12/2026.** Deux actes ne sont comparés sur une voie
que s'ils visent le même lieu :
- un acte qui cite **plus de 5 voies** (`MAX_VOIES_PAIRES` : zone bleue, plan de circulation, ralentisseurs) ne donne
  pas ses mesures à chacune ; il n'entre que dans un doublon « acte pour acte » (mêmes voies, même contenu) ;
- une mesure **ponctuelle** (« au droit du n° … », `portee: "emplacement"`) n'est jamais comparée : deux places d'une
  même rue ne se contredisent pas ;
- R3, R4 et R5 demandent la même portée et les mêmes tronçons (ou toute la voie pour les deux) ; R6 « même contenu »
  demande en plus les mêmes voies ; même mesure sur des tronçons différents : R6 faible, « à confronter ».
Le chiffre de tête « doublons ou incompatibilités possibles » ne compte que R3, R4, R5 et R6 « même contenu » ; les R6
faibles (« même mesure, à confronter ») sont comptés à part.

| Règle | Signal | Ce qui est comparé |
|---|---|---|
| R1 | temporaire dont la date de fin est dépassée, encore parmi les actes relevés | fin < aujourd'hui (certitude « à confirmer » si l'arrêté n'est qu'« échu présumé ») |
| R2 | cité comme abrogé ou remplacé par un arrêté postérieur, encore parmi les actes relevés | n° cité dans une phrase d'abrogation d'un acte postérieur ; le message dit seulement ce qui est relevé (pas de lecture de la page de publication) |
| R3 | même voie, même mesure, valeurs différentes | deux permanents vivants : vitesses ou tonnages différents |
| R4 | sens contradictoire | sens unique d'après l'un, double sens d'après l'autre |
| R5 | interdiction et autorisation | paires de mesures qui s'excluent (stationnement interdit / réglementé, circulation interdite / sens unique ou vitesse, aire piétonne / stationnement) |
| R6 | doublon possible | même contenu (certitude élevée sur le constat) ; même mesure mais contenu différent : « à confronter » (faible) |
| R7 | permanent ancien | plus de 10 ans, aucune abrogation trouvée : à confirmer sur le terrain |
| R8 | temporaire sans date de fin | — |
| R9 | temporaires qui se chevauchent | même voie, périodes communes, même mesure ou fermeture et déviation ; l'un au moins pas encore échu |
| R10 | compétence à vérifier | route départementale, nationale ou autoroute **surtout hors agglomération** d'après la BD TOPO (`urbain` < 0,5) ; en agglomération (le maire est compétent, CGCT L2213-1) ou sans l'information : rien |
| R11 | base légale à vérifier | plus de 50 km/h sur une voie surtout en agglomération (champ `urbain` de la BD TOPO), pour un acte de 5 voies au plus |
| R12 | voie non rattachée | ni BD TOPO ni BAN : nom mal lu, voie renommée ou déclassée ? |
| R13 | sans panneau correspondant | seulement avec un inventaire des panneaux par voie (`options.panneaux`) ; sinon non appliquée, et la page le dit |
| R14 | ordre chronologique | pour une paire R3, R4 ou R5 : l'ancien prend effet après la signature du nouveau |

Une même paire n'est signalée qu'une fois par règle ; un même n° publié deux fois n'est jamais un doublon.

## Format des données (`infrabox-arretes/1`)

```
{ "format": "infrabox-arretes/1",
  "commune": { "insee", "nom" },
  "releve": { "date", "perimetre", "lecteurs", "ocr", "sources": [{nom, url, licence, mention, collecte}],
              "stats": {...}, "duree_s", "requetes", "retraits_donnees_personnelles" },
  "voies": { "<clé>": { "nom", "rattachement": "BD TOPO|BAN sûr|BAN ambigu|DiaLog|aucun", "classement", "urbain", "geom" } },
  "arretes": [ { "id", "numero", "date", "date_publication", "type", "mesures", "valeurs": {vitesse_kmh, tonnage_t, sens},
                 "debut", "fin", "jours" (jours cités en liste, au moins deux : début = le premier, fin = le dernier),
                 "cadre": "événement|permission de voirie" (lu dans l'objet ou le dispositif ; jamais l'objet lui-même),
                 "voies": [{cle, fiabilite}], "troncons" (sans n°), "portee": "voie|portion|emplacement",
                 "numero_liste" (si désaccord), "abroge", "voirie", "lien", "lien_page",
                 "source", "lecture", "fiabilite": {champ: {niveau, conf, motif}}, "pages": {champ: n}, "extraits": {champ: chemin},
                 "organisation" (DiaLog) } ] }
```

La clé d'une voie est celle du relevé (`extraction.cle`, `regles.cleVoie`) : minuscules sans accents, abréviations
développées, articles retirés. Géométries en WGS84 à 5 décimales.

## Tout DiaLog (25/12/2026)

La page donne les arrêtés de **toutes** les organisations qui publient dans DiaLog : au 25/12/2026, 384 organisations,
16 533 arrêtés (6 725 en vigueur, 222 à venir ou sans date de fin, 9 586 échus), 2 452 communes touchées, dont 1 497 avec
au moins un arrêté en vigueur. On cherche en tapant une commune, un code postal ou une organisation ; aucune liste n'est
déroulée. Une commune montre tous les arrêtés **dont le tracé la touche**, quel que soit leur auteur (filtre
« Publié par ») ; le code de commune saisi dans DiaLog n'est pas employé, il en oublie.

- **Fichiers** : `donnees/dialog/`, hors de git (17,9 Mo) ; archive jointe à une publication GitHub, remise en place à la
  construction du site (`outils/build/recuperer_arretes_dialog.sh`, adresse et empreinte dans `arretes-dialog.source`).
  Copie locale : lancer ce script une fois. Sans ces fichiers, la page dit que DiaLog ne répond pas.
- **Format** : `infrabox-arretes/1` allégé (clés courtes, tracés encodés) ; `js/dialog.mjs` le remet en forme. Description
  complète en tête de `outils/arretes/releve_dialog.py`.
- **Les mots** : « en vigueur au 25/12/2026 », « échu », « hors période » (pas encore commencé). Ils viennent des seules dates.
  Le dernier jour compte : DiaLog retire un arrêté à l'heure de sa fin, la page le garde jusqu'au soir.
- **Jamais publié** : le titre, un texte libre, un n° de maison. Un n° qui n'a pas l'air d'un n° est remplacé par un repère
  « DiaLog-… ». Un nom de voie illisible devient « Voie sans nom dans DiaLog ».
- **Règles** : R1 et R7 ne s'appliquent pas aux arrêtés de DiaLog (l'historique y est normal, et personne n'y a cherché
  d'abrogation) ; R3 à R6 demandent le même tracé, et « même contenu » les mêmes jours, véhicules et exceptions.
- **Limites** : DiaLog n'a pas de valeur juridique et n'est pas complet. Pour un arrêté **échu**, l'export ne donne que des dates en
  temps universel : le début peut être en avance d'un jour ; son n° et le détail de ses jours manquent presque toujours.
- **Essais** : `node outils/essais-arretes-dialog.mjs` et `outils/arretes/tests/test_dialog.py`.

## Vue « par réseau » et restrictions programmées (18/12/2026)

**Réseau.** La même recherche ouvre les arrêtés qu'une organisation (DIR, département,
préfecture, DDT) a saisis dans DiaLog, quelle que soit la commune (`#reseau=<SIRET>`, lien partagé compris). Fichier
`donnees/dialog/reseau-<SIRET>.json`, même format `infrabox-arretes/1` avec `"reseau": {siret, nom, genre, organisation_dialog}`
à la place de `commune` ; l'index porte une liste `reseaux` à côté de `communes`. Mêmes états, mêmes règles, avec deux
différences dites sur la page : une « voie » est un **tronçon de route** (emprises d'une même route dont les PR se
recouvrent, ou, sans PR, emprises de même nom dont les tracés se touchent à 15 m près) ; R10 et R11 ne s'appliquent
pas (pas de classement ni de part urbaine). Mention partout : « donnée structurée (DiaLog) ; seul l'arrêté fait foi ».
Organisations publiées : toutes, depuis le 25/12/2026 (section suivante). Les avis de l'agent (stockage local) d'un réseau sont rangés sous la clé `reseau-<SIRET>`.

**Restrictions programmées.** Pour la DIR Méditerranée, une couche à part (violet, tireté) et un tableau : le planning
hebdomadaire publié par la DIR (Licence Ouverte 2.0), lu automatiquement et placé chaussée par chaussée par les PR
de la BD TOPO. Ce ne sont pas des arrêtés : ni état, ni règle, ni avis ; mention « d'après le planning publié par la
DIR ; texte de l'arrêté non publié ». Filtres propres (période, jour ou nuit, route). Fichier
`donnees/restrictions-dirmed.json`, format `infrabox-restrictions/1` :
`{ reseau: {siret, nom}, releve: {date, sources, plannings, du, au, rattachement}, avertissement,
   restrictions: [{id, arrete (n° cité par le planning), route, sens, restriction, localisation, horaires, jour, nuit,
                   pr_debut, pr_fin, rattachement, premier_vu, chaussees: [{cote, geom}]}] }`.

**Gros relevés découpés (18/12/2026, étendu aux communes le 25/12).** Un gros relevé est publié en trois parts (`outils/arretes/decoupe_reseau.py`) :
- la **tête** `reseau-<SIRET>.json` (même format) porte les arrêtés en vigueur ou à venir, toutes les voies avec un
  **aperçu** du tracé (Douglas-Peucker à 100 m) et `releve.decoupe` = `{dossier, apercu_m, case_deg, paquets: [{f, bbox,
  cases, voies, ko}], echus: {f, arretes, voies, au}}` ; une voie dont le tracé exact n'est pas plus lourd que l'aperçu
  garde son tracé exact, sinon elle porte `p` (son paquet) ;
- les **paquets** `reseau-<SIRET>/t-NN.json` (`infrabox-arretes-troncons/1`, 150 ko au plus) : les tracés exacts d'une
  zone de 0,25°, chargés **à la demande** quand la carte est zoomée (niveau 11 et plus) sur leur zone, et autour de
  la position sur le terrain ; quatre lectures à la fois au plus ; un paquet manquant laisse l'aperçu ;
- les **échus** `reseau-<SIRET>/echus.json` (`infrabox-arretes-echus/1`) : les arrêtés temporaires dont la fin, fiable,
  est passée à la date du relevé (DiaLog garde tout l'historique). Ils ne sont lus que sur demande.

Fichier le plus lourd au 25/12/2026 : Brest Métropole, 574 ko. Des échus trop lourds sont en plusieurs fichiers (`suite`).

**Échus masqués par défaut (DiaLog).** La case « Montrer aussi les arrêtés échus » (bureau et feuille de filtres du
terrain) les fait apparaître et charge `echus.json` ; choisir l'état « Échu » fait de même ; un lien partagé vers un
arrêté échu les charge. Les signalements qui mêlent un échu et un arrêté en vigueur (R9) n'apparaissent qu'alors.
Une commune relevée sur le site de sa mairie ne masque rien. Quand il n'y a que des échus, ils sont montrés d'emblée. Les restrictions programmées montrent par défaut « aujourd'hui et à venir » ; l'archive
passée (« toutes ») est sur demande.

**Régénérer** (outils dans `outils/arretes/`, voir son `LISEZ-MOI.md`) :

```sh
# restrictions DIRMED : tâche hebdomadaire (archive, export, branche et PR non fusionnée)
bash outils/arretes/releve_planning_hebdo.sh            # --a-blanc pour essayer sans rien écrire dans git
```

## Données personnelles

- Publiés : n°, dates (et jours cités en liste), type, cadre (« événement » ou « permission de voirie », un mot fixe,
  jamais l'objet de l'acte), mesure et valeurs, voie(s), portée (`voie`, `portion`, `emplacement`), tronçon décrit
  sans n° (« de l'avenue Thiers au rond-point de la Babiole », DiaLog), arrêtés abrogés, lien vers l'acte officiel,
  fiabilité, date du relevé.
- **Aucun n° de maison**, permanents compris (revue du 14/12/2026) : une place réservée aux personnes handicapées « au
  droit du n° 24 » d'une rue résidentielle désigne un domicile et laisse déduire une donnée de santé. Le relevé ne garde
  que la portée ; un tronçon qui contient un chiffre (hors repères routiers RD/PR, années, distances) n'est pas publié ;
  un nom de voie non rattachée est coupé avant un n° (« Boulevard Jules Ferry 1 … » → « Boulevard Jules Ferry »). Les
  essais l'éprouvent sur tous les fichiers publiés.
- Jamais publiés : titre, objet, considérants, demandeur, bénéficiaire, nom du fichier PDF. Le texte lu n'est écrit ni
  en sortie ni en cache (le cache ne garde que les champs).
- Lien : vers le PDF lui-même quand son adresse ne porte pas de titre (DOCman : `…/<catégorie>/<id>/file` ; DiaLog) ;
  vers la **rubrique** quand le nom du PDF peut citer une entreprise ou un demandeur (Meyreuil) : la fiche dit alors
  « chercher le n° ».
- Garde, avant l'écriture (`outils/arretes/personnes.py`) et dans les essais (`js/personnes.mjs`, même motif) : toute
  chaîne avec une civilité (M., Mme, Monsieur, Madame…), une forme de société suivie d'un nom (société, entreprise,
  SARL, SAS, Ets…), « déménagement de … » ou les mots demandeur, bénéficiaire, pétitionnaire est retirée ; seuls les noms
  officiels de voie (BD TOPO, BAN, DiaLog) en sont exemptés (« Avenue Madame de Sévigné »).
- Mentions (CRPA L321-1, L322-1) : source, date du relevé et lien vers l'acte sur chaque fiche et dans chaque export ;
  liste des sources et licences en bas de page.
- Les avis de l'agent restent dans son navigateur (`localStorage`, clé `infrabox-arretes-confirmations-v1`) ; l'export
  CSV retire toute note qui nommerait quelqu'un.

## Litteralis

Le portail public Litteralis (Sogelink) sert des champs déjà structurés pour 56 agences (épreuve du 12/12/2026), dont
Avignon. Ses conditions de réutilisation ont été cherchées le 14/12/2026 : `robots.txt` d'`apps.sogelink.fr` n'interdit
rien au robot générique ; le portail public n'affiche **ni conditions d'utilisation publiques ni licence**, seulement
« Copyright © … Tous droits réservés » en pied de page (lu dans le code de l'application) ; les CGU Litteralis de
Sogelink trouvées en ligne visent les clients du logiciel (le lien a répondu 404). Les arrêtés eux-mêmes sont des actes
publics réutilisables, mais la base structurée du portail porte une mention contraire et rien ne l'ouvre clairement.
**Décision : aucune donnée Litteralis n'est publiée** ; le lecteur reste dans le code derrière `--litteralis-essai`
(écriture dans le cache seulement), et Avignon n'est pas ajoutée. À rouvrir si Sogelink ou une commune cliente donne
une licence. Les arrêtés de communes clientes de Litteralis qui sont importés dans **DiaLog** passent, eux, par DiaLog
(Licence Ouverte).

## Communes pilotes et coût mesuré

Pertuis et Meyreuil : relevé du 15/12/2026 (relecture des natures), Bouc-Bel-Air et Salon-de-Provence : relevé du
14/12/2026 ; Mac M1 de 8 Go, Apple Vision ; états et signalements au 15/12/2026.

| Commune | Source | Arrêtés | Vivant présumé / échu constaté / échu présumé / inconnu (arrêtés de voirie) | Signalements | Données publiées |
|---|---|---|---|---|---|
| Pertuis (84089) | site de la ville (DOCman) : permanents depuis 2022, temporaires depuis oct. 2026 | 168 (96 en texte, 72 scans ; 35 présumés hors voirie) | 92 / 26 / 5 / 10 | R2 35 ; R1 6 ; R8 3 ; R12 71 ; doublons ou incompatibilités 1 (R3 chemin de l'Espigon) ; R6 faibles 3 ; R9 3 (rue Giraud) | 367 ko + 74 extraits |
| Meyreuil (13060) | site de la ville (page de liens), travaux 2025-2026, tous scannés | 344 | 14 / 0 / 256 / 74 | R1 256 (à confirmer) ; R12 6 ; R9 1 | 523 ko + 851 extraits (6,6 Mo) |
| Bouc-Bel-Air (13015) | DiaLog (Métropole Aix-Marseille-Provence) | 11 | 11 / 0 / 0 / 0 | R7 8 ; R3 1 (RD 59 : 3,5 t et 19 t) ; R6 faible 1 (Sauvecanne, tronçons différents) | 14 ko |
| Salon-de-Provence (13103) | DiaLog | 26 | 26 / 0 / 0 / 0 | R7 24 | 26 ko |

Les 256 « échus présumés » de Meyreuil ont une date de fin sûre mais un type lu par OCR (« à confirmer ») : un clic de
l'agent sur le type les fait constater. 141 actes de Meyreuil n'ont pas de date de signature lisible (signature
manuscrite) : leur date reste vide, le tampon de publication est affiché à part. À Pertuis, 9 n° de l'acte diffèrent de
ceux de la liste du site : les deux sont affichés, « à confirmer ».

**Coût mesuré** (`/usr/bin/time`, `ressources.py`) : Pertuis, passe complète 6 à 10 min (attente polie de 2 s par
document, OCR de 72 scans), 0,48 Go au plus ; Meyreuil 20 min pour 344 scans et 1 028 pages (OCR 16 min, environ 1 s
par page avec Apple Vision sur M1), 0,30 Go ; DiaLog : export national d'environ 70 Mo téléchargé une fois par jour, puis
1 s par commune (30 à 40 s la première fois pour la BD TOPO). Passe quotidienne sur cache : 25 s à Pertuis, environ
2 min à Meyreuil. Tesseract natif sur serveur : non mesuré.

**Correctifs du pilote** : « Envoyé en préfecture le … » n'est plus une date d'effet (15 faux R1 à Pertuis) ; revue du
14/12/2026 : n° de maison retirés, règle des paires, n° de l'acte, abrogations (« annule et remplace », listes longues),
R2 et R10 reformulés, date de signature, état « échu présumé ». Relecture des natures du 15/12/2026 (140 arrêtés lus
un par un, mesure sur une moitié tenue à l'écart) : permissions de voirie et marchés, fêtes et manifestations rangés à
part, jours cités en liste (« les 19 et 26 décembre » : fin au dernier jour), plages elliptiques (« du 9 au 11 septembre
2022 »), durées « N jours à compter du », vocabulaire des mesures, articles placés avant l'en-tête, filtre hors voirie
par l'objet. À Pertuis, R8 (temporaire sans date de fin) passe de 6 à 3 (dont 26.DST.982, marché des 19 et 26
décembre) ; à Meyreuil, les 7 R8 disparaissent (fin lue) et R1 « à confirmer » passe de 247 à 256.

**Tri « voirie » corrigé à la main, Pertuis, 27/12/2026** (relevé du 23/12, rien d'autre ne change) : neuf arrêtés relus
sur l'acte. Entrent dans la voirie : 22.DST.459, 23.DST.680, 24.DST.324, 24.DST.528, 25.DST.197, 26.DST.153, 26.DST.209,
26.DST.601 (arrêts obligatoires, priorités, poids lourds). En sort : 26.DGS.445. Voirie : 134 → 141 arrêtés ; hors voirie :
35 → 28. Le filtre d'`outils/arretes/extraction.py` n'est pas corrigé : après un nouveau relevé de Pertuis, vérifier ces neuf-là.

## Les limites, à dire aux utilisateurs

- **Ce qui n'est pas en ligne n'est pas vu** : registres papier, communes de moins de 3 500 habitants qui publient par
  affichage, arrêtés antérieurs à 2022 (publication électronique obligatoire depuis le 1er juillet 2022, pour deux mois
  au moins), recueils d'autres autorités (intercommunalité, département, préfet), annulations par un tribunal.
- **« Vivant » est une présomption** : un permanent n'est « échu » que si l'acte qui l'abroge est publié et lu ; les
  rubriques ne retirent pas les abrogés.
- **Justesse des règles** mesurée par l'équipe (épreuve et OCR), pas refaite ici : texte natif, n° et dates justes dans
  94 à 100 % des 17 PDF de l'échantillon, voies 81 % (rappel) ; OCR Vision sur 48 scans : n° 88 %, dates 90-92 %, type
  81 %, mesure 77 %, voies 72 % (rappel) et 79 % (précision). Une quatrième rédaction (autre commune) fera moins bien
  tant que ses tournures ne sont pas ajoutées.
- **Signalements « même mesure, même voie » (R6 faible)** : la règle travaille à l'échelle de la voie, pas de la
  position. C'est une file à trier, comptée à part du chiffre de tête.
- **Compétence (R10)** : la carte de compétence (limites d'agglomération, routes à grande circulation, transfert à
  l'EPCI) n'est pas constituée ; la part « urbaine » de la BD TOPO n'en est qu'une approximation.
- **Voies non rattachées** : publiées telles que lues (sans n°) ; certaines sont des débris de lecture (« Place des
  dispositifs ») : R12 les signale. **Signalisation (R13)** : non appliquée sans inventaire des panneaux.
- **Tesseract** n'a pas été mesuré dans cette chaîne (seulement tesseract.js par l'équipe) ; **Apple Vision** n'existe
  que sur macOS.
- **Valeurs** : vitesses et tonnages lus par règles ; une vitesse citée en passant (« 30 km/h dans la zone de
  chantier ») peut être prise pour la mesure.

- **DiaLog** : seulement ce que l'organisation a saisi ; ses échus y restent, c'est un historique.
- **Restrictions programmées** : un tronçon « de PR à PR » peut être plus long que la zone neutralisée ; environ 10 % des
  lignes du planning n'ont pas de PR lisible ou un PR absent de la BD TOPO (non placées, mais listées).

## Le greffer au site InfraCarto

- Le dossier est sous `site/modules/arretes/` : Netlify le sert en statique (`/modules/arretes/`). Chemins relatifs ;
  aucun appel à un serveur InfraCarto ; données servies depuis `donnees/`.
- Liens : carte « Arrêtés de voirie » du pilier 3 (outils gratuits), parcours « Je dois tenir à jour mes arrêtés de
  circulation » de la Bibliothèque (`#pilier-ressources/parcours/arretes-voirie`), et ligne « libre » de l'inventaire
  pour les communes relevées (`ARRETES_COMMUNES_RELEVEES` dans `site/index.html`, zone `mon-acces-script`).
- En-têtes, si une politique de sécurité de contenu est ajoutée : `data.geopf.fr` (fond de carte) et `geo.api.gouv.fr`
  (recherche des communes) en `connect-src` et `img-src`.
- À la mise en ligne : relevé quotidien côté serveur (Tesseract), une passe complète à chaque nouvelle version des
  règles ou du moteur (les avis des agents ne sont jamais écrasés : ils restent dans leur navigateur et s'appliquent
  par identifiant d'arrêté).
