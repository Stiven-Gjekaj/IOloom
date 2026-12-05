/**
 * The software part of the exit test of P15 (docs/roadmap.md): the simulator is the Modbus TCP
 * client of a remote I/O device.
 *
 * The course example Traffic Light Remote I/O runs on the simulator. A simulated Modbus TCP server
 * in the test takes the place of the class M251. The program reads coil 0 of the server into Run,
 * and writes Red, Yellow and Green to coils 8, 9 and 10. While Run is FALSE the light stays red.
 *
 * The build needs the Arduino AVR core and arduino-cli, as in schematic-live.spec.ts.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { startTestModbusServer, type TestModbusServer } from '../src/ioloom/remote/test-server'
import { SOURCE_USER_DATA } from './helpers/arduino-build-project'
import { launch, quitApp } from './helpers/ethercat-project'
import { writeStProgramProject } from './helpers/st-program-project'

const AVR_CORE = join(SOURCE_USER_DATA, 'arduino', 'data', 'packages', 'arduino', 'hardware', 'avr')
const EXAMPLE = join(__dirname, '..', 'resources', 'examples', 'traffic_light_remote')
const NAME = 'traffic_light_remote'

test.skip(!existsSync(AVR_CORE), `no Arduino AVR core in ${AVR_CORE}`)

/** A copy of the example in a test profile, with its remote device on the simulated server. */
function writeProject(port: number): string {
  const { project, userData } = writeStProgramProject('ioloom-e2e-remote-io', {
    name: NAME,
    program: 'PROGRAM main\nEND_PROGRAM\n',
    enums: [],
  })
  cpSync(EXAMPLE, project, { recursive: true })
  const projectFile = join(project, 'project.json')
  const json = JSON.parse(readFileSync(projectFile, 'utf8')) as { meta: { name: string } }
  json.meta.name = NAME
  writeFileSync(projectFile, JSON.stringify(json))
  const remoteFile = join(project, 'devices', 'remote', 'M251.json')
  const remote = JSON.parse(readFileSync(remoteFile, 'utf8')) as { modbusTcpConfig: Record<string, unknown> }
  remote.modbusTcpConfig = { ...remote.modbusTcpConfig, host: '127.0.0.1', port }
  writeFileSync(remoteFile, JSON.stringify(remote))
  return userData
}

const lamps = (server: TestModbusServer): boolean[] => server.tables.coils.slice(8, 11)

test('the simulator reads a coil of a Modbus TCP server and writes other coils', async () => {
  test.setTimeout(600000)
  const server = await startTestModbusServer()
  const userData = writeProject(server.port)
  const { app, page } = await launch(userData)
  try {
    await page.getByText(NAME, { exact: true }).first().click({ timeout: 30000 })

    // Start the simulator from the program.
    await page.getByText('main', { exact: true }).first().click({ timeout: 30000 })
    await page.getByRole('button', { name: 'Debugger' }).click()
    await page.getByRole('button', { name: 'Yes' }).click({ timeout: 30000 })
    await expect(page.getByTestId('scan-step-pause')).toBeVisible({ timeout: 480000 })

    // Coil 0 is FALSE, so Run is FALSE, and the program writes red to the server.
    await expect.poll(() => lamps(server), { timeout: 60000 }).toEqual([true, false, false])
    expect(server.requests).toContain(1)
    expect(server.requests).toContain(15)

    // Coil 0 goes TRUE: the light runs to red and yellow (after 5 s), then to green (after 1 s more).
    server.tables.coils[0] = true
    await expect.poll(() => lamps(server), { timeout: 30000 }).toEqual([true, true, false])
    await expect.poll(() => lamps(server), { timeout: 30000 }).toEqual([false, false, true])

    // Coil 0 goes FALSE again: the light goes back to red.
    server.tables.coils[0] = false
    await expect.poll(() => lamps(server), { timeout: 30000 }).toEqual([true, false, false])
  } finally {
    await quitApp(app, page)
    await server.close()
  }
})
