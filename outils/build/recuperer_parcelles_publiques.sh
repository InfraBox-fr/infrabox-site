#!/usr/bin/env bash
# Build Netlify : parcelles des personnes publiques (hors Git) dans site/donnees/parcelles-publiques/, un fichier par
# commune, lues par modules/aot/carte.html. Même programme, mêmes contrôles et mêmes règles d'échec que les objets
# OpenStreetMap (recuperer_objets_osm.sh) ; seuls changent l'archive et le dossier.
# Pour déployer sans ces fichiers (la carte ne montre alors que le non cadastré) : PARCELLES_PUBLIQUES_FACULTATIF=1.
# Variables (essais) : PARCELLES_PUBLIQUES_SOURCE, PARCELLES_PUBLIQUES_DEST.
set -euo pipefail
RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
echo "recuperer_parcelles_publiques : archive des parcelles des personnes publiques"
export OBJETS_OSM_SOURCE="${PARCELLES_PUBLIQUES_SOURCE:-$RACINE/outils/build/parcelles-publiques.source}"
export OBJETS_OSM_DEST="${PARCELLES_PUBLIQUES_DEST:-$RACINE/site/donnees/parcelles-publiques}"
export OBJETS_OSM_FACULTATIF="${PARCELLES_PUBLIQUES_FACULTATIF:-}"
exec bash "$RACINE/outils/build/recuperer_objets_osm.sh"
