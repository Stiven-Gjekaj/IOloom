import type { PLCProjectData } from '@root/middleware/shared/ports/open-plc-types'

import { parsePlcopenXml } from '../../../../../frontend/utils/PLC/xml-parser'
import { PlcopenXmlGenerator } from '../plcopen-xml-generator'

const emptyProject = (): PLCProjectData =>
  ({
    pous: [],
    dataTypes: [],
    configuration: { resource: { tasks: [], instances: [], globalVariables: [] } },
  }) as unknown as PLCProjectData

describe('the headers of a PLCopen export', () => {
  it('names the project, so that an importing tool shows its real name', () => {
    const xml = PlcopenXmlGenerator(emptyProject(), { projectName: 'Tank Fill' }).data
    expect(xml).toContain('<contentHeader name="Tank Fill"')
    expect(parsePlcopenXml(xml).projectName).toBe('Tank Fill')
  })

  it('names IOloom as the product that wrote the file', () => {
    const xml = PlcopenXmlGenerator(emptyProject()).data
    expect(xml).toContain('companyName="IOloom" productName="IOloom"')
  })
})
