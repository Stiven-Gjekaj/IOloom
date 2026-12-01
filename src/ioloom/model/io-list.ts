// The I/O list: the signal table as rows of text, for a spreadsheet. An export and an import of
// the same rows give the same signals. This file has no dependency on Node, Electron, or React.
import type { Schematic, Signal, SignalDirection, SignalType } from './schematic'
import { addSignal, identifierProblem, linkChannel, linkFieldDevice, parseChannel, updateSignal } from './signals'

/** The columns of the I/O list, in order. */
export const IO_LIST_COLUMNS = [
  'Signal ID',
  'Name',
  'Type',
  'Direction',
  'Address',
  'Card',
  'Channel',
  'Field device',
  'Comment',
] as const

export type IoListColumn = (typeof IO_LIST_COLUMNS)[number]

/** Gives the rows of the I/O list, with the header first. The address comes from the program. */
export function ioListRows(s: Schematic, addressOf: (g: Signal) => string): string[][] {
  const designation = (id: string | undefined): string => (id && s.devices.find((d) => d.id === id)?.designation) || ''
  return [
    [...IO_LIST_COLUMNS],
    ...s.signals.map((g) => [
      g.id,
      g.name,
      g.dataType,
      g.direction,
      addressOf(g),
      designation(g.channel?.deviceId),
      g.channel?.terminal ?? '',
      designation(g.fieldDevice?.deviceId),
      g.comment,
    ]),
  ]
}

export interface IoListImport {
  schematic: Schematic
  /** The address of each signal in the list, by signal name. The seam writes them into the program. */
  addresses: { name: string; address: string }[]
  /** The rows that did not apply, with the reason. */
  problems: string[]
}

const TYPES: SignalType[] = ['BOOL', 'INT', 'REAL']
const DIRECTIONS: SignalDirection[] = ['I', 'Q']

/**
 * Applies the rows of an I/O list to the signals. A row with the ID of a signal changes that
 * signal. A row with no ID, or an ID that no signal has, changes the signal with its name, else it
 * adds a signal. A signal that is not in the list stays. The header row names the columns, in any
 * order; the Name column is necessary.
 */
export function applyIoList(s: Schematic, rows: string[][]): IoListImport {
  const problems: string[] = []
  const addresses: { name: string; address: string }[] = []
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase())
  const col = (name: IoListColumn): number => header.indexOf(name.toLowerCase())
  if (col('Name') < 0) return { schematic: s, addresses, problems: ['The list has no "Name" column.'] }
  const byDesignation = new Map(s.devices.map((d) => [d.designation.toLowerCase(), d.id]))
  let next = s
  rows.slice(1).forEach((row, i) => {
    const line = i + 2
    const cell = (name: IoListColumn): string | undefined => {
      const c = col(name)
      return c < 0 ? undefined : (row[c] ?? '').trim()
    }
    const name = cell('Name') ?? ''
    if (row.every((c) => c.trim() === '')) return
    const nameProblem = identifierProblem(name)
    if (nameProblem) {
      problems.push(`Row ${line}: ${nameProblem}`)
      return
    }
    const type = (cell('Type') ?? '').toUpperCase()
    const direction = (cell('Direction') ?? '').toUpperCase()
    if (type && !TYPES.includes(type as SignalType)) {
      problems.push(`Row ${line}: the type "${type}" is not BOOL, INT, or REAL.`)
      return
    }
    if (direction && !DIRECTIONS.includes(direction as SignalDirection)) {
      problems.push(`Row ${line}: the direction "${direction}" is not I or Q.`)
      return
    }
    const id = cell('Signal ID')
    const existing =
      (id && next.signals.find((g) => g.id === id)) ||
      next.signals.find((g) => g.name.toLowerCase() === name.toLowerCase())
    let signalId: string
    try {
      if (existing) {
        signalId = existing.id
        next = updateSignal(next, signalId, {
          name,
          ...(type ? { dataType: type as SignalType } : {}),
          ...(direction ? { direction: direction as SignalDirection } : {}),
          ...(cell('Comment') !== undefined ? { comment: cell('Comment') } : {}),
        })
      } else {
        const r = addSignal(next, {
          name,
          dataType: (type || 'BOOL') as SignalType,
          direction: (direction || 'I') as SignalDirection,
          comment: cell('Comment') ?? '',
        })
        next = r.schematic
        signalId = r.signalId
      }
    } catch (e) {
      problems.push(`Row ${line}: ${e instanceof Error ? e.message : String(e)}`)
      return
    }
    const card = cell('Card')
    const terminal = cell('Channel')
    if (card !== undefined && terminal !== undefined) {
      if (card === '' && terminal === '') next = linkChannel(next, signalId, null)
      else {
        const deviceId = byDesignation.get(card.toLowerCase())
        if (!deviceId) problems.push(`Row ${line}: there is no card ${card}.`)
        else if (!parseChannel(terminal)) problems.push(`Row ${line}: "${terminal}" is not a channel.`)
        else {
          const before = next.signals.find((g) => g.id === signalId)!
          next = linkChannel(next, signalId, { deviceId, terminal })
          // The list gives the type and the direction. The channel does not change them.
          const after = next.signals.find((g) => g.id === signalId)!
          if (after.dataType !== before.dataType || after.direction !== before.direction) {
            next = {
              ...next,
              signals: next.signals.map((g) =>
                g.id === signalId ? { ...g, dataType: before.dataType, direction: before.direction } : g,
              ),
            }
          }
        }
      }
    }
    const field = cell('Field device')
    if (field !== undefined) {
      if (field === '') next = linkFieldDevice(next, signalId, null)
      else {
        const deviceId = byDesignation.get(field.toLowerCase())
        if (deviceId) next = linkFieldDevice(next, signalId, deviceId)
        else problems.push(`Row ${line}: there is no device ${field}.`)
      }
    }
    const address = cell('Address')
    if (address !== undefined) addresses.push({ name, address })
  })
  return { schematic: next, addresses, problems }
}

/** Gives the CSV text of rows: comma separated, with quotes where a cell needs them, and a BOM for Excel. */
export function toCsv(rows: string[][]): string {
  const quote = (c: string): string => (/[",\r\n;]/.test(c) || /^\s|\s$/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)
  return `\uFEFF${rows.map((r) => r.map(quote).join(',')).join('\r\n')}\r\n`
}

/** Reads CSV text. The separator is the comma, the semicolon, or the tab: the first line tells which. */
export function fromCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '')
  const firstLine = t.split(/\r?\n/, 1)[0] ?? ''
  const counts = [',', ';', '\t'].map((c) => [c, firstLine.split(c).length - 1] as const)
  const sep = counts.reduce((a, b) => (b[1] > a[1] ? b : a))[0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === sep) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}
