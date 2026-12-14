# Module « Arrêtés de voirie et de circulation »

Pour une commune, le module montre sur une carte les arrêtés de voirie et de circulation publiés, avec leur état
(« vivant présumé », « échu constaté », « inconnu »), et signale ce qu'il faut vérifier : arrêtés abrogés encore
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

Puis ouvrir `http://localhost:8791/` (ou `http://localhost:8791/#insee=84089`). Il faut un serveur : les modules
JavaScript ne se chargent pas en `file://`.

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
| `js/personnes.mjs` | Garde des noms de personnes (même motif que le relevé Python). |
| `js/confirmations.mjs` | Avis de l'agent : stockage local, export CSV. |
| `donnees/index.json` | Les communes relevées (date, périmètre, volumes, durée, taille). |
| `donnees/<insee>.json` | Le relevé d'une commune (format ci-dessous). |
| `donnees/extraits/<insee>/` | Extraits d'image des champs lus par OCR (ligne du n° ou des dates seulement). |
| `lib/leaflet/` | Leaflet 1.9.4 (BSD-2), copie de celle du module débroussaillement. Aucun CDN. |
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

Une valeur `OCR douteux` ou `titre seul` ne permet jamais de **constater** : un temporaire dont la date de fin lue est
douteuse reste « inconnu » tant que l'agent ne l'a pas confirmée.

**Extraits d'image.** Pour le n°, le début et la fin lus par OCR, la fiche montre la ligne du scan qui porte la valeur
(découpée à la boîte de la ligne, 150 dpi, 16 niveaux de gris). L'extrait n'est écrit que si la ligne fait moins de 90
caractères et ne contient aucune civilité ni forme de société : jamais un considérant ni un demandeur. Les voies et la
mesure n'ont pas d'extrait (la ligne peut citer une adresse) : la fiche donne alors le lien vers l'acte, et vers sa
page (`#page=N`) quand le lien mène au PDF lui-même (Pertuis, DiaLog).

## L'état d'un arrêté (calculé dans la page, à la date du jour)

D'après `CADRE-JURIDIQUE.md`, § 2.3. Les avis de l'agent sont appliqués d'abord.

| État | Quand |
|---|---|
| **échu constaté** | abrogé explicitement par un arrêté postérieur lu (n° cité dans le dispositif), ou temporaire dont la date de fin, lue de façon fiable, est dépassée |
| **vivant présumé** | permanent dont la date d'effet est passée et pour lequel aucune abrogation n'est trouvée parmi les actes publiés consultés ; temporaire en cours |
| **inconnu** | temporaire sans date de fin ; date absente ou lue de façon douteuse ; pas encore en vigueur ; type non trouvé ; abrogation lue par OCR douteux |

« Vivant » s'entend toujours « d'après les actes publiés consultés à la date du relevé ».

## Les signalements R1 à R14

Ils montrent les pièces et ne tranchent jamais. Aucun message n'écrit « illégal », « caduc » ou « obsolète » (les essais
le vérifient). Seuls les arrêtés de voirie y entrent (les arrêtés présumés hors voirie en sont exclus).

| Règle | Signal | Ce qui est comparé |
|---|---|---|
| R1 | temporaire dont la date de fin est dépassée, encore publié | fin < aujourd'hui (certitude « à confirmer » si la fin est lue par OCR douteux) |
| R2 | abrogé par un arrêté postérieur, encore publié | n° cité dans le dispositif d'un acte postérieur ; « aucune mention sur la page » |
| R3 | même voie, même mesure, valeurs différentes | deux permanents vivants : vitesses ou tonnages différents |
| R4 | sens contradictoire | sens unique d'après l'un, double sens d'après l'autre |
| R5 | interdiction et autorisation | paires de mesures qui s'excluent (stationnement interdit / réglementé, circulation interdite / sens unique ou vitesse, aire piétonne / stationnement) |
| R6 | doublon possible | même contenu (certitude élevée sur le constat) ; même mesure mais contenu différent : « à confronter » (faible) |
| R7 | permanent ancien | plus de 10 ans, aucune abrogation trouvée : à confirmer sur le terrain |
| R8 | temporaire sans date de fin | — |
| R9 | temporaires qui se chevauchent | même voie, périodes communes, même mesure ou fermeture et déviation ; l'un au moins pas encore échu |
| R10 | compétence à vérifier | route départementale, nationale ou autoroute d'après la BD TOPO (la carte de compétence n'est pas connue) |
| R11 | base légale à vérifier | plus de 50 km/h sur une voie surtout en agglomération (champ `urbain` de la BD TOPO) |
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
                 "debut", "fin", "voies": [{cle, fiabilite}], "troncons", "abroge", "voirie", "lien", "lien_page",
                 "source", "lecture", "fiabilite": {champ: {niveau, conf, motif}}, "pages": {champ: n}, "extraits": {champ: chemin},
                 "organisation" (DiaLog) } ] }
