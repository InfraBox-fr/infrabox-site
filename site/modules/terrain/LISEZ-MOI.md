# Mouvements de terrain (à l'essai)

On touche un endroit : la page dit si la hauteur du terrain a changé entre deux relevés de l'IGN, et de combien. C'est une aide à regarder sur place, pas une alerte.
La page est en service depuis le 26 décembre 2026, avec la mention « à l'essai ».

## Ce que le public voit
Une seule règle, `visibleDuPublic` dans `js/public.mjs`, sert à la page et aux outils qui préparent les fichiers.
- **Montré** : ce qui touche une route classée, ou une rue ou un chemin dont l'axe n'est pas chez un particulier ; ce qui est pour moitié au moins sur le domaine public ou sur une parcelle d'une personne publique ; le lit d'une rivière de l'État.
- **Pas montré** : tout le reste. La page n'en donne que le nombre. Près d'un bâtiment, la règle est plus stricte ; et dans le doute, on ne montre pas : cadastre muet, vide ou coupé, rivière dont on ne sait pas si elle est à l'État.
- **Cours d'eau.** Les petits et les rivières ordinaires appartiennent en général aux riverains : au bord ou dans leur lit, rien n'est montré à ce titre. Deux seulement sont tenues pour domaine de l'État, `RIVIERES` : la Durance (Bouches-du-Rhône et Vaucluse) et l'Arve en aval de Passy. Ne pas en ajouter sans avoir lu le texte qui le dit.
- Le cadastre dit où sont les parcelles, la liste de la DGFiP lesquelles sont à une personne publique. C'est une supposition, pas une preuve de propriété.
- **Un endroit que l'on touche soi-même** est toujours mesuré et montré, à cette personne seulement : la fiche n'a pas de bouton « Copier le lien » et l'adresse de la page reste celle de la commune. Le doigt peut tomber à 10 m près.
- **Un lien** ne montre jamais que ce que le public voit. S'il vise un terrain privé (adresse écrite à la main), la page mesure, donne le nombre d'endroits non montrés et invite à toucher soi-même. Pourquoi : un lien circule, et celui qui l'ouvre n'a pas choisi l'endroit. La position de l'appareil n'entre pas non plus dans l'adresse.
- Ce que cela ne fait pas : les relevés de l'IGN sont publics, et le calcul se fait dans le navigateur. Une personne décidée peut toujours mesurer le terrain d'un autre, ici en le touchant, ailleurs avec les mêmes données. La règle évite de publier des listes et des liens, elle ne protège pas un secret.

## Ce que fait la page
1. **Commune.** Réponse immédiate : deux relevés, sur quelle part, ou la raison pour laquelle on ne peut pas comparer (`donnees/communes/`).
2. **Endroit touché.** Mesure dans le navigateur, sur 400 m de côté : 14 lectures à l'IGN (la dernière est le cadastre), environ 2 Mo. 3 à 4 secondes sur une bonne connexion, jusqu'à une minute sur une ligne lente. Le calcul prend moins d'une seconde.
3. **Commune déjà mesurée.** Liste et carte tirées d'un fichier préparé (`donnees/mesures/`), qui ne contient que ce que le public voit ; `reserves` y donne le nombre des autres endroits.
4. **Fiche.** Hauteur, surface, erreur possible, dates, photos avant et après, coupe, route proche, inventaires publics, qui prévenir. Un lien ou un toucher dans une zone ouvre la fiche de cette zone ; les autres zones du même endroit sont sous « Au même endroit ».
5. **Depuis le relevé laser, d'après les photos.** Seulement pour une commune qui a un second fichier : deux boutons en haut du panneau, « deux relevés laser » ou « d'après les photos ». La seconde vue montre les creux : des endroits dégagés où le terrain a baissé d'au moins 1 m sur au moins 100 m².

