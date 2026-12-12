/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parse } from 'strucpp'

import { serializeTextualPouToString } from '../../../frontend/utils/PLC/pou-text-serializer'
import type { PLCPou, PLCVariable } from '../../../middleware/shared/ports/types'
import { iecLiteral, iecType, isSimaticMl, simaticMlToElements } from '../simaticml-import'

const VENDOR = join(__dirname, 'fixtures', 'vendor', 'simaticml')
const sample = (name: string) => readFileSync(join(VENDOR, name), 'utf8')

/** A SimaticML document that holds the blocks. */
const doc = (blocks: string) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<Document><Engineering version="V18" />${blocks}</Document>`

/** A block of this kind, with an interface (in the namespace version) and compile units. */
const block = (kind: string, name: string, sections: string, units = '', ns = 'v4') =>
  `<SW.Blocks.${kind} ID="0"><AttributeList><Interface>` +
  `<Sections xmlns="http://www.siemens.com/automation/Openness/SW/Interface/${ns}">${sections}</Sections>` +
  `</Interface><Name>${name}</Name><ProgrammingLanguage>LAD</ProgrammingLanguage></AttributeList>` +
  `<ObjectList>${units}</ObjectList></SW.Blocks.${kind}>`

const section = (name: string, members: string) => `<Section Name="${name}">${members}</Section>`
const member = (name: string, datatype: string, inner = '') =>
  `<Member Name="${name}" Datatype="${datatype.replace(/"/g, '&quot;')}">${inner}</Member>`

const variable = (pou: PLCPou, name: string): PLCVariable | undefined =>
  pou.interface?.variables.find((v) => v.name === name)

/** The parser errors of the POU, written back to ST as the project saves it. */
const stErrors = (pou: PLCPou): string[] => {
  const result = parse(serializeTextualPouToString(pou)) as { errors?: { message: string }[] }
  return (result.errors ?? []).map((e) => e.message)
}

describe('isSimaticMl', () => {
  it('accepts a SimaticML document with a byte order mark', () => {
    expect(isSimaticMl(sample('TgpUnit_TemplateFC_FBD.xml'))).toBe(true)
    expect(isSimaticMl(sample('MCPVerify_FC_LAD_v3.xml'))).toBe(true)
  })

  it('refuses a PLCopen XML file and a Document without Engineering', () => {
    const plcopen =
      '<?xml version="1.0" encoding="utf-8"?>\n<project xmlns="http://www.plcopen.org/xml/tc6_0201">' +
      '<fileHeader companyName="x"/><contentHeader name="p"/></project>'
    expect(isSimaticMl(plcopen)).toBe(false)
    expect(isSimaticMl('<Document><Other/></Document>')).toBe(false)
    expect(() => simaticMlToElements(plcopen)).toThrow(/not a SimaticML file/)
  })
})

describe('the types and the literals', () => {
  it('maps the types of TIA Portal to IEC types', () => {
    expect(iecType('Bool')).toBe('BOOL')
    expect(iecType('DWord')).toBe('DWORD')
    expect(iecType('ULInt')).toBe('ULINT')
    expect(iecType('String[20]')).toBe('STRING[20]')
    expect(iecType('"Motor Data"')).toBe('Motor_Data')
    expect(iecType('Array[0..9] of Int')).toBe('ARRAY[0..9] OF INT')
    expect(iecType('Array[1..2, 0..3] of "UdtA"')).toBe('ARRAY[1..2, 0..3] OF UdtA')
    expect(iecType('TON_TIME')).toBe('TON')
    expect(iecType('IEC_TIMER', 'TOF')).toBe('TOF')
    expect(iecType('LTime')).toBeNull()
    expect(iecType('Array[0..9] of Variant')).toBeNull()
  })

  it('maps the literals of TIA Portal to IEC literals', () => {
    expect(iecLiteral('W#16#FF')).toBe('16#FF')
    expect(iecLiteral('true')).toBe('TRUE')
    expect(iecLiteral('S5T#2S')).toBe('T#2S')
    expect(iecLiteral('T#5s')).toBe('T#5s')
    expect(iecLiteral('12')).toBe('12')
  })
})

