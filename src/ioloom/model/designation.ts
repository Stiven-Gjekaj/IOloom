// Device designations, such as -K1. The letter follows IEC 81346-2 for the common devices of a
// control cabinet. This file has no dependency on Node, Electron, or React.
import type { Device } from './schematic'

// The first rule whose words occur in the English name (or in the file name) gives the letter.
const RULES: [RegExp, string][] = [
  [/\b(plc|input card|output card|i\/o card)\b/i, 'A'],
  [/\b(fuse|circuit breaker|thermal|overload|protect)/i, 'F'],
  [/\b(coil|relay|contactor|contact)\b/i, 'K'],
  [/\b(motor|engine)\b/i, 'M'],
  [/\b(lamp|light|indicator|signal|horn|buzzer)/i, 'P'],
  [/\b(push ?button|switch|selector|key|emergency stop|limit)/i, 'S'],
  [/\b(sensor|detector|proximity|photo|thermocouple|pt100)/i, 'B'],
  [/\b(terminal|connector|socket|plug)\b/i, 'X'],
  [/\b(transformer|power supply|battery|source)\b/i, 'T'],
  [/\b(valve|solenoid)\b/i, 'Y'],
  [/\b(resistor|capacitor|diode|inductor)\b/i, 'R'],
]

/** The letter of a new device, from the English name of its symbol. "D" if no rule matches. */
export function designationLetter(name: string): string {
  for (const [rule, letter] of RULES) if (rule.test(name)) return letter
  return 'D'
}

const PATTERN = /^-([A-Z]+)(\d+)$/

/** The next free designation with a letter: one more than the highest number in use. */
export function nextDesignation(devices: Device[], letter: string): string {
  let max = 0
  for (const d of devices) {
    const m = PATTERN.exec(d.designation)
    if (m && m[1] === letter) max = Math.max(max, Number(m[2]))
  }
  return `-${letter}${max + 1}`
}

/** The letter of a designation, such as "K" of "-K12", or null. */
export const letterOf = (designation: string): string | null => PATTERN.exec(designation)?.[1] ?? null
