# Site InfraCarto : règles de coordination pour l'« Inventaire de ma commune »

**À lire par Alix et par toute IA qui modifie le site.** Version publique du 07/12/2026, mise à jour le soir même (référencement d’objets) puis le 17/12/2026 (responsabilités) (le dépôt est public : les
décisions internes sont dans une version complète, partagée en privé entre Alix et Matthieu). Ce document dit qui modifie quoi, ce qui
est déjà décidé, et comment éviter qu'une mise à jour de l'un écrase le travail de l'autre. Toute IA qui travaille sur
le site doit le lire avant de toucher au code et le respecter.

---

## 1. Le problème à éviter

Le site est aujourd'hui **un seul fichier `index.html`** (≈ 4 500 lignes : page, styles par CDN, tout le JavaScript),
déposé sur Netlify par glisser-déposer (Netlify Drop), sans dépôt git.

Avec cette méthode, **le dernier qui dépose gagne** : si l'un dépose sa version du fichier, tout ce que l'autre a ajouté
depuis sa dernière copie disparaît, sans avertissement. C'est le risque n° 1.

## 2. Les règles (à appliquer des deux côtés)

1. **Une seule source de vérité : le dépôt GitHub `InfraBox-fr/infrabox-site`** (créé le 07/12/2026), relié à
   Netlify. Netlify publie la branche `main`, plus personne ne dépose de fichier à la main. On travaille sur une
   branche et on passe par une pull request (voir `docs/PROCEDURE.md`).
2. **Chacun ses zones.** Le site est partagé en zones (§ 4). Depuis le 17/12/2026, Matthieu décide de toutes les
   évolutions conceptuelles du site, toutes zones comprises ; Alix intervient surtout pour corriger des bugs (§ 3).
   Une correction de bug dans une zone de l'autre passe par une demande de fusion dans git, qu'il relit.
3. **Zones balisées dans le code.** Tout ce qui appartient à l'inventaire est entouré de balises :
   `<!-- INVENTAIRE:DEBUT nom-de-la-zone -->` … `<!-- INVENTAIRE:FIN nom-de-la-zone -->` (et `// INVENTAIRE:DEBUT` /
   `// INVENTAIRE:FIN` dans le JavaScript). **Une IA ne supprime, ne déplace ni ne réécrit jamais ce qui est entre ces
   balises**, même pour « nettoyer » ou « simplifier » le fichier. Si une réorganisation l'oblige à déplacer une zone,
   elle la déplace entière, balises comprises, et le signale.
4. **Noms réservés.** Côté inventaire, tout est préfixé, pour ne jamais entrer en collision :
   - identifiants HTML `inv-…` ;
   - fonctions JavaScript `…Inventaire…` (`openInventaireDrawer`, `goToInventaire`…) ;
   - clés de stockage du navigateur `infrabox_inventaire_…` ;
   - fonctions serveur Netlify `netlify/functions/inventaire-*.mts` et `netlify/lib/inventaire.mts` ;
   - réglages Netlify `INFRABOX_…` (liste au § 5).
   Les autres parties du site n'utilisent pas ces préfixes.
5. **Les parties communes** (en-tête, menu, pied de page, mentions légales en dehors du § 7, l'accroche de l'accueil,
   `netlify.toml`) évoluent sur décision de Matthieu (depuis le 17/12/2026). Une modification d'une partie commune est
   toujours signalée dans le message de commit ou de dépôt, pour qu'Alix la voie.
6. **Les décisions du § 3 ne se défont pas en silence.** Si l'un veut en changer une, il en parle d'abord à l'autre.
   Une IA qui voit une contradiction entre ce document et une demande s'arrête et pose la question.
7. **Petites modifications, souvent.** Un commit par changement, avec un message clair (« inventaire : … » ou
   « site : … »).

## 3. Décisions déjà prises (06/12/2026)

**Partage du travail.** Alix et Matthieu sont convenus que Matthieu peut modifier tout ce qui touche à l'inventaire
patrimonial. Le reste du site est le domaine d'Alix : pour ces parties, les propositions côté inventaire sont des
suggestions, soumises à Alix.

**Depuis le 17/12/2026 : Matthieu est responsable de toutes les évolutions conceptuelles du site.** Cela vaut pour
toutes les zones et les parties communes, `netlify.toml` compris. Alix intervient essentiellement pour corriger des bugs.
Le partage du 06/12 ci-dessus ne s'applique plus qu'à ces corrections. Les balises et les noms réservés (§ 2, règles 3
et 4) restent en vigueur.

