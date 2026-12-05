#!/usr/bin/env bash
# Opens a QElectroTech project in QElectroTech, and passes when the project window opens with no
# error window. It runs in the exchange job of CI, under xvfb-run. A screenshot goes to $2.
#   open-in-qelectrotech.sh <project.qet> <screenshot.png> <text of the window title>
set -u
project="$1"
shot="$2"
title="$3"
qelectrotech "$project" >qelectrotech.log 2>&1 &
pid=$!
names=""
for _ in $(seq 1 90); do
  names="$(xdotool search --onlyvisible --name '.' getwindowname %@ 2>/dev/null || true)"
  if grep -qi -- "$title" <<<"$names"; then break; fi
  sleep 1
done
# Give the window the time to draw the diagram before the screenshot.
sleep 5
names="$(xdotool search --onlyvisible --name '.' getwindowname %@ 2>/dev/null || true)"
import -window root "$shot" || true
kill "$pid" 2>/dev/null || true
echo "The visible windows:"
echo "$names"
echo "The log of QElectroTech:"
cat qelectrotech.log
if ! grep -qi -- "$title" <<<"$names"; then
  echo "No window of QElectroTech names the project \"$title\"."
  exit 1
fi
if grep -Eqi 'error|erreur|fail|chec|impossible' <<<"$names"; then
  echo "QElectroTech shows an error window."
  exit 1
fi
echo "QElectroTech opened the project."
