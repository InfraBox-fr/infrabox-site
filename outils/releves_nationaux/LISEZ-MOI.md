# Relevés nationaux : comptes OpenStreetMap et couverture Panoramax par commune

Ces scripts produisent `site/donnees/communes/<dep>.json` et `resume.json`. La page les lit avant tout appel en direct
(étapes 2 et 3 du parcours « Les objets de ma commune »). À relancer chaque mois.

Python 3.10 ou plus, avec `pip install osmium shapely mapbox-vector-tile numpy`. `TRAVAIL` est un dossier hors du dépôt,
qui reçoit les extraits, le cache des tuiles et les résultats intermédiaires.

```sh
cd outils/releves_nationaux
python contours.py --travail $TRAVAIL                                    # contours Etalab 50 m (une fois par an)
python tuiles_panoramax.py --travail $TRAVAIL --plus-vieux-que 25        # environ 3 700 tuiles, 1 requête/s, ~1 h
python comptes_osm.py --travail $TRAVAIL --refaire                       # 27 extraits Geofabrik, un à la fois
python couverture_panoramax.py --travail $TRAVAIL
python assembler.py --travail $TRAVAIL --site ../../site
python objets_osm.py --travail $TRAVAIL --refaire                        # objets du bouton « Extraire », 27 extraits
```

Les objets ne vont pas dans Git : voir « Procédure mensuelle des objets » ci-dessous.

- **Reprise.** Chaque script reprend où il s'était arrêté : une tuile en cache n'est pas relue, une région déjà comptée
  est sautée (sauf avec `--refaire`).
- **Disque.** `comptes_osm.py` s'arrête si un téléchargement laisserait moins de 8 Go libres. Il efface chaque extrait
  après son comptage.
- **Fidélité au site.** Les sélecteurs reproduisent `INV_OBJETS` de `site/index.html`. Si on y change un sélecteur, il faut
  changer `objets_noeud`, `objets_way` et `objets_relation` dans `comptes_osm.py`. Le décodage des tuiles et les seuils
  sont des copies de `invLireGrille` et de `invNiveauCouverture`.
- **Différences avec Overpass.** Une way ou une relation compte dans une seule commune, celle de son barycentre. Le
  contour vient d'Etalab, pas de la limite d'OpenStreetMap.
- **Overpass.** On ne l'utilise jamais pour ce relevé.
- **Licences.** Les comptes sont © contributeurs OpenStreetMap, sous ODbL 1.0. Les photos sont de Panoramax (IGN et
  contributeurs). Les contours sont d'Etalab, sous Licence Ouverte.

## Objets pré-extraits (`objets_osm.py`)

Le bouton « Extraire & prévisualiser » lit d'abord `site/donnees/objets/<dep>/<insee>.json`, puis Overpass seulement si
le fichier manque, ne se lit pas, ou a été fait avec d'autres sélecteurs (empreinte par famille dans `_meta`).

- **Sélecteurs.** `SOUS_OBJETS` recopie `SUB_OBJECTS` de `site/index.html`, sous-objet par sous-objet et dans le même
  ordre (texte des sélecteurs compris). `node outils/essais-osm-pre-extrait.mjs` vérifie l'accord ; si on change
  `SUB_OBJECTS`, il faut changer `SOUS_OBJETS`, mettre à jour les empreintes de l'essai et refaire la pré-extraction (la
  page ignore d'elle-même les fichiers devenus faux).
- **Bois.** Les bois et forêts (surfaces) ne gardent que leur emprise : la page en fait un point, le centre de
  l'emprise, celui qu'elle calcule pour un élément d'Overpass. Les étiquettes restent. L'export perd la surface (contour
  du bois) : GEOMETRIE vaut « Point » et GEOMETRIE_WKT un POINT, au lieu d'un Polygon ou d'un MultiLineString en direct.
  Les résultats par région gardent les surfaces ; `--bois-surfaces` à l'assemblage les remet.
- **Format.** Un fichier par commune ; une famille de plus de 256 Ko (`--seuil-ko`) part dans `<insee>-<famille>.json`.
  Élément : `[masque, "n"|"w"|"r", id, étiquettes, géométrie]`, coordonnées en entiers de 1e-7 degré (une way en écarts
  successifs). Au plus 50 000 éléments par sous-objet (`--plafond`, le plafond de la page). Toutes les étiquettes sont
  gardées (`--etiquettes utiles` : seulement celles que la page lit, −7 % compressé).
- **Reprise et disque.** Comme `comptes_osm.py` : une région faite est sautée, marge de 8 Go, extrait effacé après usage.
  Environ 1,3 Go de mémoire pour PACA ; passer par `ressources.py`.
- **Différences avec Overpass.** Rattachement au barycentre (une way à cheval sur deux communes n'est que dans l'une),
  contours Etalab et non limites OSM, date de l'extrait Geofabrik (la veille), 50 000 premiers par identifiant et non
  dans l'ordre « qt » d'Overpass.

## Procédure mensuelle des objets (hors Git, archive au build Netlify)

`site/donnees/objets/` est dans `.gitignore`. Au build, `outils/build/recuperer_objets_osm.sh` télécharge l'archive dont
l'adresse et la somme sha256 sont dans `outils/build/objets-osm.source` (fichier versionné), la vérifie et l'extrait.
Une archive fausse ou absente fait échouer le build : le déploiement précédent reste en ligne. `OBJETS_OSM_FACULTATIF=1`
dans les variables de Netlify laisse partir le site sans les objets (la page passe alors par Overpass).

1. **Générer** (environ 2 h 10, 27 extraits ; ~2 Go de mémoire au plus, passer par `ressources.py`) :
   ```sh
   python objets_osm.py --travail $TRAVAIL --refaire
   python objets_osm.py --travail $TRAVAIL --assembler --sortie $TRAVAIL/objets-site   # dossier neuf (vide)
   ```
   Contrôle : le journal donne le nombre de communes (~34 875), de fichiers et les plus gros ; comparer quelques communes
   aux comptes de `site/donnees/communes/<dep>.json`.
2. **Archiver** (≈ 1 min) : `D=AAAA-MM-JJ` (date des données, celle de `_meta.date`)
   ```sh
   python objets_osm.py --travail $TRAVAIL --sortie $TRAVAIL/objets-site --archiver $TRAVAIL/objets-osm-$D.tar.gz
   ```
   Écrit `objets-osm-$D.tar.gz` (tar.gz : `tar` et `gzip` sont dans toute image de build) et `objets-osm-$D.tar.gz.sha256`.
3. **Publier la release** du dépôt public InfraBox-fr/infrabox-site, tag `osm-objets-$D`, avec les deux fichiers en pièces
   jointes (GitHub accepte jusqu'à 2 Go par pièce jointe) ; mention dans la description : « Données © contributeurs
   OpenStreetMap, ODbL 1.0 ».
4. **Changer l'adresse versionnée** : dans `outils/build/objets-osm.source`, `URL=` (adresse de la pièce jointe,
   `https://github.com/InfraBox-fr/infrabox-site/releases/download/osm-objets-$D/objets-osm-$D.tar.gz`) et `SHA256=`
   (première colonne du `.sha256`), puis commit et déploiement. Essai local possible :
   `OBJETS_OSM_DEST=/tmp/objets bash outils/build/recuperer_objets_osm.sh`.
5. **Garder** la release précédente quelques semaines (retour en arrière = remettre l'ancienne adresse), et effacer
   `$TRAVAIL/extraits` (déjà vide) ; `$TRAVAIL/objets` (≈ 1,7 Go) permet de réassembler sans retélécharger.
