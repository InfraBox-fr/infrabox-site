# Mouvements de terrain (prototype)

Compare deux relevés du terrain faits par l'IGN et montre où la hauteur a changé. C'est une aide à regarder sur place, pas une alerte.
La page n'est reliée ni à l'accueil ni au menu, et demande aux moteurs de recherche de ne pas la référencer.

## Ce que fait la page
1. **Commune.** Réponse immédiate : deux relevés, sur quelle part, ou la raison pour laquelle on ne peut pas comparer (`donnees/communes/`).
2. **Endroit touché.** Mesure dans le navigateur, sur 400 m de côté : 13 lectures à l'IGN, environ 2 Mo. 3 à 4 secondes sur une bonne connexion, jusqu'à une minute sur une ligne lente. Le calcul prend moins d'une seconde.
3. **Commune déjà mesurée.** Liste et carte tirées d'un fichier préparé (`donnees/mesures/`).
4. **Fiche.** Hauteur, surface, erreur possible, dates, photos avant et après, coupe, route proche, inventaires publics, qui prévenir.

## Les fichiers
| Fichier | Rôle |
|---|---|
| `js/ecart.mjs` | Le moteur de mesure. Copie d'un fichier tenu ailleurs : **ne pas le modifier ici** |
| `js/dates.mjs` | Dates des relevés par dalle d'un kilomètre, choix du carré |
| `js/lecture.mjs`, `js/png.mjs` | Lectures à l'IGN, une à la fois ; images de source et de distance |
| `js/mesure.mjs` | Du carré lu à la réponse : zones, « rien », refus ; endroits ; coupe |
| `js/taches.mjs`, `js/travailleur.mjs` | Les travaux longs, dans un fil à part |
| `js/commune.mjs` | Une commune déjà mesurée, mise à la même forme |
| `js/croisement.mjs` | Mouvements recensés et plans de prévention |
| `js/photos.mjs`, `js/coupe.mjs`, `js/carte.mjs` | Photos datées, coupe du terrain, carte |
| `js/textes.mjs` | Toutes les phrases |
| `js/app.mjs` | La page |
| `donnees/epreuve.json` | Ce que vaut la mesure : `{ date, phrases, a_confirmer, limites }`. Écrit par `poser-commune.mjs`, jamais à la main. Sans phrases, la page écrit « épreuve en cours » |

## Ajouter une commune mesurée
`node outils/terrain/poser-commune.mjs <fichier GeoJSON>` range le fichier dans `donnees/mesures/` et met à jour `index.json`. S'il contient les résultats de l'épreuve (`capacite`), ils remplacent ceux de `donnees/epreuve.json`, sauf s'ils sont plus anciens : la page affiche ces textes tels quels, sous « Ce que vaut cette mesure », pour toutes les communes. Une phrase propre à une commune (`ici`) reste dans son fichier et ne s'affiche que chez elle.
Il retire tout ce qui ne vient ni de l'ONF ni du Géoportail de l'urbanisme : la licence de la copie des mouvements du BRGM n'est pas confirmée, elle n'est donc jamais recopiée ici. La page l'interroge en direct, à l'ouverture d'une fiche.
Ce même `index.json` porte l'exemple guidé (`exemple` : commune, lieu, titre du lien) ; son texte est dans `js/textes.mjs` (`GUIDE`).

Les endroits sont rangés en cinq listes : contre une route ou son talus ; un mouvement y est déjà recensé ; sans cause connue ; sous les arbres, moins sûr ; la carte l'explique déjà (les deux dernières sont repliées). « Sous les arbres » vient du champ `confiance` du moteur : la moitié de la zone ou plus sous plus de 2 m de végétation. Son contraire, « bonne », veut seulement dire « pas sous les arbres » : ces endroits-là ne sont pas prouvés pour autant, et la page ne l'écrit jamais. Si la hauteur des arbres ne se lit pas, la mesure se fait quand même et la fiche dit qu'on ne le sait pas. La règle est `rang`, dans `js/mesure.mjs`.

## Refaire les données
`outils/terrain/preparer.py` fabrique `donnees/communes/` et `donnees/dalles/` à partir des fiches de l'IGN (voir l'en-tête du script).
Date des données : 25 décembre 2026. Le LiDAR HD avance : à refaire à chaque nouvelle publication.

## Essais
`node outils/essais-terrain.mjs`, sans réseau. Avec `--moteur <chemin>`, il vérifie aussi que `js/ecart.mjs` est identique à l'original.

## Limites
- Moins de 30 cm de haut ou de 50 m² : invisible. Falaises, eau, dessous de bâtiments : non comparés.
- Une hauteur qui change ne dit pas pourquoi. Travaux, dépôts et erreurs de mesure laissent la même trace.
- Pas d'outre-mer, ni de Géorisques en direct (un lien seulement). Les mouvements du BRGM viennent d'une copie publique de 2024.
- Une adresse `#insee=…&lieu=longitude,latitude` montre un endroit ; la mesure ne part que si l'on appuie. La page suit aussi l'adresse quand elle change sans rechargement.

## Sources
IGN, Licence Ouverte 2.0 : RGE ALTI, LiDAR HD, BD TOPO, BD ORTHO, registre parcellaire graphique. ONF (événements de montagne). BRGM, copie publique diffusée par Esri France : licence à confirmer avant toute mise en ligne. Géoportail de l'urbanisme.
