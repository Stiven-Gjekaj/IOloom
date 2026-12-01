import { globalRenames, type Program, renameGlobal, usesOfGlobal, labelOfUse } from '../program'

const v = (name: string, cls?: string) => ({
  name,
  ...(cls ? { class: cls } : {}),
  type: { definition: 'base-type', value: 'BOOL' },
  location: '',
  documentation: '',
})

// Each test builds its own program: a global Start, a ladder POU and an ST POU that declare it as
// VAR_EXTERNAL, and an ST POU with a local variable Start.
function program(): Program {
  return {
    globals: [v('Start'), v('Stop')],
    pous: [
      {
        name: 'main',
        interface: { variables: [v('Start', 'external'), v('Stop', 'external')] },
        body: { language: 'ld', value: {} },
      },
      {
        name: 'calc',
        interface: { variables: [v('start', 'external')] },
        body: { language: 'st', value: "x := START AND T1.Start; (* Start *) s := 'Start';" },
      },
      {
        name: 'other',
        interface: { variables: [v('Start', 'local')] },
        body: { language: 'st', value: 'Start := TRUE;' },
      },
      { name: 'diagram', interface: { variables: [v('Start', 'external')] }, body: { language: 'fbd', value: {} } },
    ],
    ladderFlows: [
      {
        name: 'main',
        rungs: [
          {
            id: 'r1',
            nodes: [
              { id: 'c1', type: 'contact', data: { variant: 'default', variable: { id: 'x', name: 'Start' } } },
              { id: 'c2', type: 'contact', data: { variant: 'negated', variable: { name: 'Stop' } } },
            ],
          },
          {
            id: 'r2',
            nodes: [
              {
                id: 'b1',
                type: 'block',
                data: {
                  variable: { name: 'TON0' },
                  connectedVariables: [{ handleId: 'IN', variable: { name: 'start' } }],
                },
              },
            ],
          },
        ],
      },
      {
        name: 'other',
        rungs: [{ id: 'r1', nodes: [{ id: 'c9', type: 'contact', data: { variable: { name: 'Start' } } }] }],
      },
    ],
    fbdFlows: [
      {
        name: 'diagram',
        rung: { nodes: [{ id: 'f1', type: 'input-variable', data: { variable: { name: 'Start' } } }] },
      },
    ],
  }
}

describe('the rename of a global variable', () => {
  it('renames the global, the VAR_EXTERNAL declarations, and each use', () => {
    const before = program()
    const { program: p, pous, globalRenamed } = renameGlobal(before, 'Start', 'StartPB')
    expect(globalRenamed).toBe(true)
    expect(pous).toEqual(['main', 'calc', 'diagram'])
    expect(p.globals.map((g) => g.name)).toEqual(['StartPB', 'Stop'])
    expect(p.pous[0].interface!.variables.map((x) => x.name)).toEqual(['StartPB', 'Stop'])
    expect(p.pous[1].interface!.variables[0].name).toBe('StartPB')
    expect(p.pous[1].body.value).toBe("x := StartPB AND T1.Start; (* Start *) s := 'Start';")
    expect(p.ladderFlows[0].rungs[0].nodes[0].data.variable).toEqual({ id: 'x', name: 'StartPB' })
    expect(p.ladderFlows[0].rungs[0].nodes[1]).toBe(before.ladderFlows[0].rungs[0].nodes[1])
    expect(p.ladderFlows[0].rungs[1].nodes[0].data.connectedVariables).toEqual([
      { handleId: 'IN', variable: { name: 'StartPB' } },
    ])
    expect(p.fbdFlows[0].rung.nodes[0].data.variable).toEqual({ name: 'StartPB' })
  })

  it('does not change a POU with a local variable of the same name', () => {
    const before = program()
    const { program: p } = renameGlobal(before, 'Start', 'StartPB')
    expect(p.pous[2]).toBe(before.pous[2])
    expect(p.ladderFlows[1]).toBe(before.ladderFlows[1])
  })

  it('renames back to the same program', () => {
    const there = renameGlobal(program(), 'Start', 'StartPB').program
    const back = renameGlobal(there, 'StartPB', 'Start').program
    const expected = program()
    // A use with a different case gets the case of the new name.
    expected.pous[1].interface!.variables[0].name = 'Start'
    expected.pous[1].body.value = "x := Start AND T1.Start; (* Start *) s := 'Start';"
    ;(
      expected.ladderFlows[0].rungs[1].nodes[0].data.connectedVariables as { variable: { name: string } }[]
    )[0].variable.name = 'Start'
    expect(back).toEqual(expected)
  })
})

describe('the uses of a global variable', () => {
  it('gives each use with its place', () => {
    const uses = usesOfGlobal(program(), 'Start')
    expect(uses).toEqual([
      { pou: 'main', language: 'ld', rung: 1, rungId: 'r1', nodeId: 'c1', kind: 'contact', variant: 'default' },
      { pou: 'main', language: 'ld', rung: 2, rungId: 'r2', nodeId: 'b1', kind: 'block' },
      { pou: 'calc', language: 'st', line: 1, column: 6 },
      { pou: 'diagram', language: 'fbd', nodeId: 'f1', kind: 'variable' },
    ])
    expect(uses.map(labelOfUse)).toEqual(['main, rung 1', 'main, rung 2', 'calc, line 1', 'diagram, FBD'])
  })

  it('gives the variant of a contact', () => {
    expect(usesOfGlobal(program(), 'Stop')).toEqual([
      { pou: 'main', language: 'ld', rung: 1, rungId: 'r1', nodeId: 'c2', kind: 'contact', variant: 'negated' },
    ])
  })
})

describe('the renames between two lists of global variables', () => {
  it('finds a new name at the same place with the same type', () => {
    const before = [v('Start'), v('Stop')]
    expect(globalRenames(before, [v('Start'), v('StopPB')])).toEqual([{ from: 'Stop', to: 'StopPB' }])
  })

  it('finds no rename when the type changes or the length changes', () => {
    const before = [v('Start'), v('Stop')]
    const int = { ...v('Speed'), type: { definition: 'base-type', value: 'INT' } }
    expect(globalRenames(before, [v('Start'), int])).toEqual([])
    expect(globalRenames(before, [v('Start')])).toEqual([])
    expect(globalRenames(before, before)).toEqual([])
  })
})
