// A small reader and writer of XLSX workbooks for a table of text. The writer makes one sheet
// with inline strings. The reader takes the first sheet, with shared strings, inline strings, and
// numbers, as Excel and LibreOffice write them. This file has no dependency on Node, Electron, or React.
import { XMLParser } from 'fast-xml-parser'
import JSZip from 'jszip'

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // XML 1.0 does not permit most control characters.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

/** The column letters of a column number from 0: 0 is "A", 26 is "AA". */
export function columnName(n: number): string {
  let s = ''
  for (let k = n + 1; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s
  return s
}

/** The column number from 0 of a cell reference such as "AB12". */
export function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A'
  let n = 0
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64)
  return n - 1
}

/** Writes a workbook with one sheet. The first row is bold and stays at the top. */
export async function writeXlsx(rows: string[][], sheetName = 'Sheet1'): Promise<Uint8Array> {
  const zip = new JSZip()
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  zip.file(
    '[Content_Types].xml',
    `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `${xml}<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>` +
      `<sheet name="${esc(sheetName.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
  )
  zip.file(
    'xl/styles.xml',
    `${xml}<styleSheet xmlns="${ns}">` +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      // Text format (@): Excel keeps "0010" and "1E3" as text when the user edits a cell.
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
      '</styleSheet>',
  )
  const width = Math.max(1, ...rows.map((r) => r.length))
  const widths = Array.from({ length: width }, (_, c) =>
    Math.min(60, Math.max(8, ...rows.map((r) => (r[c] ?? '').length + 2))),
  )
  const body = rows
    .map(
      (r, i) =>
        `<row r="${i + 1}">${r
          .map(
            (c, j) =>
              `<c r="${columnName(j)}${i + 1}" s="${i === 0 ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${esc(c)}</t></is></c>`,
          )
          .join('')}</row>`,
    )
    .join('')
  zip.file(
    'xl/worksheets/sheet1.xml',
    `${xml}<worksheet xmlns="${ns}" xmlns:r="${rel}">` +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      `<cols>${widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
      `<sheetData>${body}</sheetData></worksheet>`,
  )
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

type XNode = Record<string, unknown>
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: false,
  isArray: (name) => ['row', 'c', 'si', 'r', 'sheet', 'Relationship'].includes(name),
})
const list = (v: unknown): XNode[] => (Array.isArray(v) ? (v as XNode[]) : v ? [v as XNode] : [])
const text = (v: unknown): string => {
  if (v === undefined || v === null) return ''
  if (typeof v === 'string' || typeof v === 'number') return String(v)
  const n = v as XNode
  return '#text' in n ? String(n['#text']) : ''
}
// The text of a rich string: the plain <t>, or the <t> of each run <r>.
const richText = (n: XNode | undefined): string =>
  n
    ? 't' in n
      ? text(n.t)
      : list(n.r)
          .map((r) => text(r.t))
          .join('')
    : ''

/** Reads the first sheet of a workbook as rows of text. An empty cell gives "". */
export async function readXlsx(data: Uint8Array): Promise<string[][]> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(data)
  } catch {
    throw new Error('The file is not an XLSX workbook.')
  }
  const read = async (path: string): Promise<XNode | null> => {
    const f = zip.file(path)
    return f ? (parser.parse(await f.async('string')) as XNode) : null
  }
  const workbook = await read('xl/workbook.xml')
  if (!workbook) throw new Error('The file is not an XLSX workbook: it has no xl/workbook.xml.')
  const firstSheet = list(((workbook.workbook as XNode)?.sheets as XNode)?.sheet)[0]
  const rels = await read('xl/_rels/workbook.xml.rels')
  const target = list((rels?.Relationships as XNode)?.Relationship).find((r) => r['@Id'] === firstSheet?.['@id'])?.[
    '@Target'
  ] as string | undefined
  const sheetPath = target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : 'xl/worksheets/sheet1.xml'
  const sheet = await read(sheetPath)
  if (!sheet) throw new Error(`The workbook has no sheet at ${sheetPath}.`)
  const shared = await read('xl/sharedStrings.xml')
  const strings = list((shared?.sst as XNode)?.si).map(richText)
  const rows: string[][] = []
  for (const r of list(((sheet.worksheet as XNode)?.sheetData as XNode)?.row)) {
    const index = Number(r['@r'] ?? rows.length + 1) - 1
    const row: string[] = []
    for (const c of list(r.c)) {
      const col = typeof c['@r'] === 'string' ? columnIndex(c['@r']) : row.length
      const t = c['@t']
      let value: string
      if (t === 's') value = strings[Number(text(c.v))] ?? ''
      else if (t === 'inlineStr') value = richText(c.is as XNode)
      else value = text(c.v)
      while (row.length < col) row.push('')
      row[col] = value
    }
    while (rows.length < index) rows.push([])
    rows[index] = row
  }
  return rows
}
