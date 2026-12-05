import { directAddresses, identifiers, renameInText, usesOf } from '../st-lexer'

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

  it('gives the direct addresses with their line and column', () => {
    const text = '%QX0.0 := (%IX0.0 AND %ix0.1);\n  T1(IN := %IX0.0, PT := T#5S);\nw := %IW100 + %MD3;\n'
    expect(directAddresses(text).map((a) => [a.address, a.line, a.column])).toEqual([
      ['%QX0.0', 1, 1],
      ['%IX0.0', 1, 12],
      ['%ix0.1', 1, 23],
      ['%IX0.0', 2, 12],
      ['%IW100', 3, 6],
      ['%MD3', 3, 15],
    ])
  })

  it('does not see an address in a comment, a string, or a pragma, nor an address that is not complete', () => {
    const text = [
      '(* %IX0.0 (* %IX0.1 *) *) msg := \'%IX0.2\'; w := "%IX0.3";',
      '// %IX0.4',
      '/* %IX0.5 */ {%IX0.6} x AT %IX* : BOOL;',
    ].join('\n')
    expect(directAddresses(text)).toEqual([])
  })

  it('reads an address as one token, and the name after it as an identifier', () => {
    const text = 'LD %IX0.0\nST %QX0.1.2\nANDN Start'
    expect(directAddresses(text).map((a) => a.address)).toEqual(['%IX0.0', '%QX0.1.2'])
    expect(identifiers(text).map((t) => t.name)).toEqual(['LD', 'ST', 'ANDN', 'Start'])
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
