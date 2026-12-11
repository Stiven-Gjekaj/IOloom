import { directAddressExpressions } from '../debug-inline-names'

describe('the direct addresses of the inline debug values', () => {
  it('gives each direct address of the polled keys with its key', () => {
    const expressions = directAddressExpressions(['Main:T1', 'Config0:%IX0.0', 'Config0:gLamp', 'Config0:%QW2'])
    expect([...expressions]).toEqual([
      ['%IX0.0', 'Config0:%IX0.0'],
      ['%QW2', 'Config0:%QW2'],
    ])
  })
})
