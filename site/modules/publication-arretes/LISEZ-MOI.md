# Maquette « Rédiger et publier un arrêté de voirie »

La commune rédige son arrêté pas à pas ; InfraBox vérifie sa cohérence avec les arrêtés déjà publiés, met l'acte en
page, prépare les données structurées et montre où il serait envoyé. **C'est une maquette de démonstration** : aucun
serveur, aucun envoi, aucune valeur juridique (bandeau sur chaque page, filigrane sur l'acte). Commune pilote :
Pertuis (84089).

## L'essayer

```
cd site/modules/publication-arretes
python3 -m http.server 8792
```

Puis ouvrir `http://localhost:8792/` (le registre simulé : `http://localhost:8792/registre.html`). Il faut un serveur :
les modules JavaScript ne se chargent pas en `file://`.

Essais (sans réseau, sans dépendance), depuis la racine du dépôt :

```
node outils/essais-publication-arretes.mjs
```

60 essais : syntaxe des modules, copies conformes, bandeaux, aucun appel réseau sortant, vocabulaire prudent, les 13
modèles, les contrôles (dont les règles R2, R3, R4, R6, R9, R11 sur les arrêtés publiés de Pertuis), la charge utile
DiaLog, le format InfraBox, le registre simulé, le plan et l'échappement du HTML. Date d'évaluation fixée au 15/12/2026
dans les essais (le relevé de Pertuis est du 14/12/2026). Code de sortie 1 si un essai échoue.

## Le parcours

1. **Nature et modèle** : stationnement, circulation et sens, vitesse, poids et gabarit, travaux, manifestation ;
   13 modèles (interdiction de stationner, zone bleue, emplacement réservé, sens unique, retour au double sens,
   circulation interdite, limitation de vitesse, tonnage, gabarit, alternat, route barrée avec déviation, stationnement
   pour travaux, manifestation) ; permanent ou temporaire selon le modèle.
2. **Voies** : recherche par nom ou clic sur la carte (Leaflet, rendu canvas, fonds Plan IGN et photographies de
   l'IGN). Voie entière, tronçon par tronçon (la portion « entre … et … » est proposée d'après les voies croisées), un
   emplacement précis (point sur la carte et repère sans numéro), l'itinéraire de déviation, ou une voie absente tracée
   à la main. Repères A et B sur la carte et le plan pour le sens unique.
3. **Période** : dès la publication ou à une date ; dates et heures d'un arrêté temporaire ; jours et plages horaires.
4. **Mesures** : paramètres du modèle (vitesse, côtés, durée, usage, tonnage, gabarit, régulation de l'alternat,
   exceptions…), avec l'article 1er en direct.
5. **Visas, considérants, signataire** : préremplis selon le modèle et les voies (avis du gestionnaire si la voie est
   départementale, visa de délégation pour un adjoint ou un conseiller délégué) ; chacun se retire, se modifie ou s'ajoute ; article libre ;
   abrogation d'arrêtés en vigueur sur les mêmes voies. **Signataire : fonction seulement** (maire, adjoint, conseiller
   délégué) ; l'acte porte une mention à compléter à la signature, la maquette ne saisit aucun nom.
6. **Aperçu et données** : l'acte mis en page (A4, imprimable ou enregistrable en PDF par le navigateur, plan de
   situation annexé en SVG), le JSON InfraBox et la charge utile DiaLog à télécharger.
7. **Envoi** : écran « Où sera envoyé l'acte », puis publication **simulée** dans le registre du navigateur.

Le brouillon est gardé dans le navigateur (localStorage) à chaque saisie ; « Nouvel arrêté » l'efface.

## Les contrôles en direct

Colonne « Contrôles en direct » : **bloquant** (empêche la publication simulée), **à vérifier** (publication possible
une fois la case « relu » cochée), **information**. Chaque point renvoie à son étape.

- Saisie : modèle, voies, portion, emplacement, déviation, période (fin avant début, début passé ou imminent, heures,
  plus d'un an), plages, bornes des paramètres, signataire, n° (présent, 60 caractères au plus, non déjà pris par un
  acte relevé ou du registre), considérants, visas de base retirés.
