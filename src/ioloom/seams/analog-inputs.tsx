// Seam: the analog inputs window in the debug panel (roadmap P14). It finds each variable at an
// input word such as %IW1 (a global, or a local of a program), and forces its raw value through
// the debugger. The ranges that the user types stay in the browser storage, for each project.
import { type ReactElement, useCallback, useMemo, useState } from 'react'

import { forceDebugVariable, releaseDebugVariable } from '../../frontend/services/debug-force-variable'
import { useOpenPLCStore, useOpenPLCStoreApi } from '../../frontend/store'
import { buildGlobalCompositeKey } from '../../frontend/utils/debug-variable-finder'
import { encodeForceValue } from '../../frontend/utils/variable-sizes'
import { useDebugger } from '../../middleware/shared/providers'
import { type AnalogInput, isAnalogInputAddress } from '../simulator/analog'
import { AnalogPanel, type AnalogScaleFields } from '../simulator/analog-panel'

const storageKey = (projectPath: string) => `ioloom.analog-scales:${projectPath}`

function readScales(projectPath: string): Record<string, AnalogScaleFields> {
  try {
    const text = window.localStorage.getItem(storageKey(projectPath))
    const value: unknown = text ? JSON.parse(text) : {}
    return typeof value === 'object' && value !== null ? (value as Record<string, AnalogScaleFields>) : {}
  } catch {
    return {}
  }
}

function writeScales(projectPath: string, scales: Record<string, AnalogScaleFields>): void {
  try {
    window.localStorage.setItem(storageKey(projectPath), JSON.stringify(scales))
  } catch {
    // A storage that refuses the write loses the ranges at the next start. The window still works.
  }
}

const baseType = (type: { definition: string; value: string }) =>
  type.definition === 'base-type' ? type.value.toUpperCase() : ''

export function AnalogInputsSeam(): ReactElement | null {
  const store = useOpenPLCStoreApi()
  const debuggerPort = useDebugger()
  const projectPath = useOpenPLCStore((s) => s.project.meta.path)
  const pous = useOpenPLCStore((s) => s.project.data.pous)
  const globals = useOpenPLCStore((s) => s.project.data.configurations.resource.globalVariables)
  const boolValues = useOpenPLCStore((s) => s.workspace.debugBoolValues)
  const nonBoolValues = useOpenPLCStore((s) => s.workspace.debugNonBoolValues)
  const forcedMap = useOpenPLCStore((s) => s.workspace.debugForcedVariables)
  const [scales, setScales] = useState(() => readScales(projectPath))

  const inputs = useMemo<AnalogInput[]>(() => {
    const list: AnalogInput[] = []
    for (const g of globals) {
      if (isAnalogInputAddress(g.location) && baseType(g.type) !== '') {
        list.push({ key: buildGlobalCompositeKey(g.name), name: g.name, location: g.location, type: baseType(g.type) })
      }
    }
    for (const pou of pous) {
      if (pou.pouType !== 'program') continue
      for (const v of pou.interface?.variables ?? []) {
        if (v.class === 'external' || !isAnalogInputAddress(v.location) || baseType(v.type) === '') continue
        list.push({ key: `${pou.name}:${v.name}`, name: v.name, location: v.location ?? '', type: baseType(v.type) })
      }
    }
    return list
  }, [globals, pous])

  const values = useMemo(() => new Map([...boolValues, ...nonBoolValues]), [boolValues, nonBoolValues])
  const forced = useMemo(() => new Set([...forcedMap.keys()]), [forcedMap])

  const indexOf = useCallback(
    (input: AnalogInput) => store.getState().workspace.debugVariableIndexes.get(input.key),
    [store],
  )

  const onForce = useCallback(
    async (input: AnalogInput, raw: number): Promise<string | null> => {
      const index = indexOf(input)
      if (index === undefined) return `The debugger does not know ${input.name}.`
      let buffer: Uint8Array
      try {
        buffer = encodeForceValue(String(raw), input.type)
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
      const ok = await forceDebugVariable(store, debuggerPort, input.key, index, buffer, raw !== 0, input.type)
      return ok ? null : `The debugger did not force ${input.name}.`
    },
    [debuggerPort, indexOf, store],
  )

  const onRelease = useCallback(
    async (input: AnalogInput): Promise<string | null> => {
      const index = indexOf(input)
      if (index === undefined) return `The debugger does not know ${input.name}.`
      const ok = await releaseDebugVariable(store, debuggerPort, input.key, index)
      return ok ? null : `The debugger did not release ${input.name}.`
    },
    [debuggerPort, indexOf, store],
  )

  const onScaleChange = useCallback(
    (input: AnalogInput, fields: AnalogScaleFields) => {
      setScales((current) => {
        const next = { ...current, [input.key]: fields }
        writeScales(projectPath, next)
        return next
      })
    },
    [projectPath],
  )

  return (
    <AnalogPanel
      inputs={inputs}
      values={values}
      forced={forced}
      onForce={onForce}
      onRelease={onRelease}
      scales={scales}
      onScaleChange={onScaleChange}
    />
  )
}
