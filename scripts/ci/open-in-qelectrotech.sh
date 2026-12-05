#!/usr/bin/env bash
# Opens a QElectroTech project in QElectroTech, and saves it again with Save As, so that a test can
# read what QElectroTech wrote. It runs in the exchange job of CI, under xvfb-run. It passes when
# QElectroTech opens the project with no error window and writes the copy.
#   open-in-qelectrotech.sh <project.qet> <copy.qet> <screenshot.png>
set -u
project="$1"
copy="$2"
shot="$3"
names() { xdotool search --onlyvisible --name '.' getwindowname %@ 2>/dev/null || true; }
# xvfb has no window manager, and a window cannot take the focus with none. Openbox is a small one.
openbox >openbox.log 2>&1 &
wm=$!
sleep 2
qelectrotech "$project" >qelectrotech.log 2>&1 &
pid=$!
for _ in $(seq 1 90); do
  if names | grep -qx 'QElectroTech'; then break; fi
  sleep 1
done
# Give the window the time to read the project and draw the diagram.
sleep 8
import -window root "$shot" || true
echo "The visible windows:"
names
if names | grep -Eqi 'error|erreur|fail|chec|impossible'; then
  echo "QElectroTech shows an error window."
  kill "$pid" "$wm" 2>/dev/null || true
  exit 1
fi
# Save As: a click in the drawing gives the window the keyboard, and Ctrl+Shift+S opens the file
# dialog. If no dialog opens, the File menu does it: Alt+F opens the menu, and "a" is the key of
# its Save As entry.
window="$(xdotool search --onlyvisible --name '^QElectroTech$' | head -1)"
xdotool windowactivate --sync "$window" 2>/dev/null || xdotool windowfocus --sync "$window"
xdotool mousemove 500 400 click 1
sleep 1
before="$(names | wc -l)"
xdotool key --clearmodifiers ctrl+shift+s
sleep 3
if [ "$(names | wc -l)" -le "$before" ]; then
  echo "No dialog after Ctrl+Shift+S; the check uses the File menu."
  xdotool key --clearmodifiers alt+f
  sleep 1
  import -window root "${shot%.png}-file-menu.png" || true
  xdotool key a
  sleep 3
fi
echo "The visible windows after Save As:"
names
import -window root "${shot%.png}-save-as.png" || true
xdotool key --clearmodifiers ctrl+a
xdotool type --delay 20 "$copy"
xdotool key --clearmodifiers Return
for _ in $(seq 1 30); do
  if [ -s "$copy" ]; then break; fi
  sleep 1
done
sleep 2
kill "$pid" "$wm" 2>/dev/null || true
echo "The log of QElectroTech:"
grep -v 'Driver not loaded' qelectrotech.log || true
if [ ! -s "$copy" ]; then
  echo "QElectroTech did not save the copy $copy."
  exit 1
fi
echo "QElectroTech opened the project and saved it as $copy ($(stat -c %s "$copy") bytes)."
