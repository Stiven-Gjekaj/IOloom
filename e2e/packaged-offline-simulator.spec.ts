/**
 * The exit test of P1: a packaged app simulates a program with no network.
 *
 * The app starts with an empty profile, so it has no arduino:avr core of its own. The
 * proxy settings of the app and of arduino-cli point at a closed port, so a download
 * cannot succeed. The core must come from the copy in the installer. The Debugger
 * button then builds the firmware, starts the simulator and shows the live value of
 * the program.
 *
 * Runs only when IOLOOM_E2E_PACKAGED_APP names the executable of a packaged app, for
 * example "release/build/mac-arm64/OpenPLC Editor.app/Contents/MacOS/OpenPLC Editor".
 * Set OPENPLC_E2E_SOURCE_USER_DATA to an empty folder, so that the test profile does
 * not link the arduino-cli data of your own editor.
 */
import { _electron as electron, expect, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { SOURCE_USER_DATA } from './helpers/arduino-build-project'
import { quitApp } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const PACKAGED_APP = process.env.IOLOOM_E2E_PACKAGED_APP ?? ''
const CLOSED_PORT_PROXY = 'http://127.0.0.1:9'
const PROJECT_NAME = 'offline_sim'
const PROGRAM = 'PROGRAM main\n  VAR\n    counter : INT := 0;\n  END_VAR\n\ncounter := counter + 1;\n\nEND_PROGRAM\n'

test.skip(PACKAGED_APP === '' || !existsSync(PACKAGED_APP), 'IOLOOM_E2E_PACKAGED_APP names no packaged app')

test('a packaged app simulates a program with no network', async () => {
  test.setTimeout(900000)
  expect(existsSync(join(SOURCE_USER_DATA, 'arduino', 'data')), 'the profile must start with no core').toBe(false)

  const { project, userData } = writeStProgramProject('openplc-e2e-packaged-offline', {
    name: PROJECT_NAME,
    program: PROGRAM,
    enums: [],
  })
  const configPath = join(project, 'devices', 'configuration.json')
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>
  writeFileSync(configPath, JSON.stringify({ ...config, deviceBoard: 'OpenPLC Simulator' }))

  // arduino-cli does not read HTTP_PROXY. It reads its own setting from ARDUINO_NETWORK_PROXY.
  const proxy = {
    HTTP_PROXY: CLOSED_PORT_PROXY,
    HTTPS_PROXY: CLOSED_PORT_PROXY,
    NO_PROXY: '',
    ARDUINO_NETWORK_PROXY: CLOSED_PORT_PROXY,
  }
  const app = await electron.launch({
    executablePath: PACKAGED_APP,
    args: [`--user-data-dir=${userData}`],
    env: { ...process.env, ...proxy, http_proxy: proxy.HTTP_PROXY, https_proxy: proxy.HTTPS_PROXY },
  })
  let page = await app.firstWindow()
  for (const deadline = Date.now() + 60000; !page.url().includes('index.html') && Date.now() < deadline; ) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    page = app.windows().find((w) => w.url().includes('index.html')) ?? page
  }

  try {
    await page.getByText(PROJECT_NAME, { exact: true }).first().click({ timeout: 60000 })
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })
    await page.getByRole('button', { name: 'Debugger' }).click()
    await page.getByRole('button', { name: 'Yes' }).click({ timeout: 30000 })

    // The live value of `counter` shows, and it moves: the simulator runs the program.
    const value = page.locator('.debug-inline-value').first()
    await expect(value).toBeVisible({ timeout: 600000 })
    const read = async () => Number(/-?\d+/.exec((await value.textContent()) ?? '')?.[0] ?? Number.NaN)
    const first = await read()
    await expect.poll(read, { timeout: 15000 }).not.toBe(first)

    // The core came from the installer copy.
    const avr = join(userData, 'arduino', 'data', 'packages', 'arduino', 'hardware', 'avr')
    expect(readdirSync(avr).length).toBeGreaterThan(0)
  } finally {
    await quitApp(app, page)
  }
})
