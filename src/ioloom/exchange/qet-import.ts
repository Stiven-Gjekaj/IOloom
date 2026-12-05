// Reads a QElectroTech project (`.qet`) into a schematic. It reads the format of QElectroTech 0.80
// and 0.90, where a conductor names its terminals by project-wide numbers, and the format of 0.100
// and later, where a conductor names its elements and terminals by UUID. This file has no
// dependency on Node, Electron, or React.
import { XMLParser } from 'fast-xml-parser'

import { designationLetter, nextDesignation } from '../model/designation'
import { ids } from '../model/ops'
import type { Device, Placement, Rotation, Schematic, Sheet, SymbolCopy, Wire } from '../model/schematic'
import { emptySchematic } from '../model/schematic'
import type { Orientation } from '../qet/model'
import { symbolOf } from '../schematic/geometry'
import { QET_ORIGIN, qetTerminalDock } from './qet-project'

export interface QetImport {
  schematic: Schematic
  /** The title of the project. */
  title: string
  /** What the import could not read. */
  warnings: string[]
}

type X = Record<string, unknown>

const LISTS = new Set(['diagram', 'element', 'conductor', 'terminal', 'elementInformation'])
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  parseAttributeValue: false,
  parseTagValue: false,
  isArray: (name) => LISTS.has(name),
})

const rec = (v: unknown): X => (v && typeof v === 'object' && !Array.isArray(v) ? (v as X) : {})
const list = (v: unknown): X[] => (Array.isArray(v) ? v.map(rec) : v === undefined ? [] : [rec(v)])
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const text = (v: unknown): string => (typeof v === 'string' ? v : str(rec(v)['#text'])).trim()
const num = (v: unknown): number => {
  const n = Number(str(v))
  return Number.isFinite(n) ? n : 0
}

const ORIENTATIONS: Orientation[] = ['n', 'e', 's', 'w']

/** An attribute value with its five XML entities read, as the XML parser reads the attributes. */
const xmlUnescape = (s: string): string =>
  s.replace(
    /&(amp|lt|gt|quot|apos);/g,
    (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e] ?? '',
  )

/**
 * The `<definition>` text of each element of the embedded collection, by its path below
 * `embed://`, for example `import/ioloom/button.elmt`.
 */
export function collectionDefinitions(xml: string): Map<string, string> {
  const out = new Map<string, string>()
  const start = xml.indexOf('<collection')
  if (start < 0) return out
  const tag = /<(\/?)(category|element)\b([^>]*)>/g
  tag.lastIndex = start
  const path: string[] = []
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    const [whole, closing, kind, rest] = m
    const name = xmlUnescape(/\bname="([^"]*)"/.exec(rest)?.[1] ?? '')
    if (kind === 'category') {
      if (closing) path.pop()
      else if (!rest.trim().endsWith('/')) path.push(name)
      continue
    }
    if (closing) continue
    const end = xml.indexOf('</element>', m.index)
    if (end < 0) break
    const body = xml.slice(m.index + whole.length, end)
    const def = /<definition\b[\s\S]*<\/definition>/.exec(body)?.[0]
    if (def) out.set([...path, name].join('/'), def)
    tag.lastIndex = end + '</element>'.length
  }
  return out
}

/** The definition with a UUID on each terminal: an old element has terminals with no UUID. */
function withTerminalIds(def: string, prefix: string): string {
  let n = 0
  return def.replace(/<terminal\b([^>]*?)(\/?)>/g, (whole, a: string, close: string) => {
    n++
    return /\buuid=/.test(a) ? whole : `<terminal${a} uuid="{${prefix}-t${n}}"${close}>`
  })
}

