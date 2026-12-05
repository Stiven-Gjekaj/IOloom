/**
 * The exchange of the schematic in the app (phase P9): the Tank Fill example goes out as a
 * QElectroTech project and as DXF, the project comes back in as new sheets, and a report goes out
 * as XLSX. The files go through the save and open dialogs of the main process, which the test
 * stubs. The exchange job of CI opens the same kind of files in QElectroTech and LibreCAD.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { type ElectronApplication, expect, type Page, test } from '@playwright/test'

import { readXlsx } from '../src/ioloom/export/xlsx'
import { launch, quitApp } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const stubDialogs = (app: ElectronApplication, path: string) =>
  app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as typeof dialog.showSaveDialog
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog
  }, path)

const status = (page: Page) => page.getByRole('status').first()

test('the schematic goes out as .qet and DXF, the .qet comes back, and a report goes out', async () => {
  test.setTimeout(240000)
  const { userData } = writeStProgramProject('ioloom-e2e-exchange', {
    name: 'some_project',
    program: 'PROGRAM main\nEND_PROGRAM\n',
    enums: [],
  })
  const root = dirname(userData)
  const { app, page } = await launch(userData)
  try {
    await page.getByLabel('Example projects').getByText('Tank Fill', { exact: true }).click({ timeout: 60000 })
    await page.getByRole('button', { name: 'Open schematic' }).click({ timeout: 30000 })
    await expect(page.getByTestId('schematic-canvas')).toBeVisible({ timeout: 30000 })
    // The tab list holds the tabs of the sheets and the Signals and Plant tabs.
    const tabs = page.getByRole('tablist', { name: 'Sheets' }).getByRole('tab')
    const before = await tabs.count()

    // The exchange and the reports are in the Exchange panel of the tool bar.
    await page.getByText('Exchange', { exact: true }).click()
    const qet = join(root, 'tank_fill.qet')
    await stubDialogs(app, qet)
    await page.getByRole('button', { name: 'Export QET', exact: true }).click()
    await expect(status(page)).toContainText(`Exported to ${qet}.`, { timeout: 30000 })
    expect(readFileSync(qet, 'utf8')).toMatch(/<project title="[^"]+" version="0\.90">/)

    const dxf = join(root, 'tank_fill-sheet-1.dxf')
    await stubDialogs(app, dxf)
    await page.getByRole('button', { name: 'Export DXF', exact: true }).click()
    await expect(status(page)).toContainText(`Exported to ${dxf}.`, { timeout: 30000 })
    expect(readFileSync(dxf, 'utf8')).toMatch(/^0\nSECTION\n2\nHEADER/)

    // The project comes back as a second sheet, and its devices get designations that are free.
    await stubDialogs(app, qet)
    await page.getByRole('button', { name: 'Import QET', exact: true }).click()
    await expect(status(page)).toContainText('Imported tank_fill.qet: 1 sheet.', { timeout: 30000 })
    await expect(tabs).toHaveCount(before + 1)
    await expect(page.locator('g[data-designation="-B4"]')).toHaveCount(1)

    const xlsx = join(root, 'parts.xlsx')
    await stubDialogs(app, xlsx)
    await page.getByRole('combobox', { name: 'Report' }).selectOption('parts')
    await page.getByRole('button', { name: 'Report XLSX', exact: true }).click()
    await expect(status(page)).toContainText(`Exported the parts list to ${xlsx}.`, { timeout: 30000 })
    const rows = await readXlsx(new Uint8Array(readFileSync(xlsx)))
    expect(rows[0]).toEqual(['Designation', 'Description', 'Symbol', 'Library', 'Symbols', 'Places'])
    expect(rows.map((r) => r[0])).toEqual(expect.arrayContaining(['-B1', '-B2', '-S1', '-Y1']))
  } finally {
    await quitApp(app, page)
  }
})
