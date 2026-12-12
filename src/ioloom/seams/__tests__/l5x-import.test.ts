import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parse } from 'strucpp'

import { serializeTextualPouToString } from '../../../frontend/utils/PLC/pou-text-serializer'
import type { PLCDataType, PLCPou } from '../../../middleware/shared/ports/types'
import { l5xToElements, logixStToIec } from '../l5x-import'

const sample = (name: string) => readFileSync(join(__dirname, 'fixtures', 'vendor', 'l5x', name), 'utf8')

/** The syntax errors of the ST text of a POU, as the project compiler front end reports them. */
const stErrors = (pou: PLCPou): string[] => parse(serializeTextualPouToString(pou)).errors.map((e) => e.message)

const variable = (pou: PLCPou, name: string) => pou.interface?.variables.find((v) => v.name === name)

const structure = (dataTypes: PLCDataType[], name: string) => {
  const dt = dataTypes.find((d) => d.name === name)
  if (dt?.derivation !== 'structure') throw new Error(`${name} is not a structure`)
  return dt
}

/** A minimal L5X file around the given controller content. */
const l5x = (inner: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<RSLogix5000Content SchemaRevision="1.0"><Controller Name="C">${inner}</Controller></RSLogix5000Content>`

describe('l5xToElements: data types', () => {
  it('makes BIT members on a hidden SINT host into BOOL members and drops the host', () => {
    const { dataTypes, warnings } = l5xToElements(sample('udtBit.L5X'))
    const dt = structure(dataTypes, 'udtBit')
    expect(dt.variable.map((v) => [v.name, v.type.value])).toEqual([
      ['bit01', 'BOOL'],
      ['bit02', 'BOOL'],
      ['bit03', 'BOOL'],
      ['int01', 'INT'],
      ['bit04', 'BOOL'],
      ['sint01', 'SINT'],
    ])
    expect(warnings).toEqual([])
  })

  it('maps the atomic types, the arrays, and gives a warning for TIMER and an unknown type', () => {
    const { dataTypes, warnings } = l5xToElements(
      l5x(`<DataTypes><DataType Name="U" Family="NoFamily" Class="User"><Members>
        <Member Name="a" DataType="DINT" Dimension="0"/>
        <Member Name="b" DataType="REAL" Dimension="4"/>
        <Member Name="c" DataType="LREAL" Dimension="0"/>
        <Member Name="d" DataType="STRING" Dimension="0"/>
        <Member Name="t" DataType="TIMER" Dimension="0"/>
        <Member Name="m" DataType="MESSAGE" Dimension="0"/>
      </Members></DataType></DataTypes>`),
    )
    const dt = structure(dataTypes, 'U')
    expect(dt.variable.map((v) => [v.name, v.type.definition, v.type.value])).toEqual([
      ['a', 'base-type', 'DINT'],
      ['b', 'array', 'ARRAY[0..3] OF REAL'],
      ['c', 'base-type', 'LREAL'],
      ['d', 'base-type', 'STRING'],
      ['t', 'user-data-type', 'TON'],
    ])
    expect(warnings.join('\n')).toMatch(/member t: the Logix type TIMER becomes the IEC function block TON/)
    expect(warnings.join('\n')).toMatch(/member m: the type MESSAGE .* skips the variable/)
  })

  it('reads the UDTs of a program export, string types included', () => {
    const { dataTypes, warnings } = l5xToElements(sample('Dev_Stacklight_Program.L5X'))
    expect(dataTypes.map((d) => d.name)).toContain('ST_Obj')
    expect(structure(dataTypes, 'STR_40').variable.map((v) => [v.name, v.type.value])).toEqual([
      ['LEN', 'DINT'],
      ['DATA', 'ARRAY[0..39] OF SINT'],
    ])
    expect(warnings.join('\n')).toMatch(/Data type STR_40: a Logix string type becomes a STRUCT/)
    // A member with the name of an IEC keyword gets a new name, and so does each access to it.
    expect(structure(dataTypes, 'ST_Obj').variable.map((v) => v.name)).toEqual(expect.arrayContaining(['Type_']))
    expect(warnings.join('\n')).toMatch(/Data type ST_Obj: the member "Type" has the name of an IEC keyword/)
  })
})

describe('l5xToElements: add-on instructions', () => {
  it('makes an AOI into a function block with its parameters and its ST logic', () => {
    const { pous, warnings } = l5xToElements(sample('LmExpX_AOI.L5X'))
    expect(pous).toHaveLength(1)
    const fb = pous[0]
    expect(fb).toMatchObject({ name: 'LmExpX', pouType: 'function-block', documentation: 'Exponential Function' })
    expect(fb.interface?.variables.map((v) => [v.name, v.class, v.type.value])).toEqual([
      ['X', 'input', 'REAL'],
      ['Y', 'output', 'REAL'],
    ])
    expect(fb.body.language).toBe('st')
    expect(fb.body.value).toContain('Y := 2.71828182845905 ** X;')
    expect(fb.body.value).toContain('(*\n\tAO_Math_ExpX\n*)')
    expect(stErrors(fb)).toEqual([])
    expect(warnings).toEqual([])
  })

  it('reads the AOIs of a program export: InOut, local tags, aliases, and AOI calls in ST', () => {
    const { pous, warnings } = l5xToElements(sample('Dev_Stacklight_Program.L5X'))
    const names = pous.map((p) => p.name)
    expect(names).toEqual(expect.arrayContaining(['RTC_PulseGen', 'Str_Size', 'Sys_Dvc', 'Dvc_Stacklight']))
    const sysDvc = pous.find((p) => p.name === 'Sys_Dvc')!
    expect(variable(sysDvc, 'Ref_Info')).toMatchObject({ class: 'inOut', type: { value: 'ST_Dvc' } })
    expect(variable(sysDvc, 'Inp_Type')).toMatchObject({ class: 'input', type: { value: 'DINT' } })
    expect(variable(sysDvc, 'Index')).toMatchObject({ class: 'local', type: { value: 'DINT' } })
    expect(variable(sysDvc, 'Inp_Initialized')).toMatchObject({ class: 'input', type: { value: 'BOOL' } })
    expect(variable(sysDvc, 'EnableIn')).toBeUndefined()
    const strSize = pous.find((p) => p.name === 'Str_Size')!
    expect(variable(strSize, 'Ref_StrData')).toMatchObject({ class: 'inOut', type: { definition: 'array' } })
    // Logix calls an AOI with positional operands; IEC needs named parameters.
    const stacklight = pous.find((p) => p.name === 'Dvc_Stacklight')!
    expect(stacklight.body.value).toMatch(
      /Obj\(Inp_Type := Ref_Class\.eType_Stacklight, Ref_Info := Info, Ref_Class := Ref_Class\);/,
    )
    expect(warnings.join('\n')).toMatch(/AOI Sys_Dvc: 32 alias tags .* become own BOOL variables/)
    expect(warnings.join('\n')).toMatch(/AOI RTC_PulseGen: the Prescan routine has no IEC equivalent/)
    expect(sysDvc.body.value).toMatch(/\.Type_\b/)
    expect(sysDvc.body.value).not.toMatch(/\.Type\b/)
    for (const pou of pous) expect([pou.name, stErrors(pou)]).toEqual([pou.name, []])
  })
})

describe('logixStToIec', () => {
  it('changes a C comment into an IEC comment and keeps strings and other comments', () => {
    expect(logixStToIec("/* a (* b *) */ x := '/*'; // c /* d\n(* e /* *)")).toBe(
      "(* a ( * b * ) *) x := '/*'; // c /* d\n(* e /* *)",
    )
  })
})

/** An AOI whose Logic routine holds the given rungs, with BOOL, DINT, and TIMER tags to use. */
function rllAoi(rungs: (string | [string, string])[], extra = '') {
  const rungXml = rungs
    .map((r, i) => {
      const [text, comment] = typeof r === 'string' ? [r, ''] : r
      const commentXml = comment ? `<Comment><![CDATA[${comment}]]></Comment>` : ''
      return `<Rung Number="${i}" Type="N">${commentXml}<Text><![CDATA[${text}]]></Text></Rung>`
    })
    .join('')
  const bools = ['a', 'b', 'c', 'd', 'e', 'f', 'os'].map((n) => `<LocalTag Name="${n}" DataType="BOOL"/>`).join('')
  const result = l5xToElements(
    l5x(`<AddOnInstructionDefinitions>${extra}<AddOnInstructionDefinition Name="R"><Parameters>
      <Parameter Name="EnableIn" TagType="Base" DataType="BOOL" Usage="Input"/>
      <Parameter Name="x" TagType="Base" DataType="DINT" Usage="Input"/>
      <Parameter Name="y" TagType="Base" DataType="DINT" Usage="Output"/>
    </Parameters><LocalTags>${bools}<LocalTag Name="n" DataType="DINT"/><LocalTag Name="t1" DataType="TIMER"/>
      <LocalTag Name="t2" DataType="TIMER"/><LocalTag Name="k" DataType="COUNTER"/></LocalTags>
    <Routines><Routine Name="Logic" Type="RLL"><RLLContent>${rungXml}</RLLContent></Routine></Routines>
    </AddOnInstructionDefinition></AddOnInstructionDefinitions>`),
  )
  const pou = result.pous.find((p) => p.name === 'R')!
  return { ...result, pou, body: String(pou.body.value) }
}

describe('l5xToElements: RLL to ST', () => {
  it('converts the bit instructions and keeps the rung comment', () => {
    const { body, pou, warnings } = rllAoi([
      ['XIC(a)XIO(b)OTE(c);', 'Start (* motor *)'],
      'XIC(d)OTL(e);',
      'XIC(d)OTU(e);',
    ])
    expect(body).toBe(
      [
        '(* Start ( * motor * ) *)',
        'c := a AND NOT b;',
        '',
        'IF d THEN e := TRUE; END_IF;',
        '',
        'IF d THEN e := FALSE; END_IF;',
      ].join('\n'),
    )
    expect(stErrors(pou)).toEqual([])
    // The only warnings are about the TIMER and COUNTER tags of the helper.
    expect(warnings.filter((w) => !/Logix type (TIMER|COUNTER)/.test(w))).toEqual([])
  })

  it('converts parallel branches of inputs and of outputs', () => {
    const { body, pou } = rllAoi(['XIC(a)[XIC(b),XIO(c)]OTE(d);', 'XIC(a)[OTE(b),XIC(c)OTE(d)];'])
    expect(body).toBe(
      ['d := a AND (b OR NOT c);', '', 'L5xCond0 := a;', 'b := L5xCond0;', 'd := L5xCond0 AND c;'].join('\n'),
    )
    expect(variable(pou, 'L5xCond0')).toMatchObject({ class: 'local', type: { value: 'BOOL' } })
    expect(stErrors(pou)).toEqual([])
  })

  it('holds the rung condition before a write, so a later read sees the value at that point', () => {
    // In Logix, OTU(a) clears a, and OTE(b) still gets the condition from before the OTU.
    const { body, pou } = rllAoi(['XIC(a)OTU(a)OTE(b);'])
    expect(body).toBe(['L5xCond0 := a;', 'IF L5xCond0 THEN a := FALSE; END_IF;', 'b := L5xCond0;'].join('\n'))
    expect(stErrors(pou)).toEqual([])
  })

  it('converts the move, math, and compare instructions', () => {
    const { body, pou } = rllAoi([
      'MOV(x,y);',
      'GRT(x,5)ADD(x,1,n);',
      'EQU(x,1)SUB(x,1,n);',
      'NEQ(x,1)MUL(x,2,n);',
      'GEQ(x,1)LES(x,9)LEQ(x,8)DIV(x,2,n);',
    ])
    expect(body).toBe(
      [
        'y := x;',
        '',
        'IF (x > 5) THEN n := x + 1; END_IF;',
        '',
        'IF (x = 1) THEN n := x - 1; END_IF;',
        '',
        'IF (x <> 1) THEN n := x * 2; END_IF;',
        '',
        'IF (x >= 1) AND (x < 9) AND (x <= 8) THEN n := x / 2; END_IF;',
      ].join('\n'),
    )
    expect(stErrors(pou)).toEqual([])
  })

  it('converts ONS with its storage bit, and gives a warning', () => {
    const { body, pou, warnings } = rllAoi(['XIC(a)ONS(os)OTE(b);'])
    expect(body).toBe(
      ['L5xCond0 := a;', 'L5xCond1 := L5xCond0 AND NOT os;', 'os := L5xCond0;', 'b := L5xCond1;'].join('\n'),
    )
    expect(warnings.join('\n')).toMatch(/ONS becomes an edge test on its storage bit os/)
    expect(stErrors(pou)).toEqual([])
  })

  it('converts TON, TOF, and CTU to the IEC blocks and maps DN to Q', () => {
    const { body, pou, warnings } = rllAoi([
      'XIC(a)TON(t1,500,0);',
      'XIC(t1.DN)OTE(b);',
      'XIC(a)TOF(t2,?,?);',
      'XIC(a)CTU(k,3,0);',
      'XIC(k.DN)OTE(c);',
    ])
    expect(body).toBe(
      [
        't1(IN := a, PT := T#500ms);',
        '',
        'b := t1.Q;',
        '',
        't2(IN := a);',
        '',
        'k(CU := a, PV := 3);',
        '',
        'c := k.Q;',
      ].join('\n'),
    )
    expect(variable(pou, 't1')?.type.value).toBe('TON')
    expect(variable(pou, 't2')?.type.value).toBe('TOF')
    expect(variable(pou, 'k')?.type.value).toBe('CTU')
    expect(warnings.join('\n')).toMatch(/TON becomes the IEC TON/)
    expect(warnings.join('\n')).toMatch(/CTU becomes the IEC CTU/)
    expect(stErrors(pou)).toEqual([])
  })

  it('makes an unknown instruction and a JSR into comments with a warning, and never throws', () => {
    const { body, pou, warnings } = rllAoi(['XIC(a)FOO(n,5)OTE(b);', 'JSR(Sub,0);', 'XIC(a)[OTE(b);'])
    expect(body).toBe(
      [
        'L5xCond0 := a;',
        '(* L5X: FOO(n,5) *)',
        'b := L5xCond0;',
        '',
        '(* L5X: JSR(Sub,0) *)',
        '',
        '(* L5X: XIC(a)[OTE(b); *)',
      ].join('\n'),
    )
    const text = warnings.join('\n')
    expect(text).toMatch(/the instruction FOO is not converted/)
    expect(text).toMatch(/the JSR to Sub is not converted/)
    expect(text).toMatch(/rung 2: the rung could not be read \(a branch has no end\)/)
    expect(stErrors(pou)).toEqual([])
  })

  it('calls an AOI from a rung with the rung condition and named parameters', () => {
    const inner = `<AddOnInstructionDefinition Name="Inner"><Parameters>
      <Parameter Name="EnableIn" TagType="Base" DataType="BOOL" Usage="Input" Required="false"/>
      <Parameter Name="Ref" TagType="Base" DataType="DINT" Usage="InOut" Required="true"/>
      <Parameter Name="Opt" TagType="Base" DataType="DINT" Usage="Input" Required="false"/>
    </Parameters><Routines><Routine Name="Logic" Type="ST"><STContent><Line Number="0"><![CDATA[Ref := Ref + Opt;]]></Line></STContent></Routine></Routines>
    </AddOnInstructionDefinition>`
    const { body, warnings } = rllAoi(['XIC(a)Inner(f,n);'], inner)
    expect(body).toBe('IF a THEN f(Ref := n); END_IF;')
    expect(warnings.join('\n')).not.toMatch(/Inner is not converted/)
  })

  it('gives a warning and a comment body for an FBD routine', () => {
    const { pous, warnings } = l5xToElements(
      l5x(`<AddOnInstructionDefinitions><AddOnInstructionDefinition Name="F"><Parameters/>
        <Routines><Routine Name="Logic" Type="FBD"><FBDContent/></Routine></Routines>
        </AddOnInstructionDefinition></AddOnInstructionDefinitions>`),
    )
    expect(pous[0].body.value).toMatch(/^\(\* L5X: AOI F, routine Logic is a FBD routine/)
    expect(warnings.join('\n')).toMatch(/AOI F, routine Logic: the routine is in FBD/)
    expect(stErrors(pous[0])).toEqual([])
  })
})

describe('l5xToElements: programs and controller', () => {
  it('makes the sample program into one PROGRAM with its tags and its converted main routine', () => {
    const { pous, warnings } = l5xToElements(sample('Dev_Stacklight_Program.L5X'))
    const program = pous.find((p) => p.name === 'Dev_Stacklight')!
    expect(program.pouType).toBe('program')
    expect(program.body.language).toBe('st')
    expect(variable(program, 'RedLED')).toMatchObject({ class: 'local', type: { value: 'BOOL' } })
    expect(variable(program, 'Dvc')?.type.value).toBe('Dvc_Stacklight')
    expect(variable(program, 'AlwaysFalse')).toMatchObject({ flag: 'constant', type: { value: 'BOOL' } })
    const body = String(program.body.value)
    expect(body).toContain('(* Conditions for solid red *)\nDvc.PCmd_Red := (SysDevices.StatusCount.Fault >= 0);')
    expect(body).toContain('Dvc(Ref_Class := SysDevices);')
    expect(body).toContain('RedLED := Dvc.Out_Red;')
    expect(stErrors(program)).toEqual([])
    const text = warnings.join('\n')
    expect(text).toMatch(/Controller: 2 controller tags \(SysDevices, SysWallClock\) are not imported/)
    expect(text).toMatch(/LIM becomes a plain range test/)
  })

  it('puts the code of a routine at each JSR and skips a routine that no JSR calls', () => {
    const { pous, warnings } = l5xToElements(
      l5x(`<Tags><Tag Name="g" TagType="Base" DataType="BOOL"/></Tags>
      <Programs><Program Name="P" MainRoutineName="Main"><Tags>
        <Tag Name="a" TagType="Base" DataType="BOOL"/><Tag Name="b" TagType="Base" DataType="BOOL"/>
        <Tag Name="n" TagType="Base" DataType="DINT"><Data Format="Decorated"><DataValue DataType="DINT" Value="7"/></Data></Tag>
      </Tags><Routines>
        <Routine Name="Main" Type="RLL"><RLLContent>
          <Rung Number="0" Type="N"><Text><![CDATA[XIC(a)JSR(Sub,0);]]></Text></Rung>
          <Rung Number="1" Type="N"><Text><![CDATA[JSR(Sub2,1,n);]]></Text></Rung>
        </RLLContent></Routine>
        <Routine Name="Sub" Type="ST"><STContent><Line Number="0"><![CDATA[b := NOT b;]]></Line>
          <Line Number="1"><![CDATA[JSR(Deep);]]></Line></STContent></Routine>
        <Routine Name="Deep" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[MOV(1,n);]]></Text></Rung></RLLContent></Routine>
        <Routine Name="Sub2" Type="RLL"><RLLContent/></Routine>
        <Routine Name="Unused" Type="RLL"><RLLContent/></Routine>
      </Routines></Program></Programs>`),
    )
    expect(pous).toHaveLength(1)
    const program = pous[0]
    expect(variable(program, 'n')).toMatchObject({ initialValue: '7', type: { value: 'DINT' } })
    expect(String(program.body.value)).toBe(
      [
        'IF a THEN',
        '  (* L5X: routine Sub *)',
        '  b := NOT b;',
        '  (* L5X: routine Deep *)',
        '  n := 1;',
        'END_IF;',
        '',
        '(* L5X: JSR(Sub2,1,n) *)',
      ].join('\n'),
    )
    expect(stErrors(program)).toEqual([])
    const text = warnings.join('\n')
    expect(text).toMatch(/Program P: each JSR to Sub becomes the code of Sub at that point/)
    expect(text).toMatch(/the JSR to Sub2 is not converted/)
    expect(text).toMatch(/Program P: no JSR calls the routine Unused/)
    expect(text).toMatch(/Controller: 1 controller tags \(g\) are not imported/)
  })

  it('throws for a file that is not L5X', () => {
    expect(() => l5xToElements('<?xml version="1.0"?><Document/>')).toThrow('The file has no <RSLogix5000Content>.')
  })
})
