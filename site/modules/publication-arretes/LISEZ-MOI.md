# Maquette « Rédiger et publier un arrêté de voirie »

**Outil d'aide à la rédaction et à la publication** : la commune rédige son arrêté pas à pas ; InfraBox vérifie sa
cohérence avec les arrêtés déjà publiés et met l'acte en page. Produits finaux : **le PDF** de l'acte (à imprimer ou
à enregistrer par le navigateur) et **sa version modifiable** (`.docx`, fabriquée dans le navigateur). Rien n'est
envoyé ni publié : la commune publie elle-même. **C'est une maquette de démonstration** : aucun serveur, aucune
valeur juridique (bandeau sur la page, filigrane sur l'acte). Commune pilote : Pertuis (84089).

## L'essayer

```
cd site/modules/publication-arretes
python3 -m http.server 8792
```

Puis ouvrir `http://localhost:8792/`. Il faut un serveur : les modules JavaScript ne se chargent pas en `file://`.

Essais (sans réseau, sans dépendance), depuis la racine du dépôt :

```
node outils/essais-publication-arretes.mjs
```

75 essais : syntaxe des modules, copies conformes, bandeau, absence du registre simulé et de l'envoi, aucun appel
réseau sortant, vocabulaire prudent, les 13 modèles dans les deux types (permanent et temporaire), les jours précis,
les contrôles (dont la période et les règles R2, R3, R4, R6, R9, R11 sur les arrêtés publiés de Pertuis), la version
modifiable (zip, CRC, XML bien formé et échappé, texte identique à l'acte imprimé, plan en image, `unzip -t` et
`textutil` quand ils sont installés), le brouillon, le plan et l'échappement du HTML. Date d'évaluation fixée au
15/12/2026 dans les essais (le relevé de Pertuis est du 14/12/2026). Code de sortie 1 si un essai échoue.

## Le parcours

1. **Nature et modèle** : stationnement, circulation et sens, vitesse, poids et gabarit, travaux, manifestation ;
   13 modèles (interdiction de stationner, zone bleue, emplacement réservé, sens unique, retour au double sens,
   circulation interdite, limitation de vitesse, tonnage, gabarit, alternat, route barrée avec déviation, stationnement
   pour travaux, manifestation). **Durée : case « Arrêté temporaire »**, indépendante du modèle : tout modèle peut être
   permanent ou temporaire (un sens unique pour une fête, une vitesse abaissée pendant un événement…). Les travaux et
   la manifestation la proposent cochée, les autres non ; le choix de l'utilisateur est gardé s'il change ensuite de
   modèle. Case cochée : dates de début et de **fin (obligatoire)** dès cette étape.
2. **Voies** : recherche par nom ou clic sur la carte (Leaflet, rendu canvas, fonds Plan IGN et photographies de
   l'IGN). Voie entière, tronçon par tronçon (la portion « entre … et … » est proposée d'après les voies croisées), un
   emplacement précis (point sur la carte et repère sans numéro), l'itinéraire de déviation, ou une voie absente tracée
   à la main. Repères A et B sur la carte et le plan pour le sens unique.
3. **Période** : permanent, dès la publication ou à une date. Temporaire : **période continue** (du … à … h au … à
   … h) ou **jours précis** (« les 19 et 26 décembre 2026 » : la fin de l'arrêté est le dernier jour choisi), plages
   horaires, et « pendant la durée de … » facultatif (les travaux et la manifestation le disent déjà). Jours de la
   semaine et plages pour un permanent (marché hebdomadaire, zone bleue).
4. **Mesures** : paramètres du modèle (vitesse, côtés, durée, usage, tonnage, gabarit, régulation de l'alternat,
   exceptions…), avec l'article 1er en direct.
5. **Visas, considérants, signataire** : préremplis selon le modèle, le type et les voies (visa de la signalisation
   temporaire pour tout arrêté temporaire, avis du gestionnaire si la voie est départementale, visa de délégation pour
   un adjoint ou un conseiller délégué) ; chacun se retire, se modifie ou s'ajoute ; article libre ; abrogation
   d'arrêtés en vigueur sur les mêmes voies. **Signataire : fonction seulement** (maire, adjoint, conseiller délégué).
6. **Aperçu et téléchargement** : l'acte mis en page (A4), un encadré « Avant de publier : ce que la commune
   complète », et deux boutons, actifs quand aucun point n'est bloquant et que les points « à vérifier » sont cochés
   comme lus :
   - **PDF : imprimer ou enregistrer** : impression de l'acte seul (bandeau, filigrane sur chaque page, plan de
     situation en annexe sur sa propre page) ; le nom proposé au fichier est `<n°>-arrete` ;
   - **Version modifiable (.docx)** : le même texte dans un fichier Word fabriqué dans le navigateur, sans
     bibliothèque (`js/docx.mjs`) ; le plan y est une image PNG tirée du plan SVG, ou la mention « plan joint » si
     la conversion échoue.

Textes produits pour un arrêté temporaire : considérants et article 1er portent la période ; un article de durée
dit « Les dispositions du présent arrêté s'appliquent à compter du … jusqu'au … [, pendant la durée de …] », leur
opposabilité dès la signalisation (code de la route, art. R. 411-25), le retour à la réglementation antérieure à leur
terme, et la publication électronique sur le site de la commune.

Le brouillon est gardé dans le navigateur (localStorage, `js/brouillon.mjs`) à chaque saisie ; un brouillon de la
version précédente est repris et complété ; « Nouvel arrêté » l'efface.

## Mentions de la publication électronique

L'acte, PDF comme `.docx`, porte en **champs à compléter par la commune** le prénom, le nom et la qualité du signataire
(en caractères lisibles) et la date de mise en ligne, mentions qu'exige la publication sous forme électronique (CGCT,
art. R. 2131-1, d'après la note `ETUDE.md` de l'équipe, 15/12/2026). La maquette n'en saisit aucun. L'encadré de
l'étape 6 les rappelle, ainsi que la durée de mise en ligne (deux mois au moins) et le fait que le PDF, non modifiable,
est la version à mettre en ligne, pas le `.docx`. La façon d'inscrire la date de mise en ligne sur un PDF déjà signé
est une piste à faire valider par la commune ; rien n'est affirmé.

