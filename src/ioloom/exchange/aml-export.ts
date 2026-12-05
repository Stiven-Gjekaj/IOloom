// A project as an AutomationML file (`.aml`, IEC 62714): one CAEX 3.0 document with the devices of
// the schematic, the sheets, the placements and the wires, the signals and their links to the PLC,
// and the tanks of the plant model. This file has no dependency on Node, Electron, or React.
//
// The parts of the file:
// - One InstanceHierarchy holds one InternalElement for the project. Its children are the groups
//   Devices, Sheets, Signals, and Plant.
// - A device has the role IOloomRoleClassLib/Device. Each placement of the device is a child
//   element. A placement refers to its symbol, a SystemUnitClass of IOloomSymbolLib, which holds
//   the `.elmt` text of the symbol.
// - A signal has an ExternalInterface of the class SignalInterface of the AutomationML interface
//   library. An InternalLink joins it to the channel of the PLC card and to the field device.
// - A wire is an element with two ends. An InternalLink joins each end to a terminal of a placement.
// - A tank has an interface for each fill device, each drain device, each level switch, each
//   feedback, each flow switch, and its transmitter. An InternalLink joins each one to the device.
//   A feedback has two interfaces: `Feedback<n>` to its input device, and `Feedback<n>Of` to the
//   device that it reports. The demand profile is a nested attribute of the tank.
// All InternalLinks are in the project element, because it holds both sides of each link.
import type { Schematic, Signal } from '../model/schematic'
import { xmlEscape } from './qet-project'

/** The namespace of CAEX 3.0. */
export const CAEX_NAMESPACE = 'http://www.dke.de/CAEX'

/** The version of AutomationML that the file follows. */
export const AML_VERSION = 'AutomationML 2.10'

/** The paths of the classes that the file uses. */
export const AML = {
  signalInterface: 'AutomationMLInterfaceClassLib/AutomationMLBaseInterface/Communication/SignalInterface',
  baseInterface: 'AutomationMLInterfaceClassLib/AutomationMLBaseInterface',
  terminal: 'IOloomInterfaceClassLib/Terminal',
  plantConnection: 'IOloomInterfaceClassLib/PlantConnection',
  baseRole: 'AutomationMLBaseRoleClassLib/AutomationMLBaseRole',
  structure: 'AutomationMLBaseRoleClassLib/AutomationMLBaseRole/Structure',
  resource: 'AutomationMLBaseRoleClassLib/AutomationMLBaseRole/Resource',
  project: 'IOloomRoleClassLib/Project',
  device: 'IOloomRoleClassLib/Device',
  placement: 'IOloomRoleClassLib/Placement',
  sheet: 'IOloomRoleClassLib/Sheet',
  wire: 'IOloomRoleClassLib/Wire',
  signal: 'IOloomRoleClassLib/Signal',
  tank: 'IOloomRoleClassLib/Tank',
  symbolLib: 'IOloomSymbolLib',
} as const

/** The IDs of the interfaces. A link names its two sides by these IDs. */
export const amlId = {
  channel: (deviceId: string, terminal: string) => `${deviceId}:channel:${terminal}`,
  field: (deviceId: string) => `${deviceId}:field`,
  plant: (deviceId: string) => `${deviceId}:plant`,
  terminal: (placementId: string, terminalId: string) => `${placementId}:terminal:${terminalId}`,
  value: (signalId: string) => `${signalId}:value`,
  wireEnd: (wireId: string, end: 1 | 2) => `${wireId}:end${end}`,
  // The first fill or drain device keeps the ID of a tank with one device.
  fill: (tankId: string, n = 1) => (n === 1 ? `${tankId}:fill` : `${tankId}:fill${n}`),
  drain: (tankId: string, n = 1) => (n === 1 ? `${tankId}:drain` : `${tankId}:drain${n}`),
  transmitter: (tankId: string) => `${tankId}:transmitter`,
  feedback: (tankId: string, index: number) => `${tankId}:feedback:${index}`,
  feedbackOf: (tankId: string, index: number) => `${tankId}:feedback:${index}:of`,
  flowSwitch: (tankId: string, index: number) => `${tankId}:flow-switch:${index}`,
  switch: (tankId: string, index: number) => `${tankId}:switch:${index}`,
}