```

La clé d'une voie est celle du relevé (`extraction.cle`, `regles.cleVoie`) : minuscules sans accents, abréviations
développées, articles retirés. Géométries en WGS84 à 5 décimales.

## Données personnelles

- Publiés : n°, dates, type, mesure et valeurs, voie(s), tronçon (« entre le n° X et le n° Y », **arrêtés permanents
  seulement** : pour un temporaire, le n° de rue désigne souvent le domicile du demandeur), arrêtés abrogés, lien vers
  l'acte officiel, fiabilité, date du relevé.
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

Relevé du 14/12/2026 sur le Mac M1 de 8 Go (Apple Vision), état et signalements calculés au 14/12/2026.

| Commune | Source | Arrêtés | États (vivant présumé / échu constaté / inconnu) | Signalements principaux | Voies rattachées | Données publiées |
|---|---|---|---|---|---|---|
| Pertuis (84089) | site de la ville (DOCman) : permanents depuis 2022, temporaires depuis oct. 2026 | 170 (98 en texte, 72 scans ; 27 présumés hors voirie) | 120 / 34 / 16 | R2 abrogés encore publiés 28 ; R1 temporaires échus 7 ; R5 53 et R6 89 (faibles, surtout zones bleues successives) ; R10 21 ; R12 92 | 148 sur 208 (BD TOPO 129, BAN 19) | 350 ko + 75 extraits (0,3 Mo) |
| Meyreuil (13060) | site de la ville (page de liens), arrêtés de travaux 2025-2026, tous scannés | 344 | 16 / 241 / 87 | R1 247 ; R8 7 ; R12 8 | 71 sur 87 | 496 ko + 844 extraits (6,7 Mo) |
| Bouc-Bel-Air (13015) | DiaLog (Métropole Aix-Marseille-Provence) | 11 (poids lourds, permanents) | 11 / 0 / 0 | R7 8 ; R10 2 ; R3 1 (RD 59 : 3,5 t et 19 t) ; R6 1 | 9 (géométrie DiaLog) | 14 ko |
| Salon-de-Provence (13103) | DiaLog | 26 (permanents depuis 1968) | 26 / 0 / 0 | R7 24 | 27 (géométrie DiaLog) | 26 ko |

**Coût mesuré** (`/usr/bin/time` et `ressources.py`) :
- **Pertuis**, première passe : environ 10 min (7,8 min jusqu'au 141e document, la passe ayant été arrêtée par le
  gestionnaire de mémoire de la machine pour une passe prioritaire, puis 2,3 min pour finir sur le cache), dont
  l'essentiel en attente polie (2 s par document téléchargé) ; mémoire au plus 0,29 Go.
- **Meyreuil**, première passe : 22,3 min pour 344 scans et 1 028 pages lues (OCR : 20,1 min, 1,2 s par page avec
  Apple Vision sur M1), 366 requêtes ; mémoire au plus 0,30 Go.
- **DiaLog** : export national d'environ 70 Mo téléchargé en 5 s une fois par jour et partagé par toutes les communes ;
  ensuite 1 s par commune (filtre par emprise), plus 30 à 40 s la première fois pour la BD TOPO de la commune.
- **Passe quotidienne** sur cache (seuls les nouveaux documents sont lus) : 25 s à Pertuis, environ 2 min à Meyreuil
  (le temps de la liste et des nouveaux scans).
- Sur un serveur avec Tesseract natif, compter de l'ordre de 1 à 2 s par page (non mesuré ici).

**Correctif fait pendant le pilote** : la mention « Envoyé en préfecture le … » était prise pour la date d'effet d'un
arrêté d'un jour (15 faux « temporaires échus » à Pertuis). Les mentions d'envoi, de publication, d'affichage et de
signature sont maintenant écartées avant la recherche des dates (essai `test_mentions_administratives…`) ; les 56
documents à date « d'un jour » ont été relus.

**À lire avec prudence** : les 241 « échus constatés » de Meyreuil reposent sur des dates de fin lues par OCR et jugées
sûres (confiance et plausibilité), pas confirmées par un agent ; le type de chaque arrêté lu par OCR reste « à
confirmer ».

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
  position ; les versions successives d'une zone bleue partagent des dizaines de voies. C'est une file à trier.
- **Compétence (R10)** : la carte de compétence (agglomération, routes à grande circulation, transfert à l'EPCI) n'est
  pas constituée. **Signalisation (R13)** : non appliquée sans inventaire des panneaux.
- **Tesseract** n'a pas été mesuré dans cette chaîne (seulement tesseract.js par l'équipe) ; **Apple Vision** n'existe
  que sur macOS.
- **Valeurs** : vitesses et tonnages lus par règles ; une vitesse citée en passant (« 30 km/h dans la zone de
  chantier ») peut être prise pour la mesure.

## Le greffer au site InfraBox

- Le dossier est sous `site/modules/arretes/` : Netlify le sert en statique (`/modules/arretes/`). Chemins relatifs ;
  aucun appel à un serveur InfraBox ; données servies depuis `donnees/`.
- Liens : carte « Arrêtés de voirie » du pilier 3 (outils gratuits), parcours « Je dois tenir à jour mes arrêtés de
  circulation » de la Bibliothèque (`#pilier-ressources/parcours/arretes-voirie`), et ligne « libre » de l'inventaire
  pour les communes relevées (`ARRETES_COMMUNES_RELEVEES` dans `site/index.html`, zone `mon-acces-script`).
- En-têtes, si une politique de sécurité de contenu est ajoutée : `data.geopf.fr` (fond de carte) et `geo.api.gouv.fr`
  (recherche des communes) en `connect-src` et `img-src`.
- À la mise en ligne : relevé quotidien côté serveur (Tesseract), une passe complète à chaque nouvelle version des
  règles ou du moteur (les avis des agents ne sont jamais écrasés : ils restent dans leur navigateur et s'appliquent
  par identifiant d'arrêté).
