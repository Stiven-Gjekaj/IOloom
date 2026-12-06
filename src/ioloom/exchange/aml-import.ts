// Reads an AutomationML file (`.aml`, CAEX 3.0) into a schematic. It reads the elements that have
// the roles of IOloomRoleClassLib, as `aml-export.ts` writes them. It ignores the other elements
// and gives a warning for each one. This file has no dependency on Node, Electron, or React.
import { XMLParser } from 'fast-xml-parser'

import type {
  Device,
  Placement,
  Rotation,
  Schematic,
  Sheet,
  Signal,
  SignalDirection,
  SignalType,
  SymbolCopy,
  Tank,
  Wire,
} from '../model/schematic'
import { emptySchematic } from '../model/schematic'
import { AML } from './aml-export'

export interface AmlImport {
  schematic: Schematic
  /** The title of the project. */
  title: string
  /** What the import could not read. */
  warnings: string[]
}

type X = Record<string, unknown>

const LISTS = new Set([
  'InstanceHierarchy',
  'InternalElement',
  'ExternalInterface',
  'InternalLink',
  'Attribute',
  'RoleRequirements',
  'SystemUnitClassLib',
  'SystemUnitClass',
])
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  parseAttributeValue: false,
  parseTagValue: false,
  removeNSPrefix: true,
  isArray: (name) => LISTS.has(name),
})

const rec = (v: unknown): X => (v && typeof v === 'object' && !Array.isArray(v) ? (v as X) : {})
const list = (v: unknown): X[] => (Array.isArray(v) ? v.map(rec) : v === undefined ? [] : [rec(v)])
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const text = (v: unknown): string => (typeof v === 'string' ? v : str(rec(v)['#text']))

/** The values of the attributes of an element, by their names. */
function attributes(e: X): Map<string, string> {
  return new Map(list(e.Attribute).map((a) => [str(a['@Name']), text(a.Value)] as const))
}

/** The role of an element: the path of its first role requirement. */
const roleOf = (e: X): string => str(list(e.RoleRequirements)[0]?.['@RefBaseRoleClassPath'])

const finite = (v: string | undefined, fallback = 0): number => {
  const n = Number(v)
  return v !== undefined && v.trim() !== '' && Number.isFinite(n) ? n : fallback
}

const SIGNAL_TYPES: SignalType[] = ['BOOL', 'INT', 'REAL']
const ROTATIONS: Rotation[] = [0, 90, 180, 270]

