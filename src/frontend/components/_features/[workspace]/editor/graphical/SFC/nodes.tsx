import { Handle, type Node, type NodeProps, Position } from '@xyflow/react'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'

import type {
  SfcBranch,
  SfcElement,
  SfcJump,
  SfcStep,
  SfcTransition,
} from '../../../../../../../middleware/shared/utils/sfc/schema'
import { SFC_TIMED_QUALIFIERS } from '../../../../../../../middleware/shared/utils/sfc/schema'
import { cn } from '../../../../../../utils/cn'
import { SFC_COLUMN } from '../../../../../../utils/sfc/chart-edit'

/** The width of a step, a transition and a jump. The handles are at its middle. */
export const SFC_NODE_WIDTH = 120
const HALF = SFC_NODE_WIDTH / 2

/** The live state of an element in a debug session. Undefined values are not known. */
export interface SfcDebugState {
  /** A step: `<step>.X`. */
  active?: boolean
  /** A transition: the value of its condition in the last scan. */
  condition?: boolean
}

export type SfcNodeData = {
  element: SfcElement
  debug?: SfcDebugState
}

export type SfcFlowNode = Node<SfcNodeData>

const handleClass = '!h-2 !w-2 !min-h-0 !min-w-0 !rounded-full !border-none !bg-neutral-500 dark:!bg-neutral-400'

const StepNode = memo(({ data, selected }: NodeProps<SfcFlowNode>) => {
  const step = data.element as SfcStep
  const active = data.debug?.active === true
  return (
    <div className='relative' data-testid={`sfc-step-${step.name}`} data-active={active ? 'true' : 'false'}>
      <Handle type='target' position={Position.Top} id='in' className={handleClass} style={{ left: HALF }} />
      <div
        className={cn(
          'flex h-10 items-center justify-center bg-white text-xs font-medium text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100',
          step.initial ? 'border-[3px] border-double' : 'border',
          selected ? 'border-brand' : 'border-neutral-700 dark:border-neutral-300',
          active && 'bg-green-200 dark:bg-green-800',
        )}
        style={{ width: SFC_NODE_WIDTH }}
      >
        <span className='truncate px-1'>{step.name}</span>
      </div>
      {step.actions.length > 0 && (
        <div
          className='absolute top-0 flex flex-col border border-neutral-700 bg-white text-[10px] text-neutral-900 dark:border-neutral-300 dark:bg-neutral-900 dark:text-neutral-100'
          style={{ left: SFC_NODE_WIDTH + 16 }}
        >
          <div className='absolute top-5 h-px w-4 bg-neutral-700 dark:bg-neutral-300' style={{ left: -17 }} />
          {step.actions.map((action) => (
            <div key={action.id} className='flex min-h-[20px] items-center border-b border-neutral-300 last:border-b-0'>
              <span className='w-6 border-r border-neutral-300 text-center font-semibold'>{action.qualifier}</span>
              <span className='whitespace-nowrap px-1'>{action.name || '?'}</span>
              {SFC_TIMED_QUALIFIERS.has(action.qualifier) && (
                <span className='whitespace-nowrap border-l border-neutral-300 px-1'>{action.duration || '?'}</span>
              )}
            </div>
          ))}
        </div>
      )}
      <Handle type='source' position={Position.Bottom} id='out' className={handleClass} style={{ left: HALF }} />
    </div>
  )
})
StepNode.displayName = 'SfcStepNode'

