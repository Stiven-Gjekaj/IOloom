import { addSheet } from '../../model/ops'
import { emptySchematic, type Schematic } from '../../model/schematic'
import { contentsPages, contentsRowsPerPage, type SheetOp } from '../sheet-ops'

const withSheets = (count: number): Schematic => {
  let s = emptySchematic()
  for (let i = 1; i <= count; i++)
    s = addSheet(s, {
      title: `Sheet title ${i}`,
      date: '2026-12-05',
      revision: i === 2 ? 'C' : 'A',
      project: 'Mixer',
    }).schematic
  return s
}

const texts = (ops: SheetOp[]) => ops.flatMap((o) => (o.kind === 'text' ? [o.text] : []))

/** The rows of the table: the texts on one line, by the y of the line. */
const rows = (ops: SheetOp[]) => {
  const byY = new Map<number, string[]>()
  for (const o of ops) if (o.kind === 'text' && o.size === 9) byY.set(o.y, [...(byY.get(o.y) ?? []), o.text])
  return [...byY.entries()].sort(([a], [b]) => a - b).map(([, t]) => t)
}

describe('contentsPages', () => {
  it('lists each sheet with its number, title, date, revision, and page in the PDF', () => {
    const [page] = contentsPages(withSheets(2))
    const table = rows(page).filter((r) => r.length === 5)
    expect(table).toEqual([
      ['Sheet', 'Title', 'Date', 'Revision', 'Page'],
      ['1', 'Sheet title 1', '2026-12-05', 'A', '2'],
      ['2', 'Sheet title 2', '2026-12-05', 'C', '3'],
    ])
  })

  it('has the title block of the first sheet, with the title and the sheet label Contents', () => {
    const t = texts(contentsPages(withSheets(2))[0])
    expect(t).toEqual(expect.arrayContaining(['Contents', 'Mixer', 'Sheet']))
    expect(t).not.toContain('1 / 2')
  })

  it('goes on to a second page when the sheets do not fit on one, and counts the pages', () => {
    const n = contentsRowsPerPage() + 3
    const pages = contentsPages(withSheets(n))
    expect(pages).toHaveLength(2)
    expect(texts(pages[1])).toContain('Contents 2 / 2')
    const last = rows(pages[1])
      .filter((r) => r.length === 5)
      .pop()
    expect(last).toEqual([String(n), `Sheet title ${n}`, '2026-12-05', 'A', String(n + 2)])
  })

  it('gives nothing for a schematic with no sheet', () => {
    expect(contentsPages(emptySchematic())).toEqual([])
  })
})