/** A name of a SystemUnitClass that a path can hold: a CAEX path uses the slash as separator. */
export const amlSymbolName = (symbolId: string): string => symbolId.replace(/[^A-Za-z0-9_.-]/g, '_')

interface Node {
  name: string
  attrs?: Record<string, string | number | undefined>
  text?: string
  children?: Node[]
}

const node = (name: string, attrs: Node['attrs'] = {}, children: Node[] = []): Node => ({ name, attrs, children })

function render(n: Node, depth: number): string {
  const pad = '  '.repeat(depth)
  const a = Object.entries(n.attrs ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${xmlEscape(String(v))}"`)
    .join('')
  if (n.text !== undefined) return `${pad}<${n.name}${a}>${xmlEscape(n.text)}</${n.name}>`
  if (!n.children || n.children.length === 0) return `${pad}<${n.name}${a}/>`
  return [`${pad}<${n.name}${a}>`, ...n.children.map((c) => render(c, depth + 1)), `${pad}</${n.name}>`].join('\n')
}

/** An attribute with a value. A unit and an XML data type are optional. */
function attribute(name: string, value: string | number, dataType = 'xs:string', unit?: string): Node {
  return node('Attribute', { Name: name, AttributeDataType: dataType, Unit: unit }, [
    { name: 'Value', text: String(value) },
  ])
}
const number = (name: string, value: number, unit?: string) => attribute(name, value, 'xs:double', unit)

const iface = (name: string, id: string, refBaseClassPath: string, attrs: Node[] = []): Node =>
  node('ExternalInterface', { Name: name, ID: id, RefBaseClassPath: refBaseClassPath }, attrs)

const role = (path: string): Node => node('RoleRequirements', { RefBaseRoleClassPath: path })

/** An InternalElement. The children are in the order that CAEX 3.0 needs. */
function element(
  name: string,
  id: string,
  rolePath: string,
  parts: { attributes?: Node[]; interfaces?: Node[]; elements?: Node[]; links?: Node[]; systemUnit?: string } = {},
): Node {
  return node('InternalElement', { Name: name, ID: id, RefBaseSystemUnitPath: parts.systemUnit }, [
    ...(parts.attributes ?? []),
    ...(parts.interfaces ?? []),
    ...(parts.elements ?? []),
    ...(parts.links ?? []),
    role(rolePath),
  ])
}

/** The parts of the AutomationML libraries that the file uses, and the classes of IOloom. */
function libraries(): Node[] {
  const interfaceClass = (name: string, base: string | undefined, children: Node[] = []) =>
    node('InterfaceClass', { Name: name, RefBaseClassPath: base }, children)
  const roleClass = (name: string, base: string | undefined, children: Node[] = []) =>
    node('RoleClass', { Name: name, RefBaseClassPath: base }, children)
  const version = (v: string): Node => ({ name: 'Version', text: v })
  return [
    node('InterfaceClassLib', { Name: 'AutomationMLInterfaceClassLib' }, [
      { name: 'Description', text: 'The part of the standard AutomationML interface class library that IOloom uses.' },
      version('2.10.0'),
      interfaceClass('AutomationMLBaseInterface', undefined, [
        interfaceClass('Communication', AML.baseInterface, [
          interfaceClass('SignalInterface', `${AML.baseInterface}/Communication`),
        ]),
      ]),
    ]),
    node('InterfaceClassLib', { Name: 'IOloomInterfaceClassLib' }, [
      version('1.0.0'),
      interfaceClass('Terminal', AML.baseInterface),
      interfaceClass('PlantConnection', AML.baseInterface),
    ]),
    node('RoleClassLib', { Name: 'AutomationMLBaseRoleClassLib' }, [
      { name: 'Description', text: 'The part of the standard AutomationML base role class library that IOloom uses.' },
      version('2.10.0'),
      roleClass('AutomationMLBaseRole', undefined, [
        roleClass('Structure', AML.baseRole),
        roleClass('Resource', AML.baseRole),
      ]),
    ]),
    node('RoleClassLib', { Name: 'IOloomRoleClassLib' }, [
      version('1.0.0'),
      roleClass('Project', AML.structure),
      roleClass('Device', AML.resource),
      roleClass('Placement', AML.baseRole),
      roleClass('Sheet', AML.structure),
      roleClass('Wire', AML.baseRole),
      roleClass('Signal', AML.baseRole),
      roleClass('Tank', AML.resource),
    ]),
  ]
}

export interface AmlOptions {
  /** The title of the project. */
  title: string
  /** The time of the write. A test gives a fixed time. */
  now?: Date
  /** The PLC address of a signal, for example %IX0.0. With none, the file has no address. */
  addressOf?: (signal: Signal) => string | undefined
}

/** Writes the project as the text of an `.aml` file. */
export function schematicToAml(s: Schematic, options: AmlOptions): string {
  const links: Node[] = []
  const link = (name: string, a: string, b: string) =>
    links.push(node('InternalLink', { Name: name, RefPartnerSideA: a, RefPartnerSideB: b }))

  // The interfaces of each device and each placement that a link uses.
  const channelsOf = new Map<string, Set<string>>()
  const fieldDevices = new Set<string>()
  const plantDevices = new Set<string>()
  const terminalsOf = new Map<string, Set<string>>()
  const addTo = <K, V>(m: Map<K, Set<V>>, k: K, v: V) => m.set(k, (m.get(k) ?? new Set<V>()).add(v))

  for (const g of s.signals) {
    if (g.channel) {
      addTo(channelsOf, g.channel.deviceId, g.channel.terminal)
      link(`Channel ${g.name}`, amlId.value(g.id), amlId.channel(g.channel.deviceId, g.channel.terminal))
    }
    if (g.fieldDevice) {
      fieldDevices.add(g.fieldDevice.deviceId)
      link(`Field ${g.name}`, amlId.value(g.id), amlId.field(g.fieldDevice.deviceId))
    }
  }
  for (const t of s.tanks) {
    t.fillDeviceIds.forEach((d, i) => {
      plantDevices.add(d)
      link(i === 0 ? `Fill ${t.name}` : `Fill ${i + 1} ${t.name}`, amlId.fill(t.id, i + 1), amlId.plant(d))
    })
    t.drainDeviceIds.forEach((d, i) => {
      plantDevices.add(d)
      link(i === 0 ? `Drain ${t.name}` : `Drain ${i + 1} ${t.name}`, amlId.drain(t.id, i + 1), amlId.plant(d))
    })
    t.switches.forEach((w, i) => {
      plantDevices.add(w.deviceId)
      link(`Switch ${i + 1} ${t.name}`, amlId.switch(t.id, i + 1), amlId.plant(w.deviceId))
    })
    t.feedbacks?.forEach((f, i) => {
      plantDevices.add(f.deviceId)
      plantDevices.add(f.of)
      link(`Feedback ${i + 1} ${t.name}`, amlId.feedback(t.id, i + 1), amlId.plant(f.deviceId))
      link(`Feedback ${i + 1} of ${t.name}`, amlId.feedbackOf(t.id, i + 1), amlId.plant(f.of))
    })
    t.flowSwitchIds?.forEach((d, i) => {
      plantDevices.add(d)
      link(`Flow switch ${i + 1} ${t.name}`, amlId.flowSwitch(t.id, i + 1), amlId.plant(d))
    })
    if (t.transmitter) {
      plantDevices.add(t.transmitter.deviceId)
      link(`Transmitter ${t.name}`, amlId.transmitter(t.id), amlId.plant(t.transmitter.deviceId))
    }
  }
  const sheetElements = s.sheets.map((sh) => {
    const wires = sh.wires.map((w) => {
      addTo(terminalsOf, w.from.placementId, w.from.terminalId)
      addTo(terminalsOf, w.to.placementId, w.to.terminalId)
      link(`Wire ${w.id} end 1`, amlId.wireEnd(w.id, 1), amlId.terminal(w.from.placementId, w.from.terminalId))
      link(`Wire ${w.id} end 2`, amlId.wireEnd(w.id, 2), amlId.terminal(w.to.placementId, w.to.terminalId))
      return element(w.wireNumber ? `Wire ${w.wireNumber}` : 'Wire', w.id, AML.wire, {
        attributes: [
          ...(w.wireNumber !== undefined ? [attribute('WireNumber', w.wireNumber)] : []),
          attribute('Bends', w.bends.map((b) => `${b.x},${b.y}`).join(' ')),
        ],
        interfaces: [
          iface('End1', amlId.wireEnd(w.id, 1), AML.terminal),
          iface('End2', amlId.wireEnd(w.id, 2), AML.terminal),
        ],
      })
    })
    const tb = sh.titleBlock
    return element(tb.title || 'Sheet', sh.id, AML.sheet, {
      attributes: [
        attribute('Title', tb.title),
        attribute('Project', tb.project),
        attribute('DrawnBy', tb.drawnBy),
        attribute('Date', tb.date),
        attribute('Revision', tb.revision),
      ],
      elements: wires,
    })
  })

  // A symbol has a unique name in the library, also when two IDs give the same safe name.
  const symbolNames = new Map<string, string>()
  const usedNames = new Set<string>()
  for (const id of Object.keys(s.symbols)) {
    let name = amlSymbolName(id)
    for (let n = 2; usedNames.has(name); n++) name = `${amlSymbolName(id)}_${n}`
    usedNames.add(name)
    symbolNames.set(id, name)
  }

  const deviceElements = s.devices.map((d) => {
    const placements = s.sheets.flatMap((sh) =>
      sh.placements
        .map((p, index) => ({ p, index, sheetId: sh.id }))
        .filter(({ p }) => p.deviceId === d.id)
        .map(({ p, index, sheetId }) =>
          element(`Placement ${index + 1}`, p.id, AML.placement, {
            systemUnit: symbolNames.has(p.symbolId) ? `${AML.symbolLib}/${symbolNames.get(p.symbolId)}` : undefined,
            attributes: [
              attribute('Symbol', p.symbolId),
              attribute('Sheet', sheetId),
              attribute('Index', index, 'xs:int'),
              number('X', p.x),
              number('Y', p.y),
              attribute('Rotation', p.rotation, 'xs:int', 'deg'),
            ],
            interfaces: [...(terminalsOf.get(p.id) ?? [])].map((t) => iface(t, amlId.terminal(p.id, t), AML.terminal)),
          }),
        ),
    )
    const interfaces = [
      ...[...(channelsOf.get(d.id) ?? [])].map((t) => iface(t, amlId.channel(d.id, t), AML.signalInterface)),
      ...(fieldDevices.has(d.id) ? [iface('Field', amlId.field(d.id), AML.signalInterface)] : []),
      ...(plantDevices.has(d.id) ? [iface('Plant', amlId.plant(d.id), AML.plantConnection)] : []),
    ]
    return element(d.designation || d.id, d.id, AML.device, {
      attributes: [attribute('Designation', d.designation), attribute('Description', d.description)],
      interfaces,
      elements: placements,
    })
  })

  const signalElements = s.signals.map((g) => {
    const address = options.addressOf?.(g)
    return element(g.name, g.id, AML.signal, {
      attributes: [
        attribute('Name', g.name),
        attribute('DataType', g.dataType),
        attribute('Direction', g.direction),
        attribute('Comment', g.comment),
        ...(address ? [attribute('Address', address)] : []),
      ],
      interfaces: [iface('Value', amlId.value(g.id), AML.signalInterface)],
    })
  })

  const tankElements = s.tanks.map((t) =>
    element(t.name, t.id, AML.tank, {
      attributes: [
        attribute('Name', t.name),
        number('Capacity', t.capacity, 'l'),
        number('Initial', t.initial, 'l'),
        number('FillRate', t.fillRate, 'l/s'),
        number('DrainRate', t.drainRate, 'l/s'),
        ...(t.demand
          ? [
              node('Attribute', { Name: 'Demand' }, [
                number('Repeat', t.demand.repeat, 's'),
                ...t.demand.steps.map((d, i) =>
                  node('Attribute', { Name: `Step${i + 1}` }, [
                    number('From', d.from, 's'),
                    number('Flow', d.flow, 'l/s'),
                  ]),
                ),
              ]),
            ]
          : []),
      ],
      interfaces: [
        ...t.fillDeviceIds.map((_, i) =>
          iface(i === 0 ? 'Fill' : `Fill${i + 1}`, amlId.fill(t.id, i + 1), AML.plantConnection),
        ),
        ...t.drainDeviceIds.map((_, i) =>
          iface(i === 0 ? 'Drain' : `Drain${i + 1}`, amlId.drain(t.id, i + 1), AML.plantConnection),
        ),
        ...t.switches.map((w, i) =>
          iface(`Switch${i + 1}`, amlId.switch(t.id, i + 1), AML.plantConnection, [
            number('At', w.at, '%'),
            ...(w.below !== undefined ? [attribute('Below', String(w.below), 'xs:boolean')] : []),
            ...(w.contact !== undefined ? [attribute('Contact', w.contact)] : []),
          ]),
        ),
        ...(t.feedbacks ?? []).flatMap((_, i) => [
          iface(`Feedback${i + 1}`, amlId.feedback(t.id, i + 1), AML.plantConnection),
          iface(`Feedback${i + 1}Of`, amlId.feedbackOf(t.id, i + 1), AML.plantConnection),
        ]),
        ...(t.flowSwitchIds ?? []).map((_, i) =>
          iface(`FlowSwitch${i + 1}`, amlId.flowSwitch(t.id, i + 1), AML.plantConnection),
        ),
        ...(t.transmitter
          ? [
              iface('Transmitter', amlId.transmitter(t.id), AML.plantConnection, [
                ...(t.transmitter.min !== undefined ? [number('Min', t.transmitter.min)] : []),
                number('Max', t.transmitter.max),
              ]),
            ]
          : []),
      ],
    }),
  )

  const project = element(options.title || 'Project', 'ioloom-project', AML.project, {
    elements: [
      element('Devices', 'ioloom-devices', AML.structure, { elements: deviceElements }),
      element('Sheets', 'ioloom-sheets', AML.structure, { elements: sheetElements }),
      element('Signals', 'ioloom-signals', AML.structure, { elements: signalElements }),
      element('Plant', 'ioloom-plant', AML.structure, { elements: tankElements }),
    ],
    links,
  })

  const symbols = node('SystemUnitClassLib', { Name: AML.symbolLib }, [
    { name: 'Version', text: '1.0.0' },
    ...Object.values(s.symbols).map((c) =>
      node('SystemUnitClass', { Name: symbolNames.get(c.id) }, [
        attribute('SymbolId', c.id),
        attribute('Library', c.source.library),
        attribute('UUID', c.source.uuid),
        attribute('Elmt', c.xml),
      ]),
    ),
  ])

  const fileName = `${(options.title || 'project').replace(/[^A-Za-z0-9_.-]/g, '_')}.aml`
  const root = node(
    'CAEXFile',
    {
      xmlns: CAEX_NAMESPACE,
      SchemaVersion: '3.0',
      FileName: fileName,
    },
    [
      { name: 'SuperiorStandardVersion', text: AML_VERSION },
      node('SourceDocumentInformation', {
        OriginName: 'IOloom',
        OriginID: 'ioloom',
        OriginVendor: 'IOloom',
        OriginVendorURL: 'https://github.com/Stiven-Gjekaj/IOloom',
        OriginVersion: '1',
        LastWritingDateTime: (options.now ?? new Date()).toISOString(),
        OriginProjectTitle: options.title,
      }),
      node('InstanceHierarchy', { Name: options.title || 'Project' }, [{ name: 'Version', text: '1' }, project]),
      ...libraries(),
      symbols,
    ],
  )
  return `<?xml version="1.0" encoding="UTF-8"?>\n${render(root, 0)}\n`
}
