/**
 * @jest-environment node
 */
// The course example "Traffic Light Remote I/O" (roadmap P15): the editor reads its remote device,
// each IO point has the global variable of the program at its address, and the plan reads and
// writes the coils of a simulated Modbus TCP server.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parseRawProjectFiles } from '../../../backend/shared/utils/parse-project-files'
import { ModbusTcpClient } from '../modbus-tcp-client'
import { idleRemoteIo, remoteIoPlan, remoteIoTick } from '../remote-io'
import { startTestModbusServer } from '../test-server'

const EXAMPLE = join(__dirname, '..', '..', '..', '..', 'resources', 'examples', 'traffic_light_remote')
const read = (path: string): string => readFileSync(join(EXAMPLE, path), 'utf8')
const files = (folder: string) =>
  readdirSync(join(EXAMPLE, folder)).map((name) => ({
    relativePath: `${folder}/${name}`,
    content: read(`${folder}/${name}`),
  }))

function project() {
  const parsed = parseRawProjectFiles({
    projectPath: EXAMPLE,
    projectJson: read('project.json'),
    deviceConfig: read('devices/configuration.json'),
    pinMapping: read('devices/pin-mapping.json'),
    libraryManifest: '',
    pouFiles: files('pous/programs'),
    serverFiles: [],
    remoteDeviceFiles: files('devices/remote'),
    dataTypeFiles: [],
    hmiFiles: [],
  })
  return parsed.projectData
}

it('reads the remote device of the example, with a global variable at the address of each IO point', () => {
  const data = project()
  const plan = remoteIoPlan(data.remoteDevices)
  expect(plan.problems).toEqual([])
  const globals = new Map(data.configurations.resource.globalVariables.map((g) => [g.location, g.name]))
  const points = plan.groups.flatMap((g) =>
    g.points.map((p) => `${globals.get(p.address)}@${g.functionCode}:${p.address}`),
  )
  expect(points).toEqual(['Run@1:%IX0.0', 'Red@15:%QX0.0', 'Yellow@15:%QX0.1', 'Green@15:%QX0.2'])
})

it('reads coil 0 into Run and writes the lamps to coils 8 to 10 of a simulated server', async () => {
  const server = await startTestModbusServer()
  const data = project()
  const device = data.remoteDevices![0]
  const plan = remoteIoPlan([
    { ...device, modbusTcpConfig: { ...device.modbusTcpConfig!, host: '127.0.0.1', port: server.port } },
  ])
  const client = new ModbusTcpClient({ host: '127.0.0.1', port: server.port, timeoutMs: 500 })
  const plc = new Map([
    ['%QX0.0', 'TRUE'],
    ['%QX0.1', 'FALSE'],
    ['%QX0.2', 'TRUE'],
  ])
  try {
    server.tables.coils[0] = true
    const state = await remoteIoTick(
      plan,
      idleRemoteIo(),
      {
        read: (a) => plc.get(a),
        force: (a, v) => {
          plc.set(a, v)
          return Promise.resolve(null)
        },
      },
      (_e, unit, pdu) => client.transact(unit, pdu),
      0,
    )
    expect(state.errors).toEqual(new Map())
    expect(plc.get('%IX0.0')).toBe('TRUE')
    expect(server.tables.coils.slice(8, 11)).toEqual([true, false, true])
  } finally {
    client.close()
    await server.close()
  }
})
