/**
 * The tag bridge of the live HMI preview. While a debug session runs on the simulator, the preview's screens read and
 * write PLC variables through the debug session, by debug-table index: each cycle reads the values of the tags, gives
 * them to the preview module, takes the values that screens wrote and writes them to the PLC without a force.
 *
 * Both sides keep scalar values in the same bytes (the STruC++ types, little endian), so a scalar crosses as it is. A
 * STRING crosses the debug wire as a length byte and 126 padded characters, and the unit keeps it NUL terminated.
 */
import { type HmiProgramInstance, hmiTagResolver } from '../../backend/shared/hmi/artefact/tag-resolver'
import { DEBUG_STRING_CAP } from '../../frontend/utils/variable-sizes'
import type { HmiPreviewTag, HmiTagValue } from '../../middleware/shared/ports/hmi-preview-types'
import type { DebugSetResult, DebugVariableResult } from '../../middleware/shared/ports/types'

export type { HmiProgramInstance }

/** `hmi_tag_type` of hmi_unit.h, as the preview reports it. */
export const HMI_TAG_TYPE = {
  BOOL: 1,
  SINT: 2,
  INT: 3,
  DINT: 4,
  LINT: 5,
  USINT: 6,
  UINT: 7,
  UDINT: 8,
  ULINT: 9,
  BYTE: 10,
  WORD: 11,
  DWORD: 12,
  LWORD: 13,
  REAL: 14,
  LREAL: 15,
  STRING: 16,
  TIME: 17,
  LTIME: 18,
  DATE: 19,
  TOD: 20,
  DT: 21,
} as const

/** Bytes of a scalar tag value, on the debug wire and in the unit, by `hmi_tag_type`. */
const SCALAR_SIZE: Readonly<Record<number, number>> = {
  [HMI_TAG_TYPE.BOOL]: 1,
  [HMI_TAG_TYPE.SINT]: 1,
  [HMI_TAG_TYPE.INT]: 2,
  [HMI_TAG_TYPE.DINT]: 4,
  [HMI_TAG_TYPE.LINT]: 8,
  [HMI_TAG_TYPE.USINT]: 1,
  [HMI_TAG_TYPE.UINT]: 2,
  [HMI_TAG_TYPE.UDINT]: 4,
  [HMI_TAG_TYPE.ULINT]: 8,
  [HMI_TAG_TYPE.BYTE]: 1,
  [HMI_TAG_TYPE.WORD]: 2,
  [HMI_TAG_TYPE.DWORD]: 4,
  [HMI_TAG_TYPE.LWORD]: 8,
  [HMI_TAG_TYPE.REAL]: 4,
  [HMI_TAG_TYPE.LREAL]: 8,
  [HMI_TAG_TYPE.TIME]: 8,
  [HMI_TAG_TYPE.LTIME]: 8,
  [HMI_TAG_TYPE.DATE]: 8,
  [HMI_TAG_TYPE.TOD]: 8,
  [HMI_TAG_TYPE.DT]: 8,
}

/** Bytes a STRING takes on the debug wire: its length and the padded characters. */
const STRING_WIRE = 1 + DEBUG_STRING_CAP

export type TargetEndian = 'le' | 'be'

/** A tag of the preview that the PLC has, with its packed debug index. */
export interface HmiLiveTag {
  tag: number
  /** `(arr << 16) | elem`, as the debug session addresses a variable. */
  index: number
  type: number
  /** Bytes of the value in the unit (`hmi_tag_size`). */
  size: number
  /** Bytes of the value in a reply of the debug session. */
  wire: number
}

/** The debug calls the bridge makes. */
export interface HmiLiveDebugger {
  getVariablesList(indexes: number[]): Promise<DebugVariableResult>
  writeVariable(index: number, valueBuffer: Uint8Array): Promise<DebugSetResult>
}

/** The preview calls the bridge makes. */
export interface HmiLiveScreen {
  exchange(values: readonly HmiTagValue[]): Promise<HmiTagValue[]>
}

const wireSize = (type: number): number | null =>
  type === HMI_TAG_TYPE.STRING ? STRING_WIRE : (SCALAR_SIZE[type] ?? null)

/**
 * The tags of the preview that the program has, with their debug indexes from the debug map of the program's build
 * (`debug-map.json`). Tags the map does not have, and tags of a type the bridge does not know, are left out.
 */
export function planLiveTags(
  tags: readonly HmiPreviewTag[],
  debugMapJson: string,
  instances: readonly HmiProgramInstance[],
): HmiLiveTag[] {
  const resolve = hmiTagResolver(debugMapJson, instances)
  return tags.flatMap((t): HmiLiveTag[] => {
    const address = resolve(t.path)
    const wire = wireSize(t.type)
    if (!address || wire === null || t.size <= 0) return []
    const scalar = SCALAR_SIZE[t.type]
    if (scalar !== undefined && scalar !== t.size) return []
    return [
      { tag: t.tag, index: ((address.arr & 0xff) << 16) | (address.elem & 0xffff), type: t.type, size: t.size, wire },
    ]
  })
}

