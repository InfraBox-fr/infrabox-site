# La voirie communale comptée par l'État

Dans la fiche d'une commune, sur l'accueil : « L'État compte 205,9 km de voirie communale chez vous (205,3 km en 2025).
Une erreur ? Signalez-la. » Le détail s'ouvre au toucher.

```sh
python3 outils/voirie_comptee/preparer.py --travail DOSSIER --annees 2025,2026 --relire   # 4 requêtes, 20 s
python3 outils/voirie_comptee/verifier.py                                                 # 30 communes au sort, relues à la source
node outils/essais-voirie-comptee.mjs
```

À refaire une fois par an, quand l'OFGL publie les dotations de l'année (en 2026 : le 24 août). Changer `--annees`, puis
regarder l'essai de la carte officielle : l'adresse de sa couche porte l'année (`DGF_2026-voirie-retenue-communes`).

- **Source.** Jeu « Dotations des communes - montants et critères » de data.ofgl.fr, produit par la Direction
  générale des collectivités locales (DGCL), variable « Longueur de voirie en mètres ». Le chiffre est recopié, jamais calculé.
- **Licence.** La fiche du jeu n'en indique pas ; les conditions du portail demandent de citer la source, ce que fait la
  ligne. Le site de la DGCL est sous Licence Ouverte 2.0. Centres des communes : geo.api.gouv.fr, Licence Ouverte 2.0.
- **Ce que le chiffre compte.** Les voies de la carte de l'IGN (BD TOPO) au 1er janvier de l'année : routes à une ou deux
  chaussées, bretelles et ronds-points, d'importance 3 à 5 ; ni autoroutes, ni nationales, ni départementales, ni chemins
  ruraux, ni routes empierrées (article R. 2334-8-1 du code général des collectivités territoriales). Les voies au
  classement non renseigné sont comptées. Une route à deux chaussées compte pour la moitié de ses deux traits.
- **À quoi il sert.** À répartir la dotation de solidarité rurale. En 2026, 13 communes seulement de 10 000 habitants ou plus
  touchent la part « voirie » de la fraction péréquation.
- **Avant 2025**, la longueur était celle déclarée par la commune : ne pas la comparer aux suivantes.
- **Contrôle de la source.** Les voies retenues sont aussi publiées par l'IGN (service WFS de data.geopf.fr, couches
  `DGF_<année>_:_voirie-retenue-communes`). Coupées au contour de la commune, elles redonnent la table à 1 m près pour
  16 communes sur 20 tirées au sort, à 1,4 % près dans le pire des cas ; à 0,05 % près à Paris, Lyon, Marseille,
  Strasbourg, Metz, Thionville, Mulhouse et Ajaccio.

## Pas de ligne, ou pas de comparaison

- **Pas de chiffre, pas de ligne**, jamais zéro : l'outre-mer (absent de la table) et dix très petites communes de métropole.
- **Écart de 10 % ou plus** entre les deux années (527 communes en 2026) : la phrase ne donne que la dernière année ; le
  détail garde les deux, avec la cause habituelle. Sur 40 de ces communes regardées une à une, 39 fois la carte de l'IGN a
  changé (route ajoutée, reclassée, passée au département), une fois la commune a changé de limites.
- **Communes séparées** : le chiffre d'avant ne vaut pas pour leur territoire d'aujourd'hui, il n'est montré nulle part.
  Liste à tenir dans `SANS_ANNEE_D_AVANT` (les cinq communes de l'ancienne Neussargues en Pinatelle, Cantal).
- **Communes nouvelles** : le chiffre de 2025 est déjà celui de la commune réunie.
