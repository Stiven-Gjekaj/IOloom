import '../../../../../../../locales/i18n'

import { act, fireEvent, render, screen } from '@testing-library/react'
import type { Edge, Node, NodeChange } from '@xyflow/react'

import { isSfcChart, type SfcChart } from '../../../../../../../../middleware/shared/utils/sfc/schema'
import type { OpenPLCStore } from '../../../../../../../store'
import { createStoreWrapper, createTestStore } from '../../../../../../../store/testing'
import { GraphicalEditorActiveProvider } from '../../active-context'
import SfcEditor from '..'

type CapturedViewport = {
  nodes?: Node[]
  onNodesChange?: (changes: NodeChange[]) => void
  onDelete?: (params: { nodes: Node[]; edges: Edge[] }) => void
}

const mockReactFlow: { viewport: CapturedViewport } = { viewport: {} }

jest.mock('../../../../../../_atoms/react-flow', () => ({
  ReactFlowPanel: ({ viewportConfig }: { viewportConfig: CapturedViewport }) => {
    mockReactFlow.viewport = viewportConfig
    return null
  },
}))

const POU = 'Door'
let store: OpenPLCStore

const chart = (): SfcChart => {
  const value = store.getState().project.data.pous.find((pou) => pou.name === POU)?.body.value
  if (!isSfcChart(value)) throw new Error('the POU holds no chart')
  return value
}

const renderEditor = () =>
  render(
    <GraphicalEditorActiveProvider pouName={POU} isActive>
      <SfcEditor />
    </GraphicalEditorActiveProvider>,
    { wrapper: createStoreWrapper(store) },
  )

const selectElement = (id: string) => {
  act(() => mockReactFlow.viewport.onNodesChange?.([{ type: 'select', id, selected: true }]))
}

describe('the SFC editor', () => {
  beforeEach(() => {
    mockReactFlow.viewport = {}
    store = createTestStore()
    expect(store.getState().pouActions.create({ type: 'program', name: POU, language: 'sfc' }).ok).toBe(true)
  })

  it('shows the initial step of a new SFC POU', () => {
    renderEditor()

    expect(
      mockReactFlow.viewport.nodes?.map((node) => [node.type, (node.data.element as { name: string }).name]),
    ).toEqual([['step', 'Init']])
  })

  it('adds a transition after the selected step, writes it to the project, and undoes it', () => {
    renderEditor()
    selectElement('step-init')

    fireEvent.click(screen.getByRole('button', { name: 'Add a transition after the selected element' }))

    expect(chart().elements.map((element) => element.type)).toEqual(['step', 'transition'])
    expect(chart().links).toEqual([
      expect.objectContaining({ source: 'step-init', sourceHandle: 'out', targetHandle: 'in' }),
    ])

    act(() => {
      store.getState().snapshotActions.undo(POU)
    })
    expect(chart().elements.map((element) => element.type)).toEqual(['step'])
  })

  it('edits the condition of the selected transition', () => {
    renderEditor()
    selectElement('step-init')
    fireEvent.click(screen.getByRole('button', { name: 'Add a transition after the selected element' }))

    const input = screen.getByRole('textbox', { name: 'Condition (ST)' })
    fireEvent.change(input, { target: { value: 'X0 AND NOT LS1' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(chart().elements[1]).toMatchObject({ type: 'transition', condition: 'X0 AND NOT LS1' })
  })

  it('moves the selection with the arrow keys, and goes to the first field with Enter', () => {
    renderEditor()
    selectElement('step-init')
    fireEvent.click(screen.getByRole('button', { name: 'Add a transition after the selected element' }))
    const transition = chart().elements[1]
    const selected = () => mockReactFlow.viewport.nodes?.filter((node) => node.selected).map((node) => node.id)
    expect(selected()).toEqual([transition.id])

    fireEvent.keyDown(screen.getByTestId('sfc-viewport'), { key: 'ArrowUp' })
    expect(selected()).toEqual(['step-init'])
    fireEvent.keyDown(screen.getByTestId('sfc-viewport'), { key: 'ArrowDown' })
    expect(selected()).toEqual([transition.id])

    fireEvent.keyDown(screen.getByTestId('sfc-viewport'), { key: 'Enter' })
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Condition (ST)' }))
  })

  it('deletes the elements that React Flow deletes', () => {
    renderEditor()
    selectElement('step-init')
    fireEvent.click(screen.getByRole('button', { name: 'Add a step after the selected element' }))
    const added = chart().elements[1]

    act(() => mockReactFlow.viewport.onDelete?.({ nodes: [{ id: added.id } as Node], edges: [] }))

    expect(chart().elements.map((element) => element.id)).toEqual(['step-init'])
  })

  it('shows the active step and the value of each transition condition in a debug session', () => {
    renderEditor()
    selectElement('step-init')
    fireEvent.click(screen.getByRole('button', { name: 'Add a transition after the selected element' }))
    const transition = chart().elements[1]

    act(() => {
      store.getState().workspaceActions.setDebuggerVisible(true)
      store.setState((state) => ({
        workspace: {
          ...state.workspace,
          debugBoolValues: new Map([
            [`${POU}:Init.X`, 'TRUE'],
            [`${POU}:_SFC_C1`, 'FALSE'],
          ]),
        },
      }))
    })

    const debugOf = (id: string) => mockReactFlow.viewport.nodes?.find((node) => node.id === id)?.data.debug
    expect(debugOf('step-init')).toEqual({ active: true })
    expect(debugOf(transition.id)).toEqual({ condition: false })
  })

  it('does not change the chart in a debug session', () => {
    act(() => store.getState().workspaceActions.setDebuggerVisible(true))
    renderEditor()
    selectElement('step-init')

    const button = screen.getByRole('button', { name: 'Add a transition after the selected element' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(button)

    expect(chart().elements).toHaveLength(1)
  })
})
