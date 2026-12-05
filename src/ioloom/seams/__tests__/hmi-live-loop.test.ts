import type { HmiPreviewTag, HmiTagValue } from '../../../middleware/shared/ports/hmi-preview-types'
import { HMI_LIVE_PERIOD_MS, type HmiLiveContext, HmiLiveLoop, type HmiLiveStatus } from '../hmi-live-loop'
import { HMI_TAG_TYPE } from '../hmi-live-tags'

const debugMapJson = JSON.stringify({ leaves: [{ path: 'INSTANCE0.GREEN_S', arrayIdx: 0, elemIdx: 4 }] })
const greenS: HmiPreviewTag = { tag: 0, path: 'CONFIG0.RES0.INSTANCE0.MAIN.GREEN_S', type: HMI_TAG_TYPE.INT, size: 2 }

/** A PLC with green_s at index 4, a preview whose screen writes 99 once, and timers the test runs. */
function setup(options: { refuse?: boolean; tagsFail?: boolean } = {}) {
  const plc = new Map([[4, [10, 0]]])
  const given: HmiTagValue[][] = []
  let pendingWrite: HmiTagValue | null = { tag: 0, bytes: Uint8Array.of(99, 0) }
  let tagCalls = 0
  const source = {
    tags: () => {
      tagCalls++
      return options.tagsFail ? Promise.reject(new Error('No preview module is running')) : Promise.resolve([greenS])
    },
    exchange: (values: readonly HmiTagValue[]) => {
      given.push([...values])
      const writes = pendingWrite ? [pendingWrite] : []
      pendingWrite = null
      return Promise.resolve(writes)
    },
  }
  const context: HmiLiveContext = {
    debug: {
      getVariablesList: (indexes) =>
        Promise.resolve({
          success: true,
          lastIndex: indexes.length - 1,
          data: indexes.flatMap((i) => plc.get(i) ?? []),
        }),
      writeVariable: (index, bytes) => {
        if (options.refuse) return Promise.resolve({ success: false, error: 'ERROR_OUT_OF_BOUNDS' })
        plc.set(index, [...bytes])
        return Promise.resolve({ success: true })
      },
    },
    debugMapJson,
    instances: [{ name: 'instance0', program: 'main' }],
    endian: 'le',
  }
  const statuses: HmiLiveStatus[] = []
  let tick: (() => void) | null = null
  let period = 0
  const loop = new HmiLiveLoop(
    source,
    () => context,
    (s) => statuses.push(s),
    {
      every: (callback, ms) => {
        tick = callback
        period = ms
        return () => {
          tick = null
        }
      },
    },
  )
  return { loop, plc, given, statuses, tagCalls: () => tagCalls, tick: () => tick?.(), period: () => period }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('HmiLiveLoop', () => {
  it('runs a cycle at once and then each period: PLC values in, writes of screens out', async () => {
    const t = setup()
    t.loop.start()
    await settle()
    expect(t.period()).toBe(HMI_LIVE_PERIOD_MS)
    expect(t.given[0]).toEqual([{ tag: 0, bytes: Uint8Array.of(10, 0) }])
    expect(t.plc.get(4)).toEqual([99, 0])
    expect(t.statuses).toEqual([{ tags: 1, error: null }])

    t.tick()
    await settle()
    expect(t.given[1]).toEqual([{ tag: 0, bytes: Uint8Array.of(99, 0) }])
    expect(t.tagCalls()).toBe(1)
  })

  it('plans the tags again for a new module', async () => {
    const t = setup()
    t.loop.start()
    await settle()
    t.loop.replan()
    t.tick()
    await settle()
    expect(t.tagCalls()).toBe(2)
  })

  it('runs one cycle at a time', async () => {
    const t = setup()
    const first = t.loop.tick()
    const second = t.loop.tick()
    await Promise.all([first, second])
    expect(t.given).toHaveLength(1)
  })

  it('reports a refused write and a failed cycle, and tries again on the next', async () => {
    const refused = setup({ refuse: true })
    await refused.loop.tick()
    expect(refused.statuses).toEqual([{ tags: 1, error: 'The PLC refused a write of tag 0: ERROR_OUT_OF_BOUNDS' }])

    const failing = setup({ tagsFail: true })
    await failing.loop.tick()
    await failing.loop.tick()
    expect(failing.statuses).toEqual([
      { tags: 0, error: 'No preview module is running' },
      { tags: 0, error: 'No preview module is running' },
    ])
    expect(failing.tagCalls()).toBe(2)
  })

  it('stops its timer and runs nothing after stop', async () => {
    const t = setup()
    t.loop.start()
    await settle()
    t.loop.stop()
    t.tick()
    await t.loop.tick()
    expect(t.given).toHaveLength(1)
  })
})
