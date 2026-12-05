/**
 * The plant model of the pump station of the final project (P14 in docs/roadmap.md).
 *
 * The tank TK-101 has two pumps, P-101A and P-101B, a demand that no PLC output drives, a low level
 * switch LSL that is TRUE below 20 %, a high level switch at 80 %, a transmitter LT-101 with a live
 * zero (4 mA as 5530, 20 mA as 27648), the feedback of P-101A, and the flow switch FS-101.
 *
 * The program latches Run with Start. While Run is TRUE, both pumps start below LSL and stop at
 * the high level switch. Starts counts the starts of Run, and it is RETAIN. A power cycle of the
 * simulator then sets Run back to FALSE, and Starts keeps its value.
 *
 * The build needs the Arduino AVR core and arduino-cli, as in schematic-live.spec.ts.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Page, test } from '@playwright/test'

import { addSheet, placeSymbol } from '../src/ioloom/model/ops'
import { newTank } from '../src/ioloom/model/plant'
import { emptySchematic, type Schematic, type SymbolCopy, type Tank, toFiles } from '../src/ioloom/model/schematic'
import { addSignal, linkFieldDevice } from '../src/ioloom/model/signals'
import { SOURCE_USER_DATA } from './helpers/arduino-build-project'
import { launch, quitApp } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const AVR_CORE = join(SOURCE_USER_DATA, 'arduino', 'data', 'packages', 'arduino', 'hardware', 'avr')
const NAME = 'pump_station'
const PROGRAM = `PROGRAM main
  VAR_EXTERNAL
    Start : BOOL;
    LowLevel : BOOL;
    HighLevel : BOOL;
    FeedbackA : BOOL;
    FlowOk : BOOL;
    Level : INT;
    PumpA : BOOL;
    PumpB : BOOL;
    Run : BOOL;
    Starts : INT;
  END_VAR
  VAR
    LastRun : BOOL;
  END_VAR

Run := Start OR Run;
PumpA := Run AND (LowLevel OR (PumpA AND NOT HighLevel));
PumpB := PumpA;
IF Run AND NOT LastRun THEN
  Starts := Starts + 1;
END_IF;
LastRun := Run;

END_PROGRAM
`

test.skip(!existsSync(AVR_CORE), `no Arduino AVR core in ${AVR_CORE}`)

// A symbol with two terminals.
const element = (id: string): SymbolCopy => ({
  id,
  source: { library: `user/course/${id}.elmt`, uuid: `{${id}}` },
  xml:
    `<definition version="0.100.0" type="element" link_type="simple" width="20" height="60" hotspot_x="10" hotspot_y="30">` +
    `<uuid uuid="{${id}}"/><names><name lang="en">${id}</name></names>` +
    '<description><rect x="-8" y="-12" width="16" height="24" style="line-style:normal;line-weight:normal;filling:none;color:black"/>' +
    `<terminal x="0" y="-30" orientation="n" name="1" uuid="{${id}-1}" type="Generic"/>` +
    `<terminal x="0" y="30" orientation="s" name="2" uuid="{${id}-2}" type="Generic"/>` +
    '</description></definition>',
})

type DataType = 'BOOL' | 'INT'

const global = (name: string, type: DataType, location: string, retain = false) => ({
  name,
  class: 'global',
  type: { definition: 'base-type', value: type },
  location,
  documentation: '',
  ...(retain ? { flag: 'retain' } : {}),
})

function writeProject(): string {
  const { project, userData } = writeStProgramProject('ioloom-e2e-pump-station', {
    name: NAME,
    program: PROGRAM,
    enums: [],
  })
  const projectFile = join(project, 'project.json')
  const json = JSON.parse(readFileSync(projectFile, 'utf8')) as {
    data: { configuration: { resource: { globalVariables: unknown[] } } }
  }
  json.data.configuration.resource.globalVariables = [
    global('Start', 'BOOL', '%IX0.0'),
    global('LowLevel', 'BOOL', '%IX0.1'),
    global('HighLevel', 'BOOL', '%IX0.2'),
    global('FeedbackA', 'BOOL', '%IX0.3'),
    global('FlowOk', 'BOOL', '%IX0.4'),
    global('Level', 'INT', '%IW0'),
    global('PumpA', 'BOOL', '%QX0.0'),
    global('PumpB', 'BOOL', '%QX0.1'),
    global('Run', 'BOOL', ''),
    global('Starts', 'INT', '', true),
  ]
  writeFileSync(projectFile, JSON.stringify(json))
  const configPath = join(project, 'devices', 'configuration.json')
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>
  writeFileSync(configPath, JSON.stringify({ ...config, deviceBoard: 'OpenPLC Simulator' }))

  // One device for each field signal. Run and Starts have no device.
  const sheet = addSheet(emptySchematic(), { title: 'Pump station' })
  let s: Schematic = sheet.schematic
  const device: Record<string, string> = {}
  const parts: [string, string, DataType, 'I' | 'Q'][] = [
    ['start', 'Start', 'BOOL', 'I'],
    ['lsl', 'LowLevel', 'BOOL', 'I'],
    ['lsh', 'HighLevel', 'BOOL', 'I'],
    ['aux-a', 'FeedbackA', 'BOOL', 'I'],
    ['fs', 'FlowOk', 'BOOL', 'I'],
    ['lt', 'Level', 'INT', 'I'],
    ['pump-a', 'PumpA', 'BOOL', 'Q'],
    ['pump-b', 'PumpB', 'BOOL', 'Q'],
  ]
  parts.forEach(([id, signal, dataType, direction], i) => {
    s = placeSymbol(s, sheet.sheetId, element(id), { x: 100 + i * 80, y: 200 }, signal).schematic
    device[id] = s.devices[s.devices.length - 1].id
    const added = addSignal(s, { name: signal, dataType, direction, comment: '' })
    s = linkFieldDevice(added.schematic, added.signalId, device[id])
  })
  for (const [signal, dataType] of [
    ['Run', 'BOOL'],
    ['Starts', 'INT'],
  ] as const) {
    s = addSignal(s, { name: signal, dataType, direction: 'Q', comment: '' }).schematic
  }
  const tank: Tank = {
    ...newTank('TK-101'),
    capacity: 100,
    initial: 10,
    fillRate: 5,
    drainRate: 0,
    fillDeviceIds: [device['pump-a'], device['pump-b']],
    demand: { steps: [{ from: 0, flow: 4 }], repeat: 0 },
    switches: [
      { deviceId: device.lsl, at: 20, below: true },
      { deviceId: device.lsh, at: 80 },
    ],
    transmitter: { deviceId: device.lt, min: 5530, max: 27648 },
    feedbacks: [{ deviceId: device['aux-a'], of: device['pump-a'] }],
    flowSwitchIds: [device.fs],
  }
  s = { ...s, tanks: [tank] }
  for (const [path, text] of Object.entries(toFiles(s))) {
    const file = join(project, 'ioloom', ...path.split('/'))
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, text)
  }
  return userData
}

const level = async (page: Page): Promise<number> =>
  Number(await page.getByRole('meter', { name: 'Level of TK-101' }).getAttribute('aria-valuenow'))

const value = (page: Page, signal: string) => page.getByLabel(`Value of ${signal}`, { exact: true })

async function pulseStart(page: Page): Promise<void> {
  const start = page.locator('[data-live-signal="Start"]')
  await start.getByRole('button', { name: 'Force TRUE', exact: true }).click()
  await expect(value(page, 'Run')).toHaveText('TRUE', { timeout: 30000 })
  await start.getByRole('button', { name: 'Force FALSE', exact: true }).click()
  await expect(value(page, 'Start')).toHaveText('FALSE (forced)', { timeout: 30000 })
}

test('two pumps fill a tank against a demand, with feedback, and RETAIN survives a power cycle', async () => {
  test.setTimeout(600000)
  const userData = writeProject()
  const { app, page } = await launch(userData)
  try {
    await page.getByText(NAME, { exact: true }).first().click({ timeout: 30000 })
    await page.getByRole('button', { name: 'Open schematic' }).click({ timeout: 30000 })
    await expect(page.getByTestId('schematic-canvas')).toBeVisible({ timeout: 30000 })

    // Start the simulator from the program.
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })
    await page.getByRole('button', { name: 'Debugger' }).click()
    await page.getByRole('button', { name: 'Yes' }).click({ timeout: 30000 })
    await expect(page.getByTestId('scan-step-pause')).toBeVisible({ timeout: 480000 })

    // The demand empties the tank. LSL is TRUE below its level, and the empty tank reads at the
    // live zero of the transmitter, not at 0.
    await page.getByRole('tab', { name: /^Schematic/ }).click()
    await page.getByRole('tab', { name: /^Plant/ }).click()
    await expect(page.getByRole('status', { name: 'Plant state' })).toHaveText(/The plant runs\./, { timeout: 30000 })
    await expect.poll(() => level(page), { timeout: 30000 }).toBe(0)
    await page.getByRole('tab', { name: /^Signals/ }).click()
    await expect(value(page, 'LowLevel')).toHaveText('TRUE (forced)', { timeout: 30000 })
    await expect(value(page, 'HighLevel')).toHaveText('FALSE (forced)')
    await expect(value(page, 'Level')).toHaveText('5530 (forced)', { timeout: 30000 })
    await expect(value(page, 'FeedbackA')).toHaveText('FALSE (forced)')
    await expect(value(page, 'FlowOk')).toHaveText('FALSE (forced)')

    // Start: both pumps run, the pump gives its feedback, and the flow switch sees the flow.
    await pulseStart(page)
    await expect(value(page, 'PumpA')).toHaveText('TRUE', { timeout: 30000 })
    await expect(value(page, 'PumpB')).toHaveText('TRUE')
    await expect(value(page, 'FeedbackA')).toHaveText('TRUE (forced)', { timeout: 30000 })
    await expect(value(page, 'FlowOk')).toHaveText('TRUE (forced)', { timeout: 30000 })
    await expect(value(page, 'Starts')).toHaveText('1')

    // Two pumps of 5 l/s against a demand of 4 l/s fill the tank to the high level switch. Then the
    // pumps stop, the feedback and the flow go away, and the demand empties the tank.
    await page.getByRole('tab', { name: /^Plant/ }).click()
    await expect.poll(() => level(page), { timeout: 120000 }).toBeGreaterThanOrEqual(80)
    await page.getByRole('tab', { name: /^Signals/ }).click()
    await expect(value(page, 'PumpA')).toHaveText('FALSE', { timeout: 30000 })
    await expect(value(page, 'FeedbackA')).toHaveText('FALSE (forced)', { timeout: 30000 })
    await expect(value(page, 'FlowOk')).toHaveText('FALSE (forced)', { timeout: 30000 })
    await page.getByRole('tab', { name: /^Plant/ }).click()
    const full = await level(page)
    await expect.poll(() => level(page), { timeout: 30000 }).toBeLessThan(full)

    // A power cycle: Run goes back to its initial value FALSE, and the RETAIN counter Starts keeps 1.
    await page.getByRole('button', { name: 'Power cycle' }).click()
    await page.getByRole('tab', { name: /^Signals/ }).click()
    await expect(value(page, 'Run')).toHaveText('FALSE', { timeout: 30000 })
    await expect(value(page, 'Starts')).toHaveText('1', { timeout: 30000 })
    await expect(value(page, 'PumpA')).toHaveText('FALSE')

    // The plant forces its values again, and a new start counts on from the kept value.
    await expect(value(page, 'Level')).toHaveText(/\(forced\)$/, { timeout: 30000 })
    await pulseStart(page)
    await expect(value(page, 'Starts')).toHaveText('2', { timeout: 30000 })
  } finally {
    await quitApp(app, page)
  }
})