/** Reads the text of an `.aml` file. */
export function amlToSchematic(xml: string): AmlImport {
  const warnings: string[] = []
  const file = rec(rec(parser.parse(xml)).CAEXFile)
  if (Object.keys(file).length === 0) throw new Error('The file is not an AutomationML file: it has no <CAEXFile>.')
  const version = str(file['@SchemaVersion'])
  if (version && version !== '3.0') warnings.push(`The file has CAEX version ${version}. IOloom reads CAEX 3.0.`)

  // The elements by role, in the order of the file, and each interface by its ID.
  const byRole = new Map<string, X[]>()
  const owner = new Map<string, { element: X; name: string }>()
  const ignored = new Map<string, number>()
  const links: X[] = []
  // The roles of IOloom, and the role of the groups that hold them.
  const known = new Set<string>([
    ...Object.values(AML).filter((r) => r.startsWith('IOloomRoleClassLib/')),
    AML.structure,
  ])
  const walk = (e: X) => {
    const r = roleOf(e)
    if (known.has(r)) byRole.set(r, [...(byRole.get(r) ?? []), e])
    else ignored.set(r || 'no role', (ignored.get(r || 'no role') ?? 0) + 1)
    for (const i of list(e.ExternalInterface)) owner.set(str(i['@ID']), { element: e, name: str(i['@Name']) })
    links.push(...list(e.InternalLink))
    for (const c of list(e.InternalElement)) walk(c)
  }
  const hierarchies = list(file.InstanceHierarchy)
  for (const h of hierarchies) for (const e of list(h.InternalElement)) walk(e)
  for (const [r, n] of ignored) warnings.push(`${n} element${n === 1 ? '' : 's'} with the role "${r}" not read.`)
  const elements = (r: string) => byRole.get(r) ?? []
  const id = (e: X) => str(e['@ID'])

  // The partner of each interface: an interface can have many links, for example a field device.
  const partners = new Map<string, string[]>()
  for (const l of links) {
    const a = str(l['@RefPartnerSideA'])
    const b = str(l['@RefPartnerSideB'])
    partners.set(a, [...(partners.get(a) ?? []), b])
    partners.set(b, [...(partners.get(b) ?? []), a])
  }
  /** The element and the interface name at the other side of each link of an interface. */
  const across = (interfaceId: string) =>
    (partners.get(interfaceId) ?? []).flatMap((p) => {
      const o = owner.get(p)
      return o ? [{ ...o, id: id(o.element) }] : []
    })
  const interfaceOf = (e: X, name: string) => list(e.ExternalInterface).find((i) => str(i['@Name']) === name)
  const partnerOf = (e: X, name: string, role: string) => {
    const i = interfaceOf(e, name)
    return i ? across(str(i['@ID'])).find((o) => roleOf(o.element) === role) : undefined
  }

  const s: Schematic = emptySchematic()

  for (const lib of list(file.SystemUnitClassLib)) {
    if (str(lib['@Name']) !== AML.symbolLib) continue
    for (const c of list(lib.SystemUnitClass)) {
      const a = attributes(c)
      const symbolId = a.get('SymbolId') || str(c['@Name'])
      const copy: SymbolCopy = {
        id: symbolId,
        source: { library: a.get('Library') ?? '', uuid: a.get('UUID') ?? '' },
        xml: a.get('Elmt') ?? '',
      }
      s.symbols[symbolId] = copy
    }
  }

  const sheetById = new Map<string, Sheet>()
  for (const e of elements(AML.sheet)) {
    const a = attributes(e)
    const sheet: Sheet = {
      id: id(e),
      titleBlock: {
        title: a.get('Title') ?? str(e['@Name']),
        project: a.get('Project') ?? '',
        drawnBy: a.get('DrawnBy') ?? '',
        date: a.get('Date') ?? '',
        revision: a.get('Revision') ?? '',
      },
      placements: [],
      wires: [],
    }
    s.sheets.push(sheet)
    sheetById.set(sheet.id, sheet)
  }

  // The placements, with their index on the sheet, so that the order on each sheet comes back.
  const ordered = new Map<string, { index: number; placement: Placement }[]>()
  for (const e of elements(AML.device)) {
    const a = attributes(e)
    const device: Device = {
      id: id(e),
      designation: a.get('Designation') ?? str(e['@Name']),
      description: a.get('Description') ?? '',
    }
    s.devices.push(device)
    for (const pe of list(e.InternalElement).filter((c) => roleOf(c) === AML.placement)) {
      const pa = attributes(pe)
      const symbolId = pa.get('Symbol') ?? ''
      const sheet = sheetById.get(pa.get('Sheet') ?? '')
      if (!sheet || !s.symbols[symbolId]) {
        warnings.push(`A placement of ${device.designation || device.id} has no sheet or no symbol.`)
        continue
      }
      const rotation = finite(pa.get('Rotation')) as Rotation
      const placement: Placement = {
        id: id(pe),
        deviceId: device.id,
        symbolId,
        x: finite(pa.get('X')),
        y: finite(pa.get('Y')),
        rotation: ROTATIONS.includes(rotation) ? rotation : 0,
      }
      ordered.set(sheet.id, [...(ordered.get(sheet.id) ?? []), { index: finite(pa.get('Index')), placement }])
    }
  }
  for (const sheet of s.sheets) {
    sheet.placements = (ordered.get(sheet.id) ?? []).sort((x, y) => x.index - y.index).map((x) => x.placement)
  }

  for (const e of elements(AML.sheet)) {
    const sheet = sheetById.get(id(e))!
    for (const we of list(e.InternalElement).filter((c) => roleOf(c) === AML.wire)) {
      const end = (name: string) => {
        const o = partnerOf(we, name, AML.placement)
        const terminal = o?.name
        return o && terminal !== undefined ? { placementId: o.id, terminalId: terminal } : undefined
      }
      const from = end('End1')
      const to = end('End2')
      if (!from || !to) {
        warnings.push(`A wire of the sheet "${sheet.titleBlock.title}" has an end with no terminal.`)
        continue
      }
      const a = attributes(we)
      const bends = (a.get('Bends') ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((p) => {
          const [x, y] = p.split(',')
          return { x: finite(x), y: finite(y) }
        })
      const wire: Wire = { id: id(we), from, to, bends }
      const wireNumber = a.get('WireNumber')
      if (wireNumber !== undefined) wire.wireNumber = wireNumber
      sheet.wires.push(wire)
    }
  }

  for (const e of elements(AML.signal)) {
    const a = attributes(e)
    const dataType = (a.get('DataType') ?? '') as SignalType
    const direction = a.get('Direction') as SignalDirection
    const signal: Signal = {
      id: id(e),
      name: a.get('Name') ?? str(e['@Name']),
      dataType: SIGNAL_TYPES.includes(dataType) ? dataType : 'BOOL',
      direction: direction === 'Q' ? 'Q' : 'I',
      comment: a.get('Comment') ?? '',
    }
    const devices = across(str(interfaceOf(e, 'Value')?.['@ID'])).filter((o) => roleOf(o.element) === AML.device)
    // The channel comes before the field device, as in the signal file, so that a save gives the same text.
    const channel = devices.find((o) => o.name !== 'Field')
    const field = devices.find((o) => o.name === 'Field')
    if (channel) signal.channel = { deviceId: channel.id, terminal: channel.name }
    if (field) signal.fieldDevice = { deviceId: field.id }
    s.signals.push(signal)
  }

  for (const e of elements(AML.tank)) {
    const a = attributes(e)
    const device = (name: string) => partnerOf(e, name, AML.device)?.id
    // `Fill`, `Fill2`, `Fill3`, and so on: one interface for each fill device.
    const devicesOf = (name: string) => {
      const ids: string[] = []
      for (let n = 1; interfaceOf(e, n === 1 ? name : `${name}${n}`); n++) {
        const d = device(n === 1 ? name : `${name}${n}`)
        if (d) ids.push(d)
      }
      return ids
    }
    const switches: Tank['switches'] = []
    for (let n = 1; interfaceOf(e, `Switch${n}`); n++) {
      const deviceId = device(`Switch${n}`)
      const sa = attributes(interfaceOf(e, `Switch${n}`)!)
      const below = sa.get('Below')
      const contact = sa.get('Contact')
      if (deviceId)
        switches.push({
          deviceId,
          at: finite(sa.get('At')),
          ...(below === 'true' || below === 'false' ? { below: below === 'true' } : {}),
          ...(contact === 'NO' || contact === 'NC' ? { contact } : {}),
        })
    }
    const feedbacks: NonNullable<Tank['feedbacks']> = []
    for (let n = 1; interfaceOf(e, `Feedback${n}`); n++) {
      const deviceId = device(`Feedback${n}`)
      const of = device(`Feedback${n}Of`)
      if (deviceId && of) feedbacks.push({ deviceId, of })
    }
    const flowSwitchIds: string[] = []
    for (let n = 1; interfaceOf(e, `FlowSwitch${n}`); n++) {
      const d = device(`FlowSwitch${n}`)
      if (d) flowSwitchIds.push(d)
    }
    // The demand profile: a nested attribute with the repeat time and one attribute for each step.
    const demandAttribute = list(e.Attribute).find((x) => str(x['@Name']) === 'Demand')
    const demand: Tank['demand'] = demandAttribute
      ? {
          steps: list(demandAttribute.Attribute)
            .filter((x) => /^Step\d+$/.test(str(x['@Name'])))
            .map((x) => {
              const sa = attributes(x)
              return { from: finite(sa.get('From')), flow: finite(sa.get('Flow')) }
            }),
          repeat: finite(attributes(demandAttribute).get('Repeat')),
        }
      : undefined
    const transmitter = interfaceOf(e, 'Transmitter')
    const transmitterDevice = device('Transmitter')
    const min = transmitter ? attributes(transmitter).get('Min') : undefined
    // The keys are in the order of the tank file, so that a save gives the same text.
    const tank: Tank = {
      id: id(e),
      name: a.get('Name') ?? str(e['@Name']),
      capacity: finite(a.get('Capacity'), 1),
      initial: finite(a.get('Initial')),
      fillRate: finite(a.get('FillRate')),
      drainRate: finite(a.get('DrainRate')),
      fillDeviceIds: devicesOf('Fill'),
      drainDeviceIds: devicesOf('Drain'),
      ...(demand ? { demand } : {}),
      switches,
      ...(feedbacks.length > 0 ? { feedbacks } : {}),
      ...(flowSwitchIds.length > 0 ? { flowSwitchIds } : {}),
      ...(transmitter && transmitterDevice
        ? {
            transmitter: {
              deviceId: transmitterDevice,
              ...(min !== undefined ? { min: finite(min) } : {}),
              max: finite(attributes(transmitter).get('Max'), 1),
            },
          }
        : {}),
    }
    s.tanks.push(tank)
  }

  const project = elements(AML.project)[0]
  const title = project ? str(project['@Name']) : str(hierarchies[0]?.['@Name'])
  return { schematic: s, title, warnings }
}
