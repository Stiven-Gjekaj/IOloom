import { availableBoards, boardFromPinMapping, projectBoardId, RASPBERRY_PI } from '../boards'

const pinAt = (address: string) => RASPBERRY_PI.pins.find((p) => p.address === address)

describe('the Raspberry Pi pin map of the OpenPLC Runtime', () => {
  it('has 14 digital inputs, 11 digital outputs and 1 analog output', () => {
    const count = (kind: string) => RASPBERRY_PI.pins.filter((p) => p.kind === kind).length
    expect([count('DI'), count('DQ'), count('AI'), count('AQ')]).toEqual([14, 11, 0, 1])
  })

  it('gives the header pin and the GPIO of each address', () => {
    expect(pinAt('%IX0.0')?.terminal).toBe('pin 3 (GPIO2)')
    expect(pinAt('%IX0.3')?.terminal).toBe('pin 11 (GPIO17)')
    expect(pinAt('%IX1.5')?.terminal).toBe('pin 37 (GPIO26)')
    expect(pinAt('%QX0.0')?.terminal).toBe('pin 8 (GPIO14)')
    expect(pinAt('%QX1.2')?.terminal).toBe('pin 40 (GPIO21)')
    expect(pinAt('%QW0')?.terminal).toBe('pin 12 (GPIO18)')
    expect(pinAt('%IX1.6')).toBeUndefined()
  })

  it('uses each header pin one time only', () => {
    const terminals = RASPBERRY_PI.pins.map((p) => p.terminal)
    expect(new Set(terminals).size).toBe(terminals.length)
  })
})

describe('the pin map of a board in the project', () => {
  it('keeps the rows with a known pin type and an address', () => {
    const board = boardFromPinMapping('My board', [
      { pin: 'D2', pinType: 'digitalInput', address: '%ix0.0' },
      { pin: 'D7', pinType: 'digitalOutput', address: '%QX0.0' },
      { pin: 'A0', pinType: 'analogInput', address: '%IW0' },
      { pin: 'D9', pinType: 'analogOutput', address: '' },
      { pin: 'X', pinType: 'relay', address: '%QX9.0' },
    ])
    expect(board.id).toBe(projectBoardId('My board'))
    expect(board.pins).toEqual([
      { terminal: 'D2', address: '%IX0.0', kind: 'DI' },
      { terminal: 'D7', address: '%QX0.0', kind: 'DQ' },
      { terminal: 'A0', address: '%IW0', kind: 'AI' },
    ])
  })

  it('lists the course boards, then each board of the pin map file with pins', () => {
    const file = JSON.stringify({
      'Board A': [{ pin: 'D2', pinType: 'digitalInput', address: '%IX0.0' }],
      'Board B': [],
      'Board C': 'not a list',
    })
    expect(availableBoards(file).map((b) => b.name)).toEqual([RASPBERRY_PI.name, 'Board A'])
  })

  it('gives only the course boards for a file that does not read', () => {
    expect(availableBoards('{').map((b) => b.id)).toEqual([RASPBERRY_PI.id])
    expect(availableBoards('[]').map((b) => b.id)).toEqual([RASPBERRY_PI.id])
    expect(availableBoards(undefined).map((b) => b.id)).toEqual([RASPBERRY_PI.id])
  })
})
