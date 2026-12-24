# Parcelles des personnes publiques

Un petit fichier par commune, toute la France, lu à la demande par la carte du domaine public
(`site/modules/aot/carte.html`). Les fichiers sont **hors Git** : une archive jointe à une release GitHub est
téléchargée, vérifiée (sha256) et extraite à chaque build de Netlify, comme les objets OpenStreetMap.

Source : DGFiP, « Fichiers des locaux et des parcelles des personnes morales », fichier des parcelles, situation au
1er janvier (Licence Ouverte 2.0) :
<https://data.economie.gouv.fr/explore/dataset/fichiers-des-locaux-et-des-parcelles-des-personnes-morales/>.

## Refaire les fichiers (une fois par an, quand la DGFiP publie le nouveau millésime)

1. **Télécharger à la main**, depuis la page de la source, les trois archives « parcelles » du millésime (départements
   1 à 30, 31 à 60, 61 à 976 ; environ 425 Mo) dans un dossier vide, et rien d'autre.
2. **Produire** (3 minutes, 200 Mo de mémoire, rien de décompressé sur le disque ; reprenable) :
   `python3 -I outils/parcelles_publiques/parcelles_publiques.py --archives ZIP --sortie SORTIE`
   Le programme s'arrête si l'en-tête du fichier a changé.
3. **Contrôler** les comptes par département (`SORTIE/index.json`) avec ceux du millésime précédent.
4. **Archiver** : `python3 -I outils/parcelles_publiques/parcelles_publiques.py --sortie SORTIE --archiver parcelles-publiques-2026.tar.gz`
   (écrit aussi le `.sha256`).
5. **Publier la release** `parcelles-publiques-2026` avec les deux fichiers ; mention : « Source : DGFiP, fichiers des
   parcelles des personnes morales, 1er janvier 2026, Licence Ouverte 2.0 ».
6. **Changer** `URL=` et `SHA256=` dans `outils/build/parcelles-publiques.source`, et l'année dans `carte.html`. Publier la
   release **avant** de déployer : sans elle, le build s'arrête (le site en ligne ne change pas).

Aperçu local : `bash outils/build/recuperer_parcelles_publiques.sh`, ou copier SORTIE dans
`site/donnees/parcelles-publiques/`. Essais : `node outils/essais-parcelles-publiques.mjs` et
`node outils/essais-noms-masques.mjs`.

## Ce qui est gardé

- **Les personnes publiques seulement** : commune, section de commune, intercommunalité et syndicat, département, région,
  État, autre établissement public (hôpital, lycée, chambre, office national…). La règle (`groupe_public`) lit le code de
  la forme juridique, puis la dénomination, qui passe devant quand elle est claire (« ETAT… » sous le code d'une commune).
- Sans numéro SIREN, le code ne suffit pas : le nom doit dire lui-même que le propriétaire est public.
- **Jamais** : personnes physiques, indivisions, successions, copropriétés, sociétés, offices HLM, associations foncières
  et syndicales, cultes, États étrangers.
- Aucun nom de personne : « MAIRIE DE … PAR M … » est coupé avant la personne ; un prénom et un nom seuls sont écartés,
  même avec un SIREN. La reconnaissance des noms vient de `site/modules/debroussaillement/outils/personnes_morales.py`.
  À chaque millésime, relire à l'œil les dénominations nouvelles.
- Tous les droits sont gardés (propriétaire, gestionnaire, usufruitier…) ; la carte montre d'abord le propriétaire.
- Métropole de Lyon : groupe Intercommunalité. Collectivités de Corse, de Martinique, de Guyane et d'Alsace : groupe
  Département. Ville de Paris : groupe Commune.

Le format des fichiers est décrit en tête de `parcelles_publiques.py`.