## Les fichiers
| Fichier | Rôle |
|---|---|
| `js/ecart.mjs` | Le moteur de mesure. Copie d'un fichier tenu ailleurs : **ne pas le modifier ici** |
| `js/dates.mjs` | Dates des relevés par dalle d'un kilomètre, choix du carré |
| `js/lecture.mjs`, `js/png.mjs` | Lectures à l'IGN, une à la fois ; images de source et de distance |
| `js/mesure.mjs` | Du carré lu à la réponse : zones, « rien », refus ; endroits ; coupe |
| `js/public.mjs` | Ce que le public voit : la règle, ses nombres (`REGLE`) et ses rivières (`RIVIERES`) |
| `js/taches.mjs`, `js/travailleur.mjs` | Les travaux longs, dans un fil à part |
| `js/commune.mjs` | Une commune déjà mesurée, mise à la même forme |
| `js/creux.mjs` | Les creux d'une commune : lecture du second fichier, rangement |
| `js/croisement.mjs` | Mouvements recensés et plans de prévention |
| `js/georisques.mjs` | Mouvements recensés, lus en direct à Géorisques autour du lieu ; calendrier et phrases de fermeture |
| `js/photos.mjs`, `js/coupe.mjs`, `js/carte.mjs` | Photos datées, coupe du terrain, carte |
| `js/textes.mjs` | Toutes les phrases |
| `js/app.mjs` | La page |
| `donnees/epreuve.json` | Ce que vaut la mesure : `{ date, phrases, a_confirmer, limites }`. Écrit par `poser-commune.mjs`, jamais à la main. Sans phrases, la page écrit « épreuve en cours » |

## Ajouter une commune mesurée
D'abord ce qu'il y a autour des zones, lu à l'IGN en quelques minutes : `node outils/terrain/alentours.mjs <fichier GeoJSON> <parcelles publiques de la commune> <sortie>`. La sortie est grosse et reste hors du dépôt.
Puis `node outils/terrain/poser-commune.mjs <fichier GeoJSON> <sortie>`. L'outil applique la règle, écrit seulement les zones visibles du public, et refuse un fichier où il en resterait une autre, ou des alentours absents. Le fichier complet reste hors du dépôt : il est réservé à la commune. Un extrait des alentours est gardé dans `outils/terrain/jeux/`, sans aucun numéro de parcelle, pour que les essais refassent le tri sans réseau.
Il range le fichier dans `donnees/mesures/` et met à jour `index.json`. S'il contient les résultats de l'épreuve (`capacite`), ils remplacent ceux de `donnees/epreuve.json`, sauf s'ils sont plus anciens : la page affiche ces textes tels quels, sous « Ce que vaut cette mesure », pour toutes les communes. Une phrase propre à une commune (`ici`) reste dans son fichier et ne s'affiche que chez elle.
Il retire tout ce qui ne vient ni de l'ONF ni du Géoportail de l'urbanisme : la copie des mouvements du BRGM est sous une licence (ODbL) qui s'étendrait à nos fichiers, elle n'est donc jamais recopiée ici. La page l'interroge en direct, à l'ouverture d'une fiche.
Ce même `index.json` porte l'exemple guidé (`exemple` : commune, lieu, titre du lien) ; son texte est dans `js/textes.mjs` (`GUIDE`).

## Ajouter les creux d'une commune
`node outils/terrain/poser-photos.mjs <fichier GeoJSON> <alentours> [--relectures 2] [--hors-ligne 12,34]`, après `poser-commune.mjs`. La même règle s'applique. Il écrit `donnees/mesures/<code>-photos.json` et le signale dans `index.json` (`photos`). Pour retirer cette vue : effacer ce fichier et la ligne `photos`.
- Chaque creux porte un `verdict`, donné en regardant les photos avant la mise en ligne : `sol` (sol creusé ou emporté), `tas` (tas enlevé ou déplacé), `doute`, `erreur`. La relecture est faite par un programme, pas par une personne ni sur place : la page l'écrit. Avec `--relectures 2`, elle écrit « deux programmes » : à n'employer que si le second a tout relu sans connaître les réponses du premier. Les verdicts affichés restent ceux du premier. Deux programmes d'accord peuvent se tromper ensemble : la page ne dit jamais que c'est sûr.
- Sur la carte et dans les listes : `sol`, `tas`, `doute`, du plus gros volume au plus petit. La première phrase de `description` sert de titre. Les `erreur` ne donnent qu'un nombre et leurs raisons : ni contour, ni centre, ni description dans le fichier publié.
- Un creux dont la description parle de maison, de jardin ou de piscine n'est jamais publié, même si la règle le laissait passer. `--hors-ligne` en écarte d'autres, par leur numéro. Tous comptent dans `reserves`.
- `capacite` : les textes de « Ce que vaut cette mesure » pour cette vue seulement. Ils restent dans ce fichier, avec `photos.note`, qui dit ce qu'il faut savoir des dates de photo. Chaque creux peut avoir sa propre dernière photo (`photo_derniere`).
- Le script ne garde qu'une liste fermée de champs. Il s'arrête sur un texte qui parle d'alerte, de danger ou de glissement détecté, ou qui donne une adresse d'habitation.
- La photo d'avant doit être plus ancienne que le relevé laser. La couche `ORTHOPHOTOS2021-2023` montre la dernière des photos de ces trois années, parfois prise après : préférer la couche d'une seule année.

