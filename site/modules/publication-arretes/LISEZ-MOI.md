# Maquette « Rédiger et publier un arrêté de voirie »

**Outil d'aide à la rédaction et à la publication** : la commune rédige son arrêté pas à pas ; InfraCarto vérifie sa
cohérence avec les arrêtés déjà publiés et met l'acte en page. Produits finaux : **le PDF** de l'acte (à imprimer ou
à enregistrer par le navigateur) et **sa version modifiable** (`.docx`, fabriquée dans le navigateur). Le projet en
cours s'**enregistre à toute étape dans un fichier `.json`** et se reprend plus tard dans la page : sans base de données
ni compte de mairie, ce fichier sert de passerelle. Rien n'est envoyé ni publié : la commune publie elle-même. **C'est une maquette de démonstration** : aucun serveur, aucune
valeur juridique (bandeau sur la page, filigrane sur l'acte). Commune ouverte par défaut : Pertuis (84089) ;
toute commune française peut être choisie (voir « Toute commune »).

## L'essayer

```
cd site/modules/publication-arretes
python3 -m http.server 8792
```

Puis ouvrir `http://localhost:8792/`. Il faut un serveur : les modules JavaScript ne se chargent pas en `file://`.

Essais (sans réseau, sans dépendance), depuis la racine du dépôt :

```
node outils/essais-publication-arretes.mjs
```

240 essais (au 23/12/2026, dont 16 pour l'image en tête de l'acte, 8 pour la déviation tracée de l'État, 16 pour le lot « communes » et 15 pour le lot « modèles ») : syntaxe des modules, modules préchargés, copies conformes, bandeau, absence du registre simulé et de
l'envoi, aucun appel réseau sortant, aucune variable posée sur `window`, vocabulaire prudent, les 21 modèles dans les
deux types (permanent et temporaire), les jours précis, les contrôles (dont la période, le **recoupement** et les règles
R2, R3, R4, R6, R11 sur les arrêtés publiés de Pertuis, arrêtés existants en attente ou non chargés), la version
modifiable (zip, CRC, XML bien formé et échappé, texte identique à l'acte imprimé, plan en image, `unzip -t` et
`textutil` quand ils sont installés), le brouillon, le plan, l'échappement du HTML, et le **projet en JSON** (aller-retour
identique pour les 21 modèles en permanent, temporaire continu et jours précis ; 31 fichiers abîmés, d'une autre version
ou trafiqués, refusés avec un message), et les **déviations** (carrefours d'une voie, découpage entre deux carrefours,
plus court chemin dans la voie, proposition automatique sur le cas de l'avenue de Verdun, texte de l'article avec un
itinéraire ou un par sens, plan annexé qui ne trace que les portions, projets anciens et nouveaux), et la **déviation
tracée des arrêtés de l'État** (adresses du WFS, index d'un petit réseau fictif, libellé, PR d'un point, contrôles,
projet, annexe). Date d'évaluation fixée au 15/12/2026 dans les essais (le relevé de Pertuis est
du 14/12/2026). Code de sortie 1 si un essai échoue.

## Le parcours

En haut de la page, hors des étapes et donc toujours visibles : **« Enregistrer le projet (.json) »** et **« Reprendre
un projet (.json) »** (voir plus bas).

1. **Nature et modèle** : stationnement, circulation et sens, vitesse, poids et gabarit, travaux, manifestation et marché,
   arrêté ou interdiction en place ; 21 modèles rangés par nature, cinq au plus dans chacune (interdiction de stationner,
   zone bleue, emplacement réservé, suppression d'un emplacement ; sens unique, retour au double sens, priorité,
   circulation interdite, accès interdit aux piétons ; limitation de vitesse ; tonnage, gabarit ; alternat, voie
   neutralisée, route barrée avec déviation, stationnement pour travaux ; manifestation, marché ou foire ; prolonger un
   arrêté, l'abroger, dérogation individuelle). **Durée : case « Arrêté temporaire »**, indépendante du modèle : tout modèle peut être
   permanent ou temporaire (un sens unique pour une fête, une vitesse abaissée pendant un événement…). Les travaux et
   la manifestation la proposent cochée, les autres non ; le choix de l'utilisateur est gardé s'il change ensuite de
   modèle. Case cochée : dates de début et de **fin (obligatoire)** dès cette étape.
2. **Voies** : recherche par nom ou clic sur la carte (Leaflet, rendu canvas, fonds Plan IGN et photographies de
   l'IGN). Voie entière, tronçon par tronçon (la portion « entre … et … » est proposée d'après les voies croisées), un
   emplacement précis (point sur la carte et repère : « au droit du n° 23 », « à hauteur de la parcelle AB 34 »…), l'itinéraire de déviation, ou une voie absente tracée
   à la main. Repères A et B sur la carte et le plan pour le sens unique.
   **Déviation** (modèle « route barrée », 17/12/2026) : les voies se touchent dans l'ordre de l'itinéraire ; chacune
   est entière ou prise « dans sa partie comprise entre … et … » : la partie utile est **proposée d'elle-même** (plus
   court chemin dans la voie entre ses deux voisines de l'itinéraire, la voie fermée aux deux bouts, calculé dans la
   page sur les tronçons de la BD TOPO) et se corrige par deux listes de carrefours ; ↑ remonte une voie. Case **« un
   itinéraire différent pour chaque sens »** : les deux sens sont nommés par leurs bouts (proposés d'après la voie
   fermée), le second itinéraire est prérempli à l'envers du premier ; l'article dit « – pour les véhicules circulant
   dans le sens de … vers …, par … ; – pour les véhicules circulant dans le sens de … vers …, par … » et le plan trace
   le premier sens en orange tireté, le second en violet pointillé, avec une légende. Une voie fermée prise en portion
   peut aussi se borner par ces listes de carrefours. Le sens unique des tronçons n'est pas pris en compte.
3. **Période** : permanent, dès la publication ou à une date. Temporaire : **période continue** (du … à … h au … à
   … h) ou **jours précis** (« les 19 et 26 décembre 2026 » : la fin de l'arrêté est le dernier jour choisi), plages
   horaires, et « pendant la durée de … » facultatif (les travaux et la manifestation le disent déjà). **Fin non datée**
   (« jusqu'à la fin des travaux ») : possible, avec une date butoir conseillée ; sans elle, un point « à vérifier ». Jours de la
   semaine et plages pour un permanent (marché hebdomadaire, zone bleue).
4. **Mesures** : paramètres du modèle (vitesse, côtés, durée, usage, tonnage, gabarit, régulation de l'alternat,
   exceptions…), avec l'article 1er en direct ; « Ajouter une autre mesure au même arrêté » (stationnement, vitesse,
   dépassement, piétons), repliée.
5. **Visas, considérants, signataire** : préremplis selon le modèle, le type et les voies (visa de la signalisation
   temporaire pour tout arrêté temporaire, avis du gestionnaire si la voie est départementale, visa de délégation pour
   un adjoint ou un conseiller délégué) ; chacun se retire, se modifie ou s'ajoute ; article libre ; abrogation
   d'arrêtés en vigueur sur les mêmes voies. **Signataire : fonction seulement** (maire, adjoint, conseiller délégué, directeur général des
   services, directeur des services, responsable de service).
6. **Aperçu et téléchargement** : l'acte mis en page (A4), un encadré « Avant de publier : ce que la commune
   complète », et deux boutons, actifs quand aucun point n'est bloquant et que les points « à vérifier » sont cochés
   comme lus :
   - **PDF : imprimer ou enregistrer** : impression de l'acte seul (bandeau, filigrane sur chaque page, plan de
     situation en annexe sur sa propre page) ; le nom proposé au fichier est `<n°>-arrete` ;
   - **Version modifiable (.docx)** : le même texte dans un fichier Word fabriqué dans le navigateur, sans
     bibliothèque (`js/docx.mjs`) ; le plan y est une image PNG tirée du plan SVG, ou la mention « plan joint » si
     la conversion échoue ;
   - **Projet (.json)**, toujours actif : le projet à recharger plus tard dans la page (ce n'est pas un produit à
     publier).

Textes produits pour un arrêté temporaire : considérants et article 1er portent la période ; un article de durée
dit « Les dispositions du présent arrêté s'appliquent à compter du … jusqu'au … [, pendant la durée de …] », leur
opposabilité dès la signalisation (code de la route, art. R. 411-25), le retour à la réglementation antérieure à leur
terme, et la publication électronique sur le site de la commune.

Le brouillon est gardé dans le navigateur (localStorage, `js/brouillon.mjs`) à chaque saisie ; un brouillon de la
version précédente est repris et complété ; « Nouvel arrêté » l'efface. Le brouillon ne quitte pas le navigateur de
l'agent : pour reprendre ailleurs ou plus tard, c'est le fichier `.json` du projet.

## Enregistrer et reprendre un projet (`.json`)

Un agent commence un arrêté, l'enregistre (bouton en haut de page, à n'importe quelle étape, ou « Projet (.json) » à
l'étape 6), garde le fichier où il veut (poste, messagerie, espace partagé de la mairie) et le recharge plus tard par
« Reprendre un projet (.json) » : la page revient **à l'étape où il s'était arrêté**. Nom proposé : `<n°>-projet.json`.

