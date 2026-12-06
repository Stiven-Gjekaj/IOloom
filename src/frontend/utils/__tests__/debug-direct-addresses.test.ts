import type { PLCVariable } from '../../../middleware/shared/ports/types'
import {
  directAddressCompositeKey,
  directAddressDebugNodes,
  directAddressOfHiddenName,
} from '../debug-direct-addresses'

const global = (name: string, location: string): PLCVariable => ({
  name,
  class: 'global',
  type: { definition: 'base-type', value: 'BOOL' },
  location,
  documentation: '',
})

describe('the debugger view of direct addresses', () => {
  it('gives the address of a hidden variable name', () => {
    expect(directAddressOfHiddenName('_IX0_0')).toBe('%IX0.0')
    expect(directAddressOfHiddenName('_qw4')).toBe('%QW4')
    expect(directAddressOfHiddenName('_MX1_2_3')).toBe('%MX1.2.3')
    expect(directAddressOfHiddenName('Start')).toBeNull()
    expect(directAddressOfHiddenName('_TMP_1')).toBeNull()
  })

  it('keys an address under the configuration', () => {
    expect(directAddressCompositeKey('%ix0.0')).toBe('Config0:%IX0.0')
  })

  it('gives one node for each address, from a hidden variable or from a declared global variable', () => {
    const nodes = directAddressDebugNodes(
      [
        { name: '_IX0_0', type: 'BOOL_ENUM', index: 3 },
        { name: '_QW4', type: 'WORD_ENUM', index: 4 },
        { name: 'LAMP', type: 'BOOL_ENUM', index: 5 },
        { name: 'INSTANCE0._IX0_1', type: 'BOOL_ENUM', index: 6 },
      ],
      [global('Lamp', '%QX0.0'), global('Missing', '%QX0.7'), global('Plain', '')],
    )
    expect(nodes.map((n) => [n.compositeKey, n.name, n.fullPath, n.type, n.debugIndex])).toEqual([
      ['Config0:%QX0.0', '%QX0.0', 'LAMP', 'BOOL', 5],
      ['Config0:%IX0.0', '%IX0.0', '_IX0_0', 'BOOL', 3],
      ['Config0:%QW4', '%QW4', '_QW4', 'WORD', 4],
    ])
  })
})
