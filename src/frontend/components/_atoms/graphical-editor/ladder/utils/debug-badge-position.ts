import type { DebugValueBadgeProps } from '../../debug-value-badge'

/**
 * Gives the position of the debug value badge of a ladder block pin variable.
 *
 * The badge goes on a line above the variable name, so a long value never
 * covers the name. The badge is aligned on the pin side of the variable and
 * grows away from the block.
 */
const ladderVariableDebugBadgePosition = (
  variant: 'input' | 'output',
): NonNullable<DebugValueBadgeProps['position']> => (variant === 'input' ? 'above-right' : 'above-left')

export { ladderVariableDebugBadgePosition }