describe('the interface', () => {
  it('reads the LAD sample as a FUNCTION with its variables', () => {
    const { pous, warnings } = simaticMlToElements(sample('MCPVerify_FC_LAD_v3.xml'))
    expect(pous).toHaveLength(1)
    const [fc] = pous
    expect(fc.name).toBe('MCPVerify_FC_LAD_v3')
    expect(fc.pouType).toBe('function')
    expect(fc.interface?.returnType).toBe('BOOL')
    expect(warnings.some((w) => /returns Void/.test(w))).toBe(true)
    expect(variable(fc, 'CmpA')).toMatchObject({ class: 'input', type: { definition: 'base-type', value: 'INT' } })
    expect(variable(fc, 'OutLt')).toMatchObject({ class: 'output', type: { value: 'BOOL' } })
    expect(fc.documentation).toContain('MCP LAD v3')
  })

  it('reads all classes of the FBD sample and warns for LTime', () => {
    const { pous, warnings } = simaticMlToElements(sample('TgpUnit_TemplateFC_FBD.xml'))
    const [fc] = pous
    expect(fc.name).toBe('TgpUnit_TemplateFC_FBD')
    expect(variable(fc, 'InputDWord')).toMatchObject({ class: 'input', type: { value: 'DWORD' } })
    expect(variable(fc, 'OutputLReal')).toMatchObject({ class: 'output', type: { value: 'LREAL' } })
    expect(variable(fc, 'InOutUSInt')).toMatchObject({ class: 'inOut', type: { value: 'USINT' } })
    // A FUNCTION has no static data: its Temp members are plain VAR.
    expect(variable(fc, 'TempTime')).toMatchObject({ class: 'local', type: { value: 'TIME' } })
    expect(variable(fc, 'InputLTime')).toBeUndefined()
    expect(warnings.some((w) => w.includes('"InputLTime"') && w.includes('LTime'))).toBe(true)
  })

  it('maps the sections of an FB in the namespace v3, with start values, arrays, and UDTs', () => {
    const xml = doc(
      block(
        'FB',
        'Valve',
        section('Input', member('Open', 'Bool')) +
          section('Output', member('Pos', 'Real')) +
          section('InOut', member('Cfg', '"Valve Cfg"')) +
          section('Static', member('Hist', 'Array[0..4] of Int') + member('Delay', 'TON_TIME')) +
          section('Temp', member('Scratch', 'DInt')) +
          section('Constant', member('Limit', 'Word', '<StartValue>W#16#FF</StartValue>')),
        '',
        'v3',
      ),
    )
    const { pous } = simaticMlToElements(xml)
    const [fb] = pous
    expect(fb.pouType).toBe('function-block')
    expect(variable(fb, 'Open')?.class).toBe('input')
    expect(variable(fb, 'Pos')?.class).toBe('output')
    expect(variable(fb, 'Cfg')).toMatchObject({
      class: 'inOut',
      type: { definition: 'user-data-type', value: 'Valve_Cfg' },
    })
    expect(variable(fb, 'Hist')).toMatchObject({ class: 'local', type: { definition: 'array' } })
    expect(variable(fb, 'Delay')?.type.value).toBe('TON')
    expect(variable(fb, 'Scratch')?.class).toBe('temp')
    expect(variable(fb, 'Limit')).toMatchObject({ class: 'local', flag: 'constant', initialValue: '16#FF' })
  })

  it('reads an OB as a PROGRAM and a PlcStruct as a STRUCT, and warns for a GlobalDB', () => {
    const udt =
      '<SW.Types.PlcStruct ID="1"><AttributeList><Interface>' +
      '<Sections xmlns="http://www.siemens.com/automation/Openness/SW/Interface/v5">' +
      section('None', member('Speed', 'Real') + member('Running', 'Bool')) +
      '</Sections></Interface><Name>Motor</Name></AttributeList></SW.Types.PlcStruct>'
    const db = '<SW.Blocks.GlobalDB ID="2"><AttributeList><Name>Data</Name></AttributeList></SW.Blocks.GlobalDB>'
    const ob = block(
      'OB',
      'Main',
      section('Input', member('Initial_Call', 'Bool')) + section('Temp', member('t', 'Int')),
    )
    const { pous, dataTypes, warnings } = simaticMlToElements(doc(ob + udt + db))
    expect(pous[0]).toMatchObject({ name: 'Main', pouType: 'program' })
    expect(variable(pous[0], 'Initial_Call')?.class).toBe('temp')
    expect(dataTypes).toHaveLength(1)
    expect(dataTypes[0]).toMatchObject({ name: 'Motor', derivation: 'structure' })
    expect(dataTypes[0].derivation === 'structure' && dataTypes[0].variable.map((v) => v.name)).toEqual([
      'Speed',
      'Running',
    ])
    expect(warnings.some((w) => w.startsWith('Data:') && /global data block/.test(w))).toBe(true)
  })

  it('gives a FUNCTION with the return type of the Return section', () => {
    const xml = doc(
      block('FC', 'Scale', section('Input', member('x', 'Int')) + section('Return', member('Ret_Val', 'Real'))),
    )
    const { pous, warnings } = simaticMlToElements(xml)
    expect(pous[0].interface?.returnType).toBe('REAL')
    expect(warnings).toEqual([])
    expect(stErrors(pous[0])).toEqual([])
  })
})

