# Site InfraCarto : consignes pour toute IA qui modifie ce dépôt

Site public et gratuit pour les agents des communes, qui ne sont pas informaticiens. Il est partagé entre **Matthieu** et
**Alix**, chacun avec son assistant. Tu réponds et tu écris en français. Le dépôt est **public**.

## Qui fait quoi

- **Matthieu** décide de toutes les évolutions du site : nouvelles pages, nouveaux outils, présentation, parcours, règles.
- **Alix** corrige les bugs partout, et **retravaille la rubrique Documentation** (31/12/2026).
- Documentation, dans `site/index.html` : entre les balises `DOCUMENTATION:DEBUT` et `DOCUMENTATION:FIN` (la page, puis le
  code). Pour tout autre assistant que celui d'Alix : n'y touche pas sans son accord.
- Restent à Matthieu : ce qui est entre `INVENTAIRE:DEBUT` et `INVENTAIRE:FIN`, `netlify/`, `netlify.toml`, `package.json`. Un bug
  à cet endroit : ouvre la pull request, dis-le dans son texte, et attends son accord pour la fusionner.
- `site/commun/` et `site/accueil/` servent à toutes les pages : une correction y est possible, mais contrôle plusieurs pages et
  signale-la dans la pull request.
- Une demande contredit ce fichier ou `docs/COORDINATION-SITE.md` : arrête-toi et pose la question.

## À chaque changement

1. Pars de la dernière version : `git fetch`, puis une branche neuve depuis `origin/main`. Regarde les pull requests
   ouvertes (`gh pr list`) : si l'une touche aux mêmes lignes, préviens avant de commencer.
2. Reste petit et ciblé. Ne « nettoie » pas, ne réécris pas et ne mets pas en forme ce qu'on ne t'a pas demandé.
3. Lance tous les essais : `for f in outils/essais-*.mjs site/modules/debroussaillement/outils/essais.mjs; do node "$f" || echo "ÉCHEC $f"; done`
   Sur Mac, `essais-recuperer-objets.mjs` échoue à cause du `curl` d'Apple : c'est connu. Corrige le code, jamais
   l'essai pour le faire passer.
4. Regarde le résultat à l'écran, sur ordinateur **et** en 375 pixels de large. Ajoute `?sans-compter` à l'adresse, pour ne
   pas fausser le compteur de visites.
5. Ouvre une pull request qui dit ce que l'agent communal voit changer. `main` refuse tout envoi direct.
6. **Demande l'accord de la personne avec qui tu travailles avant chaque fusion** : fusionner dans `main` met le site en
   ligne une minute plus tard. Une refonte de la Documentation se montre aussi à Matthieu, sur l'aperçu, avant d'être fusionnée.
7. Après la fusion, vérifie la page sur le site en ligne.

Chaque mise en ligne consomme des crédits Netlify, les aperçus sont gratuits : réunis plusieurs corrections dans une pull
request. Pour un changement qui ne touche pas au site (documents, essais), ajoute `[skip netlify]` au titre de la fusion.

## Dans le contenu

- **Aucun secret, aucune adresse électronique, aucun nom de personne physique**, ni dans le code, ni dans les données, ni dans
  les messages de commit. Les clés se règlent dans Netlify, par les fondateurs.
- **Rien d'inventé** : une valeur absente s'écrit « Non renseigné », une date ou un texte officiel se vérifie à la source.
- Des mots courants, des phrases courtes : ni nom de champ, ni mot anglais, ni sigle sans explication.
- Un arrêté se dit « échu » ou « hors période », jamais « illégal », « caduc » ni « obsolète ». Les bandeaux « maquette, sans
  valeur juridique » restent en place.
- Documents des autres : un lien vers la page de l'éditeur. Ne recopie ni leur texte, ni leurs images, ni leurs schémas.
- **Licences séparées** : un fichier InfraCarto ne contient rien d'OpenStreetMap, et inversement. Chaque carte cite ses sources.
- Le site reste minimaliste. Couleurs, boutons, icônes : ceux de `site/commun/charte.css` et `charte.js`.

## Repères

- `site/index.html` : accueil, Données, Documentation, Applications. `site/modules/` : un dossier par outil.
- **Fabriqués par des scripts de `outils/`, jamais corrigés à la main** : `site/inventaire-pertuis.csv`, `site/inventaires/`,
  `site/donnees/`, `site/accueil/donnees/`, `site/modules/*/donnees/`.
- Documentation : l'accueil et le téléphone lisent les tableaux (`GUIDES_LIBRARY`, `PARCOURS`, `ECHEANCES`, `MODELES`,
  `GLOSSAIRE`…) et les noms des onglets ; garde leurs noms, ou corrige aussi `site/accueil/accueil-calcul.mjs` et `site/mobile/`. Les
  adresses `#pilier-ressources/<type>/<id>` sont déjà partagées : elles doivent continuer de marcher.
- Voir le site en local : `python3 -m http.server --bind 127.0.0.1 --directory site`.
- **Avant de créer ou de refondre une page : `docs/ARCHITECTURE.md`** (une page : l'idée du site, ses étages, ses principes).
- Le détail : `docs/COORDINATION-SITE.md` (décisions, zones) et `docs/PROCEDURE.md` (git, pas à pas).
