#!/bin/sh
# Lanceur de la passe hebdomadaire d'archivage du planning de la DIR Méditerranée (outils/arretes/ du dépôt du site).
# La tâche hebdomadaire complète (archive, export vers le module, branche et PR) : releve_planning_hebdo.sh.
# Sans argument : archive dans ~/Developer/infrabox-releves/arretes-dirmed ; les arguments sont passés au script
# (par exemple --exporter-site <dossier donnees du module arretes>). Code de sortie : celui du script (voir son en-tête).
# Durée mesurée : moins d'une minute, moins de 0,2 Go de mémoire.
ICI=$(cd "$(dirname "$0")" && pwd)
ARCHIVE="$HOME/Developer/infrabox-releves/arretes-dirmed"
PY="$HOME/Developer/infrabox-releves/venv/bin/python"
mkdir -p "$ARCHIVE"
"$PY" -I "$ICI/archiver_planning.py" --archive "$ARCHIVE" "$@" >> "$ARCHIVE/sortie.log" 2>&1
code=$?
echo "$(date '+%Y-%m-%d %H:%M') code $code" >> "$ARCHIVE/sortie.log"
exit $code
