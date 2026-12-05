import { PDFDocument } from 'pdf-lib'

import type { Report } from '../../reports/reports'
import { columnWidths, fit, reportPdf, rowsPerPage } from '../report-pdf'

const report = (rows: number): Report => ({
  kind: 'wires',
  title: 'Wire list',
  columns: ['Wire', 'From', 'To'],
  rows: Array.from({ length: rows }, (_, i) => [String(i + 1), `-S${i}:1`, `-A1:DI${i}`]),
})

/** One unit of width for each character. */
const chars = (t: string) => t.length

describe('reportPdf', () => {
  it('writes A4 landscape pages, as many as the rows need, with the title in the document', async () => {
    const doc = await PDFDocument.load(await reportPdf(report(rowsPerPage() + 1), 'Mixer'))
    expect(doc.getPageCount()).toBe(2)
    expect(doc.getPage(0).getSize()).toEqual({ width: 842, height: 595 })
    expect(doc.getTitle()).toBe('Wire list: Mixer')
  })

  it('writes one page for a report with no rows', async () => {
    const doc = await PDFDocument.load(await reportPdf(report(0), 'Mixer'))
    expect(doc.getPageCount()).toBe(1)
  })
})

describe('the layout of the table', () => {
  it('gives each column a width that fills the total, in the proportion of its longest text', () => {
    const widths = columnWidths(
      chars,
      { ...report(0), columns: ['A', 'B'], rows: [['x'.repeat(48), 'y'.repeat(24)]] },
      300,
    )
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(300)
    expect(widths[0]).toBeCloseTo(200)
  })

  it('cuts a text that is too long for its column, with an ellipsis', () => {
    expect(fit(chars, 'Start push button', 8)).toBe('Start p…')
    expect(fit(chars, 'Start', 8)).toBe('Start')
  })
})