/** A compile unit (network) in a language, with a title. */
const unit = (language: string, source: string, title = '') =>
  `<SW.Blocks.CompileUnit ID="3" CompositionName="CompileUnits"><AttributeList>` +
  `<NetworkSource>${source}</NetworkSource><ProgrammingLanguage>${language}</ProgrammingLanguage>` +
  `</AttributeList><ObjectList><MultilingualText ID="6" CompositionName="Title"><ObjectList>` +
  `<MultilingualTextItem ID="7" CompositionName="Items"><AttributeList><Culture>en-US</Culture>` +
  `<Text>${title}</Text></AttributeList></MultilingualTextItem></ObjectList></MultilingualText>` +
  `</ObjectList></SW.Blocks.CompileUnit>`

const local = (uid: number, name: string) =>
  `<Access Scope="LocalVariable" UId="${uid}"><Symbol><Component Name="${name}" /></Symbol></Access>`
const literal = (uid: number, value: string) =>
  `<Access Scope="LiteralConstant" UId="${uid}"><Constant><ConstantValue>${value}</ConstantValue></Constant></Access>`
const tok = (text: string) => `<Token Text="${text}" />`

describe('SCL networks', () => {
  const scl = (tokens: string, ns = 'v3') =>
    `<StructuredText xmlns="http://www.siemens.com/automation/Openness/SW/NetworkSource/StructuredText/${ns}">${tokens}</StructuredText>`

  it('writes the tokens as ST and keeps the title as a comment', () => {
    const body =
      tok('IF') +
      '<Blank />' +
      local(21, 'Start') +
      '<Blank />' +
      tok('THEN') +
      '<NewLine />' +
      '<Blank Num="4" />' +
      local(22, 'Count') +
      '<Blank />' +
      tok(':=') +
      '<Blank />' +
      local(23, 'Count') +
      '<Blank />' +
      tok('+') +
      '<Blank />' +
      literal(24, '1') +
      tok(';') +
      '<NewLine />' +
      tok('END_IF') +
      tok(';') +
      '<NewLine />' +
      '<LineComment><Text>count the starts</Text></LineComment>'
    const xml = doc(
      block(
        'FB',
        'Counter',
        section('Input', member('Start', 'Bool')) + section('Static', member('Count', 'Int')),
        unit('SCL', scl(body), 'Count up'),
      ),
    )
    const { pous, warnings } = simaticMlToElements(xml)
    const st = String(pous[0].body.value)
    expect(st).toContain('(* Network 1: Count up *)')
    expect(st).toContain('IF Start THEN\n    Count := Count + 1;\nEND_IF;')
    expect(st).toContain('(* count the starts *)')
    expect(warnings).toEqual([])
    expect(stErrors(pous[0])).toEqual([])
  })

  it('writes a call, a global tag, a typed constant, and a REGION', () => {
    const call =
      '<Access Scope="Call" UId="30"><CallInfo Name="TON" BlockType="FB">' +
      '<Instance Scope="LocalVariable" UId="31"><Component Name="Delay" /></Instance>' +
      tok('(') +
      '<Parameter Name="IN" Section="Input" Type="Bool">' +
      tok(':=') +
      local(32, 'Go') +
      '</Parameter>' +
      tok(',') +
      '<Blank />' +
      '<Parameter Name="PT" Section="Input" Type="Time">' +
      tok(':=') +
      '<Access Scope="TypedConstant" UId="33"><Constant><ConstantValue>T#5s</ConstantValue></Constant></Access>' +
      '</Parameter>' +
      tok(')') +
      '</CallInfo></Access>'
    const global =
      '<Access Scope="GlobalVariable" UId="40"><Symbol><Component Name="Plant Data" /><Component Name="Done" /></Symbol></Access>'
    const body =
      tok('REGION') +
      '<Blank />' +
      '<Text>timer</Text>' +
      '<NewLine />' +
      call +
      tok(';') +
      '<NewLine />' +
      global +
      '<Blank />' +
      tok(':=') +
      '<Blank />' +
      local(41, 'Delay') +
      tok('.') +
      '<Text>Q</Text>' +
      tok(';') +
      '<NewLine />' +
      tok('END_REGION')
    const xml = doc(
      block(
        'FB',
        'Timed',
        section('Input', member('Go', 'Bool')) + section('Static', member('Delay', 'TON_TIME')),
        unit('SCL', scl(body, 'v5')),
      ),
    )
    const { pous, warnings } = simaticMlToElements(xml)
    const st = String(pous[0].body.value)
    expect(st).toContain('(* REGION timer *)')
    expect(st).toContain('Delay(IN:=Go, PT:=T#5s);')
    expect(st).toContain('Plant_Data.Done := Delay.Q;')
    expect(st).toContain('(* END_REGION *)')
    expect(warnings).toEqual(['Timed: declare these global tags in the project: Plant_Data.'])
    expect(stErrors(pous[0])).toEqual([])
  })

  it('gives a comment and a warning for an STL network', () => {
    const xml = doc(block('FC', 'Old', section('Return', member('Ret_Val', 'Void')), unit('STL', '<StatementList />')))
    const { pous, warnings } = simaticMlToElements(xml)
    expect(String(pous[0].body.value)).toContain('(* SimaticML: STL network *)')
    expect(warnings).toContain('Old, network 1: "STL network" is not converted.')
  })
})

