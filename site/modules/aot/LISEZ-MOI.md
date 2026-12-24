# Maquette « Occupation du domaine public » (AOT)

**Assistant de rédaction** des autorisations d'occupation temporaire du domaine public (arrêté ou convention) et des
conventions d'occupation du domaine privé, sur le modèle de « Rédiger un arrêté de voirie » (`../publication-arretes/`).
Produits : aperçu de l'acte, **PDF** (impression du navigateur), **version modifiable** (`.docx`, fabriquée dans le
navigateur) et **texte à copier** ; **registre local** des actes rédigés avec leurs échéances. **Maquette de
démonstration, aucune valeur juridique** (bandeau sur la page, filigrane et avertissement sur l'acte).

Base de rédaction : `vision/donnees/equipe/aot/corpus/` du dépôt de l'équipe (STRUCTURE-TYPE, CATEGORIES,
CADRE-JURIDIQUE-AOT, DOMAINE-PRIVE, BESOINS-COMMUNES, 18/12/2026). Les articles marqués « à vérifier » dans cette base
le restent : les visas concernés et les motifs de gratuité non relus sont signalés « à vérifier » par les contrôles.

## L'essayer

```
python3 -m http.server 8795 --bind 127.0.0.1 --directory site
```
puis `http://127.0.0.1:8795/modules/aot/` (servir `site/` entier : la page charge des fichiers de
`../publication-arretes/` et `../../commun/`). Essais, depuis la racine : `node outils/essais-aot.mjs`.

## Le parcours (5 étapes)

1. **Emplacement** : « L'emplacement est-il cadastré ? ». Non cadastré → **Domaine public supposé** (AOT) ; parcelle
   cadastrée d'une personne publique → **Domaine privé supposé** (convention précaire ou bail rural). Correction possible
   avec une alerte (une parcelle peut être affectée à un service public : école, mairie, jardin public ; une route ou
   une autoroute peut être cadastrée ; un chemin rural non cadastré est du domaine privé) et une case « j'ai vérifié
   l'affectation ». Parcelle : INSEE, section, numéro → **API Carto de l'IGN** (`apicarto.ign.fr/api/cadastre/parcelle`),
   lecture seule de la commune, de la contenance et de l'IDU. Non cadastré : emplacement décrit, recherche facultative
   par le **géocodage de l'IGN** (`data.geopf.fr/geocodage`), puis « ce point est-il cadastré ? » (indication seulement).
2. **Autorité et forme** : commune (maire), intercommunalité (président), département, État (préfet, service
   instructeur ; **redevance fixée par la DRFIP, jamais calculée**). Signataire par sa fonction seulement, délégation
   visée. Forme arrêté ou convention, proposée par la catégorie ; 15 catégories de `CATEGORIES.md` (terrasses, étalage,
   chantier sans ou avec emprise, kiosque, food-truck, antenne, manifestation, jardin partagé, ponton, voirie
   départementale, DPM, chantier sur route nationale, **occupation durable d'une route nationale** — voir plus bas —,
   DPF). Premier acte, renouvellement ou modificatif ; visas ajoutés à la main (cochés, ordonnés, retirés) ; clôture
   par article « Exécution » ou par liste d'ampliation ; « ARRÊTE » ou « DÉCIDE ». Domaine privé : convention précaire ou bail rural
   (le bail civil n'est pas proposé : aucun exemple relevé).
3. **Bénéficiaire et durée** : type (personne morale, association, personne publique, personne physique — jamais
   déduit), dénomination, SIRET ou SIREN (clé de Luhn), représentant par sa fonction (son nom en option) ; responsable
   et interlocuteur facultatifs (nom, téléphone), écrits dans l'acte ; demande visée ou non ; emprise ; dates ; créneaux ; renouvellement (aucun,
   reconduction expresse plafonnée, tacite) ; précarité ; droits réels en option avancée ; motif de la précarité au
   domaine privé ; prescriptions techniques libres (un paragraphe par ligne, clauses types) ; délais de demande et de
   préavis modifiables ; justification d'une durée de plus de cinq ans. **Le bénéficiaire reste dans le navigateur** :
   il n'est envoyé nulle part ; il n'entre pas dans la ligne du registre (seulement dans l'acte complet gardé à part).
4. **Redevance et concurrence** : renvoi à la délibération tarifaire, montant (avec sa délibération), renvoi à la
   l'avis de la DRFIP (État : montant fixe, fixe et variable, ou « communiqué ultérieurement » ; révision, paiement,
   intérêts de retard), forfait des ouvrages électriques, ou gratuité avec un motif parmi les cas légaux (communes seulement pour L. 2125-1-2 et
   L. 2125-1-1 ; « à vérifier » quand la base le dit). Exploitation économique : sélection préalable ou publicité
   simple (avis visé : date et support), ou dispense (motif de L. 2122-1-2 / L. 2122-1-3 et considérations de droit et
   de fait, reprises en considérant et signalées « à rendre public »).
