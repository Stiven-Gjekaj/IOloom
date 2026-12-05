/**
 * @jest-environment node
 */
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { FmuSetup } from '../../model/fmu'
import type { FmuHostReply, FmuHostRequest } from '../fmu-host-channels'
import { FMU_HOST_CHANNELS, fmuHelperPath, type FmuUtility, registerFmuHostIpc } from '../fmu-host-main'

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>

/** A utility process that answers with a function of the test. */
function fakeUtility(answer: (r: FmuHostRequest) => FmuHostReply | null) {
  const forks: (FmuUtility & EventEmitter & { requests: FmuHostRequest[]; killed: boolean })[] = []
  const fork = () => {
    const u = Object.assign(new EventEmitter(), {
      requests: [] as FmuHostRequest[],
      killed: false,
      postMessage(r: FmuHostRequest) {
        u.requests.push(r)
        const reply = answer(r)
        if (reply) setImmediate(() => u.emit('message', reply))
      },
      kill() {
        u.killed = true
        u.emit('exit', 9)
        return true
      },
    })
    forks.push(u)
    return u
  }
  return { fork, forks }
}

function register(answer: (r: FmuHostRequest) => FmuHostReply | null) {
  const handlers = new Map<string, Handler>()
  const ipcMain = {
    handle: (c: string, h: Handler) => handlers.set(c, h),
    removeHandler: (c: string) => handlers.delete(c),
  }
  const utility = fakeUtility(answer)
  registerFmuHostIpc({ ipcMain: ipcMain as never, helperPath: '/bin/helper', fork: utility.fork, graceMs: 0 })
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args)
  return { call, utility }
}

const setup: FmuSetup = {
  id: 'f1',
  fileName: 'Tank.fmu',
  modelName: 'Tank',
  fmiVersion: '2.0',
  modelIdentifier: 'Tank',
  token: '{1}',
  interfaces: ['CoSimulation'],
  platforms: ['linux64'],
  hasSources: false,
  variables: [],
  links: [],
}

let project: string
beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'ioloom-fmu-main-'))
  writeFileSync(join(project, 'project.json'), '{}')
})
afterEach(() => rmSync(project, { recursive: true, force: true }))

describe('the IPC of the FMU helper', () => {
  it('keeps the copy of an FMU in the project folder', async () => {
    const { call } = register(() => null)
    await call(FMU_HOST_CHANNELS.store, project, 'f1', new Uint8Array([80, 75]))
    expect(readFileSync(join(project, 'ioloom', 'fmu', 'f1.fmu'))).toEqual(Buffer.from([80, 75]))
    await expect(call(FMU_HOST_CHANNELS.store, project, 'f1', 'text')).rejects.toThrow('not valid')
  })

  it('sends a start and a tick to one utility process, with the copy and the helper', async () => {
    const { call, utility } = register((r) =>
      r.op === 'start'
        ? { id: r.id, ok: true, result: { status: 'ready' } }
        : { id: r.id, ok: true, result: { time: 0.2, end: false, values: ['1.5'] } },
    )
    expect(await call(FMU_HOST_CHANNELS.start, project, setup)).toEqual({ status: 'ready' })
    expect(await call(FMU_HOST_CHANNELS.tick, 'f1', [], 0.2, [{ type: 'Real', vr: 1 }])).toEqual({
      time: 0.2,
      end: false,
      values: ['1.5'],
    })
    expect(utility.forks).toHaveLength(1)
    expect(utility.forks[0].requests[0]).toMatchObject({
      op: 'start',
      fmu: { id: 'f1', modelIdentifier: 'Tank', fmiVersion: '2.0', token: '{1}' },
      fmuFile: join(project, 'ioloom', 'fmu', 'f1.fmu'),
      helper: '/bin/helper',
    })
    await expect(call(FMU_HOST_CHANNELS.start, project, { id: 'x' })).rejects.toThrow('not valid')
    await expect(call(FMU_HOST_CHANNELS.tick, 'f1', [], 0, [])).rejects.toThrow('not valid')
  })

  it('gives the fault of a helper as an error', async () => {
    const { call } = register((r) => ({
      id: r.id,
      ok: false,
      error: 'The FMU stopped: the helper stopped with the signal SIGSEGV.',
    }))
    await expect(call(FMU_HOST_CHANNELS.tick, 'f1', [], 0.2, [])).rejects.toThrow('SIGSEGV')
  })

  it('stops a utility process that does not answer, and starts a new one for the next request', async () => {
    jest.useFakeTimers()
    try {
      let silent = true
      const { call, utility } = register((r) => (silent ? null : { id: r.id, ok: true, result: { status: 'ready' } }))
      const tick = call(FMU_HOST_CHANNELS.tick, 'f1', [], 0.2, [])
      jest.advanceTimersByTime(10_000)
      await expect(tick).rejects.toThrow('did not answer, so IOloom stopped it')
      expect(utility.forks[0].killed).toBe(true)
      silent = false
      jest.useRealTimers()
      expect(await call(FMU_HOST_CHANNELS.start, project, setup)).toEqual({ status: 'ready' })
      expect(utility.forks).toHaveLength(2)
    } finally {
      jest.useRealTimers()
    }
  })

  it('fails each request of a utility process that stops', async () => {
    const { call, utility } = register(() => null)
    const tick = call(FMU_HOST_CHANNELS.tick, 'f1', [], 0.2, [])
    utility.forks[0].emit('exit', 1)
    await expect(tick).rejects.toThrow('stopped with the code 1')
  })

  it('finds the helper in a packaged app and in the repository', () => {
    expect(
      fmuHelperPath({ isPackaged: true, resourcesPath: '/app/res', cwd: '/x', platform: 'win32', arch: 'arm64' }),
    ).toBe(join('/app/res', 'bin', 'ioloom-fmu-host.exe'))
    expect(
      fmuHelperPath({ isPackaged: false, resourcesPath: '/r', cwd: '/repo', platform: 'linux', arch: 'x64' }),
    ).toBe(join('/repo', 'resources', 'bin', 'linux', 'x64', 'ioloom-fmu-host'))
  })
})
