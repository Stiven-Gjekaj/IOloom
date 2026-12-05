/**
 * The exit test of P13 (docs/roadmap.md): the door exercise of the class (SFC_Ushtrimi1) is drawn
 * as SFC, runs on the simulator with the active step shown, and goes through PLCopen XML and back
 * as SFC.
 *
 * The chart: the initial step Init, the step Hap (open the door) and the step Mbyll (close it).
 * Init goes to Hap on `X0 AND NOT LS1`. In Hap, the D action sets T1_Q after 60 s, and Hap goes to
 * Mbyll on `NOT X1 AND T1_Q`. Mbyll goes back to Init on `LS2`, through a jump.
 *
 * The simulator test needs the Arduino AVR core. The test profile links the arduino-cli data folder
 * of SOURCE_USER_DATA (see arduino-build-project.ts), and the test skips when that folder has no
 * AVR core. CI fills it from `scripts/download-arduino-core.js`. When PLCOPEN_XSD names the TC6
 * schema, the exported file must validate against it.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { type ElectronApplication, expect, type Locator, type Page, test } from '@playwright/test'

import { doorChart } from '../src/middleware/shared/utils/sfc/__tests__/fixtures/chart-builder'
import { createInitialSfcChart, type SfcChart } from '../src/middleware/shared/utils/sfc/schema'
import { SOURCE_USER_DATA } from './helpers/arduino-build-project'
import { saveProject } from './helpers/electron-editor'
import { launch, quitApp } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const AVR_CORE = join(SOURCE_USER_DATA, 'arduino', 'data', 'packages', 'arduino', 'hardware', 'avr')
const VARIABLES = ['X0', 'X1', 'LS1', 'LS2', 'Q_Hap', 'Q_Mbyll', 'T1_Q']

/** A project whose program main is the chart, for the OpenPLC Simulator. */
function writeSfcProject(rootName: string, name: string, chart: SfcChart): { project: string; userData: string } {
  const written = writeStProgramProject(rootName, { name, program: '', enums: [] })
  const programs = join(written.project, 'pous', 'programs')
  rmSync(join(programs, 'main.st'))
  const declarations = VARIABLES.map((variable) => `    ${variable} : BOOL;`).join('\n')
  writeFileSync(
    join(programs, 'main.sfc'),
    `PROGRAM main\n  VAR\n${declarations}\n  END_VAR\n\n${JSON.stringify(chart, null, 2)}\nEND_PROGRAM\n`,
  )
  const configPath = join(written.project, 'devices', 'configuration.json')
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>
  writeFileSync(configPath, JSON.stringify({ ...config, deviceBoard: 'OpenPLC Simulator' }))
  return written
}

const step = (page: Page, name: string): Locator => page.getByTestId(`sfc-step-${name}`)

/** Types a value into a field of the properties panel and commits it with Enter. */
async function commit(field: Locator, value: string): Promise<void> {
  await field.fill(value)
  await field.press('Enter')
}

async function add(page: Page, kind: 'step' | 'transition' | 'jump'): Promise<void> {
  const label = {
    step: 'Add a step after the selected element',
    transition: 'Add a transition after the selected element',
    jump: 'Add a jump after the selected element',
  }[kind]
  await page.getByRole('button', { name: label }).click()
}

async function addAction(page: Page, name: string, qualifier = 'N', duration?: string): Promise<void> {
  const panel = page.getByTestId('sfc-step-properties')
  await panel.getByRole('button', { name: 'Add an action' }).click()
  if (qualifier !== 'N') await panel.getByRole('combobox', { name: 'Qualifier' }).last().selectOption(qualifier)
  await commit(panel.getByRole('textbox', { name: 'Action' }).last(), name)
  if (duration) await commit(panel.getByRole('textbox', { name: 'Time' }).last(), duration)
}

/** Draws the door chart, from the initial step Init of a new SFC program. */
async function drawDoor(page: Page): Promise<void> {
  await step(page, 'Init').click()
  await add(page, 'transition')
  await commit(page.getByRole('textbox', { name: 'Condition (ST)' }), 'X0 AND NOT LS1')
  await add(page, 'step')
  await commit(page.getByRole('textbox', { name: 'Name' }), 'Hap')
  await addAction(page, 'Q_Hap')
  await addAction(page, 'T1_Q', 'D', 'T#60s')
  await add(page, 'transition')
  await commit(page.getByRole('textbox', { name: 'Condition (ST)' }), 'NOT X1 AND T1_Q')
  await add(page, 'step')
  await commit(page.getByRole('textbox', { name: 'Name' }), 'Mbyll')
  await addAction(page, 'Q_Mbyll')
  await add(page, 'transition')
  await commit(page.getByRole('textbox', { name: 'Condition (ST)' }), 'LS2')
  await add(page, 'jump')
  await expect(page.getByTestId('sfc-jump-properties').getByRole('combobox', { name: 'Go to step' })).toHaveValue(
    'Init',
  )
}

