import type { HmiPreviewTag, HmiTagValue } from '../../../middleware/shared/ports/hmi-preview-types'
import {
  decodeTagValue,
  encodeTagWrite,
  HMI_TAG_TYPE,
  type HmiLiveDebugger,
  type HmiLiveTag,
  planLiveTags,
  readLiveTags,
  runLiveCycle,
} from '../hmi-live-tags'

const T = HMI_TAG_TYPE
const instances = [{ name: 'instance0', program: 'main' }]
const debugMap = JSON.stringify({
  leaves: [
    { path: 'INSTANCE0.RUN', arrayIdx: 0, elemIdx: 3 },
    { path: 'INSTANCE0.GREEN_S', arrayIdx: 1, elemIdx: 0x0102 },
    { path: 'INSTANCE0.ALARMS[1].MESSAGE', arrayIdx: 0, elemIdx: 9 },
    { path: 'INSTANCE0.ALARMS[1].RAISED', arrayIdx: 0, elemIdx: 10 },
  ],
})
const previewTag = (tag: number, path: string, type: number, size: number): HmiPreviewTag => ({ tag, path, type, size })

describe('planLiveTags', () => {
  it('gives each tag of the program its packed debug index and its sizes', () => {
    const tags = planLiveTags(
      [
        previewTag(0, 'CONFIG0.RES0.INSTANCE0.MAIN.RUN', T.BOOL, 1),
        previewTag(1, 'CONFIG0.RES0.INSTANCE0.MAIN.GREEN_S', T.INT, 2),
        previewTag(2, 'CONFIG0.RES0.INSTANCE0.MAIN.ALARMS[1].MESSAGE', T.STRING, 81),
        previewTag(3, 'CONFIG0.RES0.INSTANCE0.MAIN.ALARMS[1].RAISED', T.DT, 8),
      ],
      debugMap,
      instances,
    )
    expect(tags).toEqual([
      { tag: 0, index: 3, type: T.BOOL, size: 1, wire: 1 },
      { tag: 1, index: (1 << 16) | 0x0102, type: T.INT, size: 2, wire: 2 },
      { tag: 2, index: 9, type: T.STRING, size: 81, wire: 127 },
      { tag: 3, index: 10, type: T.DT, size: 8, wire: 8 },
    ])
  })

  it('leaves out a tag the program does not have, a type it does not know and a size that does not match', () => {
    const tags = planLiveTags(
      [
        previewTag(0, 'CONFIG0.RES0.INSTANCE0.MAIN.GONE', T.BOOL, 1),
        previewTag(1, 'CONFIG0.RES0.INSTANCE0.MAIN.RUN', 99, 1),
        previewTag(2, 'CONFIG0.RES0.INSTANCE0.MAIN.GREEN_S', T.INT, 4),
      ],
      debugMap,
      instances,
    )
    expect(tags).toEqual([])
  })

  it('serves nothing without a debug map', () => {
    expect(planLiveTags([previewTag(0, 'CONFIG0.RES0.INSTANCE0.MAIN.RUN', T.BOOL, 1)], '', instances)).toEqual([])
  })
})

const live = (tag: number, type: number, size: number, wire = size, index = tag): HmiLiveTag => ({
  tag,
  index,
  type,
  size,
  wire,
})

describe('decodeTagValue and encodeTagWrite', () => {
  it('passes a scalar as it is on a little-endian target', () => {
    const tag = live(0, T.DINT, 4)
    const bytes = Uint8Array.of(1, 2, 3, 4)
    expect(decodeTagValue(tag, bytes, 'le')).toEqual(bytes)
    expect(encodeTagWrite(tag, bytes, 'le')).toEqual(bytes)
  })

  it('turns the bytes of a number around on a big-endian target', () => {
    const tag = live(0, T.INT, 2)
    expect(decodeTagValue(tag, Uint8Array.of(0, 30), 'be')).toEqual(Uint8Array.of(30, 0))
    expect(encodeTagWrite(tag, Uint8Array.of(30, 0), 'be')).toEqual(Uint8Array.of(0, 30))
  })

  it('makes a padded STRING of the wire NUL terminated, cut to its declared length', () => {
    const wire = new Uint8Array(127)
    wire[0] = 5
    wire.set(new TextEncoder().encode('Low level'), 1)
    expect(decodeTagValue(live(0, T.STRING, 81, 127), wire, 'le')).toEqual(
      Uint8Array.from([...new TextEncoder().encode('Low l'), ...new Array<number>(76).fill(0)]),
    )
    wire[0] = 9
    expect(decodeTagValue(live(0, T.STRING, 4, 127), wire, 'le')).toEqual(Uint8Array.of(76, 111, 119, 0))
  })

  it('writes a STRING as its length and its text', () => {
    const value = new Uint8Array(81)
    value.set(new TextEncoder().encode('Reset'))
    expect(encodeTagWrite(live(0, T.STRING, 81, 127), value, 'le')).toEqual(Uint8Array.of(5, 82, 101, 115, 101, 116))
  })
})

