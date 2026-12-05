import { describe, expect, it } from '@jest/globals'

import type { PLCPou, PLCProjectData } from '../../../../../middleware/shared/ports/types'
import { ChartBuilder, doorChart } from '../../../../../middleware/shared/utils/sfc/__tests__/fixtures/chart-builder'
import type { SfcChart } from '../../../../../middleware/shared/utils/sfc/schema'
import type { PLCProjectData as SchemaPLCProjectData } from '../../../types/PLC/open-plc'
import { transpileToSt } from '..'
import { fromPortShape } from '../../transpile-from-port'
import { fromSchemaShape } from '../from-schema'

const sfcPou = (chart: SfcChart, pouType: PLCPou['pouType'] = 'program'): PLCPou => ({
  name: chart.name,
  pouType,
  interface: { variables: [], ...(pouType === 'function' ? { returnType: 'BOOL' } : {}) },
  body: { language: 'sfc', value: chart },
  documentation: '',
})

const project = (pous: PLCPou[], dataTypes: PLCProjectData['dataTypes'] = []): PLCProjectData => ({
  dataTypes,
  pous,
  configurations: { resource: { tasks: [], instances: [], globalVariables: [] } },
})

describe('an SFC POU in the transpiler', () => {
  it('becomes an ST POU with the variables of its chart', () => {
    const ir = fromPortShape(project([sfcPou(doorChart())]))
    const pou = ir.pous[0]

    expect(pou.body.language).toBe('st')
    expect(pou.body.value).toContain('_SFC_T1 := Init.X AND (X0 AND NOT LS1);')
    expect(pou.interface.variables.map((v) => v.name)).toEqual(
      expect.arrayContaining(['Init', 'Hap', 'Mbyll', '_SFC_T1', '_SFC_Init_T', '_SFC_D1']),
    )
    expect(ir.dataTypes.filter((dataType) => dataType.name === 'IOLOOM_SFC_STEP')).toHaveLength(1)
  })

  it('declares the step type once for two charts, and not at all without a chart', () => {
    const two = fromPortShape(project([sfcPou(doorChart('A')), sfcPou(doorChart('B'))]))
    const none = fromPortShape(project([{ ...sfcPou(doorChart()), body: { language: 'sfc', value: 'x := 1;' } }]))

    expect(two.dataTypes.map((dataType) => dataType.name)).toEqual(['IOLOOM_SFC_STEP'])
    expect(none.dataTypes).toEqual([])
    expect(none.pous[0].body).toEqual({ language: 'st', value: 'x := 1;' })
  })

  it('writes the step type and the generated declarations into the program', () => {
    const result = transpileToSt(fromPortShape(project([sfcPou(doorChart())])))

    expect(result.errors).toEqual([])
    expect(result.programSt).toMatch(/IOLOOM_SFC_STEP\s*:\s*STRUCT\s+X\s*:\s*BOOL;\s+T\s*:\s*TIME;/)
    expect(result.programSt).toMatch(/Init\s*:\s*IOLOOM_SFC_STEP\s*:=\s*\(X := TRUE\);/)
  })

  it('reports the faults of a chart as errors of its POU, and keeps the other POUs', () => {
    const b = new ChartBuilder('Broken')
    b.step('S0')
    const result = transpileToSt(fromPortShape(project([sfcPou(b.build()), sfcPou(doorChart())])))

    expect(result.errors).toEqual(['POU "Broken" (sfc body): The chart has no initial step.'])
    expect(result.pouNames).toEqual(['Door'])
  })

  it('refuses a chart in a function', () => {
    const result = transpileToSt(fromPortShape(project([sfcPou(doorChart('Fn'), 'function')])))

    expect(result.errors).toEqual([expect.stringContaining('A function cannot hold an SFC chart')])
  })

  it('gives the same IR through the schema shape of the main process', () => {
    const schema: SchemaPLCProjectData = {
      dataTypes: [],
      pous: [
        {
          type: 'program',
          data: {
            name: 'Door',
            language: 'sfc',
            variables: [],
            body: { language: 'sfc', value: doorChart() },
            documentation: '',
          },
        },
      ],
      configuration: { resource: { tasks: [], instances: [], globalVariables: [] } },
    } as unknown as SchemaPLCProjectData

    const fromSchema = fromSchemaShape(schema)
    const fromPort = fromPortShape(project([sfcPou(doorChart())]))

    expect(fromSchema.pous[0].body).toEqual(fromPort.pous[0].body)
    expect(fromSchema.pous[0].interface.variables).toEqual(fromPort.pous[0].interface.variables)
    expect(fromSchema.dataTypes).toEqual(fromPort.dataTypes)
  })
})