## Les contrôles en direct

Colonne « Contrôles en direct » : **bloquant** (empêche le PDF et le `.docx`), **à vérifier** (téléchargement possible
une fois la case « J'ai pris connaissance » cochée), **information**. Chaque point renvoie à son étape.

- Saisie : modèle, type, voies, portion, emplacement, déviation, période (temporaire sans date de fin : bloquant ;
  jours précis : au moins un jour, aucun jour passé ; fin avant début, début passé ou imminent, heures, plus d'un an),
  plages, bornes des paramètres, signataire, n° (présent, 60 caractères au plus, non déjà pris par un acte relevé),
  considérants, visas de base retirés.
- Type : chantier en arrêté permanent, manifestation permanente sans jours ni heures, arrêté temporaire qui abroge
  un acte (l'abrogation demeure après la période) : à vérifier.
- Textes libres (dont « pendant la durée de … ») : aucun nom de personne ou d'entreprise (motifs de
  `js/personnes.mjs`), aucun n° de maison.
- Cohérence avec les arrêtés publiés : le projet, supposé publié, passe dans les règles du module « Arrêtés de voirie »
  (`js/regles.mjs`, copie) avec les actes relevés de Pertuis ; sont gardés les signalements qui le concernent : R2 (il
  abroge un acte encore relevé), R3 (valeurs différentes), R4 (sens contradictoire), R5 (interdiction et
  autorisation), R6 (même contenu, doublon possible), R9 (chevauchement de travaux), R10, R11 (plus de 50 km/h en
  agglomération), R12, R14. Un bouton « Abroger le n° … par ce projet » accompagne R3 à R6 contre un acte permanent,
  pour un projet permanent seulement.
- **Compte tenu de la période** (dans `js/controles.mjs`, la copie des règles restant inchangée) : un projet
  temporaire qui diffère d'un acte permanent en vigueur sur la même voie **y déroge pendant sa période** (information :
  l'acte permanent n'est pas abrogé et s'applique de nouveau à la fin) ; s'il ne fait que reprendre ce que l'acte
  permanent impose déjà, « l'arrêté temporaire n'est peut-être pas nécessaire » (à vérifier). Avec des jours précis, le
  chevauchement R9 se juge jour par jour : un acte qui tombe entre deux jours choisis n'est pas retenu (information).
- Informations : actes en vigueur relevés sur chaque voie, familles de panneaux à prévoir, compétence sur route
  départementale, sens unique déjà indiqué par la BD TOPO.

Démonstrations à Pertuis : 50 km/h rue Paul Arène (R3 contre le n° 23.DST.309 à 30 km/h, puis R2 après « abroger » ;
en temporaire, dérogation au n° 23.DST.309) ; retour au double sens rue de l'Escargot (R4, n° 23.DST.666 ; en
temporaire, dérogation) ; alternat avenue Pierre Augier avant le 22/12/2026 (R9, n° 26.DST.1008) ; stationnement pour
travaux chemin de la Beaume les 24 et 31/12 (R9, n° 26.DST.1058) mais pas les 23 et 26/12 ; interdiction de stationner
traverse de la Médiathèque (R6, n° 26.DST.690) ; 70 km/h (R11).

## La version modifiable (`.docx`)

`js/docx.mjs` assemble un zip « stocké » (sans compression, CRC32, noms UTF-8) et un WordprocessingML minimal :
`[Content_Types].xml`, `_rels/.rels`, `word/document.xml`, `word/styles.xml`, `word/_rels/document.xml.rels`,
`docProps/core.xml`, et `word/media/plan.png` s'il y a un plan. Page A4, styles nommés (titre, articles, signature,
champs à pointillés), annexe sur une nouvelle page. Le texte est celui de l'acte imprimé, dans le même ordre (les
essais le comparent ligne à ligne). Vérifié le 15/12/2026 avec `unzip -t` et `textutil -convert txt` (macOS) ; ni
Word ni LibreOffice n'ont été essayés (LibreOffice n'est pas installé sur le poste de l'équipe).

