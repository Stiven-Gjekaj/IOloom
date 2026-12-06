import { debugInlineNames } from '../debug-inline-names'

describe('the names of the inline debug values', () => {
  it('takes the keys of the POU and of the direct addresses, the longest first', () => {
    const names = debugInlineNames(['Main:T1', 'Main:T1.Q', 'Other:X', 'Config0:%IX0.0', 'Config0:gLamp'], 'Main:')
    expect(names.map((n) => [n.expr, n.key])).toEqual([
      ['%IX0.0', 'Config0:%IX0.0'],
      ['T1.Q', 'Main:T1.Q'],
      ['T1', 'Main:T1'],
    ])
  })

  it('finds a direct address in a line, but not inside a longer address', () => {
    const [address] = debugInlineNames(['Config0:%IX0.0'], 'Main:')
    expect('x := %IX0.0 AND %ix0.0;'.match(address.pattern)).toEqual(['%IX0.0', '%ix0.0'])
    expect('x := %IX0.0.1 OR a%IX0.0;'.match(address.pattern)).toBeNull()
  })
})
