# Débroussaillement de tout un réseau

L'écran d'un gestionnaire de routes : toutes ses surfaces d'un coup, puis les routes qu'il choisit, avec un PR de début et un PR de fin.
Page statique, sans construction. Tout se calcule dans le navigateur ; la sélection reste dans l'adresse et dans le navigateur.

| Fichier | Rôle |
|---|---|
| `js/calcul.mjs` | lecture des données, PR, sélection, totaux, découpe des contours (fonctions pures) |
| `js/adresse.mjs` | la sélection dans l'adresse ; `RESEAUX`, la liste des réseaux calculés |
| `js/sorties.mjs` | tableur, Google Earth, impression (chargé au premier usage) |
| `js/carte.mjs` | la carte (Leaflet, fond de l'IGN) |
| `js/app.mjs` | la page |

Essais : `node outils/essais-old-reseau.mjs`.

## Ajouter un réseau
1. Fabriquer ses fichiers : `outils/reseau_old/reperage.py`, puis `preparer.py`, avec une fiche comme `dir-mediterranee.json`.
2. Ajouter son identifiant à `RESEAUX` (`js/adresse.mjs`) et à `OLD_RESEAUX` (`site/accueil/accueil-calcul.mjs`). L'identifiant est celui de `site/donnees/reseaux.json`.

Le programme écrit aussi `../js/reseaux-calcules.js` : l'outil par commune propose alors cet écran dans les communes du réseau.

## D'où part la bande
Du bord de l'enrobé : la bande d'arrêt d'urgence et les accotements revêtus sont de la chaussée. La BD TOPO ne les compte pas dans sa
largeur ; la mesure se fait donc des deux côtés de chaque tronçon, tous les 5 m, sur la carte d'occupation du sol de l'IGN (CoSIA,
« zone imperméable »), puis par médiane glissante sur 105 m. Parkings, aires, carrefours, ponts et bords cachés par un arbre sont écartés.
Le moteur est celui de l'outil par commune (`donnees.bordsMesures`, voir `../LISEZ-MOI.md`). Quand l'arrêté mesure depuis
l'accotement, la bande part du plus loin des deux ; l'accotement n'est jamais ajouté au débord.

## Mettre à jour la végétation
Refaire `preparer.py` avec `--vegetation` (format en tête du programme). Les tranches pas encore regardées valent `0` : la page le dit, elle n'écrit aucune valeur à leur place.
`retraits.py` prépare ce qu'il faut ôter des contours dessinés (bâtiments, chaussées, terre-plein central).

## Format des données, `infracarto-old-reseau/1`
`donnees/<id>.json`, lu au premier affichage (300 Ko au plus) :

- `id`, `nom`, `nomLong`, `calcul` (date), `sources`, `villes` (`[nom, longitude, latitude]`, pour la carte imprimée) ;
- `departements` : `{ code: { nom, largeur } }`, la largeur de l'arrêté du préfet en mètres ;
- `communes` : `{ insee: nom }` ; `photos` : dates des photos aériennes ; `contours` : routes qui ont un fichier de contours ;
- `routes[]` :
  - `nom` ;
  - `pr` : `[[département, n, abscisse, n, abscisse, …], …]`, abscisses en mètres le long de la route ;
  - `etendue` : `[[début, fin], …]`, les parties de la route tenues par ce gestionnaire ;
  - `axes` : `[[côté, points], …]` ; côté `D`, `G`, `I` (une seule chaussée) ou `?` (sans PR) ; points en écarts successifs : longitude et latitude × 100 000, abscisse (absente si `?`) ;
  - `t`, les surfaces par tranche de 100 m : `[bretelle 0/1, département, côté, commune, rang de la photo ou -1, tranches, végétation]` ;
    - tranches : à plat, par trois : écart d'hectomètre (`-1` : sans PR connu), m² à la largeur de l'arrêté, dont m² chez des riverains ;
    - végétation, absente si pas encore regardée : à plat, par six, en m² : bâti ou revêtu, rien de visible, agricole, herbe, broussaille, sol nu gardé. Les arbres sont le reste.

Surface soumise = m² − bâti ou revêtu. À traiter = surface soumise − rien de visible − agricole. « Dont broussaille et arbres » :
la part de « à traiter » sans l'herbe ni le sol nu. « Rien de visible » s'écrit toujours avec « à confirmer sur place ».

`donnees/<id>/<route>.json`, lu en agrandissant la carte ou pour Google Earth : `{ route, bandes: [[bretelle, département, côté, abscisse de début, abscisse de fin, [tour, trous…]], …] }`, points en écarts successifs × 1 000 000.