/** A copy of `bytes`, reversed when the target is big endian and the value is a multi-byte number. */
function inOrder(bytes: Uint8Array, endian: TargetEndian): Uint8Array {
  const copy = bytes.slice()
  return endian === 'be' && copy.length > 1 ? copy.reverse() : copy
}

/** The value of a tag in the unit's buffer format, from its bytes in a debug reply. */
export function decodeTagValue(tag: HmiLiveTag, wire: Uint8Array, endian: TargetEndian): Uint8Array {
  if (tag.type !== HMI_TAG_TYPE.STRING) return inOrder(wire.subarray(0, tag.size), endian)
  const value = new Uint8Array(tag.size)
  const length = Math.min(wire[0] ?? 0, tag.size - 1, wire.length - 1)
  value.set(wire.subarray(1, 1 + length))
  return value
}

/** The bytes of a debug write of a tag, from its value in the unit's buffer format. */
export function encodeTagWrite(tag: HmiLiveTag, value: Uint8Array, endian: TargetEndian): Uint8Array {
  if (tag.type !== HMI_TAG_TYPE.STRING) return inOrder(value.subarray(0, tag.size), endian)
  const end = value.indexOf(0)
  const text = value.subarray(0, Math.min(end < 0 ? value.length : end, tag.size - 1, DEBUG_STRING_CAP))
  const wire = new Uint8Array(1 + text.length)
  wire[0] = text.length
  wire.set(text, 1)
  return wire
}

/** The answer of a target that has no room for the reply of a read. */
const OUT_OF_MEMORY = 'ERROR_OUT_OF_MEMORY'

/** The largest number of variables one read asks for; the target may answer fewer, and the rest go in the next. */
export const HMI_LIVE_BATCH = 32

/**
 * Reads the values of `tags` from the PLC, in batches. A batch reads up to the position the target reports
 * (`lastIndex`), and the next batch starts after it. When the target has no room for the reply of a batch
 * (ERROR_OUT_OF_MEMORY: long STRING values, as in an alarm table), the batch is halved, down to one tag. Throws when a read fails, or when a reply is shorter than the
 * values it reports.
 */
export async function readLiveTags(
  debug: Pick<HmiLiveDebugger, 'getVariablesList'>,
  tags: readonly HmiLiveTag[],
  endian: TargetEndian,
  batch = HMI_LIVE_BATCH,
): Promise<HmiTagValue[]> {
  const values: HmiTagValue[] = []
  let start = 0
  let size = batch
  while (start < tags.length) {
    const asked = tags.slice(start, start + size)
    const result = await debug.getVariablesList(asked.map((t) => t.index))
    if (!result.success && result.error === OUT_OF_MEMORY && size > 1) {
      size = Math.max(1, Math.floor(size / 2))
      continue
    }
    if (!result.success) throw new Error(result.error ?? 'The debugger did not read the HMI tags')
    const data = Uint8Array.from(result.data ?? [])
    const last = Math.min(result.lastIndex ?? asked.length - 1, asked.length - 1)
    let offset = 0
    for (let position = 0; position <= last; position++) {
      const tag = asked[position]
      if (offset + tag.wire > data.length) throw new Error('The debugger answered fewer bytes than the HMI tags need')
      values.push({ tag: tag.tag, bytes: decodeTagValue(tag, data.subarray(offset, offset + tag.wire), endian) })
      offset += tag.wire
    }
    start += last + 1
  }
  return values
}

/** What one cycle did. */
export interface HmiLiveCycle {
  read: number
  written: number
  /** Writes the target refused, as "<tag>: <reason>". */
  refused: string[]
}

/**
 * One cycle of the live preview: reads the tags from the PLC, gives the values to the screens and takes what they
 * wrote, then writes each of those values to the PLC without a force. The next cycle reads after these writes.
 */
export async function runLiveCycle(
  debug: HmiLiveDebugger,
  screen: HmiLiveScreen,
  tags: readonly HmiLiveTag[],
  endian: TargetEndian,
): Promise<HmiLiveCycle> {
  const values = await readLiveTags(debug, tags, endian)
  const writes = await screen.exchange(values)
  const byTag = new Map(tags.map((t) => [t.tag, t]))
  const refused: string[] = []
  let written = 0
  for (const write of writes) {
    const tag = byTag.get(write.tag)
    if (!tag) continue
    const result = await debug.writeVariable(tag.index, encodeTagWrite(tag, write.bytes, endian))
    if (result.success) written++
    else refused.push(`${tag.tag}: ${result.error ?? 'refused'}`)
  }
  return { read: values.length, written, refused }
}
