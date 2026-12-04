/**
 * The exit test of P7 (docs/roadmap.md): a project goes out as PLCopen XML and comes back with no
 * lost POU.
 *
 * The project has a program in LD, a function block in ST, a function in IL, and a data type. The
 * global variable Start belongs to the signal Start of the schematic, so its comment goes out with
 * the place of the signal (work item I4). When PLCOPEN_XSD names the TC6 schema, the exported file
 * must also validate against it: CODESYS and the other tools of the format read that schema.
 *
 * The step through a real CODESYS tool is not in this test: CODESYS runs only on Windows, with a
 * licence. The file holds to the schema that CODESYS reads, and the importer reads the dialect
 * that CODESYS writes (unit tests in src/frontend/utils/PLC/xml-parser).
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type ElectronApplication, expect, type Page, test } from '@playwright/test'

import { addSheet, placeSymbol } from '../src/ioloom/model/ops'
import { emptySchematic, type SymbolCopy, toFiles } from '../src/ioloom/model/schematic'
import { addSignal, linkFieldDevice } from '../src/ioloom/model/signals'
import { closeApp } from './helpers/close-app'
import { launchLadderApp, visible } from './helpers/ladder-fixture'

const NAME = 'exchange'
const root = join(tmpdir(), 'ioloom-e2e-plcopen')
const project = join(root, 'project')
const userData = join(root, 'userdata')
const exported = join(root, 'exchange.xml')
const pumpFile = join(root, 'Pump.st')

const button: SymbolCopy = {
  id: 'start-button',
  source: { library: 'user/course/start.elmt', uuid: '{00000000-0000-0000-0000-000000000071}' },
  xml:
    '<definition version="0.100.0" type="element" link_type="simple" width="20" height="60" hotspot_x="10" hotspot_y="30">' +
    '<uuid uuid="{00000000-0000-0000-0000-000000000071}"/><names><name lang="en">Start push button</name></names>' +
    '<description><line x1="0" y1="-30" x2="0" y2="30" style="line-style:normal;line-weight:normal;filling:none;color:black"/>' +
    '<terminal x="0" y="-30" orientation="n" name="1" uuid="{10000000-0000-0000-0000-000000000071}" type="Generic"/>' +
    '<terminal x="0" y="30" orientation="s" name="2" uuid="{20000000-0000-0000-0000-000000000071}" type="Generic"/>' +
    '</description></definition>',
}

const write = (path: string, text: string) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}

function writeProject(): void {
  rmSync(root, { recursive: true, force: true })
  write(
    join(project, 'project.json'),
    JSON.stringify({
      meta: { name: NAME, type: 'plc-project' },
      data: {
        dataTypes: [],
        pous: [],
        configuration: {
          resource: {
            tasks: [{ name: 'task0', triggering: 'Cyclic', interval: 'T#20ms', priority: 1 }],
            instances: [{ name: 'instance0', program: 'ldmain', task: 'task0' }],
            globalVariables: [
              {
                name: 'Start',
                class: 'global',
                type: { definition: 'base-type', value: 'BOOL' },
                location: '%IX0.0',
                documentation: '',
              },
            ],
          },
        },
        libraries: [],
        debugVariables: { global: [], pous: {} },
      },
    }),
  )
  write(
    join(project, 'devices', 'configuration.json'),
    JSON.stringify({
      deviceBoard: 'OpenPLC Runtime v3',
      communicationPort: '',
      runtimeIpAddress: '',
      selectedPlatformOptions: {},
    }),
  )
  write(join(project, 'devices', 'pin-mapping.json'), '{}')

  const rung: unknown = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'nested-parallel-rung.json'), 'utf-8'))
  write(
    join(project, 'pous', 'programs', 'ldmain.ld'),
    'PROGRAM ldmain\n  VAR\n    a : BOOL;\n    b : BOOL;\n    c : BOOL;\n    d : BOOL;\n    TOF0 : TOF;\n  END_VAR\n\n' +
      `${JSON.stringify({ name: 'ldmain', rungs: [rung] })}\nEND_PROGRAM\n`,
  )
  write(
    join(project, 'pous', 'function-blocks', 'Hyst.st'),
    'FUNCTION_BLOCK Hyst\n  VAR_INPUT\n    value : INT;\n  END_VAR\n  VAR_OUTPUT\n    active : BOOL;\n  END_VAR\n\n' +
      'IF value < 30 THEN\n  active := TRUE;\nELSIF value > 80 THEN\n  active := FALSE;\nEND_IF;\n\nEND_FUNCTION_BLOCK\n',
  )
  write(
    join(project, 'pous', 'functions', 'Twice.il'),
    'FUNCTION Twice : INT\n  VAR_INPUT\n    x : INT;\n  END_VAR\n\nLD x\nMUL 2\nST Twice\n\nEND_FUNCTION\n',
  )
  write(join(project, 'datatypes', 'Mode.dt'), 'TYPE\n  Mode : (Auto, Manual);\nEND_TYPE\n')

  // The schematic: the push button -S1, and the signal Start with -S1 in the field.
  const sheet = addSheet(emptySchematic(), { title: 'Inputs' })
  const placed = placeSymbol(sheet.schematic, sheet.sheetId, button, { x: 300, y: 200 }, 'Push button')
  const signal = addSignal(placed.schematic, {
    name: 'Start',
    dataType: 'BOOL',
    direction: 'I',
    comment: 'Start push button',
  })
  const schematic = linkFieldDevice(signal.schematic, signal.signalId, placed.schematic.devices[0].id)
  for (const [path, text] of Object.entries(toFiles(schematic)))
    write(join(project, 'ioloom', ...path.split('/')), text)

  // A function block as another tool writes it in Structured Text.
  write(
    pumpFile,
    '(* A pump with a run feedback *)\nFUNCTION_BLOCK Pump\n  VAR_INPUT\n    run : BOOL;\n  END_VAR\n  VAR_OUTPUT\n    motor : BOOL;\n  END_VAR\n\nmotor := run;\n\nEND_FUNCTION_BLOCK\n',
  )

  const history = join(userData, 'User', 'History')
  const now = new Date().toISOString()
  write(
    join(history, 'projects.json'),
    JSON.stringify([
      { name: NAME, path: project, projectFilePath: join(project, 'project.json'), createdAt: now, lastOpenedAt: now },
    ]),
  )
  write(join(history, 'libraries.json'), '[]')
  write(join(userData, 'User', 'Runtime', 'arduino-core-control.json'), '[]')
  write(join(userData, 'User', 'Runtime', 'arduino-library-control.json'), '[]')
}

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

// The tree marks an element that is not saved with "* " before its name.
const openInTree = (page: Page, name: string) =>
  page
    .getByText(new RegExp(`^(\\* )?${name}$`))
    .first()
    .click({ timeout: 30000 })

// Monaco draws each space as a non-breaking space, so the text compares after a change back.
const editorText = async (page: Page) =>
  (await visible(page, '.monaco-editor .view-lines').first().innerText()).replace(/\u00a0/g, ' ')

let app: ElectronApplication | undefined

test.afterEach(async () => {
  await closeApp(app)
  app = undefined
})

test('a project goes out as PLCopen XML and comes back with no lost POU', async () => {
  test.setTimeout(240000)
  writeProject()
  const launched = await launchLadderApp({ root, fixture: project, userData, ldFile: '' })
  app = launched.app
  const page = launched.page

  await page.getByText(NAME, { exact: true }).first().click({ timeout: 60000 })
  await expect(page.getByText('Hyst', { exact: true }).first()).toBeVisible({ timeout: 30000 })

  // Out: the whole project as PLCopen XML.
  await stubDialogs(app, exported)
  await send(app, 'compiler:export-project-request')
  await expect(page.getByText(`"${NAME}.xml" was exported successfully.`)).toBeVisible({ timeout: 30000 })
  const xml = readFileSync(exported, 'utf-8')
  expect(xml).toContain(`<contentHeader name="${NAME}"`)
  for (const pou of [
    '<pou name="ldmain" pouType="program">',
    '<pou name="Hyst" pouType="functionBlock">',
    '<pou name="Twice" pouType="function">',
  ])
    expect(xml).toContain(pou)
  expect(xml).toContain('<dataType name="Mode">')
  expect(xml).toContain('Start push button (-S1)')
  if (process.env.PLCOPEN_XSD) {
    // xmllint exits with an error, and execFileSync throws, when the file does not validate.
    execFileSync('xmllint', ['--noout', '--schema', process.env.PLCOPEN_XSD, exported], { stdio: 'pipe' })
  }

  // Back: the file replaces the project, and each POU is there with its body.
  await send(app, 'project:import-plcopen-accelerator')
  await page.getByRole('button', { name: 'Import PLCopen XML', exact: true }).click({ timeout: 30000 })
  await expect(page.getByText('The PLCopen XML file was imported successfully.')).toBeVisible({ timeout: 30000 })

  await openInTree(page, 'ldmain')
  await expect(visible(page, '.react-flow__node-contact')).toHaveCount(2, { timeout: 30000 })
  await openInTree(page, 'Hyst')
  await expect.poll(() => editorText(page), { timeout: 30000 }).toContain('ELSIF value > 80 THEN')
  await openInTree(page, 'Twice')
  await expect.poll(() => editorText(page), { timeout: 30000 }).toContain('MUL 2')
  await expect(page.getByText('Mode', { exact: true }).first()).toBeVisible()

  // One function block from another tool comes into the open project.
  await stubDialogs(app, pumpFile)
  await send(app, 'project:import-elements-accelerator')
  await expect(page.getByText('Added: Pump.')).toBeVisible({ timeout: 30000 })
  await openInTree(page, 'Pump')
  await expect.poll(() => editorText(page), { timeout: 30000 }).toContain('motor := run;')
})
