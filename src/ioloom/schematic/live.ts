// The live schematic: the values of the signals while a debug session runs, and what each device
// and each card channel shows from them. A seam keeps the values up to date.
// This file has no dependency on Node, Electron, or React.
import { createStore } from 'zustand/vanilla'

import type { Schematic, Signal } from '../model/schematic'

/** The value of a signal in the PLC, as the debugger gives it. */
export interface LiveValue {
  value: string
  /** True when the debugger forces the value. */
  forced: boolean
}

export interface LiveViewState {
  /** True while a debug session runs. */
  online: boolean
  /** The values, by the name of the signal in upper case. A signal with no value is not in the map. */
  values: ReadonlyMap<string, LiveValue>
}

export const liveView = createStore<LiveViewState>()(() => ({ online: false, values: new Map() }))

/** The key of a signal in the values of the live view. IEC names do not see the case of letters. */
export const liveKey = (name: string): string => name.toUpperCase()

/** True when a BOOL value of the debugger is TRUE. */
export const isTrue = (value: string): boolean => value === '1' || value.toUpperCase() === 'TRUE'

/** The value of a signal, as text: TRUE or FALSE for a BOOL. */
export function liveText(signal: Signal, value: string): string {
  if (signal.dataType !== 'BOOL') return value
  return isTrue(value) ? 'TRUE' : 'FALSE'
}

/** What a device or a card channel shows. */
export interface LiveMark {
  /** The state of the BOOL signals: true when one of them is TRUE. Not set with no BOOL value. */
  on?: boolean
  /** The values of the INT and REAL signals, for example "Level = 42". Not set with none. */
  text?: string
  /** True when the debugger forces one of the values. */
  forced: boolean
}

export interface LiveMarks {
  /** By device id: the devices in the field of the signals. */
  devices: Map<string, LiveMark>
  /** By card device id, then by terminal name: the channels of the signals. */
  channels: Map<string, Map<string, LiveMark>>
}

function add(mark: LiveMark | undefined, signal: Signal, value: LiveValue): LiveMark {
  const next: LiveMark = { ...(mark ?? {}), forced: (mark?.forced ?? false) || value.forced }
  if (signal.dataType === 'BOOL') {
    next.on = (mark?.on ?? false) || isTrue(value.value)
  } else {
    const part = `${signal.name} = ${value.value}`
    next.text = mark?.text ? `${mark.text}, ${part}` : part
  }
  return next
}

/** What each device and each card channel shows from the values of the signals. */
export function liveMarks(s: Schematic, values: ReadonlyMap<string, LiveValue>): LiveMarks {
  const devices = new Map<string, LiveMark>()
  const channels = new Map<string, Map<string, LiveMark>>()
  for (const signal of s.signals) {
    const value = values.get(liveKey(signal.name))
    if (!value) continue
    if (signal.fieldDevice) {
      const id = signal.fieldDevice.deviceId
      devices.set(id, add(devices.get(id), signal, value))
    }
    if (signal.channel) {
      const { deviceId, terminal } = signal.channel
      const card = channels.get(deviceId) ?? new Map<string, LiveMark>()
      card.set(terminal, add(card.get(terminal), signal, value))
      channels.set(deviceId, card)
    }
  }
  return { devices, channels }
}

/** What the live schematic needs from the debugger. The seams give it. */
export interface LiveHost {
  /** Forces a signal to a value, for example "TRUE" or "42". Gives a message, or null on success. */
  force(signal: string, value: string): Promise<string | null>
  /** Stops the force of a signal. Gives a message, or null on success. */
  release(signal: string): Promise<string | null>
}
