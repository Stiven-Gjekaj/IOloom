// Seam: the live schematic. While a debug session runs, the debugger polls the global variable of
// each signal when the schematic tab is open. The values go to the live view of the schematic, and
// the schematic forces a signal through the debugger.
import { useEffect } from 'react'

import { forceDebugVariable, releaseDebugVariable } from '../../frontend/services/debug-force-variable'
import { type OpenPLCStore, type RootState, useOpenPLCStoreApi } from '../../frontend/store'
import { buildGlobalCompositeKey } from '../../frontend/utils/debug-variable-finder'
import { encodeForceValue, isForcedValueHigh } from '../../frontend/utils/variable-sizes'
import type { DebuggerPort } from '../../middleware/shared/ports/debugger-port'
import type { Signal } from '../model/schematic'
import { type LiveHost, liveKey, type LiveValue, liveView } from '../schematic/live'
import { plantView } from '../schematic/plant-run'
import { schematicStore } from '../schematic/store'

type Global = RootState['project']['data']['configurations']['resource']['globalVariables'][number]

const signals = (): Signal[] => schematicStore.getState().history.present.signals

function globalOf(state: RootState, name: string): Global | undefined {
  const key = liveKey(name)
  return state.project.data.configurations.resource.globalVariables.find((g) => liveKey(g.name) === key)
}

/**
 * The debug keys of the global variables of the signals: while the schematic tab is the active
 * editor, and on each tab while the plant model has a tank or a fault.
 */
export function schematicDebugKeys(state: RootState): string[] {
  const plant = schematicStore.getState().history.present.tanks.length > 0 || plantView.getState().faults.length > 0
  if (state.editor.type !== 'ioloom-schematic' && !plant) return []
  return signals().flatMap((s) => {
    const g = globalOf(state, s.name)
    return g ? [buildGlobalCompositeKey(g.name)] : []
  })
}

/** Calls back when the signals, the tanks, or the faults change. Gives the function that stops it. */
export function onSchematicSignalsChange(callback: () => void): () => void {
  const stopSchematic = schematicStore.subscribe((now, before) => {
    const a = now.history.present
    const b = before.history.present
    if (a.signals !== b.signals || a.tanks !== b.tanks) callback()
  })
  const stopPlant = plantView.subscribe((now, before) => {
    if (now.faults !== before.faults) callback()
  })
  return () => {
    stopSchematic()
    stopPlant()
  }
}

/** The values of the signals in the debug state of the store. */
export function liveValues(state: RootState): Map<string, LiveValue> {
  const { debugBoolValues, debugNonBoolValues, debugForcedVariables } = state.workspace
  const out = new Map<string, LiveValue>()
  for (const s of signals()) {
    const g = globalOf(state, s.name)
    if (!g) continue
    const key = buildGlobalCompositeKey(g.name)
    const value = debugBoolValues.get(key) ?? debugNonBoolValues.get(key)
    if (value !== undefined) out.set(liveKey(s.name), { value, forced: debugForcedVariables.has(key) })
  }
  return out
}

const sameValues = (a: ReadonlyMap<string, LiveValue>, b: ReadonlyMap<string, LiveValue>): boolean =>
  a.size === b.size &&
  [...a].every(([k, v]) => {
    const w = b.get(k)
    return w !== undefined && w.value === v.value && w.forced === v.forced
  })

/** Copies the debug state of the store into the live view of the schematic. */
export function updateLiveView(state: RootState): void {
  const online = state.workspace.isDebuggerVisible
  const values = online ? liveValues(state) : new Map<string, LiveValue>()
  const now = liveView.getState()
  if (now.online === online && sameValues(now.values, values)) return
  liveView.setState({ online, values })
}

/** Keeps the live view of the schematic up to date with the debug state of the store. */
export function useSchematicLiveSync(): void {
  const store = useOpenPLCStoreApi()
  useEffect(() => {
    updateLiveView(store.getState())
    const stopStore = store.subscribe((now, before) => {
      const a = now.workspace
      const b = before.workspace
      if (
        a.isDebuggerVisible !== b.isDebuggerVisible ||
        a.debugBoolValues !== b.debugBoolValues ||
        a.debugNonBoolValues !== b.debugNonBoolValues ||
        a.debugForcedVariables !== b.debugForcedVariables ||
        now.project.data.configurations.resource.globalVariables !==
          before.project.data.configurations.resource.globalVariables
      )
        updateLiveView(now)
    })
    const stopSchematic = onSchematicSignalsChange(() => updateLiveView(store.getState()))
    return () => {
      stopStore()
      stopSchematic()
    }
  }, [store])
}

/** Forces the signals of the schematic through the debugger. */
export function createLiveHost(store: OpenPLCStore, debuggerPort: DebuggerPort): LiveHost {
  type Target = { error: string } | { key: string; index: number; type: string }
  const target = (name: string): Target => {
    const state = store.getState()
    const g = globalOf(state, name)
    if (!g) return { error: `${name} has no global variable.` }
    const key = buildGlobalCompositeKey(g.name)
    const index = state.workspace.debugVariableIndexes.get(key)
    if (index === undefined) return { error: `The debugger does not know ${g.name}.` }
    return { key, index, type: g.type.definition === 'base-type' ? g.type.value.toUpperCase() : '' }
  }
  return {
    async force(name, value) {
      const t = target(name)
      if ('error' in t) return t.error
      if (t.type === '') return `${name} is not of a base type.`
      let buffer: Uint8Array
      try {
        buffer =
          t.type === 'BOOL' ? new Uint8Array([isForcedValueHigh(value) ? 1 : 0]) : encodeForceValue(value, t.type)
      } catch (e) {
        return e instanceof Error ? e.message : String(e)
      }
      const ok = await forceDebugVariable(
        store,
        debuggerPort,
        t.key,
        t.index,
        buffer,
        isForcedValueHigh(value),
        t.type === 'BOOL' ? undefined : t.type,
      )
      return ok ? null : `The debugger did not force ${name}.`
    },
    async release(name) {
      const t = target(name)
      if ('error' in t) return t.error
      const ok = await releaseDebugVariable(store, debuggerPort, t.key, t.index)
      if (!ok) return `The debugger did not release ${name}.`
      // The simulator has no field wiring: a released input keeps its last forced value. Thus an
      // input goes back to its rest value, FALSE or 0, as an open contact gives. A plant that
      // drives the input forces it again on its next tick. A real PLC reads its inputs again.
      const signal = signals().find((s) => liveKey(s.name) === liveKey(name))
      if (signal?.direction === 'I' && debuggerPort.writeVariable && t.type !== '') {
        const rest = t.type === 'BOOL' ? new Uint8Array([0]) : encodeForceValue('0', t.type)
        const written = await debuggerPort.writeVariable(t.index, rest)
        if (!written.success) return `${name} is released, but it keeps its last value.`
      }
      return null
    },
  }
}
