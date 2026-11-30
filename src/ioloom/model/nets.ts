// Nets (potentials) and wire numbers. Wires that share a terminal are one net.
// This file has no dependency on Node, Electron, or React.
import type { Schematic, WireEnd } from './schematic'

const key = (e: WireEnd): string => `${e.placementId}|${e.terminalId}`

/**
 * Gives the wire number of each wire, by wire ID. Each net has one number. If a wire of the net
 * has a number that the user set, the net uses it. Else the nets get the numbers 1, 2, 3, and so
 * on, in the order of the sheets and of the wires. A number that the user set is not used again.
 */
export function wireNumbers(s: Schematic): Map<string, string> {
  const parent = new Map<string, string>()
  const find = (k: string): string => {
    let r = k
    while (parent.get(r) !== r) r = parent.get(r) ?? r
    parent.set(k, r)
    return r
  }
  const add = (k: string): void => {
    if (!parent.has(k)) parent.set(k, k)
  }
  const wires = s.sheets.flatMap((sh) => sh.wires)
  for (const w of wires) {
    add(key(w.from))
    add(key(w.to))
    const a = find(key(w.from))
    const b = find(key(w.to))
    if (a !== b) parent.set(b, a)
  }
  const userNumber = new Map<string, string>()
  for (const w of wires) {
    const root = find(key(w.from))
    if (w.wireNumber && !userNumber.has(root)) userNumber.set(root, w.wireNumber)
  }
  const taken = new Set(userNumber.values())
  const auto = new Map<string, string>()
  let next = 1
  const result = new Map<string, string>()
  for (const w of wires) {
    const root = find(key(w.from))
    let n = userNumber.get(root) ?? auto.get(root)
    if (n === undefined) {
      while (taken.has(String(next))) next++
      n = String(next++)
      auto.set(root, n)
    }
    result.set(w.id, n)
  }
  return result
}
