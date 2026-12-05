/**
 * The exit test of P12 (docs/roadmap.md): a ladder contact on %IX0.0 runs on the simulator.
 *
 * The program main has one rung: a contact on %IX0.0 drives a coil on %QX0.0. The program declares no variable, as
 * the class writes it in Machine Expert. The Debugger button builds the firmware and starts the simulator. Then a
 * force of the contact sets the input, and the coil follows it.
 *
 * The build needs the Arduino AVR core and arduino-cli, as the live schematic spec does: the test skips when the
 * arduino-cli data folder of SOURCE_USER_DATA has no AVR core. CI fills it from `scripts/download-arduino-core.js`.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Locator, type Page, test } from '@playwright/test'

import { SOURCE_USER_DATA } from './helpers/arduino-build-project'
import { launch, quitApp } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const AVR_CORE = join(SOURCE_USER_DATA, 'arduino', 'data', 'packages', 'arduino', 'hardware', 'avr')
const NAME = 'direct_address'

test.skip(!existsSync(AVR_CORE), `no Arduino AVR core in ${AVR_CORE}`)

type RungNode = { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> }
type Rung = { id: string; nodes: RungNode[]; edges: unknown[] } & Record<string, unknown>

/** One rung: left rail, a contact on %IX0.0, a coil on %QX0.0, right rail. The nodes come from a saved rung. */
function directAddressRung(): Rung {
  const saved = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'nested-parallel-rung.json'), 'utf-8')) as Rung
  const first = (type: string): RungNode => {
    const node = saved.nodes.find((n) => n.type === type && (type !== 'powerRail' || n.data.variant === 'left'))
    if (!node) throw new Error(`the saved rung has no ${type}`)
    return node
  }
  const rightRail = saved.nodes.find((n) => n.type === 'powerRail' && n.data.variant === 'right')
  if (!rightRail) throw new Error('the saved rung has no right rail')
  const contact = { ...first('contact'), id: 'CONTACT_IX0_0', position: { x: 72, y: 38 } }
  contact.data = { ...contact.data, variable: { name: '%IX0.0' } }
  const coil = { ...first('coil'), id: 'COIL_QX0_0', position: { x: 200, y: 38 } }
  coil.data = { ...coil.data, variable: { name: '%QX0.0' } }
  const left = first('powerRail')
  const right = { ...rightRail, position: { x: 300, y: rightRail.position.y } }
  const edge = (source: RungNode, sourceHandle: string, target: RungNode, targetHandle: string) => ({
    id: `e_${source.id}_${target.id}`,
    source: source.id,
    target: target.id,
    sourceHandle,
    targetHandle,
  })
  return {
    ...saved,
    nodes: [left, contact, coil, right],
    edges: [
      edge(left, 'left-rail', contact, 'input'),
      edge(contact, 'output', coil, 'input'),
      edge(coil, 'output', right, 'right-rail'),
    ],
  }
}

function writeProject(): string {
  const { project, userData } = writeStProgramProject('ioloom-e2e-direct-address', {
    name: NAME,
    program: '',
    enums: [],
  })
  rmSync(join(project, 'pous', 'programs', 'main.st'))
  // The ladder file keeps the VAR block of the POU before the JSON of the rungs. `spare` is never used.
  writeFileSync(
    join(project, 'pous', 'programs', 'main.ld'),
    `PROGRAM main\n  VAR\n    spare : BOOL;\n  END_VAR\n${JSON.stringify({ name: 'main', rungs: [directAddressRung()] })}\nEND_PROGRAM\n`,
  )
  const configPath = join(project, 'devices', 'configuration.json')
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>
  writeFileSync(configPath, JSON.stringify({ ...config, deviceBoard: 'OpenPLC Simulator' }))
  return userData
}

const cell = (page: Page, id: string): Locator => page.getByTestId(`ld-cell-${id}`)

/** Clicks the symbol of the contact in the debug session, and picks an item of its force menu. */
async function force(page: Page, item: 'Force True' | 'Force False'): Promise<void> {
  // The first child of the cell is the drawing of the symbol. Its click opens the force menu.
  await cell(page, 'CONTACT_IX0_0').locator(':scope > div').first().click()
  await page.getByText(item, { exact: true }).click({ timeout: 15000 })
}

test('a ladder contact on %IX0.0 runs on the simulator', async () => {
  test.setTimeout(600000)
  const userData = writeProject()
  const { app, page } = await launch(userData)
  try {
    await page.getByText(NAME, { exact: true }).first().click({ timeout: 30000 })
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })
    await expect(cell(page, 'CONTACT_IX0_0')).toBeVisible({ timeout: 30000 })

    // Start the simulator. The build declares the hidden variables of %IX0.0 and %QX0.0.
    await page.getByRole('button', { name: 'Debugger' }).click()
    await page.getByRole('button', { name: 'Yes' }).click({ timeout: 30000 })
    await expect(page.getByTestId('scan-step-pause')).toBeVisible({ timeout: 480000 })

    // The diagram shows the values of the addresses.
    await expect(cell(page, 'CONTACT_IX0_0')).toHaveAttribute('data-debug-state', 'off', { timeout: 30000 })
    await expect(cell(page, 'COIL_QX0_0')).toHaveAttribute('data-debug-state', 'off')

    // A force of the input closes the contact, and the program sets the output.
    await force(page, 'Force True')
    await expect(cell(page, 'CONTACT_IX0_0')).toHaveAttribute('data-debug-state', 'forcedHigh', { timeout: 30000 })
    await expect(cell(page, 'COIL_QX0_0')).toHaveAttribute('data-debug-state', 'on', { timeout: 30000 })

    // The input opens again, and the output follows.
    await force(page, 'Force False')
    await expect(cell(page, 'CONTACT_IX0_0')).toHaveAttribute('data-debug-state', 'forcedLow', { timeout: 30000 })
    await expect(cell(page, 'COIL_QX0_0')).toHaveAttribute('data-debug-state', 'off', { timeout: 30000 })
  } finally {
    await quitApp(app, page)
  }
})
