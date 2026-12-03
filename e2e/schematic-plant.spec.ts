/**
 * The exit test of P6 (docs/roadmap.md): a tank fill exercise runs with no hardware, and a broken
 * wire shows in the program.
 *
 * The course example Tank Fill opens from the start screen. The Debugger button builds it and
 * starts the simulator, and the plant model fills the tank while the program opens the fill valve
 * -Y1. At the high level switch -B2 the program closes the valve. A break of the wire of -B2 makes
 * the program read HighLevel as FALSE in a full tank, so it opens the valve again and the tank
 * overflows.
 *
 * The build needs the Arduino AVR core and arduino-cli, as in schematic-live.spec.ts.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Page, test } from '@playwright/test'

import { SOURCE_USER_DATA } from './helpers/arduino-build-project'
import { launch, quitApp } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const AVR_CORE = join(SOURCE_USER_DATA, 'arduino', 'data', 'packages', 'arduino', 'hardware', 'avr')
const EXAMPLE = join(__dirname, '..', 'resources', 'examples', 'tank_fill', 'ioloom')

test.skip(!existsSync(AVR_CORE), `no Arduino AVR core in ${AVR_CORE}`)

/** The ID of the wire that joins the level switch -B2 to its input channel, from the example files. */
function wireOfB2(): string {
  const devices = JSON.parse(readFileSync(join(EXAMPLE, 'devices.json'), 'utf8')) as {
    devices: { id: string; designation: string }[]
  }
  const b2 = devices.devices.find((d) => d.designation === '-B2')!.id
  const root = JSON.parse(readFileSync(join(EXAMPLE, 'ioloom.json'), 'utf8')) as { sheets: string[] }
  const sheet = JSON.parse(readFileSync(join(EXAMPLE, 'sheets', `${root.sheets[0]}.json`), 'utf8')) as {
    sheet: {
      placements: { id: string; deviceId: string }[]
      wires: { id: string; from: { placementId: string }; to: { placementId: string } }[]
    }
  }
  const placement = sheet.sheet.placements.find((p) => p.deviceId === b2)!.id
  return sheet.sheet.wires.find((w) => w.from.placementId === placement || w.to.placementId === placement)!.id
}

const level = async (page: Page): Promise<number> =>
  Number(await page.getByRole('meter', { name: 'Level of Tank' }).getAttribute('aria-valuenow'))

const value = (page: Page, signal: string) => page.getByLabel(`Value of ${signal}`, { exact: true })

test('a tank fill exercise runs with no hardware, and a broken wire shows in the program', async () => {
  test.setTimeout(600000)
  const { userData } = writeStProgramProject('ioloom-e2e-plant', {
    name: 'some_project',
    program: 'PROGRAM main\nEND_PROGRAM\n',
    enums: [],
  })
  const { app, page } = await launch(userData)
  try {
    // The course example opens from the start screen, with its schematic and its plant.
    await page.getByLabel('Example projects').getByText('Tank Fill', { exact: true }).click({ timeout: 60000 })
    await page.getByRole('button', { name: 'Open schematic' }).click({ timeout: 30000 })
    await expect(page.getByTestId('schematic-canvas')).toBeVisible({ timeout: 30000 })
    await expect(page.locator('g[data-designation="-B2"]')).toHaveCount(1)

    // Start the simulator from the program.
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })
    await page.getByRole('button', { name: 'Debugger' }).click()
    await page.getByRole('button', { name: 'Yes' }).click({ timeout: 30000 })
    await expect(page.getByTestId('scan-step-pause')).toBeVisible({ timeout: 480000 })

    // The plant runs: the tank is at its initial level of 10 percent, and the valve is closed.
    await page.getByRole('tab', { name: /^Schematic/ }).click()
    await page.getByRole('tab', { name: /^Plant/ }).click()
    await expect(page.getByRole('status', { name: 'Plant state' })).toHaveText(/The plant runs\./, { timeout: 30000 })
    expect(await level(page)).toBe(10)

    // Start: the program opens the fill valve, and the tank fills to the high level switch.
    await page.getByRole('tab', { name: /^Signals/ }).click()
    const start = page.locator('[data-live-signal="Start"]')
    await start.getByRole('button', { name: 'Force TRUE', exact: true }).click()
    await expect(value(page, 'FillValve')).toHaveText('TRUE', { timeout: 30000 })
    await start.getByRole('button', { name: 'Force FALSE', exact: true }).click()
    await expect(value(page, 'HighLevel')).toHaveText('TRUE (forced)', { timeout: 60000 })
    await expect(value(page, 'FillValve')).toHaveText('FALSE', { timeout: 30000 })
    await page.getByRole('tab', { name: /^Plant/ }).click()
    const full = await level(page)
    expect(full).toBeGreaterThanOrEqual(80)
    await page.waitForTimeout(2000)
    expect(await level(page)).toBeLessThan(90)

    // Break the wire of -B2. The program reads HighLevel as FALSE, opens the valve, and the tank overflows.
    await page.getByRole('tab', { name: /Tank fill/ }).click()
    const wire = wireOfB2()
    // Click on the middle of the first segment of the wire. The middle of its box can be off the wire.
    const at = await page.evaluate((id) => {
      const line = document.querySelector(`[data-wire="${id}"] polyline`) as SVGPolylineElement
      const [a, b] = [line.points.getItem(0), line.points.getItem(1)]
      const m = new DOMPoint((a.x + b.x) / 2, (a.y + b.y) / 2).matrixTransform(line.getScreenCTM()!)
      return { x: m.x, y: m.y }
    }, wire)
    await page.mouse.click(at.x, at.y)
    await page.getByRole('button', { name: 'Break wire', exact: true }).click()
    await expect(page.locator(`[data-wire="${wire}"]`)).toHaveAttribute('data-broken', 'true')
    await page.getByRole('tab', { name: /^Signals/ }).click()
    await expect(value(page, 'HighLevel')).toHaveText('FALSE (forced)', { timeout: 30000 })
    await expect(value(page, 'FillValve')).toHaveText('TRUE', { timeout: 30000 })
    await page.getByRole('tab', { name: /^Plant/ }).click()
    await expect.poll(() => level(page), { timeout: 30000 }).toBe(100)
    await expect(page.getByLabel('Faults')).toContainText('Broken wire from -B2 to -A1')
  } finally {
    await quitApp(app, page)
  }
})