5. **Signature, aperçu et téléchargement** : n° (`AOT-<année>-<rang>`, fictif), lieu, date, tribunal administratif
   (ou tribunal judiciaire / paritaire des baux ruraux au domaine privé). Le tribunal administratif est
   prérempli d'après la commune du lieu (table `../publication-arretes/js/tribunaux.mjs`, source et date dans le fichier)
   et se corrige. Boutons actifs sans bloquant et avec les
   « à vérifier » cochés comme lus.

## Les contrôles

Bloquants de fond (défauts réels du corpus) : **tacite reconduction** sur le domaine public ; **gratuité sans motif**
(ou motif non ouvert à l'autorité, ou sans la délibération qu'il exige) ; **exploitation économique** sans publicité
visée ni motif de dispense motivé (urgence : un an au plus) ; **voies de recours** (tribunal nommé, article présent) ;
**durée** (début et fin, dans l'ordre) ; **caractère précaire et révocable** de l'AOT ordinaire (levé si droits
réels, alors « à vérifier »). Plus les bloquants de saisie (emplacement, domanialité, catégorie, objet, bénéficiaire,
redevance, n°), le motif de la précarité au domaine privé, et un montant de redevance pour l'État (renvoi à la DRFIP
sans montant : bloquant, sauf si « montant communiqué ultérieurement » est choisi expressément), le format et la clé
d'un SIRET ou SIREN, la fonction d'un signataire « autre », l'acte précédent et les articles changés d'un modificatif.
À vérifier : domanialité corrigée ou affectation non vérifiée, délégation non visée, forme inhabituelle pour la
catégorie, début ou fin antérieurs à la date de signature (à défaut, à aujourd'hui), durée de plus de cinq ans
(sauf l'usage du district : jusqu'à la fin de la sixième année ; information si elle est justifiée), visas à
compléter (« … »), délibération tarifaire non visée, motifs de gratuité non relus, gratuité d'une
activité économique, visas « à vérifier », noms de personne hors des champs prévus pour un nom (le mot « bénéficiaire »
seul n'en est pas un) (motif de
`publication-arretes/js/personnes.mjs`), **chevauchement** avec un acte du registre (même parcelle ou même libellé,
période commune). Informations : arrêté de circulation lié (chantiers), texte de 2017 des articles L. 2122-1-1 et s.,
mention de la mise en concurrence retirée (occupations durables de la route nationale).

## Le registre local

`localStorage` (`infrabox-aot-registre-v1`), 500 actes au plus : n°, objet, catégorie, forme, domanialité, axe,
commune, emplacement, IDU, début, fin, acte précédent — **ni bénéficiaire, ni SIRET** dans la ligne — et les champs de
suivi saisis à la main (n° d'ordre, pétitionnaire, contact, signature, nouvelle AOT, envoi et retour DRFIP, envoi pour
signature, relances, publication au RAA, statut). L'acte complet (bénéficiaire compris) est gardé à part
(`infrabox-aot-actes-v1`) pour « Renouveler » et « Modifier » ; le retrait et le vidage l'effacent aussi. États : en
cours, à venir, **échéance proche** selon des seuils réglables (`infrabox-aot-reglages-v1` ; par défaut 6 et 3 mois
pour l'État, 60 jours pour les collectivités ; bandeau en haut de page), échu, renouvelé, modifié, archivé. Export et
import au format du tableau de suivi d'un service (`;`, UTF-8 avec BOM ; colonnes « N° d'ordre », « Axe », « N° AOT »,
« Objet », « Commune », « Pétitionnaire », « Début », « Expiration », « Date de signature et nouvelle AOT »,
« Ancienne AOT », « Publication au RAA », « Contact », puis le suivi DRFIP, les relances, le statut ; à l'import,
dates jj/mm/aaaa ou aaaa-mm-jj, lignes illisibles signalées, une cellule vide n'efface rien). **Rien n'est envoyé à un
serveur** : la page le dit au-dessus du registre. La saisie en cours est
aussi gardée en brouillon (`infrabox-aot-brouillon-v1`), dans ce navigateur seulement ; « Nouvel acte » l'efface.

## Occupation durable d'une route nationale, renouvellement, modificatif (22/12/2026)

Gabarit tiré d'un relevé anonymisé de 159 arrêtés d'un district routier de l'État (réseaux, canalisations, accès de
station-service, antennes, passerelles, accès riverains) : visas types d'une DIR (modifiables, dont l'arrêté type du
15 janvier 1980 et les délégations), fonction du signataire en texte libre « par délégation » ou « par
subdélégation », clôture par liste d'ampliation (sans « Sur proposition de… ») ; deux modèles : **21 articles** (mise
à disposition, libre accès, assurances, données personnelles, sort des installations, nullité, tolérances…) ou
**14 articles** (modèle SPEP) ; retrait d'intérêt général **sans indemnité**, avec préavis ; cinq ans renouvelables
sur demande (trois mois avant), préavis de renonciation de six mois. La **mention de la mise en concurrence est
retirée par défaut** pour ces occupations ; une case la remet (publicité ou dispense et son motif). Communes et
autres catégories : inchangé.
**Renouveler** et **Modifier** (sur une ligne du registre ou sur l'acte en cours) reprennent toutes les données,
visent l'acte précédent et font suivre les dates (renouvellement) ; le modificatif rédige « L'article n de l'arrêté
… est remplacé par… » en comparant avec l'acte d'origine (ou à la main pour un acte importé sans son texte).
**Projet `.json`** : « Enregistrer le projet » et « Ouvrir un projet » (fichier local, contient le bénéficiaire).

## Points d'entrée (lot 2 : carte « Je valorise mon domaine public »)

- Adresse : `modules/aot/?insee=84089&section=AB&numero=0100&domanialite=prive&gestionnaire=commune`, ou
  `#cadastre=non&lat=…&lon=…&lieu=…&domanialite=public&gestionnaire=commune` (le fragment l'emporte). Paramètres :
  `insee`, `section`, `numero`, `cadastre`, `lat`, `lon`, `lieu`, `commune`, `insee_lieu`, `categorie`, `objet`, `debut`, `fin`,
  `origine` (`arrete` : lien de « Rédiger un arrêté de voirie »), `domanialite` (`public` | `prive`), `gestionnaire`
  (`commune` | `epci` | `departement` | `etat`). Une référence lance la lecture d'API Carto ; une domanialité qui
  contredit la présomption est retenue avec l'alerte de correction ; une valeur invalide est ignorée et nommée.
- Fonction : `initialiser(params)` exportée par `js/app.mjs` (même objet), pour une carte chargée dans la même page.
- Pur et essayé : `preremplir(saisie, params)` et `parametresDeLAdresse(search, hash)` dans `js/entree.mjs`.

## Carte « Je valorise mon domaine public » (lot 2, `carte.html`)

Vue des réserves foncières publiques d'une commune, choisie par son nom (géocodage de l'IGN) ou son code INSEE ;
adresse directe `carte.html#insee=84089`. Tout se charge et se calcule **dans le navigateur**, sans serveur de calcul,
dans un fil de travail (`js/carte-worker.mjs`, repli dans la page ; `#…&fil=principal` force la page, pour les mesures).

- **Domaine public supposé** (acte : AOT) : ce qui n'est pas cadastré. Tronçons de route de la BD TOPO dont l'axe,
  lu tous les 4 m, passe hors des parcelles du plan cadastral (ou à moins de 2 m du bord d'une parcelle non publique),
  pour la moitié au moins de sa part hors parcelles publiques ; surface = longueur hors cadastre × largeur de chaussée
  (trottoirs et accotements non comptés). Places (« Espace public ») et parkings, cours d'eau (écoulement naturel,
  canal) : part hors cadastre × aire. Gestionnaire probable : État (autoroute, nationale), département
  (départementale, gestionnaire de la BD TOPO), commune (voie revêtue). Chemins, pistes et cours d'eau : « à vérifier ».
  Tronçons `prive` ou fictifs et bacs : écartés.
- **Domaine privé supposé** (acte : convention d'occupation précaire ou bail) : parcelles des personnes publiques
  (`site/donnees/parcelles-publiques/<dep>/<insee>.json`, **toute la France**, un fichier par commune chargé à la
  demande ; fichiers hors Git, voir `outils/parcelles_publiques/LISEZ-MOI.md`). Le tri des personnes publiques (code de
  la forme juridique et dénomination, jamais le seul code « groupe ») est fait à la production : aucun nom de personne
  ni de société n'est dans ces fichiers. Sans fichier pour la commune, la carte ne montre que le domaine public supposé.
  Une **section de commune** (bien d'un hameau) a son propre groupe ; son gestionnaire est la commune.
- **Exception routière** (décision de l'utilisateur, seuil mesuré le 18/12/2026 sur Rousset et Pertuis, journal
  `vision/donnees/equipe/aot/carte/JOURNAL.md`) : une parcelle publique passe en « domaine public supposé » si
  (1) la chaussée de la BD TOPO (axe ± demi-largeur) en couvre **≥ 25 %**, ou ≥ 1 500 m² et ≥ 10 % ; ou si
  (2) elle appartient au gestionnaire de la route (État ↔ autoroute ou nationale ; département ↔ départementale) et
  tient **à 80 % dans un couloir de 40 m (État) ou 25 m (département)** de part et d'autre de l'axe (talus, bassins,
  délaissés). Rousset : 117 parcelles de l'État sur 189 (bande de l'A8) ; la règle (1) seule n'en prenait que 44.
  Si la parcelle porte elle-même la chaussée de cette route (≥ 60 m²), la moitié dans le couloir suffit (seuil posé le
  24/12/2026 d'après l'A47 à Givors et la rocade de Pertuis, non confronté à une vérité de terrain).
  Jamais par couloir pour une commune (toute parcelle urbaine est à 25 m d'une rue). Une route qui longe la commune sans
  y entrer compte aussi (son emprise déborde sur les parcelles) ; elle n'est pas montrée.
- **Alertes** (sans effet sur le libellé) : zone d'activité de la BD TOPO de service public (enseignement, santé, sport,
  culture, administration, culte, eau, transport, déchèterie), terrain de sport, cimetière, parking sur ≥ 50 m² ou
  25 % de la parcelle ; voirie possible (chaussée sur ≥ 60 m² sans atteindre le seuil) ; SIREN d'une commune d'un autre
  département.
- **Fiche** au toucher : nature, propriétaire public, surfaces, gestionnaire probable, motif de l'exception, alertes,
  indices, et **« Rédiger l'acte »** : `index.html?insee=…&section=…&numero=…&domanialite=…&gestionnaire=…` (parcelle ;
  l'exception passe `domanialite=public`, que l'assistant retient avec son alerte de correction) ou
  `index.html#cadastre=non&lat=…&lon=…&lieu=…&domanialite=public&gestionnaire=…` (surface non cadastrée, point touché).
- **Synthèse** : hectares par catégorie, parcelles et hectares par propriétaire public.
- **Fonds** : Plan IGN, photographies aériennes, limites cadastrales (WMTS de la Géoplateforme) ; Leaflet du site
  (copie de `../debroussaillement/lib/`). « Me localiser » : géolocalisation du navigateur.

Requêtes (WFS de `data.geopf.fr`, propriétés choisies, pages de 5 000 triées) : contour `BDTOPO_V3:commune` par
`code_insee` ; cadastre `CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle` par `code_insee` (Pertuis : 19 019 parcelles) ;
BD TOPO (tronçons de route, surfaces d'eau, zones d'activité, parkings, terrains de sport, cimetières) par `BBOX` de la
commune (le filtre par code INSEE des tronçons n'est pas indexé : 20 s). L'API Carto n'a pas de requête par liste de
parcelles : le même Parcellaire Express est lu par le WFS.

Mesures (18/12/2026, Chrome sans tête, réseau réel, serveur local compressé) : Pertuis au bureau 2,7 à 3 s (réseau
1,6 s, calcul 0,5 s), 3,0 Mo de données transférées (18 Mo de JSON), tas de la page 38 Mo (80 Mo si le calcul tourne
dans la page) ; au format téléphone avec processeur ralenti ×4 et calcul dans la page : 3,8 s (calcul 1,7 s), tas
80 Mo. Rousset : 1,3 à 2 s, 1,0 Mo transféré. Sur une 4G lente (1,6 Mbit/s), compter 15 s de transfert pour Pertuis.

## Fichiers

`index.html` ; `css/module.css` (ajouts seulement) ; `js/modeles.mjs` (listes, saisie, domanialité), `js/acte.mjs`
(texte de l'acte, aperçu, texte à copier), `js/controles.mjs`, `js/docx.mjs`, `js/cadastre.mjs` (seul fichier de l'assistant qui
appelle le réseau), `js/registre.mjs`, `js/entree.mjs`, `js/app.mjs` (la page), `js/mobile.mjs` (téléphone).
Carte (lot 2) : `carte.html`, `css/carte.css`, `js/carte-geometrie.mjs` (géométrie plane), `js/carte-regles.mjs`
(personnes publiques, domanialité, exception routière, adresse de l'assistant), `js/carte-calcul.mjs` (lot d'une commune
→ objets et synthèse), `js/carte-donnees.mjs` (seul fichier de la carte qui appelle le réseau), `js/carte-lot.mjs`
(enchaînement), `js/carte-worker.mjs`, `js/carte-app.mjs` (la page), `js/carte-mobile.mjs` (téléphone). Essais :
`node outils/essais-aot-carte.mjs`. Réutilisé sans modification : Leaflet du module débroussaillement.

**Briques réutilisées par import, sans les modifier** (module `publication-arretes`) : la feuille de style
`css/module.css` (chargée avant la nôtre) ; `js/docx.mjs` (`zipStocke`, `xmlEsc`, `STYLES_XML` ; l'import charge aussi
`acte.mjs` et ses dépendances, ~2 000 lignes : coût accepté plutôt qu'une copie ; un essai vérifie que ces exports
existent, pour qu'un renommage sur une autre branche se voie) ; `js/personnes.mjs` (`contientPersonne`) ;
`js/impression.mjs` (`nettoyerAuRetour`) ; `js/departements.mjs` (`nomDepartement`) ; `js/mobile-calcul.mjs`.
**Copiée** (non exportée par son module) : la façon de lire un service du module débroussaillement (`js/sources.js` :
délai, nouvelles tentatives sur réseau/429/5xx, message qui nomme le service), réécrite dans `js/cadastre.mjs`.

## Hôtes et données

Appels : `apicarto.ign.fr` et `data.geopf.fr` seulement, sur un geste de l'utilisateur ou un préremplissage par
l'adresse ; n'y partent que la référence cadastrale, les coordonnées ou le texte du lieu cherché. La carte n'appelle
que `data.geopf.fr` (WFS, géocodage, tuiles) : code INSEE, emprise de la commune et nom de commune cherché. Aucun autre
appel, aucun stockage serveur, aucune donnée personnelle envoyée.

## Limites

Pas de calcul de redevance, pas d'avis de publicité ni de texte de motivation à publier générés
à part, pas de projet `.json` rechargeable, pas de plan annexé (mention « à joindre »). Proposition « Préfecture de … »
et « Département de … » : l'article (du, des, de la) est à corriger à la main. Word et LibreOffice non essayés ; le
`.docx` est vérifié par `unzip -t` et `textutil` (macOS) dans les essais.

Carte : propriétaires publics au 1er janvier du millésime (2026) ; HLM, associations foncières et syndicales, sociétés à
capitaux publics et cultes non montrés ; outre-mer, une nationale confiée à la région est dite « État » ; voies communales déduites (la BD TOPO ne donne ni leur
classement ni leur gestionnaire) ; voie privée non cadastrée ou chemin d'exploitation hors cadastre montrés comme
voie communale ou chemin ; cours d'eau sans surface dans la BD TOPO (ruisseaux) non montrés ; surfaces des routes
limitées à la chaussée (le prototype raster du vide cadastral compte aussi trottoirs et accotements) ; la domanialité
des cours d'eau n'est pas connue. Le seuil de l'exception n'a pas été confronté à une vérité de terrain.
