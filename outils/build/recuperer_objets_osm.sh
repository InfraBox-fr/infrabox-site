#!/usr/bin/env bash
# Build Netlify : télécharge l'archive des objets OpenStreetMap pré-extraits, vérifie sa somme sha256 et l'extrait dans
# site/donnees/objets/ (fichiers hors Git, voir .gitignore). Adresse et somme : outils/build/objets-osm.source.
#
# En cas de problème (téléchargement, somme, contenu), le script s'arrête avec le code 1 et ne laisse aucun fichier à
# moitié écrit : le build échoue et Netlify garde en ligne le déploiement précédent, qui a ses fichiers. Pour déployer
# malgré tout sans les fichiers (la page retombe alors sur Overpass), définir OBJETS_OSM_FACULTATIF=1 dans Netlify.
#
# Variables (essais) : OBJETS_OSM_SOURCE (fichier source), OBJETS_OSM_DEST (dossier de destination).
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SOURCE="${OBJETS_OSM_SOURCE:-$RACINE/outils/build/objets-osm.source}"
DEST="${OBJETS_OSM_DEST:-$RACINE/site/donnees/objets}"
UA="client-generique/1.0"

echec() {
  echo "recuperer_objets_osm : ÉCHEC : $*" >&2
  if [ "${OBJETS_OSM_FACULTATIF:-}" = "1" ]; then
    echo "recuperer_objets_osm : OBJETS_OSM_FACULTATIF=1, le site part sans les objets pré-extraits (Overpass en secours)" >&2
    exit 0
  fi
  exit 1
}

[ -f "$SOURCE" ] || echec "fichier source absent : $SOURCE"
URL="$(sed -n 's/^URL=//p' "$SOURCE" | tail -n 1 | tr -d '[:space:]')"
SHA="$(sed -n 's/^SHA256=//p' "$SOURCE" | tail -n 1 | tr -d '[:space:]' | tr 'A-F' 'a-f')"
case "$URL" in
  https://*|http://127.0.0.1:*|http://127.0.0.1/*) ;;
  *) echec "adresse refusée (https seulement) : '$URL'" ;;
esac
[[ "$SHA" =~ ^[0-9a-f]{64}$ ]] || echec "somme sha256 mal écrite dans $SOURCE"
case "$DEST" in
  ""|"/"|"$RACINE"|"$RACINE/site") echec "destination refusée : '$DEST'" ;;
esac

# Déjà en place avec la même archive : rien à faire
if [ -f "$DEST/_archive.sha256" ] && [ "$(cat "$DEST/_archive.sha256")" = "$SHA" ]; then
  echo "recuperer_objets_osm : $DEST est déjà à jour ($SHA)"
  exit 0
fi

somme() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

TMP="$(mktemp -d "${TMPDIR:-/tmp}/objets-osm.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

echo "recuperer_objets_osm : téléchargement de $URL"
curl -fsSL --retry 3 --retry-delay 5 --connect-timeout 20 --max-time 900 -A "$UA" -o "$TMP/archive.tar.gz" "$URL" \
  || echec "téléchargement impossible : $URL"
LUE="$(somme "$TMP/archive.tar.gz")"
[ "$LUE" = "$SHA" ] || echec "somme sha256 différente : attendue $SHA, lue $LUE"

# Contenu : chemins relatifs seulement, fichiers .json seulement
tar -tzf "$TMP/archive.tar.gz" > "$TMP/liste" || echec "archive illisible"
if grep -Eq '^/|(^|/)\.\.(/|$)' "$TMP/liste"; then echec "chemin interdit dans l'archive"; fi
if grep -Evq '(\.json|/)$' "$TMP/liste"; then echec "fichier inattendu dans l'archive (autre que .json)"; fi
mkdir "$TMP/x"
tar -xzf "$TMP/archive.tar.gz" -C "$TMP/x" --no-same-owner || echec "extraction impossible"
[ -f "$TMP/x/_archive.json" ] || echec "_archive.json absent de l'archive"
ATTENDUS="$(grep -o '"fichiers": *[0-9]*' "$TMP/x/_archive.json" | grep -o '[0-9]*$' || true)"
TROUVES="$(find "$TMP/x" -type f -name '*.json' ! -name '_archive.json' | wc -l | tr -d ' ')"
[ -n "$ATTENDUS" ] && [ "$ATTENDUS" = "$TROUVES" ] || echec "nombre de fichiers : $TROUVES extraits, ${ATTENDUS:-?} annoncés"
echo "$SHA" > "$TMP/x/_archive.sha256"

# Remplacement d'un seul coup
mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST.nouveau" "$DEST.ancien"
mv "$TMP/x" "$DEST.nouveau"
[ -e "$DEST" ] && mv "$DEST" "$DEST.ancien"
mv "$DEST.nouveau" "$DEST"
rm -rf "$DEST.ancien"
echo "recuperer_objets_osm : $TROUVES fichiers en place dans $DEST ($(grep -o '"date": *"[^"]*"' "$DEST/_archive.json"))"
