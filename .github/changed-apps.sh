#!/bin/bash
# Prints the desktop apps to build, as a JSON list of the job prefixes in workflows/desktop-apps.yml.
#   changed-apps.sh all      every app
#   changed-apps.sh <base>   the apps whose files differ between commit <base> and HEAD
# README.md, LICENSE and the workflow itself don't rebuild anything: each app picks them up at its next
# build. To rebuild every app: GitHub > Actions > Desktop apps > Run workflow.
set -euo pipefail

ALL="timer calc field notes ruler shapes reading netleds clockbar notepad paint citorio diskled signal"

# The app each changed file belongs to
app_of() {
  case "$f" in
    desktop-apps/sticky-notes-android/apps-script/*|desktop-apps/sticky-notes-android/README.md) ;; # not in the app
    desktop-apps/README.md|desktop-apps/LICENSE) ;;
    desktop-apps/countdown-timer/*|desktop-apps/countdown-timer-mac/*) echo timer ;;
    desktop-apps/physics-calculator/*|tools/teaching/notebook_calculator.html) echo calc ;;
    desktop-apps/field-timer/*) echo field ;;
    desktop-apps/sticky-notes/*|desktop-apps/sticky-notes-mac/*|desktop-apps/sticky-notes-android/*) echo notes ;;
    desktop-apps/screen-ruler/*) echo ruler ;;
    desktop-apps/screen-shapes/*) echo shapes ;;
    desktop-apps/reading-window/*) echo reading ;;
    desktop-apps/net-leds/*) echo netleds ;;
    desktop-apps/clock-bar/*) echo clockbar ;;
    desktop-apps/win95-kit/*) echo notepad; echo paint ;; # shared by both
    desktop-apps/notepad-95/*) echo notepad ;;
    desktop-apps/paint-95/*) echo paint ;;
    desktop-apps/citorio/*) echo citorio ;;
    desktop-apps/disk-led/*) echo diskled ;;
    desktop-apps/signal-studio/*) echo signal ;;
    desktop-apps/*) echo "::warning::No app in .github/changed-apps.sh for $f" >&2 ;;
  esac
}

if [ "$1" = all ]; then
  apps=$ALL
else
  files=$(git diff --name-only --no-renames "$1" HEAD)
  apps=$(while IFS= read -r f; do app_of; done <<< "$files" | sort -u)
fi

list=""
for a in $apps; do list="$list,\"$a\""; done
echo "[${list#,}]"
