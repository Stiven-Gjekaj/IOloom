/**
 * The exit test of P3 (docs/roadmap.md): you draw a motor start circuit, save it, open it again,
 * and export it to PDF.
 *
 * The test builds its own five elements in the user symbol library, so it does not need the
 * QElectroTech collection. Each element has the terminal "1" on top and "2" at the bottom.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'

import { closeApp } from './helpers/close-app'
import { saveProject } from './helpers/electron-editor'
import { launch } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const element = (key: string, name: string, body: string): string =>
  `<definition version="0.100.0" type="element" link_type="simple" width="20" height="60" hotspot_x="10" hotspot_y="30">` +
  `<uuid uuid="{00000000-0000-0000-0000-0000000000${key}}"/><names><name lang="en">${name}</name></names>` +
  `<description>${body}<line x1="0" y1="-30" x2="0" y2="-10" style="line-style:normal;line-weight:normal;filling:none;color:black"/>` +
  `<line x1="0" y1="10" x2="0" y2="30" style="line-style:normal;line-weight:normal;filling:none;color:black"/>` +
  `<terminal x="0" y="-30" orientation="n" name="1" uuid="{10000000-0000-0000-0000-0000000000${key}}" type="Generic"/>` +
  `<terminal x="0" y="30" orientation="s" name="2" uuid="{20000000-0000-0000-0000-0000000000${key}}" type="Generic"/>` +
  `</description></definition>`
const box =
  '<rect x="-6" y="-10" width="12" height="20" style="line-style:normal;line-weight:normal;filling:none;color:black"/>'
const blade =
  '<line x1="0" y1="-10" x2="-8" y2="10" style="line-style:normal;line-weight:normal;filling:none;color:black"/>'

const ELEMENTS: Record<string, string> = {
  'fuse.elmt': element('01', 'Fuse', box),
  'stop.elmt': element('02', 'Stop push button', blade),
  'start.elmt': element('03', 'Start push button', blade),
  'contact.elmt': element('04', 'Contact', blade),
  'coil.elmt': element('05', 'Coil', box),
}

/** The point on the screen of a point on the sheet, from the transform of the drawing area. */
async function screenPoint(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ([sx, sy]) => {
      const svg = document.querySelector('[data-testid="schematic-canvas"]') as SVGSVGElement
      const g = svg.querySelector(':scope > g') as SVGGElement
      const m = /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(g.getAttribute('transform') ?? '')
      if (!m) throw new Error('no view transform')
      const r = svg.getBoundingClientRect()
      return { x: r.left + Number(m[1]) + sx * Number(m[3]), y: r.top + Number(m[2]) + sy * Number(m[3]) }
    },
    [x, y],
  )
}

async function place(page: Page, name: string, x: number, y: number): Promise<void> {
  const search = page.getByRole('searchbox', { name: 'Search symbols' })
  await search.fill(name)
  await page.getByRole('button', { name: `Place ${name}`, exact: true }).click()
  const p = await screenPoint(page, x, y)
  await page.mouse.click(p.x, p.y)
}

async function wire(page: Page, from: string, to: string): Promise<void> {
  await page.getByLabel(from, { exact: true }).click({ force: true })
  await page.getByLabel(to, { exact: true }).click({ force: true })
}

const openSchematic = async (page: Page, projectName: string) => {
  await page.getByText(projectName, { exact: true }).first().click({ timeout: 30000 })
  await page.getByRole('button', { name: 'Open schematic' }).click({ timeout: 30000 })
  await expect(page.getByTestId('schematic-canvas')).toBeVisible({ timeout: 30000 })
}

