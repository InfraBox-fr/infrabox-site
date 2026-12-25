#!/usr/bin/env bash
# Build Netlify : tous les arrêtés publiés dans DiaLog (hors Git) dans site/modules/arretes/donnees/dialog/, un fichier par
# commune et un par organisation, lus par modules/arretes/ et par l'accueil. Même programme, mêmes contrôles et mêmes règles
# d'échec que les objets OpenStreetMap (recuperer_objets_osm.sh) ; seuls changent l'archive et le dossier.
# Pour déployer sans ces fichiers (la page dit alors que DiaLog ne répond pas) : ARRETES_DIALOG_FACULTATIF=1.
# Variables (essais) : ARRETES_DIALOG_SOURCE, ARRETES_DIALOG_DEST.
set -euo pipefail
RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
echo "recuperer_arretes_dialog : archive des arrêtés publiés dans DiaLog"
export OBJETS_OSM_SOURCE="${ARRETES_DIALOG_SOURCE:-$RACINE/outils/build/arretes-dialog.source}"
export OBJETS_OSM_DEST="${ARRETES_DIALOG_DEST:-$RACINE/site/modules/arretes/donnees/dialog}"
export OBJETS_OSM_FACULTATIF="${ARRETES_DIALOG_FACULTATIF:-}"
exec bash "$RACINE/outils/build/recuperer_objets_osm.sh"