Format `infrabox-projet-arrete`, **version 1** (`js/projet.mjs`) :

```
{ "format": "infrabox-projet-arrete", "version": 1, "avertissement": "… sans valeur juridique …",
  "enregistre_le": "2026-12-15T15:30:00.000Z", "commune": { "insee": "84089", "nom": "Pertuis" },
  "etape": 3, "saisie": { … l'état du parcours, version 2 de la saisie (modeles.nouvelleSaisie) … } }
```

Lecture **stricte** : `JSON.parse` seulement (rien n'est évalué ni exécuté) ; 512 Ko de texte au plus hors images
jointes (`TAILLE_TEXTE` ; un projet pèse de 2 à 20 Ko), et au plus 8 images de 1,5 Mo en plus (`TAILLE_MAX`) ; format et n° de version vérifiés (un fichier d'une version plus récente est refusé avec un message qui le
dit) ; **champs connus seulement** (un champ inconnu, `__proto__` compris, ou manquant refuse le fichier) ; types,
longueurs (les mêmes que les `maxlength` des champs de la page, vérifiées par les essais), nombres d'éléments, valeurs
et énumérations bornés ; coordonnées dans l'emprise de la commune ; voies de la BD TOPO et du relevé **refaites d'après
les référentiels** chargés (le fichier n'en donne que la clé et les tronçons ; un tronçon d'une autre voie est
refusé) ; seules les voies tracées à la main gardent leur tracé. La saisie reprise est reconstruite champ par champ,
jamais copiée telle quelle. Un fichier abîmé, tronqué, d'une autre version, d'une autre commune, d'une autre extension
ou trop gros donne un **message clair** (avec au plus huit raisons, chacune nommée par son chemin) et le projet en
cours n'est pas modifié. Les textes repris restent du texte : la page les affiche toujours échappés. Si un projet est
déjà en cours, la page demande de confirmer le remplacement. La case « J'ai pris connaissance des points à vérifier »
est à recocher après une reprise (les contrôles ont pu changer). À l'enregistrement, le fichier produit est relu
aussitôt : s'il ne se reprenait pas, la page le dit.

## Mentions de la publication électronique

L'acte, PDF comme `.docx`, porte en **champs à compléter par la commune** le prénom, le nom et la qualité du signataire
(en caractères lisibles) et la date de mise en ligne, mentions qu'exige la publication sous forme électronique (CGCT,
art. R. 2131-1, d'après la note `ETUDE.md` de l'équipe, 15/12/2026). La maquette n'en saisit aucun. L'encadré de
l'étape 6 les rappelle, ainsi que la durée de mise en ligne (deux mois au moins) et le fait que le PDF, non modifiable,
est la version à mettre en ligne, pas le `.docx`. La façon d'inscrire la date de mise en ligne sur un PDF déjà signé
est une piste à faire valider par la commune ; rien n'est affirmé.

## Les contrôles en direct

Colonne « Contrôles en direct » : **bloquant** (empêche le PDF et le `.docx`), **à vérifier** (téléchargement possible
une fois la case « J'ai pris connaissance » cochée), **information**. Chaque point renvoie à son étape.

- Saisie : modèle, type, voies, portion, emplacement, déviation, période (temporaire sans date de fin : bloquant ;
  jours précis : au moins un jour, aucun jour passé ; fin avant début, début passé ou imminent, heures, plus d'un an),
  plages, bornes des paramètres, signataire, n° (présent, 60 caractères au plus, non déjà pris par un acte relevé),
  considérants, visas de base retirés.
- Type : chantier en arrêté permanent, manifestation permanente sans jours ni heures, arrêté temporaire qui abroge
  un acte (l'abrogation demeure après la période) : à vérifier.
- Textes libres (dont « pendant la durée de … ») : aucun nom de personne ou d'entreprise (motifs de
  `js/personnes.mjs`), aucun n° de maison.
- Cohérence avec les arrêtés publiés : le projet, supposé publié, passe dans les règles du module « Arrêtés de voirie »
  (`js/regles.mjs`, copie) avec les actes relevés de Pertuis ; sont gardés les signalements qui le concernent : R2 (il
  abroge un acte encore relevé), R3 (valeurs différentes), R4 (sens contradictoire), R5 (interdiction et
  autorisation), R6 (même contenu, doublon possible), R10, R11 (plus de 50 km/h en agglomération), R12, R14 ; R9
  (chevauchement de deux temporaires de même mesure) est fondue dans le recoupement ci-dessous. Un bouton « Abroger le
  n° … par ce projet » accompagne R3 à R6 contre un acte permanent, pour un projet permanent seulement.
- **Recoupement** (« à vérifier », jamais bloquant ; `recoupements` dans `js/controles.mjs`) : un arrêté relevé à
  durée limitée (temporaire, ou type non lu avec une date de fin), non abrogé, **quelle que soit sa nature** (chantier,
  manifestation, stationnement…), dont la période (début, ou date de signature, → fin) a **au moins un jour commun**
  avec celle du projet, **et** qui vise le même lieu : une voie du projet (clé de la BD TOPO ou clé par laquelle le
  relevé la désigne), une voie de l'itinéraire de déviation, ou, pour un emplacement placé sur la carte ou une voie
  tracée à la main, une voie relevée à **30 m au plus** (demi-largeur d'une rue et de ses trottoirs, environ 10 m de
  l'axe de la BD TOPO au bord, plus la marge d'un clic aux zooms 17-18, environ 10 m, et l'écart du tracé simplifié
  de la BD TOPO ; au-delà, c'est en général une autre rue ou l'autre côté d'un carrefour ; une voie tracée recoupe si
  la moitié de son tracé passe à 30 m au plus). Période du projet : du début à la fin (temporaire), jour par jour
  (jours précis : un arrêté qui tombe entre deux jours choisis est signalé en information, pas en recoupement), ou de la
  prise d'effet sans fin (permanent : il recoupe les temporaires encore en cours sur la voie). L'alerte donne le n° de
  l'arrêté relevé, sa période, ses mesures, le lieu commun, la période commune, la mesure commune éventuelle (« prise
  par les deux arrêtés pour la même période », quand la règle R9 le relève aussi), et un bouton **« Voir le n° … sur la carte »** qui ouvre l'étape 2 avec les voies de cet
  arrêté en rouge pointillé, cadrées avec celles du projet. Un n° publié deux fois ne donne qu'une alerte. Les actes
  « hors voirie » du relevé et ceux dont aucune voie n'a été lue ne sont pas comparés. Face à un arrêté **permanent**
  en vigueur sur la même voie, c'est la logique de dérogation ci-dessous qui s'applique, pas le recoupement.
- **Compte tenu de la période** (dans `js/controles.mjs`, la copie des règles restant inchangée) : un projet
  temporaire qui diffère d'un acte permanent en vigueur sur la même voie **y déroge pendant sa période** (information :
  l'acte permanent n'est pas abrogé et s'applique de nouveau à la fin) ; s'il ne fait que reprendre ce que l'acte
  permanent impose déjà, « l'arrêté temporaire n'est peut-être pas nécessaire » (à vérifier). Avec des jours précis, le
  recoupement se juge jour par jour : un acte qui tombe entre deux jours choisis n’est pas retenu (information).
- **Mots de l'écran** : ni n° de règle, ni repère interne (« doc-3702 » se dit « sans numéro »), ni nom de base de données ; les
  messages des règles passent par `enClair()` (`js/controles.mjs`). Le badge « Même lieu, même période » est le recoupement.
  Tant que rien n'est saisi, aucun point ne s'affiche en rouge.
- Informations : actes en vigueur relevés sur chaque voie, familles de panneaux à prévoir, compétence sur route
  départementale, sens unique déjà indiqué par la BD TOPO.

**Chargement en arrière-plan.** La première étape s'affiche sans attendre les données : les voies (carte, recherche)
et les arrêtés existants (contrôles de cohérence) se chargent ensemble en arrière-plan dès l'ouverture. Un indicateur
en tête de la colonne des contrôles dit « Contrôles en attente : chargement des arrêtés existants… La saisie
continue. », puis « 170 arrêtés existants chargés : votre projet leur est comparé à chaque saisie » ; en
cas d'échec, « Arrêtés existants non chargés (motif) » avec un bouton « Réessayer ». Tant qu'ils manquent, un point
« à vérifier » le rappelle (« Contrôles en attente » ou « Arrêtés existants non chargés : la cohérence … n'a pas été
contrôlée ») : le PDF et le `.docx` restent possibles une fois la case « J'ai pris connaissance » cochée. Les contrôles
sont recalculés 180 ms après la dernière frappe (inchangé). L'étape 2 affiche « Chargement des voies… » si l'on y
arrive avant les voies.

Mesures du 15/12/2026 (poste de l'équipe, Chrome) — chargement des arrêtés de Pertuis (375 Ko, 50 Ko compressés) :
0,02 à 0,09 s en local ; évaluation complète des contrôles : 2 à 3 ms dans la page (9 ms processeur ralenti 4 fois,
14 ms 6 fois), 3 à 6 ms en médiane dans Node. Réseau ralenti par Chrome (profils « Fast 3G » et « Slow 3G » de
DevTools), fichiers compressés comme chez un hébergeur : la première étape est utilisable à 2,7 s (3G rapide) et 9,6 s
(3G lente) au lieu de 4,2 s et 15,1 s avant ce changement, qui attendait les deux fichiers ; les arrêtés existants
arrivent ensuite, à 3,9 s et 13,7 s. Sans compression (serveur `python3 -m http.server`), première étape à 3,7 s et
13,1 s au lieu de 9,2 s et 32,9 s. Détail dans `JOURNAL-MAQUETTE.md` de l'équipe.

Démonstrations à Pertuis : 50 km/h rue Paul Arène (R3 contre le n° 23.DST.309 à 30 km/h, puis R2 après « abroger » ;
en temporaire, dérogation au n° 23.DST.309) ; retour au double sens rue de l'Escargot (R4, n° 23.DST.666 ; en
temporaire, dérogation) ; alternat avenue Pierre Augier avant le 22/12/2026 (recoupement avec le n° 26.DST.1008, même mesure ; et par
l'itinéraire de déviation d'une route barrée qui l'emprunte) ; sens unique temporaire rue Giraud du 21 au 23/12
(recoupement avec le chantier n° 26.DST.967, sans mesure commune) ; limitation de vitesse permanente avenue de Verdun
(recoupement avec les temporaires en cours, n° 26.DST.1038 et doc-3630) ; emplacement réservé placé à moins de 30 m de
la rue Kléber (recoupement par proximité avec les n° 26.DST.977 et 26.DST.1068) ; stationnement pour
travaux chemin de la Beaume les 24 et 31/12 (recoupement, n° 26.DST.1058) mais pas les 23 et 26/12 ; interdiction de stationner
traverse de la Médiathèque (R6, n° 26.DST.690) ; 70 km/h (R11).

## La version modifiable (`.docx`)

`js/docx.mjs` assemble un zip « stocké » (sans compression, CRC32, noms UTF-8) et un WordprocessingML minimal :
`[Content_Types].xml`, `_rels/.rels`, `word/document.xml`, `word/styles.xml`, `word/_rels/document.xml.rels`,
`docProps/core.xml`, et `word/media/plan.png` s'il y a un plan. Page A4, styles nommés (titre, articles, signature,
champs à pointillés), annexe sur une nouvelle page. Le texte est celui de l'acte imprimé, dans le même ordre (les
essais le comparent ligne à ligne). Vérifié le 15/12/2026 avec `unzip -t` et `textutil -convert txt` (macOS) ; ni
Word ni LibreOffice n'ont été essayés (LibreOffice n'est pas installé sur le poste de l'équipe).