/** Reads the text of a `.qet` file. */
export function qetToSchematic(xml: string): QetImport {
  const warnings: string[] = []
  const project = rec(rec(parser.parse(xml)).project)
  if (Object.keys(project).length === 0) throw new Error('The file is not a QElectroTech project: it has no <project>.')
  const title = str(project['@title'])
  const definitions = collectionDefinitions(xml)

  const s: Schematic = emptySchematic()
  const symbolByType = new Map<string, string>()
  const symbolFor = (type: string): SymbolCopy | null => {
    const known = symbolByType.get(type)
    if (known) return s.symbols[known]
    const path = type.replace(/^embed:\/\//, '')
    const def = definitions.get(path)
    if (!def) return null
    const id = `qet-${path
      .replace(/^import\//, '')
      .replace(/\.elmt$/, '')
      .replace(/[^A-Za-z0-9_-]/g, '_')}`
    const uuid = /<uuid\s+uuid="([^"]*)"/.exec(def)?.[1] ?? ''
    const copy: SymbolCopy = { id, source: { library: `qet-project/${path}`, uuid }, xml: withTerminalIds(def, id) }
    s.symbols[id] = copy
    symbolByType.set(type, id)
    return copy
  }

  // One device for each label: two elements with the label -K1 are the coil and a contact of -K1.
  const deviceByLabel = new Map<string, Device>()
  const deviceFor = (label: string, comment: string, symbolName: string): Device => {
    const known = label ? deviceByLabel.get(label) : undefined
    if (known) {
      if (!known.description && comment) known.description = comment
      return known
    }
    const designation = label || nextDesignation(s.devices, designationLetter(symbolName))
    const device: Device = { id: ids.next(), designation, description: comment }
    s.devices.push(device)
    if (label) deviceByLabel.set(label, device)
    return device
  }

  // The ends of the conductors: by terminal number (0.90), or by element and terminal UUID (0.100).
  const placementByUuid = new Map<string, Placement>()

  for (const d of list(project.diagram)) {
    // A terminal number is unique in its diagram only: each diagram counts from 0 again.
    const endByNumber = new Map<string, { placementId: string; terminalId: string }>()
    const sheet: Sheet = {
      id: ids.next(),
      titleBlock: {
        title: str(d['@title']),
        project: str(d['@plant']) || title,
        drawnBy: str(d['@author']),
        date: str(d['@date']),
        revision: str(d['@indexrev']),
      },
      placements: [],
      wires: [],
    }
    for (const e of list(rec(d.elements).element)) {
      const type = str(e['@type'])
      const copy = symbolFor(type)
      if (!copy) {
        warnings.push(`An element of the sheet "${sheet.titleBlock.title}" has no definition in the project: ${type}.`)
        continue
      }
      const symbol = symbolOf(copy)
      const info = new Map(
        list(rec(e.elementInformations).elementInformation).map((i) => [str(i['@name']), text(i)] as const),
      )
      const device = deviceFor(
        info.get('label') ?? '',
        info.get('comment') ?? '',
        symbol.names.en ?? Object.values(symbol.names)[0] ?? '',
      )
      const turn = ((num(e['@orientation']) % 4) + 4) % 4
      const placement: Placement = {
        id: ids.next(),
        deviceId: device.id,
        symbolId: copy.id,
        x: num(e['@x']) + QET_ORIGIN.x,
        y: num(e['@y']) + QET_ORIGIN.y,
        rotation: (turn * 90) as Rotation,
      }
      sheet.placements.push(placement)
      placementByUuid.set(str(e['@uuid']), placement)
      for (const t of list(rec(e.terminals).terminal)) {
        // The instance gives the terminal of the definition by its dock point and its direction.
        const at = (st: (typeof symbol.terminals)[number]) => {
          const dock = qetTerminalDock(st)
          // QElectroTech writes 3 decimals, so the match allows the error of a decimal fraction.
          return Math.abs(dock.x - num(t['@x'])) < 0.01 && Math.abs(dock.y - num(t['@y'])) < 0.01
        }
        const match =
          symbol.terminals.find((st) => at(st) && ORIENTATIONS.indexOf(st.orientation) === num(t['@orientation'])) ??
          symbol.terminals.find(at)
        if (match) endByNumber.set(str(t['@id']), { placementId: placement.id, terminalId: match.id })
      }
    }
    for (const c of list(rec(d.conductors).conductor)) {
      const byUuid = (element: unknown, terminal: unknown) => {
        const p = placementByUuid.get(str(element))
        return p ? { placementId: p.id, terminalId: str(terminal) } : undefined
      }
      const from =
        c['@element1'] !== undefined ? byUuid(c['@element1'], c['@terminal1']) : endByNumber.get(str(c['@terminal1']))
      const to =
        c['@element2'] !== undefined ? byUuid(c['@element2'], c['@terminal2']) : endByNumber.get(str(c['@terminal2']))
      if (!from || !to) {
        warnings.push(
          `A conductor of the sheet "${sheet.titleBlock.title}" joins a terminal that the import did not find.`,
        )
        continue
      }
      const wireNumber = str(c['@num']).trim()
      const wire: Wire = { id: ids.next(), from, to, bends: [], ...(wireNumber ? { wireNumber } : {}) }
      sheet.wires.push(wire)
    }
    s.sheets.push(sheet)
  }
  return { schematic: s, title, warnings }
}