## Retiré le 15/12/2026

Sur décision de l'utilisateur (« la partie transmission n'a pas l'air mûre ») : l'écran « Où sera envoyé l'acte »,
la publication simulée et le registre public simulé (`registre.html`, `js/page-registre.mjs`, `js/registre.mjs`), la
charge utile DiaLog et le JSON InfraBox téléchargeables, et leurs essais. `js/exports.mjs` ne garde que la conversion
au format du relevé (utilisée par les contrôles) et le nom de fichier. La note sur la transmission en préfecture et la
lecture de l'API DiaLog restent dans le journal de l'équipe (`JOURNAL-MAQUETTE.md`, `ETUDE.md`).

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `css/module.css` | Le parcours ; styles (écran, acte A4, impression). |
| `js/app.mjs` | Interface du parcours : étapes, carte, saisie, contrôles en direct, aperçu, PDF et `.docx`. |
| `js/modeles.mjs` | Natures, modèles, type, période et jours précis, visas, considérants, articles ; construction de l'acte. Pur. |
| `js/controles.mjs` | Contrôles de la saisie et de cohérence avec les actes publiés, compte tenu de la période. Pur. |
| `js/acte.mjs` | Contenu de l'acte (commun au HTML et au `.docx`), mise en page HTML (texte échappé). |
| `js/docx.mjs` | Version modifiable : zip stocké, CRC32, WordprocessingML. Pur. |
| `js/exports.mjs` | Acte au format du relevé du module des arrêtés ; nom de fichier. Pur. |
| `js/brouillon.mjs` | Brouillon et n° proposé (stockage injecté : localStorage dans la page, faux stockage dans les essais). |
| `js/geo.mjs` | Tracés, voies croisées, repères A/B, plan de situation SVG. Pur. |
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
(`data.geopf.fr`). Aucun autre appel, aucune police ni script extérieur ; les essais le vérifient dans le code. Le
`.docx` et le PDF sont fabriqués dans le navigateur, sans envoi.

## Limites connues

- Une seule commune (Pertuis) ; les voies sont celles de la BD TOPO au 13/11/2026 et du relevé.
- Le n° proposé (`MAQ-AAAA-NNN`) est fictif ; la numérotation réelle est celle du registre de la commune.
- Liste des routes à grande circulation non chargée (avis du préfet signalé « à vérifier » sur les départementales).
- Repères A et B « approchés » quand le tracé est en plusieurs morceaux (chaussées séparées) (remarque affichée).
- Mise en page de l'acte : modèle générique de la maquette, à faire relire par le service compétent ; le PDF dépend
  de la boîte d'impression du navigateur (vérifiée avec Chrome sans fenêtre, A4, le 15/12/2026).
- Le `.docx` n'a été ouvert ni dans Word ni dans LibreOffice ; seulement relu par `unzip` et `textutil`.
- Jours précis et période continue ne se combinent pas (pas de « du 1er au 5 et le 12 ») ; une plage horaire de nuit
  (22 h à 6 h) n'est pas prévue.
- R1, R7, R8 et R13 du module des arrêtés ne concernent pas un projet (pas de date de fin dépassée, pas encore de
  panneau à relever) : non affichés.
