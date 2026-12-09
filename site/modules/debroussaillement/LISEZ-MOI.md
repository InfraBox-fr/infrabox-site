# Module « Obligations de débroussaillement en bord de voirie »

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
node outils/banc-node.mjs 13040 --largeur 10 --comme-essai   # réglages de l'essai Python de DONNEES.md
```

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `css/module.css` | La page, seule. |
| `js/app.js` | Interface : commune (API Géo), département et arrêté, largeurs, options, avancement, résultats, carte. |
| `js/parametres.js` | Base des arrêtés et paramétrage de l'utilisateur (localStorage, export et import JSON). |
| `js/calcul-worker.js` | Web Worker : téléchargement puis calcul, sans figer la page. Un Worker neuf par calcul. |
| `js/sources.js` | Requêtes aux services publics (WFS de la Géoplateforme, API Carto, API Géo), pagination. |
| `js/moteur.js` | Le calcul pur (GEOS en WebAssembly, Lambert-93). Utilisé tel quel par le Worker et par le banc node. |
| `js/exports.js` | GeoJSON, CSV pour Excel (« ; », UTF-8 avec BOM), KML, modèle de courrier aux riverains. |
| `donnees/arretes.json` | Base consolidée des arrêtés, un enregistrement par département. |
| `outils/consolider_arretes.py` | Reconstruit `arretes.json` depuis les fiches de lecture des arrêtés. |
| `outils/banc-node.mjs` | Banc d'essai sous node. |
| `lib/` | Bibliothèques figées : geos-wasm 3.1.1 (GEOS 3.13.0, LGPL 2.1), proj4js 2.23.0 (MIT, réempaqueté en module ES par esbuild), Leaflet 1.9.4 (BSD-2). Aucun CDN. |

## Les sources

| Donnée | Service | Licence |
|---|---|---|
| Contour de la commune | WFS `BDTOPO_V3:commune` (secours : API Géo) | Licence Ouverte 2.0 |
| Zone soumise | WFS `DEBROUSSAILLEMENT:debroussaillement`, `zonage=2` (massifs + 200 m) ; secours : BD Forêt v2 + 200 m | Licence Ouverte 2.0 (à confirmer sur cartes.gouv.fr avant mise en ligne) |
| Voies | WFS `BDTOPO_V3:troncon_de_route`, `BDTOPO_V3:troncon_de_voie_ferree` | Licence Ouverte 2.0 |
| Cadastre | WFS `CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle` | Licence Ouverte 2.0 |
| Rayons des 50 m | WFS bêta `IGNF_DEBROUSSAILLEMENT-ZONES-OLD:_zones_a_debroussailler` ; secours : `BDTOPO_V3:batiment` | Licence Ouverte 2.0 |
| Zones U du PLU | API Carto `apicarto.ign.fr/api/gpu/zone-urba` | Licence Ouverte 2.0 |
| Fond de carte | WMTS Plan IGN, photographies aériennes, cadastre (Géoplateforme) | Licence Ouverte 2.0 |
| Largeurs | Arrêtés préfectoraux (fiches de lecture de l'équipe, 9/12/2026) | actes publics |

Tous ces services répondent avec CORS et sans clé. Volume pour une commune : environ 10 Mo compressés.

## Le calcul (règles R1 à R17 du cadre juridique)

1. **R1** : un département non soumis arrête tout (message « vérifier un PPRIF »). Un département soumis en partie ne
   se calcule que si la commune est dans le zonage de l'IGN.
2. **R3** : zone soumise = zonage 2 de l'IGN, d'abord découpé sur l'emprise de la commune (`GEOSClipByRect` : le
   polygone du département est géant), puis sur son contour.
3. **R4** : chaque tronçon reçoit une catégorie et un gestionnaire présumé (BD TOPO : classement, gestionnaire, nature,
   accès). Bande = demi-largeur de chaussée + accotement (option) + largeur de l'arrêté, de part et d'autre, **plafonnée
   à 20 m** ; chaussée retirée ; une bande par catégorie et par gestionnaire ; ∩ zone soumise.
4. **Partage public / parcelles** : hors parcelles = domaine public. Un trou du cadastre (≥ 100 m²) qui ne touche aucune
   voie est « à identifier » (**R15**) ; sinon la surface va au gestionnaire de la voie la plus proche.
5. **Sur chaque parcelle** :
   - zone U du PLU : tout au propriétaire (**R8**) ;
   - là où le rayon des constructions du propriétaire lui-même couvre la bande : au propriétaire (**R13**, lecture
     « point par point ») ; de même pour une voie privée présumée qui traverse la parcelle ;
   - là où seule la voie oblige : au gestionnaire de la voie (**R11**) ;
   - là où la voie et le rayon d'un voisin se superposent sur le terrain d'un tiers non tenu, ou deux voies : chaque
     cellule d'une **grille de 2 m** va à l'origine la plus proche — bord de chaussée pour la voie, parcelle d'origine
     pour la construction (**R14**). Les surfaces sont celles de la pièce exacte, réparties au prorata des cellules.
6. Le calcul se fait par **tuiles de 500 m** (avancement affiché, opérations locales rapides).

## Chiffres de contrôle (9 décembre 2026)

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
- **Largeurs** : notre lecture des arrêtés, avec sa confiance ; 24 départements soumis n'ont aucune largeur connue (sites
  des préfectures inaccessibles). Plusieurs valeurs par catégorie (aléa, sensibilité, schéma agréé) : la première sous
  20 m est retenue, les autres sont proposées. Les bandes supplémentaires (L134-10 al. 3) et les études de modulation
  (L134-13) ne sont pas calculées.
- **BD TOPO** : largeur de chaussée absente sur plus de la moitié des tronçons (valeurs par défaut réglables) ;
  gestionnaire connu pour les seules routes classées ; voie communale et chemin rural non distingués (revêtue =
  communale, chemin ou empierrée = chemin rural : déductions).
- **« Voie dans une parcelle = privée »** : déduction (deux des trois points de l'axe dans une parcelle), faussée par le
  calage BD TOPO / cadastre et les chemins ruraux cadastrés. Option désactivable.
- **Référence de mesure** : l'emprise réelle n'est pas connue ; la bande part du bord de chaussée (+ accotement).
- **Constructions** : couche bêta de l'IGN (50 m) pour la commune seule ; les rayons des maisons des communes voisines
  ne sont pas pris. En secours, bâtiments BD TOPO non légers. Chantiers, campings, Seveso, lignes électriques (R10) non
  traités. ZAC, lotissements, AFU inconnus : seules les zones U.
- **Propriétaires** inconnus (fichiers fonciers non ouverts) : « même propriétaire » = même parcelle (pas d'unité
  foncière, I3) ; refus d'accès (L131-12) non connus.
- **Grille de 2 m** pour le partage au plus proche ; les égalités à 0,5 m près ne sont pas marquées « à partager ».
- Pour la part des propriétaires, la catégorie de voie du tableau croisé est celle de la voie principale qui longe la
  parcelle.
- Outre-mer non traité (projection Lambert-93).

## Mettre à jour `arretes.json`

1. Corriger ou compléter les fiches de lecture (`groupe-1/2/3.json` du dossier de l'équipe) : `soumis`, `arrete`,
   `voies` (`categorie`, `largeur_m`, `mesure_depuis`, `citation`), `rayon_constructions_m`, `confiance`. **Une
   largeur inconnue reste `null`.**
2. Lancer `python3 outils/consolider_arretes.py [groupe-1.json groupe-2.json groupe-3.json [sortie]]`. Sans argument, il
   lit le dossier de l'équipe et écrit `donnees/arretes.json`. Il affiche les départements soumis sans largeur.
3. Les valeurs saisies par les utilisateurs restent dans leur navigateur et passent devant celles de la base ; ils
   peuvent les exporter en JSON pour nous les envoyer.

## Le greffer au site InfraBox

- Le dossier est déjà sous `site/modules/debroussaillement/` : Netlify le sert en statique (adresse `/modules/debroussaillement/`). Le greffer revient à y mener depuis la page du site.
  Chemins tous relatifs ; aucun appel à un serveur InfraBox.
- Lien depuis la page d'accueil, avec `#insee=<code>` pour ouvrir une commune déjà choisie (même recherche de commune
  que le site).
- En-têtes : autoriser `data.geopf.fr`, `apicarto.ign.fr`, `geo.api.gouv.fr` en `connect-src` et `img-src` si une
  politique de sécurité de contenu est ajoutée ; `worker-src 'self'`.
- À décider : la mise en cache du zonage départemental (identique pour toutes les communes) ; un précalcul par
  département pour l'accueil (DONNEES.md, § 5) ; confirmer la licence du zonage des OLD.
