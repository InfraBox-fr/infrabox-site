# Relevé national des comptages de trafic (module InfraTrafic)

`releve.py` produit les données de trafic que lit la page du module InfraTrafic. La page n'appelle jamais les
sources : trois d'entre elles refusent le CORS, et le quota d'AVATAR (5 requêtes par minute) serait partagé entre
tous les usagers. **À relancer une fois par mois.**

Sortie dans `site/modules/infratrafic/donnees/` :

| Fichier | Contenu |
|---|---|
| `index.json` | Index national léger, une ligne par station (voir « Format ») |
| `sources.json` | Les sources : fournisseur, page, licence, mention à citer, date de collecte, état, comptes |
| `dep/<code>.json` | Pour chaque département (`01`… `95`, `2A`, `2B`), ce qu'il faut au moteur, rangé par source |

## Commande

Python 3.10 ou plus, bibliothèque standard seulement (rien à installer).

```sh
cd outils/infratrafic
python3 releve.py                                    # passe complète, sortie dans ../../site/modules/infratrafic/donnees
python3 releve.py --rapport <dossier>                # le rapport de contrôle ailleurs que dans travail/rapport
python3 releve.py --sans-avatar                      # les 56 sources paramétrées seules (≈ 5 min)
python3 releve.py --sans-profils                     # AVATAR sans profils horaires (TMJA seuls)
python3 releve.py --source cd34-comptages --source avatar --avatar-max-points 150 --garder   # essai court
```

- **Durée.** La passe du 11/12/2026 a duré **35 min** (pic de mémoire 0,5 Go) : 4 min 30 pour les 56 sources
  paramétrées, 30 min pour AVATAR (107 requêtes). Sortie : 14,2 Mo, 2,9 Mo une fois compressée (gzip). AVATAR prend
  le plus de temps : une requête pour la liste des points, une vingtaine pour les TMJA annuels (500 points par
  requête), puis environ 90 pour les profils horaires (100 points par requête, 8 semaines). Chaque requête horaire
  rend 5 à 8 Mo de CSV et met 20 à 30 s à venir.
- **Quota d'AVATAR.** Il est tenu par le client HTTP d'origine (`http.QUOTAS`) : une requête toutes les 12,5 s au
  plus, soit moins de 5 par minute. Le script vérifie au démarrage que ce réglage est bien là. Un refus
  (HTTP 429) est retenté une seule fois, après 65 s.
- **Reprise.** Chaque source réussie et chaque requête AVATAR sont gardées dans `travail/`. Relancer la même commande
  reprend là où la passe s'était arrêtée. `--refaire` repart de zéro.
- **Fin de passe.** Si aucune source n'est en panne, `travail/` est effacé, mais une copie du rapport est gardée dans
  `rapport-derniere-passe/`. S'il y a une panne, `travail/` reste là pour la reprise, et le code de sortie vaut 1.
- **Disque.** Les bruts ne sont jamais écrits : chaque réponse est lue en mémoire, puis oubliée. `travail/` ne garde
  que des résumés, quelques dizaines de Mo au plus. Le pic de mémoire reste sous 0,5 Go.
- **Réseau.** Les sources sont toutes publiques. L'en-tête envoyé est `User-Agent: client-generique/1.0`.

## D'où vient le code

`vendored/infratrafic_donnees/` est une **copie sans changement** du paquet `infratrafic_donnees` de l'export
`InfraTrafic_code_2026-12-11_v2`. Il contient les adaptateurs (`opendatasoft`, `arcgis`, `wfs`, `fichier`,
`tmja_rrn`, `avatar`), les 56 sources paramétrées et le format pivot. Le script ne fait que deux choses à
l'exécution : il remplace `http.USER_AGENT`, et il range le résultat des adaptateurs. Pour mettre les adaptateurs
à jour, recopiez le dossier tel quel depuis un nouvel export.

## Sources et licences

- **56 sources paramétrées** : le réseau national (DGITM, TMJA du RRN, Licence Ouverte 1.0) et 55 sources
  départementales couvrant 50 départements. Elles passent par les portails Opendatasoft, ArcGIS, les WFS des DREAL
  et de la DRIEAT, SIGENA, ou des fichiers sur data.gouv.fr. Toutes sont sous Licence Ouverte (1.0 ou 2.0), qui
  demande de citer la source. La mention de chacune est dans `sources.json` (champ `mention`).
