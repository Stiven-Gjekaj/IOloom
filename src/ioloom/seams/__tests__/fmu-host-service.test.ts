/**
 * @jest-environment node
 */
// The service of the utility process. With FMU_HOST and REFERENCE_FMUS set, a test runs the
// BouncingBall FMU of this computer through the service, as the app does.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import JSZip from 'jszip'

import type { FmuStartSetup } from '../fmu-host-channels'
import { binaryFolders } from '../fmu-host-client'
import { createFmuHostService } from '../fmu-host-service'

const fmu: FmuStartSetup = {
  id: 'f1',
  fileName: 'M.fmu',
  fmiVersion: '2.0',
  modelIdentifier: 'M',
  token: '{1}',
  interfaces: ['CoSimulation'],
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ioloom-fmu-service-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('the service of the FMU helpers', () => {
  it('says why an FMU cannot run in the helper', async () => {
    const service = createFmuHostService()
    const start = (extra: object) =>
      service.handle({ id: 1, op: 'start', fmu, fmuFile: join(dir, 'M.fmu'), helper: process.execPath, ...extra })
    const reason = async (extra: object) => {
      const r = await start(extra)
      return r.ok && r.result && 'status' in r.result && r.result.status === 'unavailable' ? r.result.reason : r
    }
    expect(await reason({ fmu: { ...fmu, interfaces: ['ModelExchange'] } })).toMatch('runs only Co-Simulation')
    expect(await reason({ helper: join(dir, 'none') })).toMatch('has no FMU helper')
    expect(await reason({})).toMatch('has no copy of M.fmu')
    const zip = new JSZip()
    zip.file('binaries/nowhere/M.so', 'x')
    writeFileSync(join(dir, 'M.fmu'), await zip.generateAsync({ type: 'uint8array' }))
    expect(await reason({})).toMatch('M.fmu has no binary for this computer')
  })

  it('refuses a tick of an FMU that does not run', async () => {
    expect(await createFmuHostService().handle({ id: 2, op: 'tick', fmuId: 'x', sets: [], h: 0.1, gets: [] })).toEqual({
      id: 2,
      ok: false,
      error: 'The FMU does not run.',
    })
  })
})

const helper = process.env.FMU_HOST
const referenceFmus = process.env.REFERENCE_FMUS
;(helper && referenceFmus ? it : it.skip)('runs BouncingBall in the helper and stops it', async () => {
  const data = new Uint8Array(readFileSync(join(referenceFmus!, '3.0', 'BouncingBall.fmu')))
  const zip = await JSZip.loadAsync(data)
  if (
    !binaryFolders(process.platform, process.arch).some((f) =>
      zip.file(
        `binaries/${f}/BouncingBall${process.platform === 'win32' ? '.dll' : process.platform === 'darwin' ? '.dylib' : '.so'}`,
      ),
    )
  ) {
    console.log('The Reference FMUs have no BouncingBall binary for this computer.')
    return
  }
  writeFileSync(join(dir, 'b.fmu'), data)
  const service = createFmuHostService()
  const ball: FmuStartSetup = {
    id: 'b',
    fileName: 'BouncingBall.fmu',
    fmiVersion: '3.0',
    modelIdentifier: 'BouncingBall',
    token: '{1AE5E10D-9521-4DE3-80B9-D0EAAA7D5AF1}',
    interfaces: ['CoSimulation'],
  }
  expect(await service.handle({ id: 1, op: 'start', fmu: ball, fmuFile: join(dir, 'b.fmu'), helper: helper! })).toEqual(
    {
      id: 1,
      ok: true,
      result: { status: 'ready' },
    },
  )
  const r = await service.handle({
    id: 2,
    op: 'tick',
    fmuId: 'b',
    sets: [],
    h: 0.01,
    gets: [{ type: 'Float64', vr: 1 }],
  })
  expect(r).toEqual({ id: 2, ok: true, result: { time: 0.01, end: false, values: ['0.99955855000000005'] } })
  await service.handle({ id: 3, op: 'stop', fmuId: 'b' })
  expect((await service.handle({ id: 4, op: 'tick', fmuId: 'b', sets: [], h: 0.01, gets: [] })).ok).toBe(false)
})
