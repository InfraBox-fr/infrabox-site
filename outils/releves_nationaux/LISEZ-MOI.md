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
```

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