- Textes libres : aucun nom de personne ou d'entreprise (motifs de `js/personnes.mjs`), aucun n° de maison.
- Cohérence avec les arrêtés publiés : le projet, supposé publié, passe dans les règles du module « Arrêtés de voirie »
  (`js/regles.mjs`, copie) avec les actes relevés de Pertuis et ceux du registre simulé ; sont gardés les signalements
  qui le concernent : R2 (il abroge un acte encore relevé), R3 (valeurs différentes), R4 (sens contradictoire), R5
  (interdiction et autorisation), R6 (même contenu, doublon possible), R9 (chevauchement de travaux), R10, R11
  (plus de 50 km/h en agglomération), R12, R14. Un bouton « Abroger le n° … par ce projet » accompagne R3 à R6 contre un
  acte permanent. Les voies de la BD TOPO sont reliées aux clés du relevé (alias : « traverse » / « tra », n° de route).
- Informations : actes en vigueur relevés sur chaque voie, familles de panneaux à prévoir, compétence sur route
  départementale, sens unique déjà indiqué par la BD TOPO, mesures que DiaLog ne sait pas porter.

Démonstrations à Pertuis : 50 km/h rue Paul Arène (R3 contre le n° 23.DST.309 à 30 km/h, puis R2 après « abroger ») ;
retour au double sens rue de l'Escargot (R4, n° 23.DST.666) ; alternat avenue Pierre Augier avant le 22/12/2026 (R9,
n° 26.DST.1008) ; interdiction de stationner traverse de la Médiathèque (R6, n° 26.DST.690) ; 70 km/h (R11).

## Les données structurées

