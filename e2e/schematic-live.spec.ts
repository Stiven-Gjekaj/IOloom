/**
 * The exit test of P5 (docs/roadmap.md): a start-stop circuit runs in the schematic.
 *
 * The program main latches Motor with Start and drops it with Stop. The schematic has the push
 * buttons -S1 (Start) and -S2 (Stop) and the contactor -K1 (Motor). The Debugger button builds
 * the firmware and starts the simulator. Then the force buttons of the schematic press the push
 * buttons, and the schematic shows the state of -K1.
 *
 * The build needs the Arduino AVR core and arduino-cli. The test profile links the arduino-cli data
 * folder of SOURCE_USER_DATA (see arduino-build-project.ts), and the test skips when that folder has
 * no AVR core. CI fills it from `scripts/download-arduino-core.js`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Locator, type Page, test } from '@playwright/test'

import { addSheet, placeSymbol } from '../src/ioloom/model/ops'
import { emptySchematic, type Schematic, type SymbolCopy, toFiles } from '../src/ioloom/model/schematic'
import { addSignal, linkFieldDevice } from '../src/ioloom/model/signals'
import { SOURCE_USER_DATA } from './helpers/arduino-build-project'
import { launch, quitApp } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const AVR_CORE = join(SOURCE_USER_DATA, 'arduino', 'data', 'packages', 'arduino', 'hardware', 'avr')
const NAME = 'live_schematic'
const PROGRAM =
  'PROGRAM main\n  VAR_EXTERNAL\n    Start : BOOL;\n    Stop : BOOL;\n    Motor : BOOL;\n  END_VAR\n\n' +
  'Motor := (Start OR Motor) AND NOT Stop;\n\nEND_PROGRAM\n'

test.skip(!existsSync(AVR_CORE), `no Arduino AVR core in ${AVR_CORE}`)

// A symbol with two terminals: a push button or a coil.
const element = (id: string, name: string): SymbolCopy => ({
  id,
  source: { library: `user/course/${id}.elmt`, uuid: `{${id}}` },
  xml:
    `<definition version="0.100.0" type="element" link_type="simple" width="20" height="60" hotspot_x="10" hotspot_y="30">` +
    `<uuid uuid="{${id}}"/><names><name lang="en">${name}</name></names>` +
    '<description><rect x="-8" y="-12" width="16" height="24" style="line-style:normal;line-weight:normal;filling:none;color:black"/>' +
    `<terminal x="0" y="-30" orientation="n" name="1" uuid="{${id}-1}" type="Generic"/>` +
    `<terminal x="0" y="30" orientation="s" name="2" uuid="{${id}-2}" type="Generic"/>` +
    '</description></definition>',
})

const global = (name: string, location: string) => ({
  name,
  class: 'global',
  type: { definition: 'base-type', value: 'BOOL' },
  location,
  documentation: '',
})

function writeProject(): string {
  const { project, userData } = writeStProgramProject('ioloom-e2e-live-schematic', {
    name: NAME,
    program: PROGRAM,
    enums: [],
  })
  const projectFile = join(project, 'project.json')
  const json = JSON.parse(readFileSync(projectFile, 'utf8')) as {
    data: { configuration: { resource: { globalVariables: unknown[] } } }
  }
  json.data.configuration.resource.globalVariables = [
    global('Start', '%IX0.0'),
    global('Stop', '%IX0.1'),
    global('Motor', '%QX0.0'),
  ]
  writeFileSync(projectFile, JSON.stringify(json))
  const configPath = join(project, 'devices', 'configuration.json')
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>
  writeFileSync(configPath, JSON.stringify({ ...config, deviceBoard: 'OpenPLC Simulator' }))

  // The schematic: -S1 and -S2 in the field of Start and Stop, and -K1 in the field of Motor.
  const sheet = addSheet(emptySchematic(), { title: 'Start-stop' })
  let s: Schematic = sheet.schematic
  const parts: [SymbolCopy, string, number, string, 'I' | 'Q'][] = [
    [element('start', 'Start push button'), 'Push button', 200, 'Start', 'I'],
    [element('stop', 'Stop push button'), 'Push button', 300, 'Stop', 'I'],
    [element('coil', 'Contactor coil'), 'Contactor', 400, 'Motor', 'Q'],
  ]
  for (const [symbol, description, x, signal, direction] of parts) {
    s = placeSymbol(s, sheet.sheetId, symbol, { x, y: 200 }, description).schematic
    const deviceId = s.devices[s.devices.length - 1].id
    const added = addSignal(s, { name: signal, dataType: 'BOOL', direction, comment: '' })
    s = linkFieldDevice(added.schematic, added.signalId, deviceId)
  }
  for (const [path, text] of Object.entries(toFiles(s))) {
    const file = join(project, 'ioloom', ...path.split('/'))
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, text)
  }
  return userData
}

const device = (page: Page, designation: string): Locator => page.locator(`g[data-designation="${designation}"]`)

/** Selects a device on the sheet, and clicks a force button of its signal in the properties. */
async function force(page: Page, designation: string, button: 'Force TRUE' | 'Force FALSE'): Promise<void> {
  await device(page, designation).locator('rect').first().click({ force: true })
  const signals = page.getByLabel('Signals of the device')
  await signals.getByRole('button', { name: button, exact: true }).click()
}

