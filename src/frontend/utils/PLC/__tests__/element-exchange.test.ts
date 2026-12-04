import type { PLCDataType, PLCPou, PLCProjectData, PLCVariable } from '../../../../middleware/shared/ports/types'
import {
  elementsFromFile,
  elementsProject,
  elementsWithDependencies,
  elementToStructuredText,
} from '../element-exchange'

const variable = (name: string, type: PLCVariable['type'], cls: PLCVariable['class'] = 'local'): PLCVariable => ({
  name,
  class: cls,
  type,
  location: '',
  initialValue: null,
  documentation: '',
})

const reading: PLCDataType = {
  name: 'Reading',
  derivation: 'structure',
  variable: [
    { name: 'value', type: { definition: 'base-type', value: 'INT' } },
    { name: 'unit', type: { definition: 'user-data-type', value: 'Unit' } },
  ],
}
const unit: PLCDataType = {
  name: 'Unit',
  derivation: 'enumerated',
  values: [{ description: 'Litre' }, { description: 'Percent' }],
}
const unused: PLCDataType = { name: 'Unused', derivation: 'enumerated', values: [{ description: 'A' }] }

const filter: PLCPou = {
  name: 'Filter',
  pouType: 'function-block',
  interface: {
    variables: [
      variable('input', { definition: 'user-data-type', value: 'Reading' }, 'input'),
      variable('output', { definition: 'base-type', value: 'INT' }, 'output'),
    ],
  },
  body: { language: 'st', value: 'output := input.value;' },
  documentation: 'Filters a reading',
}
const scale: PLCPou = {
  name: 'Scale',
  pouType: 'function',
  interface: { returnType: 'INT', variables: [variable('x', { definition: 'base-type', value: 'INT' }, 'input')] },
  body: { language: 'st', value: 'Scale := x * 2;' },
  documentation: '',
}
const main: PLCPou = {
  name: 'main',
  pouType: 'program',
  interface: { variables: [variable('f', { definition: 'derived', value: 'Filter' })] },
  body: { language: 'st', value: 'f(input := r);' },
  documentation: '',
}

const project = (): PLCProjectData => ({
  pous: [filter, scale, main],
  dataTypes: [reading, unit, unused],
  configurations: { resource: { tasks: [], instances: [], globalVariables: [] } },
})

describe('elementsWithDependencies', () => {
  it('takes the user POUs and the data types that an element uses, also through another element', () => {
    const { pous, dataTypes } = elementsWithDependencies(project(), ['main'])
    expect(pous.map((p) => p.name)).toEqual(['Filter', 'main'])
    expect(dataTypes.map((d) => d.name)).toEqual(['Reading', 'Unit'])
  })

  it('takes the blocks that a graphical body places', () => {
    const ld: PLCPou = {
      ...main,
      name: 'ladder',
      interface: { variables: [] },
      body: {
        language: 'ld',
        value: { rungs: [{ nodes: [{ type: 'block', data: { variant: { name: 'Scale' } } }] }] },
      },
    }
    const p = { ...project(), pous: [...project().pous, ld] }
    expect(elementsWithDependencies(p, ['ladder']).pous.map((x) => x.name)).toEqual(['Scale', 'ladder'])
  })
})

describe('elementsProject', () => {
  it('holds only the elements and their dependencies, with no task and no global', () => {
    const subset = elementsProject(project(), ['Filter'])
    expect(subset.pous.map((p) => p.name)).toEqual(['Filter'])
    expect(subset.dataTypes.map((d) => d.name)).toEqual(['Reading', 'Unit'])
    expect(subset.configurations.resource).toEqual({ tasks: [], instances: [], globalVariables: [] })
  })
})

describe('a Structured Text exchange file', () => {
  it('holds an ST POU and comes back with its interface and its body', () => {
    const text = elementToStructuredText(project(), 'Scale')!
    expect(text).toContain('FUNCTION Scale : INT')
    const back = elementsFromFile('Scale.st', text)
    expect(back.pous).toHaveLength(1)
    expect(back.pous[0]).toMatchObject({
      name: 'Scale',
      pouType: 'function',
      body: { language: 'st', value: 'Scale := x * 2;' },
    })
    expect(back.pous[0].interface?.returnType).toBe('INT')
    expect(back.pous[0].interface?.variables.map((v) => v.name)).toEqual(['x'])
  })

  it('holds a data type and comes back with no change', () => {
    const text = elementToStructuredText(project(), 'Reading')!
    expect(text.startsWith('TYPE')).toBe(true)
    expect(elementsFromFile('Reading.st', text).dataTypes).toEqual([reading])
  })

  it('does not take a word in a comment as the header', () => {
    const text =
      '(*\nFUNCTION_BLOCK is not the kind of this POU *)\nFUNCTION Twice : INT\n  VAR_INPUT\n    x : INT;\n  END_VAR\n\nTwice := x * 2;\n\nEND_FUNCTION\n'
    expect(elementsFromFile('twice.st', text).pous[0]).toMatchObject({ name: 'Twice', pouType: 'function' })
  })

  it('has no text form for a graphical POU', () => {
    const ld = { ...main, body: { language: 'ld' as const, value: { rungs: [] } } }
    expect(elementToStructuredText({ ...project(), pous: [ld] }, 'main')).toBeNull()
  })

  it('refuses a file with no declaration', () => {
    expect(() => elementsFromFile('x.st', 'a := 1;')).toThrow('no PROGRAM, FUNCTION_BLOCK, FUNCTION, or TYPE')
  })
})
