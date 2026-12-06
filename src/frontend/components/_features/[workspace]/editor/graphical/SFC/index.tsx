import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type NodeChange,
  type ReactFlowInstance,
  SelectionMode,
} from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  createInitialSfcChart,
  isSfcChart,
  type SfcChart,
} from '../../../../../../../middleware/shared/utils/sfc/schema'
import { useIsEditingLocked } from '../../../../../../hooks/use-editing-lock'
import { useGraphicalFocus } from '../../../../../../hooks/use-graphical-focus'
import { usePouSnapshot } from '../../../../../../hooks/use-pou-snapshot'
import { useOpenPLCStore, useOpenPLCStoreApi } from '../../../../../../store'
import {
  addElement,
  connect,
  connectionProblem,
  copyItems,
  moveElements,
  neighbour,
  pasteItems,
  removeItems,
  SFC_BRANCH_KINDS,
  type SfcClip,
  type SfcDirection,
  type SfcElementKind,
  type SfcElementPatch,
  updateElement,
} from '../../../../../../utils/sfc/chart-edit'
import { ReactFlowPanel } from '../../../../../_atoms/react-flow'
import { toast } from '../../../../[app]/toast/use-toast'
import { useBoundPou, useIsGraphicalEditorActive } from '../active-context'
import { type SfcDebugState, type SfcFlowNode, sfcNodeTypes } from './nodes'
import { SfcProperties } from './properties'
import { useSfcDebugStates } from './use-sfc-debug'

const CLIPBOARD_TYPE = 'sfc:elements'
const PRO_OPTIONS = { hideAttribution: true }
const SNAP_GRID: [number, number] = [10, 10]
const DEFAULT_EDGE_OPTIONS = { type: 'smoothstep', pathOptions: { borderRadius: 0 } }

const ARROW_DIRECTIONS: Record<string, SfcDirection | undefined> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

const toolbarButton =
  'h-7 rounded border border-neutral-300 px-2 text-xs text-neutral-800 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'

function toNodes(
  chart: SfcChart,
  selected: ReadonlySet<string>,
  debug: ReadonlyMap<string, SfcDebugState>,
): SfcFlowNode[] {
  return chart.elements.map((element) => ({
    id: element.id,
    type: element.type,
    position: element.position,
    selected: selected.has(element.id),
    data: { element, debug: debug.get(element.id) },
  }))
}

function toEdges(chart: SfcChart, selected: ReadonlySet<string>): Edge[] {
  return chart.links.map((link) => ({
    id: link.id,
    source: link.source,
    sourceHandle: link.sourceHandle,
    target: link.target,
    targetHandle: link.targetHandle,
    selected: selected.has(link.id),
  }))
}

