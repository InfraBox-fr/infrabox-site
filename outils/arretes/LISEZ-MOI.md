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
# Bouc-Bel-Air (13015) et Salon-de-Provence (13103) : la page suit désormais tout DiaLog (ci-dessous) ; ces deux relevés
# servent encore à la rédaction d'arrêtés et de repli. DiaLog (Métropole Aix-Marseille-Provence)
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

## Tout DiaLog, en une commande

```sh
# venv avec shapely et numpy ; quelques minutes si DiaLog rend son export DATEX, une vingtaine s'il faut le JSON page par page
~/Developer/infrabox-releves/venv/bin/python outils/arretes/releve_dialog.py --site . --travail /tmp/dialog \
  --archive /tmp/dialog/arretes-dialog-AAAA-MM-JJ.tar.gz
node outils/essais-arretes-dialog.mjs
```

`--jour AAAA-MM-JJ --sans-telechargement` refait les fichiers à partir des exports déjà téléchargés ; `--detail json` évite le
DATEX, que le serveur coupait le 25/12/2026. Ensuite : joindre l'archive à une publication GitHub (étiquette
`arretes-dialog-AAAA-MM-JJ`), **puis** changer `URL` et `SHA256` dans `outils/build/arretes-dialog.source`. Dans cet ordre :
la construction du site échoue si l'archive n'est pas encore en ligne. Un relevé par semaine suffit ; la page dit sa date.

À relire à chaque relevé : la ligne « retraits par la garde des noms », et un tirage de textes (`dialog_noms.py` décide de ce
qui se publie).

## Fichiers

| Fichier | Rôle |
|---|---|
| `releve.py` | Le programme : lecteurs, lecture, fiabilité, rattachement, garde, écriture. |
| `extraction.py` | Les règles d'extraction (n°, type, dates, 12 familles de mesures, valeurs, voies, tronçons, abrogations, filtre hors voirie). |
| `ocr.py` | Apple Vision (`ocrmac`) et Tesseract (commande `tesseract`, sortie TSV) derrière une même interface ; mise en lignes avec leurs boîtes. |
| `sources.py` | Réseau poli et lecteurs : DiaLog, DOCman, page de liens, Litteralis (éteint). |
| `referentiels.py` | BD TOPO (WFS de l'IGN, classement et part en agglomération) et géocodeur de la Géoplateforme. |
| `personnes.py` | Garde des données personnelles, même motif que la page. |
| `tests/test_releve.py`, `tests/test_reseaux.py`, `tests/test_dialog.py` | Essais sans réseau. |
| `releve_dialog.py` | Tout DiaLog : téléchargement, fichiers par commune et par organisation, index, archive. |
| `dialog_lecture.py`, `dialog_noms.py`, `dialog_territoires.py` | Ses trois parties : lecture des exports, textes publiables, rattachement aux communes par la géométrie. |
| `releve_reseaux_dialog.py` | Ancien relevé de douze réseaux ; remplacé par `releve_dialog.py`, qui en garde les fonctions de tracé. |
| `decoupe_reseau.py` | Découpe un gros réseau (tête, paquets de tracés, échus) ; `--donnees` pour redécouper en place. |
| `rattacher.py`, `pr.py` | Référencement linéaire par PR sur la BD TOPO (« brique PR ») : réseaux, planning DIRMED, RD citées par PR dans les arrêtés communaux. |
| `planning.py`, `archiver_planning.py`, `archiver_planning.sh` | Planning hebdomadaire de la DIR Méditerranée : lecture des PDF, archive, export `restrictions-dirmed.json`. |
| `releve_planning_hebdo.sh` | La tâche hebdomadaire complète : archive, export, branche `releve-planning-AAAA-MM-JJ`, PR non fusionnée. |
| `poli.py` | Client poli des outils des réseaux (robots.txt, `client-generique/1.0`, pas de 1,2 s). |

## RD citées par leurs PR (brique PR, 18/12/2026)

Un arrêté communal qui cite « RD 58 du PR 1+250 au PR 1+900 » est placé sur la portion visée, et non plus sur toute la
RD de la commune : `extraction.localisations_pr` lit la RD et ses PR (rien n'est lu si une autre route est citée entre
les deux, ou juste avant : « RD58j et RD7n dites : … »), `pr.placer` place le tronçon sur la BD TOPO (PR du
département, chaussée par chaussée ; un PR + distance qui sort de plus de 250 m de la section du PR est refusé).
Rattachement publié : « PR (BD TOPO) », trait plein. Non placée, la RD garde son rattachement par nom. `--sans-pr`
éteint la brique. Mesure du 18/12/2026 à Meyreuil : 15 localisations placées sur 16 lues, longueur tracée médiane
4 943 m → 20 m (journal de l'équipe, `reseaux/JOURNAL.md`).

## Réseaux DiaLog et restrictions programmées DIRMED

Cache de travail : `outils/arretes/travail/reseaux/` (ignoré par git, comme `outils/arretes/travail/`) (export DiaLog par catégorie dans `dialog/`, BD TOPO des PR dans `bdtopo/`).

```sh
python3 outils/arretes/releve_reseaux_dialog.py --site . --exclure 17750151700011   # ≈ 1 min, découpe incluse
python3 outils/arretes/decoupe_reseau.py --donnees site/modules/arretes/donnees    # redécouper sans relever
python3 outils/arretes/pr.py valider 13 --cache outils/arretes/travail/reseaux/bdtopo             # contrôle « un PR retiré »
```

**Tâche hebdomadaire** (planning DIRMED : la DIR ne garde que 8 semaines en ligne) : `releve_planning_hebdo.sh`.
Archive dans `~/Developer/infrabox-releves/arretes-dirmed/` (venv `~/Developer/infrabox-releves/venv`), export vers
le module, puis, si les restrictions ont changé (dates de passe non comptées) : branche `releve-planning-AAAA-MM-JJ`
depuis `origin/main` dans un worktree `~/Developer/infrabox-releves/site-planning-AAAA-MM-JJ`, essais du module,
commit des seuls `restrictions-dirmed.json` et `index.json`, push et PR **prête mais non fusionnée**. Sans changement :
rien de poussé, worktree retiré. `--a-blanc` : aucune écriture git, export dans un dossier temporaire et compte rendu ;
`--sans-passe` : pas de téléchargement. Codes de sortie dans l'en-tête du script ; journal `hebdo.log` de l'archive.
Le worktree d'une passe dont la PR est fusionnée se retire avec `git worktree remove`.

## Règles réseau

`User-Agent: client-generique/1.0` ; robots.txt lu et respecté ; 2 s au moins entre deux requêtes vers un même site de
mairie (1 s pour la Géoplateforme) ; un refus d'accès est compté en erreur, jamais contourné ;
`api-adresse.data.gouv.fr` est refusé par le programme lui-même (son robots.txt interdit tout robot).

## Litteralis : éteint

Le lecteur du portail public Litteralis (Sogelink) existe mais ne tourne qu'avec `--litteralis-essai`, et écrit alors
dans le cache, jamais dans `site/`. Raison : voir « Litteralis » dans `site/modules/arretes/LISEZ-MOI.md`.
