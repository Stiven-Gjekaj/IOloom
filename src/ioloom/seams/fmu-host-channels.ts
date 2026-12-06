// The IPC channels of the FMU helper, and the messages between the main process and the utility
// process that holds the helpers. The preload script imports this file, so it imports nothing of
// Node: a preload in a sandbox has no Node modules.
import type { FmuSetup } from '../model/fmu'
import type { FmuGet, FmuSet, FmuStartResult, FmuTickResult } from '../schematic/host'

export const FMU_HOST_CHANNELS = {
  store: 'ioloom:fmu:store',
  start: 'ioloom:fmu:start',
  tick: 'ioloom:fmu:tick',
  stop: 'ioloom:fmu:stop',
} as const

/** What the FMU setup gives to the helper. */
export type FmuStartSetup = Pick<
  FmuSetup,
  'id' | 'fileName' | 'fmiVersion' | 'modelIdentifier' | 'token' | 'interfaces'
>

/** A request from the main process to the utility process. */
export type FmuHostRequest =
  | { id: number; op: 'start'; fmu: FmuStartSetup; fmuFile: string; helper: string }
  | { id: number; op: 'tick'; fmuId: string; sets: FmuSet[]; h: number; gets: FmuGet[] }
  | { id: number; op: 'stop'; fmuId: string }

/** The answer of the utility process. */
export type FmuHostReply =
  | { id: number; ok: true; result: FmuStartResult | FmuTickResult | null }
  | { id: number; ok: false; error: string }