/** A debug session over a table of wire values by index, which answers at most `cap` variables a read. */
function fakeDebugger(table: Map<number, Uint8Array>, cap = Infinity) {
  const reads: number[][] = []
  const writes: Array<{ index: number; bytes: number[] }> = []
  const refuse = new Set<number>()
  const debug: HmiLiveDebugger = {
    getVariablesList: (indexes) => {
      reads.push(indexes)
      const answered = indexes.slice(0, cap)
      const data = answered.flatMap((i) => [...(table.get(i) ?? [])])
      return Promise.resolve({ success: true, lastIndex: answered.length - 1, data })
    },
    writeVariable: (index, bytes) => {
      writes.push({ index, bytes: [...bytes] })
      if (refuse.has(index)) return Promise.resolve({ success: false, error: 'ERROR_OUT_OF_BOUNDS' })
      table.set(index, bytes)
      return Promise.resolve({ success: true })
    },
  }
  return { debug, reads, writes, refuse }
}

describe('readLiveTags', () => {
  it('reads the tags in batches and goes on after the last position the target answered', async () => {
    const tags = [live(0, T.BOOL, 1, 1, 10), live(1, T.INT, 2, 2, 11), live(2, T.DINT, 4, 4, 12)]
    const table = new Map([
      [10, Uint8Array.of(1)],
      [11, Uint8Array.of(30, 0)],
      [12, Uint8Array.of(1, 0, 0, 0)],
    ])
    const { debug, reads } = fakeDebugger(table, 2)
    expect(await readLiveTags(debug, tags, 'le', 3)).toEqual([
      { tag: 0, bytes: Uint8Array.of(1) },
      { tag: 1, bytes: Uint8Array.of(30, 0) },
      { tag: 2, bytes: Uint8Array.of(1, 0, 0, 0) },
    ])
    expect(reads).toEqual([[10, 11, 12], [12]])
  })

  it('halves the batch while the target has no room for its reply, and reads every tag', async () => {
    const tags = [live(0, T.INT, 2, 2, 10), live(1, T.INT, 2, 2, 11), live(2, T.INT, 2, 2, 12)]
    const asked: number[][] = []
    const debug = {
      getVariablesList: (indexes: number[]) => {
        asked.push(indexes)
        if (indexes.length > 1) return Promise.resolve({ success: false, error: 'ERROR_OUT_OF_MEMORY' })
        return Promise.resolve({ success: true, lastIndex: 0, data: [indexes[0] - 10, 0] })
      },
    }
    expect((await readLiveTags(debug, tags, 'le', 4)).map((v) => v.bytes[0])).toEqual([0, 1, 2])
    expect(asked).toEqual([[10, 11, 12], [10, 11], [10], [11], [12]])
  })

  it('throws when a read fails or answers fewer bytes than it reports', async () => {
    const tags = [live(0, T.INT, 2)]
    await expect(
      readLiveTags({ getVariablesList: () => Promise.resolve({ success: false, error: 'TIMEOUT' }) }, tags, 'le'),
    ).rejects.toThrow('TIMEOUT')
    await expect(
      readLiveTags({ getVariablesList: () => Promise.resolve({ success: true, lastIndex: 0, data: [1] }) }, tags, 'le'),
    ).rejects.toThrow('fewer bytes')
  })
})

describe('runLiveCycle', () => {
  it('gives the PLC values to the screens and writes what they wrote without a force', async () => {
    const tags = [live(0, T.BOOL, 1, 1, 10), live(1, T.INT, 2, 2, 11)]
    const table = new Map([
      [10, Uint8Array.of(0)],
      [11, Uint8Array.of(10, 0)],
    ])
    const { debug, writes } = fakeDebugger(table)
    const given: HmiTagValue[][] = []
    const screen = {
      exchange: (values: readonly HmiTagValue[]) => {
        given.push([...values])
        return Promise.resolve([{ tag: 1, bytes: Uint8Array.of(30, 0) }])
      },
    }
    expect(await runLiveCycle(debug, screen, tags, 'le')).toEqual({ read: 2, written: 1, refused: [] })
    expect(given[0]).toEqual([
      { tag: 0, bytes: Uint8Array.of(0) },
      { tag: 1, bytes: Uint8Array.of(10, 0) },
    ])
    expect(writes).toEqual([{ index: 11, bytes: [30, 0] }])
    expect(table.get(11)).toEqual(Uint8Array.of(30, 0))
  })

  it('reports the writes the target refuses and leaves out writes of tags the PLC does not have', async () => {
    const tags = [live(0, T.BOOL, 1, 1, 10)]
    const { debug, refuse, writes } = fakeDebugger(new Map([[10, Uint8Array.of(0)]]))
    refuse.add(10)
    const screen = {
      exchange: () =>
        Promise.resolve([
          { tag: 0, bytes: Uint8Array.of(1) },
          { tag: 7, bytes: Uint8Array.of(1) },
        ]),
    }
    expect(await runLiveCycle(debug, screen, tags, 'le')).toEqual({
      read: 1,
      written: 0,
      refused: ['0: ERROR_OUT_OF_BOUNDS'],
    })
    expect(writes).toHaveLength(1)
  })
})
