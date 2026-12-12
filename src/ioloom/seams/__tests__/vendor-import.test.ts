import { readFileSync } from 'fs'
import { join } from 'path'

import { vendorElementsFromFile } from '../vendor-import'

const sample = (...parts: string[]) => readFileSync(join(__dirname, 'fixtures', 'vendor', ...parts), 'utf8')

describe('vendorElementsFromFile', () => {
  it('reads an L5X file by its extension, in either case', () => {
    const content = sample('l5x', 'udtBit.L5X')
    expect(vendorElementsFromFile('udtBit.L5X', content)?.dataTypes.map((d) => d.name)).toEqual(['udtBit'])
    expect(vendorElementsFromFile('udtbit.l5x', content)?.dataTypes.map((d) => d.name)).toEqual(['udtBit'])
  })

  it('reads a SimaticML file that has the xml extension', () => {
    const result = vendorElementsFromFile('block.xml', sample('simaticml', 'MCPVerify_FC_LAD_v3.xml'))
    expect(result?.pous.length).toBeGreaterThan(0)
  })

  it('leaves a PLCopen XML file and a Structured Text file to the upstream reader', () => {
    const plcopen = '<?xml version="1.0"?><project xmlns="http://www.plcopen.org/xml/tc6_0201"></project>'
    expect(vendorElementsFromFile('project.xml', plcopen)).toBeNull()
    expect(vendorElementsFromFile('main.st', 'PROGRAM main END_PROGRAM')).toBeNull()
  })
})
