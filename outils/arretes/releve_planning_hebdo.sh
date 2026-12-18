#!/usr/bin/env bash
# Tâche hebdomadaire des restrictions programmées de la DIR Méditerranée : archive le planning, l'exporte vers le
# module « Arrêtés de voirie » et, si les restrictions ont changé, ouvre une PR PRÊTE MAIS NON FUSIONNÉE (la mise en
# production reste au geste de l'utilisateur). Modèle : le relevé OSM mensuel (branche dédiée, worktree à part, PR).
#
#   releve_planning_hebdo.sh            passe réelle : branche releve-planning-AAAA-MM-JJ depuis origin/main, dans un
#                                       worktree ~/Developer/infrabox-releves/site-planning-AAAA-MM-JJ ; commit des
#                                       seuls fichiers de données du module, push, PR (jamais fusionnée)
#   releve_planning_hebdo.sh --a-blanc  aucune écriture git (ni fetch, ni worktree, ni branche, ni commit, ni push, ni
#                                       PR) : les données de origin/main sont copiées dans un dossier temporaire, le
#                                       code de CE dépôt fait l'export, et le script dit ce qu'il aurait fait
#   --sans-passe                        (avec ou sans --a-blanc) pas de téléchargement : export de l'archive telle quelle
#
# Codes de sortie : 0 fait (PR ouverte, ou rien de neuf) ; ceux d'archiver_planning.py (2 page sans planning, 3 PDF
# illisible, 4 passe en cours, 1 erreur) ; 5 branche ou worktree du jour déjà là ; 6 code absent de origin/main ;
# 7 essais du module en échec ; 8 disque trop plein. Rien n'est poussé en cas d'échec ; le worktree est gardé pour voir.
# Durée : moins de deux minutes (passe < 1 min, essais du module ~10 s). Journal : ~/Developer/infrabox-releves/
# arretes-dirmed/hebdo.log.
set -uo pipefail

ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPOT="$(cd "$ICI/../.." && pwd)"
RELEVES="$HOME/Developer/infrabox-releves"
ARCHIVE="$RELEVES/arretes-dirmed"
PY="$RELEVES/venv/bin/python"
JOUR="$(date +%Y-%m-%d)"
BRANCHE="releve-planning-$JOUR"
WT="$RELEVES/site-planning-$JOUR"
DONNEES_REL="site/modules/arretes/donnees"
FICHIERS=("$DONNEES_REL/restrictions-dirmed.json" "$DONNEES_REL/index.json")
DEPOT_GH="InfraBox-fr/infrabox-site"

A_BLANC=0; PASSE=()
for x in "$@"; do
  case "$x" in
    --a-blanc) A_BLANC=1 ;;
    --sans-passe) PASSE+=(--sans-passe) ;;
    *) echo "argument inconnu : $x" >&2; exit 1 ;;
  esac
done

mkdir -p "$ARCHIVE"
LOG="$ARCHIVE/hebdo.log"
dire() { echo "$(date '+%Y-%m-%d %H:%M') $*" | tee -a "$LOG"; }

libre_go=$(df -g / | awk 'NR==2 {print $4}')
if [ "${libre_go:-0}" -lt 2 ]; then dire "disque : ${libre_go} Go libres, arrêt"; exit 8; fi

# Les restrictions ont-elles changé ? (les dates de passe et de collecte changent à chaque fois : elles ne comptent pas)
compare() {  # compare <ancien restrictions-dirmed.json ou vide> <nouveau>
  "$PY" -I - "$1" "$2" <<'EOF'
import json, sys
def charge(f):
    try:
        d = json.load(open(f))
    except (OSError, ValueError):
        return None
    r = d.get('releve') or {}
    return d.get('restrictions'), r.get('plannings'), r.get('du'), r.get('au'), r.get('rattachement')
a, b = charge(sys.argv[1]), charge(sys.argv[2])
if a == b:
    print('inchangé'); sys.exit(0)
if a is None:
    print('nouveau fichier'); sys.exit(10)
ia = {x['id'] for x in a[0]}; ib = {x['id'] for x in b[0]}
print('%d restrictions (avant %d) : %d nouvelles, %d sorties, plannings %s → %s, période %s → %s'
      % (len(ib), len(ia), len(ib - ia), len(ia - ib), a[1], b[1], '%s/%s' % (a[2], a[3]), '%s/%s' % (b[2], b[3])))
sys.exit(10)
EOF
}

