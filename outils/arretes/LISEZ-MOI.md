# Relevé des arrêtés de voirie (module « Arrêtés de voirie »)

`releve.py` produit, pour une commune, les données que lit la page `site/modules/arretes/`. La page n'appelle jamais
les sites des mairies : le relevé se fait hors du navigateur, une fois par jour à la mise en ligne (seuls les nouveaux
documents sont lus, grâce au cache des champs).

Tout ce qui concerne le module (format des données, règles, coût mesuré par commune, limites) est dans
`site/modules/arretes/LISEZ-MOI.md`. Ici, seulement la façon de relancer.

## Installer

Python 3.10 ou plus. Dépendances : `pypdf` et `pypdfium2` (lecture et rendu des PDF), et selon le moteur d'OCR :
- `--ocr vision` (Mac seulement, pour le pilote) : `ocrmac` et `pillow` ;
- `--ocr tesseract` (serveur Linux, à la mise en ligne) : `pillow` et le paquet système `tesseract-ocr` avec la langue
  `tesseract-ocr-fra` ; **non installé ni mesuré sur le Mac du pilote** (voir `ocr.py`).
DiaLog seul ne demande aucune dépendance (bibliothèque standard).

```sh
python3 -m venv travail/venv && travail/venv/bin/pip install pypdf pypdfium2 ocrmac pillow pytest
```

(`travail/` est ignoré par git, comme dans `outils/infratrafic/`.)

## Relancer les communes pilotes

Depuis la racine du dépôt. `--cache` garde la BD TOPO de la commune, le géocodage, l'export DiaLog du jour et les
**champs** extraits de chaque document (jamais le texte) : une nouvelle passe ne relit que les nouveaux PDF. Pour
tout relire (nouvelle version des règles ou du moteur d'OCR), effacer `travail/cache/extraits/` et
`site/modules/arretes/donnees/extraits/<insee>/`.

```sh
PY=travail/venv/bin/python
# Pertuis (84089) : Joomla + DOCman, PDF en texte et scans
$PY outils/arretes/releve.py --commune 84089 --nom Pertuis --lecteur docman \
  --url https://www.ville-pertuis.fr/ma-mairie/reglementation/arretes-municipaux/ \
  --categories arretes-permanents:2022-01-01 arretes-temporaires:2026-10-01 --ocr vision \
  --perimetre "Arrêtés permanents publiés depuis le 1er janvier 2022 et temporaires publiés depuis le 1er octobre 2026 (rubrique « Arrêtés municipaux » du site de la ville)" \
  --cache travail/cache
# Meyreuil (13060) : page de liens vers des scans
$PY outils/arretes/releve.py --commune 13060 --nom Meyreuil --lecteur pagepdf \
  --url https://www.ville-meyreuil.fr/fr/demarches/arretes-municipaux-specifiques-travaux --motif "travaux-202[56]" --ocr vision \
  --perimetre "Arrêtés de travaux 2025-2026 publiés dans la rubrique « Arrêtés municipaux spécifiques travaux » du site de la ville" \
  --cache travail/cache
# Bouc-Bel-Air (13015) et Salon-de-Provence (13103) : DiaLog (Métropole Aix-Marseille-Provence)
$PY outils/arretes/releve.py --commune 13015 --nom Bouc-Bel-Air --lecteur dialog \
  --perimetre "Arrêtés publiés dans DiaLog dont l'emprise est dans la commune (tous statuts)" --cache travail/cache
$PY outils/arretes/releve.py --commune 13103 --nom Salon-de-Provence --lecteur dialog \
  --perimetre "Arrêtés publiés dans DiaLog dont l'emprise est dans la commune (tous statuts)" --cache travail/cache
```

Une commune qui publie à la fois sur son site et dans DiaLog : répéter `--lecteur` (`--lecteur dialog --lecteur docman`).
Après la passe, mettre à jour `ARRETES_COMMUNES_RELEVEES` dans `site/index.html` si une commune est ajoutée, puis
lancer les essais :

```sh
node outils/essais-arretes.mjs                       # états, 14 règles, données personnelles, format des fichiers
python3 -m pytest -q -p no:cacheprovider outils/arretes/tests   # extraction, garde des noms, TSV de Tesseract
```

## Fichiers

| Fichier | Rôle |
|---|---|
| `releve.py` | Le programme : lecteurs, lecture, fiabilité, rattachement, garde, écriture. |
| `extraction.py` | Les règles d'extraction (n°, type, dates, 12 familles de mesures, valeurs, voies, tronçons, abrogations, filtre hors voirie). |
| `ocr.py` | Apple Vision (`ocrmac`) et Tesseract (commande `tesseract`, sortie TSV) derrière une même interface ; mise en lignes avec leurs boîtes. |
| `sources.py` | Réseau poli et lecteurs : DiaLog, DOCman, page de liens, Litteralis (éteint). |
| `referentiels.py` | BD TOPO (WFS de l'IGN, classement et part en agglomération) et géocodeur de la Géoplateforme. |
| `personnes.py` | Garde des données personnelles, même motif que la page. |
| `tests/test_releve.py` | Essais sans réseau. |

## Règles réseau

`User-Agent: client-generique/1.0` ; robots.txt lu et respecté ; 2 s au moins entre deux requêtes vers un même site de
mairie (1 s pour la Géoplateforme) ; un refus d'accès est compté en erreur, jamais contourné ;
`api-adresse.data.gouv.fr` est refusé par le programme lui-même (son robots.txt interdit tout robot).

## Litteralis : éteint

Le lecteur du portail public Litteralis (Sogelink) existe mais ne tourne qu'avec `--litteralis-essai`, et écrit alors
dans le cache, jamais dans `site/`. Raison : voir « Litteralis » dans `site/modules/arretes/LISEZ-MOI.md`.
