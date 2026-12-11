import { useCallback, useMemo } from 'react'

import { useOpenPLCStore } from '../store'
import { globalVariableListExternals } from '../utils/debug-global-variable-lists'
import { resolveDebugKey } from '../utils/debug-variable-finder'

/**
 * Hook that returns a memoized function to build composite keys for debug variable lookups.
 * Handles both program POUs (simple `pouName:variableName` format) and function block POUs
 * (resolved to `programName:fbVariableName.variableName` using the selected FB instance context).
 * A name on one of the POU's VAR_EXTERNAL globals resolves to the canonical global key.
 *
 * Uses targeted Zustand selectors so it only re-renders when the active editor,
 * the current POU's type, or the selected FB instance changes — not on every
 * unrelated project or workspace mutation.
 */
export const useDebugCompositeKey = () => {
  const editorName = useOpenPLCStore(useCallback((s) => s.editor.meta.name, []))
  const pouType = useOpenPLCStore(
    useCallback((s) => s.project.data.pous.find((p) => p.name === s.editor.meta.name)?.pouType, []),
  )
  const variables = useOpenPLCStore(
    useCallback((s) => s.project.data.pous.find((p) => p.name === s.editor.meta.name)?.interface?.variables, []),
  )
  const globalVariableLists = useOpenPLCStore(useCallback((s) => s.project.data.globalVariableLists, []))
  // The compiler declares each Global Variable List as a VAR_EXTERNAL of the POU, so a
  // member such as `GVL.Motor.Running` takes the global key (upstream issue 1340).
  const debugVariables = useMemo(
    () => [...(variables ?? []), ...globalVariableListExternals(globalVariableLists ?? [])],
    [variables, globalVariableLists],
  )
  const fbSelectedInstance = useOpenPLCStore(useCallback((s) => s.workspace.fbSelectedInstance, []))
  const fbDebugInstances = useOpenPLCStore(useCallback((s) => s.workspace.fbDebugInstances, []))

  const fbInstanceContext = useMemo(() => {
    if (pouType !== 'function-block') return null
    const fbTypeKey = editorName.toUpperCase()
    const selectedKey = fbSelectedInstance.get(fbTypeKey)
    if (!selectedKey) return null
    const instances = fbDebugInstances.get(fbTypeKey) || []
    return instances.find((inst) => inst.key === selectedKey) || null
  }, [pouType, editorName, fbSelectedInstance, fbDebugInstances])

  const getCompositeKey = useCallback(
    (variableName: string): string =>
      // The declared spelling, and the global key for a VAR_EXTERNAL (upstream issue 585).
      resolveDebugKey(debugVariables, variableName, (name) =>
        fbInstanceContext
          ? `${fbInstanceContext.programName}:${fbInstanceContext.fbVariableName}.${name}`
          : `${editorName}:${name}`,
      ),
    [fbInstanceContext, editorName, debugVariables],
  )

  return getCompositeKey
}