**Depuis le 07/12/2026 : le référencement d'objets relève de l'inventaire.** Chercher un objet dans les données publiques
gratuites et le faire détecter par IA sur les photos de rue forment une seule expérience. Tout le référencement d'objets
du pilier 1 (les thèmes d'objets : éclairage, arbres, bancs et corbeilles, ponts, panneaux et feux, bouches d'incendie,
avaloirs, passages piétons et ralentisseurs, défibrillateurs, et la façon de les chercher) passe donc dans la zone
de l'inventaire. Les risques et l'urbanisme ne sont pas des objets mais des documents : ils relèvent de la bibliothèque
(pilier 2, hors inventaire), qui pourra les reclasser en « documents par commune ». L'en-tête, le menu, le pied de
page et les piliers 2 à 4 restent hors de la zone de l'inventaire.

**Le produit.**
- Nom : **« Inventaire de ma commune »**. Bouton : **« Télécharger l'inventaire »**. On écrit « fichier pour Google
  Earth », jamais « KMZ » dans un titre.
- C'est l'inventaire de la voirie relevé par InfraCarto sur les photos de rue (Panoramax) et les images de l'IGN :
  panneaux de police, candélabres, passages piétons, arbres au bord des voies. On n'annonce un objet que lorsqu'il
  est publié.
- **Pas d'onglet ni de pilier nouveau** : depuis le 07/12, le parcours « Les objets de ma commune » en tête du pilier 1
  « Les données de ma commune », puis les cartes des types d'objets, qui ouvrent le même tiroir. Le site doit rester
  simple et immédiatement compréhensible par un agent lambda.
- **Un seul parcours** (décision du 07/12, qui assouplit la « séparation stricte » du 06/12) : la commune, puis ce qui
  existe déjà dans les données publiques (comptes, carte, fichier des données publiques, avec leur attribution), puis
  « aller plus loin » : la détection par IA sur les photos de rue, la couverture de la commune par ces photos,
  l'inscription, et le fichier ou la demande.
- **La licence ne change pas** : le fichier de l'inventaire InfraCarto ne contient rien d'OpenStreetMap (ni de Google, ni
  de Mapillary). Les comptes publics sont seulement affichés, avec leur attribution ; les deux téléchargements restent
  distincts. Les sources de l'inventaire sont celles citées dans les mentions légales, et seulement celles-là.
- **On ne propose la détection que pour les objets que le moteur sait déjà détecter** (panneaux de police,
  candélabres, passages piétons, arbres au bord des voies). Pour tout autre objet, l'étape des données publiques reste
  entière, et la détection est grisée (« pas encore disponible »), sans bouton ni promesse de date.

**Bêta-test en deux temps (décision du 23/12/2026).**
- **Temps 1, la bêta ouverte** : tant que le serveur n'est pas réglé (et sur une copie sans fonctions), tout est ouvert,
  sans inscription ; aucune adresse électronique n'est demandée nulle part ; aucun texte ne promet un délai, un mail ou un
  compte. Seul l'inventaire de Pertuis est donné.
- **Temps 2, l'inscription réelle** : dès que le serveur est réglé (§ 5), les règles ci-dessous s'appliquent.
- Serveur réglé mais en panne : un message d'erreur, jamais la bêta ouverte.
- L'inscription simulée ne se montre qu'avec `?demo=inscription` dans l'adresse, et jamais quand le serveur est réglé.
- Les textes qui changent portent `data-inv-mode` (`ouverte`, `reel`, `demonstration`, un ou plusieurs) ; le HTML est écrit
  pour la bêta ouverte, les autres variantes portent `hidden`. Tout texte nouveau sur l'inscription suit cette règle.
- Pendant le bêta-test, le site n'entre pas dans les moteurs de recherche (`X-Robots-Tag` dans `netlify.toml` et
  `netlify/functions/fichiers-publics.mts`) : à retirer à l'ouverture publique.

