/**
 * Builds the course example "Tank Fill" in resources/examples/tank_fill: the program, the
 * schematic with its signals and wires, and the tank of the plant model.
 *
 * Run it again after a change of the schematic model:
 *
 *     npx tsx scripts/build-tank-fill-example.ts
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { IO_CARDS } from '../src/ioloom/library/io-cards'
import { addSheet, addWire, ids, placeSymbol, setDescription, setDesignation } from '../src/ioloom/model/ops'
import { type Schematic, type SymbolCopy, type Tank, toFiles } from '../src/ioloom/model/schematic'
import { addSignal, linkChannel, linkFieldDevice } from '../src/ioloom/model/signals'
import { cardSymbol } from '../src/ioloom/schematic/create'
import { symbolOf, terminalsOf } from '../src/ioloom/schematic/geometry'

const ROOT = join(__dirname, '..', 'resources', 'examples', 'tank_fill')

// Fixed IDs, so that a new build gives the same files.
let n = 0
ids.next = () => `tank-fill-${String(++n).padStart(3, '0')}`

const style = 'line-style:normal;line-weight:normal;filling:none;color:black'

/** A field device with the terminal 1 on top and the terminal 2 at the bottom. */
function element(key: string, name: string, body: string): SymbolCopy {
  const uuid = `{${key}}`
  return {
    id: `course-${key}`,
    source: { library: `ioloom/course/${key}.elmt`, uuid },
    xml:
      `<definition version="0.100.0" type="element" link_type="simple" width="40" height="60" hotspot_x="20" hotspot_y="30">` +
      `<uuid uuid="${uuid}"/><names><name lang="en">${name}</name></names><description>` +
      `<line x1="0" y1="-30" x2="0" y2="-12" style="${style}"/><line x1="0" y1="12" x2="0" y2="30" style="${style}"/>` +
      body +
      `<terminal x="0" y="-30" orientation="n" name="1" uuid="{${key}-1}" type="Generic"/>` +
      `<terminal x="0" y="30" orientation="s" name="2" uuid="{${key}-2}" type="Generic"/>` +
      '</description></definition>',
  }
}

const pushButton = element(
  'push-button',
  'Push button',
  `<line x1="0" y1="-12" x2="-8" y2="10" style="${style}"/><line x1="0" y1="12" x2="0" y2="10" style="${style}"/>` +
    `<line x1="-4" y1="-1" x2="-14" y2="-1" style="${style}"/><line x1="-14" y1="-6" x2="-14" y2="4" style="${style}"/>`,
)
const levelSwitch = element(
  'level-switch',
  'Level switch',
  `<line x1="0" y1="-12" x2="-8" y2="10" style="${style}"/><line x1="0" y1="12" x2="0" y2="10" style="${style}"/>` +
    `<line x1="-4" y1="-1" x2="-14" y2="-1" style="${style}"/><circle x="-20" y="-5" diameter="10" style="${style}"/>`,
)
const valve = element(
  'solenoid-valve',
  'Solenoid valve',
  `<rect x="-10" y="-12" width="20" height="24" style="${style}"/><line x1="-10" y1="12" x2="10" y2="-12" style="${style}"/>`,
)
const transmitter = element(
  'level-transmitter',
  'Level transmitter',
  `<circle x="-12" y="-12" diameter="24" style="${style}"/><text x="-6" y="4" size="9" text="LT"/>`,
)

const card = (key: string) => cardSymbol(IO_CARDS.find((c) => c.key === key)!)

const program = `(* Tank Fill: Start runs the fill. The fill valve -Y1 opens below the high level switch -B2,
   and closes at it. Stop ends the fill. The drain button -S3 opens the drain valve -Y2.
   Exercise: break the wire of -B2 on the Plant page, and watch the tank overflow. *)

PROGRAM main
  VAR_EXTERNAL
    Start : BOOL;
    Stop : BOOL;
    Drain : BOOL;
    LowLevel : BOOL;
    HighLevel : BOOL;
    FillValve : BOOL;
    DrainValve : BOOL;
    Level : INT;
  END_VAR
  VAR
    Run : BOOL;
  END_VAR

Run := (Start OR Run) AND NOT Stop;
FillValve := Run AND NOT HighLevel;
DrainValve := Drain;

END_PROGRAM
`

type Io = {
  name: string
  comment: string
  symbol: SymbolCopy
  what: string
  channel?: string
  location: string
  /** A designation other than the automatic one. */
  designation?: string
}
const inputs: Io[] = [
  {
    name: 'Start',
    comment: 'Start the fill',
    symbol: pushButton,
    what: 'Push button',
    channel: 'DI0',
    location: '%IX0.0',
  },
  {
    name: 'Stop',
    comment: 'Stop the fill',
    symbol: pushButton,
    what: 'Push button',
    channel: 'DI1',
    location: '%IX0.1',
  },
  {
    name: 'Drain',
    comment: 'Open the drain',
    symbol: pushButton,
    what: 'Push button',
    channel: 'DI2',
    location: '%IX0.2',
  },
  {
    name: 'LowLevel',
    comment: 'Level at 20 %',
    symbol: levelSwitch,
    what: 'Level switch',
    channel: 'DI3',
    location: '%IX0.3',
    designation: '-B1',
  },
  {
    name: 'HighLevel',
    comment: 'Level at 80 %',
    symbol: levelSwitch,
    what: 'Level switch',
    channel: 'DI4',
    location: '%IX0.4',
    designation: '-B2',
  },
]
const outputs: Io[] = [
  {
    name: 'FillValve',
    comment: 'Fill valve',
    symbol: valve,
    what: 'Solenoid valve',
    channel: 'DQ0',
    location: '%QX0.0',
  },
  {
    name: 'DrainValve',
    comment: 'Drain valve',
    symbol: valve,
    what: 'Solenoid valve',
    channel: 'DQ1',
    location: '%QX0.1',
  },
]

