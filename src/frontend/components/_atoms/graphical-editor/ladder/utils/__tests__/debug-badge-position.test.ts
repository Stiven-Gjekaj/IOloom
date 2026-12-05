import { ladderVariableDebugBadgePosition } from '../debug-badge-position'

// Issue 1338: in the ladder debug view, the live value of a block pin
// variable went beside the name, on the pin wire. Long values covered the
// name, and badges near the left power rail were cut off.
describe('ladderVariableDebugBadgePosition', () => {
  it('puts the value of a block input variable above its name, aligned on the pin side', () => {
    // An input variable is on the left of the block. Its pin is on its right edge.
    expect(ladderVariableDebugBadgePosition('input')).toBe('above-right')
  })

  it('puts the value of a block output variable above its name, aligned on the pin side', () => {
    // An output variable is on the right of the block. Its pin is on its left edge.
    expect(ladderVariableDebugBadgePosition('output')).toBe('above-left')
  })
})
