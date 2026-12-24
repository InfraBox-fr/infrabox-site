# Module « Débroussaillement (OLD) » : obligations de débroussaillement en bord de voirie

Pour une commune, le module dit où débroussailler le long des voies, sur quelles surfaces, à la charge de qui, avec la
liste des parcelles concernées. Tout est calculé **dans le navigateur**, à partir des données publiques : aucun serveur à
nous, aucune clé, aucune intervention humaine. Il marche pour n'importe quelle commune de métropole.

C'est une **aide à la décision, à vérifier** : le zonage de l'IGN est informatif ; ce qui fait foi est l'arrêté
préfectoral, sa carte et l'annexe du PLU.

## L'essayer

```
cd site/modules/debroussaillement
python3 -m http.server 8791
```

Puis ouvrir `http://localhost:8791/` (ou directement `http://localhost:8791/#insee=13040`). Il faut un serveur : les
modules JavaScript et le Web Worker ne se chargent pas en `file://`.

Le même calcul tourne sous node (≥ 20), sans navigateur :

```
node outils/banc-node.mjs 13040                          # largeurs de l'arrêté du département
node outils/banc-node.mjs 84089 --niveau moyenne         # départements à zones : niveau exigé (voir plus bas)
node outils/banc-node.mjs 13040 --largeur 10 --comme-essai   # réglages de l'essai Python de DONNEES.md
node outils/essais.mjs                                   # essais sans réseau (cas synthétiques, base, saisies)
node ../../../outils/essais-debroussaillement.mjs        # essais sans réseau des bretelles, terre-pleins, talus, parcelles de l'État
```

`outils/essais.mjs` prouve chaque correction de la revue (B1, I1 à I8, mineurs) et les lecteurs des noms de propriétaires (échantillons fictifs) sur des cas construits à la main :
surfaces exactes attendues, sommes qui ferment, refus des saisies, requêtes simulées. Code de sortie 1 si un essai
échoue. Journal des corrections : `CORRECTIONS.md` du dossier de l'équipe.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `css/module.css` | La page, seule. |
| `js/app.js` | Interface : commune (API Géo), département et arrêté, largeurs, options, avancement, résultats, carte. |
| `js/parametres.js` | Base des arrêtés et paramétrage de l'utilisateur (localStorage, export et import JSON). |
| `js/calcul-worker.js` | Web Worker : téléchargement puis calcul, sans figer la page. Un Worker neuf par calcul. |
| `js/sources.js` | Requêtes aux services publics (WFS de la Géoplateforme, API Carto, API Géo), pagination. |
| `js/moteur.js` | Le calcul pur (GEOS en WebAssembly, Lambert-93). Utilisé tel quel par le Worker et par le banc node. |
| `js/bretelles.js` | Rattache les bretelles sans gestionnaire à la route qu'elles desservent (table du ministère, puis contact). Pur. |
| `js/chaussees-separees.js` | Trouve le terre-plein central des routes à chaussées séparées. Pur. |
| `js/bord-enrobe.js` | Bord réel de l'enrobé : valeurs par type de route (mesurées), ou mesure tronçon par tronçon et côté par côté ; découpe et décalage des tracés. Pur. |
| `js/reseaux-calcules.js` | Les réseaux déjà calculés en entier et leurs communes, pour le lien vers `reseau/`. Écrit par `outils/reseau_old/preparer.py`. |
| `reseau/` | L'écran d'un gestionnaire : toutes ses routes d'un coup (sa notice : `reseau/LISEZ-MOI.md`). |
| `js/domaine-voirie.js` | Reconnaît les parcelles au nom de l'État ou d'une société d'autoroute, au bord de leur propre route. Pur. |
| `donnees/bretelles/` | Bretelles du réseau routier national, un petit fichier par département de métropole (23 ko au plus, un seul chargé par calcul). |
| `outils/bretelles_rrn.py` | Refait `donnees/bretelles/` depuis le CSV du ministère (une fois par an). Bibliothèque standard seule. |
| `js/noms-de-voies.js` | Nom d'une voie (base adresse nationale, sinon nom collaboratif de la BD TOPO, route nommée ou numéro) et tournure des courriers. Pur. |
| `js/exports.js` | GeoJSON, CSV pour Excel (« ; », UTF-8 avec BOM), KML, modèle de courrier aux riverains, liste des riverains, courriers par propriétaire. |
| `js/proprietaires.js` | Noms des propriétaires : jointure des identifiants, lecteurs des formats (CSV choisi par colonnes, fichiers fonciers du Cerema, MAJIC PROP + NBAT, CSV des personnes morales), fusion, liste des riverains. Pur, essayé sous node. |
| `js/proprietaires-worker.js` | Web Worker qui lit le fichier de la commune en flux, sans réseau. |
| `donnees/personnes-morales/` | Précalcul de l'open data des personnes morales : `<dep>/<insee>.json` et `index.json` (millésime, tailles). |
| `outils/personnes_morales.py` | Refait ce précalcul (chaque année). Bibliothèque standard seule. |
| `donnees/domaine-routier/` | Numéros des parcelles de l'État et des sociétés d'autoroute, un fichier pour chacun des 52 départements soumis, en tout ou partie (100 ko au plus, 1,7 Mo en tout ; un seul chargé par calcul). Aucun autre propriétaire. |
| `outils/domaine_routier.py` | Refait `donnees/domaine-routier/` depuis le fichier ouvert de la DGFiP, lu au fil de l'eau, sans rien garder de brut. |
| `donnees/arretes.json` | Base consolidée des arrêtés, un enregistrement par département. |
| `outils/consolider_arretes.py` | Reconstruit `arretes.json` depuis les fiches de lecture des arrêtés. |
| `outils/banc-node.mjs` | Banc d'essai sous node (une commune réelle). |
| `outils/essais.mjs` | Essais sans réseau des règles du moteur, de la base et des saisies. |
| `lib/` | Bibliothèques figées : geos-wasm 3.1.1 (GEOS 3.13.0, LGPL 2.1), proj4js 2.23.0 (MIT, réempaqueté en module ES par esbuild), Leaflet 1.9.4 (BSD-2). Aucun CDN. Chacune dans un dossier qui porte sa version (`lib/geos-wasm-3.1.1/`, `lib/proj4-2.23.0/`, `lib/leaflet-1.9.4/`) : les navigateurs les gardent un an (`netlify.toml`) ; une autre version va dans un autre dossier. |