if [ "$A_BLANC" = 1 ]; then
  TMPD="$(mktemp -d "${TMPDIR:-/tmp}/releve-planning.XXXXXX")"
  trap 'rm -rf "$TMPD"' EXIT
  mkdir -p "$TMPD/donnees"
  for f in "${FICHIERS[@]}"; do
    git -C "$DEPOT" show "origin/main:$f" > "$TMPD/donnees/$(basename "$f")" 2>/dev/null || rm -f "$TMPD/donnees/$(basename "$f")"
  done
  [ -f "$TMPD/donnees/index.json" ] || { dire "à blanc : index.json absent de origin/main"; exit 6; }
  cp "$TMPD/donnees/restrictions-dirmed.json" "$TMPD/avant.json" 2>/dev/null || : > "$TMPD/avant.json"
  dire "à blanc : passe et export avec le code de $DEPOT vers $TMPD/donnees ${PASSE[*]:-}"
  sh "$ICI/archiver_planning.sh" ${PASSE[@]+"${PASSE[@]}"} --exporter-site "$TMPD/donnees"; code=$?
  dire "à blanc : archiver_planning code $code"
  [ "$code" = 0 ] || exit "$code"
  bilan="$(compare "$TMPD/avant.json" "$TMPD/donnees/restrictions-dirmed.json")"; c=$?
  dire "à blanc : $bilan"
  if [ "$c" = 0 ]; then dire "à blanc : rien de neuf, aucune PR ne serait ouverte"; exit 0; fi
  ( cd "$TMPD/donnees" && for f in index.json; do
      git -C "$DEPOT" show "origin/main:$DONNEES_REL/$f" | diff -u - "$f" | sed -n '1,40p'; done ) | tee -a "$LOG"
  dire "à blanc : ferait git worktree add -b $BRANCHE $WT origin/main, commit de ${FICHIERS[*]}, push de $BRANCHE, gh pr create (non fusionnée)"
  exit 0
fi

# ---- passe réelle
git -C "$DEPOT" fetch --quiet origin main || { dire "git fetch impossible"; exit 1; }
if git -C "$DEPOT" show-ref --verify --quiet "refs/heads/$BRANCHE" || [ -e "$WT" ]; then
  dire "branche $BRANCHE ou dossier $WT déjà là : rien fait (retirer d'abord : git worktree remove $WT ; git branch -D $BRANCHE)"
  exit 5
fi
git -C "$DEPOT" worktree add --quiet -b "$BRANCHE" "$WT" origin/main || { dire "worktree impossible"; exit 1; }
if [ ! -f "$WT/outils/arretes/archiver_planning.sh" ]; then
  dire "outils/arretes/archiver_planning.sh absent de origin/main : rien fait"
  git -C "$DEPOT" worktree remove "$WT"; git -C "$DEPOT" branch -D "$BRANCHE" >/dev/null
  exit 6
fi
cp "$WT/$DONNEES_REL/restrictions-dirmed.json" "$WT/.avant-restrictions.json" 2>/dev/null || : > "$WT/.avant-restrictions.json"
sh "$WT/outils/arretes/archiver_planning.sh" ${PASSE[@]+"${PASSE[@]}"} --exporter-site "$WT/$DONNEES_REL"; code=$?
dire "archiver_planning code $code"
if [ "$code" != 0 ]; then dire "rien poussé ; worktree gardé : $WT"; exit "$code"; fi
bilan="$(compare "$WT/.avant-restrictions.json" "$WT/$DONNEES_REL/restrictions-dirmed.json")"; c=$?
rm -f "$WT/.avant-restrictions.json"
dire "$bilan"
if [ "$c" = 0 ]; then
  git -C "$DEPOT" worktree remove --force "$WT" && git -C "$DEPOT" branch -D "$BRANCHE" >/dev/null
  dire "rien de neuf : pas de PR, worktree et branche retirés"
  exit 0
fi
if ! (cd "$WT" && node outils/essais-arretes.mjs > "$ARCHIVE/essais-$JOUR.log" 2>&1); then
  dire "essais du module en échec ($ARCHIVE/essais-$JOUR.log) : rien poussé ; worktree gardé : $WT"
  exit 7
fi
n=$(tail -n 1 "$ARCHIVE/essais-$JOUR.log")
git -C "$WT" add -- "${FICHIERS[@]}" || exit 1
git -C "$WT" commit --quiet -m "données : restrictions programmées de la DIR Méditerranée, relevé du $JOUR

$bilan

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || { dire "commit impossible"; exit 1; }
git -C "$WT" push --quiet -u origin "$BRANCHE" || { dire "push impossible ; worktree gardé : $WT"; exit 1; }
url=$(cd "$WT" && gh pr create --repo "$DEPOT_GH" --base main --head "$BRANCHE" \
  --title "données : restrictions programmées DIRMED du $JOUR" \
  --body "Relevé hebdomadaire du planning de la DIR Méditerranée (archive : \`~/Developer/infrabox-releves/arretes-dirmed\`).

- $bilan
- Fichiers : \`restrictions-dirmed.json\` et la ligne DIRMED de \`index.json\` du module arretes, rien d'autre.
- Essais du module : $n

PR prête, **non fusionnée** : la mise en production attend ton oui.

🤖 Generated with [Claude Code](https://claude.com/claude-code)") || { dire "gh pr create impossible ; branche poussée : $BRANCHE"; exit 1; }
dire "PR ouverte (non fusionnée) : $url"
exit 0