- **AVATAR (Cerema)** : environ 8 900 points publiés, un par sens. Ce sont les seuls à avoir un **profil
  horaire** (jours ouvrés, samedis, dimanches). La licence n'est pas précisée sur data.gouv.fr. L'utilisateur juge
  la base utilisable, puisqu'elle est faite pour cela. Mention à citer : « Données AVATAR — Cerema ».

## Ce qui est écarté ou signalé (détail dans le rapport de contrôle)

- **Écartées** : les stations sans coordonnées ou hors de France ; celles qui n'ont ni TMJA ni profil ; celles dont
  le dernier TMJA a plus de 15 ans, sauf si elles ont un profil.
- **Valeurs écartées** : un TMJA nul ou impossible (plus de 400 000 véh/j sur deux sens, 220 000 sur un sens) ; un
  millésime hors des années 1990 à aujourd'hui ; une part de PL nulle (PL non comptés) ou supérieure à 60 %.
- **Signalées mais gardées** : un TMJA très élevé (plus de 250 000 sur deux sens, 150 000 sur un sens) ; un TMJA
  reconstitué à plus de 50 % par le modèle d'AVATAR (la part est dans `tmja[2]`) ; un TMJA de 10 à 15 ans ; deux
  stations de la même source à la même position.
- **Département manquant** (environ 10 % des points AVATAR) : on prend celui de la station la plus proche, à 5 km
  au plus. Au-delà, la station n'est que dans l'index.

## Format

JSON compact en UTF-8. Les positions sont en WGS84 : 4 décimales dans l'index, 5 dans les fichiers départementaux.
Les débits sont en véhicules, jamais en UVP. Les parts de PL sont des fractions (0,06 pour 6 %).

`index.json` :

```json
{"format": 1, "genere_le": "AAAA-MM-JJ", "sources": ["dgitm-tmja-rrn", "..."],
 "champs": ["id","source","dep","lat","lon","axe","tmja","annee","sens","pl","reseau","profil"],
 "reseaux": {"D": "departemental", "N": "national", "A": "autoroute_concedee", "C": "communal"},
 "stations": [["CuP.034.0047.00.3", 1, "34", 43.3569, 3.4114, "D612", 15256, 2025, "deux_sens", 0.054, "D", 0]]}
```

Dans chaque ligne, `source` est un rang dans `sources`. `sens` vaut `1`, `2`, `deux_sens` ou une chaîne vide. Un
TMJA de sens `1` ou `2` ne compte qu'un sens. `profil` vaut 1 si la station a un profil horaire dans son fichier
départemental. La clé d'une station est le couple (`source`, `id`).

`dep/<code>.json` :

```json
{"format": 1, "genere_le": "…", "dep": "56",
 "stations": {"avatar": [{"id": "389", "nom": "N166 56_HOTEL", "lat": 47.77275, "lon": -2.47389,
   "axe": "N166", "pr": "23+400", "sens": "1", "lib_sens": "Vers Rennes", "gest": "DIR Ouest", "reseau": "N",
   "tmja": [2025, 9314, 20], "hist": {"2023": 9926, "2024": 9012, "2025": 9314},
   "pl": [2025, 0.07], "tmjo": [2025, 9209],
   "prof": {"jo": {"debut": "2026-10-27", "fin": "2026-12-09", "jours": 29, "q": [42, "… 24 valeurs"],
                   "pl": [0.15, "… 24 valeurs ou null"]}, "sa": {"…": "…"}, "di": {"…": "…"}}}]}}
```

- `tmja` : `[année, véh/j]`, plus la part reconstituée en % quand AVATAR la donne.
- `hist` : les TMJA des 3 derniers millésimes.
- `pl` : `[année, part de PL]`.
- `tmjo` : `[année, trafic moyen des jours ouvrés]` (AVATAR).
- `prof` : profils horaires par type de jour (`jo`, `sa`, `di`, et `tous` si l'un des trois manque). `q` donne les
  24 débits horaires moyens, de 0 h à 23 h, en véh/h. `pl` donne la part de PL de chaque heure, `null` si elle
  n'est pas mesurée.
- Une clé absente vaut « inconnu ». `gest` est omis quand c'est le fournisseur de la source, et `nom` quand il ne
  dit rien de plus que l'axe et le PR.

C'est ce que lit `stations.py` d'origine : le classement des stations proches (distance, même axe, type de réseau,
profil, ancienneté), le repli par typologie (TMJA médian des stations du même réseau, ramené aux deux sens) et
`debits_station` (le profil observé d'abord, sinon le TMJA réparti selon le profil de repli).