- **JSON InfraBox** (`infrabox-arrete-redige/0.1`) : **format provisoire**. Aucun schéma national des arrêtés
  municipaux de circulation n'existe sur schema.data.gouv.fr (catalogue relu le 15/12/2026) ; le seul voisin,
  [`CEREMA/schema-arrete-circulation-marchandises`](https://schema.data.gouv.fr/CEREMA/schema-arrete-circulation-marchandises/)
  v0.9.2, ne couvre que les arrêtés permanents de circulation des marchandises. Le fichier porte l'acte, les contrôles,
  les tracés, et deux correspondances : DiaLog, et le format du relevé du module des arrêtés.
- **Charge utile DiaLog** : alignée sur le modèle d'écriture de DiaLog (DGITM), `POST /api/regulations`, d'après la
  spécification OpenAPI [`dialog.beta.gouv.fr/api/doc.json`](https://dialog.beta.gouv.fr/api/doc.json) et le guide
  [« Import d'arrêtés via l'API DiaLog »](https://doc.dialog.beta.gouv.fr/integrer-des-donnees/import-darretes-via-lapi-dialog),
  lus le 15/12/2026. Mesures : `parkingProhibited`, `speedLimitation`, `alternateRoad`, `noEntry` (fermeture,
  tonnage, gabarit), `oneWay` ; localisations en `rawGeoJSON` (tracé BD TOPO ou tracé à la main), jamais par n° de
  maison ; dates ISO 8601 avec le décalage de Paris. Sans équivalent, listés « non transmis » : retour au double sens,
  stationnement réglementé (zone bleue), déviation. **Jamais éprouvée par un dépôt réel** : correspondance à confirmer
  sur l'environnement d'essai de DiaLog (clés `X-Client-Id` / `X-Client-Secret` créées par la collectivité).

## « Où sera envoyé l'acte »

| Destination | État affiché | Ce qui est dit |
|---|---|---|
| Registre public de la commune | maquette : rien n'est envoyé | registre simulé dans le navigateur ; en vrai, acte intégral en ligne, non modifiable, avec sa date de mise en ligne, deux mois au moins |
| DiaLog | à vérifier : dépôt par API non confirmé | l'API d'écriture est documentée mais jamais éprouvée par InfraBox ; les restrictions de DiaLog n'ont pas de valeur juridique |
| Préfecture | transmission préfecture : non prévue au départ | sources divergentes, à vérifier auprès de la préfecture (voir plus bas) |
| Département (si route départementale) | maquette : rien n'est envoyé | avis ou information du gestionnaire à recueillir avant la signature |

**Transmission en préfecture — sources divergentes.** D'après le résumé d'une recherche web du 15/12/2026 (documents
non ouverts un à un, Légifrance non relu), plusieurs fiches préfectorales rangent les décisions de police du maire
relatives à la circulation et au stationnement parmi les actes exclus de la transmission obligatoire (CGCT,
art. L. 2131-2, 2°) : [Ain, 2022](https://www.ain.gouv.fr/contenu/telechargement/7077/70791/file/fiche_transmission_des_actes_au_controle_de_legalite2022.pdf),
[Eure-et-Loir](https://www.eure-et-loir.gouv.fr/contenu/telechargement/45811/272066/file/fiche_26_actes_transmissibles.pdf),
[Hérault](https://www.herault.gouv.fr/contenu/telechargement/45524/343326/file/Annexe%202%20NOR%20IOCB1030371C.pdf),
[Indre-et-Loire](https://www.indre-et-loire.gouv.fr/index.php/contenu/telechargement/37025/230284/file/Annexe%20I%20-%20Actes%20non-transmissibles%20au%20controle%20de%20legalite.pdf) ;
une liste du [Cher (2024)](https://cher.gouv.fr/contenu/telechargement/11309/76893/file/Liste+des+actes+non++transmissibles.+MAJ++2024.pdf)
les rangerait au contraire parmi les actes transmis. La maquette ne prévoit donc pas de transmission et le dit.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `registre.html`, `css/module.css` | Le parcours ; le registre public simulé ; styles (écran, acte A4, impression). |
| `js/app.mjs` | Interface du parcours : étapes, carte, saisie, contrôles en direct, aperçu, téléchargements, publication simulée. |
| `js/page-registre.mjs` | Page du registre : liste, acte réaffiché avec son plan, JSON, retrait. |
| `js/modeles.mjs` | Natures, modèles, visas, considérants, articles ; construction de l'acte. Pur. |
| `js/controles.mjs` | Contrôles de la saisie et de cohérence avec les actes publiés. Pur. |
| `js/exports.mjs` | JSON InfraBox, charge utile DiaLog, format du relevé, destinations. Pur. |
| `js/geo.mjs` | Tracés, voies croisées, repères A/B, plan de situation SVG. Pur. |
| `js/registre.mjs` | Registre simulé et brouillon (stockage injecté : localStorage dans la page, faux stockage dans les essais). |
| `js/acte.mjs` | Mise en page HTML de l'acte (texte échappé). |
| `js/regles.mjs`, `js/personnes.mjs` | **Copies inchangées** du module « Arrêtés de voirie » (`infrabox-site-arretes`, commit 3c9b4a7). |
| `donnees/84089.json` | **Copie inchangée** du relevé des arrêtés publiés de Pertuis (14/12/2026, 170 arrêtés), même commit. |
| `donnees/voies-84089.json` | Voies sélectionnables (format `infrabox-voies/0.1`, provisoire) : 513 voies nommées, 2 670 tronçons BD TOPO. |
| `outils/preparer_voies.py` | Fabrique `voies-84089.json` sans réseau, depuis le cache BD TOPO de l'équipe (13/11/2026) et le contour de la commune. |
| `lib/leaflet/` | Leaflet 1.9.4, copié du module des arrêtés (identique à celui du débroussaillement). |
| `../../../outils/essais-publication-arretes.mjs` | Les essais. |

Les empreintes des trois copies sont vérifiées par les essais ; un essai d'information signale si le module des
arrêtés a changé depuis (`MODULE_ARRETES=<chemin>` pour le désigner).

## Réseau

La page ne lit que ses propres fichiers (`donnees/`, même origine) et les tuiles WMTS de la Géoplateforme de l'IGN
(`data.geopf.fr`). Aucun autre appel, aucune police ni script extérieur ; les essais le vérifient dans le code.

## Limites connues

- Une seule commune (Pertuis) ; les voies sont celles de la BD TOPO au 13/11/2026 et du relevé.
- Le n° proposé (`MAQ-AAAA-NNN`) est fictif ; la numérotation réelle est celle du registre de la commune.
- Liste des routes à grande circulation non chargée (avis du préfet signalé « à vérifier » sur les départementales).
- Repères A et B « approchés » quand le tracé est en plusieurs morceaux (chaussées séparées) ; le sens DiaLog suit
  alors l'ordre des points de chaque morceau (remarque affichée).
- Mise en page de l'acte : modèle générique de la maquette, à faire relire par le service compétent ; l'impression en
  PDF dépend du navigateur.
- R1, R7, R8 et R13 du module des arrêtés ne concernent pas un projet (pas de date de fin dépassée, pas encore de
  panneau à relever) : non affichés.
