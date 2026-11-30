import { designationLetter, letterOf, nextDesignation } from '../designation'

const dev = (designation: string) => ({ id: designation, designation, description: '' })

describe('designations', () => {
  it.each([
    ['Coil', 'K'],
    ['Simple contact (NC)', 'K'],
    ['Fuse 1p', 'F'],
    ['Thermal relay', 'F'],
    ['Motor single phase', 'M'],
    ['Pilot lamp', 'P'],
    ['Push button', 'S'],
    ['Digital input card, 8 channels', 'A'],
    ['Something else', 'D'],
  ])('gives the letter of "%s"', (name, letter) => {
    expect(designationLetter(name)).toBe(letter)
  })

  it('gives the next free number of a letter', () => {
    expect(nextDesignation([], 'K')).toBe('-K1')
    expect(nextDesignation([dev('-K1'), dev('-K7'), dev('-S9'), dev('K8'), dev('-K2a')], 'K')).toBe('-K8')
  })

  it('reads the letter of a designation', () => {
    expect(letterOf('-KA12')).toBe('KA')
    expect(letterOf('K1')).toBeNull()
  })
})