export default function SfcEditor() {
  const { t } = useTranslation('sfcEditor')
  const store = useOpenPLCStoreApi()
  const pouName = useBoundPou()
  const isActive = useIsGraphicalEditorActive()
  const isEditingLocked = useIsEditingLocked()
  const isDebuggerVisible = useOpenPLCStore((state) => state.workspace.isDebuggerVisible)
  const body = useOpenPLCStore((state) => state.project.data.pous.find((pou) => pou.name === pouName)?.body)
  const { captureAndPush } = usePouSnapshot()
  const readOnly = isDebuggerVisible || isEditingLocked

  const chart = body && isSfcChart(body.value) ? body.value : undefined
  const debugStates = useSfcDebugStates(chart, isDebuggerVisible && isActive)

  const [selectedNodes, setSelectedNodes] = useState<ReadonlySet<string>>(new Set())
  const [selectedEdges, setSelectedEdges] = useState<ReadonlySet<string>>(new Set())
  const [nodes, setNodes] = useState<SfcFlowNode[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const [instance, setInstance] = useState<ReactFlowInstance | null>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const propertiesRef = useRef<HTMLElement>(null)

  // The chart in the project is the source of truth. The local nodes only hold a drag in progress.
  useEffect(() => {
    if (!chart) return
    setNodes(toNodes(chart, selectedNodes, debugStates))
    setEdges(toEdges(chart, selectedEdges))
  }, [chart, selectedNodes, selectedEdges, debugStates])

  const commit = useCallback(
    (next: SfcChart) => {
      if (readOnly || !chart || next === chart) return
      captureAndPush(pouName)
      const state = store.getState()
      state.projectActions.updatePou({ name: pouName, content: { language: 'sfc', value: next } })
      state.sharedWorkspaceActions.handleFileAndWorkspaceSavedState(pouName)
    },
    [readOnly, chart, captureAndPush, pouName, store],
  )

  const select = useCallback((ids: string[]) => {
    setSelectedNodes(new Set(ids))
    setSelectedEdges(new Set())
  }, [])

  const selectFromFocus = useCallback(
    ({ nodeId }: { nodeId: string }) => {
      if (!chart?.elements.some((element) => element.id === nodeId)) return false
      select([nodeId])
      return true
    },
    [chart, select],
  )
  useGraphicalFocus(pouName, selectFromFocus)

  const onNodesChange = useCallback((changes: NodeChange<SfcFlowNode>[]) => {
    setNodes((current) => applyNodeChanges(changes, current))
    const selection = changes.filter((change) => change.type === 'select')
    if (selection.length > 0) {
      setSelectedNodes((current) => {
        const next = new Set(current)
        for (const change of selection) {
          if (change.type !== 'select') continue
          if (change.selected) next.add(change.id)
          else next.delete(change.id)
        }
        return next
      })
    }
  }, [])

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setEdges((current) => applyEdgeChanges(changes, current))
    const selection = changes.filter((change) => change.type === 'select')
    if (selection.length > 0) {
      setSelectedEdges((current) => {
        const next = new Set(current)
        for (const change of selection) {
          if (change.type !== 'select') continue
          if (change.selected) next.add(change.id)
          else next.delete(change.id)
        }
        return next
      })
    }
  }, [])

  const onNodeDragStop = useCallback(
    (_event: unknown, _node: SfcFlowNode, dragged: SfcFlowNode[]) => {
      if (!chart) return
      const positions = new Map(dragged.map((node) => [node.id, node.position]))
      const moved = chart.elements.some((element) => {
        const position = positions.get(element.id)
        return position && (position.x !== element.position.x || position.y !== element.position.y)
      })
      if (moved) commit(moveElements(chart, positions))
    },
    [chart, commit],
  )

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!chart) return
      const request = {
        source: connection.source,
        sourceHandle: connection.sourceHandle ?? 'out',
        target: connection.target,
        targetHandle: connection.targetHandle ?? 'in',
      }
      const problem = connectionProblem(chart, request)
      if (problem) {
        toast({ title: t('connectRefused'), description: problem, variant: 'fail' })
        return
      }
      commit(connect(chart, request))
    },
    [chart, commit, t],
  )

  const onDelete = useCallback(
    ({ nodes: deletedNodes, edges: deletedEdges }: { nodes: SfcFlowNode[]; edges: Edge[] }) => {
      if (!chart) return
      commit(
        removeItems(
          chart,
          deletedNodes.map((node) => node.id),
          deletedEdges.map((edge) => edge.id),
        ),
      )
      setSelectedNodes(new Set())
      setSelectedEdges(new Set())
    },
    [chart, commit],
  )

  const add = useCallback(
    (kind: SfcElementKind) => {
      if (!chart) return
      const selected = [...selectedNodes]
      const center =
        instance && viewportRef.current
          ? instance.screenToFlowPosition({
              x: viewportRef.current.getBoundingClientRect().left + 120,
              y: viewportRef.current.getBoundingClientRect().top + 80,
            })
          : undefined
      const result = addElement(chart, kind, selected.length === 1 ? selected[0] : undefined, center)
      commit(result.chart)
      select([result.id])
    },
    [chart, selectedNodes, instance, commit, select],
  )

  // Copy and paste through the clipboard events of the window, as the FBD editor does.
  // Each handler acts only when this editor is the active tab and the focus is in it.
  useEffect(() => {
    if (!isActive) return
    const inside = (event: ClipboardEvent) => {
      const target = event.target as globalThis.Node | null
      return Boolean(viewportRef.current && target && viewportRef.current.contains(target))
    }
    const onCopy = (event: ClipboardEvent) => {
      if (!chart || !inside(event) || selectedNodes.size === 0) return
      event.preventDefault()
      event.clipboardData?.setData(CLIPBOARD_TYPE, JSON.stringify(copyItems(chart, [...selectedNodes])))
    }
    const onCut = (event: ClipboardEvent) => {
      if (!chart || readOnly || !inside(event) || selectedNodes.size === 0) return
      onCopy(event)
      commit(removeItems(chart, [...selectedNodes]))
      setSelectedNodes(new Set())
    }
    const onPaste = (event: ClipboardEvent) => {
      if (!chart || readOnly || !inside(event)) return
      const text = event.clipboardData?.getData(CLIPBOARD_TYPE)
      if (!text) return
      event.preventDefault()
      try {
        const result = pasteItems(chart, JSON.parse(text) as SfcClip)
        commit(result.chart)
        select(result.ids)
      } catch {
        toast({ title: t('pasteFailed'), variant: 'fail' })
      }
    }
    window.addEventListener('copy', onCopy)
    window.addEventListener('cut', onCut)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('copy', onCopy)
      window.removeEventListener('cut', onCut)
      window.removeEventListener('paste', onPaste)
    }
  }, [isActive, chart, selectedNodes, readOnly, commit, select, t])

  const selectedElement = useMemo(() => {
    if (!chart || selectedNodes.size !== 1) return undefined
    const [id] = [...selectedNodes]
    return chart.elements.find((element) => element.id === id)
  }, [chart, selectedNodes])

  // The keys of the ladder editor: the arrows move the selection, and Enter goes to the first field.
  const onViewportKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest('input, textarea, select') || !chart) return
      const direction = ARROW_DIRECTIONS[event.key]
      if (direction && selectedNodes.size === 1) {
        const next = neighbour(chart, [...selectedNodes][0], direction)
        event.preventDefault()
        if (next) select([next])
        return
      }
      if (event.key === 'Enter' && selectedElement && !readOnly) {
        const field = propertiesRef.current?.querySelector<HTMLElement>('input, textarea, select')
        if (field) {
          event.preventDefault()
          field.focus()
        }
      }
    },
    [chart, selectedNodes, selectedElement, readOnly, select],
  )

  const onUpdate = useCallback(
    (id: string, patch: SfcElementPatch) => {
      if (chart) commit(updateElement(chart, id, patch))
    },
    [chart, commit],
  )
  const onActionsChange = useCallback(
    (actions: SfcChart['actions']) => {
      if (chart) commit({ ...chart, actions })
    },
    [chart, commit],
  )

  if (!body) return <span>{t('noPou')}</span>

  if (!chart) {
    // A project of an older version can hold a string as the SFC body.
    return (
      <div className='flex h-full flex-col items-start gap-2 p-4 text-xs text-neutral-800 dark:text-neutral-200'>
        <span>{t('legacy.message')}</span>
        <pre className='max-h-60 w-full overflow-auto rounded bg-neutral-100 p-2 dark:bg-neutral-900'>
          {String(body.value)}
        </pre>
        <button
          type='button'
          className={toolbarButton}
          disabled={readOnly}
          onClick={() => {
            captureAndPush(pouName)
            store.getState().projectActions.updatePou({
              name: pouName,
              content: { language: 'sfc', value: createInitialSfcChart(pouName) },
            })
            store.getState().sharedWorkspaceActions.handleFileAndWorkspaceSavedState(pouName)
          }}
        >
          {t('legacy.start')}
        </button>
      </div>
    )
  }

  const kinds: SfcElementKind[] = ['step', 'transition', 'jump', ...SFC_BRANCH_KINDS]

  return (
    <div className='flex h-full w-full flex-col' data-testid='sfc-editor'>
      <div
        className='flex flex-wrap items-center gap-1 border-b border-neutral-200 p-1 dark:border-neutral-800'
        role='toolbar'
      >
        {kinds.map((kind) => (
          <button
            key={kind}
            type='button'
            className={toolbarButton}
            disabled={readOnly}
            aria-label={t(`add.${kind}`)}
            title={t(`add.${kind}`)}
            onClick={() => add(kind)}
          >
            {t(`elements.${kind}`)}
          </button>
        ))}
        <span className='ml-2 text-[11px] text-neutral-500'>{t('hint')}</span>
      </div>
      <div className='flex min-h-0 flex-1'>
        <div
          ref={viewportRef}
          className='min-w-0 flex-1'
          tabIndex={-1}
          data-testid='sfc-viewport'
          onKeyDown={onViewportKeyDown}
        >
          <ReactFlowPanel
            background
            controls
            viewportConfig={{
              onInit: setInstance,
              nodeTypes: sfcNodeTypes,
              nodes,
              edges,
              defaultEdgeOptions: DEFAULT_EDGE_OPTIONS,
              nodesDraggable: !readOnly,
              nodesConnectable: !readOnly,
              elementsSelectable: true,
              onNodesChange: onNodesChange as never,
              onEdgesChange,
              onNodeDragStop: readOnly ? undefined : (onNodeDragStop as never),
              onConnect: readOnly ? undefined : onConnect,
              onDelete: readOnly ? undefined : (onDelete as never),
              deleteKeyCode: readOnly ? null : ['Delete', 'Backspace'],
              selectionMode: SelectionMode.Partial,
              snapGrid: SNAP_GRID,
              snapToGrid: true,
              fitView: true,
              fitViewOptions: { maxZoom: 1 },
              proOptions: PRO_OPTIONS,
              // The arrow keys move the selection (see onViewportKeyDown), not the elements.
              disableKeyboardA11y: true,
            }}
          />
        </div>
        <aside
          ref={propertiesRef}
          className='w-64 shrink-0 overflow-y-auto border-l border-neutral-200 p-2 dark:border-neutral-800'
          aria-label={t('properties')}
        >
          <SfcProperties
            chart={chart}
            element={selectedElement}
            readOnly={readOnly}
            onUpdate={onUpdate}
            onActionsChange={onActionsChange}
          />
        </aside>
      </div>
    </div>
  )
}