## Les listes
Les endroits sont rangés en cinq listes : contre une route ou son talus ; un mouvement y est déjà recensé ; sans cause connue ; sous les arbres, moins sûr ; la carte l'explique déjà (les deux dernières sont repliées). « Sous les arbres » vient du champ `confiance` du moteur : la moitié de la zone ou plus sous plus de 2 m de végétation. Son contraire, « bonne », veut seulement dire « pas sous les arbres » : ces endroits-là ne sont pas prouvés pour autant, et la page ne l'écrit jamais. Si la hauteur des arbres ne se lit pas, la mesure se fait quand même et la fiche dit qu'on ne le sait pas. La règle est `rang`, dans `js/mesure.mjs`.

## Refaire les données
`outils/terrain/preparer.py` fabrique `donnees/communes/` et `donnees/dalles/` à partir des fiches de l'IGN (voir l'en-tête du script).
Date des données : 25 décembre 2026. Le LiDAR HD avance : à refaire à chaque nouvelle publication.

## Géorisques
Branché le 28 décembre 2026. Conditions lues ce jour-là (www.georisques.gouv.fr/cgu) : Licence Ouverte 2.0, interface comprise, en citant la source et la date ; la fiche les écrit. Limite annoncée : 1 000 demandes par minute et par visiteur.
La demande part d'un point et d'un rayon, jamais d'un code de commune : un arrondissement de Marseille répond « zéro » quand la ville en compte 226. Une date n'est écrite qu'aussi précise que la base la donne.
Fermé ou muet, le service est remplacé par la copie publique de 2024 et la fiche le dit ; une réponse inattendue n'est jamais lue comme « rien de recensé ». Les fermetures annoncées sont dans `FERMETURES`. Pour revérifier le format : `node outils/terrain/voir-georisques.mjs`. Pour débrancher : `BRANCHE` à `false` dans `js/georisques.mjs`.

## Essais
`node outils/essais-terrain.mjs`, sans réseau. Avec `--moteur <chemin>`, il vérifie aussi que `js/ecart.mjs` est identique à l'original. La règle du public est rejouée sur chaque zone de chaque fichier publié.

## Limites
- Moins de 30 cm de haut ou de 50 m² : invisible. Falaises, eau, dessous de bâtiments : non comparés.
- Une hauteur qui change ne dit pas pourquoi. Travaux, dépôts et erreurs de mesure laissent la même trace.
- Pas d'outre-mer. Quand Géorisques est fermé, les mouvements du BRGM viennent d'une copie publique de 2024.
- Une adresse `#insee=…&lieu=longitude,latitude` montre un endroit ; la mesure ne part que si l'on appuie. Avec `&vue=photos`, elle ouvre la vue des creux. La page suit aussi l'adresse quand elle change sans rechargement.
- Pas de coupe dans la fiche d'un creux : arbres, toits et véhicules font des bosses dans la surface tirée des photos.

## Sources
IGN, Licence Ouverte 2.0 : RGE ALTI, LiDAR HD, BD TOPO, BD ORTHO, Plan IGN, Parcellaire Express (cadastre), registre parcellaire graphique. DGFiP, parcelles des personnes morales, Licence Ouverte 2.0. ONF, événements de montagne, Licence Ouverte 2.0. BRGM, base des mouvements de terrain : copie de 2024 diffusée par Esri France sous licence ODbL, consultée en direct et jamais recopiée. Géoportail de l'urbanisme : conditions à relire à la source.
