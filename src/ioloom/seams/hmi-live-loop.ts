/**
 * The loop of the live HMI preview: while a debug session runs on the simulator, it runs one cycle of the tag bridge
 * every period, one cycle at a time. A new module of the preview has other tags, so the loop plans them again.
 */
import type { HmiProgramInstance } from '../../backend/shared/hmi/artefact/tag-resolver'
import type { HmiPreviewTag, HmiTagValue } from '../../middleware/shared/ports/hmi-preview-types'
import { type HmiLiveDebugger, type HmiLiveTag, planLiveTags, runLiveCycle, type TargetEndian } from './hmi-live-tags'

/** How often the live preview reads and writes the PLC. */
export const HMI_LIVE_PERIOD_MS = 200

/** The running preview module, as the loop uses it. */
export interface HmiLiveSource {
  tags(): Promise<HmiPreviewTag[]>
  exchange(values: readonly HmiTagValue[]): Promise<HmiTagValue[]>
}

/** What the loop needs of the debug session and the program. */
export interface HmiLiveContext {
  debug: HmiLiveDebugger
  debugMapJson: string
  instances: readonly HmiProgramInstance[]
  endian: TargetEndian
}

export interface HmiLiveStatus {
  /** Tags of the shown module that the PLC serves. */
  tags: number
  /** Why the last cycle failed or a write was refused; null when it went well. */
  error: string | null
}

export interface HmiLiveTimers {
  every(callback: () => void, ms: number): () => void
}

const platformTimers: HmiLiveTimers = {
  every: (callback, ms) => {
    const handle = setInterval(callback, ms)
    return () => clearInterval(handle)
  },
}

export class HmiLiveLoop {
  private tags: HmiLiveTag[] | null = null
  private busy = false
  private stopTimer: (() => void) | null = null
  private stopped = false

  constructor(
    private readonly source: HmiLiveSource,
    private readonly context: () => HmiLiveContext,
    private readonly onStatus: (status: HmiLiveStatus) => void,
    private readonly timers: HmiLiveTimers = platformTimers,
  ) {}

  /** Runs a cycle now and then every HMI_LIVE_PERIOD_MS. */
  start(): void {
    if (this.stopTimer || this.stopped) return
    this.stopTimer = this.timers.every(() => void this.tick(), HMI_LIVE_PERIOD_MS)
    void this.tick()
  }

  /** The preview started another module: its tags are planned again on the next cycle. */
  replan(): void {
    this.tags = null
  }

  stop(): void {
    this.stopped = true
    this.stopTimer?.()
    this.stopTimer = null
  }

  /** One cycle, unless one still runs. Resolves when it ends; a failure goes to the status. */
  async tick(): Promise<void> {
    if (this.busy || this.stopped) return
    this.busy = true
    try {
      const context = this.context()
      if (!this.tags) this.tags = planLiveTags(await this.source.tags(), context.debugMapJson, context.instances)
      const cycle = await runLiveCycle(context.debug, this.source, this.tags, context.endian)
      if (this.stopped) return
      const error = cycle.refused.length > 0 ? `The PLC refused a write of tag ${cycle.refused.join(', ')}` : null
      this.onStatus({ tags: this.tags.length, error })
    } catch (error) {
      if (!this.stopped) this.onStatus({ tags: this.tags?.length ?? 0, error: describe(error) })
    } finally {
      this.busy = false
    }
  }
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error))