describe('LAD and FBD networks', () => {
  const flg = (parts: string, wires: string, ns = 'v4') =>
    `<FlgNet xmlns="http://www.siemens.com/automation/Openness/SW/NetworkSource/FlgNet/${ns}">` +
    `<Parts>${parts}</Parts><Wires>${wires}</Wires></FlgNet>`
  const wire = (...cons: string[]) => `<Wire>${cons.join('')}</Wire>`
  const rail = '<Powerrail />'
  const ident = (uid: number) => `<IdentCon UId="${uid}" />`
  const pin = (uid: number, name: string) => `<NameCon UId="${uid}" Name="${name}" />`
  const part = (uid: number, name: string, inner = '') => `<Part Name="${name}" UId="${uid}">${inner}</Part>`
  const bools = section('Input', member('a', 'Bool') + member('b', 'Bool')) + section('Output', member('q', 'Bool'))

  /** The ST body of an FB with this one network. */
  const run = (network: string, sections = bools, language = 'LAD') => {
    const result = simaticMlToElements(doc(block('FB', 'Net', sections, unit(language, network))))
    return { ...result, st: String(result.pous[0].body.value) }
  }

  it('converts the comparator network of the LAD sample', () => {
    const { pous } = simaticMlToElements(sample('MCPVerify_FC_LAD_v3.xml'))
    const st = String(pous[0].body.value)
    expect(st).toBe('(* Network 1: N1-Lt *)\n(* Lt CmpA and CmpB *)\nOutLt := CmpA < CmpB;')
    expect(stErrors(pous[0])).toEqual([])
  })

  it('converts the assignment network of the FBD sample', () => {
    const { pous } = simaticMlToElements(sample('TgpUnit_TemplateFC_FBD.xml'))
    expect(String(pous[0].body.value)).toBe('(* Network 1 *)\nOutputBool := InputBool;')
    expect(stErrors(pous[0])).toEqual([])
  })

  it('gives AND for contacts in series', () => {
    const network = flg(
      local(21, 'a') + local(22, 'b') + local(23, 'q') + part(24, 'Contact') + part(25, 'Contact') + part(26, 'Coil'),
      wire(rail, pin(24, 'in')) +
        wire(ident(21), pin(24, 'operand')) +
        wire(pin(24, 'out'), pin(25, 'in')) +
        wire(ident(22), pin(25, 'operand')) +
        wire(pin(25, 'out'), pin(26, 'in')) +
        wire(ident(23), pin(26, 'operand')),
      'v3',
    )
    const { st, pous } = run(network)
    expect(st).toContain('q := a AND b;')
    expect(stErrors(pous[0])).toEqual([])
  })

  it('gives OR for contacts in parallel, and NOT for a negated contact', () => {
    const network = flg(
      local(21, 'a') +
        local(22, 'b') +
        local(23, 'q') +
        part(24, 'Contact') +
        part(25, 'Contact', '<Negated Name="operand" />') +
        part(26, 'Coil'),
      wire(rail, pin(24, 'in'), pin(25, 'in')) +
        wire(ident(21), pin(24, 'operand')) +
        wire(ident(22), pin(25, 'operand')) +
        wire(pin(24, 'out'), pin(25, 'out'), pin(26, 'in')) +
        wire(ident(23), pin(26, 'operand')),
      'v5',
    )
    const { st, pous } = run(network)
    expect(st).toContain('q := a OR NOT b;')
    expect(stErrors(pous[0])).toEqual([])
  })

  it('converts set and reset coils, an AND box, an add, and a TOF instance', () => {
    const sections =
      section('Input', member('a', 'Bool') + member('b', 'Bool') + member('x', 'Int')) +
      section('Output', member('q', 'Bool') + member('y', 'Int') + member('done', 'Bool')) +
      section('Static', member('Delay', 'IEC_TIMER'))
    const network = flg(
      local(21, 'a') +
        local(22, 'b') +
        local(23, 'q') +
        local(24, 'x') +
        local(25, 'y') +
        local(26, 'done') +
        literal(27, 'T#5s') +
        literal(28, '3') +
        part(30, 'A', '<Negated Name="in2" />') +
        part(31, 'SCoil') +
        part(32, 'RCoil') +
        part(33, 'Add') +
        part(34, 'TOF', '<Instance Scope="LocalVariable" UId="35"><Component Name="Delay" /></Instance>') +
        part(36, 'Coil'),
      wire(ident(21), pin(30, 'in1')) +
        wire(ident(22), pin(30, 'in2')) +
        wire(pin(30, 'out'), pin(31, 'in')) +
        wire(ident(23), pin(31, 'operand')) +
        wire(ident(22), pin(32, 'in')) +
        wire(ident(23), pin(32, 'operand')) +
        wire(ident(21), pin(33, 'en')) +
        wire(ident(24), pin(33, 'in1')) +
        wire(ident(28), pin(33, 'in2')) +
        wire(pin(33, 'out'), ident(25)) +
        wire(ident(22), pin(34, 'IN')) +
        wire(ident(27), pin(34, 'PT')) +
        wire(pin(34, 'Q'), pin(36, 'in')) +
        wire(ident(26), pin(36, 'operand')),
    )
    const { st, pous, warnings } = run(network, sections, 'FBD')
    expect(st).toContain('IF a AND NOT b THEN\n  q := TRUE;\nEND_IF;')
    expect(st).toContain('IF b THEN\n  q := FALSE;\nEND_IF;')
    expect(st).toContain('IF a THEN\n  y := x + 3;\nEND_IF;')
    expect(st).toContain('Delay(IN := b, PT := T#5s);\ndone := Delay.Q;')
    // The TOF part gives the kind of the IEC_TIMER instance.
    expect(variable(pous[0], 'Delay')?.type.value).toBe('TOF')
    expect(warnings).toEqual([])
    expect(stErrors(pous[0])).toEqual([])
  })

  it('converts the call of an FC with its return value and output', () => {
    const sections =
      section('Input', member('a', 'Bool') + member('x', 'Int')) +
      section('Output', member('y', 'Int') + member('ok', 'Bool'))
    const call =
      '<Call UId="30"><CallInfo Name="Scale" BlockType="FC">' +
      '<Parameter Name="In" Section="Input" Type="Int" /><Parameter Name="Ok" Section="Output" Type="Bool" />' +
      '<Parameter Name="Ret_Val" Section="Return" Type="Int" /></CallInfo></Call>'
    const network = flg(
      local(21, 'a') + local(22, 'x') + local(23, 'y') + local(24, 'ok') + call,
      wire(ident(21), pin(30, 'en')) +
        wire(ident(22), pin(30, 'In')) +
        wire(pin(30, 'Ret_Val'), ident(23)) +
        wire(pin(30, 'Ok'), ident(24)),
    )
    const { st, pous } = run(network, sections)
    expect(st).toContain('IF a THEN\n  y := Scale(In := x, Ok => ok);\nEND_IF;')
    expect(stErrors(pous[0])).toEqual([])
  })

  it('gives a comment and a warning for an unknown part, and does not crash', () => {
    const network = flg(
      local(21, 'a') + local(23, 'q') + part(24, 'FancyBox') + part(25, 'Coil'),
      wire(ident(21), pin(24, 'in')) + wire(pin(24, 'out'), pin(25, 'in')) + wire(ident(23), pin(25, 'operand')),
    )
    const { st, pous, warnings } = run(network)
    expect(st).toContain('(* SimaticML: FancyBox *)')
    expect(st).not.toContain('q :=')
    expect(warnings).toContain('Net, network 1: "FancyBox" is not converted.')
    expect(stErrors(pous[0])).toEqual([])
  })
})
