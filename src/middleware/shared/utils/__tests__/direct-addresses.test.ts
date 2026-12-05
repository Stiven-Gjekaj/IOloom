import {
  directAddresses,
  directAddressTarget,
  directAddressType,
  directAddressVariableName,
  isDirectAddress,
  normalizeDirectAddress,
  rewriteDirectAddressesInText,
} from '../direct-addresses'

describe('the scan of direct addresses', () => {
  it('gives the direct addresses with their line and column', () => {
    const text = '%QX0.0 := (%IX0.0 AND %ix0.1);\n  T1(IN := %IX0.0, PT := T#5S);\nw := %IW100 + %MD3;\n'
    expect(directAddresses(text).map((a) => [a.address, a.offset, a.line, a.column])).toEqual([
      ['%QX0.0', 0, 1, 1],
      ['%IX0.0', 11, 1, 12],
      ['%ix0.1', 22, 1, 23],
      ['%IX0.0', 42, 2, 12],
      ['%IW100', 68, 3, 6],
      ['%MD3', 77, 3, 15],
    ])
  })

  it('does not see an address in a comment, a string, or a pragma, nor an address that is not complete', () => {
    const text = [
      "(* %IX0.0 (* %IX0.1 *) *) msg := '%IX0.2 $' %IX0.8'; w := \"%IX0.3\";",
      '// %IX0.4',
      '/* %IX0.5 */ {%IX0.6} x AT %IX* : BOOL; t := T#5s;',
    ].join('\n')
    expect(directAddresses(text)).toEqual([])
  })

  it('reads an address as one token in IL', () => {
    expect(directAddresses('LD %IX0.0\nST %QX0.1.2\nANDN Start').map((a) => a.address)).toEqual(['%IX0.0', '%QX0.1.2'])
  })
})

describe('the variables behind direct addresses', () => {
  it('knows a complete direct address', () => {
    expect(['%IX0.0', ' %qx0.1 ', '%IW100', '%MD3', '%I0.0', '%QX1.2.3'].map(isDirectAddress)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ])
    expect(['IX0.0', '%IX*', '%AX0.0', '%IX0.0 + 1', 'Start', ''].map(isDirectAddress)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ])
  })

  it('gives one spelling of an address', () => {
    expect(normalizeDirectAddress(' %ix0.1 ')).toBe('%IX0.1')
  })

  it('gives a hidden name with the same length as the address', () => {
    for (const address of ['%IX0.0', '%qx0.1', '%IW100', '%MD3', '%I0.0', '%QX1.2.3']) {
      const name = directAddressVariableName(address)
      expect(name).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/)
      expect(name).toHaveLength(address.length)
    }
    expect(directAddressVariableName('%ix0.1')).toBe('_IX0_1')
  })

  it('gives the type of the size letter', () => {
    expect(['%IX0.0', '%I0.0', '%IB1', '%QW2', '%MD3', '%ML4'].map(directAddressType)).toEqual([
      'BOOL',
      'BOOL',
      'BYTE',
      'WORD',
      'DWORD',
      'LWORD',
    ])
    expect(() => directAddressType('Start')).toThrow('not a direct address')
  })

  it('uses a variable of the POU at the address first, then a global variable, then the hidden one', () => {
    const pou = [
      { name: 'Start', location: '%IX0.0', class: 'local' },
      { name: 'Other', location: '%IX0.1', class: 'external' },
    ]
    const globals = [
      { name: 'Stop', location: '%ix0.1' },
      { name: 'Lamp', location: '%IX0.0' },
    ]
    expect(directAddressTarget('%ix0.0', pou, globals)).toEqual({ kind: 'local', name: 'Start' })
    expect(directAddressTarget('%IX0.1', pou, globals)).toEqual({ kind: 'global', name: 'Stop' })
    expect(directAddressTarget('%IX0.2', pou, globals)).toEqual({ kind: 'hidden', name: '_IX0_2' })
  })

  it('writes a name in place of each direct address of a text, and not in a comment', () => {
    expect(rewriteDirectAddressesInText('a := %IX0.0; (* %IX0.1 *)', () => 'NAME')).toBe('a := NAME; (* %IX0.1 *)')
  })
})
