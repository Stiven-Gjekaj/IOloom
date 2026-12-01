// The checks of the signals. The wire check compares the links in the signal table with the
// wires. The polarity check compares the contact in the field with the contact in the program.
// This file has no dependency on Node, Electron, or React.
import { labelOfUse, type Program, usesOfGlobal } from '../program/program'
import { readElmt } from '../qet/read-elmt'
import type { Schematic, Signal, SymbolCopy } from './schematic'
import { type CardChannel, cardChannels } from './signals'

export interface Finding {
  /** The signal that the finding is about, if there is one. */
  signalId?: string
  /** The device to show for the finding, if there is one. */
  deviceId?: string
  message: string
}

const endKey = (placementId: string, terminalId: string): string => `${placementId}|${terminalId}`

// The terminal UUIDs of a symbol by terminal name. A symbol that does not read has none.
const terminalIds = new Map<string, Map<string, string>>()
function terminalIdsOf(symbol: SymbolCopy): Map<string, string> {
  let m = terminalIds.get(symbol.xml)
  if (!m) {
    m = new Map()
    try {
      for (const t of readElmt(symbol.xml).terminals) if (t.name && !m.has(t.name)) m.set(t.name, t.id)
    } catch {
      // The schematic shows a symbol that does not read as a box. It has no terminals here.
    }
    terminalIds.set(symbol.xml, m)
  }
  return m
}

/** The nets of all sheets: each terminal key goes to the root key of its net. */
function netsOf(s: Schematic): (key: string) => string {
  const parent = new Map<string, string>()
  const find = (k: string): string => {
    let r = k
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!
    return r
  }
  for (const sh of s.sheets) {
    for (const w of sh.wires) {
      const a = endKey(w.from.placementId, w.from.terminalId)
      const b = endKey(w.to.placementId, w.to.terminalId)
      if (!parent.has(a)) parent.set(a, a)
      if (!parent.has(b)) parent.set(b, b)
      const ra = find(a)
      const rb = find(b)
      if (ra !== rb) parent.set(rb, ra)
    }
  }
  return find
}

const designationOf = (s: Schematic, deviceId: string): string =>
  s.devices.find((d) => d.id === deviceId)?.designation ?? '?'

/** The wiring of one channel: the terminal has a wire, and the devices that its net reaches. */
export interface ChannelWiring {
  channel: CardChannel
  hasWire: boolean
  /** The devices on the net of the channel, other than the card. */
  devices: string[]
}

/** Gives the wiring of each channel of each card, in the order of the channels. */
export function channelWiring(s: Schematic): ChannelWiring[] {
  const find = netsOf(s)
  const placements = s.sheets.flatMap((sh) => sh.placements)
  const deviceOf = new Map(placements.map((p) => [p.id, p.deviceId]))
  const devicesOnNet = new Map<string, Set<string>>()
  for (const sh of s.sheets) {
    for (const w of sh.wires) {
      for (const end of [w.from, w.to]) {
        const root = find(endKey(end.placementId, end.terminalId))
        const device = deviceOf.get(end.placementId)
        if (!device) continue
        if (!devicesOnNet.has(root)) devicesOnNet.set(root, new Set())
        devicesOnNet.get(root)!.add(device)
      }
    }
  }
  return cardChannels(s).map((ch) => {
    // The nets of the channel terminal, on each symbol of the card that has it.
    const roots = new Set<string>()
    for (const p of placements) {
      if (p.deviceId !== ch.deviceId) continue
      const symbol = s.symbols[p.symbolId]
      const tid = symbol && terminalIdsOf(symbol).get(ch.terminal)
      if (!tid) continue
      const root = find(endKey(p.id, tid))
      if (devicesOnNet.has(root)) roots.add(root)
    }
    const devices = new Set<string>()
    for (const r of roots) for (const d of devicesOnNet.get(r) ?? []) if (d !== ch.deviceId) devices.add(d)
    return { channel: ch, hasWire: roots.size > 0, devices: [...devices] }
  })
}

/**
 * Compares the hand links of the signal table with the wires. It reports a channel with a link
 * and no wire, a link that no wire follows, and a wire from a channel to a device with no link.
 */