test('a motor start circuit is drawn, saved, opened again, and exported to PDF', async () => {
  test.setTimeout(240000)
  const name = 'motor_start'
  const { project, userData } = writeStProgramProject('ioloom-e2e-schematic', {
    name,
    program: 'PROGRAM main\n  VAR\n    x : INT;\n  END_VAR\n\nx := 1;\n\nEND_PROGRAM\n',
    enums: [],
  })
  const library = join(userData, 'ioloom', 'symbols', 'course')
  mkdirSync(library, { recursive: true })
  for (const [file, xml] of Object.entries(ELEMENTS)) writeFileSync(join(library, file), xml)
  const pdfPath = join(project, '..', 'motor-start.pdf')

  let app: ElectronApplication | undefined
  try {
    // Draw.
    ;({ app } = await launch(userData))
    let page = await app.firstWindow()
    for (const w of app.windows()) if (w.url().includes('index.html')) page = w
    await openSchematic(page, name)

    await place(page, 'Fuse', 300, 150)
    await place(page, 'Stop push button', 300, 250)
    await place(page, 'Start push button', 300, 350)
    await place(page, 'Contact', 400, 350)
    await place(page, 'Coil', 300, 470)
    await expect(page.locator('g[data-designation]')).toHaveCount(5)

    // The contact joins the relay of the coil.
    await page.locator('[data-designation="-K1"] rect').first().click({ force: true })
    const designation = page.getByLabel('Designation', { exact: true })
    await designation.fill('-K2')
    await designation.press('Enter')
    await expect(page.locator('[data-designation="-K2"]')).toHaveCount(2)

    await page.getByRole('button', { name: 'Wire', exact: true }).click()
    await wire(page, 'Terminal 2 of -F1', 'Terminal 1 of -S1')
    await wire(page, 'Terminal 2 of -S1', 'Terminal 1 of -S2')
    await page.getByRole('button', { name: 'Wire', exact: true }).click()
    // Two placements of -K2: the contact is the first in the drawing order.
    const k2 = page.locator('[data-designation="-K2"]')
    await page.getByLabel('Terminal 2 of -S1', { exact: true }).click({ force: true })
    await k2.nth(0).getByLabel('Terminal 1 of -K2', { exact: true }).click({ force: true })
    await page.getByLabel('Terminal 2 of -S2', { exact: true }).click({ force: true })
    await k2.nth(1).getByLabel('Terminal 1 of -K2', { exact: true }).click({ force: true })
    await k2.nth(0).getByLabel('Terminal 2 of -K2', { exact: true }).click({ force: true })
    await k2.nth(1).getByLabel('Terminal 1 of -K2', { exact: true }).click({ force: true })
    await expect(page.locator('g[data-wire]')).toHaveCount(5)

    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await page.keyboard.press('Escape')
    const title = page.getByLabel('Title', { exact: true })
    await title.fill('Motor start circuit')
    await title.press('Enter')

    // Save.
    await saveProject(app)
    await expect.poll(() => existsSync(join(project, 'ioloom', 'ioloom.json')), { timeout: 30000 }).toBe(true)
    await closeApp(app)
    app = undefined

    // Open again.
    ;({ app } = await launch(userData))
    page = await app.firstWindow()
    for (const w of app.windows()) if (w.url().includes('index.html')) page = w
    await openSchematic(page, name)
    await expect(page.locator('g[data-designation]')).toHaveCount(5)
    await expect(page.locator('g[data-wire]')).toHaveCount(5)
    for (const d of ['-F1', '-S1', '-S2']) await expect(page.locator(`[data-designation="${d}"]`)).toHaveCount(1)
    await expect(page.locator('[data-designation="-K2"]')).toHaveCount(2)
    await expect(page.getByRole('tab', { name: '1 Motor start circuit' })).toBeVisible()

    // Export to PDF. The save dialog of the main process gives the path of the test.
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as typeof dialog.showSaveDialog
    }, pdfPath)
    await page.getByText('Exchange', { exact: true }).click()
    await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Exported to', { timeout: 30000 })
    const pdf = await PDFDocument.load(readFileSync(pdfPath))
    // The table of contents, then the one sheet.
    expect(pdf.getPageCount()).toBe(2)
    expect(pdf.getPage(1).getSize()).toEqual({ width: 1190, height: 842 })
  } finally {
    await closeApp(app)
  }
})
