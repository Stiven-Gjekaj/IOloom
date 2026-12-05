import { useDebugVariableValue } from '../../../hooks/use-debug-value'
import { cn } from '../../../utils/cn'
import { useIsGraphicalEditorActive } from '../../_features/[workspace]/editor/graphical/active-context'

type DebugValueBadgeProps = {
  compositeKey: string
  variableType: string | undefined
  /**
   * Where the badge goes relative to its host node.
   * - right, left, below: beside or under the node (FBD).
   * - above-right, above-left: on a line above a one-line name in the vertical
   *   center of the node, with the right or the left edges aligned (LD pin
   *   variables). The badge grows away from the aligned edge.
   */
  position?: 'right' | 'left' | 'below' | 'above-right' | 'above-left'
}

/**
 * Displays a real-time debug value badge next to graphical editor nodes.
 * Shows the current polled value for non-BOOL variables when the debugger is active.
 * BOOL variables are skipped since they already have dedicated color indicators.
 *
 * Designed to be used by both FBD and LD variable/block nodes.
 */
const DebugValueBadge = ({ compositeKey, variableType, position = 'right' }: DebugValueBadgeProps) => {
  // Multi-mount: badges render only on the visible POU.  Inactive
  // editors stay alive in the DOM (display: none) so debug-state
  // subscriptions across N tabs would otherwise multiply polling work
  // and re-render churn during a debug session.
  const isActive = useIsGraphicalEditorActive()
  const value = useDebugVariableValue(compositeKey)

  if (!isActive) {
    return null
  }
  if (!variableType || variableType.toUpperCase() === 'BOOL') {
    return null
  }
  if (value === undefined) {
    return null
  }

  // The above positions put the bottom edge of the badge 6 px above the
  // vertical center of the node. 6 px is half of the 12 px line of the name
  // (text-xs leading-3), so the badge stops where the name starts.
  const positionClasses: Record<NonNullable<DebugValueBadgeProps['position']>, string> = {
    right: 'left-full ml-1 top-1/2 -translate-y-1/2',
    left: 'right-full mr-1 top-1/2 -translate-y-1/2',
    below: 'top-full mt-0.5 left-1/2 -translate-x-1/2',
    'above-right': 'bottom-[calc(50%+6px)] right-0',
    'above-left': 'bottom-[calc(50%+6px)] left-0',
  }

  return (
    <div
      className={cn(
        'pointer-events-none absolute z-20 flex items-center whitespace-nowrap rounded px-1.5 py-0.5',
        'bg-[#2E7D32] text-[10px] font-semibold leading-tight text-white',
        'dark:bg-[#388E3C]',
        positionClasses[position],
      )}
    >
      {value}
    </div>
  )
}

export { DebugValueBadge }
export type { DebugValueBadgeProps }
