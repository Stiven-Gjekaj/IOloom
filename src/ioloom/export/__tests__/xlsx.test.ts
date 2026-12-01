import JSZip from 'jszip'

import { columnIndex, columnName, readXlsx, writeXlsx } from '../xlsx'

describe('the XLSX workbook', () => {
  it('names the columns', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA'])
    expect(['A1', 'Z9', 'AA3', 'AAA1'].map(columnIndex)).toEqual([0, 25, 26, 702])
  })

  it('reads back what it writes, with special characters and empty cells', async () => {
    const rows = [
      ['Name', 'Comment', 'Empty'],
      ['Start', 'A & B <"x"> éè 中', ''],
      ['  Space  ', '0010', '1E3'],
    ]
    expect(await readXlsx(await writeXlsx(rows, 'I/O list'))).toEqual(rows)
  })

  it('reads shared strings, rich text, numbers, and gaps, as Excel writes them', async () => {
    const zip = new JSZip()
    zip.file(
      'xl/workbook.xml',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" sheetId="1" r:id="rId3"/></sheets></workbook>',
    )
    zip.file(
      'xl/_rels/workbook.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="x" Target="worksheets/data.xml"/></Relationships>',
    )
    zip.file(
      'xl/sharedStrings.xml',
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Name</t></si><si><r><t>Sta</t></r><r><t xml:space="preserve">rt </t></r></si></sst>',
    )
    zip.file(
      'xl/worksheets/data.xml',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>12.5</v></c></row>' +
        '<row r="3"><c r="B3" t="s"><v>1</v></c></row>' +
        '</sheetData></worksheet>',
    )
    const data = await zip.generateAsync({ type: 'uint8array' })
    expect(await readXlsx(data)).toEqual([['Name', '', '12.5'], [], ['', 'Start ']])
  })

  it('refuses a file that is not a workbook', async () => {
    await expect(readXlsx(new TextEncoder().encode('Name,Type'))).rejects.toThrow('not an XLSX workbook')
  })
})
