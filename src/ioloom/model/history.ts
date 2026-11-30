// The undo and redo history of a value that does not change in place, such as a schematic.
// This file has no dependency on Node, Electron, or React.

export interface History<T> {
  past: T[]
  present: T
  future: T[]
}

/** The number of steps that undo can go back. */
export const HISTORY_LIMIT = 200

export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] })

/** Records a new value. A value that is the same object as the present one is not a step. */
export function commit<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] }
}

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1]
  if (prev === undefined) return h
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] }
}

export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0]
  if (next === undefined) return h
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1) }
}
