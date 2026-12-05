// Writes a report of the schematic as a PDF table: A4 landscape pages, the title and the project at
// the top, the column names on each page, and the page number at the bottom. This file has no
// dependency on Node, Electron, or React.
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from 'pdf-lib'

import type { Report } from '../reports/reports'
import type { PdfFonts } from './pdf'

/** A4 landscape, in points. */
export const REPORT_PAGE = { width: 842, height: 595, margin: 36 } as const
const SIZE = 8
const ROW = 14
const GAP = 8

/** The widths of the columns: each column gets a part of the width as its longest text, with a minimum. */
export function columnWidths(widthOf: (text: string) => number, report: Report, total: number): number[] {
  const longest = report.columns.map((c, i) => Math.max(widthOf(c), ...report.rows.map((r) => widthOf(r[i] ?? '')), 24))
  // A long text column (for example a comment) cannot take the whole page.
  const capped = longest.map((w) => Math.min(w, total * 0.4))
  const sum = capped.reduce((a, b) => a + b, 0)
  return capped.map((w) => (w / sum) * total)
}

/** The text, cut with an ellipsis so that it fits the width. */
export function fit(widthOf: (text: string) => number, text: string, width: number): string {
  if (widthOf(text) <= width) return text
  let cut = text
  while (cut.length > 0 && widthOf(`${cut}…`) > width) cut = cut.slice(0, -1)
  return cut.length > 0 ? `${cut}…` : ''
}

/** The rows that one page holds under its heading. */
export const rowsPerPage = (): number => Math.floor((REPORT_PAGE.height - 2 * REPORT_PAGE.margin - 70) / ROW)

/** Writes the report as a PDF. With no fonts, the PDF uses Helvetica. */
export async function reportPdf(report: Report, project: string, fonts?: PdfFonts): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  let font: PDFFont
  let bold: PDFFont
  if (fonts) {
    doc.registerFontkit(fontkit)
    font = await doc.embedFont(fonts.regular, { subset: true })
    bold = font
  } else {
    font = await doc.embedFont(StandardFonts.Helvetica)
    bold = await doc.embedFont(StandardFonts.HelveticaBold)
  }
  doc.setTitle(`${report.title}: ${project}`)
  doc.setCreator('IOloom')
  doc.setProducer('IOloom')

  const { width, height, margin } = REPORT_PAGE
  const widthOf = (t: string) => font.widthOfTextAtSize(t, SIZE)
  const tableWidth = width - 2 * margin
  const widths = columnWidths(widthOf, report, tableWidth - GAP * (report.columns.length - 1))
  const perPage = rowsPerPage()
  const pageCount = Math.max(1, Math.ceil(report.rows.length / perPage))
  const grey = rgb(0.45, 0.45, 0.45)

  const drawRow = (page: PDFPage, cells: string[], y: number, f: PDFFont) => {
    let x = margin
    cells.forEach((c, i) => {
      page.drawText(fit(widthOf, c, widths[i]), { x, y, size: SIZE, font: f })
      x += widths[i] + GAP
    })
  }

  for (let p = 0; p < pageCount; p++) {
    const page = doc.addPage([width, height])
    let y = height - margin - 14
    page.drawText(report.title, { x: margin, y, size: 14, font: bold })
    page.drawText(project, { x: margin, y: y - 16, size: 9, font, color: grey })
    y -= 44
    drawRow(page, report.columns, y, bold)
    page.drawLine({ start: { x: margin, y: y - 4 }, end: { x: width - margin, y: y - 4 }, thickness: 0.75 })
    const rows = report.rows.slice(p * perPage, (p + 1) * perPage)
    rows.forEach((r, i) => drawRow(page, r, y - (i + 1) * ROW - 2, font))
    if (report.rows.length === 0)
      page.drawText('This report has no rows.', { x: margin, y: y - ROW - 2, size: SIZE, font, color: grey })
    const footer = `Page ${p + 1} / ${pageCount}`
    page.drawText(footer, { x: width - margin - widthOf(footer), y: margin - 14, size: SIZE, font, color: grey })
  }
  return doc.save()
}