## Les sources

| Donnée | Service | Licence |
|---|---|---|
| Contour de la commune | WFS `BDTOPO_V3:commune` (secours : API Géo) | Licence Ouverte 2.0 |
| Zone soumise | WFS `DEBROUSSAILLEMENT:debroussaillement`, `zonage=2` (massifs + 200 m) ; secours : BD Forêt v2 + 200 m | Licence Ouverte 2.0 (à confirmer sur cartes.gouv.fr avant mise en ligne) |
| Voies | WFS `BDTOPO_V3:troncon_de_route`, `BDTOPO_V3:troncon_de_voie_ferree` | Licence Ouverte 2.0 |
| Bretelles des autoroutes et des nationales | Ministère chargé des transports, « Gestionnaires du réseau routier national » au 1er janvier 2026, préparé dans `donnees/bretelles/` | Licence Ouverte 2.0 |
| Cadastre | WFS `CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle` | Licence Ouverte 2.0 |
| Rayons des 50 m | WFS bêta `IGNF_DEBROUSSAILLEMENT-ZONES-OLD:_zones_a_debroussailler` ; secours : `BDTOPO_V3:batiment` | Licence Ouverte 2.0 |
| Zones U du PLU | API Carto `apicarto.ign.fr/api/gpu/zone-urba` | Licence Ouverte 2.0 |
| Fond de carte | WMTS Plan IGN, photographies aériennes, cadastre (Géoplateforme) | Licence Ouverte 2.0 |
| Largeurs | Arrêtés préfectoraux (fiches de lecture de l'équipe, 9/12/2026) | actes publics |
| Propriétaires personnes morales | DGFiP, fichier des parcelles des personnes morales, précalculé dans `donnees/personnes-morales/` (même origine que la page) | Licence Ouverte 2.0 |
| Adresse du siège (sur clic) | API Recherche d'entreprises `recherche-entreprises.api.gouv.fr` (SIRENE), SIREN de l'open data seuls | Licence Ouverte 2.0 |

Tous ces services répondent avec CORS et sans clé. Volume pour une commune : environ 10 Mo compressés.

## Le calcul (règles R1 à R17 du cadre juridique)

1. **R1** : un département non soumis arrête tout (message « vérifier un PPRIF »). Un département soumis en partie ne
   se calcule que si la commune est dans le zonage de l'IGN.
2. **R3** : zone soumise = zonage 2 de l'IGN, d'abord découpé sur l'emprise de la commune (`GEOSClipByRect` : le
   polygone du département est géant), puis sur son contour.
3. **R4** : chaque tronçon reçoit une catégorie et un gestionnaire présumé (BD TOPO : classement, gestionnaire, nature,
   accès, champ `prive`). Écartés : tunnels, objets fictifs ou hors service, voies revêtues « physiquement
   impossibles » d'accès, voies ferrées de service. Bande = la largeur de l'arrêté (0 à 20 m), de part et d'autre, à
   partir du bord de l'enrobé, ou du bord de l'accotement si l'arrêté mesure depuis la plate-forme et qu'il est plus loin
   (voir plus bas) ; chaussée, bande d'arrêt, accotement et terre-plein central retirés ; une bande par catégorie et par gestionnaire ; ∩ zone soumise. **Bouts plats** : la bande s'arrête au bout de la voie
   (impasse, fin de chemin, passage à une voie exclue) ; un joint rond est gardé là où deux tronçons de même catégorie
   se touchent, ce qui évite toute brèche aux coudes et à la limite communale.
