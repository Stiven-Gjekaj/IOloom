#!/usr/bin/env bash
# Opens a DXF drawing in LibreCAD and prints it to PDF with the dxf2pdf command of LibreCAD, which
# fits the drawing to the page (-a). It passes when LibreCAD writes a PDF page with the drawing. It
# runs in the exchange job of CI, under xvfb-run. LibreCAD writes the PDF next to the drawing.
#   open-in-librecad.sh <drawing.dxf>
set -eu
drawing="$1"
out="${drawing%.dxf}.pdf"
librecad dxf2pdf -a "$drawing" 2>&1 | tee librecad.log
test -s "$out" || { echo "LibreCAD wrote no PDF."; exit 1; }
pdfinfo "$out"
pages="$(pdfinfo "$out" | awk '/^Pages:/ {print $2}')"
test "$pages" -ge 1 || { echo "The PDF of LibreCAD has no page."; exit 1; }
# An empty drawing gives a page with almost no bytes; the Tank Fill sheet gives many.
size="$(stat -c %s "$out")"
echo "The PDF has $size bytes."
test "$size" -gt 3000 || { echo "The PDF of LibreCAD is too small to hold the drawing."; exit 1; }
echo "LibreCAD opened the drawing."