test('a start-stop circuit runs in the schematic', async () => {
  test.setTimeout(600000)
  const userData = writeProject()
  const { app, page } = await launch(userData)
  try {
    await page.getByText(NAME, { exact: true }).first().click({ timeout: 30000 })
    await page.getByRole('button', { name: 'Open schematic' }).click({ timeout: 30000 })
    await expect(page.getByTestId('schematic-canvas')).toBeVisible({ timeout: 30000 })
    await expect(device(page, '-K1')).toHaveCount(1)

    // Start the simulator from the program.
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })
    await page.getByRole('button', { name: 'Debugger' }).click()
    await page.getByRole('button', { name: 'Yes' }).click({ timeout: 30000 })
    await expect(page.getByTestId('scan-step-pause')).toBeVisible({ timeout: 480000 })

    // The schematic shows the values of the PLC.
    await page.getByRole('tab', { name: /^Schematic/ }).click()
    await expect(device(page, '-K1')).toHaveAttribute('data-live', 'off', { timeout: 30000 })
    await expect(device(page, '-S1')).toHaveAttribute('data-live', 'off')

    // Start: the motor runs.
    await force(page, '-S1', 'Force TRUE')
    await expect(device(page, '-S1')).toHaveAttribute('data-live', 'on', { timeout: 30000 })
    await expect(device(page, '-S1')).toHaveAttribute('data-forced', 'true')
    await expect(device(page, '-K1')).toHaveAttribute('data-live', 'on', { timeout: 30000 })

    // The start button opens again, and the motor holds itself.
    await force(page, '-S1', 'Force FALSE')
    await expect(device(page, '-S1')).toHaveAttribute('data-live', 'off', { timeout: 30000 })
    await page.waitForTimeout(2000)
    await expect(device(page, '-K1')).toHaveAttribute('data-live', 'on')

    // Stop: the motor stops, and stays stopped when the stop button opens again.
    await force(page, '-S2', 'Force TRUE')
    await expect(device(page, '-K1')).toHaveAttribute('data-live', 'off', { timeout: 30000 })
    await force(page, '-S2', 'Force FALSE')
    await page.waitForTimeout(2000)
    await expect(device(page, '-K1')).toHaveAttribute('data-live', 'off')

    // Release gives the push button back to its input.
    await page.getByLabel('Signals of the device').getByRole('button', { name: 'Release', exact: true }).click()
    await expect(device(page, '-S2')).not.toHaveAttribute('data-forced', 'true', { timeout: 30000 })
  } finally {
    await quitApp(app, page)
  }
})
