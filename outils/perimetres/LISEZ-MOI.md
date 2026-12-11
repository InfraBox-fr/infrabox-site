# Table des périmètres (« qui gère quoi »)

`construire_table.py` produit la table au format `TablePerimetres` (`netlify/lib/inventaire-perimetres.mts`) que le
site lit pour limiter l'accès gratuit de chaque gestionnaire public à son périmètre : communes des EPCI, syndicats et
couches de leur compétence, noms des départements, domaines connus hors courriels de l'Annuaire, corrections de fiches.
Python standard (3.9+), aucune dépendance.

## Commande

```sh
python3 -I outils/perimetres/construire_table.py --telecharger \
  --brut /chemin/temporaire/brut \
  --sortie /chemin/perimetres.json --rapport /chemin/rapport-controle.md \
  --site .            # relit les listes d'exclusion de domaines du site
  [--banatic-zone 93] # export BANATIC d'une seule région (code INSEE ; 93 = PACA). Défaut : France
  [--menage]          # supprime l'export BANATIC brut après extraction
```

Sans `--telecharger`, les fichiers déjà présents dans `--brut` sont relus. Le script s'arrête (code non nul) si un
contrôle échoue : commune inconnue, EPCI sans commune, clé de domaine inconnue, domaine exclu présent, « @ » dans la
table, moins de 1 200 EPCI ou de 101 départements.

Coût : environ 120 Mo téléchargés. L'export BANATIC « France » fait 80 Mo compressé mais 1,5 Go de XML, lu en flux
(plusieurs minutes, mémoire modérée ; aucun fichier décompressé n'est écrit). Avec `--banatic-zone 93` : 2 Mo, 5 s.

## Sources (toutes en Licence Ouverte 2.0)

| Source | Ce qu'on en tire |
|---|---|
| API Géo, `geo.api.gouv.fr` (`/communes`, `/epcis`, `/departements`) | communes (INSEE, SIREN, EPCI), EPCI et leurs communes, départements |
| BANATIC (DGCL), `banatic.interieur.gouv.fr/consultation/api/export/pregenere/telecharger/France` | syndicats (SIVU, SIVOM, syndicats mixtes), leurs membres, leurs compétences ; domaines de leur site et de leur courriel (domaine seul) ; contrôle croisé des EPCI |
| Annuaire de l'administration (DILA), `api-lannuaire.service-public.fr` | site internet des fiches de départements et d'EPCI ; corrections de fiches. Mention : « Service-Public.gouv.fr/DILA » |

En-tête envoyé : `User-Agent: client-generique/1.0`. Ni nom de personne ni adresse électronique ne sont écrits dans
la table : les colonnes « président » de BANATIC ne sont pas lues, les courriels sont réduits à leur domaine.

## Règles

- **EPCI** : les communes de l'API Géo (`codeEpci`), retenues ; BANATIC sert de contrôle (écarts dans le rapport).
- **Syndicats** : natures SIVU, SIVOM, SMF, SMO ayant au moins une compétence utile à « OUI » (« avec intérêt
  communautaire » est écarté). Correspondance prudente : éclairage public → `candelabres` ; voirie communale →
  `passages`, `ralentisseurs` ; signalisation et stationnement → `panneaux`, `feux` ; défense extérieure contre
  l'incendie → `incendie` ; eaux pluviales urbaines → `avaloirs`. Un EPCI membre apporte toutes ses communes, un
  syndicat membre les siennes (deux niveaux au plus). Champs en plus pour la vérification à la main (ignorés par le
  site) : `competences`, `nature`, `a_la_carte`, `communes_par_groupements_membres`.
- **Domaines** : table à la main (`DOMAINES_A_LA_MAIN` : Alsace, Corse, Martinique, Guyane, Métropole de Lyon,
  Aix-Marseille-Provence, chacun vérifié contre une fiche de l'Annuaire au SIREN attendu), puis site internet des
  fiches de départements et d'EPCI, puis courriel et site BANATIC des EPCI et syndicats. Un domaine n'entre que s'il
  passe la garde (jamais une messagerie, un fournisseur d'accès, un hébergeur, un réseau social, un domaine national
  ni un `*.gouv.fr` : mêmes listes que le site, relues avec `--site`), si l'Annuaire ne le rattache pas déjà à un autre
  gestionnaire, s'il n'est pas le site d'une mairie et s'il n'est pas partagé par plusieurs groupements.
- **Corrections de fiches** : un service de département situé hors de son département prend le département de son
  SIREN ; les fiches au SIREN du Rhône mais au courriel `@grandlyon.com` (maisons de la Métropole) → Métropole de Lyon.

## Mise à jour

Une fois par mois (avec le précalcul du catalogue) : les EPCI changent au 1er janvier, les syndicats et les
domaines en cours d'année. Une fois par an : relire `DOMAINES_A_LA_MAIN`, `SIRENS_MULTI_DEPARTEMENTS`, la
correspondance `COMPETENCES` et la liste d'hébergeurs ajoutée par le script.