## Retiré le 15/12/2026

Sur décision de l'utilisateur (« la partie transmission n'a pas l'air mûre ») : l'écran « Où sera envoyé l'acte »,
la publication simulée et le registre public simulé (`registre.html`, `js/page-registre.mjs`, `js/registre.mjs`), la
charge utile DiaLog et le JSON InfraCarto téléchargeables, et leurs essais. Le même jour, sur une nouvelle demande, le
JSON revient sous une autre forme : le **projet** à reprendre dans la page (`js/projet.mjs`, ci-dessus), pas un format
d'échange. `js/exports.mjs` ne garde que la conversion
au format du relevé (utilisée par les contrôles) et le nom de fichier. La note sur la transmission en préfecture et la
lecture de l'API DiaLog restent dans le journal de l'équipe (`JOURNAL-MAQUETTE.md`, `ETUDE.md`).

## Arrêtés d'exploitation de l'État sur une route à PR (17/12/2026)

À l'étape 1, l'autorité se choisit : **la commune** (arrêté du maire, parcours inchangé) ou **l'État** (arrêté du
préfet, signé par délégation, sur une route nationale ou une autoroute non concédée désignée par ses PR). Tout est dans
`js/exploitation.mjs` (pur) ; `modeles.mjs`, `acte.mjs`, `docx.mjs`, `projet.mjs` et `controles.mjs` y passent quand
`saisie.autorite === 'etat'`.

- **Modèles** (8, liste à part : les modèles de la commune ne changent pas) : chantier sur voie rapide (mesures par
  sens, par phases) ; fermeture courte ou de nuit avec déviation ; fermeture d'ampleur avec itinéraires de
  substitution ; événement ; incident ; restriction sur un ouvrage ; convoi exceptionnel ; règlement de circulation
  (permanent par défaut, ou sa modification temporaire).
- **Étape 2** : cadre et objet de l'opération, routes (numéro, « de … vers … » pour nommer le sens 1), PR de début et
  de fin, sens, communes traversées ; case « route à grande circulation » par route (à déclarer) ; plan de situation
  sur le réseau à PR (voir plus bas) ; chargement facultatif d'autres projets d'arrêtés du réseau pour la cohérence.
- **Étape 4** : des **séquences** (route, sens, période propre ou celle de l'arrêté, plage horaire quotidienne « de 21 h
  à 6 h », titre de phase) portant chacune une liste de **mesures** typées (coupure, bretelle, neutralisation, largeur,
  dévoiement, basculement, vitesse, dépassement interdit aux poids lourds, tonnage, matières dangereuses, schéma de
  signalisation, marquage, protections, panneau de fin, itinéraire de substitution, texte libre), chacune avec ses PR
  et une précision. « Copie pour l'autre sens » reprend une séquence en inversant le sens et les PR. Pour un règlement
  de circulation, chaque titre de séquence devient un article (« Limitation des vitesses », « Voies réservées »…).
- **Étape 5** : service de l'en-tête, autorité, « Sur proposition … », lieu de signature, tribunal, dossier visé,
  considérant de la police autoroutière, **intervenants** (maîtrise d'ouvrage, maîtrise d'œuvre, travaux, organisateur,
  transporteur : organisme ou service et ses coordonnées, jamais un nom de personne), signalisation (qui la pose,
  schémas et guide), article « Responsabilité », listes de diffusion (fonctions seulement ; les maires des communes
  indiquées s'ajoutent). Signataires : préfet, directeur (délégation), chef de service ou de district, adjoint
  (subdélégation) ; les visas de délégation suivent.
- **L'acte** : en-tête du service, « Le préfet de …, », visas des textes publics (code de la route, code de la voirie
  routière, loi du 2 mars 1982, décrets 2004-374 et 2006-304, arrêté du 24 novembre 1967, instruction interministérielle
  8e partie, note technique du 14 avril 2016 pour un temporaire) et visas « [à compléter] » (nomination, transfert du
  réseau, délégation) ; articles titrés (« Article 1er – Description des travaux ») ; opposabilité (R. 411-25) et
  recours ; exécution et diffusion ; « Publié au recueil des actes administratifs ». Pas de plan : une annexe « schémas
  joints » si des schémas sont cités ; depuis le 18/12, une annexe avec le plan de situation, puis une page par schéma
  de principe joint (images dans le PDF et le `.docx`).
- **Contrôles** propres : route, objet, séquence, mesure, dates et ordre des séquences, plage horaire, forme des PR,
  vitesse inhabituelle, période d'une séquence hors de celle de l'arrêté, mentions « [à compléter] » restantes,
  police autoroutière absente de la diffusion, nom de personne (civilité, « Prénom NOM ») et contacts personnels. Le
  contrôle des n° de maison ne s'applique pas (n° de bretelle, n° des textes visés). La cohérence avec d'autres
  arrêtés n'est contrôlée que sur les projets chargés à l'étape 2 (voir plus bas).
- **Projet `.json`** : deux champs facultatifs, `autorite` et `exploitation` ; un projet enregistré avant le 17/12/2026
  s'ouvre comme un arrêté de la commune. Lecture stricte de `exploitation` (champs, types de mesure, options, longueurs).

### Points arbitrés le 18/12/2026

