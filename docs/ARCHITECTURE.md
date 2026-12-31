# Comment le site est fait, et pourquoi

Une page pour qui reprend une partie du site. Les règles de travail sont dans `CLAUDE.md`, le détail des décisions dans
`docs/COORDINATION-SITE.md`.

## L'idée

Un agent communal indique sa commune et voit tout ce qui existe pour elle, gratuitement. Il est pressé, pas informaticien, et souvent
sur son téléphone. Tout le reste en découle :

1. **La commune d'abord.** L'agent la donne une fois ; chaque page la reprend et ne la redemande pas.
2. **Une page, une action.** Le titre et la phrase du haut disent ce qu'on fait ici. Un seul bouton principal par bloc.
3. **Des listes, pas des murs de cartes.** Une ligne : un pictogramme, un nom, un nombre. Le détail s'ouvre à la demande.
4. **Le nombre annoncé est le nombre affiché.** S'il y a un filtre, le nombre le suit. Une rubrique vide se dit, elle ne s'ouvre pas pour rien.
5. **Rien d'inventé, tout est daté.** Chaque contenu porte sa source, un lien et la date où on l'a vérifié.
6. **Une panne extérieure ne casse pas la page.** Un message court dit ce qui manque, le reste continue de marcher.

## Les étages

| Étage | Où | À savoir |
|---|---|---|
| Accueil et rubriques | `site/index.html`, `site/accueil/`, `site/rubriques/rubriques.css` | Une seule page. L'adresse après `#` dit quelle rubrique est ouverte. |
| Outils | `site/modules/<outil>/` | Une page, un dossier et ses fichiers par outil. |
| Habillage commun | `site/commun/charte.css`, `charte.js` | Couleurs, boutons, listes, icônes, menu : pour toutes les pages. |
| Téléphone | `site/commun/mobile.*`, `site/mobile/` | S'ajoute par-dessus la même page : il n'y a pas de second site. |
| Données | `site/donnees/`, `site/accueil/donnees/`, `site/modules/*/donnees/` | Fabriquées à l'avance par `outils/`, servies comme de simples fichiers. |
| Serveur | `netlify/` | Le strict nécessaire : inscription, formulaire, compteur. |
| Essais | `outils/essais-*.mjs` | Un fichier par partie, sans rien à installer. |

Ni React, ni équivalent : du HTML, du CSS et du JavaScript lisibles tels quels. On n'ajoute pas de bibliothèque sans une bonne raison.
Tailwind est compilé à la mise en ligne : une classe se trouve seulement si elle est écrite en entier, jamais par morceaux.

## Les principes de code

- **Le contenu d'un côté, l'affichage de l'autre.** Un guide est une fiche dans un tableau (`GUIDES_LIBRARY`) ; une fonction
  (`guideCard`) dessine toutes les fiches. Ajouter un guide ne demande aucune mise en page.
- **Une information écrite une seule fois.** Les nombres se calculent depuis les tableaux, jamais à la main.
- **Les contenus se répondent.** Un parcours « Je dois… » cite ses guides, son mémo, son modèle et son échéance par leur `id`. Un `id`
  publié ne change plus : des liens déjà partagés s'en servent.
- **Les calculs à part de l'écran**, dans un fichier qui s'essaie sans navigateur (`site/accueil/accueil-calcul.mjs`, par exemple).
- **Un texte venu d'ailleurs est nettoyé** avant d'être affiché (`escHtml`).
- **Un défaut corrigé reçoit son essai**, pour ne pas revenir.

## L'habillage

- Fond nuit en haut (où je suis, ce que ça coûte), blanc dessous (ce que je fais), jaune pour une seule chose par écran, bleu ciel pour
  ce qui se clique. Les couleurs sont des variables `--ch-…` : ne pas en écrire d'autres.
- Prendre d'abord les éléments prêts : `.ch-bandeau`, `.ch-liste` et `.ch-rang`, `.ch-bloc`, `.ch-b1` `.ch-b2` `.ch-b3` (trois boutons, pas
  plus), `.ch-choix`, `.ch-champ`, `.ch-encadre`. Ensuite seulement, une classe `rb-…` dans `rubriques.css`.
- Icônes : `InfraCarto.icone(nom)` et `InfraCarto.tuile(nom)`, dessinées dans `charte.js`. Le mot est toujours écrit à côté.
- Texte de 15 ou 16 px, boutons d'au moins 44 px de haut, le clavier suffit pour tout faire.
- Téléphone : jusqu'à 640 px. Une colonne, pas de défilement de côté, les filtres dans une feuille qui monte du bas.

## La Documentation

Neuf rubriques, un tableau chacune : `GUIDES_LIBRARY`, `PARCOURS`, `ECHEANCES`, `CALENDRIER`, `MODELES`, `MEMOS_ENTRETIEN`, `DIAGNOSTIC`,
`GLOSSAIRE`, `INNOVATIONS`. Le filtre « Famille » (éclairage, arbres, ponts…) et la recherche valent pour toutes.

Trois endroits la lisent aussi : l'accueil (les nombres par rubrique), la recherche du site, et le téléphone (la liste des rubriques).
Après un changement de forme, contrôler les trois.

**Premier pas conseillé** : elle est encore dans `index.html`, alors que chaque outil a son dossier. La sortir dans le sien, dans une
pull request à part et sans rien changer à l'écran, évite de se gêner ensuite. Des essais lisent ces tableaux dans `index.html` : les
adapter en même temps.
