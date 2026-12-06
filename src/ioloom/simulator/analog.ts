// The analog inputs of a program on the simulator (roadmap P14): the variables at an input word
// such as %IW1, the raw values that their type can hold, and the scale from a raw value to the
// value of the process, for example 4000 to 20000 raw is 0 to 16 bar.
// This file has no dependency on the upstream editor, Node, Electron, or React.

export interface AnalogInput {
  /** The debug key of the variable, for example "Config0:Pressure" or "main:Raw_AI0". */
  key: string
  /** The name that the window shows, for example "Raw_AI0". */
  name: string
  /** The direct address, for example "%IW1". */
  location: string
  /** The IEC type, for example "INT". */
  type: string
}

/** A range that turns a raw value into the value of the process. */
export interface AnalogScale {
  rawLow: number
  rawHigh: number
  low: number
  high: number
  unit: string
}

/** True for the address of an input word, for example %IW1 or %IW100. */
export function isAnalogInputAddress(location: string | undefined): boolean {
  return /^%IW\d+$/i.test((location ?? '').trim())
}

const LIMITS: Record<string, readonly [number, number]> = {
  INT: [-32768, 32767],
  SINT: [-128, 127],
  DINT: [-2147483648, 2147483647],
  UINT: [0, 65535],
  WORD: [0, 65535],
  USINT: [0, 255],
  BYTE: [0, 255],
  UDINT: [0, 4294967295],
  DWORD: [0, 4294967295],
}

/**
 * The limits of the slider for a type. The slider starts at 0, because an input card gives no
 * negative raw value, and stops at the highest value of the type, or at 65535 for a type that is wider.
 */
export function sliderLimits(type: string): [number, number] {
  const limits = LIMITS[type.toUpperCase()] ?? LIMITS.INT
  return [Math.max(0, limits[0]), Math.min(65535, limits[1])]
}

/** The raw value as a whole number inside the limits of the slider. */
export function clampRaw(raw: number, type: string): number {
  const [low, high] = sliderLimits(type)
  if (!Number.isFinite(raw)) return low
  return Math.min(high, Math.max(low, Math.round(raw)))
}

/** The scale from the text of four fields, or null when a field is not a number or the raw range is empty. */
export function parseScale(fields: {
  rawLow: string
  rawHigh: string
  low: string
  high: string
  unit: string
}): AnalogScale | null {
  const number = (text: string) => (text.trim() === '' ? NaN : Number(text.trim().replace(',', '.')))
  const scale = {
    rawLow: number(fields.rawLow),
    rawHigh: number(fields.rawHigh),
    low: number(fields.low),
    high: number(fields.high),
    unit: fields.unit.trim(),
  }
  if (![scale.rawLow, scale.rawHigh, scale.low, scale.high].every(Number.isFinite)) return null
  if (scale.rawLow === scale.rawHigh) return null
  return scale
}

/** The value of the process for a raw value, on the straight line of the scale. Not limited to the range. */
export function scaled(raw: number, scale: AnalogScale): number {
  return scale.low + ((raw - scale.rawLow) * (scale.high - scale.low)) / (scale.rawHigh - scale.rawLow)
}

/** The raw value for a value of the process: the opposite of `scaled`. */
export function rawFor(value: number, scale: AnalogScale): number {
  return scale.rawLow + ((value - scale.low) * (scale.rawHigh - scale.rawLow)) / (scale.high - scale.low)
}

/** The scaled value as text, with two decimals and the unit. */
export function scaledText(raw: number, scale: AnalogScale): string {
  const text = scaled(raw, scale).toFixed(2)
  return scale.unit ? `${text} ${scale.unit}` : text
}