1. **Tableaux dans l'acte** : un article porte des blocs (texte ou tableau). Case par séquence « présenter ces
   mesures en tableau » (colonnes Mesure / PR / Précision, ou propres au type : régulation d'accès) ; case
   « intervenants en tableau » (Dénomination / Coordonnées). Rendus HTML, PDF et `.docx` (`w:tbl`, ligne d'en-tête
   répétée) ; l'article garde sa version texte.
2. **Schémas de principe** dessinés par InfraCarto, proposés d'après les mesures, joints en annexe. Refaits et complétés le
   23/12/2026 : voir « Schémas de signalisation » plus bas.
3. **Plan sur une route à PR** (`js/reseau-pr.mjs`, `donnees/reseau-pr/`, `outils/reseau_pr.py`) : réseau des DIR
   (départements 13 et 84 d'abord, tous depuis la décision 5) et ses PR, d'après la BD TOPO (IGN, Licence Ouverte 2.0), simplifié à 3 m ; placement
   par PR et abscisse (portage de la méthode de l'équipe, mêmes résultats au centimètre sur 140 cas) ; plan SVG en
   annexe (case « joindre ce plan »), « à vérifier » si une mesure est placée sur l'autre chaussée.
4. **Règlement de circulation** : types « voie réservée », « régulation d'accès », « aire de service : règle » ; blocs
   types (voies réservées, régulation d'accès, aire de service) ajoutant des séquences titrées préremplies.
5. **Convoi exceptionnel** : procédure de passage en étapes types (article numéroté « Procédure de passage »).
6. **Visas autoroutes** : loi n° 55-435 et décret n° 56-1425 cochés d'office pour une autoroute, décochables.
7. **Demande d'une personne morale** : seule exception à la règle « aucun nom », dans ce visa seulement ; raison
   sociale déclarée, forme juridique d'une liste fermée (aucune entreprise individuelle) ; civilité, « Prénom NOM »,
   EI, micro-entreprise, contacts bloquants ; partout ailleurs le contrôle des noms est inchangé.
8. **Gamme et classe** des panneaux (rubrique Signalisation).
9. **Gabarit court** : l'acte en cinq articles, mêmes textes regroupés.
10. **Report en cas d'intempéries** : date limite après la fin de la période (bloquant sinon), qui décide.
11. **Routes à grande circulation** déclarées par route (visa du décret n° 2009-615 et considérant ; la liste n'est
    pas chargée : Légifrance refuse les clients automatiques, données départementales partielles) ; **cohérence** avec
    d'autres projets d'arrêtés de l'État chargés dans la page (recoupement de route, PR, sens et période ; valeurs
    chiffrées différentes ; même n°).

### Points restants tranchés le 18/12/2026

1. **Routes à grande circulation** : listes départementales publiées sur data.gouv.fr sous Licence Ouverte (lots des
   DDT, DDTM, DRIEAT), extraites par `outils/routes_grande_circulation.py` dans `donnees/rgc/<dép>.json` (30
   départements au 18/12/2026, 1,9 Mo en tout) et chargées par département (`js/rgc.mjs`). La route classée d'après
   la liste est **cochée d'office** (décochable ; « à vérifier » alors) ; section comparée aux lignes du lot si elle
   est placée par ses PR. **Sans lot (Bouches-du-Rhône…), la case manuelle reste** et la page le dit. Pas de
   Légifrance. Étape 2 : **département de la section** (`js/departements.mjs`), proposé d'après la route.
2. **Forme juridique facultative** au visa de la demande d'une personne morale ; la garde (personne physique,
   entreprise individuelle, civilité, « Prénom NOM », contacts) est inchangée.
3. **Septième schéma** : fermeture d'une bretelle d'accès (redessiné avec les autres le 23/12/2026).
4. **Arrêté modificatif** (modèle « Modification d'un règlement existant ») : arrêté modifié (nature, n°, date,
   objet) et modifications article par article (remplacer, compléter, remplacer des mots, insérer un article bis,
   abroger), « les autres dispositions demeurent inchangées ».
5. **PR de tous les départements où une DIR gère des routes** : `outils/reseau_pr.py --tous` écrit
   `donnees/reseau-pr/<dép>.json` (84 départements, 2 à 83 Ko chacun, 2,7 Mo en tout) et un index (routes par
   département) ; la page ne charge que le(s) département(s) choisi(s).
6. **« Avant de publier »** : pour un arrêté de l'État, recueil des actes administratifs de la préfecture et règles
   de l'État (signature lisible, publicité, opposabilité, délégation) ; inchangé pour une commune.

### Déviation tracée sur la carte (18/12/2026)

Demande d'un utilisateur : retrouver pour les arrêtés de l'État, sur autoroute notamment, l'outil de sélection de route
de la commune. À l'étape 4, bloc « Déviation » (`js/deviation-etat.mjs`, pur ; la page dans `js/app.mjs`) :

- **Carte ouverte d'office** (décision du 18/12/2026 ; « Tracer la déviation sur la carte » la replie) : elle se crée
  quand l'étape 4 d'un arrêté de l'État s'affiche, et se cadre sur la section placée par ses PR (étape 2) tant que la
  déviation est vide ; repliée, elle ne charge plus rien. Les routes de la **zone affichée** sont demandées au **WFS de la Géoplateforme**
  (`data.geopf.fr/wfs/ows`, BD TOPO `troncon_de_route` et `equipement_de_transport` pour les échangeurs), au plus
  5 000 tronçons par demande, propriétés réduites, à partir du zoom 10 ; plus la carte est proche, plus les petites
  routes apparaissent (importance 1-2 au zoom 10, jusqu'à 1-5 au zoom 14). Mesuré près d'Aix-en-Provence le 18/12 :
  11 × 12 km au zoom 12 = 4 378 tronçons, 326 Ko compressés, 0,55 s. Une zone déjà chargée n'est pas redemandée.
  Ni pré-extraction (un département pèserait des dizaines de Mo), ni calcul d'itinéraire, ni OSM.
- **Voies** : routes par leur n°, en forme courte **sans espace** (décision du 18/12/2026 : « A51 », « RN296 »,
  « RD9 », « M6 », « VC3 » ; la recherche accepte « RD 9 »), **échangeurs** par n° et nom de la BD TOPO
  (« échangeur n° 7 (Jas de Bouffan) » : bretelles à 250 m au plus de l'emprise de l'échangeur), bretelles sans
  échangeur, giratoires (nommés par le carrefour qui les contient), voies nommées. Elles se touchent sur la carte
  **dans l'ordre de l'itinéraire**, ou s'ajoutent par leur nom (liste des routes chargées). Les fonctions de la commune
  (`js/geo.mjs` : partie proposée entre les voisines, listes « entre … et … », plus court chemin dans la voie) servent
  telles quelles ; la section fermée tient lieu de voisine pour la première et la dernière voie.
- **Un itinéraire ou un par sens** (« dans le sens Marseille vers Aix-en-Provence » ; bouts repris de la route de
  l'arrêté ; second sens prérempli à l'envers du premier).
- **Libellé proposé** dans l'article « Déviation », dans la langue des arrêtés de l'État : « Les usagers sont déviés par
  l'itinéraire suivant : sortie par l'échangeur n° 5 (les Milles, PR 14+400), RD9 à Aix-en-Provence jusqu'au
  giratoire …, puis RN296 du PR 1+250 au PR 4+800, réinsertion par l'échangeur n° 6 (…), conformément au plan de la déviation annexé au présent
  arrêté. » **Communes traversées** (décision du 18/12/2026) après chaque route ou voie (pas après un échangeur ni un
  giratoire) : n° INSEE des tronçons de la BD TOPO, noms officiels demandés à la couche `commune` du même WFS (sans
  géométrie) ; « à Aix-en-Provence », « aux Pennes-Mirabeau », « au Tholonet », au-delà de trois « et dans 2 autres
  communes ». PR (choix confirmé le 18/12) : aux échangeurs et sur les routes nationales et autoroutes seulement. PR des
  routes nationales et autoroutes, et des échangeurs sur la route fermée, tirés du réseau à PR déjà
  chargé (`Reseau.prDuPoint`, inverse du placement ; arrondis à 10 m et 100 m). Il suit le tracé tant qu'il n'est pas
  retouché ; retouché, il reste celui de l'agent (« Reprendre le libellé proposé »). **Sans tracé, le texte libre
  d'avant** reste seul.
- **Plan de la déviation** en annexe (case cochée d'office) : après le plan de situation, pleine largeur, dans l'aperçu,
  le PDF et le `.docx` ; l'annexe s'intitule « plans de situation et de la déviation ».
- **Contrôles** (jamais bloquants) : tracé sans libellé, libellé retouché (information), deux voies successives qui ne
  se touchent pas (à plus de 60 m), second sens vide, sens non nommés, **bretelle parcourue à contresens** (décision du
  18/12/2026 : alerte, jamais refus). Le sens de circulation de la BD TOPO (`sens_de_circulation`) est lu pour les
  échangeurs et bretelles : la portion est parcourue depuis son bout le plus proche de la voie précédente (la section
  fermée pour la première) ; une bretelle à sens unique prise à l'envers lève l'alerte. Pas de verdict sur une
  portion en plusieurs morceaux, ni sur un échangeur pris en entier (« toute la voie »).
- **Projet** : champ facultatif `deviation_carte` (voies, n° de tronçons, lignes simplifiées à 5 m et bornées à 6 000
  points, PR ; par voie, `communes` et `contresens` facultatifs, absents des fichiers du matin du 18/12) ; le projet se relit sans recharger la BD TOPO. Un projet sans ce champ s'ouvre, son texte libre gardé.

Champs du projet `.json` ajoutés, tous facultatifs (un projet du 17/12 s'ouvre) : `tableau` (séquence) ;
`tableaux_intervenants`, `plan_joint`, `schemas_joints`, `procedure`, `demande`, `gamme`, `classe`, `formulaire`,
`report`, `rgc`, `rgc_non`, `departements`, `modificatif`, `deviation_carte` (exploitation). Un projet de l'État sans `departements`
s'ouvre : le plan attend que le département soit choisi.

### Lot « fond » des arrêtés d'un district (22/12/2026)

But : qu'un arrêté de district passe à l'identique sur le fond. Tout est dans les modules purs, essayé par la section 14
de `outils/essais-publication-arretes.mjs` (valeurs inventées seulement).

- **Noms** (décision de l'utilisateur) : le contrôle ne vise plus que les personnes physiques (`personnePhysique`,
  même règle partout dans l'arrêté de l'État) ; une raison sociale passe dans les considérants, les mesures, les
  intervenants ; nom et téléphone du responsable dans les champs `responsable` et `telephone` de l'intervenant (rôle
  « Exploitation » ajouté). Commune : inchangé.
- **Images jointes** (`exploitation.annexes`, 8 au plus, PNG ou JPEG réduits dans le navigateur à 1 600 px, 1,5 Mo au
  plus en `data:`) : après un article choisi ou en annexe, avec légende « Figure n » ; dans l'aperçu, le PDF et le
  `.docx` (`word/media/figure-n`). Rien n'est envoyé. Brouillon du navigateur trop petit : gardé sans les images (note).
  Crochet d'un guide : `SCHEMAS_GUIDE_PAR_MESURE` (`js/schemas-routes.mjs`), vide.
- **Signataire** : `exploitation.signature` (`fonction` libre, `formule` délégation / subdélégation / aucune, `genre`) ;
  la subdélégation ajoute son visa ; « L'adjoint(e) au chef du service ou du district ».
- **Visas** : références saisies (`exploitation.references` : département, nomination, arrêtés de réseau, délégation,
  subdélégation, organisation) au lieu de « [à compléter] » ; visas du district (`VISAS_DISTRICT`) ajoutés d'un
  bouton à leur place ; liste ordonnée et modifiable (`visas_liste`, ↑ ↓).
- **Règlement permanent** : date (et heure, `periode.heure_effet`) de prise d'effet écrite ; n° à abroger de 300
  caractères, plusieurs d'un coup (« ; ») ; formule `abrogation` (abroge et remplace, abroge, annule et remplace,
  annule) ; rubriques types (vitesses, dépassement, interdictions, TMD, gabarit).
- **PR par route** (`routes[].pr_de`, `pr_a`) dans le champ d'application et l'intitulé.
- **Fin liée à un événement** (`periode.mode = 'evenement'`, `fin_evenement`, État seulement) : exportable ; décocher
  « temporaire » garde le début comme prise d'effet et signale l'arrêté permanent (« à vérifier »).
- **Modificatif** : plusieurs arrêtés (`modificatif.autres`, 10 au plus ; `cible` par modification) ; période dans
  l'intitulé et article « Durée ».
- **Sans mesure de circulation** : cadre `autorisation` (« Arrêté temporaire autorisant … », article « Autorisation »),
  article « Signalisation » omis s'il n'a rien à dire (`signalisation_article`).
- **Mesures** : alternat, élargissement, dépassement interdit à tous, gabarit (hauteur, largeur), sortie obligatoire ;
  poids visé `poids` (PTAC, PTRA, poids réel).
- **Tableau** : colonnes définies par séquence (`colonnes`, 8 au plus ; sources mesure, PR, précision, valeur, libre →
  `cellules` de la mesure). **Jours** de la semaine (`jours`, `hors_feries`) par séquence.
- **Forme** : élision (« d'Ambreville »), plus de « de des », ni « bretelle d'accès bretelle » ; intitulés d'articles
  personnalisés (`titres`, la clé reste l'intitulé proposé).

## Image en tête de l'acte : blason, logo, bloc-marque (18/12/2026)

Demande de l'utilisateur : en tête de l'acte, le blason ou le logo de la commune quand on peut l'avoir, la Marianne pour
un arrêté de l'État ; InfraCarto les fournit (la valeur de l'acte tient à la signature d'un agent qui a délégation, pas à
l'image). L'image paraît dans l'aperçu, le PDF et le `.docx` (image incorporée, `word/media/logo.png`), sous le bandeau
« maquette » inchangé, au-dessus du nom de la commune ou du service.

- **Commune** : logo (Wikidata P154) ou armoiries (P94) de la commune désignée par son code INSEE (P374), si
  l'image de Wikimedia Commons est sous **licence libre** : domaine public, CC0, CC BY ou CC BY-SA (toute autre licence
  est écartée et comptée dans la fiche du département). **Une image par commune** : celle du domaine public (ou CC0)
  d'abord, sinon celle en CC BY ou CC BY-SA avec son crédit ; à licence égale, **le logo avant le blason**. Raison :
  sur 28 arrêtés municipaux de 2024-2026 regardés (dix régions, de 400 à 520 000 habitants), 19 portent le logo de la
  commune, 3 son blason, 6 aucune image (dont les 4 communes de moins de 2 000 habitants) ; détail dans le journal de
  l'équipe. Une commune qui ne veut pas d'image la retire d'un geste, et son choix est gardé. **Crédit** : auteur, licence et lien de la licence, fichier
  Commons, en petit en bas de l'acte (après la date de mise en ligne), dans le PDF comme dans le `.docx` : c'est là que
  l'image est réutilisée, et la mention suit l'image si l'acte est publié. L'image n'est pas modifiée (vignette PNG
  de 250 px rendue par Commons).
- **État** : bloc-marque « République française » (Marianne, texte, devise) au-dessus du nom du service, comme dans le
  bloc-marque officiel. Marianne et devise viennent du Système de design de l'État (dépôt public GouvernementFR/dsfr,
  `src/dsfr/component/logo/style/_setting.scss`) ; le texte est composé en Arial gras (la police Marianne n'est pas
  reprise). La marque de l'État n'est pas sous licence libre : elle est réservée aux services de l'État, et n'est
  proposée que dans l'acte d'un arrêté de l'État, jamais comme marque du site.
- **L'agent** peut remplacer l'image (PNG, JPEG, SVG, WebP ou GIF de 2 Mo au plus, ramenée en PNG de 800 px au plus
  par le navigateur) ou la retirer ; son choix est gardé dans son navigateur (`localStorage`, une clé par commune et
  une pour l'État), jamais envoyé. Son image ne porte pas de crédit.
- **Hôtes** : images servies par le site (`donnees/logos/`), préparées par `../../../outils/logos_communes.py` ; la
  page n'appelle ni Wikimedia ni Wikidata (voir « Réseau »). Départements préparés : voir
  `donnees/logos/communes/index.json`. Pour en ajouter un : ajouter son nom dans `NOMS` de l'outil, puis
  `python3 -I outils/logos_communes.py <dép> --cache <dossier>` (environ 3 à 5 requêtes par commune, une par seconde, une image toutes les 5 s ; en-tête
  `InfraBox/1.0 (+https://spontaneous-eclair-539cca.netlify.app)` pour la préparation seulement ; arrêt au premier 403
  ou 429, `Retry-After` noté) ;
  une commune d'un département non préparé n'a simplement pas d'image proposée.
- **État des données au 18/12/2026** : Vaucluse (84) et Bouches-du-Rhône (13) préparés : 270 communes, **269 images
  fournies** (9,5 Mo), Pertuis comprise ; seule une commune n’a aucune image sur Wikidata (13076,
  `sans_image` de la fiche). Toutes sont des **blasons** : aucune commune des deux départements n'a de logo (P154) sur
  Wikidata, et parmi les 19 communes de l'étude qui mettent leur logo sur leurs arrêtés, 2 seulement (Rennes,
  Strasbourg, logos typographiques du domaine public) en ont un sur Commons : les logos des communes sont en général
  protégés et InfraCarto ne peut pas les fournir ; l'agent dépose le sien. Licences : 112 domaine public, 157 CC BY-SA
  (crédit en bas de l’acte) ; pour la commune 13014, deux blasons libres : celui du domaine public est retenu. Seconde
  passe avec l'en-tête InfraCarto, une image toutes les 5 s : aucun refus.
- Fichiers : `js/logos.mjs` (pur : fiche, licences, choix de l'agent, octets d'image), `js/logos-page.mjs` (chargement,
  dépôt, bloc de l'étape 6) ; `acte.mjs` et `docx.mjs` reçoivent l'option `logo`.

## Lot « ergonomie » : deux parcours, calendrier, mesures en tableau, profil du service (22/12/2026)

D'après l'étude ergonomique des arrêtés d'un district (douze parcours rejoués). Tous les champs nouveaux sont
facultatifs à la lecture d'un projet : absents, l'acte est le même mot pour mot.

- **Deux parcours**, choisis à l'entrée et gardés dans le navigateur (`infrabox-publication-arretes-parcours-v1`) :
  « Mairie » (le parcours d'avant, inchangé) et « Service routier (État, département) » : arrêté de l'État d'office,
  étapes « Opération et modèle, Itinéraire, Calendrier, Mesures, Signature, visas, diffusion, Aperçu », ni commune
  pilote ni n° de règles. « Changer de parcours » rouvre le choix ; le choix recharge la page (barre du téléphone).
- **Calendrier des plages** (`js/calendrier.mjs`, étape 3 du service) : nuits, jours ou période continue, en une ou
  plusieurs fenêtres, jours de la semaine, jours fériés exclus (Pâques calculé), première ou deuxième partie de nuit
  (« Scinder »). Une nuit se saisit par ses soirs ; 21 h → 6 h passe minuit. Chaque séquence peut se rattacher à une
  plage (`sequence.plage`) : son texte est écrit une fois, en tête de ses mesures. La période de l'arrêté se calcule
  d'après les plages (`appliquerCalendrier`), sauf « Fixer la période à la main » (`periode_manuelle`). Plus d'heure
  par défaut pour un arrêté de l'État (le 8 h – 18 h prérempli passait dans l'intitulé d'un chantier de nuit).
- **Mesures en tableau** (`js/tableau-mesures.mjs`, étape 4) : une ligne par mesure (plage, route, PR début et fin,
  sens, mesure, paramètre, échangeur ou bretelle, déviation, précision) ; ajouter, dupliquer, monter, descendre,
  retirer ; « Coller depuis un tableur » (tabulations ou « ; », en-tête reconnu, ce qui ne se range pas va en
  précision avec une note). Les lignes voisines de même plage, route, sens et phase forment une séquence : à saisie
  égale, l'acte est celui du formulaire, qui reste au choix. Au téléphone, une carte repliable par ligne.
- **Une déviation par fermeture** et l'échangeur dans la phrase de la mesure (`mesure.deviation`, `mesure.echangeur`) ;
  colonnes du tableau de l'acte seulement si elles servent.
- **Sens déduit de l'ordre des PR** (`sensDesPR`, sens `pr-croissants` / `pr-decroissants`, nommés par les bouts de la
  route : « dans le sens de Ville-Nord vers Ville-Sud ») ; une plage de PR et un sens par route (`route.sens`) ; un sens
  contraire aux PR est gardé et signalé (« à vérifier »), jamais inversé en silence.
- **Profil du service** (`js/profil.mjs`, étape 5) : en-tête, image en tête, références des délégations, signataire et
  formule, visas du district, diffusion, intervenants, signalisation ; gardé dans le navigateur
  (`infrabox-publication-arretes-profil-v1`), exporté et importé en `.json` (relu par le lecteur strict des projets),
  appliqué à chaque arrêté neuf du parcours service.
- **Repartir d'un arrêté** (étape 1) : annule et remplace, prolongation (« prolonge et remplace », nouvelle fin),
  nouvelle opération (dates vidées) ; **modèles du district** génériques par type (chantier de nuit, fauchage,
  fermeture de bretelle, basculement, événement, convoi), valeurs d'exemple inventées.
- Contrôles nouveaux : plages (dates, heures, nuit qui ne passe pas minuit, jour inversé, plage introuvable, plages hors
  de la période fixée à la main), sens contraire aux PR, objet qui redit le mot du cadre ; le contrôle « abrogation
  définitive » n'est plus levé pour une annulation ou une prolongation.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `css/module.css` | Le parcours ; styles (écran, acte A4, impression). |
| `js/app.mjs` | Interface du parcours : étapes, carte, saisie, contrôles en direct, aperçu, PDF et `.docx`. |
| `js/exploitation.mjs` | Arrêté d'exploitation de l'État : autorités, modèles, mesures, séquences, visas, considérants, articles, intervenants, diffusion. Pur. |
| `js/modeles.mjs` | Natures, modèles, type, période et jours précis, visas, considérants, articles ; construction de l'acte. Pur. |
| `js/controles.mjs` | Contrôles de la saisie et de cohérence avec les actes publiés, compte tenu de la période ; recoupement. Pur. |
| `js/projet.mjs` | Projet en JSON : enregistrer, reprendre (lecture stricte), fiche d'une voie d'après les référentiels. Pur. |
| `js/acte.mjs` | Contenu de l'acte (commun au HTML et au `.docx`), mise en page HTML (texte échappé). |
| `js/docx.mjs` | Version modifiable : zip stocké, CRC32, WordprocessingML. Pur. |
| `js/exports.mjs` | Acte au format du relevé du module des arrêtés (n° de maison et parcelles retirés) ; nom de fichier. Pur. |
| `js/commune.mjs` | Commune : code INSEE vérifié, fiche, choix retenu, recherche (geo.api.gouv.fr), élisions, gestionnaire des routes départementales. Pur. |
| `js/tribunaux.mjs` | Tribunal administratif de chaque département (source et date dans le fichier). Pur ; sert aussi à l'outil AOT. |
| `js/voies-wfs.mjs` | Voies d'une commune lues dans la BD TOPO (WFS de la Géoplateforme), mêmes règles et même format que `outils/preparer_voies.py`. Pur (lecture injectée). |
| `js/noms-acte.mjs` | Noms refusés et adresses précises permises dans l'acte d'une commune ; retrait des adresses au format du relevé. Pur. |
| `js/champs-date.mjs` | Écriture sans danger dans un champ de date (une écriture pendant la frappe efface la saisie dans Chrome). |
| `js/brouillon.mjs` | Brouillon et n° proposé (stockage injecté : localStorage dans la page, faux stockage dans les essais). |
| `js/schemas-routes.mjs` | Schémas à joindre aux arrêtés du service routier : catalogue de cinq familles, propositions et variantes d'après les mesures, vitesses et dépassement lus dans l'acte, schéma qui contredit l'acte, annexe. Pur. |
| `js/schemas-communes.mjs` | Schémas à joindre aux arrêtés d'une commune : catalogue de quatre familles, propositions d'après le modèle, phrase de l'article, annexe. Pur. |
| `js/schemas-separees-voies.mjs`, `js/schemas-separees-fermetures.mjs`, `js/schemas-bidirectionnelles.mjs` | Dessins des routes : chaussées séparées (voies fermées ; bretelles, basculements, chantiers mobiles), routes à double sens. Purs. |
| `js/schemas-rue.mjs`, `js/schemas-pietons.mjs`, `js/schemas-carrefours.mjs` | Dessins des rues : chantiers et alternats, piétons et stationnement, rues barrées et giratoires. Purs. |
| `js/dessin-routes.mjs`, `js/dessin-chantier.mjs`, `js/schemas.mjs` | Boîtes à outils des dessins : routes, rues, et leurs tout premiers outils (`schemas.mjs` ne contient plus aucun schéma). Pures. |
| `js/bloc-schemas.mjs` | Bloc de choix des schémas, le même à l'étape 4 (commune) et à l'étape 5 (service routier). |
| `js/releve.mjs` | Relevé facultatif de ce qu'un schéma pose (panneaux, barrières, feux, véhicules), rempli par les fonctions qui dessinent ; le SVG ne change pas. Sert à `../materiel/`. Pur. |
| `js/lien-materiel.mjs` | Adresse de l'outil « Matériel de balisage » (`../materiel/`) sur les schémas joints et les vitesses de l'acte. Pur. |
| `js/reseau-pr.mjs` | Réseau à PR : placement d'un arrêté par PR et abscisse, PR d'un point (`prDuPoint`), plan de situation SVG. Pur. |
| `js/deviation-etat.mjs` | Déviation d'un arrêté de l'État : adresses du WFS de la Géoplateforme, index des routes et échangeurs de la BD TOPO, lignes gardées dans le projet, libellé de l'article, contrôles. Pur. |
| `js/calendrier.mjs` | Calendrier des plages (lot « ergonomie ») : nuits, jours, période continue, jours fériés, textes, période calculée, contrôles. Pur. |
| `js/tableau-mesures.mjs` | Mesures en tableau : lignes à plat, regroupement en séquences, gestes, collage depuis un tableur, contrôles du sens. Pur. |
| `js/profil.mjs` | Profil du service (export, import strict), reprise d'un arrêté, modèles du district. Pur (stockage injecté). |
| `donnees/reseau-pr/` | Réseau des DIR et ses PR par département (`<dép>.json`, index), BD TOPO simplifiée (fabriqué par `../../../outils/reseau_pr.py`). |
| `donnees/rgc/` | Listes départementales des routes à grande circulation (`<dép>.json`, index), lots data.gouv.fr (fabriqué par `../../../outils/routes_grande_circulation.py`). |
| `js/rgc.mjs`, `js/departements.mjs` | Statut « grande circulation » d'une route d'après les listes, proposition, contrôles ; codes et noms des départements. Purs. |
| `js/geo.mjs` | Tracés, voies croisées, repères A/B, plan de situation SVG. Pur. |
| `js/regles.mjs`, `js/personnes.mjs` | **Copies inchangées** du module « Arrêtés de voirie » (`infrabox-site-arretes`, commit 3c9b4a7). `personnes.mjs` contrôle aussi les données publiées : ne pas le relâcher pour l'acte, c'est le rôle de `noms-acte.mjs`. |
| (relevé des arrêtés) | Lu dans le module « Arrêtés de voirie » (`../arretes/donnees/<insee>.json`), Pertuis comprise depuis le 23/12/2026 : plus de copie ici. Les essais gardent un relevé figé du 14/12/2026 (`outils/essais-donnees/arretes-84089-2026-12-14.json`, 170 arrêtés). Après un nouveau relevé de Pertuis, relancer `outils/preparer_voies.py` pour relier ses noms de voies. |
| `donnees/voies-84089.json` | Voies sélectionnables (format `infrabox-voies/0.1`, provisoire) : 513 voies nommées, 2 670 tronçons BD TOPO. |
| `outils/preparer_voies.py` | Fabrique `voies-84089.json` sans réseau, depuis le cache BD TOPO de l'équipe (13/11/2026) et le contour de la commune. |
| `lib/leaflet-1.9.4/` | Leaflet 1.9.4, copié du module des arrêtés (identique à celui du débroussaillement). Version dans le nom du dossier : les navigateurs le gardent un an (`netlify.toml`) ; une autre version va dans un autre dossier. |
| `js/logos.mjs`, `js/logos-page.mjs` | Image en tête de l'acte : fiche des blasons et logos, licences, choix de l'agent (pur) ; chargement et dépôt dans la page. |
| `donnees/logos/` | Blasons et logos des communes (`communes/<dép>/<insee>.png`, fiche `<dép>.json`, index) et bloc-marque de l'État (`etat/bloc-marque.svg`, `.png`), fabriqués par `../../../outils/logos_communes.py`. |
| `../../../outils/essais-publication-arretes.mjs` | Les essais. |
| `../../../outils/essais-schemas-communes.mjs`, `../../../outils/essais-schemas-routes.mjs` | Les essais des schémas des communes et du service routier (aides communes : `aide-essais-schemas.mjs`). |

Les empreintes des trois copies sont vérifiées par les essais ; un essai d'information signale si le module des
arrêtés a changé depuis (`MODULE_ARRETES=<chemin>` pour le désigner).

## Réseau

La page ne lit que ses propres fichiers (`donnees/`, même origine), les tuiles WMTS de la Géoplateforme de l'IGN
(`data.geopf.fr`) et, pour la déviation d'un arrêté de l'État et seulement quand sa carte est ouverte (elle l'est d'office à l'étape 4), les routes de la
BD TOPO de la zone affichée au WFS de la même Géoplateforme (`data.geopf.fr/wfs/ows` : seule l'emprise de la carte est
envoyée, puis les n° INSEE des communes de la zone pour leurs noms ; sans cookie ni référent). Pour une autre commune que
Pertuis : son nom ou son code INSEE à `geo.api.gouv.fr/communes` (recherche, nom, contour), puis ses tronçons de route au
même WFS (emprise et code INSEE). Aucun autre appel, aucune police ni script extérieur ; les essais le vérifient dans le code. Les
blasons, logos et le bloc-marque sont des fichiers du module (`donnees/logos/`) : aucun appel à Wikimedia depuis la
page (essai « hôtes »). Le
`.docx`, le PDF et le projet `.json` sont fabriqués dans le navigateur, sans envoi ; un projet repris, comme les projets
d'arrêtés du réseau chargés à l'étape 2, est lu dans le navigateur, sans envoi.

## Toute commune (23/12/2026)

**Choisir.** Bouton « Changer de commune » (recherche par nom ou code postal) ou adresse `?commune=<insee>`. Le code est
vérifié (`estCodeCommune`) avant tout appel ; un code refusé ou inconnu laisse la commune en place, avec un message. Le
choix est retenu dans le navigateur ; sans choix, Pertuis. Le parcours « service routier » n'est pas concerné.

**Ce qui suit la commune** (`js/commune.mjs`, `js/tribunaux.mjs`) : en-tête, « Fait à », élisions (d'Arles, du Thor, aux Mées),
département, tribunal administratif, avis du gestionnaire des routes départementales, `.docx`, projet, brouillon (un par
commune ; Pertuis garde sa clé d'avant). Un projet d'une autre commune ouvre d'abord la sienne. Élision devant H : règle d'usage
(liste courte dans `deCommune`), à corriger au besoin dans le `.docx`.

**Tribunal** : table du Conseil d'État lue le 23/12/2026 ; se corrige à l'étape 5. À confirmer : Saint-Barthélemy (977) et
Saint-Martin (978), le contrôle le dit.

**Voies** : Pertuis garde son fichier ; ailleurs, la page lit la BD TOPO en arrière-plan (pages de 5 000 tronçons, deux à la
fois), avec l'avancement. En cas d'échec : message, « Réessayer », et tracé à la main toujours possible. Mesures du
23/12/2026 (Chrome sans tête, du chargement de la page aux voies prêtes ; le service varie beaucoup d'un appel à l'autre) :

| Commune | Voies | Prêt en (deux passages) | Reçu (compressé) | Mémoire de la page |
|---|---|---|---|---|
| Espagnac (19075) | 47 | 1,6 et 6,1 s | 0,07 Mo | 11 Mo |
| Évreux (27229) | 619 | 1,7 et 3,4 s | 0,3 Mo | 25 Mo |
| Grenoble (38185) | 826 | 1,6 et 4,6 s | 0,4 Mo | 30 Mo |
| Arles (13004) | 1 451 | 6,8 et 8,8 s | 1,3 Mo | 31 Mo |
| Lyon (69123) | 1 774 | 2,7 et 12,6 s | 0,9 Mo | 37 Mo |
| Toulouse (31555) | 3 615 | 8,6 et 10,1 s | 2,1 Mo | 94 Mo |
| Paris (75056) | 5 825 | 9,8 et 10,7 s | 1,9 Mo | 100 Mo |
| Marseille (13055) | 5 467 | 13,2 et 15,6 s | 3,3 Mo | 81 Mo |

Plus long blocage de la page : 0,6 s (Marseille). Au-delà de 45 000 tronçons reçus (`MAX_TRONCONS`), la page renonce et le dit.

**Arrêtés existants** : si `../arretes/donnees/index.json` cite la commune, son relevé est lu ; sinon la page dit « aucun relevé
d'arrêtés pour cette commune : la cohérence n'est pas contrôlée » (point « à vérifier », pas de blocage).

**Image en tête** : aucune par défaut hors des communes de `donnees/logos/` ; en-tête en texte, dépôt d'une image possible.

## Règles de texte de l'acte d'une commune (23/12/2026)

- **Lieu** : n° de maison, « du n° 183 au n° 187 », parcelle et PR permis. Ils restent dans l'acte et le projet ; `versReleve`
  (`js/exports.mjs`, format du relevé, seule sortie destinée à des données publiées ; elle ne quitte pas la page aujourd'hui)
  les retire.
- **Noms** : « le demandeur », « le pétitionnaire », « le bénéficiaire », « le requérant » permis. Restent refusés : civilité et nom,
  « demandeur : Prénom NOM », nom d'entreprise en texte libre.
- **Références** : n° d'arrêté, de loi, de délibération ou de décret permis dans les textes libres.
- **Signalisation** : « Signalisation posée par » (étape 4, options repliées) ; vide = rédaction du modèle.
- **Délégation de signature** (directeur général, directeur, responsable de service) : visa de l'article L. 2122-19 du CGCT, à
  faire relire (non vérifié sur Légifrance).

## Modèles ajoutés (lot « modèles », 23/12/2026)

Écrits d'après la rédaction d'arrêtés communaux publiés ; exemples et essais fictifs. Références nouvelles **à faire relire**
(non vérifiées sur Légifrance) : code de la route R. 415-6, R. 415-7, R. 415-8, R. 415-10 (giratoire), R. 415-15 ; instruction interministérielle,
livre I, troisième partie.

- **Priorité** (`priorite`) : stop, cédez-le-passage, giratoire, priorité à droite, passage étroit (B15 et C18). La voie choisie à
  l'étape 2 est celle qui s'arrête ou cède ; la voie prioritaire s'écrit à l'étape 4.
- **Voie neutralisée ou chaussée rétrécie** (`trav-neutralisee`) : largeur maintenue et dépassement interdit facultatifs.
- **Prolonger, abroger** (`prorogation`, `abrogation`) : n° et date de l'arrêté visé, comparés au relevé s'il est chargé ; un seul
  article de fond, ni signalisation, ni infractions ; voies facultatives ; le type est imposé (`typeFixe`).
- **Marché ou foire** (`marche`) : jours, heures, stationnement interdit plus tôt que la circulation si besoin.
- **Suppression d'un emplacement** (`stat-suppression`) ; **accès interdit aux piétons** (`pietons`), sur une voie ou dans un espace
  nommé sans voie.
- **Dérogation individuelle** (`derogation`) : bénéficiaire désigné par sa qualité ; un nom ou une immatriculation bloquent.
- **Autre mesure** (`mesures_plus`) : un article « Aux mêmes lieux et pendant la même période », jamais une mesure que le modèle
  porte déjà. Autre lieu ou autre période : article libre, ou second arrêté.
- **Liste d'emplacements** (`liste_emplacements`, emplacement réservé) : une ligne par emplacement (voie ; repère ; nombre), tableau
  et total en annexe, dans l'aperçu, le PDF et le `.docx`. Elle n'entre pas dans `versReleve`.
- **Autorisation d'occupation** (`js/occupation.mjs`) : pour un chantier d'une commune, la dernière étape propose le second acte à
  prendre et ouvre `../aot/` prérempli (commune, lieu, dates, nature des travaux) dans un nouvel onglet. Les paramètres suivent
  « # » : ils ne quittent pas le navigateur. Un acte déjà commencé dans l'autre outil n'est remplacé que sur un clic.

Limites : priorité d'un seul régime par arrêté ; marché d'un seul horaire pour toutes les voies ; l'arrêté visé n'est comparé qu'au
relevé des communes qui en ont un.

## Schémas de signalisation (23/12/2026)

Des **schémas de principe** à joindre à l'arrêté : à l'étape 4 pour une commune (chantier, manifestation, marché, accès interdit
aux piétons, interdiction temporaire aux poids lourds), à l'étape 5 pour un service routier. Le bloc est le même
(`js/bloc-schemas.mjs`) : ceux qui vont avec l'arrêté d'abord, marqués « proposé », les autres par famille, dessinés à
l'ouverture. Rien n'est coché d'office ; trois au plus. Dessinés par InfraCarto d'après l'instruction interministérielle (huitième
partie), sans échelle : aucune planche d'un guide n'est reprise. Un schéma d'un guide peut être **cité** (texte libre).

- **Dessins** : une famille par fichier (tableau ci-dessus). Ajouter un schéma = une entrée `{ id, titre, resume, panneaux, dessin }`
  dans une famille, avec `pied` si son pied de feuille n'est pas l'ordinaire et, dans une famille de rue, `propose` ; les essais
  vérifient le contrat de chacune.
- **Acte** : une annexe après le plan de situation et celui de la déviation, qui ne changent pas (aperçu, PDF, `.docx`) ; un schéma
  par page, 12 × 20 cm, pour se lire sur le chantier. Sans schéma joint ni cité, l'acte ne change pas d'un signe.
- **Contrôles** : une information quand des schémas sont proposés et que rien n'est joint ni cité ; « à vérifier » quand un schéma
  joint ne va pas avec l'arrêté. Jamais de blocage.
- **Essais** : `node outils/essais-schemas-communes.mjs`, `node outils/essais-schemas-routes.mjs`.

Commune (`js/schemas-communes.mjs`) : quatre familles (rue, piétons, carrefours, routes à double sens). La proposition suit le modèle et
ses réglages ; sur les routes à double sens, seuls l'accotement (chaussée rétrécie, voie hors agglomération d'après la BD TOPO) et la
déviation des poids lourds (interdiction temporaire) sont proposés. Le panneau de limitation porte la vitesse de l'arrêté et disparaît
s'il n'en fixe pas ; celui d'interdiction de dépasser n'est dessiné que si l'arrêté le prévoit (`optionsSchemas`). Une phrase termine
l'article sur la signalisation. Saisie : `schemas_joints` et `schema_guide`, absents d'un ancien projet = vides ; ils ne partent pas
dans `versReleve`.

Service routier (`js/schemas-routes.mjs`) : cinq familles (chaussées séparées, deux ; routes bidirectionnelles ; empiètements et alternats ;
route barrée, déviation et giratoires).

- **Propositions** (`propositionsRoute`), séquence par séquence, d'après le type, la valeur et la précision des mesures. Le nombre de voies
  n'est pas toujours connu : « voie de droite » seule propose le schéma à deux voies par sens et signale celui à trois voies comme
  **variante** ; « à trois voies » ou « voie médiane » dans le texte tranchent. Un acte permanent ne propose rien.
- **Vitesses et dépassement** (`optionsSchemaRoute`) : ceux de la séquence qui fait proposer le schéma, sinon de la première qui en a sur la
  même route (même sens d'abord), dans l'ordre écrit et jusqu'à la limite la plus basse, celle du chantier. B3 si le dépassement est
  interdit à tous, B3a s'il ne l'est qu'aux poids lourds. Une limite que l'arrêté réserve à une bretelle ne va que sur la bretelle
  (`droite-echangeur`). Trois limites se dessinent, la plus haute la plus loin ; toute autre limite de la séquence est écrite sous le
  dessin (`svgSchemaRoute`).
- **Limites à fixer** : « à vérifier », à l'étape 4, si un basculement n'a aucune limite de 70 km/h au plus (IISR, 8e partie, art. 126 A),
  ou si le schéma `droite-echangeur` est joint sans limite sur la bretelle d'entrée. Jamais de blocage.
- **Contradictions** (`schemaRouteInadapte`) : côté ou nombre de voies, mode d'alternat, bretelle, basculement, coupure, tonnage. Le module
  s'abstient si une mesure en texte libre parle de la chaussée.
- **Anciens actes** : les sept identifiants du 18/12/2026 sont gardés, avec les nouveaux dessins. Un acte qui porte plus de trois schémas
  (sept au plus) se rouvre sans perte ; pour en ajouter un, il faut redescendre sous trois.

## Ajouter un modèle

1. `js/modeles.mjs` : une entrée de `MODELES` (nature, libellé, `parametres`, `defauts`, `signalisation`, visas,
   considérants, articles) ; `facultatifs` : paramètres qui peuvent rester vides ; `rares` : paramètres repliés ; les autres réglages (type imposé,
   voie facultative, acte visé, sans infractions…) sont décrits au-dessus du tableau.
2. Paramètre nouveau : son libellé et ses choix dans `js/app.mjs` (`LIBELLES`, `OPTIONS`, `rendre4`), sa lecture stricte et sa
   longueur dans `js/projet.mjs` (absent d'un ancien projet = valeur par défaut), son contrôle dans `js/controles.mjs`.
3. Les essais « 21 modèles » (`outils/essais-publication-arretes.mjs`, `saisiesDuModele`) parcourent `MODELES`.

## Limites connues

- Image en tête : deux départements seulement (84, 13) ; aucun logo de commune fourni (protégés, absents de Commons) ; le
  bloc-marque de l'État est composé en Arial (pas la police Marianne) ; le `.docx` avec image n'a été relu que par
  `unzip`, `textutil` et l'aperçu de macOS (Quick Look), ni Word ni LibreOffice.

- Déviation de l'État tracée : dépend du WFS de la Géoplateforme (hors ligne ou en panne : texte libre seulement) ;
  l'en-tête `User-Agent` d'un navigateur ne se choisit pas ; zone très chargée (plus de 5 000 tronçons) chargée en
  partie, la page le dit ; voies d'un projet repris hors de la zone chargée gardées telles quelles (lignes et PR du
  projet) ; un échangeur sans n° ni nom dans la BD TOPO s'appelle « échangeur » ; le sens de circulation n'est
  vérifié que pour les échangeurs et bretelles (alerte, pas de refus ; ni giratoires, ni chaussées d'autoroute) ;
  communes citées d'après les n° INSEE des tronçons (gauche et droite : une route en limite cite les deux) ; PR à
  quelques mètres près, à vérifier.
- Arrêtés de l'État : réseau à PR des seuls départements 13 et 84 ; liste des routes à grande circulation non chargée (déclaration par route) ; cohérence contrôlée
  sur les seuls projets chargés ; voir le JOURNAL de l'équipe (`redaction-exploitation/JOURNAL.md`) pour la liste
  « à arbitrer ».
- Pertuis : voies de la BD TOPO au 13/11/2026 et du relevé. Autres communes : BD TOPO du jour (tronçons nommés seulement ; un
  chemin rural sans nom se trace à la main) ; relevé des arrêtés pour quelques communes seulement.
- Le n° proposé (`MAQ-AAAA-NNN`) est fictif ; la numérotation réelle est celle du registre de la commune.
- Liste des routes à grande circulation non chargée (avis du préfet signalé « à vérifier » sur les départementales).
- Repères A et B « approchés » quand le tracé est en plusieurs morceaux (chaussées séparées) (remarque affichée).
- Mise en page de l'acte : modèle générique de la maquette, à faire relire par le service compétent ; le PDF dépend
  de la boîte d'impression du navigateur (vérifiée avec Chrome sans fenêtre, A4, le 15/12/2026).
- Le `.docx` n'a été ouvert ni dans Word ni dans LibreOffice ; seulement relu par `unzip` et `textutil`.
- Jours précis et période continue ne se combinent pas (pas de « du 1er au 5 et le 12 ») ; une plage horaire de nuit
  (22 h à 6 h) n'est pas prévue.
- R1, R7, R8 et R13 du module des arrêtés ne concernent pas un projet (pas de date de fin dépassée, pas encore de
  panneau à relever) : non affichés.
- Recoupement : au jour près ; les heures, les jours de la semaine et les plages horaires des deux arrêtés ne sont pas
  comparés (deux arrêtés de nuit et de jour le même jour recoupent quand même). Les portions (« entre … et … ») et
  les emplacements d'un arrêté relevé ne sont connus que par leur voie : le recoupement le signale (« portions à
  comparer », « emplacements peut-être distincts »). Le seuil de 30 m est un choix de la maquette, à régler à l'usage.
  Les voies croisées ne recoupent pas une voie choisie (sauf par l'emplacement placé à moins de 30 m).
- Projet `.json` : un seul format (version 1) ; un projet enregistré avant un changement des voies de la BD TOPO
  (tronçon disparu) serait refusé, avec la raison ; Firefox et Safari non essayés pour le choix du fichier.