4. **Référence de mesure** (champ `reference` de la base, lu dans `mesure_depuis`) : `chaussee` (bord de chaussée,
   bande bitumée, bande de roulement) : rien n'est ajouté ; `plateforme` (plate-forme, chaussée et accotement
   stabilisé, bande d'arrêt d'urgence) : la bande commence après un **accotement de 1 m** par défaut (réglable de 0 à
   5 m), qui n'est pas compté : « 20 m de part et d'autre du bord de la voie (chaussée et accotement stabilisé) », c'est
   20 m, pas 21 ; `rail` : rail extérieur ; `non_precise` : bord de chaussée. **`borne:
   domaine_public`** (« dans la limite du domaine public » ou « de l'emprise », 79, 86, 36, 72, 49) : la bande est
   découpée sur le non-cadastré, la part sur les parcelles est retirée.
   **Bord de l'enrobé** (`js/bord-enrobe.js`) : la largeur de chaussée de la BD TOPO ne compte ni la bande d'arrêt
   d'urgence ni les accotements revêtus. Pour les autoroutes, les routes nationales et leurs bretelles, un **débord** par
   type de route est ajouté de chaque côté (réglable de 0 à 8 m) : 2 m sur autoroute et
   bretelle, 1,5 m sur nationale à chaussées séparées ou à une chaussée. Ce sont les médianes d'une mesure sur la
   carte CoSIA de l'IGN, tous les 5 m, côté extérieur, le long des routes de l'État entre la Lozère, les Hautes-Alpes et
   la Méditerranée (348 km de bords lus : 73 sur autoroute, 62 à chaussées séparées, 181 à une chaussée, 32 de bretelles). La bande part du **plus loin** des deux, débord ou accotement : ils ne s'ajoutent jamais. Elle
   garde toute la largeur de l'arrêté. Types sans mesure (départementales, voies communales, ronds-points) : rien n'est
   ajouté, et la page le dit. Quand la mesure existe tronçon par tronçon, `donnees.bordsMesures` (`{ cleabs: [[début, fin,
   débord à gauche, débord à droite], …] }`, en mètres le long du tracé) remplace la valeur du type.
5. **Voies privées.** Une voie sans classement est privée si la BD TOPO le dit (champ `prive`), si son accès est
   « restreint aux ayants droit », ou, **par déduction** (option), si deux des trois points de son axe sont dans une
   parcelle. Ouverte au public (accès libre) : **R4/R16**, elle garde la largeur de sa catégorie (ou celle des « voies
   privées ouvertes » si l'arrêté en fixe une) et revient au propriétaire de la voie, c'est-à-dire, sur chaque parcelle
   que traverse SON axe, au propriétaire de cette parcelle. Fermée : **R7**, une bande de la largeur « voies privées
   d'accès » de l'arrêté **seulement si elle dessert une construction** (zone des 50 m de la construction qui touche la
   voie, étendue à toute la suite de voies privées reliées), à la charge du **propriétaire de cette construction** ;
   aucune bande si l'arrêté ne fixe pas de largeur (Gard : gabarit seul) ou si elle ne dessert rien. Le moteur calcule
   **les deux hypothèses** (voies dans une parcelle présumées privées ou communales) et les affiche côte à côte.
   **Bretelles** : la BD TOPO ne leur donne souvent ni route ni gestionnaire. `js/bretelles.js` compare chaque suite de
   bretelles aux branches de la table du ministère (extrémités et longueur) ; à défaut, il regarde quelle route classée
   elle touche : un seul gestionnaire national, sinon un seul département, et le nom porte « à confirmer ». Les routes
   départementales n'ont pas de table : contact seul. La bretelle prend la largeur de sa route (ou la largeur propre aux
   bretelles si l'arrêté en fixe une). Sinon : « gestionnaire à confirmer », largeur des voies communales, **jamais la
   commune par défaut**.
   **Terre-plein central** : le terrain entre deux chaussées de la même route, de sens contraires, à moins de 60 m d'axe à
   axe, est retiré du total (« de part et d'autre » de la voie). La BD TOPO code aussi ainsi des entrées de giratoire :
   leurs îlots sont retirés de même.
   **Bâtiments** : leur emprise (BD TOPO) est retirée. Le moteur demande les seuls carrés de 250 m où une bande croise la
   zone soumise, et le contour seul. Le nombre est demandé d'abord : au-delà de 5 Mo compressés (70 octets par bâtiment), et
   au téléphone, ils ne sont chargés que si la case « Ne pas compter les bâtiments » est cochée. Sinon ils restent comptés
   et un avertissement le dit (`stats.batiments`).
   **Voies d'une commune voisine** : les deux côtés du tronçon hors de la commune. Responsable à part (`commune_voisine`),
   nommé par la BD TOPO : ni dans le total de la commune, ni dans ses courriers.
6. **Partage public / parcelles (R15)** : hors parcelles = non-cadastré, talus surtout. Il va au gestionnaire de la voie
   **sur toute la largeur de la bande**, même au-delà d'une clôture. Près de la chaussée (accotement + **marge de 5 m**,
   réglable de 0 à 20 m), il va à la voie la plus proche. Plus loin, il est « à confirmer » là où les bandes de **deux
   gestionnaires se touchent**, ou si seule une voie privée le longe ; la voie la plus proche est alors donnée comme
   piste (`totaux.a_confirmer_par_voisin`). Les trous de moins de 100 m² (défauts de calage) restent à la voie.
7. **Sur chaque parcelle** :
   - parcelle au nom de l'État le long d'une autoroute ou d'une nationale, ou de la société le long de son autoroute :
     au gestionnaire de cette route (**R13 bis**, L131-13 al. 1 : propriétaire et gestionnaire ne font qu'un), avec la
     mention « service à confirmer ». Numéros lus dans `donnees/domaine-routier/` : les parcelles des armées, des forêts,
     de la justice, etc. n'y sont pas. Les 52 départements soumis sont préparés ; ailleurs, la page le dit. En Corse, les routes « T » que la
     BD TOPO classe « Nationale » sont à la Collectivité de Corse : la règle n'y joue pas ;
   - zone U du PLU : tout au propriétaire (**R8**) ;
   - là où le rayon des constructions du propriétaire lui-même couvre la bande : au propriétaire (**R13**, lecture
     « point par point ») ; de même pour la bande d'une voie privée ouverte dont l'axe traverse la parcelle, et pour
     la bande d'une voie privée d'accès sur les parcelles de la construction desservie ;
   - là où seule la voie oblige : au gestionnaire de la voie (**R11**) ;
   - là où la voie et le rayon d'un voisin se superposent sur le terrain d'un tiers non tenu, ou deux voies : chaque
     cellule d'une **grille de 2 m** va à l'origine la plus proche — bord de chaussée pour la voie, parcelle d'origine
     pour la construction (**R14**). Les surfaces sont celles de la pièce exacte, réparties au prorata des cellules.
8. Le calcul se fait par **tuiles de 500 m** (avancement affiché, opérations locales rapides). La seconde hypothèse
   reprend les données préparées (zonage, parcelles, constructions, classement) et ne refait que les tuiles, sans
   géométries : environ + 35 % de temps.
9. **Largeurs selon la zone** (champ `zones` de la base : 84 sensibilité du massif, 06 classe du massif, 04 aléa
   communal, 56 secteurs ciblés). Aucune couche publique ne donne le niveau (le zonage de l'IGN n'a pas d'attribut de
   sensibilité) : la page demande de le choisir pour la commune, en rouge, et n'autorise pas le calcul avant.
10. **Saisies bornées** (dans la page, à l'import d'un paramétrage et dans le moteur) : largeur 0 à 20 m, accotement 0
    à 5 m, bord de l'enrobé 0 à 8 m, chaussée 0,5 à 40 m, rayon 50 à 200 m, marge d'emprise 0 à 20 m. Une valeur hors bornes est refusée avec un
    message ; elle n'est jamais corrigée en silence.
11. **Réseau** : chaque requête a un délai de 60 s et trois essais espacés (1 s, 3 s, 9 s) ; la page arrête le calcul
    au bout de 10 min. Si le zonage ne répond pas, le calcul s'arrête en proposant la reconstruction par la BD Forêt.
    La pagination WFS est triée (`SORTBY`) pour ne pas doubler ni sauter d'objets.

## Chiffres de contrôle après la correction des bretelles, terre-pleins, talus et parcelles de l'État (24 décembre 2026)

Mêmes téléchargements avant et après, options par défaut, une seule hypothèse. Hectares.

| Commune | Surface soumise | Commune et département | État et société d’autoroute | Propriétaires | Sans parcelle, à confirmer |
|---|---|---|---|---|---|
| Aubagne (13005) | 475,2 → 432,8 | 53,3 → 49,1 | 1,6 → 9,4 | 408,4 → 365,8 | 3,8 → 0,4 |
| Martigues (13056) | 1039,7 → 948,1 | 141,4 → 142,0 | 8,9 → 17,5 | 833,9 → 762,8 | 35,1 → 4,5 |
| Fos-sur-Mer (13039) | 717,4 → 675,0 | 20,4 → 23,3 | 6,5 → 14,4 | 657,9 → 612,7 | 11,1 → 2,4 |
| Le Rove (13088) | 237,1 → 216,1 | 43,6 → 44,6 | 5,3 → 7,8 | 172,0 → 158,1 | 12,0 → 1,2 |
| Mimet (13062) | 270,0 → 246,0 | 38,7 → 35,1 | 0,0 → 0,0 | 228,8 → 210,2 | 2,5 → 0,7 |
| Anduze (30010) | 34,3 → 33,9 | 20,1 → 19,7 | 0,0 → 0,0 | 13,6 → 13,6 | 0,0 → 0,0 |

Puis emprise des bâtiments retirée et voies des communes voisines mises à part (trois communes refaites, même point de départ) :

| Commune | Surface soumise | Commune et département | Commune voisine | État et société d’autoroute | Propriétaires | Sans parcelle, à confirmer | Bâtiments retirés |
|---|---|---|---|---|---|---|---|
| Aubagne (13005) | 475,2 → 420,5 | 53,3 → 48,5 | 0,5 | 1,6 → 9,4 | 408,4 → 353,6 | 3,8 → 0,4 | 12,2 |
| Mimet (13062) | 270,0 → 238,1 | 38,7 → 34,7 | 0,3 | 0,0 → 0,0 | 228,8 → 202,4 | 2,5 → 0,7 | 7,8 |
| Anduze (30010) | 34,3 → 33,1 | 20,1 → 19,6 | 0,0 | 0,0 → 0,0 | 13,6 → 12,8 | 0,0 → 0,0 | 0,8 |

Bâtiments à télécharger (compressés) : 0,36 Mo à Mimet (5 592 bâtiments), 1,07 Mo à Aubagne (16 878), 0,24 Mo à Anduze (3 723).

Avant le retrait des bâtiments, la baisse du total vient surtout de l'accotement, qui n'est plus compté dans les départements où l'arrêté mesure depuis la
plate-forme (13). Dans le Gard, l'arrêté mesure depuis la chaussée : Anduze ne perd que 0,37 ha, le terrain entre
les chaussées séparées de trois départementales (D907, D129, D910A).

## Chiffres de contrôle après les corrections de la revue (9 décembre 2026)

Ces chiffres sont antérieurs aux corrections du 24 décembre 2026.

Données gardées de la revue (mêmes téléchargements avant et après), largeurs de l'arrêté, options par défaut
(déduction « dans une parcelle » cochée). Détail et explication des écarts : `CORRECTIONS.md` du dossier de l'équipe.

| Commune | Bandes dans le zonage, avant → après | Somme des responsables | Calcul (node, deux hypothèses) |
|---|---|---|---|
| Fuveau (13040) | 445,6 → 466,7 ha | 466,71 ha | 29 s |
| Anduze (30010) | 235,4 → 34,3 ha | 34,31 ha | 6 s |
| Arles (13004) | 90,0 → 94,9 ha | 94,95 ha | 16 s |
| Pertuis (84089), sensibilité très forte / moyenne | 136,7 → 526,9 / 214,6 ha | 526,88 / 214,61 ha | 23 / 20 s |

## Chiffres de contrôle de la première version (9 décembre 2026, avant la revue)

| | Fuveau (13040) | Pertuis (84089) |
|---|---|---|
| 10 m partout, réglages de l'essai Python : bandes hors chaussée | 611,7 ha (réf. 611,0) | 941,5 ha (réf. 940,6) |
| — dans le zonage des OLD | 424,6 ha (réf. 424,2) | 503,7 ha (réf. 503,2) |
| — domaine public / parcelles | 25,1 / 399,6 ha (réf. 25,0 / 399,2) | 45,0 / 458,7 ha (réf. 44,8 / 458,4) |
| — parcelles touchées | 4 587 (réf. 4 580) | 4 857 (réf. 4 854) |
| Largeurs de l'arrêté, options par défaut : bandes dans le zonage | 445,6 ha | 136,7 ha (voies privées sans largeur dans l'arrêté 84) |
| Temps (node, Mac 8 Go) : téléchargement / calcul | 4 à 20 s / 16 s | 7 à 16 s / 6 à 14 s |
| Navigateur, tout compris | 20 s | 13 s |

Mémoire du calcul : environ 0,6 Go.

## Les limites, à dire aux utilisateurs

- **Zonage informatif** (IGN) ; la carte de l'arrêté et l'annexe du PLU font foi. La reconstruction de secours (BD Forêt)
  est une estimation.
- **Largeurs** : notre lecture des arrêtés, avec sa confiance ; 16 départements soumis n'ont aucune largeur connue (sites
  des préfectures inaccessibles). Plusieurs valeurs par catégorie (schéma agréé, axes nommés) : la première sous 20 m
  est retenue, les autres sont proposées ; au-delà de 20 m, elles sont affichées mais refusées. Les largeurs selon la
  zone (84, 06, 04, 56) exigent un choix. Les bandes supplémentaires (L134-10 al. 3) et les études de modulation
  (L134-13, barème de l'art. 14 du 13) ne sont pas calculées. Axes de coupure de combustible, routes forestières,
  aires de stationnement et « autres voies ouvertes » au sens de certains arrêtés : largeurs gardées pour mémoire, non
  calculées (la BD TOPO ne les distingue pas).
- **BD TOPO** : largeur de chaussée absente sur plus de la moitié des tronçons (valeurs par défaut réglables) ;
  gestionnaire connu pour les seules routes classées ; voie communale et chemin rural non distingués (revêtue =
  communale, chemin ou empierrée = chemin rural : déductions).
- **« Voie dans une parcelle = privée »** : déduction (deux des trois points de l'axe dans une parcelle), faussée par le
  calage BD TOPO / cadastre et les chemins ruraux cadastrés. Option cochée par défaut, à décider par l'utilisateur :
  les deux hypothèses sont affichées côte à côte. « Dessert une construction » est approché par « la zone des 50 m
  d'une construction touche la voie » ; la construction retenue est celle dont la parcelle est la plus proche du
  milieu du tronçon. Une voie privée qui dessert plusieurs maisons est mise à la charge d'une seule.
- **Référence de mesure** : l'emprise réelle n'est pas connue. Pour les autoroutes et les routes nationales, le bord de
  l'enrobé est une valeur par type de route, pas une mesure de la commune : huit bords sur dix
  sont entre 0,4 et 3,6 m sur autoroute, entre 0,1 et 3,1 m sur nationale à une chaussée. Pour les départementales et
  les voies communales, la bande part du bord de chaussée de la BD TOPO, ou 1 m plus loin (accotement par défaut) quand
  l'arrêté mesure depuis la plate-forme : un accotement revêtu y est encore compté.
- **Terrain sans parcelle** : une rivière ou un étang non cadastré le long d'une route est compté au gestionnaire.
- **Bretelles rattachées par contact** : déduction, marquée « à confirmer » dans la page et les exports.
- **Aires** prises en Lambert-93 (projection conforme, non équivalente) : écart de −0,2 % à +0,6 % selon la latitude
  (M11 de la revue), négligeable devant les autres incertitudes, non corrigé.
- **Constructions** : couche bêta de l'IGN (50 m) pour la commune seule ; les rayons des maisons des communes voisines
  ne sont pas pris. En secours, bâtiments BD TOPO non légers. Chantiers, campings, Seveso, lignes électriques (R10) non
  traités. ZAC, lotissements, AFU inconnus : seules les zones U.
- **Propriétaires** : le calcul ne les connaît pas (« même propriétaire » = même parcelle, pas d'unité foncière, I3 ;
  refus d'accès, L131-12, non connus). Les noms affichés après coup (voir « Noms des propriétaires ») ne changent
  pas le partage des surfaces.
- **Grille de 2 m** pour le partage au plus proche ; les égalités à 0,5 m près ne sont pas marquées « à partager ».
- Pour la part des propriétaires, la catégorie de voie du tableau croisé est celle de la voie principale qui longe la
  parcelle.
- Outre-mer non traité (projection Lambert-93).

## Noms des propriétaires

Deux sources, jamais mêlées sans être dites ; chaque nom porte sa source dans la page et les exports.

**A. Personnes morales, automatique.** DGFiP, « Fichiers des locaux et des parcelles des personnes morales »
(data.economie.gouv.fr, repris sur data.gouv.fr), Licence Ouverte 2.0, un millésime par an (situation au 1er
janvier ; 2026 publié en novembre 2026). Fichier des parcelles : trois ZIP (128, 146 et 149 Mo pour 2026), un CSV
« ; » UTF-8 par département `PM_26_NB_<dep>0.csv` (13 : 52 Mo, 285 000 lignes ; 84 : 33 Mo), une ligne par
subdivision fiscale et par droit. Champs : département, direction, commune, nom de la commune, préfixe, section
(« ␣A »), n° de plan, adresse de la parcelle, contenance, SUF, nature de culture, code droit (P, U, N, G, S…), n°
MAJIC, SIREN, groupe de personne (1 État, 2 région, 3 département, 4 commune, 9 établissement public…), forme
juridique, forme abrégée, dénomination. **Pas d'adresse du propriétaire.** Les pièces jointes ne sont pas servies avec
CORS (l'API des enregistrements est vide pour ce jeu) : la page ne peut pas les lire, d'où le précalcul.

```
python3 -I outils/personnes_morales.py --departements 13 84    # quelques secondes par département
python3 -I outils/personnes_morales.py --estimer               # taille estimée pour la France
python3 -I outils/personnes_morales.py --tout                  # toute la France (≈ 0,6 Go, voir plus bas)
python3 -I outils/personnes_morales.py --archives DOSSIER --departements 13    # depuis des ZIP déjà téléchargés, sans réseau
python3 -I outils/personnes_morales.py --verifier              # aucun nom de personne dans les fichiers écrits (code 1 sinon)
python3 -I outils/personnes_morales.py --relire                # dénominations sans SIREN à relire à l'œil
```

**Aucun nom de personne physique.** Des particuliers se glissent dans ce fichier (titulaires sans SIREN, indivisions,
successions, gérants écrits après une société). Avant l'écriture :
- sans SIREN, une dénomination qui ne prouve pas qu'elle désigne autre chose qu'une personne devient « Propriétaire non
  nommé ici » ; l'identifiant provisoire de la DGFiP part avec elle ;
- indivision, consorts, succession, hoirie, héritiers suivis d'un nom : « Indivision (nom non affiché) » ou
  « Succession (nom non affiché) » ;
- partout, la dénomination est coupée au gérant ou à la civilité que suit un nom.

Les raisons sociales restent, même avec un patronyme. Les parcelles, les droits et les rangs ne changent pas. Dans le
doute, on masque : quelques sociétés le sont aussi. **À chaque nouveau millésime**, lancer `--relire`, lire la liste (elle
ne se publie pas), compléter la règle, puis `node outils/essais-noms-masques.mjs` depuis la racine du dépôt.

Le script lit le répertoire central des ZIP par requêtes partielles et ne télécharge que les CSV des départements
demandés, décompressés au fil de l'eau : rien de brut sur le disque. Sortie par commune (Marseille, Lyon, Paris
regroupés sous le code de la commune, comme le Parcellaire Express) :
`{"millesime", "insee", "proprietaires": [[dénomination, SIREN, forme, groupe]], "parcelles": {idu: [rang | [rang, droit]]}}`
(le dictionnaire des titulaires divise la taille par trois). Identifiant : département + commune + préfixe (« 000 »
si vide) + section complétée par « 0 » + numéro sur 4 chiffres, soit l'`idu` du Parcellaire Express.
Tailles mesurées (millésime 2026) : 13 = 7,7 Mo (119 communes), 84 = 5,0 Mo (151 communes) ; France estimée à
**environ 580 Mo** non compressés (rapport sortie / CSV mesuré sur 13 et 84 appliqué aux 3,9 Go de CSV), à servir
compressés par Netlify. Seuls 13 et 84 sont précalculés.

Contrôle sur Fuveau (13040) : 98,9 % des 1 828 parcelles du fichier se retrouvent dans le Parcellaire Express (21
absentes : parcelles redécoupées entre les deux millésimes) ; 840 des 4 565 parcelles touchées (18,4 %, 29,6 % de la
surface des bandes) ont un titulaire personne morale, dont 399 une personne publique. Les autres sont « propriétaire
non identifié dans les données ouvertes » : jamais « particulier » (le fichier exclut aussi sociétés unipersonnelles et
entrepreneurs individuels). Sur clic, l'adresse du siège des personnes morales est cherchée dans SIRENE (seuls
leurs SIREN partent, moins de 7 requêtes par seconde).

**B. Fichier de la commune, lu dans le navigateur.** Case d'attestation puis bouton « Charger le fichier des
propriétaires de la commune » (plusieurs fichiers à la fois). Lu en flux dans un Web Worker (`File.stream()`),
UTF-8 ou Windows-1252 deviné ; aucune requête réseau avec son contenu, aucun stockage (ni `localStorage` ni
IndexedDB) : les noms vivent dans la mémoire de la page, un bouton les efface. Formats reconnus d'après l'en-tête :
- **CSV quelconque** (export BALTIC Cadastre ou autre, colonnes non publiées) : l'utilisateur choisit les colonnes
  (identifiant de parcelle, ou section et numéro ; nom ; jusqu'à trois colonnes d'adresse), proposées d'après les
  noms d'en-tête. Section + numéro ne sont rattachés que s'ils sont uniques dans la commune (une commune absorbée
  les répète sous un autre préfixe : ligne écartée et comptée) ;
- **fichiers fonciers du Cerema** en CSV : table des parcelles (`idpar`, `idprocpte`) et table des droits
  (`idprocpte`, `ddenom`, `dlign3` à `dlign6`, `ccodro`, `gtoper`, `dsiren`), dans n'importe quel ordre, ou une
  table déjà jointe (`idpar` + `ddenom`) ;
- **MAJIC à largeur fixe** : propriétaires (PROP, 700 caractères : compte 7-12, droit 25, personne 28, forme 50-53,
  dénomination 57-116, adresse 121-248, SIREN 467-475) avec propriétés non bâties (NBAT, 200 caractères,
  article 10 : préfixe 7-9, section 10-11, plan 12-15, compte 32-37), positions du descriptif DGFiP de 2019
  (`PROP_19.pdf`, `NBAT_19.pdf`, repris par le paquet `@etalab/majic`) : **à vérifier sur un vrai fichier récent** ;
- le CSV des personnes morales de la DGFiP lui-même.
Les noms du fichier passent devant ceux de l'open data, parcelle par parcelle.

**Sorties.** Colonne « Propriétaire(s) » du tableau (et filtre), bulle de la parcelle (carte et KML), colonnes
propriétaire, droit, SIREN, adresse et source dans le CSV des parcelles, « Liste des riverains » (un propriétaire
par ligne : nature, droits, adresse, parcelles, bande sur ses parcelles et sa répartition par responsable ; en tête :
usage interne), « Courriers par propriétaire » (un fichier, un courrier par propriétaire dont l'adresse est connue,
saut de page entre deux ; **seulement pour les bandes à la charge de la commune elle-même**, pas pour le département,
l'État, un concessionnaire, une commune voisine ou une voie privée ; la voie est nommée, ou « la voie qui borde votre
parcelle » si son nom n'est pas connu ; pas de courrier pour les parcelles de la commune elle-même ; récapitulatif final des propriétaires sans adresse ; bloc
d'information de l'article 14 du RGPD à compléter). Une case « Inclure les noms dans les exports » (cochée) les
retire de tous les exports ; le GeoJSON n'en porte jamais. CSV : formules neutralisées (`cellule`) ; HTML et XML
échappés partout. La page avertit : situation au 1er janvier, aucune rediffusion ni affichage. Emplacement
`#mentions-proprietaires` de la page laissé vide pour les mentions (note du juriste :
`NOMS-PROPRIETAIRES-JURIDIQUE.md` du dossier de l'équipe).

## Mettre à jour `arretes.json`

1. Corriger ou compléter les fiches de lecture (`groupe-1/2/3.json` du dossier de l'équipe) : `soumis`, `arrete`,
   `voies` (`categorie`, `largeur_m`, `mesure_depuis`, `citation`), `rayon_constructions_m`, `confiance`. **Une
   largeur inconnue reste `null`.**
2. Lancer `python3 outils/consolider_arretes.py [--strict] [groupe-1.json … [sortie.json]]`. Sans fiche en argument, il
   lit toutes les fiches `groupe-*.json` du dossier de l'équipe et écrit `donnees/arretes.json`. Il affiche les
   départements soumis sans largeur et les entrées qu'il n'a pas su reclasser.
   - **Catégories** : celles des fiches, et `autre` **reclassée** d'après le libellé de l'arrêté et le département
     (`REGLES_RECLASSEMENT`) en `voie_privee_acces`, `voie_privee_ouverte`, `bretelle`, `coupure_combustible`,
     `route_forestiere`, `autre_voie_publique`, `aire_stationnement`. Une entrée qui ne se reclasse pas va dans
     `non_classees`, n'est jamais appliquée, et `--strict` arrête la consolidation. Une fiche peut aussi porter
     directement l'une de ces catégories.
   - **Compléments** (`COMPLEMENTS`) : largeurs relues dans le PDF mais absentes des fiches (voies privées d'accès du
     83, du 84, du 35 et du 56) ; une valeur de la fiche passe devant.
   - **Zones** (`ZONES`) : départements dont les largeurs dépendent de la sensibilité ou de la classe du massif, de
     l'aléa ou d'un secteur ; un niveau par commune, choisi dans la page.
   - **`reference`** et **`borne`** sont lus dans `mesure_depuis` (et la citation pour la borne).
3. Les valeurs saisies par les utilisateurs restent dans leur navigateur et passent devant celles de la base ; ils
   peuvent les exporter en JSON pour nous les envoyer.

## Le greffer au site InfraCarto

- Le dossier est déjà sous `site/modules/debroussaillement/` : Netlify le sert en statique (adresse `/modules/debroussaillement/`). Le greffer revient à y mener depuis la page du site.
  Chemins tous relatifs ; aucun appel à un serveur InfraCarto.
- Lien depuis la page d'accueil, avec `#insee=<code>` pour ouvrir une commune déjà choisie (même recherche de commune
  que le site).
- En-têtes : autoriser `data.geopf.fr`, `apicarto.ign.fr`, `geo.api.gouv.fr`, `recherche-entreprises.api.gouv.fr` en `connect-src` et `img-src` si une
  politique de sécurité de contenu est ajoutée ; `worker-src 'self'`.
- À décider : la mise en cache du zonage départemental (identique pour toutes les communes) ; un précalcul par
  département pour l'accueil (DONNEES.md, § 5) ; confirmer la licence du zonage des OLD.
