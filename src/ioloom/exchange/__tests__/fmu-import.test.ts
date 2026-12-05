/**
 * @jest-environment node
 */
import JSZip from 'jszip'

import { readFmu, readModelDescription } from '../fmu-import'

const FMI2 = `<?xml version="1.0" encoding="UTF-8"?>
<fmiModelDescription fmiVersion="2.0" modelName="Tank" guid="{abc}">
  <CoSimulation modelIdentifier="Tank"/>
  <TypeDefinitions>
    <SimpleType name="Level"><Real unit="m"/></SimpleType>
  </TypeDefinitions>
  <DefaultExperiment startTime="0" stopTime="10" stepSize="0.05"/>
  <ModelVariables>
    <ScalarVariable name="time" valueReference="0" causality="independent"><Real/></ScalarVariable>
    <ScalarVariable name="valve" valueReference="1" causality="input" description="Open the valve"><Boolean start="false"/></ScalarVariable>
    <ScalarVariable name="h" valueReference="2" causality="output"><Real declaredType="Level"/></ScalarVariable>
    <ScalarVariable name="k" valueReference="3" causality="parameter" variability="fixed"><Real start="0.5" unit="1/s"/></ScalarVariable>
    <ScalarVariable name="n" valueReference="4" causality="output"><Integer/></ScalarVariable>
    <ScalarVariable name="x" valueReference="5" causality="local"><Real/></ScalarVariable>
    <ScalarVariable name="mode" valueReference="6" causality="input"><Enumeration declaredType="Mode" start="1"/></ScalarVariable>
  </ModelVariables>
</fmiModelDescription>`

const FMI3 = `<?xml version="1.0" encoding="UTF-8"?>
<fmiModelDescription fmiVersion="3.0" modelName="Tank3" instantiationToken="{def}">
  <ModelExchange modelIdentifier="Tank3"/>
  <CoSimulation modelIdentifier="Tank3"/>
  <TypeDefinitions>
    <Float64Type name="Level" unit="m"/>
  </TypeDefinitions>
  <ModelVariables>
    <Float64 name="time" valueReference="0" causality="independent"/>
    <Float64 name="h" valueReference="2" causality="output" declaredType="Level" start="1"/>
    <Boolean name="valve" valueReference="1" causality="input" start="false"/>
    <Int32 name="count" valueReference="3" causality="output"/>
    <Float64 name="area" valueReference="4" causality="structuralParameter" start="2"/>
    <Float64 name="v" valueReference="5" causality="output"><Dimension start="3"/></Float64>
    <String name="label" valueReference="6" causality="parameter"><Start value="a"/></String>
  </ModelVariables>
</fmiModelDescription>`

describe('readModelDescription', () => {
  it('reads the inputs, outputs, and parameters of FMI 2.0', () => {
    const d = readModelDescription(FMI2)
    expect(d).toMatchObject({
      modelName: 'Tank',
      fmiVersion: '2.0',
      modelIdentifier: 'Tank',
      token: '{abc}',
      interfaces: ['CoSimulation'],
      stepSize: 0.05,
    })
    expect(d.variables).toEqual([
      {
        name: 'valve',
        valueReference: 1,
        causality: 'input',
        type: 'Boolean',
        kind: 'boolean',
        start: 'false',
        description: 'Open the valve',
      },
      { name: 'h', valueReference: 2, causality: 'output', type: 'Real', kind: 'real', unit: 'm' },
      { name: 'k', valueReference: 3, causality: 'parameter', type: 'Real', kind: 'real', start: '0.5', unit: '1/s' },
      { name: 'n', valueReference: 4, causality: 'output', type: 'Integer', kind: 'integer' },
      { name: 'mode', valueReference: 6, causality: 'input', type: 'Enumeration', kind: 'integer', start: '1' },
    ])
  })

  it('reads the variables of FMI 3.0 in the order of their value references', () => {
    const d = readModelDescription(FMI3)
    expect(d).toMatchObject({ fmiVersion: '3.0', token: '{def}', interfaces: ['ModelExchange', 'CoSimulation'] })
    expect(d).not.toHaveProperty('stepSize')
    expect(d.variables.map((v) => [v.name, v.causality, v.kind, v.unit])).toEqual([
      ['valve', 'input', 'boolean', undefined],
      ['h', 'output', 'real', 'm'],
      ['count', 'output', 'integer', undefined],
      ['area', 'parameter', 'real', undefined],
      // An array variable does not link to a signal.
      ['v', 'output', 'other', undefined],
      ['label', 'parameter', 'string', undefined],
    ])
    expect(d.variables.find((v) => v.name === 'label')?.start).toBe('a')
  })

  it('refuses another FMI version and a file with no interface', () => {
    expect(() => readModelDescription('<fmiModelDescription fmiVersion="1.0"/>')).toThrow(
      'IOloom reads FMI 2.0 and 3.0',
    )
    expect(() => readModelDescription('<fmiModelDescription fmiVersion="2.0"/>')).toThrow('not for Model Exchange')
    expect(() => readModelDescription('<other/>')).toThrow('no <fmiModelDescription>')
    expect(() =>
      readModelDescription(
        '<fmiModelDescription fmiVersion="3.0"><ScheduledExecution modelIdentifier="C"/></fmiModelDescription>',
      ),
    ).toThrow('only for Scheduled Execution')
  })
})

describe('readFmu', () => {
  it('reads the model description, the platforms of the binaries, and the sources from the zip', async () => {
    const zip = new JSZip()
    zip.file('modelDescription.xml', FMI2)
    zip.file('binaries/linux64/Tank.so', 'x')
    zip.file('binaries/win64/Tank.dll', 'x')
    zip.file('sources/all.c', 'int x;')
    const fmu = await readFmu(await zip.generateAsync({ type: 'uint8array' }), 'Tank.fmu')
    expect(fmu).toMatchObject({
      fileName: 'Tank.fmu',
      modelName: 'Tank',
      platforms: ['linux64', 'win64'],
      hasSources: true,
      links: [],
    })
    expect(fmu.id).not.toBe('')
  })

  it('refuses a file that is not a zip, and a zip with no model description', async () => {
    await expect(readFmu(new TextEncoder().encode('text'), 'a.fmu')).rejects.toThrow('not a zip file')
    const zip = new JSZip()
    zip.file('other.txt', 'x')
    await expect(readFmu(await zip.generateAsync({ type: 'uint8array' }), 'b.fmu')).rejects.toThrow(
      'no modelDescription.xml',
    )
  })
})
