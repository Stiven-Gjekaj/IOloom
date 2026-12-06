// Seam: the IPC handlers of the FMU helper, in the Electron main process. The main process does not
// run an FMU. It sends each request to a utility process, which holds one helper process for each
// FMU. If the utility process stops or does not answer, the main process stops it, gives a
// message, and starts a new one on the next request.
import { join } from 'node:path'

import type { IpcMain } from 'electron'
import { z } from 'zod'

import { fmuSetupSchema } from '../model/fmu'
import { fmuFilePath, writeFmuFile } from '../project/schematic-folder'
import { FMU_HOST_CHANNELS, type FmuHostReply, type FmuHostRequest, type FmuStartSetup } from './fmu-host-channels'
import { START_TIMEOUT_MS, TICK_TIMEOUT_MS } from './fmu-host-client'

export { FMU_HOST_CHANNELS }

const value = z.object({ type: z.string().regex(/^[A-Za-z0-9]+$/), vr: z.number().int().nonnegative() })
const tickSchema = z.object({
  fmuId: z.string().min(1),
  sets: z.array(value.extend({ value: z.string().regex(/^[-+0-9.eE]+$/) })),
  h: z.number().positive().finite(),
  gets: z.array(value),
})

/** What the main process needs of a utility process. */
export interface FmuUtility {
  postMessage(message: FmuHostRequest): void
  on(event: 'message', listener: (reply: FmuHostReply) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
  kill(): boolean
}

export interface FmuHostMainDeps {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  /** The path of the helper binary, `ioloom-fmu-host` or `ioloom-fmu-host.exe`. */
  helperPath: string
  /** Starts the utility process of the helpers. */
  fork: () => FmuUtility
  /** The extra time of the utility process over the time of the helper, in milliseconds. */
  graceMs?: number
}

/** The path of the helper: in `resources/bin` of a packaged app, or of the repository. */
export function fmuHelperPath(options: {
  isPackaged: boolean
  resourcesPath: string
  cwd: string
  platform: NodeJS.Platform
  arch: string
}): string {
  const name = options.platform === 'win32' ? 'ioloom-fmu-host.exe' : 'ioloom-fmu-host'
  return options.isPackaged
    ? join(options.resourcesPath, 'bin', name)
    : join(options.cwd, 'resources', 'bin', options.platform, options.arch, name)
}

/** Registers the handlers. A second call replaces them. */
export function registerFmuHostIpc(deps: FmuHostMainDeps): void {
  const grace = deps.graceMs ?? 2000
  let utility: FmuUtility | null = null
  let next = 0
  const pending = new Map<number, { done: (r: FmuHostReply) => void; timer: ReturnType<typeof setTimeout> }>()

  const fail = (id: number, error: string) => {
    const p = pending.get(id)
    if (!p) return
    pending.delete(id)
    clearTimeout(p.timer)
    p.done({ id, ok: false, error })
  }

  const current = (): FmuUtility => {
    if (utility) return utility
    const u = deps.fork()
    u.on('message', (reply) => {
      const p = pending.get(reply.id)
      if (!p) return
      pending.delete(reply.id)
      clearTimeout(p.timer)
      p.done(reply)
    })
    u.on('exit', (code) => {
      if (utility === u) utility = null
      for (const id of [...pending.keys()])
        fail(id, `The process of the FMU helpers stopped with the code ${code}. Start the debug session again.`)
    })
    utility = u
    return u
  }

  type Request = FmuHostRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never

  const send = (request: Request, timeoutMs: number): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const id = ++next
      const u = current()
      const timer = setTimeout(() => {
        // The utility process does not answer: it stops, and each FMU in it stops.
        if (utility === u) utility = null
        fail(id, 'The process of the FMU helpers did not answer, so IOloom stopped it.')
        u.kill()
      }, timeoutMs + grace)
      pending.set(id, {
        timer,
        done: (reply) => (reply.ok ? resolve(reply.result) : reject(new Error(reply.error))),
      })
      u.postMessage({ ...request, id })
    })

  const handlers: Record<string, (event: unknown, ...args: unknown[]) => Promise<unknown>> = {
    [FMU_HOST_CHANNELS.store]: async (_e, projectPath, fmuId, data) => {
      if (typeof projectPath !== 'string' || typeof fmuId !== 'string' || !(data instanceof Uint8Array))
        throw new Error('The FMU file request is not valid.')
      await writeFmuFile(projectPath, fmuId, data)
    },
    [FMU_HOST_CHANNELS.start]: async (_e, projectPath, setup) => {
      const fmu = fmuSetupSchema.safeParse(setup)
      if (typeof projectPath !== 'string' || !fmu.success) throw new Error('The FMU start request is not valid.')
      const start: FmuStartSetup = {
        id: fmu.data.id,
        fileName: fmu.data.fileName,
        fmiVersion: fmu.data.fmiVersion,
        modelIdentifier: fmu.data.modelIdentifier,
        token: fmu.data.token,
        interfaces: fmu.data.interfaces,
      }
      return send(
        { op: 'start', fmu: start, fmuFile: fmuFilePath(projectPath, start.id), helper: deps.helperPath },
        START_TIMEOUT_MS,
      )
    },
    [FMU_HOST_CHANNELS.tick]: async (_e, fmuId, sets, h, gets) => {
      const valid = tickSchema.safeParse({ fmuId, sets, h, gets })
      if (!valid.success) throw new Error('The FMU tick request is not valid.')
      return send({ op: 'tick', ...valid.data }, TICK_TIMEOUT_MS)
    },
    [FMU_HOST_CHANNELS.stop]: async (_e, fmuId) => {
      if (typeof fmuId !== 'string') throw new Error('The FMU stop request is not valid.')
      if (!utility) return null
      return send({ op: 'stop', fmuId }, TICK_TIMEOUT_MS)
    },
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    deps.ipcMain.removeHandler(channel)
    deps.ipcMain.handle(channel, handler)
  }
}
