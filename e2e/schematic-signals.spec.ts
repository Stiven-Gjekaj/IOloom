/**
 * The exit test of P4 (docs/roadmap.md):
 * - A contact in a rung jumps to its device in the schematic.
 * - An I/O list goes out to Excel and back with no change.
 * - A rename in the schematic changes the LD program.
 *
 * The project has one LD program, ldmain, with a contact Start. Start is a global variable that
 * ldmain declares as VAR_EXTERNAL. The schematic has a push button -S1, and the signal Start
 * names -S1 as its field device.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type ElectronApplication, expect, type Page, test } from '@playwright/test'

import { readXlsx } from '../src/ioloom/export/xlsx'
import { addSheet, placeSymbol } from '../src/ioloom/model/ops'
import { emptySchematic, type SymbolCopy, toFiles } from '../src/ioloom/model/schematic'
import { addSignal, linkFieldDevice } from '../src/ioloom/model/signals'
import { closeApp } from './helpers/close-app'
import { launchLadderApp, saveProject, visible } from './helpers/ladder-fixture'

const NAME = 'signals'
const root = join(tmpdir(), 'ioloom-e2e-signals')
const project = join(root, 'project')
const userData = join(root, 'userdata')
const ldFile = join(project, 'pous', 'programs', 'ldmain.ld')

const button: SymbolCopy = {
  id: 'start-button',
  source: { library: 'user/course/start.elmt', uuid: '{00000000-0000-0000-0000-000000000031}' },
  xml:
    '<definition version="0.100.0" type="element" link_type="simple" width="20" height="60" hotspot_x="10" hotspot_y="30">' +
    '<uuid uuid="{00000000-0000-0000-0000-000000000031}"/><names><name lang="en">Start push button</name></names>' +
    '<description><line x1="0" y1="-30" x2="0" y2="30" style="line-style:normal;line-weight:normal;filling:none;color:black"/>' +
    '<terminal x="0" y="-30" orientation="n" name="1" uuid="{10000000-0000-0000-0000-000000000031}" type="Generic"/>' +
    '<terminal x="0" y="30" orientation="s" name="2" uuid="{20000000-0000-0000-0000-000000000031}" type="Generic"/>' +
    '</description></definition>',
}

// The rung of the ladder fixture, (a -> TOF0 | b) -> c, with the variable a as Start and c as Motor.
function rung(): unknown {
  const rename: Record<string, string> = { a: 'Start', c: 'Motor' }
  const walk = (v: unknown, key = ''): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x))
    if (!v || typeof v !== 'object') return v
    const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)])) as Record<string, unknown>
    if (key === 'variable' && typeof o.name === 'string' && o.name in rename) o.name = rename[o.name]
    return o
  }
  return walk(JSON.parse(readFileSync(join(__dirname, 'fixtures', 'nested-parallel-rung.json'), 'utf-8')))
}

const globalVariable = (name: string, location: string) => ({
  name,
  class: 'global',
  type: { definition: 'base-type', value: 'BOOL' },
  location,
  documentation: '',
})

function writeProject(): void {
  rmSync(root, { recursive: true, force: true })
  mkdirSync(join(project, 'pous', 'programs'), { recursive: true })
  mkdirSync(join(project, 'devices'), { recursive: true })
  writeFileSync(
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
            globalVariables: [globalVariable('Start', '%IX0.0'), globalVariable('Motor', '%QX0.0')],
          },
        },
        libraries: [],
        debugVariables: { global: [], pous: {} },
      },
    }),
  )
  writeFileSync(
    join(project, 'devices', 'configuration.json'),
    JSON.stringify({
      deviceBoard: 'OpenPLC Runtime v3',
      communicationPort: '',
      runtimeIpAddress: '',
      selectedPlatformOptions: {},
    }),
  )
  writeFileSync(join(project, 'devices', 'pin-mapping.json'), '{}')
  writeFileSync(
    ldFile,
    'PROGRAM ldmain\n  VAR_EXTERNAL\n    Start : BOOL;\n    Motor : BOOL;\n  END_VAR\n' +
      '  VAR\n    b : BOOL;\n    d : BOOL;\n    TOF0 : TOF;\n  END_VAR\n\n' +
      `${JSON.stringify({ name: 'ldmain', rungs: [rung()] })}\nEND_PROGRAM\n`,
  )

  // The schematic: one sheet with the push button -S1, and the signal Start with -S1 in the field.
  const sheet = addSheet(emptySchematic(), { title: 'Inputs' })
  const placed = placeSymbol(sheet.schematic, sheet.sheetId, button, { x: 300, y: 200 }, 'Push button')
  const deviceId = placed.schematic.devices[0].id
  const signal = addSignal(placed.schematic, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: 'Start' })
  const schematic = linkFieldDevice(signal.schematic, signal.signalId, deviceId)
  for (const [path, text] of Object.entries(toFiles(schematic))) {
    const file = join(project, 'ioloom', ...path.split('/'))
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, text)
  }

  const history = join(userData, 'User', 'History')
  mkdirSync(history, { recursive: true })
  const now = new Date().toISOString()
  writeFileSync(
    join(history, 'projects.json'),
    JSON.stringify([
      { name: NAME, path: project, projectFilePath: join(project, 'project.json'), createdAt: now, lastOpenedAt: now },
    ]),
  )
  writeFileSync(join(history, 'libraries.json'), '[]')
  const runtime = join(userData, 'User', 'Runtime')
  mkdirSync(runtime, { recursive: true })
  writeFileSync(join(runtime, 'arduino-core-control.json'), '[]')
  writeFileSync(join(runtime, 'arduino-library-control.json'), '[]')
}

// The names of the contacts of the rung, as the name label of each ladder cell shows them.
const contactNames = async (page: Page): Promise<string[]> => {
  const out: string[] = []
  for (const c of await visible(page, '.react-flow__node-contact').all())
    out.push(((await c.locator('[data-testid^="ld-name-"]').first().textContent()) ?? '').trim())
  return out.sort()
}

let app: ElectronApplication | undefined

test.afterEach(async () => {
  await closeApp(app)
  app = undefined
})

test('a contact jumps to its device, an I/O list goes out and back, and a schematic rename changes the program', async () => {
  test.setTimeout(240000)
  writeProject()
  const launched = await launchLadderApp({ root, fixture: project, userData, ldFile })
  app = launched.app
  const page = launched.page

  await page.getByText(NAME, { exact: true }).first().click({ timeout: 60000 })
  await page.getByText('ldmain', { exact: true }).first().click({ timeout: 30000 })
  await expect(visible(page, '.react-flow__node-contact')).toHaveCount(2, { timeout: 30000 })
  expect(await contactNames(page)).toEqual(['Start', 'b'])

  // A contact in a rung jumps to its device.
  const xref = visible(page, '[data-cross-reference="Start"]')
  await expect(xref).toHaveText(/^-S1 \/1\.\d+$/, { timeout: 30000 })
  await xref.click()
  await expect(page.getByTestId('schematic-canvas')).toBeVisible({ timeout: 30000 })
  await expect(page.getByLabel('Designation', { exact: true })).toHaveValue('-S1')
  await expect(page.getByLabel('Signals of the device')).toContainText('ldmain, rung 1')

  // An I/O list goes out to Excel and back with no change.
  await page.getByRole('tab', { name: /^Signals/ }).click()
  const xlsx = join(root, 'io-list.xlsx')
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as typeof dialog.showSaveDialog
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
  }, xlsx)
  await page.getByRole('button', { name: 'Export XLSX', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Exported the I/O list', { timeout: 30000 })
  const rows = await readXlsx(new Uint8Array(readFileSync(xlsx)))
  expect(rows[0]).toEqual([
    'Signal ID',
    'Name',
    'Type',
    'Direction',
    'Address',
    'Card',
    'Channel',
    'Field device',
    'Comment',
  ])
  expect(rows.slice(1).map((r) => r.slice(1))).toEqual([['Start', 'BOOL', 'I', '%IX0.0', '', '', '-S1', 'Start']])
  await page.getByRole('button', { name: 'Import I/O list', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Imported io-list.xlsx. No change.', { timeout: 30000 })
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()

  // A rename in the schematic changes the LD program.
  const name = page.getByLabel('Name of Start', { exact: true })
  await name.fill('StartPB')
  await name.press('Enter')
  await expect(page.getByLabel('Name of StartPB', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'ldmain, rung 1' }).click()
  await expect.poll(() => contactNames(page), { timeout: 30000 }).toEqual(['StartPB', 'b'])
  await expect(visible(page, '[data-cross-reference="StartPB"]')).toHaveText(/^-S1 \/1\.\d+$/)

  await saveProject(app)
  await expect.poll(() => readFileSync(ldFile, 'utf-8'), { timeout: 30000 }).toMatch(/VAR_EXTERNAL\s+StartPB : BOOL;/)
  const ld = readFileSync(ldFile, 'utf-8')
  const flow = JSON.parse(ld.slice(ld.indexOf('{'), ld.lastIndexOf('}') + 1)) as {
    rungs: { nodes: { type: string; data: { variable?: { name?: string } } }[] }[]
  }
  const names = flow.rungs[0].nodes.filter((n) => n.type === 'contact').map((n) => n.data.variable?.name)
  expect(names.sort()).toEqual(['StartPB', 'b'])
  const saved = JSON.parse(readFileSync(join(project, 'project.json'), 'utf-8')) as {
    data: { configuration: { resource: { globalVariables: { name: string }[] } } }
  }
  expect(saved.data.configuration.resource.globalVariables.map((g) => g.name)).toEqual(['StartPB', 'Motor'])
  const signals = JSON.parse(readFileSync(join(project, 'ioloom', 'signals.json'), 'utf-8')) as {
    signals: { name: string }[]
  }
  expect(signals.signals.map((g) => g.name)).toEqual(['StartPB'])
})
