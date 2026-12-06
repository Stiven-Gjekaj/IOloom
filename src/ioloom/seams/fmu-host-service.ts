// Seam: the helpers of the FMUs, by FMU ID. The utility process of the FMU helper runs this
// service. Each FMU has its own helper process. This file uses Node.
import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'

import type { FmuStartResult } from '../schematic/host'
import type { FmuHostReply, FmuHostRequest } from './fmu-host-channels'
import { extractFmu, FmuHostSession } from './fmu-host-client'

export interface FmuHostService {
  handle(request: FmuHostRequest): Promise<FmuHostReply>
  /** Stops each helper. */
  stopAll(): Promise<void>
}

export function createFmuHostService(): FmuHostService {
  const sessions = new Map<string, { session: FmuHostSession; dir: string }>()

  const stop = async (fmuId: string) => {
    const s = sessions.get(fmuId)
    if (!s) return
    sessions.delete(fmuId)
    await s.session.stop()
    await rm(s.dir, { recursive: true, force: true })
  }

  const start = async (r: Extract<FmuHostRequest, { op: 'start' }>): Promise<FmuStartResult> => {
    await stop(r.fmu.id)
    if (!r.fmu.interfaces.includes('CoSimulation'))
      return {
        status: 'unavailable',
        reason: 'The FMU is not for Co-Simulation, and the helper runs only Co-Simulation.',
      }
    if (!existsSync(r.helper))
      return { status: 'unavailable', reason: 'This installation of IOloom has no FMU helper.' }
    if (!existsSync(r.fmuFile))
      return { status: 'unavailable', reason: `The project has no copy of ${r.fmu.fileName}. Import the FMU again.` }
    const files = await extractFmu(new Uint8Array(await readFile(r.fmuFile)), r.fmu.modelIdentifier)
    if (!files) return { status: 'unavailable', reason: `${r.fmu.fileName} has no binary for this computer.` }
    try {
      const session = await FmuHostSession.start(r.helper, { ...r.fmu, ...files })
      sessions.set(r.fmu.id, { session, dir: files.dir })
      return { status: 'ready' }
    } catch (e) {
      await rm(files.dir, { recursive: true, force: true })
      throw e
    }
  }

  return {
    async handle(request) {
      try {
        if (request.op === 'start') return { id: request.id, ok: true, result: await start(request) }
        if (request.op === 'stop') {
          await stop(request.fmuId)
          return { id: request.id, ok: true, result: null }
        }
        const s = sessions.get(request.fmuId)
        if (!s) throw new Error('The FMU does not run.')
        try {
          return { id: request.id, ok: true, result: await s.session.tick(request.sets, request.h, request.gets) }
        } catch (e) {
          // A helper with a fault stops. The FMU starts again only on a new start.
          await stop(request.fmuId)
          throw e
        }
      } catch (e) {
        return { id: request.id, ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    },
    async stopAll() {
      await Promise.all([...sessions.keys()].map(stop))
    },
  }
}
