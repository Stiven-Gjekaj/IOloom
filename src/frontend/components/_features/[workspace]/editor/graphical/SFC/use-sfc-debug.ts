import { useMemo } from 'react'

import type { SfcChart } from '../../../../../../../middleware/shared/utils/sfc/schema'
import { useDebugCompositeKey } from '../../../../../../hooks/use-debug-composite-key'
import { useDebugBoolValuesMap } from '../../../../../../hooks/use-debug-value'
import { sfcWatchedNames } from '../../../../../../utils/sfc/debug'
import type { SfcDebugState } from './nodes'

const NONE: ReadonlyMap<string, SfcDebugState> = new Map()

const isTrue = (value: string | undefined): boolean | undefined =>
  value === undefined ? undefined : value === '1' || value.toUpperCase() === 'TRUE'

/**
 * The live state of each element of the chart in a debug session: `<step>.X`
 * for a step, and the condition flag for a transition. The poller polls these
 * variables while the chart is the active editor (see debug-polling-filter).
 */
export function useSfcDebugStates(chart: SfcChart | undefined, enabled: boolean): ReadonlyMap<string, SfcDebugState> {
  const getCompositeKey = useDebugCompositeKey()
  const values = useDebugBoolValuesMap()
  const watched = useMemo(() => (chart ? sfcWatchedNames(chart) : []), [chart])

  return useMemo(() => {
    if (!enabled || watched.length === 0) return NONE
    const states = new Map<string, SfcDebugState>()
    for (const { elementId, name, kind } of watched) {
      const value = isTrue(values.get(getCompositeKey(name)))
      states.set(elementId, kind === 'step' ? { active: value } : { condition: value })
    }
    return states
  }, [enabled, watched, values, getCompositeKey])
}