export function wireCheck(s: Schematic): Finding[] {
  const out: Finding[] = []
  for (const { channel: ch, hasWire, devices } of channelWiring(s)) {
    const signal = s.signals.find((g) => g.channel?.deviceId === ch.deviceId && g.channel.terminal === ch.terminal)
    const label = `${ch.designation} ${ch.terminal}`
    const wired = new Set(devices)
    const field = signal?.fieldDevice?.deviceId
    if (signal && field && !hasWire) {
      out.push({
        signalId: signal.id,
        deviceId: ch.deviceId,
        message: `${signal.name}: the channel ${label} has no wire.`,
      })
    } else if (signal && field && !wired.has(field)) {
      out.push({
        signalId: signal.id,
        deviceId: ch.deviceId,
        message: `${signal.name}: no wire joins ${label} and ${designationOf(s, field)}.`,
      })
    }
    for (const d of wired) {
      if (d === field) continue
      out.push({
        ...(signal ? { signalId: signal.id } : {}),
        deviceId: ch.deviceId,
        message: signal
          ? `${signal.name}: a wire joins ${label} and ${designationOf(s, d)}, but the signal names ${field ? designationOf(s, field) : 'no field device'}.`
          : `A wire joins ${label} and ${designationOf(s, d)}, but no signal has this channel.`,
      })
    }
  }
  return out
}

/** The contact kind of a symbol: NO (normally open), NC (normally closed), or null if it is not known. */
export function contactState(xml: string): 'NO' | 'NC' | null {
  const info = /<kindInformation\b[^>]*\bname="state"[^>]*>\s*(NO|NC)\s*</.exec(xml)
  if (info) return info[1] as 'NO' | 'NC'
  const names = [...xml.matchAll(/<name\b[^>]*>([^<]*)</g)].map((m) => m[1]).join(' | ')
  // A word boundary of JavaScript knows only ASCII letters, so the test names the letters.
  if (/(?<![\p{L}\d])(?:NC|normally closed|break contact|Öffner|NF|contact à ouverture)(?![\p{L}\d])/iu.test(names))
    return 'NC'
  if (/(?<![\p{L}\d])(?:NO|normally open|make contact|Schließer|contact à fermeture)(?![\p{L}\d])/iu.test(names))
    return 'NO'
  return null
}

const NEGATED = new Set(['negated', 'negatedRisingEdge', 'negatedFallingEdge'])

/**
 * Warns when a normally closed contact in the field and the contact in the program do not agree.
 * A normally closed field contact (a stop button, for example) gives TRUE when all is well, and a
 * broken wire gives FALSE. A negated contact in the program turns this round, so a broken wire
 * then reads as "all is well".
 */
export function polarityCheck(s: Schematic, program: Program): Finding[] {
  const out: Finding[] = []
  for (const g of s.signals) {
    const field = g.fieldDevice?.deviceId
    if (!field || g.direction !== 'I' || g.dataType !== 'BOOL') continue
    const nc = s.sheets
      .flatMap((sh) => sh.placements)
      .some((p) => p.deviceId === field && s.symbols[p.symbolId] && contactState(s.symbols[p.symbolId].xml) === 'NC')
    if (!nc) continue
    for (const u of usesOfGlobal(program, g.name)) {
      if (u.language !== 'ld' || u.kind !== 'contact' || !u.variant || !NEGATED.has(u.variant)) continue
      out.push({
        signalId: g.id,
        deviceId: field,
        message: `${g.name}: ${designationOf(s, field)} is a normally closed contact, but ${labelOfUse(u)} reads it with a negated contact. A broken wire then reads as a closed contact.`,
      })
    }
  }
  return out
}

/** All the findings for the signals, in the order of the checks. */
export const signalFindings = (s: Schematic, program: Program | null): Finding[] => [
  ...wireCheck(s),
  ...(program ? polarityCheck(s, program) : []),
]

/** The findings of one signal. */
export const findingsOf = (findings: Finding[], g: Signal): Finding[] => findings.filter((f) => f.signalId === g.id)