const TransitionNode = memo(({ data, selected }: NodeProps<SfcFlowNode>) => {
  const transition = data.element as SfcTransition
  const value = data.debug?.condition
  return (
    <div
      className='relative h-6'
      style={{ width: SFC_NODE_WIDTH }}
      data-testid='sfc-transition'
      data-condition={value === undefined ? 'unknown' : String(value)}
    >
      <Handle type='target' position={Position.Top} id='in' className={handleClass} style={{ left: HALF }} />
      <div className='absolute top-0 h-6 w-px bg-neutral-700 dark:bg-neutral-300' style={{ left: HALF }} />
      <div
        className={cn(
          'absolute top-[10px] h-1 w-8',
          selected ? 'bg-brand' : 'bg-neutral-800 dark:bg-neutral-200',
          value === true && 'bg-green-600',
        )}
        style={{ left: HALF - 16 }}
      />
      <span
        className={cn(
          'absolute top-[3px] whitespace-nowrap font-mono text-[11px] text-neutral-800 dark:text-neutral-200',
          value === true && 'text-green-700 dark:text-green-400',
        )}
        style={{ left: HALF + 22 }}
      >
        {transition.condition || '?'}
      </span>
      <Handle type='source' position={Position.Bottom} id='out' className={handleClass} style={{ left: HALF }} />
    </div>
  )
})
TransitionNode.displayName = 'SfcTransitionNode'

const JumpNode = memo(({ data, selected }: NodeProps<SfcFlowNode>) => {
  const { t } = useTranslation('sfcEditor')
  const jump = data.element as SfcJump
  return (
    <div className='relative h-8' style={{ width: SFC_NODE_WIDTH }} data-testid='sfc-jump'>
      <Handle type='target' position={Position.Top} id='in' className={handleClass} style={{ left: HALF }} />
      <svg className='absolute left-0 top-0' width={SFC_NODE_WIDTH} height={32} aria-hidden>
        <path
          d={`M ${HALF - 8} 6 L ${HALF + 8} 6 L ${HALF} 20 Z`}
          className={selected ? 'fill-brand' : 'fill-neutral-800 dark:fill-neutral-200'}
        />
      </svg>
      <span
        className='absolute top-[6px] whitespace-nowrap text-[11px] text-neutral-800 dark:text-neutral-200'
        style={{ left: HALF + 14 }}
        title={t('jumpTo', { step: jump.target })}
      >
        {jump.target || '?'}
      </span>
    </div>
  )
})
JumpNode.displayName = 'SfcJumpNode'

/** The width of a branch element with the number of branches. */
export const branchWidth = (branches: number) => (branches - 1) * SFC_COLUMN + SFC_NODE_WIDTH

const BranchNode = memo(({ data, selected }: NodeProps<SfcFlowNode>) => {
  const branch = data.element as SfcBranch
  const width = branchWidth(branch.branches)
  const simultaneous = branch.type.startsWith('simultaneous')
  const divergence = branch.type.endsWith('divergence')
  const lineWidth = width - SFC_NODE_WIDTH + 24
  const color = selected ? 'bg-brand' : 'bg-neutral-800 dark:bg-neutral-200'
  return (
    <div className='relative h-3' style={{ width }} data-testid={`sfc-${branch.type}`}>
      {divergence ? (
        <Handle type='target' position={Position.Top} id='in' className={handleClass} style={{ left: HALF }} />
      ) : (
        Array.from({ length: branch.branches }, (_, i) => (
          <Handle
            key={i}
            type='target'
            position={Position.Top}
            id={`in-${i}`}
            className={handleClass}
            style={{ left: HALF + i * SFC_COLUMN }}
          />
        ))
      )}
      <div className={cn('absolute top-[3px] h-px', color)} style={{ left: HALF - 12, width: lineWidth }} />
      {simultaneous && (
        <div className={cn('absolute top-[7px] h-px', color)} style={{ left: HALF - 12, width: lineWidth }} />
      )}
      {divergence ? (
        Array.from({ length: branch.branches }, (_, i) => (
          <Handle
            key={i}
            type='source'
            position={Position.Bottom}
            id={`out-${i}`}
            className={handleClass}
            style={{ left: HALF + i * SFC_COLUMN }}
          />
        ))
      ) : (
        <Handle type='source' position={Position.Bottom} id='out' className={handleClass} style={{ left: HALF }} />
      )}
    </div>
  )
})
BranchNode.displayName = 'SfcBranchNode'

export const sfcNodeTypes = {
  step: StepNode,
  transition: TransitionNode,
  jump: JumpNode,
  'selection-divergence': BranchNode,
  'selection-convergence': BranchNode,
  'simultaneous-divergence': BranchNode,
  'simultaneous-convergence': BranchNode,
}