function build(): Schematic {
  const first = addSheet({ devices: [], sheets: [], symbols: {}, signals: [], tanks: [] }, { title: 'Tank fill' })
  let s = first.schematic
  const sheet = first.sheetId
  const deviceOf = (placementId: string) => s.sheets[0].placements.find((p) => p.id === placementId)!.deviceId
  const terminal = (placementId: string, name: string): string => {
    const p = s.sheets[0].placements.find((x) => x.id === placementId)!
    return terminalsOf(p, symbolOf(s.symbols[p.symbolId])).find((t) => t.name === name)!.id
  }

  // The input card on the left, the field devices of the inputs in a row to the right of it.
  const di = placeSymbol(s, sheet, card('digital-input-8'), { x: 120, y: 140 }, 'Digital input card')
  s = di.schematic
  const dq = placeSymbol(s, sheet, card('digital-output-8'), { x: 120, y: 470 }, 'Digital output card')
  s = dq.schematic
  const devices: Record<string, string> = {}
  const row = (list: Io[], cardPlacement: string, y: number) =>
    list.forEach((io, i) => {
      const placed = placeSymbol(s, sheet, io.symbol, { x: 360 + i * 90, y }, io.what)
      s = placed.schematic
      if (io.designation) s = setDesignation(s, placed.placementId, io.designation)
      devices[io.name] = deviceOf(placed.placementId)
      s = setDescription(s, devices[io.name], io.comment)
      s = addWire(
        s,
        sheet,
        { placementId: placed.placementId, terminalId: terminal(placed.placementId, '1') },
        {
          placementId: cardPlacement,
          terminalId: terminal(cardPlacement, io.channel!),
        },
      )!.schematic
    })
  row(inputs, di.placementId, 200)
  row(outputs, dq.placementId, 530)
  const lt = placeSymbol(s, sheet, transmitter, { x: 900, y: 200 }, 'Level transmitter')
  s = setDesignation(lt.schematic, lt.placementId, '-B3')
  devices.Level = deviceOf(lt.placementId)
  s = setDescription(s, devices.Level, 'Level of the tank')

  for (const io of [...inputs, ...outputs]) {
    const added = addSignal(s, {
      name: io.name,
      dataType: 'BOOL',
      direction: outputs.includes(io) ? 'Q' : 'I',
      comment: io.comment,
    })
    const cardDevice = deviceOf(outputs.includes(io) ? dq.placementId : di.placementId)
    s = linkChannel(added.schematic, added.signalId, { deviceId: cardDevice, terminal: io.channel! })
    s = linkFieldDevice(s, added.signalId, devices[io.name])
  }
  const level = addSignal(s, { name: 'Level', dataType: 'INT', direction: 'I', comment: 'Level, 0 to 27648' })
  s = linkFieldDevice(level.schematic, level.signalId, devices.Level)

  const tank: Tank = {
    id: 'tank-fill-tank',
    name: 'Tank',
    capacity: 1000,
    initial: 100,
    fillRate: 100,
    drainRate: 60,
    fillDeviceId: devices.FillValve,
    drainDeviceId: devices.DrainValve,
    switches: [
      { deviceId: devices.LowLevel, at: 20 },
      { deviceId: devices.HighLevel, at: 80 },
    ],
    transmitter: { deviceId: devices.Level, max: 27648 },
  }
  return { ...s, tanks: [tank] }
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`
const global = (io: { name: string; location: string; comment: string }, type = 'BOOL') => ({
  name: io.name,
  class: 'global',
  type: { definition: 'base-type', value: type },
  location: io.location,
  documentation: io.comment,
})

rmSync(ROOT, { recursive: true, force: true })
mkdirSync(join(ROOT, 'pous', 'programs'), { recursive: true })
mkdirSync(join(ROOT, 'devices'), { recursive: true })
writeFileSync(
  join(ROOT, 'project.json'),
  json({
    meta: { name: 'Tank Fill', type: 'plc-project' },
    data: {
      dataTypes: [],
      pous: [],
      configuration: {
        resource: {
          tasks: [{ name: 'task0', triggering: 'Cyclic', interval: 'T#20ms', priority: 1 }],
          instances: [{ name: 'instance0', program: 'main', task: 'task0' }],
          globalVariables: [
            ...[...inputs, ...outputs].map((io) => global(io)),
            global({ name: 'Level', location: '%IW0', comment: 'Level, 0 to 27648' }, 'INT'),
          ],
        },
      },
      libraries: [],
      debugVariables: { global: [], pous: {} },
    },
  }),
)
writeFileSync(join(ROOT, 'pous', 'programs', 'main.st'), program)
writeFileSync(
  join(ROOT, 'devices', 'configuration.json'),
  json({ deviceBoard: 'OpenPLC Simulator', communicationPort: '', runtimeIpAddress: '', selectedPlatformOptions: {} }),
)
writeFileSync(join(ROOT, 'devices', 'pin-mapping.json'), '{}\n')
for (const [path, text] of Object.entries(toFiles(build()))) {
  const file = join(ROOT, 'ioloom', ...path.split('/'))
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
}
console.log(`Wrote ${ROOT}`)
