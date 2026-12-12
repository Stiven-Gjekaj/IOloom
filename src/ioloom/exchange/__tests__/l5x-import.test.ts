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