**L'inscription (« version B »).**
- **Seul l'inventaire exige une inscription.** Le reste du site reste libre et sans compte. Les phrases « sans compte »
  sont complétées (« … une simple inscription pour l'inventaire de ma commune »), pas supprimées.
- Inscription unique, sans mot de passe : adresse de travail, puis lien de confirmation par mail ; l'agent reste
  reconnu **6 mois** sur son poste.
- Adresse acceptée : domaine propre de la collectivité listé dans l'Annuaire de l'administration
  (service-public.gouv.fr), **sinon** l'adresse exacte inscrite dans cet Annuaire. Jamais une messagerie grand public
  seule.
- **Tout service public** (mairie, intercommunalité, département, DIR, syndicat…) peut obtenir l'inventaire de
  **n'importe quelle commune**.
- On garde l'inscription et l'historique de ce qui a été obtenu, en échange du service. Les inscrits sont signalés aux
  fondateurs, qui peuvent retirer un accès. Données effacées après **2 ans sans activité**, avec un avertissement avant.
  Refuser les mails commerciaux ne retire jamais l'accès (règle du RGPD).
- Commune pas encore traitée : file d'attente, **« sous 15 jours »**, mail quand c'est prêt. Chaque commune est relue
  par un humain avant publication.

## 4. Les zones du site

| Zone | Où (copie de proposition) | Propriétaire |
|---|---|---|
| Phrase d'introduction du pilier 1 | `#pilier-donnees` (`referencement-objets-intro`) | Inventaire (depuis le 07/12) |
| Parcours « Les objets de ma commune » (commune, données publiques, détection par IA, inscription, fichier ou demande) ; remplace la carte `carte-pilier-1` | `#inv-parcours` (`referencement-objets-parcours`), rempli par `script-inventaire` | Inventaire |
| Cartes des types d'objets du pilier 1 | `#inv-grille-objets` (`referencement-objets-cartes`) | Inventaire (depuis le 07/12) |
| Moteur des données publiques (OpenStreetMap, Géo'DAE ; tiroir, carte, fichiers GeoJSON / CSV) | grand bloc JavaScript (`referencement-objets-moteur`) | Inventaire (depuis le 07/12) ; les fonctions « risques » et « urbanisme » qu'il contient suivront leur reclassement |
| Cartes « Risques » et « Urbanisme » (« Documents de ma commune ») | `#inv-grille-documents`, sous les objets | **Site** (hors inventaire) : à reclasser dans la bibliothèque, documents par commune |
| Inscription, téléchargement, « Ce que j'ai obtenu » | bloc JavaScript (`script-inventaire`) | Inventaire |
| Accueil, sous le bandeau : « Mon accès », « Ce que j'ai obtenu », « Me déconnecter » (l'état de l'inventaire est une ligne de l'encart, plus un paragraphe) | injecté dans `#my-commune` par ce bloc (`encart-ma-commune`) | Inventaire |
| Entrée dans la recherche (la tuile d'accès rapide a disparu avec les accès rapides) | injectée par ce bloc (`tuile-et-recherche`) | Inventaire |
| Mentions légales § 7 « Inventaire de ma commune : sources et données personnelles » | l. 546-557 (`mentions-legales-7`) | Inventaire |
| Crédit des sources de l'inventaire dans le pied de page | l. 573-575 (`credit-pied-de-page`) | Inventaire |
| Phrases « sans compte » complétées (accueil : `#accueil .acc-pied` ; mentions l. 487, 535, 537 ; chacune précédée de `<!-- COMMUN : complété pour l'inventaire, à valider par Alix -->`) | parties communes | **Commun** (déjà complétées, à valider par Alix) |
| `netlify.toml` (publication et fonctions) | racine (en-tête « FICHIER COMMUN ») | **Commun** |
| Fonctions serveur `netlify/functions/inventaire-*.mts`, `netlify/lib/inventaire.mts` | dossier `netlify/` | Inventaire |
| Accueil : le champ, le bandeau de la collectivité, les trois groupes | section `#accueil` de `index.html` ; `site/accueil/` (`accueil-calcul.mjs` : la seule liste des entrées ; `accueil.mjs` ; `accueil.css` ; `donnees/`, fabriqué par `outils/accueil/construire_donnees.mjs`) ; essais `outils/essais-accueil.mjs`. Il lit `INV_CATALOGUE`, `invModeAffiche()`, `invCommuneOuverte()`, `invSelectionnerCommune()`, `invOuvrirObjet()`, `openInventaireDrawer()`, et écoute `infracarto:vue` (routeur) et `infracarto:mode` (`invAppliquerMode()`) : les prévenir s'ils changent | Site (hors inventaire) |
| La charte graphique : couleurs, bandeau et « Gratuit », boutons, choix, étapes, cadres, icônes et tuiles | `site/commun/charte.css` et `site/commun/charte.js`, chargés par toutes les pages ; un module n'ajoute que ce qui lui est propre dans sa feuille ; contrôlée par `outils/essais-charte*.mjs` | **Commun** |
| Formulaire « Une idée, un bug ou une erreur ? » (remplace la fenêtre « Nous contacter ») | `site/commun/retours.js`, chargé après `charte.js` et avant `mobile.js` sur toutes les pages publiques ; s'ouvre par `[data-ch-retours]` ou `InfraCartoRetours.ouvrir({ nature, amorce })` ; serveur `netlify/functions/retours.mts`, `retours-purge.mts` ; essais `outils/essais-retours.mjs`. En service dans les trois états du site, sans réglage | **Commun** |
| Compteur de fréquentation (totaux par jour, sans cookie ni identifiant) | `site/commun/mesure.js`, sur les mêmes pages ; serveur `netlify/functions/mesure.mts`, règles dans `netlify/lib/retours.mts` ; essais `outils/essais-mesure.mjs`. Une page ou un outil neuf s'ajoute à `OUTILS` ou `ANNEXES` (`charte.js`) et à `PAGES` (`netlify/lib/retours.mts`) ; un texte copié se signale par l'événement `infracarto:mesure` (en tête de `mesure.js`). Après un changement des listes de `site/accueil/donnees/` : `node outils/retours/construire_codes.mjs`. Contrôler le site sans être compté : `?sans-compter` | **Commun** |
| Lecture du compteur et des retours, réservée aux fondateurs | `netlify/functions/suivi.mts`, page `site/modules/inventaire-admin/suivi.html` ; clé `INFRACARTO_CLE_SUIVI`, sans effet sur l'inscription | **Commun** |
| Réseaux proposés par l'accueil (DIR, départements, sociétés d'autoroute) | `site/donnees/reseaux.json`, lu au premier geste dans le champ, 60 Ko au plus ; forme décrite devant `lireReseaux()` dans `accueil-calcul.mjs`, liste d'essai dans `outils/accueil/reseaux-essai.json`. Sans ce fichier, les départements et les DIR restent proposés, sans leurs routes. Les communes traversées par chaque réseau sont dans `site/accueil/donnees/reseaux/<id>.json`, fabriquées par `outils/accueil/communes_des_reseaux.py` après `outils/reseaux_gestionnaires.py` : à relancer avec lui. Le module des arrêtés lit `?parcours=mairie` ou `?parcours=service` (`parcoursDeLAdresse()`) | Site (hors inventaire) |
| Tout le reste : en-tête, menu, pied de page (hors crédit de l'inventaire), documentation, applications, agents IA, qui sommes-nous | — | Site (hors inventaire) |

Les numéros de ligne bougent : **les balises du § 2 font foi**, pas les lignes.

**Suggestion pour le reste du site (rien n'y est modifié).** Reclasser « Risques » et « Urbanisme » dans la bibliothèque,
en documents par commune ; ils restent pour l'instant sous les objets, contenu intact, dans la grille
`#inv-grille-documents`. Les entrées « Données : … » de la recherche du site pointent toujours vers les tiroirs des
objets, qui fonctionnent comme avant.

## 5. Mise en ligne : ce qui reste

- Dépôt git créé le 07/12/2026 ; reste à le relier à Netlify (remplace le glisser-déposer), aperçu par pull request.
- Réglages Netlify (variables d'environnement, jamais dans le code) : `INFRABOX_CLE_SIGNATURE`,
  `INFRABOX_SEL_EMPREINTES`, `INFRABOX_NOTIFICATIONS_INTERNES`, `INFRABOX_EXPEDITEUR`, `INFRABOX_MAIL_API_URL`,
  `INFRABOX_MAIL_API_CLE`, `INFRABOX_URL_SITE`, `INFRABOX_CLE_ADMIN` ; depuis le 23/12/2026 : `INFRABOX_COMMUNES_OUVERTES`
  (communes ouvertes à l'inscription, Pertuis seule par défaut), `INFRABOX_MAIL_FORMAT`, `INFRABOX_BLOBS_REGION`. Rôle de
  chacune : en tête de `netlify/lib/inventaire.mts`. Tant que la clé de signature, le sel et l'adresse du site manquent, le site
  reste en bêta ouverte ; dès qu'ils sont là, la page appelle les vraies routes (bloc `bascule-serveur`).
- Choisir un prestataire d'envoi de mails.
- Côté InfraCarto : le script qui prépare, relit et publie l'inventaire de chaque commune.

## 6. Bloc à donner tel quel à une IA qui travaille sur le site

> Le site InfraCarto est partagé entre deux personnes. Avant toute modification, lis `docs/COORDINATION-SITE.md` et `docs/PROCEDURE.md`.
> Ne supprime, ne déplace et ne réécris jamais ce qui se trouve entre `INVENTAIRE:DEBUT` et `INVENTAIRE:FIN`, ni les
> identifiants `inv-…`, les fonctions `…Inventaire…`, les clés `infrabox_inventaire_…`, les fichiers
> `netlify/functions/inventaire-*` et `netlify/lib/inventaire.mts`.
> Ne modifie l'en-tête, le menu, le pied de page, les mentions légales, l'accroche de l'accueil ou `netlify.toml`
> qu'avec l'accord explicite des deux.
> Ne pars jamais d'une ancienne copie du fichier : pars de la dernière version du dépôt (ou de la version en ligne).
> Si une demande contredit une décision de `COORDINATION-SITE.md`, arrête-toi et demande.
> Fais des modifications petites et signale dans le message de commit les zones touchées.