test('the door exercise is drawn as SFC and runs on the simulator with the active step shown', async () => {
  test.skip(!existsSync(AVR_CORE), `no Arduino AVR core in ${AVR_CORE}`)
  test.setTimeout(600000)
  const { project, userData } = writeSfcProject('ioloom-e2e-sfc-door', 'sfc_door', createInitialSfcChart('main'))

  const { app, page } = await launch(userData)
  try {
    await page.getByText('sfc_door', { exact: true }).first().click({ timeout: 30000 })
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })
    await expect(page.getByTestId('sfc-editor')).toBeVisible({ timeout: 30000 })

    await drawDoor(page)
    await saveProject(app)
    await expect
      .poll(() => readFileSync(join(project, 'pous', 'programs', 'main.sfc'), 'utf8'), { timeout: 30000 })
      .toContain('"name": "Mbyll"')
    const saved = readFileSync(join(project, 'pous', 'programs', 'main.sfc'), 'utf8')
    expect(saved).toContain('"condition": "NOT X1 AND T1_Q"')
    expect(saved).toContain('"duration": "T#60s"')

    // Watch X0, so that the Variables panel of the debug session lists it.
    const x0Row = page.locator('tr').filter({ has: page.getByText('X0', { exact: true }) })
    await x0Row.getByRole('button', { name: 'Toggle debug for this variable' }).click()

    // The Debugger button builds the firmware from the ST of the chart and starts the simulator.
    await page.getByRole('button', { name: 'Debugger' }).click()
    await page.getByRole('button', { name: 'Yes' }).click({ timeout: 30000 })
    await expect(step(page, 'Init')).toHaveAttribute('data-active', 'true', { timeout: 480000 })
    await expect(step(page, 'Hap')).toHaveAttribute('data-active', 'false')

    // Force X0 TRUE in the Variables panel of the Debugger tab: Init goes to Hap.
    await page.getByRole('tab', { name: 'Debugger' }).click()
    try {
      await page.locator('.debug-panel').getByText('X0', { exact: true }).first().click({ timeout: 15000 })
    } catch (error) {
      // Keep what the screen showed, for the report.
      await test.info().attach('screen', { body: await page.screenshot(), contentType: 'image/png' })
      const panel = await page.locator('.debug-panel').allInnerTexts()
      await test.info().attach('debug panel', { body: panel.join('\n---\n'), contentType: 'text/plain' })
      throw error
    }
    await page.getByText('Force True', { exact: true }).click()
    await expect(step(page, 'Hap')).toHaveAttribute('data-active', 'true', { timeout: 30000 })
    await expect(step(page, 'Init')).toHaveAttribute('data-active', 'false')
    await expect(page.getByTestId('sfc-transition').first()).toHaveAttribute('data-condition', 'true')
  } finally {
    await quitApp(app, page)
  }
})

const send = (app: ElectronApplication, channel: string) =>
  app.evaluate(({ BrowserWindow }, ch) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html'))
    win?.webContents.send(ch)
  }, channel)

const stubDialogs = (app: ElectronApplication, path: string) =>
  app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as typeof dialog.showSaveDialog
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog
  }, path)

test('the door chart goes through PLCopen XML and comes back as SFC', async () => {
  test.setTimeout(240000)
  const { project, userData } = writeSfcProject('ioloom-e2e-sfc-plcopen', 'sfc_plcopen', doorChart('main'))
  const exported = join(project, '..', 'door.xml')

  const { app, page } = await launch(userData)
  try {
    await page.getByText('sfc_plcopen', { exact: true }).first().click({ timeout: 30000 })
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })
    await expect(step(page, 'Hap')).toBeVisible({ timeout: 30000 })

    await stubDialogs(app, exported)
    await send(app, 'compiler:export-project-request')
    await expect(page.getByText('"sfc_plcopen.xml" was exported successfully.')).toBeVisible({ timeout: 30000 })
    const xml = readFileSync(exported, 'utf-8')
    expect(xml).toContain('<SFC>')
    expect(xml).toContain('name="Mbyll"')
    if (process.env.PLCOPEN_XSD) {
      // xmllint exits with an error, and execFileSync throws, when the file does not validate.
      execFileSync('xmllint', ['--noout', '--schema', process.env.PLCOPEN_XSD, exported], { stdio: 'pipe' })
    }

    await send(app, 'project:import-plcopen-accelerator')
    await page.getByRole('button', { name: 'Import PLCopen XML', exact: true }).click({ timeout: 30000 })
    await expect(page.getByText('The PLCopen XML file was imported successfully.')).toBeVisible({ timeout: 30000 })

    await page
      .getByText(/^(\* )?main$/)
      .first()
      .click({ timeout: 30000 })
    await expect(page.getByTestId('sfc-editor')).toBeVisible({ timeout: 30000 })
    for (const name of ['Init', 'Hap', 'Mbyll']) await expect(step(page, name)).toBeVisible()
    await expect(page.getByText('NOT X1 AND T1_Q', { exact: true })).toBeVisible()
    await expect(page.getByTestId('sfc-jump')).toHaveCount(1)
  } finally {
    await quitApp(app, page)
  }
})
