import { identifiers, renameInText, usesOf } from '../st-lexer'

describe('the ST and IL lexer', () => {
  it('gives the identifiers with their line and column', () => {
    const ids = identifiers('a := b;\n  IF c THEN\n')
    expect(ids.map((t) => [t.name, t.line, t.column])).toEqual([
      ['a', 1, 1],
      ['b', 1, 6],
      ['IF', 2, 3],
      ['c', 2, 6],
      ['THEN', 2, 8],
    ])
  })

  it('does not see a name in a comment, a string, a pragma, a literal, or an address', () => {
    const text = [
      "(* Start (* nested Start *) *) msg := 'Start $' Start';",
      '// Start',
      '/* Start */ {Start} w := "Start";',
      't := T#1s; e := Colour#Start; x := %IX0.0; h := 16#Start;',
    ].join('\n')
    expect(usesOf(text, 'Start')).toEqual([])
  })

  it('marks a member of a structure', () => {
    const uses = identifiers('Start.Q := Motor . Start;')
    expect(uses.map((t) => [t.name, t.member])).toEqual([
      ['Start', false],
      ['Q', true],
      ['Motor', false],
      ['Start', true],
    ])
  })

  it('renames each use and ignores the case, and leaves the rest of the text as it is', () => {
    const text = "IF start AND NOT Timer1.Start THEN (* Start *)\n  START := TRUE; s := 'Start';\nEND_IF"
    const r = renameInText(text, 'Start', 'StartPB')
    expect(r.count).toBe(2)
    expect(r.text).toBe("IF StartPB AND NOT Timer1.Start THEN (* Start *)\n  StartPB := TRUE; s := 'Start';\nEND_IF")
  })

  it('renames in IL text', () => {
    const r = renameInText('LD Start\nANDN Stop\nST Motor\n', 'Stop', 'StopPB')
    expect(r.text).toBe('LD Start\nANDN StopPB\nST Motor\n')
  })

  it('gives the same text when there is no use', () => {
    const text = 'a := b;'
    expect(renameInText(text, 'c', 'd')).toEqual({ text, count: 0 })
  })
})
